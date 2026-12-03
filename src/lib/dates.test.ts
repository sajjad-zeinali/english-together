import { describe, expect, it } from 'vitest';
import {
  endOfWeek,
  formatActivityDate,
  formatDateTime,
  formatDuration,
  planDateGroupLabel,
  fromLocalDateString,
  lastNWeeks,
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
