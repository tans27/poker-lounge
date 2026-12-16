import type {
  ActiveTableSummary,
  AnteType,
  ClubProfile,
  ClubSettlementRecord,
  HandHistoryRecord,
  MonthlyClubLedgerRow,
  SessionLedgerEntry,
  TableConfig,
} from "../shared/types.ts";
import { isSupabaseConfigured } from "./auth.ts";

function restHeaders(env: Env): HeadersInit {
  return {
    "Content-Type": "application/json",
    Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY!}`,
    apikey: env.SUPABASE_SERVICE_ROLE_KEY!,
  };
}

function restBase(env: Env): string {
  return `${env.SUPABASE_URL!.replace(/\/$/, "")}/rest/v1`;
}

export async function syncTableRecordToSupabase(
  env: Env,
  tableId: string,
  hostId: string,
  config: TableConfig,
  status: "active" | "closed" = "active"
): Promise<void> {
  if (!isSupabaseConfigured(env)) return;
  await fetch(`${restBase(env)}/poker_tables?on_conflict=id`, {
    method: "POST",
    headers: {
      ...restHeaders(env),
      Prefer: "resolution=merge-duplicates",
    },
    body: JSON.stringify({
      id: tableId,
      club_id: config.clubId ?? null,
      host_id: hostId,
      name: config.name,
      status,
      config,
      has_password: config.hasPassword,
      ...(status === "closed" ? { closed_at: new Date().toISOString() } : {}),
    }),
  });
}

export async function syncLedgerToSupabase(
  env: Env,
  tableId: string,
  clubId: string | null | undefined,
  entries: SessionLedgerEntry[],
  sessionMonth: string
): Promise<void> {
  if (!isSupabaseConfigured(env) || entries.length === 0) return;
  const rows = entries.map((e) => ({
    table_id: tableId,
    club_id: clubId ?? null,
    user_id: e.userId,
    display_name: e.displayName,
    total_buy_in: e.totalBuyIn,
    total_buy_out: e.totalBuyOut,
    final_stack: e.currentStack,
    hands_played: e.handsPlayed,
    vpip_hands: e.vpipHands,
    pfr_hands: e.pfrHands,
    session_month: sessionMonth,
    updated_at: new Date().toISOString(),
  }));

  await fetch(`${restBase(env)}/session_ledgers?on_conflict=table_id,user_id`, {
    method: "POST",
    headers: {
      ...restHeaders(env),
      Prefer: "resolution=merge-duplicates",
    },
    body: JSON.stringify(rows),
  });
}

export async function syncHandHistoryToSupabase(
  env: Env,
  tableId: string,
  clubId: string | null | undefined,
  hand: HandHistoryRecord
): Promise<void> {
  if (!isSupabaseConfigured(env)) return;
  await fetch(`${restBase(env)}/hand_histories?on_conflict=table_id,hand_number`, {
    method: "POST",
    headers: {
      ...restHeaders(env),
      Prefer: "resolution=merge-duplicates",
    },
    body: JSON.stringify({
      table_id: tableId,
      club_id: clubId ?? null,
      hand_number: hand.handNumber,
      small_blind: hand.smallBlind,
      big_blind: hand.bigBlind,
      ante: hand.ante,
      ante_type: hand.anteType,
      pot_total: hand.potTotal,
      board: hand.board,
      winners: hand.winners,
      summary: hand.summary,
      actions: hand.actions,
      played_at: hand.playedAt,
    }),
  });
}

export async function listUserClubsFromSupabase(
  env: Env,
  userId: string
): Promise<ClubProfile[]> {
  const res = await fetch(
    `${restBase(env)}/club_members?user_id=eq.${encodeURIComponent(userId)}&select=role,clubs(*)`,
    { headers: restHeaders(env) }
  );
  if (!res.ok) throw new Error("Failed to load clubs from Supabase");
  const rows = (await res.json()) as Array<{
    role: "owner" | "admin" | "member";
    clubs: {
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
    } | null;
  }>;

  return rows
    .filter((r) => r.clubs !== null)
    .map((r) => ({
      id: r.clubs!.id,
      name: r.clubs!.name,
      inviteCode: r.clubs!.invite_code,
      ownerId: r.clubs!.owner_id,
      role: r.role,
      defaultSb: r.clubs!.default_sb,
      defaultBb: r.clubs!.default_bb,
      defaultAnte: r.clubs!.default_ante,
      defaultAnteType: r.clubs!.default_ante_type,
      defaultMinBuyIn: r.clubs!.default_min_buyin,
      defaultMaxBuyIn: r.clubs!.default_max_buyin,
      defaultMaxSeats: r.clubs!.default_max_seats,
      defaultTurnTimer: r.clubs!.default_turn_timer,
      defaultTimeBank: r.clubs!.default_time_bank,
    }));
}

export async function createClubInSupabase(
  env: Env,
  userId: string,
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
  const res = await fetch(`${restBase(env)}/clubs`, {
    method: "POST",
    headers: {
      ...restHeaders(env),
      Prefer: "return=representation",
    },
    body: JSON.stringify({
      name: payload.name,
      invite_code: payload.inviteCode,
      owner_id: userId,
      default_sb: payload.defaultSb,
      default_bb: payload.defaultBb,
      default_ante: payload.defaultAnte,
      default_ante_type: payload.defaultAnteType,
      default_min_buyin: payload.defaultMinBuyIn,
      default_max_buyin: payload.defaultMaxBuyIn,
      default_max_seats: payload.defaultMaxSeats,
      default_turn_timer: payload.defaultTurnTimer,
      default_time_bank: payload.defaultTimeBank,
    }),
  });
  if (!res.ok) throw new Error(await res.text());
  const created = (await res.json()) as Array<{ id: string }>;
  const clubId = created[0].id;

  await fetch(`${restBase(env)}/club_members`, {
    method: "POST",
    headers: restHeaders(env),
    body: JSON.stringify({
      club_id: clubId,
      user_id: userId,
      role: "owner",
    }),
  });

  return {
    id: clubId,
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

export async function joinClubByInviteInSupabase(
  env: Env,
  userId: string,
  inviteCode: string
): Promise<ClubProfile> {
  const findRes = await fetch(
    `${restBase(env)}/clubs?invite_code=eq.${encodeURIComponent(inviteCode)}&select=*`,
    { headers: restHeaders(env) }
  );
  if (!findRes.ok) throw new Error("Failed to lookup club");
  const clubs = (await findRes.json()) as Array<{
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
  }>;
  if (!clubs[0]) throw new Error("Invalid club invite code");
  const club = clubs[0];

  await fetch(`${restBase(env)}/club_members?on_conflict=club_id,user_id`, {
    method: "POST",
    headers: {
      ...restHeaders(env),
      Prefer: "resolution=ignore-duplicates",
    },
    body: JSON.stringify({
      club_id: club.id,
      user_id: userId,
      role: club.owner_id === userId ? "owner" : "member",
    }),
  });

  return {
    id: club.id,
    name: club.name,
    inviteCode: club.invite_code,
    ownerId: club.owner_id,
    role: club.owner_id === userId ? "owner" : "member",
    defaultSb: club.default_sb,
    defaultBb: club.default_bb,
    defaultAnte: club.default_ante,
    defaultAnteType: club.default_ante_type,
    defaultMinBuyIn: club.default_min_buyin,
    defaultMaxBuyIn: club.default_max_buyin,
    defaultMaxSeats: club.default_max_seats,
    defaultTurnTimer: club.default_turn_timer,
    defaultTimeBank: club.default_time_bank,
  };
}

export async function updateClubDefaultsInSupabase(
  env: Env,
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
  const memberRes = await fetch(
    `${restBase(env)}/club_members?club_id=eq.${encodeURIComponent(clubId)}&user_id=eq.${encodeURIComponent(userId)}&select=role`,
    { headers: restHeaders(env) }
  );
  const members = (await memberRes.json()) as Array<{ role: string }>;
  if (!members[0] || !["owner", "admin"].includes(members[0].role)) {
    throw new Error("Only club owner or admin can update defaults");
  }

  const body: Record<string, unknown> = {};
  if (updates.name !== undefined) body.name = updates.name;
  if (updates.defaultSb !== undefined) body.default_sb = updates.defaultSb;
  if (updates.defaultBb !== undefined) body.default_bb = updates.defaultBb;
  if (updates.defaultAnte !== undefined) body.default_ante = updates.defaultAnte;
  if (updates.defaultAnteType !== undefined) body.default_ante_type = updates.defaultAnteType;
  if (updates.defaultMinBuyIn !== undefined) body.default_min_buyin = updates.defaultMinBuyIn;
  if (updates.defaultMaxBuyIn !== undefined) body.default_max_buyin = updates.defaultMaxBuyIn;
  if (updates.defaultMaxSeats !== undefined) body.default_max_seats = updates.defaultMaxSeats;
  if (updates.defaultTurnTimer !== undefined) body.default_turn_timer = updates.defaultTurnTimer;
  if (updates.defaultTimeBank !== undefined) body.default_time_bank = updates.defaultTimeBank;

  await fetch(`${restBase(env)}/clubs?id=eq.${encodeURIComponent(clubId)}`, {
    method: "PATCH",
    headers: restHeaders(env),
    body: JSON.stringify(body),
  });
}

export async function getClubLedgerFromSupabase(
  env: Env,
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
  const filter =
    month === "all"
      ? `club_id=eq.${encodeURIComponent(clubId)}`
      : `club_id=eq.${encodeURIComponent(clubId)}&session_month=eq.${encodeURIComponent(month)}`;

  const [ledgerRes, settleRes, tablesRes] = await Promise.all([
    fetch(`${restBase(env)}/session_ledgers?${filter}&select=*`, { headers: restHeaders(env) }),
    fetch(
      `${restBase(env)}/club_settlements?club_id=eq.${encodeURIComponent(clubId)}&order=settled_at.desc`,
      { headers: restHeaders(env) }
    ),
    fetch(
      `${restBase(env)}/poker_tables?club_id=eq.${encodeURIComponent(clubId)}&order=created_at.desc&limit=50`,
      { headers: restHeaders(env) }
    ),
  ]);

  const rawRows = (await ledgerRes.json()) as Array<{
    table_id: string;
    club_id: string;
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
  }>;

  const byUser = new Map<string, MonthlyClubLedgerRow & { tableIds: Set<string> }>();
  const byTable = new Map<string, { playerCount: number; totalBuyIn: number; month: string }>();

  for (const r of rawRows) {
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

    const tbl = byTable.get(r.table_id) ?? { playerCount: 0, totalBuyIn: 0, month: r.session_month };
    tbl.playerCount += 1;
    tbl.totalBuyIn += r.total_buy_in;
    byTable.set(r.table_id, tbl);
  }

  const rawSettles = (await settleRes.json()) as Array<{
    id: string;
    club_id: string;
    from_user_id: string;
    to_user_id: string;
    amount_chips: number;
    note: string | null;
    settled_at: string;
    recorded_by: string;
  }>;

  const rawTables = (await tablesRes.json()) as Array<{
    id: string;
    name: string;
    created_at: string;
  }>;

  const nameLookup = new Map<string, string>();
  for (const row of byUser.values()) {
    nameLookup.set(row.userId, row.displayName);
  }

  return {
    rows: Array.from(byUser.values()).map(({ tableIds: _t, ...rest }) => rest),
    settlements: rawSettles.map((s) => ({
      id: s.id,
      clubId: s.club_id,
      fromUserId: s.from_user_id,
      fromDisplayName: nameLookup.get(s.from_user_id) ?? s.from_user_id,
      toUserId: s.to_user_id,
      toDisplayName: nameLookup.get(s.to_user_id) ?? s.to_user_id,
      amountChips: s.amount_chips,
      note: s.note,
      settledAt: s.settled_at,
      recordedBy: s.recorded_by,
    })),
    sessions: rawTables.map((t) => {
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

export async function recordSettlementInSupabase(
  env: Env,
  payload: {
    clubId: string;
    fromUserId: string;
    toUserId: string;
    amountChips: number;
    note?: string;
    recordedBy: string;
  }
): Promise<ClubSettlementRecord> {
  const res = await fetch(`${restBase(env)}/club_settlements`, {
    method: "POST",
    headers: {
      ...restHeaders(env),
      Prefer: "return=representation",
    },
    body: JSON.stringify({
      club_id: payload.clubId,
      from_user_id: payload.fromUserId,
      to_user_id: payload.toUserId,
      amount_chips: payload.amountChips,
      note: payload.note ?? null,
      recorded_by: payload.recordedBy,
    }),
  });
  if (!res.ok) throw new Error(await res.text());
  const rows = (await res.json()) as Array<{
    id: string;
    club_id: string;
    from_user_id: string;
    to_user_id: string;
    amount_chips: number;
    note: string | null;
    settled_at: string;
    recorded_by: string;
  }>;
  const r = rows[0];
  return {
    id: r.id,
    clubId: r.club_id,
    fromUserId: r.from_user_id,
    toUserId: r.to_user_id,
    amountChips: r.amount_chips,
    note: r.note,
    settledAt: r.settled_at,
    recordedBy: r.recorded_by,
  };
}

export async function listActiveTablesFromSupabase(
  env: Env,
  clubId?: string
): Promise<ActiveTableSummary[]> {
  const filter = clubId
    ? `status=eq.active&club_id=eq.${encodeURIComponent(clubId)}`
    : `status=eq.active`;
  const res = await fetch(
    `${restBase(env)}/poker_tables?${filter}&order=created_at.desc&limit=30`,
    { headers: restHeaders(env) }
  );
  if (!res.ok) return [];
  const rows = (await res.json()) as Array<{
    id: string;
    name: string;
    club_id: string | null;
    host_id: string;
    config: TableConfig;
    has_password: boolean;
    status: "active" | "closed";
    created_at: string;
  }>;
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    clubId: r.club_id,
    hostId: r.host_id,
    hostName: "Host",
    smallBlind: r.config.smallBlind,
    bigBlind: r.config.bigBlind,
    ante: r.config.ante,
    anteType: r.config.anteType,
    maxSeats: r.config.maxSeats,
    seatedCount: 0,
    hasPassword: r.has_password,
    status: r.status,
    createdAt: r.created_at,
  }));
}
