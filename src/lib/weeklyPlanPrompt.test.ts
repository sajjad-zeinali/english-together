import { describe, expect, it } from 'vitest';
import { previousNWeeks, shiftWeek, weekRange } from './dates';
import { buildActivityContext } from './weeklyPlanActivity';
import { buildWeeklyPlanPrompt, formatWeeklyTarget } from './weeklyPlanPrompt';
import type { Activity } from '../types/database';

const USER = '11111111-1111-1111-1111-111111111111';
const PARTNER = '22222222-2222-2222-2222-222222222222';
const NOW = new Date(2026, 11, 4); // current week 28 Nov – 4 Dec

function makeActivity(user_id: string, activity_date: string, title: string, minutes: number): Activity {
  return {
    id: `${user_id}-${activity_date}-${title}`,
    user_id,
    skill: 'reading',
    title,
    duration_minutes: minutes,
    activity_date,
    notes: 'PRIVATE_NOTE_MARKER',
    source_url: 'https://example.com/PRIVATE_URL_MARKER',
    planned_session_id: null,
    study_session_id: null,
    marks_plan_completed: false,
    created_at: `${activity_date}T09:00:00`,
  };
}

function promptFor(rows: Activity[], weeks = 1) {
  const context = buildActivityContext(rows, USER, previousNWeeks(weeks, NOW));
  return buildWeeklyPlanPrompt({
    context,
    targetWeek: shiftWeek(weekRange(NOW), 1),
    weeklyTargetMinutes: 270,
  });
}

describe('Weekly Planner prompt', () => {
  it('states the selected completed window, next week and saved target', () => {
    const rows = [
      makeActivity(USER, '2026-11-25', 'Read an article about food', 45),
      makeActivity(USER, '2026-12-02', 'Current week activity', 30),
    ];
    const prompt = promptFor(rows, 2);
    expect(prompt).toContain('2026-11-14 through 2026-11-27');
    expect(prompt).toContain('Sat, 14 Azar');
    expect(prompt).toContain('2026-12-05');
    expect(prompt).toContain('2026-12-11');
    expect(prompt).toContain('Saturday–Friday');
    expect(prompt).toContain('4 h 30 min (270 min)');
    expect(prompt).toContain('1 recorded activity');
    expect(prompt).toContain('45 min');
    expect(prompt).toContain('"schema_version": 1');
    expect(formatWeeklyTarget(270)).toBe('4 h 30 min (270 min)');
    expect(formatWeeklyTarget(120)).toBe('2 h (120 min)');
  });

  it('requires exactly one JSON object with no commentary or extra fields', () => {
    const prompt = promptFor([makeActivity(USER, '2026-11-25', 'Practice', 30)]);
    expect(prompt).toContain('EXACTLY one valid JSON object');
    expect(prompt).toContain('No Markdown code fences');
    expect(prompt).toContain('no text before or after the JSON');
    expect(prompt).toContain('Do not invent another schema version');
    expect(prompt).toContain('Do not add comments, metadata or unsupported properties');
    expect(prompt).toContain('reading, listening, speaking, writing');
  });

  it('excludes partner data, private notes, source URLs and planned-session claims', () => {
    const rows = [
      makeActivity(PARTNER, '2026-11-25', 'PARTNER_PRIVATE_ACTIVITY', 90),
      makeActivity(USER, '2026-11-25', 'My own reading', 30),
    ];
    const prompt = promptFor(rows);
    expect(prompt).not.toContain('PARTNER_PRIVATE_ACTIVITY');
    expect(prompt).not.toContain('PRIVATE_NOTE_MARKER');
    expect(prompt).not.toContain('PRIVATE_URL_MARKER');
    expect(prompt).toContain('Planned sessions are not counted and must not be described as completed');
    expect(prompt).toContain('My own reading');
  });

  it('states honestly when the selected window has no completed activity', () => {
    const prompt = promptFor([makeActivity(USER, '2026-12-02', 'Current week only', 30)]);
    expect(prompt).toContain('No completed study activities were recorded in this period');
    expect(prompt).toContain('Do not invent progress');
    expect(prompt).not.toContain('Current week only');
  });

  it('caps long activity titles and reports omitted records', () => {
    const rows = Array.from({ length: 25 }, (_, index) =>
      makeActivity(USER, '2026-11-25', `Article ${index + 1}`, 10),
    );
    const prompt = promptFor(rows);
    expect(prompt).toContain('20 shown');
    expect(prompt).toContain('5 older activities are omitted');
    expect(prompt).not.toContain('Article 25');
  });

  it('shows a truncation marker for an over-long activity title', () => {
    const prompt = promptFor([makeActivity(USER, '2026-11-25', 'B'.repeat(205), 30)]);
    expect(prompt).toContain(`${'B'.repeat(200)}…`);
  });

  it('normalises newlines in user-entered titles', () => {
    const prompt = promptFor([makeActivity(USER, '2026-11-25', 'Read chapter\nThen summarise', 30)]);
    expect(prompt).toContain('Read chapter Then summarise');
    expect(prompt).not.toContain('Read chapter\n');
  });
});
