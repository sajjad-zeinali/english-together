import { useEffect, useState } from 'react';
import { CardTitle } from '../ui/Card';
import { formatDuration } from '../../lib/dates';
import { elapsedMs, formatElapsed } from '../../lib/studyRoom';

interface StudyTimerProps {
  startedAt: string | null;
  clockOffsetMs: number;
  /** Set after Stop: show the final server-calculated duration, not a counter. */
  finishedMinutes?: number | null;
}

/**
 * The interval only triggers re-renders. Elapsed time is recomputed from the
 * server timestamp on every tick, focus and visibility change, so suspension,
 * refresh and device changes cannot drift the displayed value.
 */
export function StudyTimer({
  startedAt,
  clockOffsetMs,
  finishedMinutes = null,
}: StudyTimerProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    setNowMs(Date.now());
    const recalc = () => setNowMs(Date.now());
    const interval = window.setInterval(recalc, 1000);
    window.addEventListener('focus', recalc);
    document.addEventListener('visibilitychange', recalc);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', recalc);
      document.removeEventListener('visibilitychange', recalc);
    };
  }, [startedAt]);

  const finished = finishedMinutes !== null;
  const elapsed = startedAt ? elapsedMs(startedAt, nowMs, clockOffsetMs) : null;
  const display = finished
    ? formatDuration(finishedMinutes)
    : elapsed === null
      ? startedAt
        ? 'Time unavailable'
        : '--:--:--'
      : formatElapsed(elapsed);

  return (
    <div className="text-center">
      <CardTitle>{finished ? 'Session complete' : 'Study timer'}</CardTitle>
      <p
        className={`mt-3 font-semibold tracking-tight tabular-nums text-slate-900 dark:text-white ${
          finished ? 'text-4xl sm:text-5xl' : 'text-5xl sm:text-6xl'
        }`}
        role="timer"
        aria-live="off"
      >
        {display}
      </p>
      <p className="mt-2 min-h-5 text-sm text-slate-500 dark:text-slate-400">
        {finished
          ? 'Review the details below, then save it to your Activity Log.'
          : startedAt
            ? elapsed === null
              ? 'Waiting for a valid server timestamp. Refresh status to retry.'
              : 'Running until you stop it — closing this page will not pause it.'
            : 'Press Start Study when you are ready.'}
      </p>
    </div>
  );
}
