import { friendlyMessage, type AuthUrlProblem } from './errors';
import type { Session } from '@supabase/supabase-js';

export interface SessionLookup {
  session: Session | null;
  error: unknown;
}

export interface InitialSessionDecision {
  session: Session | null;
  warning: string | null;
  failure: string | null;
}

/**
 * A failed email link must never be reported as a successful callback.
 * A session returned by getSession() after such a failure comes from storage,
 * so it is kept: stale error parameters must not destroy a valid session.
 */
export function decideInitialSession(
  lookup: SessionLookup,
  urlProblem: AuthUrlProblem | null,
): InitialSessionDecision {
  const warning = urlProblem ? friendlyMessage(urlProblem) : null;

  if (lookup.error && !lookup.session) {
    return { session: null, warning, failure: friendlyMessage(lookup.error) };
  }

  return {
    session: lookup.session,
    warning: warning ?? (lookup.error ? friendlyMessage(lookup.error) : null),
    failure: null,
  };
}
