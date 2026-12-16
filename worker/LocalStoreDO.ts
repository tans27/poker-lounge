import { DurableObject } from "cloudflare:workers";
import type {
  ActiveTableSummary,
  AnteType,
  ClubProfile,
  ClubSettlementRecord,
  MonthlyClubLedgerRow,
  MonthlyUserReportRow,
  SessionLedgerEntry,
  TableConfig,
  TableLifecycleStatus,
  UserTableHistoryItem,
} from "../shared/types.ts";
import { computeTableLifecycleStatus } from "../shared/tableStatus.ts";

export class LocalStoreDO extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS clubs (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          invite_code TEXT NOT NULL UNIQUE,
          owner_id TEXT NOT NULL,
          default_sb INTEGER NOT NULL,
          default_bb INTEGER NOT NULL,
          default_ante INTEGER NOT NULL,
          default_ante_type TEXT NOT NULL,
          default_min_buyin INTEGER NOT NULL,
          default_max_buyin INTEGER NOT NULL,
          default_max_seats INTEGER NOT NULL,
          default_turn_timer INTEGER NOT NULL,
          default_time_bank INTEGER NOT NULL,
          created_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS club_members (
          club_id TEXT NOT NULL,
          user_id TEXT NOT NULL,
          display_name TEXT NOT NULL,
          role TEXT NOT NULL,
          joined_at TEXT NOT NULL,
          PRIMARY KEY (club_id, user_id)
        );
        CREATE TABLE IF NOT EXISTS tables (
          id TEXT PRIMARY KEY,
          club_id TEXT,
          host_id TEXT NOT NULL,
          host_name TEXT NOT NULL,
          name TEXT NOT NULL,
          config_json TEXT NOT NULL,
          seated_count INTEGER NOT NULL DEFAULT 0,
          status TEXT NOT NULL DEFAULT 'active',
          created_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS session_ledgers (
          table_id TEXT NOT NULL,
          club_id TEXT,
          user_id TEXT NOT NULL,
          display_name TEXT NOT NULL,
          total_buy_in INTEGER NOT NULL,
          total_buy_out INTEGER NOT NULL,
          final_stack INTEGER NOT NULL,
          net_chips INTEGER NOT NULL,
          hands_played INTEGER NOT NULL,
          vpip_hands INTEGER NOT NULL,
          pfr_hands INTEGER NOT NULL,
          session_month TEXT NOT NULL,
          PRIMARY KEY (table_id, user_id)
        );
        CREATE TABLE IF NOT EXISTS settlements (
          id TEXT PRIMARY KEY,
          club_id TEXT NOT NULL,
          from_user_id TEXT NOT NULL,
          from_display_name TEXT NOT NULL,
          to_user_id TEXT NOT NULL,
          to_display_name TEXT NOT NULL,
          amount_chips INTEGER NOT NULL,
          note TEXT,
          settled_at TEXT NOT NULL,
          recorded_by TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS app_meta (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS user_profile_overrides (
          user_id TEXT PRIMARY KEY,
          display_name TEXT NOT NULL,
          avatar_url TEXT,
          updated_at TEXT NOT NULL
        );
      `);
      for (const alterSql of [
        `ALTER TABLE tables ADD COLUMN connected_count INTEGER NOT NULL DEFAULT 0`,
        `ALTER TABLE tables ADD COLUMN last_activity_at TEXT`,
        `ALTER TABLE tables ADD COLUMN empty_since TEXT`,
      ]) {
        try {
          this.ctx.storage.sql.exec(alterSql);
        } catch {
          // Column already exists
        }
      }
    });
  }

  async listClubsForUser(userId: string): Promise<ClubProfile[]> {
    const rows = this.ctx.storage.sql
      .exec<{
        id: string;
        name: string;
        invite_code: string;
        owner_id: string;
        role: "owner" | "admin" | "member";
        default_sb: number;
        default_bb: number;
        default_ante: number;
        default_ante_type: AnteType;
        default_min_buyin: number;
        default_max_buyin: number;
        default_max_seats: number;
        default_turn_timer: number;
        default_time_bank: number;
      }>(
        `SELECT c.*, cm.role
         FROM clubs c
         JOIN club_members cm ON c.id = cm.club_id
         WHERE cm.user_id = ?
         ORDER BY c.created_at DESC`,
        userId
      )
      .toArray();

    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      inviteCode: r.invite_code,
      ownerId: r.owner_id,
      role: r.role,
      defaultSb: r.default_sb,
      defaultBb: r.default_bb,
      defaultAnte: r.default_ante,
      defaultAnteType: r.default_ante_type,
      defaultMinBuyIn: r.default_min_buyin,
      defaultMaxBuyIn: r.default_max_buyin,
      defaultMaxSeats: r.default_max_seats,
      defaultTurnTimer: r.default_turn_timer,
      defaultTimeBank: r.default_time_bank,
    }));
  }

  async createClub(
    userId: string,
    displayName: string,
    payload: {
      name: string;
      inviteCode: string;
      defaultSb: number;
      defaultBb: number;
      defaultAnte: number;
      defaultAnteType: AnteType;
      defaultMinBuyIn: number;
      defaultMaxBuyIn: number;
      defaultMaxSeats: number;
      defaultTurnTimer: number;
      defaultTimeBank: number;
    }
  ): Promise<ClubProfile> {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    this.ctx.storage.sql.exec(
      `INSERT INTO clubs (
        id, name, invite_code, owner_id, default_sb, default_bb, default_ante,
        default_ante_type, default_min_buyin, default_max_buyin, default_max_seats,
        default_turn_timer, default_time_bank, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      payload.name,
      payload.inviteCode,
      userId,
      payload.defaultSb,
      payload.defaultBb,
      payload.defaultAnte,
      payload.defaultAnteType,
      payload.defaultMinBuyIn,
      payload.defaultMaxBuyIn,
      payload.defaultMaxSeats,
      payload.defaultTurnTimer,
      payload.defaultTimeBank,
      now
    );

    this.ctx.storage.sql.exec(
      `INSERT INTO club_members (club_id, user_id, display_name, role, joined_at)
       VALUES (?, ?, ?, 'owner', ?)`,
      id,
      userId,
      displayName,
      now
    );

    return {
      id,
      name: payload.name,
      inviteCode: payload.inviteCode,
      ownerId: userId,
      role: "owner",
      defaultSb: payload.defaultSb,
      defaultBb: payload.defaultBb,
      defaultAnte: payload.defaultAnte,
      defaultAnteType: payload.defaultAnteType,
      defaultMinBuyIn: payload.defaultMinBuyIn,
      defaultMaxBuyIn: payload.defaultMaxBuyIn,
      defaultMaxSeats: payload.defaultMaxSeats,
      defaultTurnTimer: payload.defaultTurnTimer,
      defaultTimeBank: payload.defaultTimeBank,
    };
  }

  async joinClubByInvite(
    userId: string,
    displayName: string,
    inviteCode: string
  ): Promise<ClubProfile> {
    const clubs = this.ctx.storage.sql
      .exec<{
        id: string;
        name: string;
        invite_code: string;
        owner_id: string;
        default_sb: number;
        default_bb: number;
        default_ante: number;
        default_ante_type: AnteType;
        default_min_buyin: number;
        default_max_buyin: number;
        default_max_seats: number;
        default_turn_timer: number;
        default_time_bank: number;
      }>(`SELECT * FROM clubs WHERE UPPER(invite_code) = UPPER(?)`, inviteCode.trim())
      .toArray();

    if (!clubs[0]) {
      throw new Error("Invalid club invite code");
    }
    const c = clubs[0];
    const role: "owner" | "member" = c.owner_id === userId ? "owner" : "member";
    this.ctx.storage.sql.exec(
      `INSERT OR IGNORE INTO club_members (club_id, user_id, display_name, role, joined_at)
       VALUES (?, ?, ?, ?, ?)`,
      c.id,
      userId,
      displayName,
      role,
      new Date().toISOString()
    );

    return {
      id: c.id,
      name: c.name,
      inviteCode: c.invite_code,
      ownerId: c.owner_id,
      role,
      defaultSb: c.default_sb,
      defaultBb: c.default_bb,
      defaultAnte: c.default_ante,
      defaultAnteType: c.default_ante_type,
      defaultMinBuyIn: c.default_min_buyin,
      defaultMaxBuyIn: c.default_max_buyin,
      defaultMaxSeats: c.default_max_seats,
      defaultTurnTimer: c.default_turn_timer,
      defaultTimeBank: c.default_time_bank,
    };
  }

  async updateClubDefaults(
    clubId: string,
    userId: string,
    updates: Partial<{
      name: string;
      defaultSb: number;
      defaultBb: number;
      defaultAnte: number;
      defaultAnteType: AnteType;
      defaultMinBuyIn: number;
      defaultMaxBuyIn: number;
      defaultMaxSeats: number;
      defaultTurnTimer: number;
      defaultTimeBank: number;
    }>
  ): Promise<void> {
    const members = this.ctx.storage.sql
      .exec<{ role: string }>(
        `SELECT role FROM club_members WHERE club_id = ? AND user_id = ?`,
        clubId,
        userId
      )
      .toArray();
    if (!members[0] || !["owner", "admin"].includes(members[0].role)) {
      throw new Error("Only club owner or admin can update defaults");
    }

    const existing = this.ctx.storage.sql
      .exec<{
        name: string;
        default_sb: number;
        default_bb: number;
        default_ante: number;
        default_ante_type: AnteType;
        default_min_buyin: number;
        default_max_buyin: number;
        default_max_seats: number;
        default_turn_timer: number;
        default_time_bank: number;
      }>(`SELECT * FROM clubs WHERE id = ?`, clubId)
      .toArray()[0];

    if (!existing) throw new Error("Club not found");

    this.ctx.storage.sql.exec(
      `UPDATE clubs SET
        name = ?, default_sb = ?, default_bb = ?, default_ante = ?,
        default_ante_type = ?, default_min_buyin = ?, default_max_buyin = ?,
        default_max_seats = ?, default_turn_timer = ?, default_time_bank = ?
       WHERE id = ?`,
      updates.name ?? existing.name,
      updates.defaultSb ?? existing.default_sb,
      updates.defaultBb ?? existing.default_bb,
      updates.defaultAnte ?? existing.default_ante,
      updates.defaultAnteType ?? existing.default_ante_type,
      updates.defaultMinBuyIn ?? existing.default_min_buyin,
      updates.defaultMaxBuyIn ?? existing.default_max_buyin,
      updates.defaultMaxSeats ?? existing.default_max_seats,
      updates.defaultTurnTimer ?? existing.default_turn_timer,
      updates.defaultTimeBank ?? existing.default_time_bank,
      clubId
    );
  }

  async upsertTable(
    tableId: string,
    hostId: string,
    hostName: string,
    config: TableConfig,
    seatedCount = 0,
    status: TableLifecycleStatus = "active",
    meta?: {
      connectedCount?: number;
      lastActivityAt?: string;
      emptySince?: string | null;
    }
  ): Promise<void> {
    const existing = this.ctx.storage.sql
      .exec<{
        created_at: string;
        connected_count: number;
        last_activity_at: string | null;
        empty_since: string | null;
      }>(
        `SELECT created_at, connected_count, last_activity_at, empty_since FROM tables WHERE id = ?`,
        tableId
      )
      .toArray()[0];

    const createdAt = existing?.created_at ?? new Date().toISOString();
    const lastActivityAt =
      meta?.lastActivityAt ?? existing?.last_activity_at ?? createdAt;
    const connectedCount = meta?.connectedCount ?? existing?.connected_count ?? 0;
    const emptySince =
      meta && "emptySince" in meta
        ? (meta.emptySince ?? null)
        : (existing?.empty_since ?? null);

    this.ctx.storage.sql.exec(
      `INSERT OR REPLACE INTO tables (
        id, club_id, host_id, host_name, name, config_json, seated_count,
        connected_count, status, created_at, last_activity_at, empty_since
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      tableId,
      config.clubId ?? null,
      hostId,
      hostName,
      config.name,
      JSON.stringify(config),
      seatedCount,
      connectedCount,
      status,
      createdAt,
      lastActivityAt,
      emptySince
    );
  }

  async listTables(clubId?: string): Promise<ActiveTableSummary[]> {
    const nowMs = Date.now();
    const rows = clubId
      ? this.ctx.storage.sql
          .exec<{
            id: string;
            club_id: string | null;
            host_id: string;
            host_name: string;
            name: string;
            config_json: string;
            seated_count: number;
            connected_count: number;
            status: string;
            created_at: string;
            last_activity_at: string | null;
            empty_since: string | null;
          }>(
            `SELECT * FROM tables
             WHERE status IN ('active', 'idle') AND club_id = ?
             ORDER BY COALESCE(last_activity_at, created_at) DESC
             LIMIT 50`,
            clubId
          )
          .toArray()
      : this.ctx.storage.sql
          .exec<{
            id: string;
            club_id: string | null;
            host_id: string;
            host_name: string;
            name: string;
            config_json: string;
            seated_count: number;
            connected_count: number;
            status: string;
            created_at: string;
            last_activity_at: string | null;
            empty_since: string | null;
          }>(
            `SELECT * FROM tables
             WHERE status IN ('active', 'idle')
             ORDER BY COALESCE(last_activity_at, created_at) DESC
             LIMIT 50`
          )
          .toArray();

    const results: ActiveTableSummary[] = [];
    for (const r of rows) {
      const cfg = JSON.parse(r.config_json) as TableConfig;
      const effectiveStatus = computeTableLifecycleStatus(
        {
          status: r.status,
          createdAt: r.created_at,
          lastActivityAt: r.last_activity_at,
          emptySince: r.empty_since,
          connectedCount: r.connected_count,
          seatedCount: r.seated_count,
        },
        nowMs
      );

      if (effectiveStatus === "inactive") {
        if (r.status !== "inactive") {
          this.ctx.storage.sql.exec(
            `UPDATE tables SET status = 'inactive' WHERE id = ?`,
            r.id
          );
        }
        continue;
      }

      if (effectiveStatus !== r.status) {
        this.ctx.storage.sql.exec(
          `UPDATE tables SET status = ? WHERE id = ?`,
          effectiveStatus,
          r.id
        );
      }

      results.push({
        id: r.id,
        name: r.name,
        clubId: r.club_id,
        hostId: r.host_id,
        hostName: r.host_name,
        smallBlind: cfg.smallBlind,
        bigBlind: cfg.bigBlind,
        ante: cfg.ante,
        anteType: cfg.anteType,
        maxSeats: cfg.maxSeats,
        seatedCount: r.seated_count,
        connectedCount: r.connected_count,
        hasPassword: cfg.hasPassword,
        status: effectiveStatus,
        createdAt: r.created_at,
        lastActivityAt: r.last_activity_at ?? r.created_at,
        emptySince: r.empty_since,
      });
    }

    results.sort((a, b) => {
      if (a.status !== b.status) return a.status === "active" ? -1 : 1;
      return (b.lastActivityAt ?? b.createdAt).localeCompare(a.lastActivityAt ?? a.createdAt);
    });

    return results;
  }

  async listUserTableHistory(userId: string): Promise<UserTableHistoryItem[]> {
    const nowMs = Date.now();
    const rows = this.ctx.storage.sql
      .exec<{
        id: string;
        name: string;
        club_id: string | null;
        host_name: string;
        config_json: string;
        seated_count: number;
        connected_count: number;
        status: string;
        created_at: string;
        last_activity_at: string | null;
        empty_since: string | null;
        total_buy_in: number;
        total_buy_out: number;
        final_stack: number;
        net_chips: number;
        hands_played: number;
        vpip_hands: number;
        pfr_hands: number;
      }>(
        `SELECT
           t.id, t.name, t.club_id, t.host_name, t.config_json, t.seated_count,
           t.connected_count, t.status, t.created_at, t.last_activity_at, t.empty_since,
           COALESCE(sl.total_buy_in, 0) AS total_buy_in,
           COALESCE(sl.total_buy_out, 0) AS total_buy_out,
           COALESCE(sl.final_stack, 0) AS final_stack,
           COALESCE(sl.net_chips, 0) AS net_chips,
           COALESCE(sl.hands_played, 0) AS hands_played,
           COALESCE(sl.vpip_hands, 0) AS vpip_hands,
           COALESCE(sl.pfr_hands, 0) AS pfr_hands
         FROM tables t
         LEFT JOIN session_ledgers sl ON sl.table_id = t.id AND sl.user_id = ?
         WHERE sl.user_id = ? OR t.host_id = ?
         ORDER BY COALESCE(t.last_activity_at, t.created_at) DESC
         LIMIT 60`,
        userId,
        userId,
        userId
      )
      .toArray();

    return rows.map((r) => {
      const cfg = JSON.parse(r.config_json) as TableConfig;
      const effectiveStatus = computeTableLifecycleStatus(
        {
          status: r.status,
          createdAt: r.created_at,
          lastActivityAt: r.last_activity_at,
          emptySince: r.empty_since,
          connectedCount: r.connected_count,
          seatedCount: r.seated_count,
        },
        nowMs
      );

      if (effectiveStatus === "inactive" && r.status !== "inactive") {
        this.ctx.storage.sql.exec(
          `UPDATE tables SET status = 'inactive' WHERE id = ?`,
          r.id
        );
      }

      return {
        tableId: r.id,
        tableName: r.name,
        clubId: r.club_id,
        hostName: r.host_name,
        smallBlind: cfg.smallBlind,
        bigBlind: cfg.bigBlind,
        ante: cfg.ante,
        anteType: cfg.anteType,
        status: effectiveStatus,
        createdAt: r.created_at,
        lastActivityAt: r.last_activity_at ?? r.created_at,
        totalBuyIn: r.total_buy_in,
        totalBuyOut: r.total_buy_out,
        finalStack: r.final_stack,
        netChips: r.net_chips,
        handsPlayed: r.hands_played,
        vpipHands: r.vpip_hands,
        pfrHands: r.pfr_hands,
      };
    });
  }

  async upsertSessionLedgers(
    tableId: string,
    clubId: string | null | undefined,
    entries: SessionLedgerEntry[],
    sessionMonth: string
  ): Promise<void> {
    for (const e of entries) {
      this.ctx.storage.sql.exec(
        `INSERT OR REPLACE INTO session_ledgers (
          table_id, club_id, user_id, display_name, total_buy_in, total_buy_out,
          final_stack, net_chips, hands_played, vpip_hands, pfr_hands, session_month
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        tableId,
        clubId ?? null,
        e.userId,
        e.displayName,
        e.totalBuyIn,
        e.totalBuyOut,
        e.currentStack,
        e.netChips,
        e.handsPlayed,
        e.vpipHands,
        e.pfrHands,
        sessionMonth
      );
    }
  }

  async getClubLedger(
    clubId: string,
    month: string
  ): Promise<{
    rows: MonthlyClubLedgerRow[];
    settlements: ClubSettlementRecord[];
    sessions: Array<{
      tableId: string;
      tableName: string;
      sessionMonth: string;
      createdAt: string;
      playerCount: number;
      totalBuyIn: number;
    }>;
  }> {
    const ledgerRows =
      month === "all"
        ? this.ctx.storage.sql
            .exec<{
              table_id: string;
              user_id: string;
              display_name: string;
              total_buy_in: number;
              total_buy_out: number;
              final_stack: number;
              net_chips: number;
              hands_played: number;
              vpip_hands: number;
              pfr_hands: number;
              session_month: string;
            }>(`SELECT * FROM session_ledgers WHERE club_id = ?`, clubId)
            .toArray()
        : this.ctx.storage.sql
            .exec<{
              table_id: string;
              user_id: string;
              display_name: string;
              total_buy_in: number;
              total_buy_out: number;
              final_stack: number;
              net_chips: number;
              hands_played: number;
              vpip_hands: number;
              pfr_hands: number;
              session_month: string;
            }>(
              `SELECT * FROM session_ledgers WHERE club_id = ? AND session_month = ?`,
              clubId,
              month
            )
            .toArray();

    const byUser = new Map<string, MonthlyClubLedgerRow & { tableIds: Set<string> }>();
    const byTable = new Map<string, { playerCount: number; totalBuyIn: number; month: string }>();

    for (const r of ledgerRows) {
      let agg = byUser.get(r.user_id);
      if (!agg) {
        agg = {
          clubId,
          sessionMonth: month,
          userId: r.user_id,
          displayName: r.display_name,
          tablesJoined: 0,
          totalBuyIn: 0,
          totalBuyOut: 0,
          netChips: 0,
          handsPlayed: 0,
          vpipHands: 0,
          pfrHands: 0,
          tableIds: new Set(),
        };
        byUser.set(r.user_id, agg);
      }
      agg.displayName = r.display_name;
      agg.tableIds.add(r.table_id);
      agg.tablesJoined = agg.tableIds.size;
      agg.totalBuyIn += r.total_buy_in;
      agg.totalBuyOut += r.total_buy_out + r.final_stack;
      agg.netChips += r.net_chips;
      agg.handsPlayed += r.hands_played;
      agg.vpipHands += r.vpip_hands;
      agg.pfrHands += r.pfr_hands;

      const tbl = byTable.get(r.table_id) ?? {
        playerCount: 0,
        totalBuyIn: 0,
        month: r.session_month,
      };
      tbl.playerCount += 1;
      tbl.totalBuyIn += r.total_buy_in;
      byTable.set(r.table_id, tbl);
    }

    const settlements = this.ctx.storage.sql
      .exec<{
        id: string;
        club_id: string;
        from_user_id: string;
        from_display_name: string;
        to_user_id: string;
        to_display_name: string;
        amount_chips: number;
        note: string | null;
        settled_at: string;
        recorded_by: string;
      }>(`SELECT * FROM settlements WHERE club_id = ? ORDER BY settled_at DESC`, clubId)
      .toArray();

    const tables = this.ctx.storage.sql
      .exec<{ id: string; name: string; created_at: string }>(
        `SELECT id, name, created_at FROM tables WHERE club_id = ? ORDER BY created_at DESC LIMIT 50`,
        clubId
      )
      .toArray();

    return {
      rows: Array.from(byUser.values()).map(({ tableIds: _t, ...rest }) => rest),
      settlements: settlements.map((s) => ({
        id: s.id,
        clubId: s.club_id,
        fromUserId: s.from_user_id,
        fromDisplayName: s.from_display_name,
        toUserId: s.to_user_id,
        toDisplayName: s.to_display_name,
        amountChips: s.amount_chips,
        note: s.note,
        settledAt: s.settled_at,
        recordedBy: s.recorded_by,
      })),
      sessions: tables.map((t) => {
        const stats = byTable.get(t.id);
        return {
          tableId: t.id,
          tableName: t.name,
          sessionMonth: stats?.month ?? t.created_at.slice(0, 7),
          createdAt: t.created_at,
          playerCount: stats?.playerCount ?? 0,
          totalBuyIn: stats?.totalBuyIn ?? 0,
        };
      }),
    };
  }

  async recordSettlement(payload: {
    clubId: string;
    fromUserId: string;
    fromDisplayName: string;
    toUserId: string;
    toDisplayName: string;
    amountChips: number;
    note?: string;
    recordedBy: string;
  }): Promise<ClubSettlementRecord> {
    const id = crypto.randomUUID();
    const settledAt = new Date().toISOString();
    this.ctx.storage.sql.exec(
      `INSERT INTO settlements (
        id, club_id, from_user_id, from_display_name, to_user_id, to_display_name,
        amount_chips, note, settled_at, recorded_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      payload.clubId,
      payload.fromUserId,
      payload.fromDisplayName,
      payload.toUserId,
      payload.toDisplayName,
      payload.amountChips,
      payload.note ?? null,
      settledAt,
      payload.recordedBy
    );
    return {
      id,
      clubId: payload.clubId,
      fromUserId: payload.fromUserId,
      fromDisplayName: payload.fromDisplayName,
      toUserId: payload.toUserId,
      toDisplayName: payload.toDisplayName,
      amountChips: payload.amountChips,
      note: payload.note ?? null,
      settledAt,
      recordedBy: payload.recordedBy,
    };
  }

  getOrCreateAuthSecret(): string {
    const existing = this.ctx.storage.sql
      .exec<{ value: string }>(
        `SELECT value FROM app_meta WHERE key = 'auth_secret' LIMIT 1`
      )
      .toArray();
    if (existing[0]?.value) {
      return existing[0].value;
    }
    const bytes = new Uint8Array(32);
    crypto.getRandomValues(bytes);
    const secret = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
    this.ctx.storage.sql.exec(
      `INSERT OR IGNORE INTO app_meta (key, value) VALUES ('auth_secret', ?)`,
      secret
    );
    const saved = this.ctx.storage.sql
      .exec<{ value: string }>(
        `SELECT value FROM app_meta WHERE key = 'auth_secret' LIMIT 1`
      )
      .toArray();
    return saved[0]?.value ?? secret;
  }

  getProfileOverride(
    userId: string
  ): { displayName: string; avatarUrl: string | null } | null {
    const rows = this.ctx.storage.sql
      .exec<{ display_name: string; avatar_url: string | null }>(
        `SELECT display_name, avatar_url FROM user_profile_overrides WHERE user_id = ? LIMIT 1`,
        userId
      )
      .toArray();
    if (!rows[0]) return null;
    return {
      displayName: rows[0].display_name,
      avatarUrl: rows[0].avatar_url,
    };
  }

  upsertProfileOverride(
    userId: string,
    displayName: string,
    avatarUrl?: string | null
  ): { displayName: string; avatarUrl: string | null } {
    const cleanName = displayName.trim().slice(0, 32) || "Player";
    const existing = this.getProfileOverride(userId);
    const nextAvatar =
      avatarUrl !== undefined ? avatarUrl : (existing?.avatarUrl ?? null);
    this.ctx.storage.sql.exec(
      `INSERT INTO user_profile_overrides (user_id, display_name, avatar_url, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET
         display_name = excluded.display_name,
         avatar_url = excluded.avatar_url,
         updated_at = excluded.updated_at`,
      userId,
      cleanName,
      nextAvatar,
      new Date().toISOString()
    );
    return { displayName: cleanName, avatarUrl: nextAvatar };
  }

  getMonthlyUsersReport(
    members: Array<{ userId: string; username: string; displayName: string }>,
    month: string
  ): MonthlyUserReportRow[] {
    const aggRows =
      month === "all"
        ? this.ctx.storage.sql
            .exec<{
              user_id: string;
              tables_joined: number;
              hands_played: number;
              total_buy_in: number;
              pnl: number;
            }>(
              `SELECT
                 user_id,
                 COUNT(DISTINCT table_id) AS tables_joined,
                 COALESCE(SUM(hands_played), 0) AS hands_played,
                 COALESCE(SUM(total_buy_in), 0) AS total_buy_in,
                 COALESCE(SUM(net_chips), 0) AS pnl
               FROM session_ledgers
               GROUP BY user_id`
            )
            .toArray()
        : this.ctx.storage.sql
            .exec<{
              user_id: string;
              tables_joined: number;
              hands_played: number;
              total_buy_in: number;
              pnl: number;
            }>(
              `SELECT
                 user_id,
                 COUNT(DISTINCT table_id) AS tables_joined,
                 COALESCE(SUM(hands_played), 0) AS hands_played,
                 COALESCE(SUM(total_buy_in), 0) AS total_buy_in,
                 COALESCE(SUM(net_chips), 0) AS pnl
               FROM session_ledgers
               WHERE session_month = ?
               GROUP BY user_id`,
              month
            )
            .toArray();

    const byUserId = new Map(aggRows.map((r) => [r.user_id, r]));

    const report: MonthlyUserReportRow[] = members.map((m) => {
      const stats = byUserId.get(m.userId);
      return {
        userId: m.userId,
        username: m.username,
        displayName: m.displayName,
        tablesJoined: Number(stats?.tables_joined ?? 0),
        handsPlayed: Number(stats?.hands_played ?? 0),
        totalBuyIn: Number(stats?.total_buy_in ?? 0),
        pnl: Number(stats?.pnl ?? 0),
      };
    });

    report.sort((a, b) => {
      const aActive = a.tablesJoined > 0 ? 1 : 0;
      const bActive = b.tablesJoined > 0 ? 1 : 0;
      if (bActive !== aActive) return bActive - aActive;
      if (b.pnl !== a.pnl) return b.pnl - a.pnl;
      return a.username.localeCompare(b.username);
    });

    return report;
  }

  resetAllGameData(): { deletedTableIds: string[] } {
    const tableIds = this.ctx.storage.sql
      .exec<{ id: string }>(`SELECT id FROM tables`)
      .toArray()
      .map((r) => r.id);

    this.ctx.storage.sql.exec(`
      DELETE FROM settlements;
      DELETE FROM session_ledgers;
      DELETE FROM tables;
      DELETE FROM club_members;
      DELETE FROM clubs;
      DELETE FROM user_profile_overrides;
    `);

    return { deletedTableIds: tableIds };
  }
}
