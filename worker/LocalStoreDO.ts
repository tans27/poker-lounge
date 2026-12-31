import { DurableObject } from "cloudflare:workers";
import type {
  ActiveTableSummary,
  HandHistoryRecord,
  MonthlyUserReportRow,
  SessionLedgerEntry,
  TableConfig,
  TableLifecycleStatus,
  UserTableHistoryItem,
} from "../shared/types.ts";
import { computeTableLifecycleStatus } from "../shared/tableStatus.ts";
import { SupabaseCopy, type CopyStatus } from "./supabaseSync.ts";

/** Groups the changes of one moment into one save. */
const COPY_DELAY_MS = 2000;

export class LocalStoreDO extends DurableObject<Env> {
  /** Null until the Supabase service key is set. */
  private copy: SupabaseCopy | null = null;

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
        CREATE TABLE IF NOT EXISTS avatar_images (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          data BLOB NOT NULL,
          created_at INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS login_attempts (
          key TEXT PRIMARY KEY,
          attempts INTEGER NOT NULL,
          reset_at INTEGER NOT NULL
        );
      `);
      for (const alterSql of [
        `ALTER TABLE tables ADD COLUMN connected_count INTEGER NOT NULL DEFAULT 0`,
        `ALTER TABLE tables ADD COLUMN last_activity_at TEXT`,
        `ALTER TABLE tables ADD COLUMN empty_since TEXT`,
        `ALTER TABLE user_profile_overrides ADD COLUMN companion TEXT`,
      ]) {
        try {
          this.ctx.storage.sql.exec(alterSql);
        } catch {
          // Column already exists
        }
      }
      if (env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY) {
        this.copy = new SupabaseCopy(
          this.ctx.storage.sql,
          env.SUPABASE_URL,
          env.SUPABASE_SERVICE_ROLE_KEY
        );
        await this.scheduleCopy();
      }
    });
  }

  private async scheduleCopy(): Promise<void> {
    const dueAt = this.copy?.nextFlushAt() ?? null;
    if (dueAt === null) return;
    const at = Math.max(dueAt, Date.now() + COPY_DELAY_MS);
    const current = await this.ctx.storage.getAlarm();
    if (current === null || current > at) await this.ctx.storage.setAlarm(at);
  }

  /** The only alarm of this object: it sends the queued changes to Supabase. */
  async alarm(): Promise<void> {
    try {
      await this.copy?.flush();
    } finally {
      await this.scheduleCopy();
    }
  }

  async queueHandCopies(tableId: string, hands: HandHistoryRecord[]): Promise<void> {
    for (const hand of hands) this.copy?.queueHand(tableId, hand);
    await this.scheduleCopy();
  }

  /** Queues a stored table and its ledgers. Null when this table cannot be copied. */
  async queueTableCopy(tableId: string): Promise<{ ledgers: number } | null> {
    if (!this.copy?.queueTable(tableId)) return null;
    const userIds = this.ctx.storage.sql
      .exec<{ user_id: string }>(
        `SELECT user_id FROM session_ledgers WHERE table_id = ?`,
        tableId
      )
      .toArray()
      .map((r) => r.user_id);
    this.copy.queueLedgers(tableId, userIds);
    await this.scheduleCopy();
    return { ledgers: userIds.length };
  }

  listTableIds(after: string, limit: number): string[] {
    return this.ctx.storage.sql
      .exec<{ id: string }>(`SELECT id FROM tables WHERE id > ? ORDER BY id LIMIT ?`, after, limit)
      .toArray()
      .map((r) => r.id);
  }

  getCopyStatus(): CopyStatus | null {
    return this.copy?.status() ?? null;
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
    this.copy?.queueTable(tableId);
    await this.scheduleCopy();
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
          this.copy?.queueTable(r.id);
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

    await this.scheduleCopy();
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

    const items = rows.map((r) => {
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
        this.copy?.queueTable(r.id);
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
    await this.scheduleCopy();
    return items;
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
    this.copy?.queueLedgers(
      tableId,
      entries.map((e) => e.userId)
    );
    await this.scheduleCopy();
  }

  checkLoginRateLimit(key: string): { allowed: boolean; retryAfterSec: number } {
    const now = Date.now();
    const rows = this.ctx.storage.sql
      .exec<{ attempts: number; reset_at: number }>(
        `SELECT attempts, reset_at FROM login_attempts WHERE key = ? LIMIT 1`,
        key
      )
      .toArray();
    const row = rows[0];
    if (!row) {
      return { allowed: true, retryAfterSec: 0 };
    }
    if (now >= row.reset_at) {
      this.ctx.storage.sql.exec(`DELETE FROM login_attempts WHERE key = ?`, key);
      return { allowed: true, retryAfterSec: 0 };
    }
    if (row.attempts >= 10) {
      return {
        allowed: false,
        retryAfterSec: Math.max(1, Math.ceil((row.reset_at - now) / 1000)),
      };
    }
    return { allowed: true, retryAfterSec: 0 };
  }

  recordFailedLogin(key: string): void {
    const now = Date.now();
    const windowMs = 15 * 60 * 1000;
    const rows = this.ctx.storage.sql
      .exec<{ attempts: number; reset_at: number }>(
        `SELECT attempts, reset_at FROM login_attempts WHERE key = ? LIMIT 1`,
        key
      )
      .toArray();
    const row = rows[0];
    if (!row || now >= row.reset_at) {
      this.ctx.storage.sql.exec(
        `INSERT OR REPLACE INTO login_attempts (key, attempts, reset_at) VALUES (?, 1, ?)`,
        key,
        now + windowMs
      );
      return;
    }
    this.ctx.storage.sql.exec(
      `UPDATE login_attempts SET attempts = attempts + 1 WHERE key = ?`,
      key
    );
  }

  clearLoginAttempts(key: string): void {
    this.ctx.storage.sql.exec(`DELETE FROM login_attempts WHERE key = ?`, key);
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
  ): { displayName: string; avatarUrl: string | null; companion: string | null } | null {
    const row = this.ctx.storage.sql
      .exec<{ display_name: string; avatar_url: string | null; companion: string | null }>(
        `SELECT display_name, avatar_url, companion FROM user_profile_overrides WHERE user_id = ? LIMIT 1`,
        userId
      )
      .toArray()[0];
    if (!row) return null;
    return {
      displayName: row.display_name,
      avatarUrl: row.avatar_url,
      companion: row.companion,
    };
  }

  /** An avatar or companion left out keeps its old value. */
  upsertProfileOverride(
    userId: string,
    displayName: string,
    avatarUrl?: string | null,
    companion?: string | null
  ): { displayName: string; avatarUrl: string | null; companion: string | null } {
    const cleanName = displayName.trim().slice(0, 32) || "Player";
    const existing = this.getProfileOverride(userId);
    const nextAvatar =
      avatarUrl !== undefined ? avatarUrl : (existing?.avatarUrl ?? null);
    const nextCompanion =
      companion !== undefined ? companion : (existing?.companion ?? null);
    this.ctx.storage.sql.exec(
      `INSERT INTO user_profile_overrides (user_id, display_name, avatar_url, companion, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET
         display_name = excluded.display_name,
         avatar_url = excluded.avatar_url,
         companion = excluded.companion,
         updated_at = excluded.updated_at`,
      userId,
      cleanName,
      nextAvatar,
      nextCompanion,
      new Date().toISOString()
    );
    return { displayName: cleanName, avatarUrl: nextAvatar, companion: nextCompanion };
  }

  /** Keeps a player's last few photos, because older hand replays still show them. */
  saveAvatarImage(userId: string, data: ArrayBuffer): string {
    const id = crypto.randomUUID();
    this.ctx.storage.sql.exec(
      `INSERT INTO avatar_images (id, user_id, data, created_at) VALUES (?, ?, ?, ?)`,
      id,
      userId,
      data,
      Date.now()
    );
    this.ctx.storage.sql.exec(
      `DELETE FROM avatar_images WHERE user_id = ? AND id NOT IN (
         SELECT id FROM avatar_images WHERE user_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 5
       )`,
      userId,
      userId
    );
    return id;
  }

  getAvatarImage(id: string): ArrayBuffer | null {
    const rows = this.ctx.storage.sql
      .exec<{ data: ArrayBuffer }>(`SELECT data FROM avatar_images WHERE id = ?`, id)
      .toArray();
    return rows[0]?.data ?? null;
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

  async resetAllGameData(): Promise<{ deletedTableIds: string[] }> {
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
      DELETE FROM avatar_images;
    `);

    for (const tableId of tableIds) this.copy?.queueDelete(tableId);
    await this.scheduleCopy();

    return { deletedTableIds: tableIds };
  }
}
