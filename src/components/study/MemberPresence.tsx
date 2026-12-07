import { Card } from '../ui/Card';
import {
  STUDY_STATUS_LABELS,
  type MemberStudyStatus,
} from '../../lib/studyRoom';

interface MemberPresenceProps {
  name: string;
  status: MemberStudyStatus;
  isSelf?: boolean;
  elapsedText?: string | null;
  /** True only until the first presence sync, so we do not claim Offline. */
  connecting?: boolean;
}

const DOT: Record<MemberStudyStatus, string> = {
  studying: 'bg-emerald-500',
  paused: 'bg-amber-400',
  online: 'bg-indigo-500',
  'offline-session-running': 'bg-amber-500',
  'offline-session-paused': 'bg-amber-600',
  offline: 'bg-slate-400 dark:bg-slate-600',
};

function description(status: MemberStudyStatus, elapsedText?: string | null): string {
  switch (status) {
    case 'studying':
      return elapsedText ? `Studying for ${elapsedText}` : 'A study session is running.';
    case 'paused':
      return 'Study time is paused until they press Resume.';
    case 'online':
      return 'Connected and ready to study.';
    case 'offline-session-running':
      return 'Session still running. It continues until they stop it.';
    case 'offline-session-paused':
      return 'Session is paused. It will not continue automatically.';
    case 'offline':
      return 'Not connected right now.';
  }
}

export function MemberPresence({
  name,
  status,
  isSelf = false,
  elapsedText = null,
  connecting = false,
}: MemberPresenceProps) {
  return (
    <Card className="flex items-center gap-3">
      <span
        className={`h-2.5 w-2.5 shrink-0 rounded-full ${DOT[status]} ${
          status === 'studying' ? 'ring-4 ring-emerald-100 dark:ring-emerald-950' : ''
        }`}
        aria-hidden="true"
      />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
            {name}
          </p>
          {isSelf && (
            <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-indigo-600 dark:bg-indigo-950 dark:text-indigo-300">
              You
            </span>
          )}
        </div>
        <p className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">
          {connecting ? 'Checking presence…' : description(status, elapsedText)}
        </p>
      </div>
      <span className="shrink-0 rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
        {connecting ? 'Connecting…' : STUDY_STATUS_LABELS[status]}
      </span>
    </Card>
  );
}
