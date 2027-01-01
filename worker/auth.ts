import { companionId } from "../shared/companion.ts";
import { PROVISIONED_REPORT_USERNAMES } from "../shared/types.ts";

const ADMIN_USERNAMES = new Set(["ltanh2"]);

export interface AuthUser {
  userId: string;
  email: string | null;
  displayName: string;
  avatarUrl: string | null;
  companion?: string | null;
  isDev: boolean;
  username?: string;
  mustChangePassword?: boolean;
  isAdmin?: boolean;
}

export interface UsernameTokenPayload {
  sub: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  mustChangePassword?: boolean;
  isAdmin?: boolean;
  exp: number;
}

const USERNAME_RE = /^[a-zA-Z0-9._-]{2,32}$/;
const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function fromBase64Url(input: string): Uint8Array | null {
  try {
    const padded = input.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((input.length + 3) % 4);
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

async function importHmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    "raw",
    textEncoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"]
  );
}

async function getSigningSecret(env: Env): Promise<string> {
  if (env.AUTH_TOKEN_SECRET) {
    return env.AUTH_TOKEN_SECRET;
  }
  // Not the Supabase key: adding or changing that must not sign everyone out
  const localStore = env.LOCAL_STORE.getByName("global");
  return await localStore.getOrCreateAuthSecret();
}

export async function signUsernameToken(
  payload: UsernameTokenPayload,
  env: Env
): Promise<string> {
  const secret = await getSigningSecret(env);
  const key = await importHmacKey(secret);
  const encodedPayload = toBase64Url(textEncoder.encode(JSON.stringify(payload)));
  const sigBuffer = await crypto.subtle.sign(
    "HMAC",
    key,
    textEncoder.encode(encodedPayload)
  );
  const encodedSig = toBase64Url(new Uint8Array(sigBuffer));
  return `ul.${encodedPayload}.${encodedSig}`;
}

export async function verifyUsernameToken(
  token: string,
  env: Env
): Promise<AuthUser | null> {
  if (!token.startsWith("ul.")) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [, encodedPayload, encodedSig] = parts;
  if (!encodedPayload || !encodedSig) return null;

  const sigBytes = fromBase64Url(encodedSig);
  const payloadBytes = fromBase64Url(encodedPayload);
  if (!sigBytes || !payloadBytes) return null;

  const secret = await getSigningSecret(env);
  const key = await importHmacKey(secret);
  const valid = await crypto.subtle.verify(
    "HMAC",
    key,
    sigBytes,
    textEncoder.encode(encodedPayload)
  );
  if (!valid) return null;

  let payload: UsernameTokenPayload;
  try {
    payload = JSON.parse(textDecoder.decode(payloadBytes)) as UsernameTokenPayload;
  } catch {
    return null;
  }

  if (!payload.sub || !payload.exp || payload.exp <= Date.now()) {
    return null;
  }

  let displayName = (payload.displayName || payload.username || "Player").slice(0, 32);
  let avatarUrl = payload.avatarUrl ?? null;
  let companion: string | null = null;

  try {
    const localStore = env.LOCAL_STORE.getByName("global");
    const override = await localStore.getProfileOverride(payload.sub);
    if (override) {
      displayName = override.displayName.slice(0, 32);
      avatarUrl = override.avatarUrl;
      companion = override.companion;
    }
  } catch {
    // Fallback to token payload
  }

  return {
    userId: payload.sub,
    email: null,
    displayName,
    avatarUrl,
    companion,
    isDev: false,
    username: payload.username,
    mustChangePassword: Boolean(payload.mustChangePassword),
    isAdmin: ADMIN_USERNAMES.has((payload.username ?? "").toLowerCase()),
  };
}

