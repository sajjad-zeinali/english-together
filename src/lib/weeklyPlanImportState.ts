/**
 * UI state for the Weekly Planner JSON importer.
 *
 * The importer is only allowed to return to its empty state after Supabase has
 * confirmed the planned-session insert. Validation errors, cancellation and
 * failed inserts must leave the user's JSON and preview untouched.
 */

import type { ImportedSession, ImportedWeek, ParseResult } from './weeklyPlanJson';

export interface ImportUiState {
  raw: string;
  fileName: string | null;
  fileError: string | null;
  result: ParseResult | null;
  draft: ImportedSession[];
  week: ImportedWeek | null;
  importedTarget: number | null;
  confirmOpen: boolean;
  busy: boolean;
  lastFingerprint: string | null;
}

export function initialImportState(): ImportUiState {
  return {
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
  };
}

export type ImportOutcome = 'success' | 'preserved';

/**
 * `success` is the only outcome that clears the importer. Every other path
 * returns the exact same state so a failed or cancelled import cannot lose the
 * pasted JSON, the parsed preview or the duplicate-detection results.
 */
export function nextImportState(current: ImportUiState, outcome: ImportOutcome): ImportUiState {
  return outcome === 'success' ? initialImportState() : current;
}

/** Success toast text, including skipped duplicates when there are any. */
export function formatImportSuccessMessage(added: number, skipped: number): string {
  const parts = [`${added} new ${added === 1 ? 'session' : 'sessions'} imported`];
  if (skipped > 0) {
    parts.push(`${skipped} ${skipped === 1 ? 'duplicate was' : 'duplicates were'} skipped`);
  }
  return `${parts.join(' · ')}.`;
}
