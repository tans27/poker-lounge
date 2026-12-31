import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HandHistoryRecord } from "../../shared/types.ts";
import { signUsernameToken, verifyUsernameToken } from "../auth.ts";
import { SupabaseCopy } from "../supabaseSync.ts";

const HOST = "a0000000-0000-4000-8000-000000000001";
const GUEST = "a0000000-0000-4000-8000-000000000002";

type Row = Record<string, unknown>;

/** Runs the queue's SQL on a real SQLite database. */
function sqlStorage(db: DatabaseSync): SqlStorage {
  return {
    exec(query: string, ...params: Array<string | number | null>) {
      if (/^\s*CREATE/.test(query)) {
        db.exec(query);
        return [];
      }
      const rows = db.prepare(query).all(...params);
      return Object.assign(rows, { toArray: () => rows, one: () => rows[0] });
    },
  } as unknown as SqlStorage;
}

function hand(handNumber: number): HandHistoryRecord {
  return {
    handNumber,
    smallBlind: 10,
    bigBlind: 20,
    ante: 0,
    anteType: "none",
    potTotal: 60,
    board: [],
    winners: [],
    summary: `Hand ${handNumber}`,
    actions: [],
    playedAt: "2026-12-20T10:00:00.000Z",
    players: [],
    dealerSeat: 3,
    maxSeats: 9,
  };
}

