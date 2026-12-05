import type { ReactElement } from 'react';
import { NavLink } from 'react-router-dom';
import {
  CalendarIcon,
  CheckIcon,
  ClockIcon,
  HomeIcon,
  UsersIcon,
  type IconProps,
} from '../ui/Icons';

interface NavItem {
  to: string;
  label: string;
  icon: (props: IconProps) => ReactElement;
  end?: boolean;
}

export const NAV_ITEMS: NavItem[] = [
  { to: '/', label: 'Dashboard', icon: HomeIcon, end: true },
  { to: '/plan', label: 'My Plan', icon: CalendarIcon },
  { to: '/activity', label: 'Activity Log', icon: CheckIcon },
  { to: '/shared', label: 'Shared Progress', icon: UsersIcon },
  { to: '/study', label: 'Study Room', icon: ClockIcon },
];

const linkClass = ({ isActive }: { isActive: boolean }) =>
  `group relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-all duration-200 active:scale-[0.98] ${
    isActive
      ? 'bg-indigo-50 text-indigo-700 shadow-sm shadow-indigo-900/5 dark:bg-indigo-950/70 dark:text-indigo-200'
      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white'
  }`;

export function SidebarNav() {
  return (
    <nav className="hidden w-60 shrink-0 flex-col gap-1 border-r border-slate-200/80 bg-white/60 p-4 backdrop-blur md:flex dark:border-slate-800 dark:bg-slate-900/40">
      <div className="mb-7 flex items-center gap-2.5 px-3">
        <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600 text-sm font-bold text-white shadow-sm shadow-indigo-600/25">
          ET
        </span>
        <span className="text-[15px] font-semibold tracking-tight text-slate-900 dark:text-slate-100">
          English Together
        </span>
      </div>
      <p className="mb-2 px-3 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400 dark:text-slate-500">
        Workspace
      </p>
      {NAV_ITEMS.map((item) => (
        <NavLink key={item.to} to={item.to} end={item.end} className={linkClass}>
          {({ isActive }) => (
            <>
              {isActive && (
                <span className="absolute inset-y-2 left-0 w-0.5 rounded-r-full bg-indigo-600 dark:bg-indigo-400" />
              )}
              <item.icon className={`h-[18px] w-[18px] ${isActive ? 'text-indigo-600 dark:text-indigo-300' : ''}`} />
              {item.label}
            </>
          )}
        </NavLink>
      ))}
      <div className="mt-auto px-3 pt-6 text-[11px] leading-relaxed text-slate-400 dark:text-slate-500">
        Focused learning, shared gently.
      </div>
    </nav>
  );
}

export function BottomNav() {
  return (
    <nav className="et-bottom-nav fixed inset-x-0 bottom-0 z-30 grid min-h-20 grid-cols-5 border-t border-slate-200/80 bg-white/95 pb-[var(--et-safe-bottom)] pl-[var(--et-safe-left)] pr-[var(--et-safe-right)] backdrop-blur-xl md:hidden dark:border-slate-800 dark:bg-slate-900/95">
      {NAV_ITEMS.map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          end={item.end}
          className={({ isActive }) =>
            `flex min-w-0 flex-col items-center justify-center gap-1 px-1 py-2 text-[10px] font-medium transition-all duration-200 active:scale-95 ${
              isActive
                ? 'text-indigo-600 dark:text-indigo-300'
                : 'text-slate-500 dark:text-slate-400'
            }`
          }
        >
          {({ isActive }) => (
            <>
              <span
                className={`flex h-7 w-10 shrink-0 items-center justify-center rounded-full transition-colors ${
                  isActive ? 'bg-indigo-50 dark:bg-indigo-950/70' : ''
                }`}
              >
                <item.icon className="h-[18px] w-[18px]" />
              </span>
              <span className="inline-flex w-full min-h-[26px] items-center justify-center break-words text-center leading-[1.25]">
                {item.label}
              </span>
            </>
          )}
        </NavLink>
      ))}
    </nav>
  );
}
