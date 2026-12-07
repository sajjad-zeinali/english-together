import { describe, expect, it } from 'vitest';
import {
  clearStudyDraft,
  isCancellable,
  cancelTarget,
  readStudyDraft,
  STUDY_POLL_INTERVAL_MS,
  STUDY_RPC,
  studyChannelName,
  studySessionChangeFilter,
} from './studyRoom';
import type { StudySession } from '../types/database';

const session = (overrides: Partial<StudySession> = {}): StudySession => ({
  id: '11111111-1111-4111-8111-111111111111',
  workspace_id: '22222222-2222-4222-8222-222222222222',
  user_id: '33333333-3333-4333-8333-333333333333',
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

const stopped = session({
  id: '44444444-4444-4444-8444-444444444444',
  running_since: null,
  ended_at: '2026-12-04T10:10:00.000Z',
  duration_seconds: 600,
  duration_minutes: 10,
});
const paused = session({
  id: '66666666-6666-4666-8666-666666666666',
  running_since: null,
  paused_at: '2026-12-04T10:05:00.000Z',
  accumulated_ms: 300_000,
});
const saved = session({
  id: '55555555-5555-4555-8555-555555555555',
  running_since: null,
  ended_at: '2026-12-04T10:10:00.000Z',
  duration_seconds: 600,
  duration_minutes: 10,
  saved_at: '2026-12-04T10:11:00.000Z',
});

describe('cancel eligibility', () => {
  it('allows active, paused and stopped-but-unsaved sessions only', () => {
    expect(isCancellable(session())).toBe(true);
    expect(isCancellable(paused)).toBe(true);
    expect(isCancellable(stopped)).toBe(true);
    expect(isCancellable(saved)).toBe(false);
    expect(isCancellable(null)).toBe(false);
  });

  it('prefers an active (including paused) session over a pending-save one', () => {
    const active = session();
    expect(cancelTarget(active, stopped)).toBe(active);
    expect(cancelTarget(paused, stopped)).toBe(paused);
    expect(cancelTarget(null, stopped)).toBe(stopped);
    expect(cancelTarget(saved, saved)).toBeNull();
    expect(cancelTarget(null, null)).toBeNull();
  });

  it('uses the cancel RPC name from the shared contract', () => {
    expect(STUDY_RPC.cancel).toBe('study_session_cancel');
  });

  it('keeps the per-workspace Realtime channel and its workspace filter', () => {
    expect(studyChannelName('workspace-1')).toBe('study-room:workspace-1');
    expect(studySessionChangeFilter('workspace-1')).toBe('workspace_id=eq.workspace-1');
    expect(STUDY_POLL_INTERVAL_MS).toBe(30_000);
  });

  it('clears drafts safely when storage is unavailable', () => {
    expect(() => clearStudyDraft(session().id)).not.toThrow();
    expect(readStudyDraft(session().id)).toBeNull();
  });
});
