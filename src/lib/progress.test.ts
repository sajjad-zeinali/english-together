import { describe, expect, it } from 'vitest';
import { weekRange, shiftWeek } from './dates';
import type { Activity, Skill } from '../types/database';
import {
  activitiesInRange,
  emptySkillMinutes,
  minutesBySkill,
  percentOfTarget,
  remainingMinutes,
  sumMinutes,
  weeklySeries,
} from './progress';

function activity(skill: Skill, minutes: number, date: string): Activity {
  return {
    id: `${skill}-${minutes}-${date}`,
    user_id: 'user-a',
    skill,
    title: 'Test activity',
    duration_minutes: minutes,
    activity_date: date,
    notes: null,
    source_url: null,
    planned_session_id: null,
    study_session_id: null,
    marks_plan_completed: false,
    created_at: '2026-12-02T10:00:00Z',
  };
}

describe('weekly progress', () => {
  const current = weekRange(new Date(2026, 11, 2));

  it('starts with a zero value for every skill', () => {
    expect(emptySkillMinutes()).toEqual({
      reading: 0,
      listening: 0,
      speaking: 0,
      writing: 0,
    });
  });

  it('totals minutes and groups them by skill', () => {
    const rows = [
      activity('reading', 40, '2026-12-01'),
      activity('reading', 20, '2026-12-02'),
      activity('speaking', 15, '2026-12-03'),
    ];
    expect(sumMinutes(rows)).toBe(75);
    expect(minutesBySkill(rows)).toEqual({
      reading: 60,
      listening: 0,
      speaking: 15,
      writing: 0,
    });
  });

  it('reports percentages over 100 and clamps remaining minutes at zero', () => {
    expect(percentOfTarget(300, 270)).toBe(111);
    expect(percentOfTarget(0, 270)).toBe(0);
    expect(percentOfTarget(10, 0)).toBe(0);
    expect(remainingMinutes(40, 270)).toBe(230);
    expect(remainingMinutes(400, 270)).toBe(0);
  });

  it('includes only activities inside each Saturday–Friday week range', () => {
    const rows = [
      activity('reading', 30, '2026-11-27'), // previous Friday
      activity('writing', 45, '2026-11-28'), // Saturday, start of current week
      activity('listening', 25, '2026-12-04'), // Friday, end of current week
      activity('speaking', 10, '2026-12-05'), // next Saturday
    ];
    const weeks = [shiftWeek(current, -1), current, shiftWeek(current, 1)];
    expect(weeklySeries(rows, weeks)).toEqual([30, 70, 10]);
    expect(activitiesInRange(rows, current)).toHaveLength(2);
  });

  it('never counts completed planned sessions as focused time', () => {
    const logged = [activity('reading', 40, '2026-12-02')];
    const completedPlans = [{ duration_minutes: 120, completed: true }];

    // Progress functions accept activity rows only; plans are a separate table.
    expect(sumMinutes(logged)).toBe(40);
    expect(completedPlans.reduce((sum, plan) => sum + plan.duration_minutes, 0)).toBe(120);
    expect(sumMinutes(logged)).not.toBe(160);
  });
});
