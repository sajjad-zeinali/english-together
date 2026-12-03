import { describe, expect, it } from 'vitest';
import {
  buildActivityInsertFromStudySession,
  canControlSession,
  elapsedMs,
  formatElapsed,
  hasFinalDuration,
  memberStatus,
  minutesFromDuration,
  parsedTimestamp,
  pickRecoverySession,
  presenceIds,
  sessionPhase,
  startDecision,
  STUDY_STATUS_LABELS,
  validateSaveValues,
} from './studyRoom';
import type { StudySession } from '../types/database';
import type { Skill } from './constants';

const session = (overrides: Partial<StudySession> = {}): StudySession => ({
  id: 'session-1',
  workspace_id: 'workspace-1',
  user_id: 'user-a',
  started_at: '2026-12-03T10:00:00.000Z',
  ended_at: null,
  duration_seconds: null,
  duration_minutes: null,
  saved_at: null,
  title: null,
  skill: null,
  activity_date: null,
  created_at: '2026-12-03T10:00:00.000Z',
  ...overrides,
});

const saveValues = {
  title: '  Read two articles  ',
  skill: 'reading' as Skill,
  activity_date: '2026-12-03',
};

describe('member status derivation', () => {
  it('separates connection state from study state', () => {
    expect(memberStatus(true, false)).toBe('online');
    expect(memberStatus(true, true)).toBe('studying');
    expect(memberStatus(false, true)).toBe('offline-session-running');
    expect(memberStatus(false, false)).toBe('offline');
  });

  it('uses the four approved labels', () => {
    expect(STUDY_STATUS_LABELS).toEqual({
      studying: 'Studying',
      online: 'Online',
      'offline-session-running': 'Offline — Session Running',
      offline: 'Offline',
    });
  });

  it('reads presence keys from the Supabase presence state', () => {
    expect(presenceIds({ 'user-a': [{}], 'user-b': [{}] })).toEqual(['user-a', 'user-b']);
    expect(presenceIds(null)).toEqual([]);
  });
});

describe('session lifecycle phase', () => {
  it('classifies idle, active, pending-save and saved sessions', () => {
    expect(sessionPhase(null)).toBe('idle');
    expect(sessionPhase(session())).toBe('active');
    expect(
      sessionPhase(session({ ended_at: '2026-12-03T10:30:00.000Z', duration_seconds: 1800, duration_minutes: 30 })),
    ).toBe('pending-save');
    expect(
      sessionPhase(
        session({
          ended_at: '2026-12-03T10:30:00.000Z',
          duration_seconds: 1800,
          duration_minutes: 30,
          saved_at: '2026-12-03T10:31:00.000Z',
        }),
      ),
    ).toBe('saved');
  });

  it('recovers an active session before an unsaved one and ignores saved ones', () => {
    const stopped = session({
      id: 'session-2',
      ended_at: '2026-12-03T10:30:00.000Z',
      duration_seconds: 1800,
      duration_minutes: 30,
    });
    const active = session();
    expect(pickRecoverySession(stopped)).toBe(stopped);
    expect(pickRecoverySession(active)).toBe(active);
    expect(pickRecoverySession(null)).toBeNull();
    expect(pickRecoverySession({ ...stopped, saved_at: '2026-12-03T10:31:00.000Z' })).toBeNull();
  });

  it('allows a member to control only their own session', () => {
    expect(canControlSession('user-a', session())).toBe(true);
    expect(canControlSession('user-b', session())).toBe(false);
    expect(canControlSession('user-a', null)).toBe(false);
  });
});

describe('one unresolved session per user', () => {
  const active = session();
  const pending = session({
    id: 'session-pending',
    ended_at: '2026-12-03T10:30:00.000Z',
    duration_seconds: 1800,
    duration_minutes: 30,
  });

  it('resumes an existing active session idempotently', () => {
    expect(startDecision([])).toBe('create');
    expect(startDecision([active])).toBe('resume');
    // Recovery prefers the active session, but Start must still resume it.
    expect(startDecision([pending, active])).toBe('resume');
  });

  it('rejects Start while a completed-but-unsaved session exists', () => {
    expect(startDecision([pending])).toBe('save-previous');
  });

  it('allows a new session once the previous one is saved', () => {
    const saved = { ...pending, saved_at: '2026-12-03T10:31:00.000Z' };
    expect(startDecision([saved])).toBe('create');
    expect(startDecision([saved, active])).toBe('resume');
  });

  it('never permits a second unresolved session under concurrent Starts', () => {
    // Each simultaneous caller sees the same unresolved rows; none may decide
    // to create another one. PostgreSQL's partial unique index is the final guard.
    const decisions = Array.from({ length: 5 }, () => startDecision([active, pending]));
    expect(decisions.every((decision) => decision === 'resume')).toBe(true);
    const pendingOnly = Array.from({ length: 5 }, () => startDecision([pending]));
    expect(pendingOnly.every((decision) => decision === 'save-previous')).toBe(true);
    expect([...decisions, ...pendingOnly]).not.toContain('create');
  });
});

