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
    <header className="flex items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3 md:px-8 dark:border-slate-800 dark:bg-slate-900">
      <div className="flex items-center gap-2 md:hidden">
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-sm font-bold text-white">
          ET
        </span>
        <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          English Together
        </span>
      </div>
      <h1 className="hidden text-lg font-semibold text-slate-900 md:block dark:text-slate-100">
        {title}
      </h1>
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
        >
          {theme === 'dark' ? <SunIcon className="h-5 w-5" /> : <MoonIcon className="h-5 w-5" />}
        </button>
        <span className="hidden max-w-32 truncate text-sm text-slate-600 sm:inline dark:text-slate-300">
          {profile?.display_name}
        </span>
        <Button variant="ghost" size="sm" onClick={() => void signOut()} aria-label="Log out">
          <LogoutIcon className="h-5 w-5" />
          <span className="hidden sm:inline">Log out</span>
        </Button>
      </div>
    </header>
  );
}
