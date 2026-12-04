import { describe, expect, it } from 'vitest';
import {
  findInternalDuplicateIndexes,
  importFingerprint,
  parseImportedPlan,
  selectImportableSessions,
  sessionSignature,
  type ImportedSession,
} from './weeklyPlanJson';
import type { PlannedSession } from '../types/database';

const USER = '11111111-1111-1111-1111-111111111111';
const PARTNER = '22222222-2222-2222-2222-222222222222';
const WEEK = { start_date: '2026-12-05', end_date: '2026-12-11' };

const VALID = `{
  "schema_version": 1,
  "target_week": { "start_date": "2026-12-05", "end_date": "2026-12-11" },
  "weekly_target_minutes": 270,
  "sessions": [
    { "skill": "reading", "title": "Read two short articles about daily routines", "duration_minutes": 45, "planned_date": "2026-12-05" },
    { "skill": "listening", "title": "Listen to a podcast episode and summarize its main ideas", "duration_minutes": 45, "planned_date": "2026-12-07" }
  ]
}`;

function session(overrides: Partial<ImportedSession> = {}): ImportedSession {
  return {
    skill: 'reading',
    title: 'Read an article',
    duration_minutes: 30,
    planned_date: '2026-12-05',
    ...overrides,
  };
}

function planned(title: string, user_id = USER, logged = false): PlannedSession {
  return {
    id: `${title}-${user_id}`,
    user_id,
    skill: 'reading',
    title,
    duration_minutes: 30,
    planned_date: '2026-12-05',
    completed: logged,
    logged_at: logged ? '2026-12-05T10:00:00Z' : null,
    created_at: '2026-12-01T10:00:00Z',
  };
}

describe('Weekly Planner JSON validation', () => {
  it('accepts the version-1 example and sanitises titles', () => {
    const result = parseImportedPlan(VALID, 270);
    expect(result.ok).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.plan).toEqual({
      schema_version: 1,
      target_week: WEEK,
      weekly_target_minutes: 270,
      sessions: [
        session({ title: 'Read two short articles about daily routines', duration_minutes: 45 }),
        session({
          skill: 'listening',
          title: 'Listen to a podcast episode and summarize its main ideas',
          duration_minutes: 45,
          planned_date: '2026-12-07',
        }),
      ],
    });
  });

  it('rejects malformed JSON and non-object roots', () => {
    expect(parseImportedPlan('{ broken', 270).errors[0]).toContain('not valid JSON');
    expect(parseImportedPlan('[]', 270).errors[0]).toContain('single JSON object');
  });

  it('rejects unsupported or missing schema versions', () => {
    const unsupported = parseImportedPlan(VALID.replace('"schema_version": 1', '"schema_version": 2'), 270);
    expect(unsupported.ok).toBe(false);
    expect(unsupported.errors.join(' ')).toContain('Unsupported schema version 2');
    expect(parseImportedPlan(VALID.replace('"schema_version": 1,', ''), 270).errors.join(' ')).toContain(
      'schema_version is required',
    );
  });

  it('requires target_week and sessions', () => {
    const noWeek = parseImportedPlan(VALID.replace(/"target_week":[^}]+},/, ''), 270);
    expect(noWeek.errors.join(' ')).toContain('target_week is required');
    const noSessions = parseImportedPlan(VALID.replace(/"sessions":[\s\S]+\n\}/, '"sessions": []\n}'), 270);
    expect(noSessions.errors.join(' ')).toContain('at least one session');
  });

  it('validates Saturday–Friday week dates', () => {
    const sundayStart = parseImportedPlan(
      VALID.replace('"start_date": "2026-12-05"', '"start_date": "2026-12-06"'),
      270,
    );
    expect(sundayStart.errors.join(' ')).toContain('start_date must be a Saturday');
    const wrongEnd = parseImportedPlan(
      VALID.replace('"end_date": "2026-12-11"', '"end_date": "2026-12-10"'),
      270,
    );
    expect(wrongEnd.errors.join(' ')).toContain('end_date must be the Friday');
    const impossible = parseImportedPlan(
      VALID.replace('"start_date": "2026-12-05"', '"start_date": "2026-02-30"'),
      270,
    );
    expect(impossible.errors.join(' ')).toContain('valid Gregorian');
  });

  it('rejects invalid skills, durations, titles and out-of-week dates', () => {
    const bad = VALID
      .replace('"skill": "reading"', '"skill": "French"')
      .replace('"duration_minutes": 45', '"duration_minutes": -5')
      .replace('"title": "Read two short articles about daily routines"', '"title": "   "')
      .replace('"planned_date": "2026-12-05"', '"planned_date": "2026-12-12"');
    const result = parseImportedPlan(bad, 270);
    expect(result.ok).toBe(false);
    const text = result.errors.join(' ');
    expect(text).toContain('skill must be one of');
    expect(text).toContain('duration_minutes must be between');
    expect(text).toContain('title must be a non-empty');
    expect(text).toContain('must fall inside the target week');
  });

  it('rejects invalid weekly targets and warns when the field is absent', () => {
    const invalid = parseImportedPlan(VALID.replace('"weekly_target_minutes": 270', '"weekly_target_minutes": 0'), 270);
    expect(invalid.errors.join(' ')).toContain('weekly_target_minutes must be a whole number');
    const missing = parseImportedPlan(VALID.replace('"weekly_target_minutes": 270,', ''), 120);
    expect(missing.ok).toBe(true);
    expect(missing.plan?.weekly_target_minutes).toBe(120);
    expect(missing.warnings.join(' ')).toContain('saved target (120 min)');
  });

  it('surfaces unknown properties as warnings', () => {
    const raw = VALID
      .replace('"schema_version": 1,', '"schema_version": 1, "ai_notes": "ignore me",')
      .replace('"skill": "reading"', '"skill": "reading", "completed": true');
    const result = parseImportedPlan(raw, 270);
    expect(result.ok).toBe(true);
    expect(result.warnings.join(' ')).toContain('ai_notes');
    expect(result.warnings.join(' ')).toContain('completed');
    expect(result.plan?.sessions[0]).not.toHaveProperty('completed');
  });

  it('detects duplicate sessions inside the imported JSON', () => {
    const raw = VALID.replace(
      /\{\s*"skill": "listening"[^\n]+/,
      '{ "skill": "reading", "title": "Read two short articles about daily routines", "duration_minutes": 45, "planned_date": "2026-12-05" }',
    );
    const result = parseImportedPlan(raw, 270);
    expect(result.ok).toBe(true);
    expect(findInternalDuplicateIndexes(result.plan!.sessions)).toEqual([1]);
    expect(result.warnings.join(' ')).toContain('will be skipped unless you edit it');
  });
});

