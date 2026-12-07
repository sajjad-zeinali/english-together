import { describe, expect, it } from 'vitest';
import { planProgress, sumPlanMinutes } from './planProgress';
import type { Activity } from '../types/database';

const linked = (id: string, minutes: number, userId = 'user-a'): Activity => ({
  id,
  user_id: userId,
  skill: 'reading',
  title: 'Study session',
  duration_minutes: minutes,
  activity_date: '2026-12-04',
  notes: null,
  source_url: null,
  planned_session_id: 'plan-1',
  study_session_id: `session-${id}`,
  marks_plan_completed: false,
  created_at: '2026-12-04T10:00:00Z',
});

describe('cumulative plan progress', () => {
  it('sums every saved Activity linked to the plan', () => {
    const activities = [linked('a', 32), linked('b', 28), linked('c', 10)];
    expect(sumPlanMinutes(activities, 'plan-1')).toBe(70);
  });

  it('ignores other plans, other users and unlinked activities', () => {
    const activities = [
      linked('a', 32),
      { ...linked('b', 28), planned_session_id: 'plan-2' },
      { ...linked('c', 10), user_id: 'user-b' },
      { ...linked('d', 99), planned_session_id: null },
    ];
    expect(sumPlanMinutes(activities, 'plan-1', 'user-a')).toBe(32);
    expect(sumPlanMinutes(activities, 'plan-1')).toBe(42);
  });

  it('reports zero saved minutes when no linked Activity remains', () => {
    expect(sumPlanMinutes([], 'plan-1', 'user-a')).toBe(0);
  });

  it('reports accuracy above 100 percent without capping the numbers', () => {
    expect(planProgress(60, 45)).toEqual({ actualMinutes: 60, percent: 133, beyondMinutes: 15 });
    expect(planProgress(45, 45)).toEqual({ actualMinutes: 45, percent: 100, beyondMinutes: 0 });
    expect(planProgress(0, 45)).toEqual({ actualMinutes: 0, percent: 0, beyondMinutes: 0 });
  });

  it('keeps accumulated minutes after the completion-marking Activity is deleted', () => {
    const completion = { ...linked('yes', 40), marks_plan_completed: true };
    const remaining = [linked('no', 25), linked('extra', 15), completion];
    const afterDelete = remaining.filter((row) => row.id !== completion.id);
    const minutes = sumPlanMinutes(afterDelete, 'plan-1', 'user-a');
    expect(minutes).toBe(40);
    expect(planProgress(minutes, 60)).toEqual({ actualMinutes: 40, percent: 67, beyondMinutes: 0 });
  });
});
