import { describe, expect, it } from 'vitest';
import {
  formatImportSuccessMessage,
  initialImportState,
  nextImportState,
  type ImportUiState,
} from './weeklyPlanImportState';
import { parseImportedPlan } from './weeklyPlanJson';

const VALID = `{
  "schema_version": 1,
  "target_week": { "start_date": "2026-12-12", "end_date": "2026-12-18" },
  "weekly_target_minutes": 270,
  "sessions": [
    { "skill": "reading", "title": "Read an article", "duration_minutes": 30, "planned_date": "2026-12-12" }
  ]
}`;

function populatedState(): ImportUiState {
  const parsed = parseImportedPlan(VALID, 270);
  if (!parsed.ok || !parsed.plan) throw new Error('fixture must be valid');
  return {
    raw: VALID,
    fileName: 'plan.json',
    fileError: null,
    result: parsed,
    draft: parsed.plan.sessions,
    week: parsed.plan.target_week,
    importedTarget: parsed.plan.weekly_target_minutes,
    confirmOpen: true,
    busy: true,
    lastFingerprint: 'previous-import',
  };
}

describe('Weekly Planner importer reset', () => {
  it('starts in a completely empty state', () => {
    expect(initialImportState()).toEqual({
      raw: '',
      fileName: null,
      fileError: null,
      result: null,
      draft: [],
      week: null,
      importedTarget: null,
      confirmOpen: false,
      busy: false,
      lastFingerprint: null,
    });
  });

  it('clears JSON, file name, validation, preview, duplicates and fingerprint after success', () => {
    const before = populatedState();
    const after = nextImportState(before, 'success');
    expect(after).toEqual(initialImportState());
    expect(after).not.toBe(before);
    expect(after.draft).not.toBe(before.draft);
    expect(after.raw).toBe('');
    expect(after.fileName).toBeNull();
    expect(after.result).toBeNull();
    expect(after.week).toBeNull();
    expect(after.lastFingerprint).toBeNull();
  });

  it('preserves the exact state for validation errors, cancellation and failed inserts', () => {
    const before = populatedState();
    for (const outcome of ['preserved'] as const) {
      const after = nextImportState(before, outcome);
      expect(after).toBe(before);
      expect(after.raw).toBe(VALID);
      expect(after.result).toBe(before.result);
      expect(after.draft).toBe(before.draft);
      expect(after.week).toBe(before.week);
      expect(after.lastFingerprint).toBe('previous-import');
    }
  });

  it('only resets on confirmed success, not on earlier partial steps', () => {
    let state = initialImportState();
    const reviewed = populatedState();

    // Validation populated the importer.
    state = reviewed;
    // A failed insert and a cancelled confirmation leave it untouched.
    state = nextImportState(state, 'preserved');
    state = nextImportState(state, 'preserved');
    expect(state).toBe(reviewed);

    // Confirmed success returns it to the initial empty state.
    state = nextImportState(state, 'success');
    expect(state).toEqual(initialImportState());
  });

  it('keeps imported and skipped counts in the success toast', () => {
    expect(formatImportSuccessMessage(2, 0)).toBe('2 new sessions imported.');
    expect(formatImportSuccessMessage(1, 1)).toBe('1 new session imported · 1 duplicate was skipped.');
    expect(formatImportSuccessMessage(3, 2)).toBe('3 new sessions imported · 2 duplicates were skipped.');
  });

  it('does not own weekly target or activity-window state', () => {
    const keys = Object.keys(initialImportState());
    expect(keys).not.toContain('weeklyTargetMinutes');
    expect(keys).not.toContain('windowWeeks');
    expect(keys).not.toContain('prompt');
  });
});