describe('Import selection (additive only)', () => {
  it('skips exact content duplicates against existing sessions, including case and whitespace', () => {
    const imported = [
      session({ title: '  read AN ARTICLE  ' }), // matches existing below
      session({ title: 'Write a summary', skill: 'writing', planned_date: '2026-12-07' }),
    ];
    const existing = [planned('Read an article'), planned('Old session')];
    const result = selectImportableSessions(existing, imported, WEEK, USER);
    expect(result.toAdd).toEqual([imported[1]]);
    expect(result.skippedExistingIndexes).toEqual([0]);
    expect(result.skippedInternalIndexes).toEqual([]);
  });

  it('preserves every existing session, including logged ones, and never claims ownership', () => {
    const existing = [planned('Read an article'), planned('Logged session', USER, true), planned('Partner session', PARTNER)];
    const before = structuredClone(existing);
    const result = selectImportableSessions(existing, [session({ title: 'Brand new' })], WEEK, USER);
    expect(result.toAdd).toHaveLength(1);
    expect(existing).toEqual(before);
    expect(result.toAdd[0]).not.toHaveProperty('user_id');
    expect(result.toAdd[0]).not.toHaveProperty('completed');
    expect(result.toAdd[0]).not.toHaveProperty('logged_at');
  });

  it('skips internal duplicates before checking existing sessions', () => {
    const imported = [session(), session(), session({ title: 'Different title' })];
    const result = selectImportableSessions([], imported, WEEK, USER);
    expect(result.skippedInternalIndexes).toEqual([1]);
    expect(result.toAdd).toEqual([imported[0], imported[2]]);
  });

  it('uses stable signatures and a fingerprint that changes with edits', () => {
    expect(sessionSignature(session({ title: ' Read AN ARTICLE ' }))).toBe(sessionSignature(session()));
    const first = importFingerprint(VALID, [session()], WEEK);
    expect(importFingerprint(VALID, [session()], WEEK)).toBe(first);
    expect(importFingerprint(`${VALID} `, [session()], WEEK)).toBe(first);
    expect(importFingerprint(VALID, [session({ duration_minutes: 45 })], WEEK)).not.toBe(first);
    expect(importFingerprint(VALID, [session()], { start_date: '2026-12-12', end_date: '2026-12-18' })).not.toBe(first);
  });
});
