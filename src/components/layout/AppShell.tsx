import type { ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import type { Theme } from '../../lib/theme';
import { BottomNav, SidebarNav } from './Nav';
import { Header } from './Header';

const TITLES: Record<string, string> = {
  '/': 'Dashboard',
  '/plan': 'My Plan',
  '/activity': 'Activity Log',
  '/shared': 'Shared Progress',
  '/study': 'Study Room',
};

export function AppShell({
  children,
  theme,
  onToggleTheme,
}: {
  children: ReactNode;
  theme: Theme;
  onToggleTheme: () => void;
}) {
  const { pathname } = useLocation();

  return (
    <div className="et-app-bg flex min-h-screen text-slate-900 dark:text-slate-100">
      <SidebarNav />
      <div className="flex min-w-0 flex-1 flex-col">
        <Header title={TITLES[pathname] ?? 'English Together'} theme={theme} onToggleTheme={onToggleTheme} />
        <main className="mx-auto w-full max-w-5xl flex-1 pb-[var(--et-bottom-chrome)] pl-[var(--et-gutter-left)] pr-[var(--et-gutter-right)] pt-6 md:pb-10">
          <div key={pathname} className="et-page-enter">
            {children}
          </div>
        </main>
      </div>
      <BottomNav />
    </div>
  );
}
