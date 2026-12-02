import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { friendlyMessage } from './errors';
import { isInvitationExpired, isValidInvitationCode, normalizeInvitationCode } from './invitation';

describe('invitation codes', () => {
  it('normalizes codes entered in any case or with separators', () => {
    expect(normalizeInvitationCode(' ab12-cd34 ef56 ')).toBe('AB12CD34EF56');
    expect(isValidInvitationCode('ab12cd34ef56')).toBe(true);
    expect(isValidInvitationCode('ABC')).toBe(false);
    expect(isValidInvitationCode('ZZZZZZZZZZZZ')).toBe(false);
  });

  it('treats missing or invalid expiry values as unusable', () => {
    const now = new Date('2026-12-03T12:00:00Z');
    expect(isInvitationExpired('2026-12-02T12:00:00Z', now)).toBe(true);
    expect(isInvitationExpired('2026-12-04T12:00:00Z', now)).toBe(false);
    expect(isInvitationExpired(null, now)).toBe(true);
    expect(isInvitationExpired('not-a-date', now)).toBe(true);
  });
});

describe('invitation error messages', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('explains failed redemption in English without internal details', () => {
    expect(friendlyMessage({ message: 'Invalid invitation code.' })).toBe(
      'That invitation code is not valid.',
    );
    expect(friendlyMessage({ message: 'This invitation code has expired.' })).toBe(
      'That invitation code has expired.',
    );
    expect(friendlyMessage({ message: 'This invitation code has already been used.' })).toBe(
      'That invitation code has already been used.',
    );
    expect(friendlyMessage({ message: 'This workspace already has two members.' })).toBe(
      'This workspace already has two members.',
    );
  });
});
