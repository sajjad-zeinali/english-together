/**
 * Jalali (Solar Hijri) presentation helpers.
 *
 * Dates are stored in Supabase as Gregorian `YYYY-MM-DD` strings. Conversion
 * happens only here, at the display/input boundary: Gregorian components are
 * read from local `Date` objects (never toISOString()) and converted with
 * jalaali-js's pure numeric conversion. Weekday names map directly from the
 * Gregorian day index because both calendars share the same seven-day cycle.
 */

import {
  isValidJalaaliDate,
  jalaaliMonthLength,
  toGregorian,
  toJalaali,
} from 'jalaali-js';

/** English transliterations in Jalaali month order (1 = Farvardin). */
export const JALALI_MONTHS = [
  'Farvardin',
  'Ordibehesht',
  'Khordad',
  'Tir',
  'Mordad',
  'Shahrivar',
  'Mehr',
  'Aban',
  'Azar',
  'Dey',
  'Bahman',
  'Esfand',
] as const;

/** Indexed by JavaScript getDay(): 0 = Sunday … 6 = Saturday. */
export const WEEKDAY_ABBR = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

/** Saturday-first weekday headers used by the Jalali date picker. */
export const JALALI_WEEKDAYS = ['Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri'] as const;

export interface JalaliParts {
  jy: number;
  jm: number;
  jd: number;
  /** JavaScript day index: 0 = Sunday … 6 = Saturday. */
  weekday: number;
}

export interface GregorianParts {
  gy: number;
  gm: number;
  gd: number;
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

/** Parse a Gregorian ISO date into local calendar components (never UTC). */
export function parseGregorianIso(value: string): GregorianParts | null {
  const match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(value.trim());
  if (!match) return null;
  const gy = Number(match[1]);
  const gm = Number(match[2]);
  const gd = Number(match[3]);
  if (gm < 1 || gm > 12 || gd < 1 || gd > 31) return null;
  const probe = new Date(gy, gm - 1, gd);
  if (probe.getFullYear() !== gy || probe.getMonth() !== gm - 1 || probe.getDate() !== gd) {
    return null;
  }
  return { gy, gm, gd };
}

/** Convert a Gregorian ISO date to its Jalali components, or null if invalid. */
export function toJalaliParts(value: string): JalaliParts | null {
  const gregorian = parseGregorianIso(value);
  if (!gregorian) return null;
  const { jy, jm, jd } = toJalaali(gregorian.gy, gregorian.gm, gregorian.gd);
  const weekday = new Date(gregorian.gy, gregorian.gm - 1, gregorian.gd).getDay();
  return { jy, jm, jd, weekday };
}

/** Convert Jalali components back to a Gregorian ISO date, or null if invalid. */
export function fromJalaliParts(jy: number, jm: number, jd: number): string | null {
  if (!Number.isInteger(jy) || !Number.isInteger(jm) || !Number.isInteger(jd)) return null;
  if (!isValidJalaaliDate(jy, jm, jd)) return null;
  const { gy, gm, gd } = toGregorian(jy, jm, jd);
  return `${gy}-${pad2(gm)}-${pad2(gd)}`;
}

/** Jalali year of an ISO date, or null when the input is invalid. */
export function jalaliYear(value: string): number | null {
  return toJalaliParts(value)?.jy ?? null;
}

/** Today's Jalali components in the local calendar. */
export function todayJalaliParts(date: Date = new Date()): Pick<JalaliParts, 'jy' | 'jm' | 'jd'> {
  const { jy, jm, jd } = toJalaali(date.getFullYear(), date.getMonth() + 1, date.getDate());
  return { jy, jm, jd };
}

export interface FormatJalaliOptions {
  /** Append the Jalali year, e.g. `Sat, 29 Esfand 1405`. */
  withYear?: boolean;
}

/** Format an ISO date as `Sat, 13 Azar` (all English). */
export function formatJalaliDate(value: string, options: FormatJalaliOptions = {}): string {
  const parts = toJalaliParts(value);
  if (!parts) return '';
  const month = JALALI_MONTHS[parts.jm - 1] ?? '';
  const base = `${WEEKDAY_ABBR[parts.weekday]}, ${parts.jd} ${month}`;
  return options.withYear ? `${base} ${parts.jy}` : base;
}

/**
 * Compact display-only tick for a chart column, e.g. `13 Azar`. The full
 * range label stays in `formatJalaliWeekLabel` for tooltips and screen readers.
 */
export function formatJalaliWeekTick(startIso: string): string {
  const parts = toJalaliParts(startIso);
  if (!parts) return '';
  return `${parts.jd} ${JALALI_MONTHS[parts.jm - 1] ?? ''}`;
}

/**
 * Week label for a Saturday–Friday range. The Jalali year is shown only when
 * the range crosses a Nowruz boundary, to avoid ambiguous year-less labels.
 * Keeps the `' – '` separator consumed by WeeklyBars.
 */
export function formatJalaliWeekLabel(startIso: string, endIso: string): string {
  const withYear = jalaliYear(startIso) !== jalaliYear(endIso);
  return `${formatJalaliDate(startIso, { withYear })} – ${formatJalaliDate(endIso, { withYear })}`;
}

/** Calendar grid metadata for a Jalali month. */
export function jalaliMonthGrid(jy: number, jm: number): { leading: number; days: number } {
  const first = fromJalaliParts(jy, jm, 1);
  const gregorian = first ? parseGregorianIso(first) : null;
  const leading = gregorian
    ? (new Date(gregorian.gy, gregorian.gm - 1, gregorian.gd).getDay() + 1) % 7
    : 0;
  return { leading, days: jalaaliMonthLength(jy, jm) };
}

/** Move a Jalali (year, month) by a whole number of months. */
export function shiftJalaliMonth(jy: number, jm: number, delta: number): { jy: number; jm: number } {
  const index = jy * 12 + (jm - 1) + delta;
  return { jy: Math.floor(index / 12), jm: ((index % 12) + 12) % 12 + 1 };
}