describe('completed-session duration constraint', () => {
  it('rejects a completed session with NULL duration_minutes', () => {
    // A CHECK with a NULL expression passes in PostgreSQL; the migration now
    // requires the column explicitly. This mirrors that rule.
    expect(
      hasFinalDuration(
        session({
          ended_at: '2026-12-03T10:30:00.000Z',
          duration_seconds: 1800,
          duration_minutes: null,
        }),
      ),
    ).toBe(false);
    expect(hasFinalDuration(session())).toBe(false);
    expect(
      hasFinalDuration(
        session({
          ended_at: '2026-12-03T10:30:00.000Z',
          duration_seconds: 1800,
          duration_minutes: 0,
        }),
      ),
    ).toBe(false);
  });

  it('accepts a completed session with a positive final duration', () => {
    expect(
      hasFinalDuration(
        session({
          ended_at: '2026-12-03T10:30:00.000Z',
          duration_seconds: 1800,
          duration_minutes: 30,
        }),
      ),
    ).toBe(true);
  });
});

describe('authoritative timer maths', () => {
  const start = '2026-12-03T10:00:00.000Z';
  const startMs = Date.parse(start);

  it('derives elapsed time from the timestamp, not from an interval counter', () => {
    expect(elapsedMs(start, startMs + 5_000)).toBe(5_000);
    expect(elapsedMs(start, startMs + 3_600_000)).toBe(3_600_000);
  });

  it('survives a long browser suspension without corrupting elapsed time', () => {
    // A backgrounded tab that wakes after 6 hours must show 6 hours, not one tick.
    expect(elapsedMs(start, startMs + 21_600_000)).toBe(21_600_000);
  });

  it('applies clock-skew correction and never goes negative', () => {
    expect(elapsedMs(start, startMs, 2_000)).toBe(2_000);
    expect(elapsedMs(start, startMs + 10_000, -4_000)).toBe(6_000);
    expect(elapsedMs(start, startMs - 10_000, 0)).toBe(0);
  });

  it('reports invalid or missing timestamps instead of a silent zero', () => {
    expect(elapsedMs('not-a-date', startMs)).toBeNull();
    expect(elapsedMs(null, startMs)).toBeNull();
    expect(elapsedMs(undefined, startMs)).toBeNull();
    expect(elapsedMs('', startMs)).toBeNull();
    expect(parsedTimestamp(start)).toBe(startMs);
    expect(parsedTimestamp('not-a-date')).toBeNull();
    expect(parsedTimestamp(12345)).toBeNull();
  });

  it('ignores a non-numeric clock offset', () => {
    expect(elapsedMs(start, startMs + 5_000, Number.NaN)).toBe(5_000);
  });

  it('formats the live timer as HH:MM:SS', () => {
    expect(formatElapsed(0)).toBe('00:00:00');
    expect(formatElapsed(65_000)).toBe('00:01:05');
    expect(formatElapsed(3_661_000)).toBe('01:01:01');
    expect(formatElapsed(90_000_000)).toBe('25:00:00');
  });

  it('matches the database ceiling-with-minimum-one-minute rule', () => {
    expect(minutesFromDuration(null)).toBe(1);
    expect(minutesFromDuration(0)).toBe(1);
    expect(minutesFromDuration(1)).toBe(1);
    expect(minutesFromDuration(59)).toBe(1);
    expect(minutesFromDuration(60)).toBe(1);
    expect(minutesFromDuration(61)).toBe(2);
    expect(minutesFromDuration(3600)).toBe(60);
  });
});

describe('saving a completed Study Room session', () => {
  const completed = session({
    ended_at: '2026-12-03T10:00:05.000Z',
    duration_seconds: 5,
    duration_minutes: 1,
  });

  it('validates the same inputs as the save RPC', () => {
    expect(validateSaveValues(saveValues)).toBeNull();
    expect(validateSaveValues({ ...saveValues, title: '   ' })).toBe('Enter a study title.');
    expect(validateSaveValues({ ...saveValues, skill: 'bad' as Skill })).toBe('Choose a valid skill.');
    expect(validateSaveValues({ ...saveValues, activity_date: '' })).toBe('Choose an activity date.');
  });

  it('builds one ordinary activity linked back to its session', () => {
    expect(buildActivityInsertFromStudySession(completed, saveValues)).toEqual({
      user_id: 'user-a',
      skill: 'reading',
      title: 'Read two articles',
      duration_minutes: 1,
      activity_date: '2026-12-03',
      notes: '',
      source_url: '',
      planned_session_id: null,
      study_session_id: 'session-1',
    });
  });

  it('never attributes an activity to another member or to a planned session', () => {
    const record = buildActivityInsertFromStudySession(completed, saveValues);
    expect(record.user_id).toBe(completed.user_id);
    expect(record.planned_session_id).toBeNull();
  });
});
