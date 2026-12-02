/** Decisions for Supabase auth events, kept pure so they can be tested directly. */

export interface AuthEventDecision {
  clearState: boolean;
  updateSession: boolean;
  reloadData: boolean;
  navigateToUpdatePassword: boolean;
  ignore: boolean;
}

const IGNORE: AuthEventDecision = {
  clearState: false,
  updateSession: false,
  reloadData: false,
  navigateToUpdatePassword: false,
  ignore: true,
};

function decision(values: Partial<AuthEventDecision>): AuthEventDecision {
  return { ...IGNORE, ignore: false, ...values };
}

/**
 * Token refreshes and duplicate events for the already-loaded user must not
 * reload profile/workspace data. A different user id is a genuine account
 * switch and must discard the previous user's state before loading new data.
 */
export function decideAuthEvent(
  event: string,
  incomingUserId: string | null,
  loadedUserId: string | null,
): AuthEventDecision {
  if (event === 'SIGNED_OUT') {
    return decision({ clearState: true, updateSession: true });
  }
  if (!incomingUserId) return IGNORE;

  if (loadedUserId !== null && incomingUserId !== loadedUserId) {
    return decision({ clearState: true, updateSession: true, reloadData: true });
  }

  if (event === 'PASSWORD_RECOVERY') {
    return decision({
      updateSession: true,
      reloadData: loadedUserId === null,
      navigateToUpdatePassword: true,
    });
  }

  if (loadedUserId === null) {
    return decision({ updateSession: true, reloadData: true });
  }

  // TOKEN_REFRESHED, duplicate SIGNED_IN/INITIAL_SESSION, USER_UPDATED.
  return decision({ updateSession: true });
}

/** A request from a previous user must never write state after a switch. */
export function isStaleRequest(requestSequence: number, currentSequence: number): boolean {
  return requestSequence !== currentSequence;
}
