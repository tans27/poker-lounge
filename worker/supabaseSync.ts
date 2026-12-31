import type { HandHistoryRecord, TableConfig } from "../shared/types.ts";

/**
 * Copies every table, ledger and hand to Supabase.
 *
 * Changes wait in a queue inside the local store and leave it only once
 * Supabase has accepted them, so an outage delays the copy but loses nothing.
 * Tables and ledgers are read when they are sent: many changes make one save.
 */

type Kind = "delete" | "table" | "ledger" | "hand";

interface QueueRow {
  [column: string]: SqlStorageValue;
  seq: number;
  kind: Kind;
  table_id: string;
  item: string;
  payload: string | null;
  attempts: number;
}

export interface CopyStatus {
  waiting: Record<Kind, number>;
  failing: number;
  lastError: string | null;
}

const UPSERTS = {
  table: { path: "poker_tables", conflict: "id" },
  ledger: { path: "session_ledgers", conflict: "table_id,user_id" },
  hand: { path: "hand_histories", conflict: "table_id,hand_number" },
} as const;

const BATCH_SIZE = 50;
/** Workers limit how many requests one run may make. */
const MAX_REQUESTS_PER_FLUSH = 40;
const FIRST_RETRY_MS = 15_000;
const MAX_RETRY_MS = 60 * 60 * 1000;
const UUID_RE = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** A ledger or hand cannot be saved before its table. */
const NOT_BLOCKED = `(q.kind IN ('delete', 'table') OR NOT EXISTS (
  SELECT 1 FROM supabase_queue t WHERE t.kind = 'table' AND t.table_id = q.table_id
))`;

type SendResult = { ok: true } | { ok: false; rejected: boolean; error: string };

export class SupabaseCopy {
  private requestsLeft = 0;

  constructor(
    private readonly sql: SqlStorage,
    private readonly url: string,
    private readonly key: string,
    private readonly now: () => number = Date.now
  ) {
    // AUTOINCREMENT: a change queued during a send gets a new seq, so
    // finishing the older send does not remove it.
    sql.exec(`
      CREATE TABLE IF NOT EXISTS supabase_queue (
        seq INTEGER PRIMARY KEY AUTOINCREMENT,
        kind TEXT NOT NULL,
        table_id TEXT NOT NULL,
        item TEXT NOT NULL,
        payload TEXT,
        attempts INTEGER NOT NULL DEFAULT 0,
        next_at INTEGER NOT NULL DEFAULT 0,
        last_error TEXT,
        UNIQUE (kind, table_id, item)
      )
    `);
  }

  /** False for local dev players: Supabase only knows real accounts. */
  queueTable(tableId: string): boolean {
    if (!this.canCopy(tableId)) return false;
    this.enqueue("table", tableId);
    return true;
  }

  queueLedgers(tableId: string, userIds: string[]): void {
    if (!this.canCopy(tableId)) return;
    for (const userId of userIds) {
      if (UUID_RE.test(userId)) this.enqueue("ledger", tableId, userId);
    }
  }

  queueHand(tableId: string, hand: HandHistoryRecord): void {
    if (!this.canCopy(tableId)) return;
    this.enqueue("hand", tableId, String(hand.handNumber), JSON.stringify(hand));
  }

  /** Supabase deletes the ledgers and hands along with the table. */
  queueDelete(tableId: string): void {
    this.sql.exec(`DELETE FROM supabase_queue WHERE table_id = ?`, tableId);
    this.enqueue("delete", tableId);
  }

  /** When the queue next needs a flush, or null when it is empty. */
  nextFlushAt(): number | null {
    return this.sql
      .exec<{ at: number | null }>(
        `SELECT MIN(next_at) AS at FROM supabase_queue q WHERE ${NOT_BLOCKED}`
      )
      .one().at;
  }

  status(): CopyStatus {
    const waiting = { delete: 0, table: 0, ledger: 0, hand: 0 };
    for (const row of this.sql.exec<{ kind: Kind; total: number }>(
      `SELECT kind, COUNT(*) AS total FROM supabase_queue GROUP BY kind`
    )) {
      waiting[row.kind] = row.total;
    }
    const failed = this.sql
      .exec<{ last_error: string }>(
        `SELECT last_error FROM supabase_queue WHERE last_error IS NOT NULL ORDER BY seq DESC`
      )
      .toArray();
    return { waiting, failing: failed.length, lastError: failed[0]?.last_error ?? null };
  }

  /** Sends what is due. Tables go first: their ledgers and hands refer to them. */
  async flush(): Promise<void> {
    this.requestsLeft = MAX_REQUESTS_PER_FLUSH;
    for (const kind of ["delete", "table", "ledger", "hand"] as const) {
      for (;;) {
        const rows = this.dueRows(kind);
        if (rows.length === 0) break;
        if (!(await this.sendRows(kind, rows))) return;
      }
    }
  }

  private canCopy(tableId: string): boolean {
    const table = this.sql
      .exec<{ host_id: string }>(`SELECT host_id FROM tables WHERE id = ?`, tableId)
      .toArray()[0];
    return table !== undefined && UUID_RE.test(table.host_id);
  }

  private enqueue(kind: Kind, tableId: string, item = "", payload: string | null = null): void {
    this.sql.exec(
      `INSERT OR REPLACE INTO supabase_queue (kind, table_id, item, payload, next_at)
       VALUES (?, ?, ?, ?, ?)`,
      kind,
      tableId,
      item,
      payload,
      this.now()
    );
  }

