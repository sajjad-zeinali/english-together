import { describe, expect, it } from 'vitest';
import {
  JALALI_MONTHS,
  formatJalaliDate,
  formatJalaliWeekLabel,
  fromJalaliParts,
  jalaliMonthGrid,
  jalaliYear,
  parseGregorianIso,
  shiftJalaliMonth,
  toJalaliParts,
  todayJalaliParts,
} from './jalali';

const NO_PERSIAN = /[\u0600-\u06FF]/;

describe('Jalali conversion', () => {
  it('converts Gregorian dates to Jalali components with local weekdays', () => {
    expect(toJalaliParts('2026-03-21')).toEqual({ jy: 1405, jm: 1, jd: 1, weekday: 6 });
    expect(toJalaliParts('2026-12-05')).toEqual({ jy: 1405, jm: 9, jd: 14, weekday: 6 });
    expect(toJalaliParts('2026-12-04')).toEqual({ jy: 1405, jm: 9, jd: 13, weekday: 5 });
    expect(toJalaliParts('not-a-date')).toBeNull();
    expect(toJalaliParts('2026-02-30')).toBeNull();
  });

  it('converts Jalali dates back to Gregorian ISO', () => {
    expect(fromJalaliParts(1405, 1, 1)).toBe('2026-03-21');
    expect(fromJalaliParts(1405, 9, 14)).toBe('2026-12-05');
    expect(fromJalaliParts(1394, 12, 29)).toBe('2016-03-19');
    expect(fromJalaliParts(1394, 12, 30)).toBeNull();
  });

  it('round-trips every day of a Jalali year', () => {
    for (let jm = 1; jm <= 12; jm += 1) {
      const days = jalaliMonthGrid(1405, jm).days;
      for (let jd = 1; jd <= days; jd += 1) {
        const iso = fromJalaliParts(1405, jm, jd);
        expect(iso).not.toBeNull();
        expect(toJalaliParts(iso as string)).toMatchObject({ jy: 1405, jm, jd });
      }
    }
  });

  it('handles Nowruz and leap-year boundaries', () => {
    expect(jalaliYear('2026-03-20')).toBe(1404);
    expect(jalaliYear('2026-03-21')).toBe(1405);
    expect(fromJalaliParts(1395, 12, 30)).toBe('2017-03-20');
    expect(jalaliMonthGrid(1395, 12).days).toBe(30);
    expect(jalaliMonthGrid(1394, 12).days).toBe(29);
  });

  it('reads local calendar components without UTC conversion', () => {
    expect(parseGregorianIso('2026-01-01')).toEqual({ gy: 2026, gm: 1, gd: 1 });
    expect(parseGregorianIso('2026-13-01')).toBeNull();
    expect(todayJalaliParts(new Date(2026, 2, 21))).toEqual({ jy: 1405, jm: 1, jd: 1 });
  });
});

describe('Jalali display', () => {
  it('uses English weekdays and month transliterations', () => {
    expect(JALALI_MONTHS).toHaveLength(12);
    expect(JALALI_MONTHS[8]).toBe('Azar');
    expect(formatJalaliDate('2026-12-05')).toBe('Sat, 14 Azar');
    expect(formatJalaliDate('2026-12-04')).toBe('Fri, 13 Azar');
    expect(formatJalaliDate('2026-12-05', { withYear: true })).toBe('Sat, 14 Azar 1405');
    expect(formatJalaliDate('')).toBe('');
  });

  it('never renders Persian script or numerals', () => {
    const formatted = formatJalaliDate('2026-12-05', { withYear: true });
    expect(formatted).not.toMatch(NO_PERSIAN);
    expect(formatted).toMatch(/^(Sat|Sun|Mon|Tue|Wed|Thu|Fri), \d{1,2} [A-Za-z]+ \d{4}$/);
  });

  it('shows the Jalali year only in week labels that cross Nowruz', () => {
    expect(formatJalaliWeekLabel('2026-11-28', '2026-12-04')).toBe(
      'Sat, 7 Azar – Fri, 13 Azar',
    );
    expect(formatJalaliWeekLabel('2027-03-20', '2027-03-26')).toBe(
      'Sat, 29 Esfand 1405 – Fri, 6 Farvardin 1406',
    );
  });
});

describe('Jalali calendar navigation', () => {
  it('aligns the grid with Saturday as the first weekday', () => {
    expect(jalaliMonthGrid(1405, 1)).toEqual({ leading: 0, days: 31 });
    expect(jalaliMonthGrid(1405, 9)).toEqual({ leading: 1, days: 30 });
  });

  it('moves between months and across Jalali years', () => {
    expect(shiftJalaliMonth(1405, 12, 1)).toEqual({ jy: 1406, jm: 1 });
    expect(shiftJalaliMonth(1405, 1, -1)).toEqual({ jy: 1404, jm: 12 });
    expect(shiftJalaliMonth(1405, 6, 7)).toEqual({ jy: 1406, jm: 1 });
  });
});
