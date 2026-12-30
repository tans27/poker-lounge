import { DurableObject } from "cloudflare:workers";
import type {
  ActiveTableSummary,
  ChatMessage,
  ClientMessage,
  EmojiReaction,
  HandHistoryRecord,
  PendingRequest,
  ServerMessage,
  TableConfig,
  TableLifecycleStatus,
} from "../shared/types.ts";
import { computeTableLifecycleStatus } from "../shared/tableStatus.ts";
import {
  applyAction,
  applyBustedRebuy,
  applyTimeout,
  canStartHand,
  createInitialTableState,
  getRebuyEligibility,
  requestEndTable,
  requestPause,
  resumeClock,
  revealRabbitHunt,
  runPendingStep,
  sanitizeStateForViewer,
  seatPlayer,
  setShowOption,
  showFoldedCards,
  resumeGameIfReady,
  standUpSeat,
  startHand,
  syncAutoStartEligibility,
  syncLedgerStacks,
  type TableEngineState,
} from "../shared/engine.ts";
import {
  DEFAULT_NEXT_HAND_DELAY_SECONDS,
  nextHandDelaySeconds,
  normalizeGameSpeed,
} from "../shared/pacing.ts";
import { authenticateRequest, isSupabaseConfigured, type AuthUser } from "./auth.ts";
import {
  syncHandHistoryToSupabase,
  syncLedgerToSupabase,
  syncTableRecordToSupabase,
} from "./supabaseSync.ts";

interface WsAttachment {
  userId: string;
  displayName: string;
  avatarUrl: string | null;
}