describe("copying games to Supabase", () => {
  let db: DatabaseSync;
  let clock: number;
  let copy: SupabaseCopy;
  let saved: { poker_tables: Map<string, Row>; session_ledgers: Map<string, Row>; hand_histories: Map<string, Row> };
  let calls: string[];
  let outage: number | "network" | null;
  let badHand: number | null;
  let duringRequest: (() => void) | null;

  function addTable(id: string, hostId = HOST, status = "active") {
    db.prepare(
      `INSERT INTO tables VALUES (?, ?, 'Host', 'Friday', '{"hasPassword":true,"clubId":"c1"}', ?, '2026-12-20T09:00:00.000Z', '2026-12-20T12:00:00.000Z')`
    ).run(id, hostId, status);
  }
  function addLedger(tableId: string, userId: string, stack = 500) {
    db.prepare(
      `INSERT OR REPLACE INTO session_ledgers VALUES (?, ?, 'P', 400, 0, ?, 5, 2, 1, '2026-12')`
    ).run(tableId, userId, stack);
  }

  beforeEach(() => {
    db = new DatabaseSync(":memory:");
    db.exec(`
      CREATE TABLE tables (id TEXT PRIMARY KEY, host_id TEXT, host_name TEXT, name TEXT,
        config_json TEXT, status TEXT, created_at TEXT, last_activity_at TEXT);
      CREATE TABLE session_ledgers (table_id TEXT, user_id TEXT, display_name TEXT,
        total_buy_in INTEGER, total_buy_out INTEGER, final_stack INTEGER, hands_played INTEGER,
        vpip_hands INTEGER, pfr_hands INTEGER, session_month TEXT, PRIMARY KEY (table_id, user_id));
    `);
    clock = 1_000_000;
    copy = new SupabaseCopy(sqlStorage(db), "https://db.example/", "key", () => clock);
    saved = { poker_tables: new Map(), session_ledgers: new Map(), hand_histories: new Map() };
    calls = [];
    outage = null;
    badHand = null;
    duringRequest = null;
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("fetch", async (input: string, init: RequestInit) => {
      const url = new URL(input);
      const name = url.pathname.split("/").pop() as keyof typeof saved;
      calls.push(`${init.method} ${name}`);
      duringRequest?.();
      if (outage === "network") throw new Error("offline");
      if (outage) return new Response("down", { status: outage });
      if (init.method === "DELETE") {
        const ids = url.searchParams.get("id")!.slice(4, -1).split(",");
        for (const id of ids) {
          saved.poker_tables.delete(id);
          for (const child of [saved.session_ledgers, saved.hand_histories]) {
            for (const [key, row] of child) if (row.table_id === id) child.delete(key);
          }
        }
        return new Response(null, { status: 204 });
      }
      const rows = JSON.parse(String(init.body)) as Row[];
      const rejected = rows.some(
        (r) =>
          (name !== "poker_tables" && !saved.poker_tables.has(String(r.table_id))) ||
          (name === "hand_histories" && r.hand_number === badHand)
      );
      if (rejected) return new Response("rejected", { status: 409 });
      for (const r of rows) {
        saved[name].set(String(r.id ?? `${r.table_id}:${r.user_id ?? r.hand_number}`), r);
      }
      return new Response(null, { status: 201 });
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("saves the table before its ledgers and hands, with the original dates", async () => {
    addTable("t1", HOST, "inactive");
    addLedger("t1", GUEST);
    copy.queueHand("t1", hand(1));
    copy.queueLedgers("t1", [GUEST]);
    copy.queueTable("t1");
    await copy.flush();

    expect(calls).toEqual(["POST poker_tables", "POST session_ledgers", "POST hand_histories"]);
    expect(saved.poker_tables.get("t1")).toMatchObject({
      status: "closed",
      club_id: null,
      has_password: true,
      created_at: "2026-12-20T09:00:00.000Z",
      closed_at: "2026-12-20T12:00:00.000Z",
    });
    expect(saved.hand_histories.get("t1:1")).toMatchObject({
      played_at: "2026-12-20T10:00:00.000Z",
      players: [],
      dealer_seat: 3,
      max_seats: 9,
    });
    // Postgres works this one out and refuses a value for it
    expect(saved.session_ledgers.get(`t1:${GUEST}`)).not.toHaveProperty("net_chips");
    expect(copy.nextFlushAt()).toBeNull();
  });

  it.each([503, 401, "network"] as const)("keeps everything through an outage (%s)", async (kind) => {
    addTable("t1");
    copy.queueTable("t1");
    copy.queueHand("t1", hand(1));
    outage = kind;
    await copy.flush();
    expect(calls).toHaveLength(1);
    expect(copy.status()).toMatchObject({ waiting: { table: 1, hand: 1 }, failing: 1 });
    // The blocked hand must not wake the queue before the table is retried
    expect(copy.nextFlushAt()).toBe(clock + 15_000);

    outage = null;
    clock += 15_000;
    await copy.flush();
    expect(saved.hand_histories.size).toBe(1);
    expect(copy.nextFlushAt()).toBeNull();
  });

  it("saves the good hands around a rejected one, and retries that one less often", async () => {
    addTable("t1");
    copy.queueTable("t1");
    for (let n = 1; n <= 30; n++) copy.queueHand("t1", hand(n));
    badHand = 17;
    await copy.flush();
    expect(saved.hand_histories.size).toBe(29);
    expect(copy.status()).toMatchObject({ waiting: { hand: 1 }, failing: 1 });

    clock += 15_000;
    await copy.flush();
    expect(copy.nextFlushAt()).toBe(clock + 30_000);
  });

  it("keeps a change that arrives while the older one is being sent", async () => {
    addTable("t1");
    addLedger("t1", HOST, 500);
    copy.queueTable("t1");
    await copy.flush();
    copy.queueLedgers("t1", [HOST]);
    duringRequest = () => {
      duringRequest = null;
      addLedger("t1", HOST, 900);
      copy.queueLedgers("t1", [HOST]);
    };
    await copy.flush();
    expect(saved.session_ledgers.get(`t1:${HOST}`)).toMatchObject({ final_stack: 900 });
  });

  it("makes no duplicates when the import is repeated", async () => {
    addTable("t1");
    addLedger("t1", HOST);
    for (let run = 0; run < 2; run++) {
      copy.queueTable("t1");
      copy.queueLedgers("t1", [HOST]);
      copy.queueHand("t1", hand(1));
      copy.queueHand("t1", hand(1));
      await copy.flush();
    }
    expect([saved.poker_tables.size, saved.session_ledgers.size, saved.hand_histories.size]).toEqual([1, 1, 1]);
  });

  it("stays within the request limit and finishes on later runs", async () => {
    addTable("t1");
    copy.queueTable("t1");
    for (let n = 1; n <= 2500; n++) copy.queueHand("t1", hand(n));
    await copy.flush();
    expect(calls).toHaveLength(40);
    await copy.flush();
    expect(saved.hand_histories.size).toBe(2500);
  });

  it("removes a deleted table and whatever was still waiting for it", async () => {
    addTable("t1");
    copy.queueTable("t1");
    copy.queueHand("t1", hand(1));
    await copy.flush();
    copy.queueHand("t1", hand(2));
    db.exec(`DELETE FROM tables`);
    copy.queueDelete("t1");
    await copy.flush();
    expect([saved.poker_tables.size, saved.hand_histories.size]).toEqual([0, 0]);
    expect(copy.nextFlushAt()).toBeNull();
  });

  it("skips local dev players, who have no Supabase account", () => {
    addTable("dev", "dev-user-1");
    expect(copy.queueTable("dev")).toBe(false);
    copy.queueHand("dev", hand(1));
    expect(copy.nextFlushAt()).toBeNull();
  });
});

it("keeps everyone signed in when the Supabase key is added", async () => {
  const store = {
    getOrCreateAuthSecret: async () => "stored-secret",
    getProfileOverride: async () => null,
  };
  const env = { LOCAL_STORE: { getByName: () => store } } as unknown as Env;
  const token = await signUsernameToken(
    { sub: HOST, username: "host", displayName: "Host", exp: Date.now() + 60_000 } as Parameters<
      typeof signUsernameToken
    >[0],
    env
  );
  const user = await verifyUsernameToken(token, { ...env, SUPABASE_SERVICE_ROLE_KEY: "new-key" });
  expect(user?.userId).toBe(HOST);
});
