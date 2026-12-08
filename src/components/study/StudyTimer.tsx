import { useEffect, useState } from 'react';
import { CardTitle } from '../ui/Card';
import { formatDuration } from '../../lib/dates';
import { focusedElapsedMs, formatElapsed, sessionPhase } from '../../lib/studyRoom';
import type { StudySession } from '../../types/database';

interface StudyTimerProps {
  session: StudySession | null;
  clockOffsetMs: number;
  /** Set after Stop: show the final server-calculated duration, not a counter. */
  finishedMinutes?: number | null;
}

/**
 * The interval only triggers re-renders. Focused time is recomputed from the
 * server-owned session row on every tick, focus and visibility change, so
 * suspension, refresh, device changes and network loss cannot drift the value.
 * A paused row has no running segment, so its displayed duration stays frozen
 * until the user explicitly resumes.
 */
export function StudyTimer({
  session,
  clockOffsetMs,
  finishedMinutes = null,
}: StudyTimerProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const segmentKey = session?.running_since ?? session?.started_at ?? null;

  useEffect(() => {
    setNowMs(Date.now());
    // Only a running segment changes over time. Idle, paused, finished and
    // unavailable states are derived from the session row and need no ticking.
    if (!session || sessionPhase(session) !== 'active') return;
    const recalc = () => setNowMs(Date.now());
    const interval = window.setInterval(recalc, 1000);
    window.addEventListener('focus', recalc);
    document.addEventListener('visibilitychange', recalc);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', recalc);
      document.removeEventListener('visibilitychange', recalc);
    };
  }, [segmentKey]);

  const finished = finishedMinutes !== null;
  const paused = sessionPhase(session) === 'paused';
  const elapsed = focusedElapsedMs(session, nowMs, clockOffsetMs);
  const display = finished
    ? formatDuration(finishedMinutes)
    : elapsed === null
      ? session
        ? 'Time unavailable'
        : '--:--:--'
      : formatElapsed(elapsed);

  return (
    <div className="text-center">
      <CardTitle>{finished ? 'Session complete' : paused ? 'Study paused' : 'Study timer'}</CardTitle>
      <p
        className={`mt-3 font-semibold tracking-tight tabular-nums text-slate-900 dark:text-white ${
          finished
            ? 'text-4xl sm:text-5xl'
            : display.includes(':')
              ? 'text-5xl sm:text-6xl'
              : 'break-words text-2xl sm:text-3xl'
        }`}
        role="timer"
        aria-live="off"
      >
        {display}
      </p>
      <p className="mt-2 min-h-5 text-sm text-slate-500 dark:text-slate-400">
        {finished
          ? 'Review the details in the save dialog, then save it to your Activity Log.'
          : paused
            ? 'Paused — this time is frozen. Press Resume to continue.'
            : session
              ? elapsed === null
                ? 'Waiting for a valid server timestamp. Refresh status to retry.'
                : 'Running until you stop it — closing this page will not pause it.'
              : 'Press Start Study when you are ready.'}
      </p>
    </div>
  );
}
