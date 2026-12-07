/**
 * Cumulative progress for a planned session. Only successfully saved
 * Activities linked to the plan count; timers, pending saves and discarded
 * sessions never appear here. Multiple Activities for one plan are summed.
 */

import type { Activity } from '../types/database';
import { percentOfTarget } from './progress';

type LinkedActivity = Pick<Activity, 'user_id' | 'planned_session_id' | 'duration_minutes'>;

export function sumPlanMinutes(
  activities: readonly LinkedActivity[],
  planId: string,
  userId?: string,
): number {
  return activities.reduce((total, activity) => {
    if (activity.planned_session_id !== planId) return total;
    if (userId !== undefined && activity.user_id !== userId) return total;
    return total + activity.duration_minutes;
  }, 0);
}

export interface PlanProgress {
  actualMinutes: number;
  percent: number;
  /** Positive only when saved focused time exceeds the planned target. */
  beyondMinutes: number;
}

export function planProgress(actualMinutes: number, targetMinutes: number): PlanProgress {
  return {
    actualMinutes,
    percent: percentOfTarget(actualMinutes, targetMinutes),
    beyondMinutes: Math.max(0, actualMinutes - targetMinutes),
  };
}
