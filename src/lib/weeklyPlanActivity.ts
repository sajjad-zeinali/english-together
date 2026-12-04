/**
 * Pure activity aggregation for the Weekly Planner.
 *
 * Only Activity Log rows (completed activities) are accepted here. A planned
 * session is never an activity, so it can never be represented as completed
 * progress. Private notes and source URLs deliberately have no place in the
 * resulting summary, which is what the generated prompt is built from.
 */

import type { Activity } from '../types/database';
import type { DateRange } from './dates';
import { SKILLS, type Skill } from './constants';
import {
  emptySkillMinutes,
  inRange,
  minutesBySkill,
  sortByDateDesc,
  sumMinutes,
  type SkillMinutes,
} from './progress';

/** Keep generated prompts small even for a very active learner. */
export const MAX_PROMPT_ACTIVITIES = 20;
const TITLE_LIMIT = 200;

export interface ActivitySummaryItem {
  activity_date: string;
  skill: Skill;
  title: string;
  duration_minutes: number;
}

export interface ActivityContext {
  /** Inclusive Gregorian ISO bounds of the selected completed weeks. */
  start: string;
  end: string;
  weeks: DateRange[];
  /** One total per selected week, oldest first, aligned with `weeks`. */
  weeklyMinutes: number[];
  totalMinutes: number;
  minutes: SkillMinutes;
  activities: ActivitySummaryItem[];
  /** Total matching activities before the display cap. */
  activityCount: number;
  /** How many activities were omitted from `activities` because of the cap. */
  omittedCount: number;
}

export function buildActivityContext(
  activities: readonly Activity[],
  userId: string,
  weeks: readonly DateRange[],
  limit: number = MAX_PROMPT_ACTIVITIES,
): ActivityContext {
  if (weeks.length === 0) {
    return {
      start: '',
      end: '',
      weeks: [],
      weeklyMinutes: [],
      totalMinutes: 0,
      minutes: emptySkillMinutes(),
      activities: [],
      activityCount: 0,
      omittedCount: 0,
    };
  }

  const start = weeks[0].start;
  const end = weeks[weeks.length - 1].end;
  // RLS also exposes the partner's rows; the explicit owner filter is required.
  const mine = activities.filter(
    (activity) =>
      activity.user_id === userId && activity.activity_date >= start && activity.activity_date <= end,
  );
  const sorted = sortByDateDesc(mine);
  const shown = sorted.slice(0, Math.max(0, limit)).map((activity) => {
    const trimmed = activity.title.trim();
    return {
      activity_date: activity.activity_date,
      skill: activity.skill,
      // Mark truncation so the prompt never presents a shortened title as if
      // it were the complete one.
      title: trimmed.length > TITLE_LIMIT ? `${trimmed.slice(0, TITLE_LIMIT)}…` : trimmed,
      duration_minutes: activity.duration_minutes,
    };
  });

  return {
    start,
    end,
    weeks: [...weeks],
    weeklyMinutes: weeks.map((range) =>
      sumMinutes(mine.filter((item) => inRange(item.activity_date, range))),
    ),
    totalMinutes: sumMinutes(mine),
    minutes: minutesBySkill(mine),
    activities: shown,
    activityCount: mine.length,
    omittedCount: Math.max(0, mine.length - shown.length),
  };
}

/** Skills with no practice, or clearly less practice than the others. */
export function sparseSkills(minutes: SkillMinutes): Skill[] {
  const total = SKILLS.reduce((sum, skill) => sum + minutes[skill], 0);
  if (total === 0) return [...SKILLS];
  const threshold = total * 0.15;
  return SKILLS.filter((skill) => minutes[skill] === 0 || minutes[skill] < threshold);
}
