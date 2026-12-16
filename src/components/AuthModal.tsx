import { useEffect, useState, type FormEvent } from "react";
import { Spade, ShieldCheck, Sparkles } from "lucide-react";
import { useAuth } from "../contexts/AuthContext.tsx";

export function AuthScreen() {
  const { isDevMode, signInDev, signInWithEmail, signUpWithEmail, signInWithGoogle } = useAuth();
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [devName, setDevName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const searchParams = new URLSearchParams(window.location.search);
    const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    const oauthError =
      searchParams.get("error_description") ||
      searchParams.get("error") ||
      hashParams.get("error_description") ||
      hashParams.get("error");
    if (oauthError) {
      setError(oauthError);
      window.history.replaceState({}, document.title, window.location.pathname);
    }
  }, []);

  const handleDevSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!devName.trim()) {
      setError("Enter a player name to join");
      return;
    }
    signInDev(devName);
  };

  const handleGoogleSignIn = async () => {
    setError(null);
    setInfo(null);
    setSubmitting(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Google OAuth sign-in failed";
      if (msg.toLowerCase().includes("provider is not enabled")) {
        setError(
          "Google OAuth is not enabled yet in Supabase (Authentication → Providers → Google)."
        );
      } else {
        setError(msg);
      }
      setSubmitting(false);
    }
  };

  const handleSupabaseSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    setSubmitting(true);
    try {
      if (mode === "signin") {
        await signInWithEmail(email, password);
      } else {
        const res = await signUpWithEmail(
          email,
          password,
          displayName || email.split("@")[0]
        );
        if (res.needsEmailConfirmation) {
          setInfo(
            "Account created! Check your email to confirm your account, then sign in."
          );
          setMode("signin");
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0b0f14] flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-[#121821] p-7 shadow-2xl">
        <div className="flex items-center gap-3 mb-6">
          <div className="h-11 w-11 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
            <Spade className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-tight text-white">PokerLounge</h1>
            <p className="text-xs text-slate-400">Private No-Limit Hold&apos;em Home Games</p>
          </div>
        </div>

        {error && (
          <div className="mb-4 rounded-lg bg-rose-500/10 border border-rose-500/30 px-3 py-2 text-sm text-rose-300">
            {error}
          </div>
        )}

        {info && (
          <div className="mb-4 rounded-lg bg-emerald-500/10 border border-emerald-500/30 px-3 py-2 text-sm text-emerald-300">
            {info}
          </div>
        )}

        {isDevMode ? (
          <form onSubmit={handleDevSubmit} className="space-y-4">
            <div className="rounded-xl bg-amber-500/10 border border-amber-500/25 p-3 text-xs text-amber-200 flex gap-2.5">
              <Sparkles className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
              <div>
                <p className="font-semibold text-amber-300">Local Dev Mode Active</p>
                <p className="text-amber-200/80 mt-0.5">
                  Supabase credentials aren&apos;t configured yet. Sign in with any player name —
                  open another browser tab to test playing against yourself!
                </p>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Player Display Name
              </label>
              <input
                type="text"
                value={devName}
                onChange={(e) => setDevName(e.target.value)}
                placeholder="e.g. Alex, Danny, Sam"
                maxLength={32}
                autoFocus
                className="w-full rounded-xl bg-[#0b0f14] border border-slate-700 px-3.5 py-2.5 text-base sm:text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
              />
            </div>

            <button
              type="submit"
              className="w-full min-h-[46px] rounded-xl bg-emerald-600 hover:bg-emerald-500 active:scale-[0.98] text-white font-semibold py-2.5 text-sm transition cursor-pointer"
            >
              Enter PokerLounge
            </button>
          </form>
        ) : (
          <div className="space-y-4">
            <button
              type="button"
              disabled={submitting}
              onClick={handleGoogleSignIn}
              className="w-full min-h-[46px] flex items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-800/70 hover:bg-slate-800 active:scale-[0.98] disabled:opacity-50 py-2.5 text-sm font-medium text-white transition cursor-pointer"
            >
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
              Continue with Google
            </button>

            <div className="relative flex items-center py-1">
              <div className="flex-grow border-t border-slate-800" />
              <span className="mx-3 text-xs text-slate-500 uppercase">or email</span>
              <div className="flex-grow border-t border-slate-800" />
            </div>

            <form onSubmit={handleSupabaseSubmit} className="space-y-3">
              {mode === "signup" && (
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Display Name
                  </label>
                  <input
                    type="text"
                    required
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Your table nickname"
                    className="w-full rounded-xl bg-[#0b0f14] border border-slate-700 px-3.5 py-2.5 text-base sm:text-sm text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Email</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full rounded-xl bg-[#0b0f14] border border-slate-700 px-3.5 py-2.5 text-base sm:text-sm text-white focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Password</label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full rounded-xl bg-[#0b0f14] border border-slate-700 px-3.5 py-2.5 text-base sm:text-sm text-white focus:outline-none focus:border-emerald-500"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full min-h-[46px] rounded-xl bg-emerald-600 hover:bg-emerald-500 active:scale-[0.98] disabled:opacity-50 text-white font-semibold py-2.5 text-sm transition cursor-pointer"
              >
                {submitting
                  ? "Please wait..."
                  : mode === "signin"
                    ? "Sign In"
                    : "Create Account"}
              </button>
            </form>

            <p className="text-center text-xs text-slate-400">
              {mode === "signin" ? "New to PokerLounge?" : "Already have an account?"}{" "}
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setInfo(null);
                  setMode(mode === "signin" ? "signup" : "signin");
                }}
                className="text-emerald-400 hover:underline font-medium cursor-pointer"
              >
                {mode === "signin" ? "Create account" : "Sign in"}
              </button>
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
