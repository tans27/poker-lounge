import { useEffect, useState, type FormEvent } from "react";
import { Spade, Sparkles } from "lucide-react";
import { useAuth } from "../contexts/AuthContext.tsx";
import { LanguageToggleButton } from "./LanguageToggleButton.tsx";
import { ThemeToggleButton } from "./ThemeToggleButton.tsx";
import { Button } from "./ui/Button.tsx";
import { TextField } from "./ui/Field.tsx";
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
    <div className="min-h-dvh bg-ground felt-ground flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl paper p-7">
        <div className="flex items-center justify-between gap-3 mb-5">
          <Spade className="w-7 h-7 text-ink" />
          <div className="flex items-center gap-1.5">
            <LanguageToggleButton />
            <ThemeToggleButton />
          </div>
        </div>
        <h1 className="text-4xl leading-tight text-ink">PokerLounge</h1>
        <p className="text-sm text-ink-2 mt-1 mb-6">{t("Private No-Limit Hold'em Home Games")}</p>

        {error && (
          <div className="mb-4 rounded-lg bg-bad/15 border border-bad/35 px-3 py-2 text-sm text-bad">
            {ts(error)}
          </div>
        )}

        {isDevMode ? (
          <form onSubmit={handleDevSubmit} className="space-y-4">
            <div className="rounded-xl bg-warn/12 border border-warn/35 p-3 text-xs text-warn flex gap-2.5">
              <Sparkles className="w-4 h-4 shrink-0 mt-0.5 text-warn" />
              <div>
                <p className="font-semibold text-warn">{t("Local Dev Mode Active")}</p>
                <p className="text-warn mt-0.5">
                  {t("Supabase credentials aren't configured yet. Sign in with any player name — open another browser tab to test playing against yourself!")}
                </p>
              </div>
            </div>

            <TextField
              label={t("Player Display Name")}
              value={devName}
              onChange={setDevName}
              placeholder={t("e.g. Alex, Danny, Sam")}
              maxLength={32}
              autoFocus
            />
            <Button type="submit" size="lg" className="w-full">
              {t("Enter PokerLounge")}
            </Button>
          </form>
        ) : (
          <form onSubmit={handleUsernameSubmit} className="space-y-4">
            <TextField
              label={t("Username")}
              required
              value={username}
              onChange={setUsername}
              placeholder={t("e.g. ltanh2")}
              maxLength={32}
              autoComplete="username"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              autoFocus
            />
            <TextField
              label={t("Password")}
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={setPassword}
              hint={t(
                "Use the username you were given. The default password is {password}. Change it after signing in.",
                { password: "123456" }
              )}
            />
            <Button type="submit" size="lg" disabled={submitting} className="w-full">
              {submitting ? t("Signing in...") : t("Sign In")}
            </Button>
          </form>
        )}
      </div>
    </div>
  );
}
