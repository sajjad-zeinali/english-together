import { describe, expect, it } from 'vitest';
import {
  endOfWeek,
  formatActivityDate,
  formatDateTime,
  formatDuration,
  planDateGroupLabel,
  fromLocalDateString,
  lastNWeeks,
  previousNWeeks,
  startOfWeek,
  toLocalDateString,
  weekRange,
} from './dates';

const NO_PERSIAN = /[\u0600-\u06FF]/;

describe('Saturday–Friday local week calculations', () => {
  it('starts the week on Saturday and ends on Friday', () => {
    expect(toLocalDateString(startOfWeek(new Date(2026, 11, 5)))).toBe('2026-12-05');
    expect(toLocalDateString(endOfWeek(new Date(2026, 11, 5)))).toBe('2026-12-11');
    expect(toLocalDateString(startOfWeek(new Date(2026, 10, 6)))).toBe('2026-10-31'); // Friday, Nov 6
    expect(toLocalDateString(startOfWeek(new Date(2026, 11, 2)))).toBe('2026-11-28'); // Wednesday
    expect(toLocalDateString(startOfWeek(new Date(2026, 11, 4)))).toBe('2026-11-28'); // Friday
  });

  it('keeps Friday in the week that started the previous Saturday', () => {
    expect(weekRange(new Date(2026, 11, 4))).toEqual({
      start: '2026-11-28',
      end: '2026-12-04',
      label: 'Sat, 7 Azar – Fri, 13 Azar',
    });
  });

  it('handles a Gregorian year boundary without UTC conversion', () => {
    expect(weekRange(new Date(2027, 0, 1))).toMatchObject({
      start: '2026-12-26',
      end: '2027-01-01',
    });
    expect(toLocalDateString(fromLocalDateString('2027-01-01'))).toBe('2027-01-01');
  });

  it('labels a week that crosses a Jalali year boundary with both years', () => {
    expect(weekRange(new Date(2027, 2, 25))).toEqual({
      start: '2027-03-20',
      end: '2027-03-26',
      label: 'Sat, 29 Esfand 1405 – Fri, 6 Farvardin 1406',
    });
  });

  it('returns eight ordered Saturday–Friday week ranges ending with the current week', () => {
    const weeks = lastNWeeks(8, new Date(2026, 11, 2));
    expect(weeks).toHaveLength(8);
    expect(weeks[0].start).toBe('2026-10-10');
    expect(weeks[7]).toMatchObject({ start: '2026-11-28', end: '2026-12-04' });
    for (let index = 1; index < weeks.length; index += 1) {
      const dayAfterPreviousFriday = fromLocalDateString(weeks[index - 1].end);
      dayAfterPreviousFriday.setDate(dayAfterPreviousFriday.getDate() + 1);
      expect(weeks[index].start).toBe(toLocalDateString(dayAfterPreviousFriday));
    }
  });
});

describe('previousNWeeks (completed weeks only)', () => {
  it('excludes the current week and returns only completed weeks', () => {
    const now = new Date(2026, 11, 4); // Friday, week 28 Nov – 4 Dec
    expect(previousNWeeks(1, now)).toEqual([
      { start: '2026-11-21', end: '2026-11-27', label: 'Sat, 30 Aban – Fri, 6 Azar' },
    ]);
    expect(previousNWeeks(2, now).map((week) => week.start)).toEqual([
      '2026-11-14',
      '2026-11-21',
    ]);
    expect(previousNWeeks(4, now).map((week) => [week.start, week.end])).toEqual([
      ['2026-10-31', '2026-11-06'],
      ['2026-11-07', '2026-11-13'],
      ['2026-11-14', '2026-11-20'],
      ['2026-11-21', '2026-11-27'],
    ]);
  });

  it('returns nothing for a non-positive count', () => {
    expect(previousNWeeks(0, new Date(2026, 11, 4))).toEqual([]);
  });

  it('keeps Saturday–Friday boundaries across a Gregorian year boundary', () => {
    const weeks = previousNWeeks(1, new Date(2027, 0, 1)); // Friday, 1 Jan 2027
    expect(weeks[0]).toMatchObject({ start: '2026-12-19', end: '2026-12-25' });
    expect(fromLocalDateString(weeks[0].start).getDay()).toBe(6);
    expect(fromLocalDateString(weeks[0].end).getDay()).toBe(5);
  });
});

describe('Jalali formatting', () => {
  it('formats activity dates in English Jalali form', () => {
    expect(formatActivityDate('2026-12-05')).toBe('Sat, 14 Azar');
    expect(formatActivityDate('')).toBe('');
    expect(formatActivityDate('2026-12-05')).not.toMatch(NO_PERSIAN);
  });

  it('labels Today and Tomorrow from local ISO keys and other dates in Jalali', () => {
    const today = '2026-12-05';
    const tomorrow = '2026-12-06';
    expect(planDateGroupLabel('none', today, tomorrow)).toBe('No date');
    expect(planDateGroupLabel(today, today, tomorrow)).toBe('Today');
    expect(planDateGroupLabel(tomorrow, today, tomorrow)).toBe('Tomorrow');
    expect(planDateGroupLabel('2026-12-07', today, tomorrow)).toBe('Mon, 16 Azar');
  });

  it('formats timestamps with an English Jalali date and explicit English time', () => {
    const formatted = formatDateTime('2026-12-05T14:30:00');
    expect(formatted).toMatch(/^Sat, 14 Azar, \d{1,2}:\d{2} (AM|PM)$/);
    expect(formatted).not.toMatch(NO_PERSIAN);
    expect(formatDateTime('not-a-date')).toBe('');
  });

  it('formats minutes for display', () => {
    expect(formatDuration(45)).toBe('45 min');
    expect(formatDuration(120)).toBe('2 h');
    expect(formatDuration(135)).toBe('2 h 15 min');
  });
});
