import type { ActivityInsert, PlannedSession } from '../types/database';
import { toLocalDateString } from './dates';

export interface LogValues {
  skill: ActivityInsert['skill'];
  title: string;
  duration_minutes: number;
  activity_date: string;
  notes: string;
  source_url: string;
}

/**
 * Build the single activity insert that converts a planned session once.
 * Carrying `planned_session_id` is what makes the operation idempotent at the
 * database level; independent activities leave the field null.
 */
export function buildActivityInsertFromPlan(
  plan: PlannedSession,
  values: LogValues,
): ActivityInsert {
  return {
    user_id: plan.user_id,
    skill: values.skill,
    title: values.title,
    duration_minutes: values.duration_minutes,
    activity_date: values.activity_date || plan.planned_date || toLocalDateString(new Date()),
    notes: values.notes,
    source_url: values.source_url,
    planned_session_id: plan.id,
  };
}