export async function verifyUsernamePassword(
  username: string,
  password: string,
  env: Env
): Promise<{
  userId: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  companion: string | null;
  mustChangePassword: boolean;
  isAdmin: boolean;
} | null> {
  const clean = username.trim();
  if (!USERNAME_RE.test(clean) || !password || !isSupabaseAuthConfigured(env)) {
    return null;
  }

  const supabaseUrl = env.SUPABASE_URL!.replace(/\/$/, "");
  const apiKey = (env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_PUBLISHABLE_KEY)!;

  const res = await fetch(`${supabaseUrl}/rest/v1/rpc/verify_username_password`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
      apikey: apiKey,
    },
    body: JSON.stringify({ target_username: clean, target_password: password }),
  });

  if (!res.ok) {
    return null;
  }

  const rows = (await res.json()) as Array<{
    id: string;
    username: string;
    display_name: string;
    avatar_url: string | null;
    must_change_password?: boolean;
  }>;
  const row = rows[0];
  if (!row) return null;

  let displayName = (row.display_name || row.username).slice(0, 32);
  let avatarUrl = row.avatar_url ?? null;
  let companion: string | null = null;

  try {
    const localStore = env.LOCAL_STORE.getByName("global");
    const override = await localStore.getProfileOverride(row.id);
    if (override) {
      displayName = override.displayName.slice(0, 32);
      avatarUrl = override.avatarUrl;
      companion = override.companion;
    }
  } catch {
    // Use Supabase profile row
  }

  return {
    userId: row.id,
    username: row.username,
    displayName,
    avatarUrl,
    companion,
    mustChangePassword: Boolean(row.must_change_password),
    isAdmin: ADMIN_USERNAMES.has(row.username.toLowerCase()),
  };
}

export async function changeUsernamePassword(
  userId: string,
  currentPassword: string,
  newPassword: string,
  env: Env
): Promise<boolean> {
  if (!isSupabaseAuthConfigured(env) || !currentPassword || newPassword.length < 6) {
    return false;
  }

  const supabaseUrl = env.SUPABASE_URL!.replace(/\/$/, "");
  const apiKey = (env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_PUBLISHABLE_KEY)!;

  const res = await fetch(`${supabaseUrl}/rest/v1/rpc/change_username_password`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
      apikey: apiKey,
    },
    body: JSON.stringify({
      target_user_id: userId,
      current_password: currentPassword,
      new_password: newPassword,
    }),
  });

  if (!res.ok) {
    return false;
  }

  const updated = (await res.json()) as boolean;
  return updated === true;
}

export async function adminResetUserPassword(
  targetUsername: string,
  newPassword: string,
  env: Env
): Promise<boolean> {
  if (!isSupabaseConfigured(env) || !targetUsername.trim() || newPassword.length < 6) {
    return false;
  }

  const supabaseUrl = env.SUPABASE_URL!.replace(/\/$/, "");
  const apiKey = env.SUPABASE_SERVICE_ROLE_KEY!;

  const res = await fetch(`${supabaseUrl}/rest/v1/rpc/admin_reset_user_password`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
      apikey: apiKey,
    },
    body: JSON.stringify({
      target_username: targetUsername.trim(),
      new_password: newPassword,
    }),
  });

  if (!res.ok) {
    return false;
  }

  const ok = (await res.json()) as boolean;
  return ok === true;
}

export async function listProvisionedMembers(
  env: Env
): Promise<Array<{ userId: string; username: string; displayName: string }>> {
  if (!isSupabaseAuthConfigured(env)) {
    return [];
  }

  const supabaseUrl = env.SUPABASE_URL!.replace(/\/$/, "");
  const apiKey = (env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_PUBLISHABLE_KEY)!;

  const res = await fetch(`${supabaseUrl}/rest/v1/rpc/list_provisioned_members`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
      apikey: apiKey,
    },
    body: JSON.stringify({ target_usernames: [...PROVISIONED_REPORT_USERNAMES] }),
  });

  if (!res.ok) {
    return [];
  }

  const rows = (await res.json()) as Array<{
    id: string;
    username: string;
    display_name: string;
  }>;

  const localStore = env.LOCAL_STORE.getByName("global");
  const results: Array<{ userId: string; username: string; displayName: string }> = [];
  for (const r of rows) {
    let displayName = (r.display_name || r.username).slice(0, 32);
    try {
      const override = await localStore.getProfileOverride(r.id);
      if (override?.displayName) {
        displayName = override.displayName.slice(0, 32);
      }
    } catch {
      // Fallback to Supabase row
    }
    results.push({
      userId: r.id,
      username: r.username,
      displayName,
    });
  }

  return results;
}

