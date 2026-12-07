import { describe, expect, it } from 'vitest';
import type { Activity, PlannedSession } from '../types/database';
import { sumPlanMinutes } from './planProgress';
import { isPlanSelectable } from './studyRoom';

/**
 * Reference model of supabase/migrations/0010_reconcile_plan_on_activity_delete.sql.
 *
 * The real guarantee is enforced by the AFTER DELETE trigger on `activities`,
 * which updates `planned_sessions` inside the same transaction. This model
 * applies the identical rule to the in-memory rows so every supported deletion
 * ordering can be regression-tested without a live database:
 *
 *   - an unlinked (manually logged) Activity has no parent plan;
 *   - a deletion can only touch a plan owned by the Activity's user;
 *   - if any remaining linked Activity still carries the completion mark,
 *     logged_at/completed are preserved;
 *   - otherwise logged_at is cleared and completed becomes false;
 *   - cumulative minutes always come from the remaining linked Activities.
 */
type LinkedActivity = Pick<
  Activity,
  'id' | 'user_id' | 'planned_session_id' | 'duration_minutes' | 'marks_plan_completed'
>;

interface DeletionResult {
  remaining: LinkedActivity[];
  plan: PlannedSession;
}

function deleteActivity(
  plan: PlannedSession,
  activities: readonly LinkedActivity[],
  activityId: string,
  userId: string,
): DeletionResult {
  const target = activities.find((activity) => activity.id === activityId);
  if (!target) return { remaining: [...activities], plan }; // repeated delete: no row, no trigger

  const remaining = activities.filter((activity) => activity.id !== activityId);
  if (
    target.planned_session_id === null ||
    target.planned_session_id !== plan.id ||
    target.user_id !== plan.user_id ||
    target.user_id !== userId
  ) {
    return { remaining, plan };
  }

  const completionRemains = remaining.some(
    (activity) =>
      activity.planned_session_id === plan.id &&
      activity.user_id === plan.user_id &&
      activity.marks_plan_completed,
  );
  if (completionRemains) return { remaining, plan };

  return { remaining, plan: { ...plan, completed: false, logged_at: null } };
}

const minutesFor = (result: DeletionResult, planId: string, userId: string) =>
  sumPlanMinutes(result.remaining, planId, userId);

const plan = (overrides: Partial<PlannedSession> = {}): PlannedSession => ({
  id: 'plan-1',
  user_id: 'user-a',
  skill: 'reading',
  title: 'Read two articles',
  duration_minutes: 60,
  planned_date: '2026-12-05',
  completed: true,
  logged_at: '2026-12-05T10:00:00.000Z',
  created_at: '2026-12-01T10:00:00.000Z',
  ...overrides,
});

const linkedActivity = (
  id: string,
  minutes: number,
  marks_plan_completed: boolean,
  overrides: Partial<LinkedActivity> = {},
): LinkedActivity => ({
  id,
  user_id: 'user-a',
  planned_session_id: 'plan-1',
  duration_minutes: minutes,
  marks_plan_completed,
  ...overrides,
});

