/**
 * Version-1 Weekly Planner JSON contract.
 *
 * Everything here is pure and client-side. Imported JSON is untrusted text:
 * it is parsed, strictly validated, sanitised and only then shown in a preview.
 * No imported value is ever written to the profile or to the Activity Log.
 */

import { SKILLS, type Skill } from './constants';
import { endOfWeek, fromLocalDateString, startOfWeek, toLocalDateString } from './dates';
import { parseGregorianIso } from './jalali';
import type { PlannedSession } from '../types/database';

export const SUPPORTED_SCHEMA_VERSION = 1;
export const MAX_TITLE_LENGTH = 200;
export const MAX_SESSION_MINUTES = 480;
export const MAX_WEEKLY_TARGET_MINUTES = 10080;

export interface ImportedSession {
  skill: Skill;
  title: string;
  duration_minutes: number;
  planned_date: string;
}

export interface ImportedWeek {
  start_date: string;
  end_date: string;
}

export interface ImportedPlan {
  schema_version: 1;
  target_week: ImportedWeek;
  weekly_target_minutes: number;
  sessions: ImportedSession[];
}

export interface ParseResult {
  ok: boolean;
  plan?: ImportedPlan;
  errors: string[];
  warnings: string[];
}

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isIsoDate(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && parseGregorianIso(value) !== null;
}

function unknownKeys(value: JsonRecord, allowed: readonly string[]): string[] {
  return Object.keys(value).filter((key) => !allowed.includes(key));
}

function weekProblems(start: string, end: string): string[] {
  const problems: string[] = [];
  const startDate = fromLocalDateString(start);
  if (toLocalDateString(startOfWeek(startDate)) !== start) {
    problems.push('target_week.start_date must be a Saturday (Saturday–Friday weeks).');
  }
  if (toLocalDateString(endOfWeek(startDate)) !== end) {
    problems.push('target_week.end_date must be the Friday of the same week as start_date.');
  }
  return problems;
}

interface SessionCheck {
  value?: ImportedSession;
  errors: string[];
  warnings: string[];
}

export function validateSessionFields(
  session: unknown,
  week: ImportedWeek,
  path: string,
): SessionCheck {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!isRecord(session)) {
    return { errors: [`${path} must be an object.`], warnings };
  }

  const extra = unknownKeys(session, ['skill', 'title', 'duration_minutes', 'planned_date']);
  if (extra.length > 0) {
    warnings.push(`${path}: unknown field(s) ignored: ${extra.join(', ')}.`);
  }

  if (session.skill === undefined || session.skill === null) {
    errors.push(`${path}.skill is required.`);
  } else if (typeof session.skill !== 'string' || !SKILLS.includes(session.skill as Skill)) {
    errors.push(`${path}.skill must be one of: ${SKILLS.join(', ')}.`);
  }

  if (typeof session.title !== 'string' || session.title.trim().length === 0) {
    errors.push(`${path}.title must be a non-empty session title.`);
  } else if (session.title.trim().length > MAX_TITLE_LENGTH) {
    errors.push(`${path}.title must be ${MAX_TITLE_LENGTH} characters or fewer.`);
  }

  if (typeof session.duration_minutes !== 'number' || !Number.isInteger(session.duration_minutes)) {
    errors.push(`${path}.duration_minutes must be a whole number of minutes.`);
  } else if (session.duration_minutes < 1 || session.duration_minutes > MAX_SESSION_MINUTES) {
    errors.push(`${path}.duration_minutes must be between 1 and ${MAX_SESSION_MINUTES}.`);
  }

  if (!isIsoDate(session.planned_date)) {
    errors.push(`${path}.planned_date must be a valid Gregorian YYYY-MM-DD date.`);
  } else if (session.planned_date < week.start_date || session.planned_date > week.end_date) {
    errors.push(`${path}.planned_date must fall inside the target week (${week.start_date} to ${week.end_date}).`);
  }

  if (errors.length > 0) return { errors, warnings };

  return {
    value: {
      skill: session.skill as Skill,
      title: (session.title as string).trim(),
      duration_minutes: session.duration_minutes as number,
      planned_date: session.planned_date as string,
    },
    errors,
    warnings,
  };
}

