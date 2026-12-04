/**
 * All week boundaries use local calendar dates. activity_date is stored as a
 * `date`, so no UTC conversion is involved anywhere in the progress maths.
 * Weeks run Saturday–Friday. Jalali conversion is presentation-only; see
 * src/lib/jalali.ts.
 */

import { formatJalaliDate, formatJalaliWeekLabel } from './jalali';

export interface DateRange {
  start: string; // YYYY-MM-DD (Gregorian)
  end: string; // YYYY-MM-DD (Gregorian)
  label: string; // Jalali, English text
}

/** Local YYYY-MM-DD (never toISOString(), which converts to UTC). */
export function toLocalDateString(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** Parse a YYYY-MM-DD string as a local date, not a UTC instant. */
export function fromLocalDateString(value: string): Date {
  const [year, month, day] = value.split('-').map(Number);
  return new Date(year, month - 1, day);
}

function addDays(date: Date, days: number): Date {
  const copy = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  copy.setDate(copy.getDate() + days);
  return copy;
}

/** Saturday of the week containing `date`, at local midnight. */
export function startOfWeek(date: Date = new Date()): Date {
  const day = date.getDay(); // 0 = Sunday … 6 = Saturday
  return addDays(date, -((day + 1) % 7));
}

/** Friday of the week containing `date`, at local midnight. */
export function endOfWeek(date: Date = new Date()): Date {
  return addDays(startOfWeek(date), 6);
}

export function weekRange(date: Date = new Date()): DateRange {
  const start = toLocalDateString(startOfWeek(date));
  const end = toLocalDateString(endOfWeek(date));
  return {
    start,
    end,
    label: formatJalaliWeekLabel(start, end),
  };
}

/** Shift a week range by a whole number of weeks (negative = past). */
export function shiftWeek(range: DateRange, weeks: number): DateRange {
  const start = addDays(fromLocalDateString(range.start), weeks * 7);
  const end = addDays(start, 6);
  const startIso = toLocalDateString(start);
  const endIso = toLocalDateString(end);
  return {
    start: startIso,
    end: endIso,
    label: formatJalaliWeekLabel(startIso, endIso),
  };
}

/** `count` consecutive week ranges, oldest first, ending with the current week. */
export function lastNWeeks(count: number, date: Date = new Date()): DateRange[] {
  const current = weekRange(date);
  const weeks: DateRange[] = [];
  for (let offset = count - 1; offset >= 0; offset -= 1) {
    weeks.push(offset === 0 ? current : shiftWeek(current, -offset));
  }
  return weeks;
}

/**
 * `count` consecutive completed week ranges, oldest first, ending with the
 * week before the current one. Unlike `lastNWeeks`, this never includes the
 * current (incomplete) week — use it for "previous N weeks" history windows.
 */
export function previousNWeeks(count: number, date: Date = new Date()): DateRange[] {
  const current = weekRange(date);
  const weeks: DateRange[] = [];
  for (let offset = count; offset >= 1; offset -= 1) {
    weeks.push(shiftWeek(current, -offset));
  }
  return weeks;
}

/** Jalali date in English, e.g. `Sat, 13 Azar`. */
export function formatActivityDate(value: string): string {
  return formatJalaliDate(value);
}

/** Label for a My Plan date group; Today/Tomorrow stay Gregorian ISO keys. */
export function planDateGroupLabel(key: string, today: string, tomorrow: string): string {
  if (key === 'none') return 'No date';
  if (key === today) return 'Today';
  if (key === tomorrow) return 'Tomorrow';
  return formatActivityDate(key);
}

/** Local date and time for timestamps returned by the database. */
export function formatDateTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const time = new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(date);
  return `${formatJalaliDate(toLocalDateString(date))}, ${time}`;
}

export function formatDuration(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}
