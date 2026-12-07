import { describe, expect, it } from 'vitest';
import {
  finalDurationMinutes,
  isValidActivityId,
  minutesFromDuration,
  recoveryStateFromRow,
} from './studyRoom';
import type { StudySession } from '../types/database';

const ID = '11111111-1111-4111-8111-111111111111';
const ACTIVITY_ID = '22222222-2222-4222-8222-222222222222';

const session = (overrides: Partial<StudySession> = {}): StudySession => ({
  id: ID,
  workspace_id: '33333333-3333-4333-8333-333333333333',
  user_id: '44444444-4444-4444-8444-444444444444',
  started_at: '2026-12-04T10:00:00.000Z',
  running_since: '2026-12-04T10:00:00.000Z',
  paused_at: null,
  accumulated_ms: 0,
  ended_at: null,
  duration_seconds: null,
  duration_minutes: null,
  saved_at: null,
  title: null,
  skill: null,
  activity_date: null,
  planned_session_id: null,
  created_at: '2026-12-04T10:00:00.000Z',
  ...overrides,
});

describe('authoritative recovery state (F-01)', () => {
  it('clears BOTH active and pending state when recovery reports no session', () => {
    // After a cross-device Cancel, the authoritative response is a NULL row.
    // A previously pending-save row must not survive.
    expect(recoveryStateFromRow(null)).toEqual({ active: null, pending: null });
  });

  it('maps active and stopped rows to the correct single state', () => {
    const active = session();
    expect(recoveryStateFromRow(active)).toEqual({ active, pending: null });

    const pending = session({
      ended_at: '2026-12-04T10:10:00.000Z',
      duration_seconds: 600,
      duration_minutes: 10,
    });
    expect(recoveryStateFromRow(pending)).toEqual({ active: null, pending });
  });
});

describe('save RPC result validation (F-04)', () => {
  it('accepts a UUID-like activity id', () => {
    expect(isValidActivityId(ACTIVITY_ID)).toBe(true);
  });

  it('rejects null, empty and malformed activity ids', () => {
    expect(isValidActivityId(null)).toBe(false);
    expect(isValidActivityId(undefined)).toBe(false);
    expect(isValidActivityId('')).toBe(false);
    expect(isValidActivityId('not-a-uuid')).toBe(false);
  });
});

describe('displayed final duration (F-09)', () => {
  it('prefers the server-provided duration_minutes at the minute boundary', () => {
    const row = session({ duration_seconds: 60, duration_minutes: 2 });
    expect(finalDurationMinutes(row)).toBe(2);
    // Deriving from floored seconds would show the wrong value.
    expect(minutesFromDuration(row.duration_seconds)).toBe(1);
  });

  it('falls back to seconds for legacy or incomplete rows', () => {
    expect(finalDurationMinutes(session({ duration_seconds: 60, duration_minutes: null }))).toBe(1);
    expect(finalDurationMinutes(session({ duration_seconds: 600 }))).toBe(10);
    expect(finalDurationMinutes(session({ duration_seconds: null, duration_minutes: 0 }))).toBe(1);
  });
});