  private dueRows(kind: Kind): QueueRow[] {
    return this.sql
      .exec<QueueRow>(
        `SELECT seq, kind, table_id, item, payload, attempts FROM supabase_queue q
         WHERE kind = ? AND next_at <= ? AND ${NOT_BLOCKED}
         ORDER BY seq LIMIT ?`,
        kind,
        this.now(),
        BATCH_SIZE
      )
      .toArray();
  }

  /** False when the flush should stop: Supabase is unreachable, or no requests are left. */
  private async sendRows(kind: Kind, rows: QueueRow[]): Promise<boolean> {
    const ready: Array<{ row: QueueRow; record: Record<string, unknown> | null }> = [];
    for (const row of rows) {
      const record = kind === "delete" ? null : this.buildRecord(row);
      if (kind !== "delete" && !record) this.finish(row);
      else ready.push({ row, record });
    }
    if (ready.length === 0) return true;
    if (this.requestsLeft <= 0) return false;
    this.requestsLeft -= 1;

    const result =
      kind === "delete"
        ? await this.request(
            "DELETE",
            `poker_tables?id=in.(${ready.map(({ row }) => encodeURIComponent(row.table_id)).join(",")})`
          )
        : await this.request(
            "POST",
            `${UPSERTS[kind].path}?on_conflict=${UPSERTS[kind].conflict}`,
            ready.map(({ record }) => record)
          );

    if (result.ok) {
      for (const { row } of ready) this.finish(row);
      return true;
    }
    // One bad row rejects its whole batch, so narrow it down and save the rest.
    if (result.rejected && ready.length > 1) {
      const sent = ready.map(({ row }) => row);
      const half = Math.ceil(sent.length / 2);
      return (
        (await this.sendRows(kind, sent.slice(0, half))) &&
        (await this.sendRows(kind, sent.slice(half)))
      );
    }
    console.error(
      `Supabase copy failed: ${kind} ${ready[0].row.table_id} (${ready.length}): ${result.error}`
    );
    for (const { row } of ready) this.retryLater(row, result.error);
    return result.rejected;
  }

  private finish(row: QueueRow): void {
    this.sql.exec(`DELETE FROM supabase_queue WHERE seq = ?`, row.seq);
  }

  private retryLater(row: QueueRow, error: string): void {
    const delay = Math.min(MAX_RETRY_MS, FIRST_RETRY_MS * 2 ** Math.min(row.attempts, 20));
    this.sql.exec(
      `UPDATE supabase_queue SET attempts = attempts + 1, next_at = ?, last_error = ? WHERE seq = ?`,
      this.now() + delay,
      error,
      row.seq
    );
  }

  private async request(method: string, path: string, body?: unknown): Promise<SendResult> {
    try {
      const res = await fetch(`${this.url.replace(/\/$/, "")}/rest/v1/${path}`, {
        method,
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.key}`,
          apikey: this.key,
          Prefer: "resolution=merge-duplicates,return=minimal",
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(15_000),
      });
      const text = await res.text();
      if (res.ok) return { ok: true };
      return {
        ok: false,
        // These are about the data itself. Anything else would fail for every row.
        rejected: [400, 409, 422].includes(res.status),
        error: `${res.status} ${text.slice(0, 300)}`,
      };
    } catch (err) {
      return { ok: false, rejected: false, error: err instanceof Error ? err.message : "Network error" };
    }
  }

  /**
   * club_id stays empty: clubs are not copied, and Supabase would reject a
   * table whose club it does not know. The id is still inside `config`.
   */
  private buildRecord(row: QueueRow): Record<string, unknown> | null {
    if (row.kind === "table") {
      const t = this.sql
        .exec<{
          host_id: string;
          host_name: string;
          name: string;
          config_json: string;
          status: string;
          created_at: string;
          last_activity_at: string | null;
        }>(
          `SELECT host_id, host_name, name, config_json, status, created_at, last_activity_at
           FROM tables WHERE id = ?`,
          row.table_id
        )
        .toArray()[0];
      if (!t) return null;
      const config = JSON.parse(t.config_json) as TableConfig;
      const lastActivityAt = t.last_activity_at ?? t.created_at;
      const closed = t.status === "inactive";
      return {
        id: row.table_id,
        club_id: null,
        host_id: t.host_id,
        host_name: t.host_name,
        name: t.name,
        status: closed ? "closed" : "active",
        config,
        has_password: Boolean(config.hasPassword),
        created_at: t.created_at,
        last_activity_at: lastActivityAt,
        closed_at: closed ? lastActivityAt : null,
      };
    }

    if (row.kind === "ledger") {
      const l = this.sql
        .exec<Record<string, SqlStorageValue>>(
          `SELECT l.table_id, l.user_id, l.display_name, l.total_buy_in, l.total_buy_out,
                  l.final_stack, l.hands_played, l.vpip_hands, l.pfr_hands, l.session_month,
                  t.created_at AS joined_at,
                  COALESCE(t.last_activity_at, t.created_at) AS updated_at
           FROM session_ledgers l JOIN tables t ON t.id = l.table_id
           WHERE l.table_id = ? AND l.user_id = ?`,
          row.table_id,
          row.item
        )
        .toArray()[0];
      return l ? { ...l, club_id: null } : null;
    }

    if (!row.payload) return null;
    const hand = JSON.parse(row.payload) as HandHistoryRecord;
    return {
      table_id: row.table_id,
      club_id: null,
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
      players: hand.players ?? null,
      dealer_seat: hand.dealerSeat ?? null,
      max_seats: hand.maxSeats ?? null,
    };
  }
}
