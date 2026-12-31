import { cleanAvatar, isJpeg, MAX_AVATAR_BYTES } from "../shared/avatar.ts";
import { cleanCompanion } from "../shared/companion.ts";
import { PROVISIONED_REPORT_USERNAMES, type AnteType, type TableConfig } from "../shared/types.ts";
import { DEFAULT_NEXT_HAND_DELAY_SECONDS } from "../shared/pacing.ts";
import {
  adminResetUserPassword,
  authenticateRequest,
  changeUsernamePassword,
  isSupabaseAuthConfigured,
  listProvisionedMembers,
  signUsernameToken,
  verifyUsernamePassword,
} from "./auth.ts";
import { LocalStoreDO } from "./LocalStoreDO.ts";
import { PokerTableDO } from "./PokerTableDO.ts";

export { PokerTableDO, LocalStoreDO };

const IMPORT_TABLES_PER_CALL = 5;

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
        return json({ error: "Please enter your username and password" }, 400);
      }

      const localStore = env.LOCAL_STORE.getByName("global");
      const ip = request.headers.get("CF-Connecting-IP") || "unknown";
      const rateKey = `${ip}:${username.toLowerCase()}`;
      const rate = await localStore.checkLoginRateLimit(rateKey);
      if (!rate.allowed) {
        return json(
          { error: `Too many attempts. Try again in ${rate.retryAfterSec} seconds.` },
          429
        );
      }

      const profile = await verifyUsernamePassword(username, password, env);
      if (!profile) {
        await localStore.recordFailedLogin(rateKey);
        return json({ error: "Wrong username or password" }, 401);
      }

      await localStore.clearLoginAttempts(rateKey);

      const token = await signUsernameToken(
        {
          sub: profile.userId,
          username: profile.username,
          displayName: profile.displayName,
          avatarUrl: profile.avatarUrl,
          mustChangePassword: profile.mustChangePassword,
          isAdmin: profile.isAdmin,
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
          companion: profile.companion,
          username: profile.username,
          mustChangePassword: profile.mustChangePassword,
          isAdmin: profile.isAdmin,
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

    // Public: an <img> cannot send the sign-in token. The ids cannot be guessed.
    const avatarMatch = path.match(/^\/api\/avatars\/([0-9a-f-]{36})$/);
    if (avatarMatch && request.method === "GET") {
      const image = await env.LOCAL_STORE.getByName("global").getAvatarImage(avatarMatch[1]);
      if (!image) return json({ error: "Not found" }, 404);
      return new Response(image, {
        headers: {
          "Content-Type": "image/jpeg",
          "Cache-Control": "public, max-age=31536000, immutable",
          "X-Content-Type-Options": "nosniff",
        },
      });
    }

    if (!path.startsWith("/api/")) {
      return new Response("Not found", { status: 404 });
    }

    const user = await authenticateRequest(request, env);
    if (!user) {
      return json({ error: "Unauthorized" }, 401);
    }

    const localStore = env.LOCAL_STORE.getByName("global");

    try {
      if (path === "/api/profile" && request.method === "PATCH") {
        const body = (await request.json()) as {
          displayName?: string;
          avatarUrl?: string | null;
          companion?: string | null;
        };
        const cleanName = (body.displayName ?? "").trim().slice(0, 32);
        if (!cleanName) {
          return json({ error: "Display name is required" }, 400);
        }

        const updated = await localStore.upsertProfileOverride(
          user.userId,
          cleanName,
          cleanAvatar(body.avatarUrl),
          cleanCompanion(body.companion)
        );

        const refreshedToken = await signUsernameToken(
          {
            sub: user.userId,
            username: user.username ?? cleanName,
            displayName: updated.displayName,
            avatarUrl: updated.avatarUrl,
            mustChangePassword: user.mustChangePassword,
            isAdmin: user.isAdmin,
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
            companion: updated.companion,
            username: user.username,
            mustChangePassword: user.mustChangePassword,
            isAdmin: user.isAdmin,
          },
        });
      }

      if (path === "/api/avatars" && request.method === "POST") {
        if (Number(request.headers.get("Content-Length") ?? 0) > MAX_AVATAR_BYTES) {
          return json({ error: "This picture is too large" }, 413);
        }
        const image = await request.arrayBuffer();
        if (image.byteLength > MAX_AVATAR_BYTES) {
          return json({ error: "This picture is too large" }, 413);
        }
        if (!isJpeg(new Uint8Array(image))) {
          return json({ error: "This picture cannot be used. Try another one." }, 400);
        }
        const id = await localStore.saveAvatarImage(user.userId, image);
        return json({ avatar: `image:${id}` }, 201);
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
          return json({ error: "Please enter your current password" }, 400);
        }
        if (newPassword.length < 6 || newPassword.length > 72) {
          return json({ error: "New password must have 6 to 72 characters" }, 400);
        }

        const ok = await changeUsernamePassword(user.userId, currentPassword, newPassword, env);
        if (!ok) {
          return json({ error: "Current password is incorrect" }, 400);
        }

        const refreshedToken = await signUsernameToken(
          {
            sub: user.userId,
            username: user.username ?? user.displayName,
            displayName: user.displayName,
            avatarUrl: user.avatarUrl,
            mustChangePassword: false,
            isAdmin: user.isAdmin,
            exp: Date.now() + 30 * 24 * 60 * 60 * 1000,
          },
          env
        );

        return json({ ok: true, token: refreshedToken });
      }

      if (path === "/api/admin/reset-password" && request.method === "POST") {
        if (!user.isAdmin) {
          return json({ error: "Only an admin can reset passwords" }, 403);
        }
        const body = (await request.json().catch(() => ({}))) as { targetUsername?: string };
        const targetUsername = (body.targetUsername ?? "").trim().toLowerCase();
        if (
          !targetUsername ||
          !PROVISIONED_REPORT_USERNAMES.includes(
            targetUsername as (typeof PROVISIONED_REPORT_USERNAMES)[number]
          )
        ) {
          return json({ error: "Invalid account name" }, 400);
        }
        const ok = await adminResetUserPassword(targetUsername, "123456", env);
        if (!ok) {
          return json({ error: "Could not reset the password. Check the Supabase Service Role setup." }, 500);
        }
        return json({ ok: true });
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

      if (path === "/api/admin/supabase-copy" && request.method === "GET") {
        if (!user.isAdmin) return json({ error: "Forbidden" }, 403);
        return json({ status: await localStore.getCopyStatus() });
      }

      // Queues games played before the copy existed, a few tables per call.
      // Send `next` back as `after` until it is null. Safe to repeat.
      if (path === "/api/admin/supabase-copy" && request.method === "POST") {
        if (!user.isAdmin) return json({ error: "Forbidden" }, 403);
        if ((await localStore.getCopyStatus()) === null) {
          return json({ error: "Supabase saving is not set up" }, 400);
        }
        const body = (await request.json().catch(() => ({}))) as { after?: string };
        const tableIds = await localStore.listTableIds(body.after ?? "", IMPORT_TABLES_PER_CALL);
        const queued = { tables: 0, ledgers: 0, hands: 0 };
        const skippedTableIds: string[] = [];
        for (const tableId of tableIds) {
          const copied = await localStore.queueTableCopy(tableId);
          if (!copied) {
            skippedTableIds.push(tableId);
            continue;
          }
          const hands = await env.POKER_TABLES.getByName(tableId).getHandHistories(100_000);
          await localStore.queueHandCopies(tableId, hands);
          queued.tables += 1;
          queued.ledgers += copied.ledgers;
          queued.hands += hands.length;
        }
        return json({
          queued,
          skippedTableIds,
          next: tableIds.length === IMPORT_TABLES_PER_CALL ? tableIds.at(-1) : null,
        });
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
        const tables = await localStore.listTables(clubId);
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
            Math.max(3, Math.floor(body.nextHandDelaySeconds ?? DEFAULT_NEXT_HAND_DELAY_SECONDS))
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