export function parseImportedPlan(raw: string, fallbackWeeklyTargetMinutes: number): ParseResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {
      ok: false,
      errors: ['This is not valid JSON. Check for missing quotes, commas or brackets.'],
      warnings,
    };
  }

  if (!isRecord(parsed)) {
    return { ok: false, errors: ['The plan must be a single JSON object.'], warnings };
  }

  const extraRoot = unknownKeys(parsed, ['schema_version', 'target_week', 'weekly_target_minutes', 'sessions']);
  if (extraRoot.length > 0) {
    warnings.push(`Unknown top-level field(s) ignored: ${extraRoot.join(', ')}.`);
  }

  if (parsed.schema_version === undefined || parsed.schema_version === null) {
    errors.push('schema_version is required.');
  } else if (parsed.schema_version !== SUPPORTED_SCHEMA_VERSION) {
    errors.push(
      `Unsupported schema version ${JSON.stringify(parsed.schema_version)}. This app supports version ${SUPPORTED_SCHEMA_VERSION} only.`,
    );
  }

  let week: ImportedWeek | undefined;
  if (!isRecord(parsed.target_week)) {
    errors.push('target_week is required and must be an object with start_date and end_date.');
  } else {
    const extraWeek = unknownKeys(parsed.target_week, ['start_date', 'end_date']);
    if (extraWeek.length > 0) {
      warnings.push(`target_week: unknown field(s) ignored: ${extraWeek.join(', ')}.`);
    }
    if (!isIsoDate(parsed.target_week.start_date)) {
      errors.push('target_week.start_date must be a valid Gregorian YYYY-MM-DD date.');
    }
    if (!isIsoDate(parsed.target_week.end_date)) {
      errors.push('target_week.end_date must be a valid Gregorian YYYY-MM-DD date.');
    }
    if (isIsoDate(parsed.target_week.start_date) && isIsoDate(parsed.target_week.end_date)) {
      const problems = weekProblems(parsed.target_week.start_date, parsed.target_week.end_date);
      errors.push(...problems);
      if (problems.length === 0) {
        week = {
          start_date: parsed.target_week.start_date,
          end_date: parsed.target_week.end_date,
        };
      }
    }
  }

  let weeklyTarget = fallbackWeeklyTargetMinutes;
  if (parsed.weekly_target_minutes === undefined || parsed.weekly_target_minutes === null) {
    warnings.push(
      `No weekly_target_minutes provided; your saved target (${fallbackWeeklyTargetMinutes} min) will be used for planning.`,
    );
  } else if (
    typeof parsed.weekly_target_minutes !== 'number' ||
    !Number.isInteger(parsed.weekly_target_minutes) ||
    parsed.weekly_target_minutes < 1 ||
    parsed.weekly_target_minutes > MAX_WEEKLY_TARGET_MINUTES
  ) {
    errors.push(
      `weekly_target_minutes must be a whole number between 1 and ${MAX_WEEKLY_TARGET_MINUTES}.`,
    );
  } else {
    weeklyTarget = parsed.weekly_target_minutes;
  }

  const sessions: ImportedSession[] = [];
  if (!Array.isArray(parsed.sessions)) {
    errors.push('sessions is required and must be a non-empty array.');
  } else if (parsed.sessions.length === 0) {
    errors.push('sessions must contain at least one session.');
  } else if (week) {
    parsed.sessions.forEach((candidate, index) => {
      const result = validateSessionFields(candidate, week, `sessions[${index}]`);
      errors.push(...result.errors);
      warnings.push(...result.warnings);
      if (result.value) sessions.push(result.value);
    });
  }

  if (errors.length > 0 || !week) return { ok: false, errors, warnings };

  const plan: ImportedPlan = {
    schema_version: SUPPORTED_SCHEMA_VERSION,
    target_week: week,
    weekly_target_minutes: weeklyTarget,
    sessions,
  };

  const duplicates = findInternalDuplicateIndexes(sessions);
  for (const index of duplicates) {
    warnings.push(
      `sessions[${index}] repeats sessions[${sessions.findIndex((item) => sessionSignature(item) === sessionSignature(sessions[index]))}]; it will be skipped unless you edit it.`,
    );
  }

  return { ok: true, plan, errors, warnings };
}

export function sessionSignature(session: ImportedSession): string {
  return JSON.stringify([
    session.skill,
    session.title.trim().toLowerCase(),
    session.duration_minutes,
    session.planned_date,
  ]);
}

export function findInternalDuplicateIndexes(sessions: readonly ImportedSession[]): number[] {
  const seen = new Map<string, number>();
  const duplicates: number[] = [];
  sessions.forEach((session, index) => {
    const signature = sessionSignature(session);
    const first = seen.get(signature);
    if (first === undefined) seen.set(signature, index);
    else duplicates.push(index);
  });
  return duplicates;
}

export interface ImportSelection {
  toAdd: ImportedSession[];
  skippedInternalIndexes: number[];
  skippedExistingIndexes: number[];
}

/**
 * Compute exactly what an import would insert. Nothing is deleted, replaced,
 * updated or marked complete by this function.
 */
export function selectImportableSessions(
  existing: readonly PlannedSession[],
  imported: readonly ImportedSession[],
  week: ImportedWeek,
  userId: string,
): ImportSelection {
  const existingInWeek = existing.filter(
    (session) =>
      session.user_id === userId &&
      session.planned_date !== null &&
      session.planned_date >= week.start_date &&
      session.planned_date <= week.end_date,
  );
  const existingSignatures = new Set(
    existingInWeek.map((session) =>
      JSON.stringify([
        session.skill,
        session.title.trim().toLowerCase(),
        session.duration_minutes,
        session.planned_date,
      ]),
    ),
  );

  const internalDuplicates = new Set(findInternalDuplicateIndexes(imported));
  const seenNew = new Set<string>();
  const toAdd: ImportedSession[] = [];
  const skippedInternalIndexes: number[] = [];
  const skippedExistingIndexes: number[] = [];

  imported.forEach((session, index) => {
    const signature = sessionSignature(session);
    if (internalDuplicates.has(index)) {
      skippedInternalIndexes.push(index);
      return;
    }
    if (existingSignatures.has(signature) || seenNew.has(signature)) {
      skippedExistingIndexes.push(index);
      return;
    }
    seenNew.add(signature);
    toAdd.push(session);
  });

  return { toAdd, skippedInternalIndexes, skippedExistingIndexes };
}

/** Changes whenever the input, edited sessions or target week changes. */
export function importFingerprint(
  raw: string,
  sessions: readonly ImportedSession[],
  week: ImportedWeek,
): string {
  return JSON.stringify([raw.trim(), sessions.map(sessionSignature), week.start_date, week.end_date]);
}
