import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { friendlyMessage } from './errors';

describe('friendlyMessage', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('handles JavaScript Error instances', () => {
    expect(friendlyMessage(new Error('Invalid login credentials'))).toBe('Incorrect email or password.');
  });

  it('reads PostgREST error objects instead of rendering [object Object]', () => {
    const postgrest = {
      message: 'You already belong to a workspace.',
      details: 'insert or update violates policy',
      hint: 'check RLS',
      code: 'P0001',
    };
    const message = friendlyMessage(postgrest);
    expect(message).toBe('You are already in a workspace.');
    expect(message).not.toContain('details');
    expect(message).not.toContain('P0001');
  });

  it('never exposes [object Object] for empty or stringified objects', () => {
    const values: unknown[] = [
      {},
      null,
      undefined,
      '[object Object]',
      { message: '[object Object]' },
      { message: '' },
      { code: 'P0001' },
    ];
    for (const value of values) {
      const message = friendlyMessage(value);
      expect(message).not.toBe('[object Object]');
      expect(message).toBe('Something went wrong. Please try again.');
    }
  });

  it('maps expired and used confirmation links', () => {
    expect(
      friendlyMessage({
        code: 'otp_expired',
        description: 'Email link is invalid or has expired',
      }),
    ).toBe('Your confirmation link has expired. Please request a new one.');
    expect(
      friendlyMessage({
        code: 'identity_already_exists',
        description: 'Email link is invalid or has expired',
      }),
    ).toBe('This link has already been used. Please sign in instead.');
  });

  it('maps invalid links and failed session restoration', () => {
    expect(
      friendlyMessage({ code: 'access_denied', description: 'Token is invalid' }),
    ).toBe('This link is invalid. Please request a new one.');
    expect(friendlyMessage({ message: 'refresh_token_not_found' })).toBe(
      'Your session could not be restored. Please sign in again.',
    );
  });

  it('redacts token-like values and unknown internals', () => {
    const message = friendlyMessage({
      message: 'Failed to fetch https://example.com/?access_token=eyJhbGciOiJIUzI1NiJ9abcdefghijklmnop',
    });
    expect(message).not.toContain('eyJ');
    expect(message).not.toContain('access_token');
    expect(message).toBe('Something went wrong. Please try again.');
  });

  it('reads nested error objects', () => {
    expect(friendlyMessage({ error: new Error('Email not confirmed') })).toBe(
      'Please confirm your email before signing in.',
    );
  });

  it('explains duplicate planned-session logging without internal details', () => {
    expect(friendlyMessage({ message: 'This planned session has already been logged.' })).toBe(
      'This planned session has already been logged.',
    );
    expect(
      friendlyMessage({
        message: 'duplicate key value violates unique constraint "activities_one_per_planned_session"',
      }),
    ).toBe('That item already exists. Please refresh and try again.');
  });
});
