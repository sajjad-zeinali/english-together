/**
 * All week boundaries use local calendar dates. activity_date is stored as a
 * `date`, so no UTC conversion is involved anywhere in the progress maths.
 */

export interface DateRange {
  start: string; // YYYY-MM-DD
  end: string; // YYYY-MM-DD
  label: string;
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

/** Monday of the week containing `date`, at local midnight. */
export function startOfWeek(date: Date = new Date()): Date {
  const day = date.getDay(); // 0 = Sunday
  return addDays(date, day === 0 ? -6 : 1 - day);
}

/** Sunday of the week containing `date`, at local midnight. */
export function endOfWeek(date: Date = new Date()): Date {
  return addDays(startOfWeek(date), 6);
}

function shortDate(date: Date): string {
  return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(date);
}

export function weekRange(date: Date = new Date()): DateRange {
  const monday = startOfWeek(date);
  const sunday = endOfWeek(date);
  return {
    start: toLocalDateString(monday),
    end: toLocalDateString(sunday),
    label: `${shortDate(monday)} – ${shortDate(sunday)}`,
  };
}

/** Shift a week range by a whole number of weeks (negative = past). */
export function shiftWeek(range: DateRange, weeks: number): DateRange {
  const monday = addDays(fromLocalDateString(range.start), weeks * 7);
  const sunday = addDays(monday, 6);
  return {
    start: toLocalDateString(monday),
    end: toLocalDateString(sunday),
    label: `${shortDate(monday)} – ${shortDate(sunday)}`,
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

export function formatActivityDate(value: string): string {
  return shortDate(fromLocalDateString(value));
}

/** Local date and time for timestamps returned by the database. */
export function formatDateTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}

export function formatDuration(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}
