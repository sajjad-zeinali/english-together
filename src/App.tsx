import { useEffect, useState } from 'react';
import { Navigate, Outlet, Route, Routes } from 'react-router-dom';
import { useSession } from './context/SessionContext';
import { StudyRoomProvider } from './context/StudyRoomContext';
import { AppShell } from './components/layout/AppShell';
import { applyTheme, initialTheme, type Theme } from './lib/theme';
import { isSupabaseConfigured } from './lib/supabase';
import { AuthPage, type AuthMode } from './pages/AuthPage';
import { OnboardingPage } from './pages/OnboardingPage';
import { DashboardPage } from './pages/DashboardPage';
import { PlanPage } from './pages/PlanPage';
import { ActivityLogPage } from './pages/ActivityLogPage';
import { SharedProgressPage } from './pages/SharedProgressPage';
import { StudyRoomPage } from './pages/StudyRoomPage';

function LoadingScreen() {
  return (
    <div className="et-auth-bg flex min-h-screen items-center justify-center">
      <div className="et-fade-in flex flex-col items-center gap-3" role="status" aria-live="polite">
        <span className="h-7 w-7 animate-spin rounded-full border-2 border-indigo-200 border-t-indigo-600 dark:border-indigo-900 dark:border-t-indigo-300" />
        <p className="text-sm text-slate-500 dark:text-slate-400">Loading…</p>
      </div>
    </div>
  );
}

function InitializationError({
  message,
  title = "We couldn't restore your session",
}: {
  message: string;
  title?: string;
}) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 dark:bg-slate-950">
      <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 text-center dark:border-slate-800 dark:bg-slate-900">
        <h1 className="text-lg font-semibold text-slate-900 dark:text-slate-100">{title}</h1>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">{message}</p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="mt-5 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
        >
          Try again
        </button>
      </div>
    </div>
  );
}

function PublicOnly({ mode }: { mode: AuthMode }) {
  const { session, workspaceId, loading, initError } = useSession();
  if (initError) return <InitializationError message={initError} />;
  if (loading) return <LoadingScreen />;
  if (session && mode !== 'update') {
    return <Navigate to={workspaceId ? '/' : '/onboarding'} replace />;
  }
  return <AuthPage mode={mode} />;
}

function OnboardingRoute({ initialMode = 'create' }: { initialMode?: 'create' | 'join' }) {
  const { session, profile, workspaceId, loading, initError } = useSession();
  if (initError) return <InitializationError message={initError} />;
  if (loading) return <LoadingScreen />;
  if (!session) return <Navigate to="/login" replace />;
  if (!profile) {
    return (
      <InitializationError
        title="Your profile is unavailable"
        message="We couldn't load your profile. Please try again."
      />
    );
  }
  if (workspaceId) return <Navigate to="/" replace />;
  return <OnboardingPage initialMode={initialMode} />;
}

function ProtectedLayout({ theme, onToggleTheme }: { theme: Theme; onToggleTheme: () => void }) {
  const { session, profile, workspaceId, loading, initError } = useSession();

  if (initError) return <InitializationError message={initError} />;
  if (loading) return <LoadingScreen />;
  if (!session) return <Navigate to="/login" replace />;
  if (!profile) {
    return (
      <InitializationError
        title="Your profile is unavailable"
        message="We couldn't load your profile. Please try again."
      />
    );
  }
  if (!workspaceId) return <Navigate to="/onboarding" replace />;

  // AppShell keys its page wrapper by pathname for the route transition, which
  // would unmount a provider placed inside it. Presence and study state must
  // survive navigation, so the provider stays outside the keyed subtree.
  return (
    <StudyRoomProvider>
      <AppShell theme={theme} onToggleTheme={onToggleTheme}>
        {!isSupabaseConfigured && (
          <div className="mb-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100">
            Supabase is not configured. Add the two environment variables from .env.example, then restart.
          </div>
        )}
        <Outlet />
      </AppShell>
    </StudyRoomProvider>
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
      <Route path="/join" element={<OnboardingRoute initialMode="join" />} />
      <Route element={<ProtectedLayout theme={theme} onToggleTheme={toggleTheme} />}>
        <Route path="/" element={<DashboardPage />} />
        <Route path="/plan" element={<PlanPage />} />
        <Route path="/activity" element={<ActivityLogPage />} />
        <Route path="/shared" element={<SharedProgressPage />} />
        <Route path="/study" element={<StudyRoomPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
