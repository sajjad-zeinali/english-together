import type { Theme } from '../../lib/theme';
import { useSession } from '../../context/SessionContext';
import { Button } from '../ui/Button';
import { LogoutIcon, MoonIcon, SunIcon } from '../ui/Icons';

interface HeaderProps {
  title: string;
  theme: Theme;
  onToggleTheme: () => void;
}

export function Header({ title, theme, onToggleTheme }: HeaderProps) {
  const { profile, signOut } = useSession();

  return (
    <header className="sticky top-0 z-20 flex items-center justify-between gap-3 border-b border-slate-200/80 bg-white/85 py-3 pl-[var(--et-gutter-left)] pr-[var(--et-gutter-right)] backdrop-blur-xl dark:border-slate-800 dark:bg-slate-900/85">
      <div className="flex items-center gap-2 md:hidden">
        <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-indigo-600 text-sm font-bold text-white shadow-sm shadow-indigo-600/25">
          ET
        </span>
        <span className="text-sm font-semibold tracking-tight text-slate-900 dark:text-slate-100">
          English Together
        </span>
      </div>
      {/* Each route provides the page's h1; this desktop label is secondary. */}
      <p className="hidden text-lg font-semibold tracking-tight text-slate-900 md:block dark:text-slate-100">
        {title}
      </p>
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          className="rounded-xl p-2 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
        >
          {theme === 'dark' ? <SunIcon className="h-5 w-5" /> : <MoonIcon className="h-5 w-5" />}
        </button>
        <span className="hidden items-center gap-2 text-sm text-slate-600 sm:flex dark:text-slate-300">
          <span className="flex h-7 w-7 items-center justify-center rounded-full bg-indigo-50 text-xs font-semibold text-indigo-700 dark:bg-indigo-950 dark:text-indigo-200">
            {(profile?.display_name ?? '?').slice(0, 1).toUpperCase()}
          </span>
          <span className="max-w-28 truncate">{profile?.display_name}</span>
        </span>
        <Button variant="ghost" size="sm" onClick={() => void signOut()} aria-label="Log out">
          <LogoutIcon className="h-5 w-5" />
          <span className="hidden sm:inline">Log out</span>
        </Button>
      </div>
    </header>
  );
}
