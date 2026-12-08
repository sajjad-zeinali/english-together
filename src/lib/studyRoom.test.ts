import { describe, expect, it } from 'vitest';
import {
  buildActivityInsertFromStudySession,
  canControlSession,
  confirmedDurationSeconds,
  elapsedMs,
  focusedElapsedMs,
  formatElapsed,
  hasFinalDuration,
  invalidSaveValueField,
  isPaused,
  isPlanSelectable,
  memberStatus,
  minutesFromDuration,
  needsCompletionDecision,
  parsedTimestamp,
  pickRecoverySession,
  presenceIds,
  sessionPhase,
  startDecision,
  STUDY_STATUS_LABELS,
  validateSaveValues,
} from './studyRoom';
import type { PlannedSession, StudySession } from '../types/database';
import type { Skill } from './constants';

const session = (overrides: Partial<StudySession> = {}): StudySession => ({
  id: 'session-1',
  workspace_id: 'workspace-1',
  user_id: 'user-a',
  started_at: '2026-12-03T10:00:00.000Z',
  running_since: '2026-12-03T10:00:00.000Z',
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
  created_at: '2026-12-03T10:00:00.000Z',
  ...overrides,
});

const saveValues = {
  title: '  Read two articles  ',
  skill: 'reading' as Skill,
  activity_date: '2026-12-03',
  duration_minutes: 32,
};

describe('member status derivation', () => {
  it('separates connection state from study state', () => {
    expect(memberStatus(true, false)).toBe('online');
    expect(memberStatus(true, true)).toBe('studying');
    expect(memberStatus(false, true)).toBe('offline-session-running');
    expect(memberStatus(false, false)).toBe('offline');
  });

  it('reports paused sessions without affecting connection state', () => {
    expect(memberStatus(true, true, true)).toBe('paused');
    expect(memberStatus(false, true, true)).toBe('offline-session-paused');
    expect(memberStatus(true, false, true)).toBe('online');
  });

  it('uses the approved labels', () => {
    expect(STUDY_STATUS_LABELS).toEqual({
      studying: 'Studying',
      paused: 'Paused',
      online: 'Online',
      'offline-session-running': 'Offline — Session Running',
      'offline-session-paused': 'Offline — Session Paused',
      offline: 'Offline',
    });
  });

  it('reads presence keys from the Supabase presence state', () => {
    expect(presenceIds({ 'user-a': [{}], 'user-b': [{}] })).toEqual(['user-a', 'user-b']);
    expect(presenceIds(null)).toEqual([]);
  });
});

describe('mandatory completion decision', () => {
  it('is required for a pending-save session linked to a plan', () => {
    const pending = session({
      running_since: null,
      ended_at: '2026-12-03T10:30:00.000Z',
      duration_seconds: 1800,
      duration_minutes: 30,
      planned_session_id: 'plan-1',
    });
    expect(sessionPhase(pending)).toBe('pending-save');
    // The decision comes from the session link, not from a fetched plan row:
    // a failed plan lookup must not silently become an implicit "No".
    expect(needsCompletionDecision(pending)).toBe(true);
    expect(needsCompletionDecision(session())).toBe(false);
    expect(
      needsCompletionDecision(
        session({
          running_since: null,
          ended_at: '2026-12-03T10:30:00.000Z',
          duration_seconds: 1800,
          duration_minutes: 30,
        }),
      ),
    ).toBe(false);
  });
});

