import type { PlannedSession } from '../../types/database';
import { SKILL_LABELS } from '../../lib/constants';
import { formatActivityDate, formatDuration } from '../../lib/dates';
import { planProgress } from '../../lib/planProgress';
import { Button } from '../ui/Button';
import { ProgressBar } from '../ui/ProgressBar';
import { PencilIcon, PlusIcon, TrashIcon } from '../ui/Icons';

interface PlanRowProps {
  session: PlannedSession;
  onEdit: (session: PlannedSession) => void;
  onDelete: (session: PlannedSession) => void;
  onToggleComplete: (session: PlannedSession) => void;
  onLogActivity: (session: PlannedSession) => void;
  /** True when an activity is linked to this planned session. */
  logged?: boolean;
  /** Minutes from successfully saved Activities linked to this plan. */
  progressMinutes?: number;
}

export function PlanRow({
  session,
  onEdit,
  onDelete,
  onToggleComplete,
  onLogActivity,
  logged = false,
  progressMinutes = 0,
}: PlanRowProps) {
  const canLog = !session.completed && !logged;
  const progress = planProgress(progressMinutes, session.duration_minutes);
  return (
    <li className="flex flex-col gap-3 rounded-xl border border-slate-200/80 bg-white/50 p-4 transition-colors hover:border-slate-300 hover:bg-white sm:flex-row sm:items-center sm:justify-between dark:border-slate-800 dark:bg-slate-900/40 dark:hover:border-slate-700 dark:hover:bg-slate-900">
      <div className="flex min-w-0 items-start gap-3">
        <input
          type="checkbox"
          className="mt-1 h-4 w-4 shrink-0 rounded border-slate-300 accent-indigo-600"
          checked={session.completed}
          disabled={logged}
          onChange={() => onToggleComplete(session)}
          aria-label={`Mark ${session.title} as ${session.completed ? 'pending' : 'complete'}`}
        />
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              {SKILL_LABELS[session.skill]}
            </span>
            <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
              {formatDuration(session.duration_minutes)}
            </span>
            {session.planned_date && (
              <span className="text-xs text-slate-500 dark:text-slate-400">
                Planned {formatActivityDate(session.planned_date)}
              </span>
            )}
            {logged && (
              <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
                Logged
              </span>
            )}
          </div>
          <p
            className={`mt-1 break-words font-medium ${
              session.completed
                ? 'text-slate-500 line-through dark:text-slate-400'
                : 'text-slate-900 dark:text-slate-100'
            }`}
          >
            {session.title}
          </p>
          {progressMinutes > 0 && (
            <div className="mt-2 max-w-xs space-y-1">
              <div className="flex items-center justify-between gap-3 text-[11px] font-medium text-slate-600 dark:text-slate-300">
                <span className="tabular-nums">
                  {formatDuration(progressMinutes)} / {formatDuration(session.duration_minutes)} studied
                </span>
                <span className="tabular-nums">{progress.percent}%</span>
              </div>
              <ProgressBar percent={progress.percent} label={`Progress for ${session.title}`} />
              <p className="text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
                Saved focus time stays even when the plan is open; choose Yes to mark it Logged.
              </p>
              {progress.beyondMinutes > 0 && (
                <p className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                  {formatDuration(progress.beyondMinutes)} beyond target
                </p>
              )}
            </div>
          )}
        </div>
      </div>
      <div className="flex shrink-0 flex-wrap gap-1">
        {canLog && (
          <Button variant="secondary" size="sm" onClick={() => onLogActivity(session)}>
            <PlusIcon className="h-4 w-4" />
            Log activity
          </Button>
        )}
        <Button variant="ghost" size="sm" onClick={() => onEdit(session)} aria-label={`Edit plan: ${session.title}`}>
          <PencilIcon className="h-4 w-4" />
          <span>Edit</span>
        </Button>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => onDelete(session)}
          aria-label={`Delete plan: ${session.title}`}
          className="text-rose-600 dark:text-rose-400"
        >
          <TrashIcon className="h-4 w-4" />
          <span>Delete</span>
        </Button>
      </div>
    </li>
  );
}
