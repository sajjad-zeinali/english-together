import { useEffect, useState } from 'react';
import { Navigate, Outlet, Route, Routes } from 'react-router-dom';
import { useSession } from './context/SessionContext';
import { AppShell } from './components/layout/AppShell';
import { applyTheme, initialTheme, type Theme } from './lib/theme';
import { isSupabaseConfigured } from './lib/supabase';
import { AuthPage, type AuthMode } from './pages/AuthPage';
import { OnboardingPage } from './pages/OnboardingPage';
import { DashboardPage } from './pages/DashboardPage';
import { PlanPage } from './pages/PlanPage';
import { ActivityLogPage } from './pages/ActivityLogPage';
import { SharedProgressPage } from './pages/SharedProgressPage';

function LoadingScreen() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 dark:bg-slate-950">
      <p className="text-sm text-slate-500 dark:text-slate-400">Loading…</p>
    </div>
  );
}

function PublicOnly({ mode }: { mode: AuthMode }) {
  const { session, workspaceId, loading } = useSession();
  if (loading) return <LoadingScreen />;
  if (session && mode !== 'update') {
    return <Navigate to={workspaceId ? '/' : '/onboarding'} replace />;
  }
  return <AuthPage mode={mode} />;
}

function OnboardingRoute() {
  const { session, workspaceId, loading } = useSession();
  if (loading) return <LoadingScreen />;
  if (!session) return <Navigate to="/login" replace />;
  if (workspaceId) return <Navigate to="/" replace />;
  return <OnboardingPage />;
}

function ProtectedLayout({ theme, onToggleTheme }: { theme: Theme; onToggleTheme: () => void }) {
  const { session, profile, workspaceId, loading } = useSession();

  if (loading || (session && !profile)) return <LoadingScreen />;
  if (!session) return <Navigate to="/login" replace />;
  if (!workspaceId) return <Navigate to="/onboarding" replace />;

  return (
    <AppShell theme={theme} onToggleTheme={onToggleTheme}>
      {!isSupabaseConfigured && (
        <div className="mb-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100">
          Supabase is not configured. Add the two environment variables from .env.example, then restart.
        </div>
      )}
      <Outlet />
    </AppShell>
  );
}

export default function App() {
  const [theme, setTheme] = useState<Theme>(() => initialTheme());

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  const toggleTheme = () => setTheme((current) => (current === 'dark' ? 'light' : 'dark'));

  return (
    <Routes>
      <Route path="/login" element={<PublicOnly mode="login" />} />
      <Route path="/signup" element={<PublicOnly mode="signup" />} />
      <Route path="/forgot-password" element={<PublicOnly mode="forgot" />} />
      <Route path="/update-password" element={<PublicOnly mode="update" />} />
      <Route path="/onboarding" element={<OnboardingRoute />} />
      <Route element={<ProtectedLayout theme={theme} onToggleTheme={toggleTheme} />}>
        <Route path="/" element={<DashboardPage />} />
        <Route path="/plan" element={<PlanPage />} />
        <Route path="/activity" element={<ActivityLogPage />} />
        <Route path="/shared" element={<SharedProgressPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
