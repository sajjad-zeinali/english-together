import { describe, expect, it } from 'vitest';
import { linkedPlanNotice, normalizeStudyDraft, serializeStudyDraft } from './studyRoom';
import type { SaveStudyValues } from './studyRoom';
import type { PlannedSession } from '../types/database';

const answers: SaveStudyValues = {
  title: 'Read two articles',
  skill: 'reading',
  activity_date: '2026-12-07',
  duration_minutes: 25,
};

const plan: PlannedSession = {
  id: 'plan-1',
  user_id: 'user-a',
  skill: 'listening',
  title: 'Listen to a short podcast',
  duration_minutes: 30,
  planned_date: null,
  completed: false,
  logged_at: null,
  created_at: '2026-12-07T10:00:00.000Z',
};

describe('save draft with a completion decision', () => {
  it.each([true, false, null])('round-trips markCompleted=%s', (markCompleted) => {
    const draft = { ...answers, markCompleted };
    expect(normalizeStudyDraft(JSON.parse(serializeStudyDraft(draft)))).toEqual(draft);
  });

  it('reads legacy drafts without a decision as unanswered', () => {
    expect(normalizeStudyDraft(answers)).toEqual({ ...answers, markCompleted: null });
  });

  it('never coerces a non-boolean decision', () => {
    expect(normalizeStudyDraft({ ...answers, markCompleted: 'yes' })).toEqual({
      ...answers,
      markCompleted: null,
    });
  });

  it('rejects malformed drafts', () => {
    expect(normalizeStudyDraft(null)).toBeNull();
    expect(normalizeStudyDraft([])).toBeNull();
    expect(normalizeStudyDraft({ ...answers, skill: 'unknown' })).toBeNull();
    expect(normalizeStudyDraft({ ...answers, duration_minutes: Number.NaN })).toBeNull();
  });
});

describe('phase-aware linked plan notice', () => {
  it('uses active and paused wording while the timer is unresolved', () => {
    expect(linkedPlanNotice({ hasPlanLink: true, phase: 'active', plan })).toMatchObject({
      kind: 'plan',
      lead: 'Studying from plan:',
      title: plan.title,
      detail: 'Target 30 min',
    });
    expect(linkedPlanNotice({ hasPlanLink: true, phase: 'paused', plan })).toMatchObject({
      lead: 'Paused session from plan:',
      detail: 'Target 30 min',
    });
  });

  it('marks a stopped session as awaiting save', () => {
    const notice = linkedPlanNotice({ hasPlanLink: true, phase: 'pending-save', plan });
    expect(notice?.lead).toBe('Session from plan:');
    expect(notice?.detail).toContain('awaiting save');
  });

  it('distinguishes unavailable details from a free session', () => {
    expect(
      linkedPlanNotice({ hasPlanLink: true, phase: 'active', plan: null, lookupError: true }),
    ).toMatchObject({ kind: 'error' });
    expect(linkedPlanNotice({ hasPlanLink: true, phase: 'active', plan: null })).toMatchObject({
      kind: 'unavailable',
    });
    expect(linkedPlanNotice({ hasPlanLink: false, phase: 'active', plan: null })).toMatchObject({
      kind: 'free',
    });
    expect(linkedPlanNotice({ hasPlanLink: false, phase: 'idle', plan: null })).toBeNull();
  });

  it('stays quiet while loading or when there is nothing to report', () => {
    expect(linkedPlanNotice({ hasPlanLink: true, phase: 'active', plan, loading: true })).toBeNull();
    expect(linkedPlanNotice({ hasPlanLink: true, phase: 'saved', plan })).toBeNull();
  });
});