describe('plan reconciliation after Activity deletion', () => {
  it('1. deletes both No and Yes Activities: incomplete, NULL logged_at, zero minutes', () => {
    const start = plan();
    const rows = [linkedActivity('no', 32, false), linkedActivity('yes', 28, true)];

    const afterNo = deleteActivity(start, rows, 'no', 'user-a');
    expect(afterNo.plan.completed).toBe(true); // the Yes Activity is still present

    const afterYes = deleteActivity(afterNo.plan, afterNo.remaining, 'yes', 'user-a');
    expect(afterYes.plan.completed).toBe(false);
    expect(afterYes.plan.logged_at).toBeNull();
    expect(minutesFor(afterYes, 'plan-1', 'user-a')).toBe(0);
    expect(isPlanSelectable(afterYes.plan, 'user-a')).toBe(true);
  });

  it('2. deletes only one of two linked Activities: the other duration is retained', () => {
    const rows = [linkedActivity('no', 32, false), linkedActivity('yes', 28, true)];

    const withoutNo = deleteActivity(plan(), rows, 'no', 'user-a');
    expect(minutesFor(withoutNo, 'plan-1', 'user-a')).toBe(28);

    const withoutYes = deleteActivity(plan(), rows, 'yes', 'user-a');
    expect(minutesFor(withoutYes, 'plan-1', 'user-a')).toBe(32);
  });

  it('3. deletes the Yes Activity while a No Activity remains: completion is cleared', () => {
    const result = deleteActivity(
      plan(),
      [linkedActivity('no', 32, false), linkedActivity('yes', 28, true)],
      'yes',
      'user-a',
    );
    expect(result.plan.completed).toBe(false);
    expect(result.plan.logged_at).toBeNull();
    expect(minutesFor(result, 'plan-1', 'user-a')).toBe(32);
    expect(isPlanSelectable(result.plan, 'user-a')).toBe(true);
  });

  it('4. deletes a No Activity while the Yes Activity remains: completion is preserved', () => {
    const original = plan();
    const result = deleteActivity(
      original,
      [linkedActivity('no', 32, false), linkedActivity('yes', 28, true)],
      'no',
      'user-a',
    );
    expect(result.plan.completed).toBe(true);
    expect(result.plan.logged_at).toBe(original.logged_at);
    expect(minutesFor(result, 'plan-1', 'user-a')).toBe(28);
    expect(isPlanSelectable(result.plan, 'user-a')).toBe(false);
  });

  it('5. deletes a manually logged Activity: unrelated Planned Sessions are unaffected', () => {
    const otherPlan = plan({ id: 'plan-2', title: 'Listen to a podcast', skill: 'listening' });
    const rows: LinkedActivity[] = [
      linkedActivity('linked', 30, true),
      {
        id: 'manual',
        user_id: 'user-a',
        planned_session_id: null,
        duration_minutes: 45,
        marks_plan_completed: false,
      },
      linkedActivity('other', 20, true, { planned_session_id: 'plan-2' }),
    ];

    const result = deleteActivity(plan(), rows, 'manual', 'user-a');
    expect(result.plan.completed).toBe(true);
    expect(result.plan.logged_at).not.toBeNull();
    expect(minutesFor(result, 'plan-1', 'user-a')).toBe(30);
    expect(sumPlanMinutes(result.remaining, 'plan-2', 'user-a')).toBe(20);

    const other = deleteActivity(otherPlan, rows, 'manual', 'user-a');
    expect(other.plan).toEqual(otherPlan);
  });

  it('6. a deletion by one user cannot modify another user’s Planned Session', () => {
    const ownPlan = plan({ user_id: 'user-b' });
    const otherUsersActivity = linkedActivity('b-no', 15, false, { user_id: 'user-b' });

    const result = deleteActivity(plan(), [otherUsersActivity], 'b-no', 'user-b');
    // The trigger scopes the plan update by both plan.user_id and activity.user_id.
    expect(result.plan.completed).toBe(true);
    expect(result.plan.logged_at).not.toBeNull();
    expect(deleteActivity(ownPlan, [otherUsersActivity], 'b-no', 'user-b').plan.logged_at).toBeNull();
  });

  it('7. repeated deletion and either deletion order converge without corrupting progress', () => {
    const rows = [linkedActivity('no', 32, false), linkedActivity('yes', 28, true)];

    const first = deleteActivity(plan(), rows, 'yes', 'user-a');
    const bothYesFirst = deleteActivity(first.plan, first.remaining, 'no', 'user-a');
    const bothNoFirst = deleteActivity(
      plan(),
      rows,
      'no',
      'user-a',
    );
    const both = deleteActivity(bothNoFirst.plan, bothNoFirst.remaining, 'yes', 'user-a');

    expect(bothYesFirst.plan).toEqual(both.plan);
    expect(bothYesFirst.plan).toEqual({ ...plan(), completed: false, logged_at: null });
    expect(minutesFor(bothYesFirst, 'plan-1', 'user-a')).toBe(0);
    expect(minutesFor(both, 'plan-1', 'user-a')).toBe(0);

    // A repeated/concurrent DELETE of an already-removed row fires no trigger.
    const repeated = deleteActivity(both.plan, both.remaining, 'yes', 'user-a');
    expect(repeated.plan).toEqual(both.plan);
    expect(repeated.remaining).toEqual([]);
  });

  it('8. additional production case: deleting the only Yes Activity reopens the plan', () => {
    const original = plan();
    const result = deleteActivity(
      original,
      [linkedActivity('only-yes', 60, true)],
      'only-yes',
      'user-a',
    );

    expect(result.plan.completed).toBe(false);
    expect(result.plan.logged_at).toBeNull();
    expect(minutesFor(result, 'plan-1', 'user-a')).toBe(0);
    expect(isPlanSelectable(result.plan, 'user-a')).toBe(true);
    expect(isPlanSelectable(original, 'user-a')).toBe(false);
  });
});
