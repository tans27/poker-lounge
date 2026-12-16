export interface AuthUser {
  userId: string;
  email: string | null;
  displayName: string;
  avatarUrl: string | null;
  isDev: boolean;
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
  const rawName = parts.slice(2).join(":");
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
