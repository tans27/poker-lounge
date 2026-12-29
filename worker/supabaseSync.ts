import type {
  ActiveTableSummary,
  HandHistoryRecord,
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
    status: r.status === "closed" ? "inactive" : "active",
    createdAt: r.created_at,
  }));
}
