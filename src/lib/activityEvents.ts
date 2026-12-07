/**
 * Activities are the source of truth for recorded study time. A successful
 * Activity mutation asks mounted plan views to re-read both Activities and
 * Planned Sessions, so a deletion is reflected immediately instead of waiting
 * for the next visibility change. The database trigger remains authoritative:
 * this only invalidates the client's view after the write has succeeded.
 */
export const ACTIVITIES_CHANGED_EVENT = 'et:activities-changed';

export function notifyActivitiesChanged(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new Event(ACTIVITIES_CHANGED_EVENT));
}
