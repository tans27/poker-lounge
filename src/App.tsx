import { Suspense, lazy } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AuthProvider, useAuth } from "./contexts/AuthContext.tsx";
import { ThemeProvider } from "./contexts/ThemeContext.tsx";
import { AuthScreen } from "./components/AuthModal.tsx";
import { LanguageProvider, useLang } from "./contexts/LanguageContext.tsx";

const LobbyPage = lazy(() =>
  import("./pages/LobbyPage.tsx").then((m) => ({ default: m.LobbyPage }))
);
const TablePage = lazy(() =>
  import("./pages/TablePage.tsx").then((m) => ({ default: m.TablePage }))
);

function PageLoadingFallback() {
  const { t } = useLang();
  return (
    <div className="min-h-dvh bg-ground felt-ground flex items-center justify-center text-sm text-ink-2">
      {t("Loading PokerLounge...")}
    </div>
  );
}

function AppRoutes() {
  const { user, loading } = useAuth();

  if (loading) {
    return <PageLoadingFallback />;
  }

  if (!user) {
    return <AuthScreen />;
  }

  return (
    <Suspense fallback={<PageLoadingFallback />}>
      <Routes>
        <Route path="/" element={<LobbyPage />} />
        <Route path="/table/:tableId" element={<TablePage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
}

export function App() {
  return (
    <LanguageProvider>
      <ThemeProvider>
        <BrowserRouter>
          <AuthProvider>
            <AppRoutes />
          </AuthProvider>
        </BrowserRouter>
      </ThemeProvider>
    </LanguageProvider>
  );
}
