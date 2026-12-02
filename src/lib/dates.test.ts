import { describe, expect, it } from 'vitest';
import {
  formatDuration,
  fromLocalDateString,
  lastNWeeks,
  startOfWeek,
  toLocalDateString,
  weekRange,
} from './dates';

describe('local week calculations', () => {
  it('starts the week on Monday for a midweek date', () => {
    expect(toLocalDateString(startOfWeek(new Date(2026, 11, 2)))).toBe('2026-11-30');
  });

  it('keeps Sunday in the week that started the previous Monday', () => {
    expect(weekRange(new Date(2026, 10, 29))).toMatchObject({
      start: '2026-11-23',
      end: '2026-11-29',
    });
  });

  it('handles a year boundary without UTC conversion', () => {
    expect(weekRange(new Date(2026, 0, 1))).toMatchObject({
      start: '2025-12-29',
      end: '2026-01-04',
    });
    expect(toLocalDateString(fromLocalDateString('2026-01-01'))).toBe('2026-01-01');
  });

  it('returns eight ordered week ranges ending with the current week', () => {
    const weeks = lastNWeeks(8, new Date(2026, 11, 2));
    expect(weeks).toHaveLength(8);
    expect(weeks[0].start).toBe('2026-10-12');
    expect(weeks[7]).toMatchObject({ start: '2026-11-30', end: '2026-12-06' });
  });

  it('formats minutes for display', () => {
    expect(formatDuration(45)).toBe('45 min');
    expect(formatDuration(120)).toBe('2 h');
    expect(formatDuration(135)).toBe('2 h 15 min');
  });
});