describe('session lifecycle phase', () => {
  it('classifies idle, active, paused, pending-save and saved sessions', () => {
    expect(sessionPhase(null)).toBe('idle');
    expect(sessionPhase(session())).toBe('active');
    const paused = session({
      running_since: null,
      paused_at: '2026-12-03T10:05:00.000Z',
      accumulated_ms: 300_000,
    });
    expect(sessionPhase(paused)).toBe('paused');
    expect(isPaused(paused)).toBe(true);
    expect(isPaused(session())).toBe(false);
    expect(
      sessionPhase(
        session({
          running_since: null,
          ended_at: '2026-12-03T10:30:00.000Z',
          duration_seconds: 1800,
          duration_minutes: 30,
        }),
      ),
    ).toBe('pending-save');
    expect(
      sessionPhase(
        session({
          running_since: null,
          ended_at: '2026-12-03T10:30:00.000Z',
          duration_seconds: 1800,
          duration_minutes: 30,
          saved_at: '2026-12-03T10:31:00.000Z',
        }),
      ),
    ).toBe('saved');
  });

  it('recovers active and paused sessions before an unsaved one and ignores saved ones', () => {
    const stopped = session({
      id: 'session-2',
      running_since: null,
      ended_at: '2026-12-03T10:30:00.000Z',
      duration_seconds: 1800,
      duration_minutes: 30,
    });
    const active = session();
    const paused = session({
      id: 'session-3',
      running_since: null,
      paused_at: '2026-12-03T10:05:00.000Z',
      accumulated_ms: 300_000,
    });
    expect(pickRecoverySession(stopped)).toBe(stopped);
    expect(pickRecoverySession(active)).toBe(active);
    expect(pickRecoverySession(paused)).toBe(paused);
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

  it('treats a paused session as the active session to reuse', () => {
    const paused = session({
      running_since: null,
      paused_at: '2026-12-03T10:05:00.000Z',
      accumulated_ms: 300_000,
    });
    expect(startDecision([paused])).toBe('resume');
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

  it('freezes focused time while paused and resumes from the banked amount', () => {
    const started = Date.parse(session().started_at);
    const live = session();
    expect(focusedElapsedMs(live, started + 10_000)).toBe(10_000);

    const paused = session({
      running_since: null,
      paused_at: '2026-12-03T10:00:10.000Z',
      accumulated_ms: 10_000,
    });
    // A refresh two minutes later shows exactly the banked 10 seconds.
    expect(focusedElapsedMs(paused, started + 130_000)).toBe(10_000);

    const resumed = session({
      running_since: '2026-12-03T10:02:00.000Z',
      paused_at: null,
      accumulated_ms: 10_000,
    });
    expect(focusedElapsedMs(resumed, Date.parse('2026-12-03T10:02:30.000Z'))).toBe(40_000);
  });

  it('handles multiple pause/resume cycles without counting paused intervals', () => {
    const resumed = session({
      running_since: '2026-12-03T10:10:00.000Z',
      paused_at: null,
      accumulated_ms: 25_000,
    });
    expect(focusedElapsedMs(resumed, Date.parse('2026-12-03T10:10:05.000Z'))).toBe(30_000);
    const pausedAgain = { ...resumed, running_since: null, paused_at: '2026-12-03T10:10:05.000Z', accumulated_ms: 30_000 };
    expect(focusedElapsedMs(pausedAgain, Date.parse('2026-12-03T11:00:00.000Z'))).toBe(30_000);
  });
});

describe('plan selection and confirmed duration', () => {
  const plan: PlannedSession = {
    id: 'plan-1',
    user_id: 'user-a',
    skill: 'reading',
    title: 'Read an article',
    duration_minutes: 45,
    planned_date: null,
    completed: true,
    logged_at: null,
    created_at: '2026-12-01T00:00:00.000Z',
  };

  it('accepts any unlogged plan of the current user, regardless of completed or date', () => {
    expect(isPlanSelectable(plan, 'user-a')).toBe(true);
    expect(isPlanSelectable({ ...plan, completed: false }, 'user-a')).toBe(true);
    expect(isPlanSelectable({ ...plan, planned_date: '2020-01-01' }, 'user-a')).toBe(true);
    expect(isPlanSelectable({ ...plan, logged_at: '2026-12-02T00:00:00.000Z' }, 'user-a')).toBe(false);
    expect(isPlanSelectable(plan, 'user-b')).toBe(false);
  });

  it('stores confirmed minutes consistently with the Activity', () => {
    expect(confirmedDurationSeconds(32)).toBe(1920);
    expect(confirmedDurationSeconds(1)).toBe(60);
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
    expect(validateSaveValues({ ...saveValues, duration_minutes: 0 })).toBe('Enter a positive number of minutes.');
    expect(validateSaveValues({ ...saveValues, duration_minutes: 1.5 })).toBe('Enter a positive number of minutes.');
  });

  it('identifies the exact field that needs correcting', () => {
    expect(invalidSaveValueField(saveValues)).toBeNull();
    expect(invalidSaveValueField({ ...saveValues, title: ' ' })).toBe('title');
    expect(invalidSaveValueField({ ...saveValues, skill: 'bad' as Skill })).toBe('skill');
    expect(invalidSaveValueField({ ...saveValues, activity_date: '' })).toBe('activity_date');
    expect(invalidSaveValueField({ ...saveValues, duration_minutes: 0 })).toBe('duration_minutes');
  });

  it('builds one ordinary activity with the user-confirmed duration', () => {
    expect(buildActivityInsertFromStudySession(completed, saveValues)).toEqual({
      user_id: 'user-a',
      skill: 'reading',
      title: 'Read two articles',
      duration_minutes: 32,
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
