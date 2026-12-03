import { STUDY_POLL_INTERVAL_MS } from './studyRoom';

/**
 * Fallback for missed or filtered Realtime DELETE events. It only calls the
 * existing refresh(), which already coalesces in-flight requests and ignores
 * stale generations. Returns an idempotent cleanup function.
 */
export function startStudyRoomPolling(
  refresh: () => void | Promise<void>,
  intervalMs: number = STUDY_POLL_INTERVAL_MS,
): () => void {
  let stopped = false;
  const handle = setInterval(() => {
    if (!stopped) void refresh();
  }, intervalMs);

  return () => {
    if (stopped) return;
    stopped = true;
    clearInterval(handle);
  };
}
