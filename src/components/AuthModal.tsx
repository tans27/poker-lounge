import { useEffect, useState, type FormEvent } from "react";
import { Spade, Sparkles, UserCheck } from "lucide-react";
import { useAuth } from "../contexts/AuthContext.tsx";
import { LanguageToggleButton } from "./LanguageToggleButton.tsx";
import { ThemeToggleButton } from "./ThemeToggleButton.tsx";
import { useLang } from "../contexts/LanguageContext.tsx";

export function AuthScreen() {
  const { isDevMode, signInDev, signInWithUsername } = useAuth();
  const { t, ts } = useLang();
  const [devName, setDevName] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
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

  const handleUsernameSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await signInWithUsername(username, password);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign in failed");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0b0f14] flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-[#121821] p-7 shadow-2xl">
        <div className="flex items-center justify-between gap-3 mb-6">
          <div className="flex items-center gap-3">
            <div className="h-11 w-11 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
              <Spade className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-tight text-white">PokerLounge</h1>
              <p className="text-xs text-slate-400">{t("Private No-Limit Hold'em Home Games")}</p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <LanguageToggleButton />
            <ThemeToggleButton />
          </div>
        </div>

        {error && (
          <div className="mb-4 rounded-lg bg-rose-500/10 border border-rose-500/30 px-3 py-2 text-sm text-rose-300">
            {ts(error)}
          </div>
        )}

        {isDevMode ? (
          <form onSubmit={handleDevSubmit} className="space-y-4">
            <div className="rounded-xl bg-amber-500/10 border border-amber-500/25 p-3 text-xs text-amber-200 flex gap-2.5">
              <Sparkles className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
              <div>
                <p className="font-semibold text-amber-300">{t("Local Dev Mode Active")}</p>
                <p className="text-amber-200/80 mt-0.5">
                  {t("Supabase credentials aren't configured yet. Sign in with any player name — open another browser tab to test playing against yourself!")}
                </p>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                {t("Player Display Name")}
              </label>
              <input
                type="text"
                value={devName}
                onChange={(e) => setDevName(e.target.value)}
                placeholder={t("e.g. Alex, Danny, Sam")}
                maxLength={32}
                autoFocus
                className="w-full rounded-xl bg-[#0b0f14] border border-slate-700 px-3.5 py-2.5 text-base sm:text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
              />
            </div>

            <button
              type="submit"
              className="w-full min-h-[46px] rounded-xl bg-emerald-600 hover:bg-emerald-500 active:scale-[0.98] text-white font-semibold py-2.5 text-sm transition cursor-pointer"
            >
              {t("Enter PokerLounge")}
            </button>
          </form>
        ) : (
          <form onSubmit={handleUsernameSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                {t("Username")}
              </label>
              <input
                type="text"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder={t("e.g. ltanh2")}
                maxLength={32}
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                autoFocus
                className="w-full rounded-xl bg-[#0b0f14] border border-slate-700 px-3.5 py-2.5 text-base sm:text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                {t("Password")}
              </label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full rounded-xl bg-[#0b0f14] border border-slate-700 px-3.5 py-2.5 text-base sm:text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
              />
              <p className="mt-1.5 text-xs text-slate-400">
                {t(
                  "Use the username you were given. The default password is {password}. Change it after signing in.",
                  { password: "123456" }
                )}
              </p>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full min-h-[46px] flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 active:scale-[0.98] disabled:opacity-50 text-white font-semibold py-2.5 text-sm transition cursor-pointer"
            >
              <UserCheck className="w-4 h-4" />
              {submitting ? t("Signing in...") : t("Sign In")}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
