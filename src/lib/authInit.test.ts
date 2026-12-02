import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Session } from '@supabase/supabase-js';
import { decideInitialSession } from './authInit';

const fakeSession = { user: { id: 'user-a' } } as unknown as Session;

describe('decideInitialSession', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('uses a clean restored session', () => {
    const result = decideInitialSession({ session: fakeSession, error: null }, null);
    expect(result).toEqual({ session: fakeSession, warning: null, failure: null });
  });

  it('accepts a valid confirmation callback session', () => {
    const result = decideInitialSession({ session: fakeSession, error: null }, null);
    expect(result.session).toBe(fakeSession);
    expect(result.warning).toBeNull();
    expect(result.failure).toBeNull();
  });

  it('does not treat an expired confirmation link as a successful callback', () => {
    const problem = { code: 'otp_expired', description: 'Email link is invalid or has expired' };
    const result = decideInitialSession({ session: null, error: null }, problem);
    expect(result.session).toBeNull();
    expect(result.failure).toBeNull();
    expect(result.warning).toBe('Your confirmation link has expired. Please request a new one.');
  });

  it('keeps a pre-existing session when stale error parameters are present', () => {
    const problem = { code: 'otp_expired', description: 'Email link is invalid or has expired' };
    const result = decideInitialSession({ session: fakeSession, error: null }, problem);
    expect(result.session).toBe(fakeSession);
    expect(result.warning).toContain('expired');
    expect(result.failure).toBeNull();
  });

  it('reports a rejected initialization request instead of leaving the app loading', () => {
    const result = decideInitialSession(
      { session: null, error: { message: 'refresh_token_not_found' } },
      null,
    );
    expect(result.session).toBeNull();
    expect(result.failure).toBe('Your session could not be restored. Please sign in again.');
  });

  it('keeps a valid session when token refresh fails', () => {
    const result = decideInitialSession(
      { session: fakeSession, error: { message: 'refresh_token_not_found' } },
      null,
    );
    expect(result.session).toBe(fakeSession);
    expect(result.warning).toBe('Your session could not be restored. Please sign in again.');
    expect(result.failure).toBeNull();
  });
});
