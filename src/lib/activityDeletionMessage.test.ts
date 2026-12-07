import { describe, expect, it } from 'vitest';
import {
  activityDeletionMessage,
  hasOtherCompletionActivity,
} from './activityDeletionMessage';
import type { Activity } from '../types/database';

const activity = (overrides: Partial<Activity> = {}): Activity => ({
  id: 'activity-1',
  user_id: 'user-a',
  skill: 'reading',
  title: 'Study session',
  duration_minutes: 30,
  activity_date: '2026-12-07',
  notes: null,
  source_url: null,
  planned_session_id: 'plan-1',
  study_session_id: null,
  marks_plan_completed: false,
  created_at: '2026-12-07T10:00:00Z',
  ...overrides,
});

describe('activity deletion copy', () => {
  it('says the plan reopens only when no other completion activity remains', () => {
    expect(
      activityDeletionMessage({
        hasPlanLink: true,
        marksPlanCompleted: true,
        hasOtherCompletionActivity: false,
      }),
    ).toMatchObject({ success: 'Activity deleted. The linked plan was reopened.' });

    expect(
      activityDeletionMessage({
        hasPlanLink: true,
        marksPlanCompleted: true,
        hasOtherCompletionActivity: true,
      }),
    ).toMatchObject({ success: 'Activity deleted. The linked plan stays Logged.' });
  });

  it('keeps non-marking linked time separate from completion state', () => {
    const message = activityDeletionMessage({
      hasPlanLink: true,
      marksPlanCompleted: false,
      hasOtherCompletionActivity: false,
    });
    expect(message.detail).toContain('does not change whether the plan is complete');
    expect(message.success).toBe('Activity deleted. Its focus time was removed from plan progress.');
  });

  it('uses the plain message for unlinked activities', () => {
    expect(
      activityDeletionMessage({
        hasPlanLink: false,
        marksPlanCompleted: false,
        hasOtherCompletionActivity: false,
      }).success,
    ).toBe('Activity deleted.');
  });
});

describe('other completion-marking activities', () => {
  it('looks only at the same plan and excludes the activity being deleted', () => {
    const rows = [
      activity({ id: 'yes-1', marks_plan_completed: true }),
      activity({ id: 'no-1', marks_plan_completed: false }),
      activity({ id: 'yes-other-plan', planned_session_id: 'plan-2', marks_plan_completed: true }),
    ];
    expect(hasOtherCompletionActivity(rows, 'no-1', 'plan-1')).toBe(true);
    expect(hasOtherCompletionActivity(rows, 'yes-1', 'plan-1')).toBe(false);
    expect(hasOtherCompletionActivity(rows, 'yes-other-plan', null)).toBe(false);
  });
});
