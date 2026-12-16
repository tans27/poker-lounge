import { Suspense, lazy } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AuthProvider, useAuth } from "./contexts/AuthContext.tsx";
import { ThemeProvider } from "./contexts/ThemeContext.tsx";
import { AuthScreen } from "./components/AuthModal.tsx";

const LobbyPage = lazy(() =>
  import("./pages/LobbyPage.tsx").then((m) => ({ default: m.LobbyPage }))
);
const TablePage = lazy(() =>
  import("./pages/TablePage.tsx").then((m) => ({ default: m.TablePage }))
);

function PageLoadingFallback() {
  return (
    <div className="min-h-screen bg-[#0b0f14] flex items-center justify-center text-sm text-slate-400">
      Loading PokerLounge...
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
    <ThemeProvider>
      <BrowserRouter>
        <AuthProvider>
          <AppRoutes />
        </AuthProvider>
      </BrowserRouter>
    </ThemeProvider>
  );
}