async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export class PokerTableDO extends DurableObject<Env> {
  private state: TableEngineState | null = null;
  private passwordHash: string | null = null;
  private hostName = "Host";
  private createdAt = new Date().toISOString();
  private sessionMonth = new Date().toISOString().slice(0, 7);
  private lastActivityAt = Date.now();
  private emptySince: number | null = Date.now();
  private archived = false;
  private chatMessages: ChatMessage[] = [];

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS kv_state (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS hand_histories (
          hand_number INTEGER PRIMARY KEY,
          record TEXT NOT NULL
        );
      `);
      this.loadFromSql();
    });
  }

  private loadFromSql(): void {
    const rows = this.ctx.storage.sql
      .exec<{ key: string; value: string }>(`SELECT key, value FROM kv_state`)
      .toArray();
    for (const row of rows) {
      if (row.key === "engine") {
        this.state = JSON.parse(row.value) as TableEngineState;
      } else if (row.key === "meta") {
        const meta = JSON.parse(row.value) as {
          passwordHash: string | null;
          hostName: string;
          createdAt: string;
          sessionMonth: string;
          lastActivityAt?: number;
          emptySince?: number | null;
          archived?: boolean;
        };
        this.passwordHash = meta.passwordHash;
        this.hostName = meta.hostName;
        this.createdAt = meta.createdAt;
        this.sessionMonth = meta.sessionMonth;
        this.lastActivityAt = meta.lastActivityAt ?? (Date.parse(meta.createdAt) || Date.now());
        this.emptySince = meta.emptySince !== undefined ? meta.emptySince : null;
        this.archived = Boolean(meta.archived);
      } else if (row.key === "chat") {
        this.chatMessages = JSON.parse(row.value) as ChatMessage[];
      }
    }
  }

  private saveEngineState(): void {
    if (!this.state) return;
    this.ctx.storage.sql.exec(
      `INSERT OR REPLACE INTO kv_state (key, value) VALUES ('engine', ?)`,
      JSON.stringify(this.state)
    );
  }

  private saveMeta(): void {
    this.ctx.storage.sql.exec(
      `INSERT OR REPLACE INTO kv_state (key, value) VALUES ('meta', ?)`,
      JSON.stringify({
        passwordHash: this.passwordHash,
        hostName: this.hostName,
        createdAt: this.createdAt,
        sessionMonth: this.sessionMonth,
        lastActivityAt: this.lastActivityAt,
        emptySince: this.emptySince,
        archived: this.archived,
      })
    );
  }

  private getConnectedUserCount(): number {
    const connectedUsers = new Set<string>();
    for (const ws of this.ctx.getWebSockets()) {
      const att = ws.deserializeAttachment() as WsAttachment | null;
      if (att) connectedUsers.add(att.userId);
    }
    return connectedUsers.size;
  }

  private getLifecycleStatus(now = Date.now()): TableLifecycleStatus {
    const seatedCount = this.state ? this.state.seats.filter((s) => s !== null).length : 0;
    const status = computeTableLifecycleStatus(
      {
        status: this.archived || this.state?.endedByHost ? "inactive" : "active",
        createdAt: this.createdAt,
        lastActivityAt: this.lastActivityAt,
        emptySince: this.emptySince,
        connectedCount: this.getConnectedUserCount(),
        seatedCount,
      },
      now
    );
    if (status === "inactive" && !this.archived) {
      this.archived = true;
      this.saveMeta();
    }
    return status;
  }

  private saveChat(): void {
    this.ctx.storage.sql.exec(
      `INSERT OR REPLACE INTO kv_state (key, value) VALUES ('chat', ?)`,
      JSON.stringify(this.chatMessages)
    );
  }

  private saveHandHistory(hand: HandHistoryRecord): void {
    this.ctx.storage.sql.exec(
      `INSERT OR REPLACE INTO hand_histories (hand_number, record) VALUES (?, ?)`,
      hand.handNumber,
      JSON.stringify(hand)
    );
  }

  async initTable(
    tableId: string,
    config: TableConfig,
    hostUser: { userId: string; displayName: string },
    password?: string
  ): Promise<ActiveTableSummary> {
    if (!this.state) {
      this.state = createInitialTableState(tableId, config, hostUser.userId);
      this.hostName = hostUser.displayName;
      const now = Date.now();
      this.createdAt = new Date(now).toISOString();
      this.sessionMonth = this.createdAt.slice(0, 7);
      this.lastActivityAt = now;
      this.emptySince = now;
      this.archived = false;
      this.passwordHash = password ? await sha256Hex(password) : null;
      this.saveEngineState();
      this.saveMeta();
    }
    return (await this.getSummary())!;
  }

  async resetTable(): Promise<void> {
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.close(1000, "Table reset by admin");
      } catch {
        // ignore
      }
    }
    await this.ctx.storage.deleteAlarm();
    this.ctx.storage.sql.exec(`
      DELETE FROM kv_state;
      DELETE FROM hand_histories;
    `);
    this.state = null;
    this.passwordHash = null;
    this.chatMessages = [];
    this.archived = false;
  }

  async getSummary(): Promise<ActiveTableSummary | null> {
    if (!this.state) return null;
    const seatedCount = this.state.seats.filter((s) => s !== null).length;
    const connectedCount = this.getConnectedUserCount();
    const status = this.getLifecycleStatus();
    return {
      id: this.state.tableId,
      name: this.state.config.name,
      clubId: this.state.config.clubId ?? null,
      hostId: this.state.hostId,
      hostName: this.hostName,
      smallBlind: this.state.config.smallBlind,
      bigBlind: this.state.config.bigBlind,
      ante: this.state.config.ante,
      anteType: this.state.config.anteType,
      maxSeats: this.state.config.maxSeats,
      seatedCount,
      connectedCount,
      hasPassword: this.state.config.hasPassword,
      status,
      createdAt: this.createdAt,
      lastActivityAt: new Date(this.lastActivityAt).toISOString(),
      emptySince: this.emptySince !== null ? new Date(this.emptySince).toISOString() : null,
    };
  }

  async getHandHistories(limit = 50): Promise<HandHistoryRecord[]> {
    const rows = this.ctx.storage.sql
      .exec<{ record: string }>(
        `SELECT record FROM hand_histories ORDER BY hand_number DESC LIMIT ?`,
        limit
      )
      .toArray();
    return rows.map((r) => JSON.parse(r.record) as HandHistoryRecord);
  }

  async fetch(request: Request): Promise<Response> {
    const upgradeHeader = request.headers.get("Upgrade");
    if (upgradeHeader !== "websocket") {
      return new Response("Expected WebSocket upgrade", { status: 426 });
    }

    const user = await authenticateRequest(request, this.env);
    if (!user) {
      return new Response("Unauthorized", { status: 401 });
    }

    if (!this.state) {
      return new Response("Table not found", { status: 404 });
    }

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);

    this.ctx.acceptWebSocket(server);
    const attachment: WsAttachment = {
      userId: user.userId,
      displayName: user.displayName,
      avatarUrl: user.avatarUrl,
    };
    server.serializeAttachment(attachment);

    // A new avatar shows as soon as its owner is back at the table
    const ownSeat = this.state.seats.find((s) => s?.userId === user.userId);
    if (ownSeat && ownSeat.avatarUrl !== user.avatarUrl) {
      ownSeat.avatarUrl = user.avatarUrl;
      this.saveEngineState();
    }

    this.refreshConnectedStatus();
    if (!this.archived) {
      this.emptySince = null;
      this.saveMeta();
    }
    this.sendToSocket(server, {
      type: "chat_history",
      messages: this.chatMessages,
    });
    this.broadcastState();
    this.syncExternalStores();

    return new Response(null, { status: 101, webSocket: client });
  }

  private refreshConnectedStatus(): void {
    if (!this.state) return;
    const sockets = this.ctx.getWebSockets();
    const connectedUsers = new Set<string>();
    for (const ws of sockets) {
      const att = ws.deserializeAttachment() as WsAttachment | null;
      if (att) connectedUsers.add(att.userId);
    }

    let seatedUserCount = 0;
    for (const seat of this.state.seats) {
      if (seat) {
        seat.isConnected = connectedUsers.has(seat.userId);
        if (connectedUsers.has(seat.userId)) seatedUserCount++;
      }
    }
    this.state.spectatorCount = Math.max(0, connectedUsers.size - seatedUserCount);
  }

  private sendToSocket(ws: WebSocket, msg: ServerMessage): void {
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      // Socket closed
    }
  }

  private broadcastState(): void {
    if (!this.state) return;
    const tableStatus = this.getLifecycleStatus();
    const sockets = this.ctx.getWebSockets();
    for (const ws of sockets) {
      const att = ws.deserializeAttachment() as WsAttachment | null;
      if (!att) continue;
      const sanitized = {
        ...sanitizeStateForViewer(this.state, att.userId),
        tableStatus,
        serverNow: Date.now(),
      };
      this.sendToSocket(ws, { type: "state", state: sanitized });
    }
  }

  private broadcastMessage(msg: ServerMessage): void {
    const encoded = JSON.stringify(msg);
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.send(encoded);
      } catch {
        // Socket closed
      }
    }
  }

  private async scheduleNextAlarm(): Promise<void> {
    if (!this.state) return;
    if (this.state.paused || !this.state.gameStarted) {
      await this.ctx.storage.deleteAlarm();
      return;
    }
    if (this.state.pendingStep && this.state.stepDeadline) {
      await this.ctx.storage.setAlarm(this.state.stepDeadline);
      return;
    }
    if (this.state.turnDeadline !== null) {
      await this.ctx.storage.setAlarm(this.state.turnDeadline);
      return;
    }
    if (
      this.state.street === "showdown" &&
      this.state.showWindowDeadline !== null
    ) {
      await this.ctx.storage.setAlarm(this.state.showWindowDeadline);
      return;
    }
    await this.ctx.storage.deleteAlarm();
  }

  private syncExternalStores(completedHand?: HandHistoryRecord): void {
    if (!this.state) return;
    const snapshot = this.state;
    const entries = Object.values(snapshot.ledger);
    const seatedCount = snapshot.seats.filter((s) => s !== null).length;
    const connectedCount = this.getConnectedUserCount();
    const status = this.getLifecycleStatus();
    const lastActivityAtIso = new Date(this.lastActivityAt).toISOString();
    const emptySinceIso =
      this.emptySince !== null ? new Date(this.emptySince).toISOString() : null;

    const tasks: Promise<unknown>[] = [];

    // Update LocalStoreDO summary & monthly ledger
    const localStore = this.env.LOCAL_STORE.getByName("global");
    tasks.push(
      localStore.upsertTable(
        snapshot.tableId,
        snapshot.hostId,
        this.hostName,
        snapshot.config,
        seatedCount,
        status,
        {
          connectedCount,
          lastActivityAt: lastActivityAtIso,
          emptySince: emptySinceIso,
        }
      )
    );
    if (entries.length > 0) {
      tasks.push(
        localStore.upsertSessionLedgers(
          snapshot.tableId,
          snapshot.config.clubId,
          entries,
          this.sessionMonth
        )
      );
    }

    // Sync to Supabase when configured
    if (isSupabaseConfigured(this.env)) {
      tasks.push(
        syncTableRecordToSupabase(
          this.env,
          snapshot.tableId,
          snapshot.hostId,
          snapshot.config,
          status === "inactive" ? "closed" : "active"
        )
      );
      if (entries.length > 0) {
        tasks.push(
          syncLedgerToSupabase(
            this.env,
            snapshot.tableId,
            snapshot.config.clubId,
            entries,
            this.sessionMonth
          )
        );
      }
      if (completedHand) {
        tasks.push(
          syncHandHistoryToSupabase(
            this.env,
            snapshot.tableId,
            snapshot.config.clubId,
            completedHand
          )
        );
      }
    }

    this.ctx.waitUntil(Promise.allSettled(tasks));
  }

  private handleCompletedHand = (hand: HandHistoryRecord): void => {
    this.saveHandHistory(hand);
    this.broadcastMessage({ type: "hand_history", hand });
    this.syncExternalStores(hand);
  };

  private maybeStartNextHand(now: number): void {
    if (!this.state) return;
    if (this.state.street === "idle" && canStartHand(this.state)) {
      startHand(this.state, {
        now: () => now,
        onHandComplete: this.handleCompletedHand,
      });
    } else if (
      this.state.street === "showdown" &&
      this.state.showWindowDeadline === null &&
      canStartHand(this.state)
    ) {
      const uncontested = this.state.uncontestedWinnerSeat !== null;
      this.state.showWindowDeadline =
        now + nextHandDelaySeconds(this.state.config, uncontested) * 1000;
    }
  }

  async alarm(): Promise<void> {
    if (!this.state) return;
    const now = Date.now();

    if (this.state.pendingStep && this.state.stepDeadline && now >= this.state.stepDeadline) {
      runPendingStep(this.state, {
        now: () => now,
        onHandComplete: this.handleCompletedHand,
      });
      this.saveEngineState();
      this.broadcastState();
      await this.scheduleNextAlarm();
      return;
    }

    if (
      this.state.street !== "idle" &&
      this.state.street !== "showdown" &&
      this.state.turnDeadline !== null &&
      now >= this.state.turnDeadline
    ) {
      applyTimeout(this.state, {
        now: () => now,
        onHandComplete: this.handleCompletedHand,
      });
      this.saveEngineState();
      this.broadcastState();
      await this.scheduleNextAlarm();
      return;
    }

    if (
      this.state.street === "showdown" &&
      this.state.showWindowDeadline !== null &&
      now >= this.state.showWindowDeadline
    ) {
      this.state.showWindowDeadline = null;
      if (!this.state.paused && canStartHand(this.state)) {
        startHand(this.state, {
          now: () => now,
          onHandComplete: this.handleCompletedHand,
        });
      } else {
        this.state.street = "idle";
        syncAutoStartEligibility(this.state);
      }
      this.saveEngineState();
      this.broadcastState();
    }

    // Also re-arms the alarm if it fired before its deadline
    await this.scheduleNextAlarm();
  }

  async webSocketMessage(ws: WebSocket, rawMessage: string | ArrayBuffer): Promise<void> {
    if (!this.state) return;
    const att = ws.deserializeAttachment() as WsAttachment | null;
    if (!att) return;

    let msg: ClientMessage;
    try {
      const text =
        typeof rawMessage === "string"
          ? rawMessage
          : new TextDecoder().decode(rawMessage);
      msg = JSON.parse(text) as ClientMessage;
    } catch {
      this.sendToSocket(ws, { type: "error", message: "Invalid message payload" });
      return;
    }

    const now = Date.now();
    try {
      await this.handleClientMessage(att, msg, now);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Action failed";
      this.sendToSocket(ws, { type: "error", message });
    }
  }

  private processSingleApproval(
    state: TableEngineState,
    req: PendingRequest,
    now: number
  ): { ok: true } | { ok: false; error: string; stale?: boolean } {
    if (req.type === "seat") {
      if (state.seats.some((s) => s?.userId === req.userId)) {
        return { ok: true };
      }
      let targetSeat = req.seatIndex;
      if (
        targetSeat < 0 ||
        targetSeat >= state.config.maxSeats ||
        state.seats[targetSeat] !== null
      ) {
        targetSeat = state.seats.findIndex((s) => s === null);
      }
      if (targetSeat === -1) {
        return { ok: false, error: "Table is full — no empty seats available" };
      }
      seatPlayer(
        state,
        targetSeat,
        req.userId,
        req.displayName,
        req.avatarUrl,
        req.amount,
        now
      );
      return { ok: true };
    }

    const check = getRebuyEligibility(state, req.userId);
    if (!check.allowed) {
      return { ok: false, error: check.reason, stale: check.stale };
    }
    const addAmount = Math.min(req.amount, state.config.maxBuyIn);
    if (addAmount < state.config.minBuyIn) {
      return {
        ok: false,
        error: `Rebuy must be at least ${state.config.minBuyIn}`,
        stale: true,
      };
    }
    applyBustedRebuy(state, req.userId, addAmount, now);
    return { ok: true };
  }

  private async handleClientMessage(
    user: AuthUser | WsAttachment,
    msg: ClientMessage,
    now: number
  ): Promise<void> {
    const state = this.state!;
    if (this.getLifecycleStatus(now) === "inactive") {
      if (state.endedByHost) {
        throw new Error("The host ended this table. You can still view its history.");
      }
      throw new Error("This table closed after 24 hours without activity. You can still view its history.");
    }
    this.lastActivityAt = now;
    this.emptySince = null;
    this.saveMeta();
    const isHost = state.hostId === user.userId;

    switch (msg.type) {
      case "chat": {
        const text = msg.text.trim().slice(0, 300);
        if (!text) return;
        const chatMsg: ChatMessage = {
          id: crypto.randomUUID(),
          userId: user.userId,
          displayName: user.displayName,
          text,
          timestamp: now,
        };
        this.chatMessages.push(chatMsg);
        if (this.chatMessages.length > 100) {
          this.chatMessages.splice(0, this.chatMessages.length - 100);
        }
        this.saveChat();
        this.broadcastMessage({ type: "chat", message: chatMsg });
        return;
      }

      case "emoji_reaction": {
        const seat = state.seats.find((s) => s?.userId === user.userId);
        if (!seat) return;
        const target = state.seats.find((s) => s?.seatIndex === msg.targetSeatIndex);
        // The player just left: nobody to throw it at
        if (msg.targetSeatIndex !== undefined && !target) return;
        const reaction: EmojiReaction = {
          id: crypto.randomUUID(),
          seatIndex: seat.seatIndex,
          ...(target && target !== seat && { targetSeatIndex: target.seatIndex }),
          userId: user.userId,
          emoji: msg.emoji.slice(0, 8),
          timestamp: now,
        };
        this.broadcastMessage({ type: "emoji_reaction", reaction });
        return;
      }

      case "request_seat": {
        if (this.passwordHash && !isHost) {
          const suppliedHash = msg.password ? await sha256Hex(msg.password) : "";
          if (suppliedHash !== this.passwordHash) {
            throw new Error("Incorrect table password");
          }
        }
        const amount = Math.floor(msg.amount);
        if (
          amount < state.config.minBuyIn ||
          amount > state.config.maxBuyIn
        ) {
          throw new Error(
            `Buy-in must be between ${state.config.minBuyIn} and ${state.config.maxBuyIn}`
          );
        }
        if (state.seats.some((s) => s?.userId === user.userId)) {
          throw new Error("You are already seated");
        }
        if (
          msg.seatIndex < 0 ||
          msg.seatIndex >= state.config.maxSeats ||
          state.seats[msg.seatIndex] !== null
        ) {
          throw new Error("Selected seat is not available");
        }

        // Host sits immediately without waiting for self-approval
        if (isHost) {
          seatPlayer(
            state,
            msg.seatIndex,
            user.userId,
            user.displayName,
            user.avatarUrl,
            amount,
            now
          );
          this.maybeStartNextHand(now);
          this.saveEngineState();
          this.broadcastState();
          await this.scheduleNextAlarm();
          this.syncExternalStores();
          return;
        }

        // Remove any prior pending seat request from same user
        state.pendingRequests = state.pendingRequests.filter(
          (r) => !(r.userId === user.userId && r.type === "seat")
        );
        state.pendingRequests.push({
          id: crypto.randomUUID(),
          type: "seat",
          userId: user.userId,
          displayName: user.displayName,
          avatarUrl: user.avatarUrl,
          seatIndex: msg.seatIndex,
          amount,
          createdAt: now,
        });
        this.saveEngineState();
        this.broadcastState();
        return;
      }

      case "request_rebuy": {
        const check = getRebuyEligibility(state, user.userId);
        if (!check.allowed) throw new Error(check.reason);

        const amount = Math.floor(msg.amount);
        if (amount < state.config.minBuyIn || amount > state.config.maxBuyIn) {
          throw new Error(
            `Rebuy must be between ${state.config.minBuyIn} and ${state.config.maxBuyIn}`
          );
        }

        if (isHost) {
          applyBustedRebuy(state, user.userId, amount, now);
          this.maybeStartNextHand(now);
          this.saveEngineState();
          this.broadcastState();
          await this.scheduleNextAlarm();
          this.syncExternalStores();
          return;
        }

        state.pendingRequests = state.pendingRequests.filter(
          (r) => !(r.userId === user.userId && r.type === "rebuy")
        );
        state.pendingRequests.push({
          id: crypto.randomUUID(),
          type: "rebuy",
          userId: user.userId,
          displayName: user.displayName,
          avatarUrl: user.avatarUrl,
          seatIndex: check.seat.seatIndex,
          amount,
          createdAt: now,
        });
        this.saveEngineState();
        this.broadcastState();
        return;
      }

      case "approve_request": {
        if (!isHost) throw new Error("Only the host can approve requests");
        const asked = state.pendingRequests.find((r) => r.id === msg.requestId);
        if (!asked) throw new Error("Request not found");
        const req = { ...asked, amount: Math.floor(msg.amount ?? asked.amount) };
        if (!(req.amount >= state.config.minBuyIn && req.amount <= state.config.maxBuyIn)) {
          throw new Error(
            `Buy-in must be between ${state.config.minBuyIn} and ${state.config.maxBuyIn}`
          );
        }

        const result = this.processSingleApproval(state, req, now);
        if (!result.ok) {
          if (result.stale) {
            state.pendingRequests = state.pendingRequests.filter((r) => r.id !== req.id);
            this.saveEngineState();
            this.broadcastState();
          }
          throw new Error(result.error);
        }

        state.pendingRequests = state.pendingRequests.filter((r) => r.id !== req.id);
        this.maybeStartNextHand(now);
        this.saveEngineState();
        this.broadcastState();
        await this.scheduleNextAlarm();
        this.syncExternalStores();
        return;
      }

      case "approve_all_requests": {
        if (!isHost) throw new Error("Only the host can approve requests");
        if (state.pendingRequests.length === 0) return;

        const snapshot = [...state.pendingRequests];
        const remaining: PendingRequest[] = [];
        let firstError: string | null = null;

        for (const req of snapshot) {
          const result = this.processSingleApproval(state, req, now);
          if (!result.ok) {
            if (!result.stale) {
              remaining.push(req);
            }
            if (!firstError) firstError = result.error;
          }
        }

        state.pendingRequests = remaining;
        this.maybeStartNextHand(now);
        this.saveEngineState();
        this.broadcastState();
        await this.scheduleNextAlarm();
        this.syncExternalStores();

        if (firstError) {
          throw new Error(firstError);
        }
        return;
      }

      case "reject_request": {
        if (!isHost) throw new Error("Only the host can reject requests");
        state.pendingRequests = state.pendingRequests.filter((r) => r.id !== msg.requestId);
        this.saveEngineState();
        this.broadcastState();
        return;
      }

      case "player_action": {
        const seat = state.seats.find((s) => s?.userId === user.userId);
        if (!seat) throw new Error("You are not seated");
        applyAction(state, seat.seatIndex, msg.action, msg.amount, {
          now: () => now,
          onHandComplete: this.handleCompletedHand,
        });
        this.saveEngineState();
        this.broadcastState();
        await this.scheduleNextAlarm();
        return;
      }

      case "toggle_sit_out": {
        const seat = state.seats.find((s) => s?.userId === user.userId);
        if (!seat) throw new Error("You are not seated");
        const sittingOut =
          typeof msg.sittingOut === "boolean" ? msg.sittingOut : !seat.sittingOut;
        if (!sittingOut && seat.sittingOut && seat.stack <= 0) {
          throw new Error("You are out of chips");
        }
        seat.sittingOut = sittingOut;
        if (seat.sittingOut) {
          if (state.street === "idle") {
            seat.status = "sitting_out";
          }
          syncAutoStartEligibility(state);
        } else if (seat.stack > 0) {
          if (state.street === "idle") {
            seat.status = "active";
          }
          resumeGameIfReady(state);
          this.maybeStartNextHand(now);
        }
        this.saveEngineState();
        this.broadcastState();
        await this.scheduleNextAlarm();
        return;
      }

      case "stand_up": {
        const seat = state.seats.find((s) => s?.userId === user.userId);
        if (!seat) return;
        standUpSeat(state, seat.seatIndex, now, "stood up", {
          onHandComplete: this.handleCompletedHand,
        });
        this.saveEngineState();
        this.broadcastState();
        await this.scheduleNextAlarm();
        this.syncExternalStores();
        return;
      }

      case "show_cards": {
        const indexes = Array.isArray(msg.cardIndexes) ? msg.cardIndexes : [];
        showFoldedCards(state, user.userId, indexes, now);
        this.saveEngineState();
        this.broadcastState();
        return;
      }

      case "set_show_option": {
        setShowOption(state, user.userId, msg.option, now);
        this.saveEngineState();
        this.broadcastState();
        return;
      }

      case "rabbit_hunt": {
        revealRabbitHunt(state, now);
        this.saveEngineState();
        this.broadcastState();
        return;
      }

      case "host_pause": {
        if (!isHost) throw new Error("Only the host can pause or resume");
        if (msg.paused) {
          requestPause(state, now);
        } else {
          state.paused = false;
          state.pauseAfterHand = false;
          const resumed = resumeClock(state, now);
          if (
            !resumed &&
            state.gameStarted &&
            (state.street === "idle" || state.street === "showdown")
          ) {
            if (canStartHand(state)) {
              startHand(state, {
                now: () => now,
                onHandComplete: this.handleCompletedHand,
              });
            } else {
              state.street = "idle";
            }
          }
        }
        this.saveEngineState();
        this.broadcastState();
        await this.scheduleNextAlarm();
        return;
      }

      case "host_end_table": {
        if (!isHost) throw new Error("Only the host can end the table");
        if (msg.ended) requestEndTable(state, now);
        else state.endAfterHand = false;
        this.saveEngineState();
        // Also archives the table when it has just ended
        this.broadcastState();
        await this.scheduleNextAlarm();
        this.syncExternalStores();
        return;
      }

      case "host_start_hand": {
        if (!isHost) throw new Error("Only the host can start the game");
        state.gameStarted = true;
        state.paused = false;
        state.pauseAfterHand = false;
        if (state.street !== "idle" && state.street !== "showdown") {
          // Hand already running: "start" only un-pauses it
          resumeClock(state, now);
          this.saveEngineState();
          this.broadcastState();
          await this.scheduleNextAlarm();
        } else {
          state.pausedRemainingMs = null;
          const started = startHand(state, {
            now: () => now,
            onHandComplete: this.handleCompletedHand,
          });
          if (!started) {
            this.saveEngineState();
            this.broadcastState();
            throw new Error("Need at least 2 active players with chips to start");
          }
          this.saveEngineState();
          this.broadcastState();
          await this.scheduleNextAlarm();
        }
        return;
      }

      case "host_edit_stack": {
        if (!isHost) throw new Error("Only the host can edit stacks");
        if (state.street !== "idle" && state.street !== "showdown") {
          throw new Error("Pause or wait for the current hand to finish before editing stacks");
        }
        const seat = state.seats[msg.seatIndex];
        if (!seat) throw new Error("Seat is empty");
        const nextStack = Math.max(0, Math.floor(msg.stack));
        const delta = nextStack - seat.stack;
        seat.stack = nextStack;
        if (delta > 0) {
          state.ledger[seat.userId].totalBuyIn += delta;
        } else if (delta < 0) {
          state.ledger[seat.userId].totalBuyOut += -delta;
        }
        syncLedgerStacks(state);
        syncAutoStartEligibility(state);
        this.saveEngineState();
        this.broadcastState();
        await this.scheduleNextAlarm();
        this.syncExternalStores();
        return;
      }

      case "host_stand_up_seat": {
        if (!isHost) throw new Error("Only the host can stand up a player");
        standUpSeat(state, msg.seatIndex, now, "was stood up by host", {
          onHandComplete: this.handleCompletedHand,
        });
        this.saveEngineState();
        this.broadcastState();
        await this.scheduleNextAlarm();
        this.syncExternalStores();
        return;
      }

      case "host_kick_seat": {
        if (!isHost) throw new Error("Only the host can kick a player");
        standUpSeat(state, msg.seatIndex, now, "was removed by host", {
          onHandComplete: this.handleCompletedHand,
        });
        this.saveEngineState();
        this.broadcastState();
        await this.scheduleNextAlarm();
        this.syncExternalStores();
        return;
      }

      case "host_transfer_host": {
        if (!isHost) throw new Error("Only the host can transfer host");
        const targetSeat = state.seats.find((s) => s?.userId === msg.targetUserId);
        if (!targetSeat) throw new Error("Target player must be seated at the table");
        state.hostId = targetSeat.userId;
        this.hostName = targetSeat.displayName;
        this.saveEngineState();
        this.saveMeta();
        this.broadcastState();
        this.syncExternalStores();
        return;
      }

      case "host_update_settings": {
        if (!isHost) throw new Error("Only the host can edit table settings");
        const s = msg.settings;
        if (s.smallBlind <= 0 || s.bigBlind <= 0 || s.ante < 0) {
          throw new Error("Blinds must be positive and ante cannot be negative");
        }
        state.pendingConfig = {
          smallBlind: Math.floor(s.smallBlind),
          bigBlind: Math.floor(s.bigBlind),
          ante: Math.floor(s.ante),
          anteType: s.ante === 0 ? "none" : s.anteType,
          turnTimerSeconds: Math.max(10, Math.min(120, Math.floor(s.turnTimerSeconds))),
          timeBankSeconds: Math.max(0, Math.min(300, Math.floor(s.timeBankSeconds))),
          nextHandDelaySeconds: Math.max(
            3,
            Math.min(
              15,
              Math.floor(
                s.nextHandDelaySeconds ??
                  state.config.nextHandDelaySeconds ??
                  DEFAULT_NEXT_HAND_DELAY_SECONDS
              )
            )
          ),
          gameSpeed: normalizeGameSpeed(s.gameSpeed ?? state.config.gameSpeed),
          rabbitHuntEnabled: Boolean(s.rabbitHuntEnabled),
        };
        if (state.street === "idle") {
          // Apply immediately when no hand is running
          state.config.smallBlind = state.pendingConfig.smallBlind;
          state.config.bigBlind = state.pendingConfig.bigBlind;
          state.config.ante = state.pendingConfig.ante;
          state.config.anteType = state.pendingConfig.anteType;
          state.config.turnTimerSeconds = state.pendingConfig.turnTimerSeconds;
          state.config.timeBankSeconds = state.pendingConfig.timeBankSeconds;
          state.config.nextHandDelaySeconds = state.pendingConfig.nextHandDelaySeconds;
          state.config.gameSpeed = state.pendingConfig.gameSpeed;
          state.config.rabbitHuntEnabled = state.pendingConfig.rabbitHuntEnabled;
          state.pendingConfig = null;
        }
        this.saveEngineState();
        this.broadcastState();
        this.syncExternalStores();
        return;
      }
    }
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    try {
      ws.close();
    } catch {
      // ignore
    }
    this.refreshConnectedStatus();
    if (!this.archived && this.getConnectedUserCount() === 0 && this.emptySince === null) {
      this.emptySince = Date.now();
      this.saveMeta();
    }
    this.saveEngineState();
    this.broadcastState();
    this.syncExternalStores();
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    try {
      ws.close();
    } catch {
      // ignore
    }
    this.refreshConnectedStatus();
    if (!this.archived && this.getConnectedUserCount() === 0 && this.emptySince === null) {
      this.emptySince = Date.now();
      this.saveMeta();
    }
    this.saveEngineState();
    this.broadcastState();
    this.syncExternalStores();
  }
}
