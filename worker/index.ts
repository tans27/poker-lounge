import type { AnteType, TableConfig } from "../shared/types.ts";
import {
  authenticateRequest,
  changeUsernamePassword,
  isSupabaseAuthConfigured,
  isSupabaseConfigured,
  listProvisionedMembers,
  signUsernameToken,
  verifyUsernamePassword,
} from "./auth.ts";
import { LocalStoreDO } from "./LocalStoreDO.ts";
import { PokerTableDO } from "./PokerTableDO.ts";
import {
  createClubInSupabase,
  getClubLedgerFromSupabase,
  joinClubByInviteInSupabase,
  listActiveTablesFromSupabase,
  listUserClubsFromSupabase,
  recordSettlementInSupabase,
  syncTableRecordToSupabase,
  updateClubDefaultsInSupabase,
} from "./supabaseSync.ts";

export { PokerTableDO, LocalStoreDO };

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function generateShortId(length = 8): string {
  const chars = "abcdefghijkmnpqrstuvwxyz23456789";
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => chars[b % chars.length]).join("");
}

function generateInviteCode(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => chars[b % chars.length]).join("");
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;

    if (path === "/api/health") {
      return json({ ok: true, timestamp: new Date().toISOString() });
    }

    if (path === "/api/config") {
      return json({
        supabaseConfigured: isSupabaseAuthConfigured(env),
        devBypassAuth: env.DEV_BYPASS_AUTH === "true" || !isSupabaseAuthConfigured(env),
      });
    }

    if (path === "/api/auth/username-login" && request.method === "POST") {
      let body: { username?: string; password?: string };
      try {
        body = (await request.json()) as { username?: string; password?: string };
      } catch {
        return json({ error: "Invalid request body" }, 400);
      }

      const username = (body.username ?? "").trim();
      const password = typeof body.password === "string" ? body.password : "";
      if (!/^[a-zA-Z0-9._-]{2,32}$/.test(username) || password.length === 0) {
        return json({ error: "Vui lòng nhập tên đăng nhập và mật khẩu" }, 400);
      }

      const profile = await verifyUsernamePassword(username, password, env);
      if (!profile) {
        return json({ error: "Sai tên đăng nhập hoặc mật khẩu" }, 401);
      }

      const token = await signUsernameToken(
        {
          sub: profile.userId,
          username: profile.username,
          displayName: profile.displayName,
          avatarUrl: profile.avatarUrl,
          exp: Date.now() + 30 * 24 * 60 * 60 * 1000,
        },
        env
      );

      return json({
        token,
        user: {
          userId: profile.userId,
          email: null,
          displayName: profile.displayName,
          avatarUrl: profile.avatarUrl,
          username: profile.username,
        },
      });
    }

    // WebSocket upgrade route for a poker table
    const wsMatch = path.match(/^\/api\/tables\/([a-zA-Z0-9_-]+)\/ws$/);
    if (wsMatch) {
      const tableId = wsMatch[1];
      const stub = env.POKER_TABLES.getByName(tableId);
      return stub.fetch(request);
    }

    if (!path.startsWith("/api/")) {
      return new Response("Not found", { status: 404 });
    }

    const user = await authenticateRequest(request, env);
    if (!user) {
      return json({ error: "Unauthorized" }, 401);
    }

    const useSupabase = isSupabaseConfigured(env) && !user.isDev;
    const localStore = env.LOCAL_STORE.getByName("global");

    try {
      if (path === "/api/profile" && request.method === "PATCH") {
        const body = (await request.json()) as {
          displayName?: string;
          avatarUrl?: string | null;
        };
        const cleanName = (body.displayName ?? "").trim().slice(0, 32);
        if (!cleanName) {
          return json({ error: "Display name is required" }, 400);
        }

        const updated = await localStore.upsertProfileOverride(
          user.userId,
          cleanName,
          body.avatarUrl
        );

        const refreshedToken = await signUsernameToken(
          {
            sub: user.userId,
            username: cleanName,
            displayName: updated.displayName,
            avatarUrl: updated.avatarUrl,
            exp: Date.now() + 30 * 24 * 60 * 60 * 1000,
          },
          env
        );

        return json({
          token: refreshedToken,
          user: {
            userId: user.userId,
            email: user.email,
            displayName: updated.displayName,
            avatarUrl: updated.avatarUrl,
          },
        });
      }

      if (path === "/api/auth/change-password" && request.method === "POST") {
        if (user.isDev) {
          return json({ error: "Password change is not available in local dev mode" }, 400);
        }
        const body = (await request.json()) as {
          currentPassword?: string;
          newPassword?: string;
        };
        const currentPassword =
          typeof body.currentPassword === "string" ? body.currentPassword : "";
        const newPassword = typeof body.newPassword === "string" ? body.newPassword : "";

        if (!currentPassword) {
          return json({ error: "Vui lòng nhập mật khẩu hiện tại" }, 400);
        }
        if (newPassword.length < 6 || newPassword.length > 72) {
          return json({ error: "Mật khẩu mới phải từ 6 đến 72 ký tự" }, 400);
        }

        const ok = await changeUsernamePassword(user.userId, currentPassword, newPassword, env);
        if (!ok) {
          return json({ error: "Mật khẩu hiện tại không đúng" }, 400);
        }

        return json({ ok: true });
      }

      // Clubs API
      if (path === "/api/clubs" && request.method === "GET") {
        const clubs = useSupabase
          ? await listUserClubsFromSupabase(env, user.userId)
          : await localStore.listClubsForUser(user.userId);
        return json({ clubs });
      }

      if (path === "/api/clubs" && request.method === "POST") {
        const body = (await request.json()) as {
          name?: string;
          defaultSb?: number;
          defaultBb?: number;
          defaultAnte?: number;
          defaultAnteType?: AnteType;
          defaultMinBuyIn?: number;
          defaultMaxBuyIn?: number;
          defaultMaxSeats?: number;
          defaultTurnTimer?: number;
          defaultTimeBank?: number;
        };

        const name = (body.name ?? "").trim();
        if (!name) return json({ error: "Club name is required" }, 400);

        const payload = {
          name: name.slice(0, 48),
          inviteCode: generateInviteCode(),
          defaultSb: Math.max(1, Math.floor(body.defaultSb ?? 10)),
          defaultBb: Math.max(2, Math.floor(body.defaultBb ?? 20)),
          defaultAnte: Math.max(0, Math.floor(body.defaultAnte ?? 0)),
          defaultAnteType: (body.defaultAnte ?? 0) > 0 ? body.defaultAnteType ?? "classic" : "none",
          defaultMinBuyIn: Math.max(20, Math.floor(body.defaultMinBuyIn ?? 400)),
          defaultMaxBuyIn: Math.max(40, Math.floor(body.defaultMaxBuyIn ?? 2000)),
          defaultMaxSeats: Math.min(10, Math.max(2, Math.floor(body.defaultMaxSeats ?? 9))),
          defaultTurnTimer: Math.min(120, Math.max(10, Math.floor(body.defaultTurnTimer ?? 30))),
          defaultTimeBank: Math.min(300, Math.max(0, Math.floor(body.defaultTimeBank ?? 60))),
        };

        const club = useSupabase
          ? await createClubInSupabase(env, user.userId, payload)
          : await localStore.createClub(user.userId, user.displayName, payload);

        return json({ club }, 201);
      }

      if (path === "/api/clubs/join" && request.method === "POST") {
        const body = (await request.json()) as { inviteCode?: string };
        const code = (body.inviteCode ?? "").trim();
        if (!code) return json({ error: "Invite code is required" }, 400);

        const club = useSupabase
          ? await joinClubByInviteInSupabase(env, user.userId, code)
          : await localStore.joinClubByInvite(user.userId, user.displayName, code);

        return json({ club });
      }

      const clubPatchMatch = path.match(/^\/api\/clubs\/([a-zA-Z0-9_-]+)$/);
      if (clubPatchMatch && request.method === "PATCH") {
        const clubId = clubPatchMatch[1];
        const body = (await request.json()) as Record<string, unknown>;
        if (useSupabase) {
          await updateClubDefaultsInSupabase(env, clubId, user.userId, body);
        } else {
          await localStore.updateClubDefaults(clubId, user.userId, body);
        }
        return json({ ok: true });
      }

      const clubLedgerMatch = path.match(/^\/api\/clubs\/([a-zA-Z0-9_-]+)\/ledger$/);
      if (clubLedgerMatch && request.method === "GET") {
        const clubId = clubLedgerMatch[1];
        const month = url.searchParams.get("month") || new Date().toISOString().slice(0, 7);
        const ledgerData = useSupabase
          ? await getClubLedgerFromSupabase(env, clubId, month)
          : await localStore.getClubLedger(clubId, month);
        return json(ledgerData);
      }

      const clubSettleMatch = path.match(/^\/api\/clubs\/([a-zA-Z0-9_-]+)\/settlements$/);
      if (clubSettleMatch && request.method === "POST") {
        const clubId = clubSettleMatch[1];
        const body = (await request.json()) as {
          fromUserId: string;
          fromDisplayName?: string;
          toUserId: string;
          toDisplayName?: string;
          amountChips: number;
          note?: string;
        };
        if (!body.fromUserId || !body.toUserId || !body.amountChips || body.amountChips <= 0) {
          return json({ error: "Invalid settlement payload" }, 400);
        }

        const record = useSupabase
          ? await recordSettlementInSupabase(env, {
              clubId,
              fromUserId: body.fromUserId,
              toUserId: body.toUserId,
              amountChips: Math.floor(body.amountChips),
              note: body.note,
              recordedBy: user.userId,
            })
          : await localStore.recordSettlement({
              clubId,
              fromUserId: body.fromUserId,
              fromDisplayName: body.fromDisplayName ?? body.fromUserId,
              toUserId: body.toUserId,
              toDisplayName: body.toDisplayName ?? body.toUserId,
              amountChips: Math.floor(body.amountChips),
              note: body.note,
              recordedBy: user.userId,
            });

        return json({ settlement: record }, 201);
      }

      // User Table History API
      if (path === "/api/history/tables" && request.method === "GET") {
        const tables = await localStore.listUserTableHistory(user.userId);
        return json({ tables });
      }

      // 13-User Monthly Report API
      if (path === "/api/reports/monthly" && request.method === "GET") {
        const month = url.searchParams.get("month") || new Date().toISOString().slice(0, 7);
        const members = await listProvisionedMembers(env);
        const rows = await localStore.getMonthlyUsersReport(members, month);
        return json({ month, rows });
      }

      if (path === "/api/admin/reset-all" && request.method === "POST") {
        if (user.userId !== "a6fbc662-e9b3-4e36-9e94-f98a593e33fc") {
          return json({ error: "Forbidden" }, 403);
        }
        const body = (await request.json().catch(() => ({}))) as { confirm?: string };
        if (body.confirm !== "RESET_ALL_DATA") {
          return json({ error: "Confirmation required" }, 400);
        }

        const { deletedTableIds } = await localStore.resetAllGameData();
        await Promise.allSettled(
          deletedTableIds.map((tableId) =>
            env.POKER_TABLES.getByName(tableId).resetTable()
          )
        );

        return json({
          ok: true,
          deletedTablesCount: deletedTableIds.length,
          deletedTableIds,
        });
      }

      // Tables API
      if (path === "/api/tables" && request.method === "GET") {
        const clubId = url.searchParams.get("clubId") ?? undefined;
        const tables = useSupabase
          ? await listActiveTablesFromSupabase(env, clubId)
          : await localStore.listTables(clubId);
        return json({ tables });
      }

      if (path === "/api/tables" && request.method === "POST") {
        const body = (await request.json()) as {
          name?: string;
          clubId?: string | null;
          smallBlind?: number;
          bigBlind?: number;
          ante?: number;
          anteType?: AnteType;
          minBuyIn?: number;
          maxBuyIn?: number;
          maxSeats?: number;
          turnTimerSeconds?: number;
          timeBankSeconds?: number;
          nextHandDelaySeconds?: number;
          rabbitHuntEnabled?: boolean;
          password?: string;
        };

        const tableId = generateShortId(8);
        const smallBlind = Math.max(1, Math.floor(body.smallBlind ?? 10));
        const bigBlind = Math.max(smallBlind, Math.floor(body.bigBlind ?? 20));
        const ante = Math.max(0, Math.floor(body.ante ?? 0));
        const anteType: AnteType = ante > 0 ? body.anteType ?? "classic" : "none";
        const minBuyIn = Math.max(bigBlind, Math.floor(body.minBuyIn ?? bigBlind * 20));
        const maxBuyIn = Math.max(minBuyIn, Math.floor(body.maxBuyIn ?? bigBlind * 100));

        const config: TableConfig = {
          name: (body.name ?? `${user.displayName}'s Table`).trim().slice(0, 48),
          smallBlind,
          bigBlind,
          ante,
          anteType,
          minBuyIn,
          maxBuyIn,
          maxSeats: Math.min(10, Math.max(2, Math.floor(body.maxSeats ?? 9))),
          turnTimerSeconds: Math.min(120, Math.max(10, Math.floor(body.turnTimerSeconds ?? 30))),
          timeBankSeconds: Math.min(300, Math.max(0, Math.floor(body.timeBankSeconds ?? 60))),
          nextHandDelaySeconds: Math.min(
            15,
            Math.max(3, Math.floor(body.nextHandDelaySeconds ?? 6))
          ),
          rabbitHuntEnabled: body.rabbitHuntEnabled ?? true,
          hasPassword: Boolean(body.password && body.password.trim().length > 0),
          clubId: body.clubId ?? null,
        };

        const stub = env.POKER_TABLES.getByName(tableId);
        const summary = await stub.initTable(
          tableId,
          config,
          { userId: user.userId, displayName: user.displayName },
          body.password?.trim() || undefined
        );

        const nowIso = new Date().toISOString();
        await localStore.upsertTable(
          tableId,
          user.userId,
          user.displayName,
          config,
          0,
          "active",
          {
            connectedCount: 0,
            lastActivityAt: nowIso,
            emptySince: nowIso,
          }
        );
        if (useSupabase) {
          await syncTableRecordToSupabase(env, tableId, user.userId, config, "active");
        }

        return json({ table: summary }, 201);
      }

      const tableGetMatch = path.match(/^\/api\/tables\/([a-zA-Z0-9_-]+)$/);
      if (tableGetMatch && request.method === "GET") {
        const tableId = tableGetMatch[1];
        const stub = env.POKER_TABLES.getByName(tableId);
        const summary = await stub.getSummary();
        if (!summary) return json({ error: "Table not found" }, 404);
        return json({ table: summary });
      }

      const tableHandsMatch = path.match(/^\/api\/tables\/([a-zA-Z0-9_-]+)\/hands$/);
      if (tableHandsMatch && request.method === "GET") {
        const tableId = tableHandsMatch[1];
        const stub = env.POKER_TABLES.getByName(tableId);
        const hands = await stub.getHandHistories(100);
        return json({ hands });
      }

      return json({ error: "Not found" }, 404);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Internal server error";
      return json({ error: message }, 500);
    }
  },
};
