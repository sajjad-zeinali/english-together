import { Card, CardTitle } from '../ui/Card';
import { EmptyState } from '../ui/EmptyState';
import { formatDateTime, formatDuration } from '../../lib/dates';
import { SKILL_LABELS } from '../../lib/constants';
import { minutesFromDuration } from '../../lib/studyRoom';
import type { StudySession } from '../../types/database';

interface RecentStudySessionsProps {
  sessions: StudySession[];
  selfId: string;
  partnerName: string | null;
}

export function RecentStudySessions({
  sessions,
  selfId,
  partnerName,
}: RecentStudySessionsProps) {
  return (
    <Card>
      <CardTitle>Recent Study Room sessions</CardTitle>
      {sessions.length === 0 ? (
        <div className="mt-4">
          <EmptyState
            title="No study sessions yet"
            description="Start a session and it will appear here for both members."
          />
        </div>
      ) : (
        <ul className="mt-4 divide-y divide-slate-100 dark:divide-slate-800">
          {sessions.map((session) => {
            const minutes =
              session.duration_minutes ?? minutesFromDuration(session.duration_seconds);
            const member =
              session.user_id === selfId ? 'You' : partnerName ?? 'Your partner';
            return (
              <li key={session.id} className="py-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-slate-800 dark:text-slate-100">
                      {session.title ?? 'Untitled study session'}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      {member} · {formatDateTime(session.started_at)}
                      {session.ended_at ? ` → ${formatDateTime(session.ended_at)}` : ''}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {session.saved_at === null && (
                      <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-700 dark:bg-amber-950 dark:text-amber-300">
                        Awaiting save
                      </span>
                    )}
                    <span className="rounded-lg bg-slate-100 px-2 py-1 text-xs font-medium tabular-nums text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                      {formatDuration(minutes)}
                    </span>
                  </div>
                </div>
                <p className="mt-1 text-xs font-medium text-indigo-600 dark:text-indigo-300">
                  {session.skill ? SKILL_LABELS[session.skill] : 'Skill not recorded'}
                </p>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