export function isSupabaseAuthConfigured(env: Env): boolean {
  return Boolean(
    env.SUPABASE_URL && (env.SUPABASE_PUBLISHABLE_KEY || env.SUPABASE_SERVICE_ROLE_KEY)
  );
}

export function isSupabaseConfigured(env: Env): boolean {
  return Boolean(env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY);
}

function extractToken(request: Request): string | null {
  const authHeader = request.headers.get("Authorization");
  if (authHeader && authHeader.startsWith("Bearer ")) {
    return authHeader.slice(7).trim();
  }
  const url = new URL(request.url);
  const queryToken = url.searchParams.get("token");
  return queryToken ? queryToken.trim() : null;
}

function decodeDevToken(token: string): AuthUser | null {
  if (!token.startsWith("dev:")) return null;
  const parts = token.split(":");
  if (parts.length < 3) return null;
  const userId = parts[1]?.trim();
  // The name is URI encoded, so it has no ":" of its own
  const rawName = parts[2];
  if (!userId) return null;
  let displayName = rawName;
  try {
    displayName = decodeURIComponent(rawName);
  } catch {
    // keep rawName
  }
  displayName = displayName.trim().slice(0, 32) || "Player";
  return {
    userId,
    email: null,
    displayName,
    avatarUrl: null,
    companion: companionId(parts[3]),
    isDev: true,
  };
}

export async function authenticateRequest(
  request: Request,
  env: Env
): Promise<AuthUser | null> {
  const token = extractToken(request);
  if (!token) return null;

  // Local dev mode when explicitly enabled or Supabase is not yet configured
  const allowDev = env.DEV_BYPASS_AUTH === "true" || !isSupabaseAuthConfigured(env);
  if (allowDev && token.startsWith("dev:")) {
    return decodeDevToken(token);
  }

  if (token.startsWith("ul.")) {
    return verifyUsernameToken(token, env);
  }

  if (!isSupabaseAuthConfigured(env)) {
    return null;
  }

  const supabaseUrl = env.SUPABASE_URL!.replace(/\/$/, "");
  const apiKey = (env.SUPABASE_PUBLISHABLE_KEY || env.SUPABASE_SERVICE_ROLE_KEY)!;

  const res = await fetch(`${supabaseUrl}/auth/v1/user`, {
    headers: {
      Authorization: `Bearer ${token}`,
      apikey: apiKey,
    },
  });

  if (!res.ok) {
    return null;
  }

  const data = (await res.json()) as {
    id: string;
    email?: string;
    user_metadata?: Record<string, unknown>;
  };

  let displayName =
    (typeof data.user_metadata?.display_name === "string" && data.user_metadata.display_name) ||
    (typeof data.user_metadata?.full_name === "string" && data.user_metadata.full_name) ||
    (typeof data.user_metadata?.name === "string" && data.user_metadata.name) ||
    (data.email ? data.email.split("@")[0] : "Player");

  let avatarUrl =
    typeof data.user_metadata?.avatar_url === "string" ? data.user_metadata.avatar_url : null;

  // Fetch canonical profile from public.profiles if available
  try {
    const profileRes = await fetch(
      `${supabaseUrl}/rest/v1/profiles?id=eq.${encodeURIComponent(data.id)}&select=display_name,avatar_url`,
      {
        headers: {
          Authorization: `Bearer ${token}`,
          apikey: apiKey,
        },
      }
    );
    if (profileRes.ok) {
      const rows = (await profileRes.json()) as Array<{
        display_name?: string;
        avatar_url?: string | null;
      }>;
      if (rows[0]?.display_name) {
        displayName = rows[0].display_name;
      }
      if (rows[0]?.avatar_url !== undefined) {
        avatarUrl = rows[0].avatar_url;
      }
    }
  } catch {
    // Fallback to auth metadata
  }

  return {
    userId: data.id,
    email: data.email ?? null,
    displayName: displayName.slice(0, 32),
    avatarUrl,
    isDev: false,
  };
}
