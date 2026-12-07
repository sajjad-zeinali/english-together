import { describe, expect, it } from 'vitest';
import planPage from '../pages/PlanPage.tsx?raw';
import activityLogPage from '../pages/ActivityLogPage.tsx?raw';

/**
 * Static wiring guards for the immediate (no-reload) My Plan update. The
 * behaviour itself is exercised against a disposable Postgres by the SQL
 * validation harness; these assertions keep the client invalidation path from
 * silently disappearing in a later refactor.
 */
describe('Activity deletion cache invalidation wiring', () => {
  it('broadcasts a change after every successful Activity write', () => {
    const notifications = activityLogPage.match(/notifyActivitiesChanged\(\)/g) ?? [];
    expect(notifications.length).toBeGreaterThanOrEqual(3);
    expect(activityLogPage).toContain('setActivities((current) => current.filter(');
  });

  it('makes the mounted My Plan page listen and re-read both queries', () => {
    expect(planPage).toContain('window.addEventListener(ACTIVITIES_CHANGED_EVENT, refresh)');
    expect(planPage).toContain('window.removeEventListener(ACTIVITIES_CHANGED_EVENT, refresh)');
    // Both the plans query and the linked-Activities query depend on refreshKey.
    expect(planPage).toContain('[profile, showToast, refreshKey]');
    expect(planPage).toContain('[profile, sessions, refreshKey]');
  });

  it('recomputes displayed minutes from the database rows, not a stored total', () => {
    expect(planPage).toContain(".eq('user_id', profile.id)");
    expect(planPage).toContain(".not('planned_session_id', 'is', null)");
    expect(planPage).toContain('sumPlanMinutes(rows, plan.id, profile.id)');
  });
});
