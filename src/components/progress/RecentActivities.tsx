import type { Activity } from '../../types/database';
import { SKILL_LABELS } from '../../lib/constants';
import { formatActivityDate, formatDuration } from '../../lib/dates';
import { Card, CardTitle } from '../ui/Card';
import { EmptyState } from '../ui/EmptyState';

interface RecentActivitiesProps {
  activities: Activity[];
  title?: string;
}

/** Shared view: intentionally shows only skill, title, duration and date. */
export function RecentActivities({ activities, title = 'Recent activities' }: RecentActivitiesProps) {
  return (
    <Card>
      <CardTitle>{title}</CardTitle>
      {activities.length === 0 ? (
        <div className="mt-4">
          <EmptyState title="No activities yet" description="Completed activities will appear here." />
        </div>
      ) : (
        <ul className="mt-4 divide-y divide-slate-100 dark:divide-slate-800">
          {activities.map((activity) => (
            <li key={activity.id} className="flex items-start justify-between gap-3 py-3">
              <div className="min-w-0">
                <p className="break-words text-sm font-medium text-slate-900 dark:text-slate-100">
                  {activity.title}
                </p>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  {SKILL_LABELS[activity.skill]} · {formatActivityDate(activity.activity_date)}
                </p>
              </div>
              <span className="shrink-0 text-sm font-medium tabular-nums text-slate-700 dark:text-slate-200">
                {formatDuration(activity.duration_minutes)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
