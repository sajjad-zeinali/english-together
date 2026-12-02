import { describe, expect, it } from 'vitest';
import { decideAuthEvent, isStaleRequest } from './authEvents';

const USER_A = 'user-a';
const USER_B = 'user-b';

describe('auth event decisions', () => {
  it('updates the session on TOKEN_REFRESHED without reloading data or loading UI', () => {
    expect(decideAuthEvent('TOKEN_REFRESHED', USER_A, USER_A)).toEqual({
      clearState: false,
      updateSession: true,
      reloadData: false,
      navigateToUpdatePassword: false,
      ignore: false,
    });
  });

  it('ignores duplicate SIGNED_IN for the loaded user', () => {
    const result = decideAuthEvent('SIGNED_IN', USER_A, USER_A);
    expect(result.reloadData).toBe(false);
    expect(result.updateSession).toBe(true);
  });

  it('loads data for the initial sign-in of a new user', () => {
    const result = decideAuthEvent('SIGNED_IN', USER_A, null);
    expect(result.reloadData).toBe(true);
    expect(result.clearState).toBe(false);
  });

  it('clears the previous user state on a genuine account switch', () => {
    const result = decideAuthEvent('SIGNED_IN', USER_B, USER_A);
    expect(result.clearState).toBe(true);
    expect(result.reloadData).toBe(true);
    expect(result.updateSession).toBe(true);
  });

  it('treats a different user id on TOKEN_REFRESHED as an account switch', () => {
    expect(decideAuthEvent('TOKEN_REFRESHED', USER_B, USER_A).reloadData).toBe(true);
  });

  it('clears state on SIGNED_OUT', () => {
    expect(decideAuthEvent('SIGNED_OUT', null, USER_A)).toEqual({
      clearState: true,
      updateSession: true,
      reloadData: false,
      navigateToUpdatePassword: false,
      ignore: false,
    });
  });

  it('preserves PASSWORD_RECOVERY navigation', () => {
    const sameUser = decideAuthEvent('PASSWORD_RECOVERY', USER_A, USER_A);
    expect(sameUser.navigateToUpdatePassword).toBe(true);
    expect(sameUser.reloadData).toBe(false);

    const newUser = decideAuthEvent('PASSWORD_RECOVERY', USER_A, null);
    expect(newUser.navigateToUpdatePassword).toBe(true);
    expect(newUser.reloadData).toBe(true);
  });

  it('ignores events without a session', () => {
    expect(decideAuthEvent('INITIAL_SESSION', null, USER_A).ignore).toBe(true);
  });
});

describe('stale request protection', () => {
  it('detects requests from a previous user', () => {
    expect(isStaleRequest(4, 4)).toBe(false);
    expect(isStaleRequest(4, 5)).toBe(true);
    expect(isStaleRequest(1, 9)).toBe(true);
  });
});
