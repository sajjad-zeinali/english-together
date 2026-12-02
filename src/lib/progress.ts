import type { Activity } from '../types/database';
import type { DateRange } from './dates';
import { SKILLS, type Skill } from './constants';

export type SkillMinutes = Record<Skill, number>;

export function emptySkillMinutes(): SkillMinutes {
  return { reading: 0, listening: 0, speaking: 0, writing: 0 };
}

type MinuteRow = Pick<Activity, 'skill' | 'duration_minutes'>;

/**
 * Focused-learning minutes. This deliberately accepts only activity rows:
 * planned sessions, even when marked complete, never contribute here.
 */
export function sumMinutes(activities: readonly MinuteRow[]): number {
  return activities.reduce((total, activity) => total + activity.duration_minutes, 0);
}

export function minutesBySkill(activities: readonly MinuteRow[]): SkillMinutes {
  const result = emptySkillMinutes();
  for (const activity of activities) {
    result[activity.skill] += activity.duration_minutes;
  }
  return result;
}

export function percentOfTarget(minutes: number, target: number): number {
  if (target <= 0) return 0;
  return Math.round((minutes / target) * 100);
}

export function remainingMinutes(minutes: number, target: number): number {
  return Math.max(0, target - minutes);
}

export function inRange(date: string, range: DateRange): boolean {
  return date >= range.start && date <= range.end;
}

export function activitiesInRange(
  activities: readonly Activity[],
  range: DateRange,
): Activity[] {
  return activities.filter((activity) => inRange(activity.activity_date, range));
}

/** One total per week range, oldest first. */
export function weeklySeries(
  activities: readonly Activity[],
  weeks: readonly DateRange[],
): number[] {
  return weeks.map((range) => sumMinutes(activitiesInRange(activities, range)));
}

export function sortByDateDesc(activities: readonly Activity[]): Activity[] {
  return [...activities].sort((a, b) => {
    if (a.activity_date !== b.activity_date) return b.activity_date.localeCompare(a.activity_date);
    return b.created_at.localeCompare(a.created_at);
  });
}

export function maxSkillMinutes(minutes: SkillMinutes): number {
  return Math.max(1, ...SKILLS.map((skill) => minutes[skill]));
}
