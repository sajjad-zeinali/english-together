import { describe, expect, it } from 'vitest';
import { buildActivityInsertFromPlan } from './planLogging';
import type { PlannedSession } from '../types/database';

const plan: PlannedSession = {
  id: 'plan-1',
  user_id: 'user-a',
  skill: 'listening',
  title: 'Listen to a podcast',
  duration_minutes: 30,
  planned_date: '2026-12-05',
  completed: false,
  logged_at: null,
  created_at: '2026-12-01T10:00:00Z',
};

const values = {
  skill: 'listening' as const,
  title: 'Listen to a podcast',
  duration_minutes: 30,
  activity_date: '2026-12-05',
  notes: '',
  source_url: '',
};

describe('building a logged activity from a planned session', () => {
  it('links the planned session and keeps the activity owned by the same user', () => {
    expect(buildActivityInsertFromPlan(plan, values)).toEqual({
      user_id: 'user-a',
      skill: 'listening',
      title: 'Listen to a podcast',
      duration_minutes: 30,
      activity_date: '2026-12-05',
      notes: '',
      source_url: '',
      planned_session_id: 'plan-1',
    });
  });

  it('uses the planned date or today only when the form has no date', () => {
    expect(buildActivityInsertFromPlan(plan, { ...values, activity_date: '' }).activity_date).toBe(
      '2026-12-05',
    );
    const undated = { ...plan, planned_date: null };
    expect(buildActivityInsertFromPlan(undated, { ...values, activity_date: '' }).activity_date).toMatch(
      /^\d{4}-\d{2}-\d{2}$/,
    );
  });

  it('never deduplicates on title, skill, date or duration', () => {
    const first = buildActivityInsertFromPlan(plan, values);
    const second = buildActivityInsertFromPlan({ ...plan, id: 'plan-2' }, values);
    expect(first.planned_session_id).toBe('plan-1');
    expect(second.planned_session_id).toBe('plan-2');
    expect({ ...first, planned_session_id: undefined }).toEqual({
      ...second,
      planned_session_id: undefined,
    });
  });
});
