import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { friendlyMessage, studyRoomMessage } from './errors';

describe('Study Room error messages', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('does not call a missing study session an authentication failure', () => {
    const message = studyRoomMessage({ message: 'Study session not found.' });
    expect(message).toBe('That study session is no longer available. Refresh and try again.');
    expect(message).not.toMatch(/sign in|restore/i);
    // The generic mapper still has the old, misleading behaviour.
    expect(friendlyMessage({ message: 'Study session not found.' })).toMatch(/sign in again/i);
  });

  it('keeps the sign-in-again message for genuine auth errors', () => {
    expect(studyRoomMessage({ message: 'refresh_token_not_found' })).toBe(
      'Your session could not be restored. Please sign in again.',
    );
    expect(studyRoomMessage({ message: 'JWT invalid' })).toBe(
      'Your session could not be restored. Please sign in again.',
    );
  });

  it('explains other Study Room database errors actionably', () => {
    expect(
      studyRoomMessage({
        message: 'This study session has already been saved and cannot be discarded.',
      }),
    ).toBe('This study session has already been saved and cannot be discarded.');
    expect(studyRoomMessage({ message: 'This study session has already been saved.' })).toBe(
      'This study session has already been saved.',
    );
    expect(studyRoomMessage({ message: 'Finish the session before saving it.' })).toBe(
      'Finish the session before saving it.',
    );
    expect(
      studyRoomMessage({ message: 'Save your previous study session before starting a new one.' }),
    ).toBe('Save your previous study session before starting a new one.');
    expect(
      studyRoomMessage({
        message: 'Another study session is already running. Finish it before starting a different one.',
      }),
    ).toBe('Another study session is already running. Finish it before starting a different one.');
  });

  it('surfaces our own diagnostic errors with the RPC name', () => {
    const error = new Error(
      'Invalid response from study_session_recover: missing or invalid started_at.',
    );
    expect(studyRoomMessage(error)).toBe(
      'Invalid response from study_session_recover: missing or invalid started_at.',
    );
  });

  it('falls back to friendly network and permission messages', () => {
    expect(studyRoomMessage({ message: 'Failed to fetch' })).toBe(
      'Cannot reach Supabase. Check your connection and configuration.',
    );
    expect(studyRoomMessage({ message: 'permission denied for table study_sessions' })).toBe(
      'You do not have permission to do that.',
    );
  });

  it('never exposes token-like values from unexpected upstream text', () => {
    const message = studyRoomMessage({
      message: 'Invalid response from rpc with access_token=eyJhbGciOiJIUzI1NiJ9abcdefghij',
    });
    expect(message).not.toContain('eyJ');
    expect(message).not.toContain('access_token');
  });
});
