import { describe, expect, it } from 'vitest';
import {
  clearAuthUrlParameters,
  hasAuthCallbackParameters,
  readAuthUrlProblem,
} from './authCallback';

const REPORTED_URL =
  'http://localhost:5173/?error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired#/';

describe('auth callback URLs', () => {
  it('reads the reported expired confirmation URL', () => {
    expect(readAuthUrlProblem('?error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired')).toEqual({
      code: 'otp_expired',
      description: 'Email link is invalid or has expired',
    });
  });

  it('returns null when there are no error parameters', () => {
    expect(readAuthUrlProblem('')).toBeNull();
    expect(readAuthUrlProblem('?code=abc')).toBeNull();
  });

  it('clears auth errors while keeping the hash and unrelated parameters', () => {
    const cleaned = clearAuthUrlParameters(REPORTED_URL + '&utm_source=email');
    expect(cleaned).not.toContain('otp_expired');
    expect(cleaned).not.toContain('error_description');
    expect(cleaned).toContain('#/');
    expect(cleaned).toContain('utm_source=email');
  });

  it('distinguishes callback parameters from error parameters', () => {
    expect(hasAuthCallbackParameters('?code=abc123')).toBe(true);
    expect(hasAuthCallbackParameters('?error=access_denied')).toBe(false);
  });
});
