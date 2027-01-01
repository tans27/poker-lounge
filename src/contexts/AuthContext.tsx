import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { hasClientSupabase, supabase } from "../lib/supabase.ts";

export interface AppUser {
  userId: string;
  email: string | null;
  displayName: string;
  avatarUrl: string | null;
  companion?: string | null;
  token: string;
  isDev: boolean;
  username?: string;
  mustChangePassword?: boolean;
  isAdmin?: boolean;
}

interface AuthContextValue {
  user: AppUser | null;
  loading: boolean;
  isDevMode: boolean;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  signUpWithEmail: (
    email: string,
    password: string,
    displayName: string
  ) => Promise<{ needsEmailConfirmation: boolean }>;
  signInWithGoogle: () => Promise<void>;
  signInWithUsername: (username: string, password: string) => Promise<void>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>;
  signInDev: (displayName: string) => void;
  updateProfile: (
    displayName: string,
    avatarUrl?: string | null,
    companion?: string | null
  ) => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const DEV_SESSION_KEY = "poker_lounge_dev_user";
const USERNAME_SESSION_KEY = "poker_lounge_username_session";

function readStoredUsernameSession(): AppUser | null {
  try {
    const raw = localStorage.getItem(USERNAME_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AppUser>;
    if (
      typeof parsed.token === "string" &&
      parsed.token.startsWith("ul.") &&
      typeof parsed.userId === "string" &&
      typeof parsed.displayName === "string"
    ) {
      return {
        userId: parsed.userId,
        email: parsed.email ?? null,
        displayName: parsed.displayName,
        avatarUrl: parsed.avatarUrl ?? null,
        companion: parsed.companion ?? null,
        token: parsed.token,
        isDev: false,
        username: parsed.username,
        mustChangePassword: Boolean(parsed.mustChangePassword),
        isAdmin: Boolean(parsed.isAdmin),
      };
    }
  } catch {
    // ignore corrupted storage
  }
  localStorage.removeItem(USERNAME_SESSION_KEY);
  return null;
}

function buildDevToken(userId: string, displayName: string, companion?: string | null): string {
  return `dev:${userId}:${encodeURIComponent(displayName)}${companion ? `:${companion}` : ""}`;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AppUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [isDevMode, setIsDevMode] = useState(!hasClientSupabase);

  const loadSupabaseProfile = useCallback(
    async (
      authUser: { id: string; email?: string; user_metadata?: Record<string, unknown> },
      accessToken: string
    ) => {
      let displayName =
        (typeof authUser.user_metadata?.display_name === "string" &&
          authUser.user_metadata.display_name) ||
        (typeof authUser.user_metadata?.full_name === "string" &&
          authUser.user_metadata.full_name) ||
        (authUser.email ? authUser.email.split("@")[0] : "Player");
      let avatarUrl =
        typeof authUser.user_metadata?.avatar_url === "string"
          ? authUser.user_metadata.avatar_url
          : null;

      if (supabase) {
        const { data } = await supabase
          .from("profiles")
          .select("display_name, avatar_url")
          .eq("id", authUser.id)
          .maybeSingle();
        if (data?.display_name) displayName = data.display_name;
        if (data?.avatar_url !== undefined) avatarUrl = data.avatar_url;
      }

      setUser({
        userId: authUser.id,
        email: authUser.email ?? null,
        displayName,
        avatarUrl,
        token: accessToken,
        isDev: false,
      });
    },
    []
  );

  useEffect(() => {
    let active = true;

    async function init() {
      let serverSupabase = false;
      try {
        const res = await fetch("/api/config");
        if (res.ok) {
          const cfg = (await res.json()) as {
            supabaseConfigured: boolean;
            devBypassAuth: boolean;
          };
          serverSupabase = cfg.supabaseConfigured;
        }
      } catch {
        // ignore
      }

      const useSupabase = hasClientSupabase && serverSupabase && supabase !== null;
      if (active) setIsDevMode(!useSupabase);

      const storedUsernameUser = readStoredUsernameSession();
      if (storedUsernameUser && active) {
        setUser(storedUsernameUser);
      }

      if (useSupabase && supabase) {
        const {
          data: { session },
        } = await supabase.auth.getSession();
        if (session?.user && active && !storedUsernameUser) {
          await loadSupabaseProfile(session.user, session.access_token);
        }
        const { data: sub } = supabase.auth.onAuthStateChange((_event, nextSession) => {
          if (nextSession?.user) {
            localStorage.removeItem(USERNAME_SESSION_KEY);
            loadSupabaseProfile(nextSession.user, nextSession.access_token);
          } else if (!localStorage.getItem(USERNAME_SESSION_KEY)) {
            setUser(null);
          }
        });
        if (active) setLoading(false);
        return () => {
          sub.subscription.unsubscribe();
        };
      }

      // Dev mode session (stored per-tab in sessionStorage so multiple tabs can play as different friends)
      const raw = sessionStorage.getItem(DEV_SESSION_KEY);
      if (raw && active) {
        try {
          const parsed = JSON.parse(raw) as {
            userId: string;
            displayName: string;
            companion?: string | null;
          };
          setUser({
            userId: parsed.userId,
            email: null,
            displayName: parsed.displayName,
            avatarUrl: null,
            companion: parsed.companion ?? null,
            token: buildDevToken(parsed.userId, parsed.displayName, parsed.companion),
            isDev: true,
          });
        } catch {
          sessionStorage.removeItem(DEV_SESSION_KEY);
        }
      }
      if (active) setLoading(false);
    }

    init();
    return () => {
      active = false;
    };
  }, [loadSupabaseProfile]);

  const signInWithEmail = async (email: string, password: string) => {
    if (!supabase) throw new Error("Supabase is not configured");
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw error;
  };

  const signUpWithEmail = async (email: string, password: string, displayName: string) => {
    if (!supabase) throw new Error("Supabase is not configured");
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        emailRedirectTo: `${window.location.origin}/`,
        data: { display_name: displayName.trim() },
      },
    });
    if (error) throw error;
    return { needsEmailConfirmation: !data.session };
  };

  const signInWithGoogle = async () => {
    if (!supabase) throw new Error("Supabase is not configured");
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: `${window.location.origin}/`,
      },
    });
    if (error) throw error;
  };

  const signInWithUsername = async (username: string, password: string) => {
    const clean = username.trim();
    if (!clean || !password) {
      throw new Error("Please enter your username and password");
    }
    const res = await fetch("/api/auth/username-login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: clean, password }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      error?: string;
      token?: string;
      user?: {
        userId: string;
        email: string | null;
        displayName: string;
        avatarUrl: string | null;
        companion?: string | null;
        username?: string;
        mustChangePassword?: boolean;
        isAdmin?: boolean;
      };
    };
    if (!res.ok || !data.token || !data.user) {
      throw new Error(data.error || "Sign in failed");
    }
    const nextUser: AppUser = {
      userId: data.user.userId,
      email: data.user.email ?? null,
      displayName: data.user.displayName,
      avatarUrl: data.user.avatarUrl ?? null,
      companion: data.user.companion ?? null,
      token: data.token,
      isDev: false,
      username: data.user.username,
      mustChangePassword: Boolean(data.user.mustChangePassword),
      isAdmin: Boolean(data.user.isAdmin),
    };
    localStorage.setItem(USERNAME_SESSION_KEY, JSON.stringify(nextUser));
    setUser(nextUser);
  };

  const changePassword = async (currentPassword: string, newPassword: string) => {
    if (!user) throw new Error("Not signed in");
    const res = await fetch("/api/auth/change-password", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${user.token}`,
      },
      body: JSON.stringify({ currentPassword, newPassword }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      error?: string;
      ok?: boolean;
      token?: string;
    };
    if (!res.ok || !data.ok) {
      throw new Error(data.error || "Password change failed");
    }
    const nextUser: AppUser = {
      ...user,
      token: data.token ?? user.token,
      mustChangePassword: false,
    };
    if (user.token.startsWith("ul.")) {
      localStorage.setItem(USERNAME_SESSION_KEY, JSON.stringify(nextUser));
    }
    setUser(nextUser);
  };

  const signInDev = (displayName: string) => {
    const cleanName = displayName.trim().slice(0, 32) || "Player";
    // Deterministic UUID-like dev ID derived or random per session
    const userId = `dev-${cleanName.toLowerCase().replace(/[^a-z0-9]/g, "") || "player"}-${Math.random()
      .toString(36)
      .slice(2, 6)}`;
    sessionStorage.setItem(DEV_SESSION_KEY, JSON.stringify({ userId, displayName: cleanName }));
    setUser({
      userId,
      email: null,
      displayName: cleanName,
      avatarUrl: null,
      token: buildDevToken(userId, cleanName),
      isDev: true,
    });
  };

  const updateProfile = async (
    displayName: string,
    avatarUrl?: string | null,
    companion?: string | null
  ) => {
    if (!user) return;
    const cleanName = displayName.trim().slice(0, 32) || user.displayName;
    if (user.isDev) {
      const nextCompanion = companion === undefined ? user.companion : companion;
      sessionStorage.setItem(
        DEV_SESSION_KEY,
        JSON.stringify({ userId: user.userId, displayName: cleanName, companion: nextCompanion })
      );
      setUser({
        ...user,
        displayName: cleanName,
        avatarUrl: avatarUrl ?? user.avatarUrl,
        companion: nextCompanion,
        token: buildDevToken(user.userId, cleanName, nextCompanion),
      });
      return;
    }

    if (user.token.startsWith("ul.")) {
      const res = await fetch("/api/profile", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${user.token}`,
        },
        body: JSON.stringify({ displayName: cleanName, avatarUrl, companion }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        token?: string;
        user?: {
          displayName: string;
          avatarUrl: string | null;
          companion?: string | null;
          username?: string;
          mustChangePassword?: boolean;
          isAdmin?: boolean;
        };
      };
      if (!res.ok) {
        throw new Error(data.error || "Failed to update profile");
      }
      const nextUser: AppUser = {
        ...user,
        displayName: data.user?.displayName ?? cleanName,
        avatarUrl: data.user?.avatarUrl ?? avatarUrl ?? user.avatarUrl,
        companion: data.user?.companion ?? null,
        token: data.token ?? user.token,
        username: data.user?.username ?? user.username,
        mustChangePassword: data.user?.mustChangePassword ?? user.mustChangePassword,
        isAdmin: data.user?.isAdmin ?? user.isAdmin,
      };
      localStorage.setItem(USERNAME_SESSION_KEY, JSON.stringify(nextUser));
      setUser(nextUser);
      return;
    }

    if (supabase) {
      const { error } = await supabase
        .from("profiles")
        .update({
          display_name: cleanName,
          ...(avatarUrl !== undefined ? { avatar_url: avatarUrl } : {}),
          updated_at: new Date().toISOString(),
        })
        .eq("id", user.userId);
      if (error) throw error;
      setUser({
        ...user,
        displayName: cleanName,
        avatarUrl: avatarUrl !== undefined ? avatarUrl : user.avatarUrl,
      });
    }
  };

  const signOut = async () => {
    localStorage.removeItem(USERNAME_SESSION_KEY);
    if (user?.isDev) {
      sessionStorage.removeItem(DEV_SESSION_KEY);
      setUser(null);
      return;
    }
    if (supabase) {
      await supabase.auth.signOut();
    }
    setUser(null);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        isDevMode,
        signInWithEmail,
        signUpWithEmail,
        signInWithGoogle,
        signInWithUsername,
        changePassword,
        signInDev,
        updateProfile,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
