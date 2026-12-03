import { useEffect, useRef } from 'react';

/**
 * Pure trigger decision, kept separate from the DOM wiring so it is testable in
 * the repository's node-only Vitest environment. A refresh runs only while the
 * page is mounted, the document is visible, and no refresh is already pending.
 */
export function shouldRefreshOnReturn(
  visibilityState: string,
  active: boolean,
  inFlight: boolean,
): boolean {
  return active && !inFlight && visibilityState === 'visible';
}

/**
 * Refreshes page data when the user returns to an already-open tab (document
 * becomes visible or window regains focus). It deliberately does NOT fetch on
 * mount — pages keep their existing initial fetch — and it ignores hidden or
 * unmounted pages and overlapping triggers. All listeners are removed on cleanup.
 */
export function useRefreshOnVisible(refresh: () => void | Promise<void>): void {
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;

  useEffect(() => {
    let active = true;
    let inFlight = false;

    const trigger = () => {
      const visibilityState = typeof document === 'undefined' ? 'hidden' : document.visibilityState;
      if (!shouldRefreshOnReturn(visibilityState, active, inFlight)) return;
      inFlight = true;
      const release = () => {
        inFlight = false;
      };
      try {
        // Always release, including when the refresh throws synchronously.
        void Promise.resolve(refreshRef.current()).then(release, release);
      } catch {
        release();
      }
    };

    const onVisibility = () => {
      if (document.visibilityState === 'visible') trigger();
    };

    window.addEventListener('focus', trigger);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      active = false;
      window.removeEventListener('focus', trigger);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);
}
