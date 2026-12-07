import { describe, expect, it } from 'vitest';
import { previousNWeeks } from './dates';
import { buildActivityContext, sparseSkills } from './weeklyPlanActivity';
import type { Activity } from '../types/database';
import type { Skill } from './constants';

const USER = '11111111-1111-1111-1111-111111111111';
const PARTNER = '22222222-2222-2222-2222-222222222222';

function activity(
  user_id: string,
  activity_date: string,
  skill: Skill,
  duration_minutes: number,
  title = 'Studied English',
): Activity {
  return {
    id: `${activity_date}-${skill}-${duration_minutes}-${user_id}`,
    user_id,
    skill,
    title,
    duration_minutes,
    activity_date,
    notes: 'private note that must never be shared',
    source_url: 'https://example.com/secret-material',
    planned_session_id: null,
    study_session_id: null,
    marks_plan_completed: false,
    created_at: `${activity_date}T10:00:00`,
  };
}

describe('Weekly Planner activity aggregation', () => {
  const now = new Date(2026, 11, 4); // Friday; current week 28 Nov – 4 Dec

  const rows: Activity[] = [
    activity(USER, '2026-11-01', 'speaking', 20, 'Old speaking practice'),
    activity(USER, '2026-11-20', 'reading', 30, 'Read an article'),
    activity(USER, '2026-11-25', 'listening', 45, 'Podcast episode'),
    activity(USER, '2026-12-02', 'writing', 60, 'This week, not completed history'),
    activity(PARTNER, '2026-11-25', 'speaking', 90, 'Partner secret activity'),
  ];

  it('uses only the requested number of completed Saturday–Friday weeks', () => {
    const one = buildActivityContext(rows, USER, previousNWeeks(1, now));
    expect([one.start, one.end]).toEqual(['2026-11-21', '2026-11-27']);
    expect(one.totalMinutes).toBe(45);
    expect(one.activityCount).toBe(1);

    const two = buildActivityContext(rows, USER, previousNWeeks(2, now));
    expect([two.start, two.end]).toEqual(['2026-11-14', '2026-11-27']);
    expect(two.totalMinutes).toBe(75);
    expect(two.weeklyMinutes).toEqual([30, 45]);

    const four = buildActivityContext(rows, USER, previousNWeeks(4, now));
    expect([four.start, four.end]).toEqual(['2026-10-31', '2026-11-27']);
    expect(four.totalMinutes).toBe(95);
  });

  it('excludes the current incomplete week, partner rows, notes and source URLs', () => {
    const context = buildActivityContext(rows, USER, previousNWeeks(4, now));
    expect(context.activities.map((item) => item.title)).not.toContain(
      'This week, not completed history',
    );
    expect(context.activities.map((item) => item.title)).not.toContain('Partner secret activity');
    expect(context.totalMinutes).toBe(95);
    for (const item of context.activities) {
      expect(item).not.toHaveProperty('notes');
      expect(item).not.toHaveProperty('source_url');
      expect(item).not.toHaveProperty('completed');
      expect(item).not.toHaveProperty('logged_at');
    }
    expect(JSON.stringify(context)).not.toContain('private note that must never be shared');
    expect(JSON.stringify(context)).not.toContain('https://example.com/secret-material');
  });

  it('groups minutes by skill and finds under-practiced skills', () => {
    const context = buildActivityContext(rows, USER, previousNWeeks(4, now));
    expect(context.minutes).toEqual({ reading: 30, listening: 45, speaking: 20, writing: 0 });
    expect(sparseSkills(context.minutes)).toEqual(['writing']);
    expect(sparseSkills({ reading: 100, listening: 0, speaking: 10, writing: 40 })).toEqual([
      'listening',
      'speaking',
    ]);
    expect(sparseSkills({ reading: 0, listening: 0, speaking: 0, writing: 0 })).toEqual([
      'reading',
      'listening',
      'speaking',
      'writing',
    ]);
  });

  it('marks an over-long activity title as truncated', () => {
    const longTitle = 'A'.repeat(205);
    const context = buildActivityContext(
      [activity(USER, '2026-11-25', 'reading', 10, longTitle)],
      USER,
      previousNWeeks(1, now),
    );
    expect(context.activities[0].title).toBe(`${'A'.repeat(200)}…`);
  });

  it('caps included titles and reports how many were omitted', () => {
    const many = Array.from({ length: 25 }, (_, index) =>
      activity(USER, '2026-11-25', 'reading', 10, `Article ${index + 1}`),
    );
    const context = buildActivityContext(many, USER, previousNWeeks(1, now), 20);
    expect(context.activities).toHaveLength(20);
    expect(context.activityCount).toBe(25);
    expect(context.omittedCount).toBe(5);
    expect(context.totalMinutes).toBe(250);
  });

  it('handles a Gregorian year boundary', () => {
    const january = new Date(2027, 0, 1); // current week 26 Dec – 1 Jan
    const rows = [
      activity(USER, '2026-12-25', 'listening', 30),
      activity(USER, '2026-12-26', 'reading', 40),
    ];
    const context = buildActivityContext(rows, USER, previousNWeeks(1, january));
    expect([context.start, context.end]).toEqual(['2026-12-19', '2026-12-25']);
    expect(context.totalMinutes).toBe(30);
  });

  it('handles a Jalali year boundary (Nowruz)', () => {
    const march = new Date(2027, 2, 25); // current week 20 – 26 March
    const rows = [
      activity(USER, '2027-03-19', 'speaking', 25),
      activity(USER, '2027-03-20', 'reading', 25),
    ];
    const context = buildActivityContext(rows, USER, previousNWeeks(1, march));
    expect(context.activities.map((item) => item.activity_date)).toEqual(['2027-03-19']);
    expect(context.totalMinutes).toBe(25);
  });

  it('reports an empty window honestly', () => {
    const context = buildActivityContext(rows, USER, previousNWeeks(1, new Date(2020, 0, 1)));
    expect(context.totalMinutes).toBe(0);
    expect(context.activities).toEqual([]);
    expect(context.minutes).toEqual({ reading: 0, listening: 0, speaking: 0, writing: 0 });
  });
});
