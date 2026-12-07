/**
 * Copy for the Activity Log delete confirmation. The database (Migration 0010)
 * decides the real plan state; these helpers only describe it accurately so the
 * confirmation never overstates what removing one Activity will do.
 */

export interface ActivityDeletionContext {
  /** Whether the Activity has a durable link to a Planned Session. */
  hasPlanLink: boolean;
  /** Whether this is the Activity whose insert claimed/Logged the plan. */
  marksPlanCompleted: boolean;
  /** Another completion-marking Activity for the same plan still exists. */
  hasOtherCompletionActivity: boolean;
}

export interface ActivityDeletionMessage {
  detail: string;
  success: string;
}

export function hasOtherCompletionActivity(
  activities: readonly {
    id: string;
    planned_session_id: string | null;
    marks_plan_completed: boolean;
  }[],
  activityId: string,
  planId: string | null,
): boolean {
  if (planId === null) return false;
  return activities.some(
    (candidate) =>
      candidate.id !== activityId &&
      candidate.planned_session_id === planId &&
      candidate.marks_plan_completed,
  );
}

export function activityDeletionMessage(
  context: ActivityDeletionContext,
): ActivityDeletionMessage {
  if (context.marksPlanCompleted) {
    return context.hasOtherCompletionActivity
      ? {
          detail:
            'This activity marks a planned session complete. The plan stays Logged because another completion-marking activity remains. Only this activity’s focus time is removed.',
          success: 'Activity deleted. The linked plan stays Logged.',
        }
      : {
          detail:
            'This activity marks a planned session complete. Deleting it reopens the linked plan; focus time from remaining linked activities is kept.',
          success: 'Activity deleted. The linked plan was reopened.',
        };
  }

  if (context.hasPlanLink) {
    return {
      detail:
        'This activity is linked to a planned session. Deleting it removes its focus time from that plan’s progress, but does not change whether the plan is complete.',
      success: 'Activity deleted. Its focus time was removed from plan progress.',
    };
  }

  return {
    detail: 'This removes the activity from your record and weekly total. This cannot be undone.',
    success: 'Activity deleted.',
  };
}
