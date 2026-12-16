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
  token: string;
  isDev: boolean;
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
  signInDev: (displayName: string) => void;
  updateProfile: (displayName: string, avatarUrl?: string | null) => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const DEV_SESSION_KEY = "poker_lounge_dev_user";

function buildDevToken(userId: string, displayName: string): string {
  return `dev:${userId}:${encodeURIComponent(displayName)}`;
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

      if (useSupabase && supabase) {
        const {
          data: { session },
        } = await supabase.auth.getSession();
        if (session?.user && active) {
          await loadSupabaseProfile(session.user, session.access_token);
        }
        const { data: sub } = supabase.auth.onAuthStateChange((_event, nextSession) => {
          if (nextSession?.user) {
            loadSupabaseProfile(nextSession.user, nextSession.access_token);
          } else {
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
          const parsed = JSON.parse(raw) as { userId: string; displayName: string };
          setUser({
            userId: parsed.userId,
            email: null,
            displayName: parsed.displayName,
            avatarUrl: null,
            token: buildDevToken(parsed.userId, parsed.displayName),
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

  const updateProfile = async (displayName: string, avatarUrl?: string | null) => {
    if (!user) return;
    const cleanName = displayName.trim().slice(0, 32) || user.displayName;
    if (user.isDev) {
      sessionStorage.setItem(
        DEV_SESSION_KEY,
        JSON.stringify({ userId: user.userId, displayName: cleanName })
      );
      setUser({
        ...user,
        displayName: cleanName,
        avatarUrl: avatarUrl ?? user.avatarUrl,
        token: buildDevToken(user.userId, cleanName),
      });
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
