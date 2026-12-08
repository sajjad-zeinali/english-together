import type { Activity } from '../../types/database';
import { SKILL_COLORS, SKILL_LABELS } from '../../lib/constants';
import { formatActivityDate, formatDuration } from '../../lib/dates';
import { safeSourceUrl } from '../../lib/activityUrl';
import { Button } from '../ui/Button';
import { PencilIcon, TrashIcon } from '../ui/Icons';

interface ActivityRowProps {
  activity: Activity;
  onEdit: (activity: Activity) => void;
  onDelete: (activity: Activity) => void;
}

export function ActivityRow({ activity, onEdit, onDelete }: ActivityRowProps) {
  // Defense in depth: a legacy/unsafe value is shown as plain text, never as a
  // clickable link. New values are already normalized by ActivityForm.
  const sourceUrl = safeSourceUrl(activity.source_url);

  return (
    <li className="flex flex-col gap-3 rounded-xl border border-slate-200/80 bg-white/50 p-4 transition-colors hover:border-slate-300 hover:bg-white sm:flex-row sm:items-start sm:justify-between dark:border-slate-800 dark:bg-slate-900/40 dark:hover:border-slate-700 dark:hover:bg-slate-900">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
            <span className={`h-1.5 w-1.5 rounded-full ${SKILL_COLORS[activity.skill]}`} aria-hidden="true" />
            {SKILL_LABELS[activity.skill]}
          </span>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            {formatActivityDate(activity.activity_date)}
          </span>
          <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
            {formatDuration(activity.duration_minutes)}
          </span>
        </div>
        <p className="mt-1.5 break-words font-medium text-slate-900 dark:text-slate-100">
          {activity.title}
        </p>
        {activity.notes && (
          <p className="mt-1 whitespace-pre-wrap break-words text-sm text-slate-600 dark:text-slate-300">
            {activity.notes}
          </p>
        )}
        {activity.source_url &&
          (sourceUrl ? (
            <a
              href={sourceUrl}
              target="_blank"
              rel="noreferrer noopener"
              className="mt-1 block truncate text-sm text-indigo-600 underline dark:text-indigo-300"
            >
              {activity.source_url}
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
          ) : (
            <span className="mt-1 block truncate text-sm text-slate-500 dark:text-slate-400">
              {activity.source_url} (invalid link)
            </span>
          ))}
      </div>
      <div className="flex shrink-0 gap-1">
        <Button variant="ghost" size="sm" onClick={() => onEdit(activity)} aria-label={`Edit activity: ${activity.title}`}>
          <PencilIcon className="h-4 w-4" />
          <span>Edit</span>
        </Button>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => onDelete(activity)}
          aria-label={`Delete activity: ${activity.title}`}
          className="text-rose-600 dark:text-rose-400"
        >
          <TrashIcon className="h-4 w-4" />
          <span>Delete</span>
        </Button>
      </div>
    </li>
  );
}
