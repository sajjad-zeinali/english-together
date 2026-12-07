import { describe, expect, it } from 'vitest';
import { isValidSessionId, normalizeStudySessionResponse } from './studyRoom';
import type { StudySession } from '../types/database';

const ID = '11111111-1111-4111-8111-111111111111';
const WORKSPACE = '22222222-2222-4222-8222-222222222222';
const USER = '33333333-3333-4333-8333-333333333333';

const row: StudySession = {
  id: ID,
  workspace_id: WORKSPACE,
  user_id: USER,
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
};

const normalize = (value: unknown) => normalizeStudySessionResponse(value, 'study_session_start');

describe('RPC response normalization', () => {
  it('accepts a valid flat session row', () => {
    expect(normalize(row)).toEqual({ session: row, error: null });
  });

  it('accepts a single-element array containing one valid row', () => {
    expect(normalize([row])).toEqual({ session: row, error: null });
  });

  it('treats null, empty arrays and all-NULL composites as no session', () => {
    const emptyComposite = Object.fromEntries(Object.keys(row).map((key) => [key, null]));
    expect(normalize(null)).toEqual({ session: null, error: null });
    expect(normalize(undefined)).toEqual({ session: null, error: null });
    expect(normalize([])).toEqual({ session: null, error: null });
    expect(normalize(emptyComposite)).toEqual({ session: null, error: null });
  });

  it('rejects multiple rows, wrappers, primitives and empty objects', () => {
    for (const value of [
      [row, row],
      { study_session_start: row },
      'not-a-row',
      42,
      {},
    ]) {
      const result = normalize(value);
      expect(result.session).toBeNull();
      expect(result.error).toContain('Invalid response from study_session_start');
    }
  });

  it('rejects missing ids and non-uuid identifiers', () => {
    for (const value of [
      { ...row, id: null },
      { ...row, user_id: null },
      { ...row, workspace_id: undefined },
      { ...row, id: 'session-1' },
      { ...row, user_id: 'user-a' },
    ]) {
      expect(normalize(value).session).toBeNull();
      expect(normalize(value).error).toBeTruthy();
    }
  });

  it('rejects invalid timestamps in required and optional fields', () => {
    expect(normalize({ ...row, started_at: 'not-a-date' }).error).toContain('started_at');
    expect(normalize({ ...row, created_at: null }).error).toContain('created_at');
    expect(normalize({ ...row, ended_at: 'yesterday' }).error).toContain('ended_at');
    expect(normalize({ ...row, saved_at: 123 }).error).toContain('saved_at');
  });

  it('rejects malformed optional fields', () => {
    expect(normalize({ ...row, duration_minutes: '30' }).error).toContain('duration_minutes');
    expect(normalize({ ...row, skill: 'unknown' }).error).toContain('skill');
    expect(normalize({ ...row, activity_date: '2026/12/04' }).error).toContain('activity_date');
    expect(normalize({ ...row, title: 12 }).error).toContain('title');
    expect(normalize({ ...row, paused_at: 'later' }).error).toContain('paused_at');
    expect(normalize({ ...row, running_since: 12 }).error).toContain('running_since');
    expect(normalize({ ...row, accumulated_ms: '10' }).error).toContain('accumulated_ms');
    expect(normalize({ ...row, planned_session_id: 'plan-1' }).error).toContain('planned_session_id');
  });

  it('normalizes a paused, plan-linked session without losing its fields', () => {
    const paused: StudySession = {
      ...row,
      running_since: null,
      paused_at: '2026-12-04T10:05:00.000Z',
      accumulated_ms: 300_000,
      planned_session_id: USER,
    };
    expect(normalize(paused)).toEqual({ session: paused, error: null });
  });

  it('normalizes a completed session with its metadata intact', () => {
    const completed: StudySession = {
      ...row,
      running_since: null,
      ended_at: '2026-12-04T10:30:00.000Z',
      duration_seconds: 1800,
      duration_minutes: 30,
      saved_at: '2026-12-04T10:31:00.000Z',
      title: 'Reading practice',
      skill: 'reading',
      activity_date: '2026-12-04',
    };
    expect(normalize(completed)).toEqual({ session: completed, error: null });
  });
});

describe('session id validation', () => {
  it('only accepts database-style uuids', () => {
    expect(isValidSessionId(ID)).toBe(true);
    expect(isValidSessionId('session-1')).toBe(false);
    expect(isValidSessionId(null)).toBe(false);
    expect(isValidSessionId(undefined)).toBe(false);
    expect(isValidSessionId({ id: ID })).toBe(false);
  });
});
