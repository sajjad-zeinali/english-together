/**
 * Pure Study Room logic: status derivation, authoritative timer maths and the
 * single activity insert shape. Kept free of Supabase imports so it is unit
 * testable with the repository's existing Vitest setup.
 *
 * The database owns every timestamp and the final duration. Nothing here is
 * authoritative — these helpers only render and prepare RPC arguments.
 */

import type { ActivityInsert, PlannedSession, StudySession } from '../types/database';
import { SKILLS, type Skill } from './constants';
import { toLocalDateString } from './dates';

export const STUDY_HISTORY_LIMIT = 10;

/** One Realtime channel per workspace, plus a fallback poll while the page is open. */
export const STUDY_CHANNEL_PREFIX = 'study-room:';
export const STUDY_POLL_INTERVAL_MS = 30_000;

export function studyChannelName(workspaceId: string): string {
  return `${STUDY_CHANNEL_PREFIX}${workspaceId}`;
}

/** Kept on the subscription: RLS is the security boundary, this limits noise. */
export function studySessionChangeFilter(workspaceId: string): string {
  return `workspace_id=eq.${workspaceId}`;
}

export const STUDY_RPC = {
  start: 'study_session_start',
  pause: 'study_session_pause',
  resume: 'study_session_resume',
  stop: 'study_session_stop',
  recover: 'study_session_recover',
  save: 'study_session_save',
  cancel: 'study_session_cancel',
  serverNow: 'study_server_now',
} as const;

export type MemberStudyStatus =
  | 'studying'
  | 'paused'
  | 'online'
  | 'offline-session-running'
  | 'offline-session-paused'
  | 'offline';

export const STUDY_STATUS_LABELS: Record<MemberStudyStatus, string> = {
  studying: 'Studying',
  paused: 'Paused',
  online: 'Online',
  'offline-session-running': 'Offline — Session Running',
  'offline-session-paused': 'Offline — Session Paused',
  offline: 'Offline',
};

/**
 * Presence answers only "is connected?"; the session row answers the rest.
 * `isPaused` is display-only and never affects elapsed-time calculations.
 */
export function memberStatus(
  isOnline: boolean,
  hasActiveSession: boolean,
  isPaused = false,
): MemberStudyStatus {
  if (hasActiveSession) {
    if (isPaused) return isOnline ? 'paused' : 'offline-session-paused';
    return isOnline ? 'studying' : 'offline-session-running';
  }
  return isOnline ? 'online' : 'offline';
}

export type StudySessionPhase = 'idle' | 'active' | 'paused' | 'pending-save' | 'saved';

export function sessionPhase(session: StudySession | null): StudySessionPhase {
  if (!session) return 'idle';
  if (session.ended_at === null) return session.paused_at === null ? 'active' : 'paused';
  return session.saved_at === null ? 'pending-save' : 'saved';
}

/**
 * A plan-linked session always requires an explicit Yes/No completion choice.
 * The durable link on the session row is authoritative: a missing or failed
 * plan-details lookup must never silently turn into "No". The save RPC still
 * validates the link and the plan itself on the server.
 */
export function needsCompletionDecision(session: StudySession): boolean {
  return session.planned_session_id !== null;
}

export type LinkedPlanNoticeKind = 'plan' | 'free' | 'unavailable' | 'error';

/** Plain-text pieces for the Study Room link banner; the title stays separate. */
export interface LinkedPlanNotice {
  kind: LinkedPlanNoticeKind;
  lead: string;
  title?: string;
  detail?: string;
}

/**
 * Phase-aware, display-only description of the current session's plan link.
 * It never affects the durable link or the mandatory Yes/No decision.
 */
export function linkedPlanNotice(input: {
  hasPlanLink: boolean;
  phase: StudySessionPhase | 'idle';
  plan: PlannedSession | null;
  loading?: boolean;
  lookupError?: boolean;
}): LinkedPlanNotice | null {
  if (input.loading) return null;
  if (!input.hasPlanLink) {
    return input.phase === 'idle' || input.phase === 'saved'
      ? null
      : { kind: 'free', lead: 'Free study', detail: 'No planned session linked.' };
  }
  if (input.lookupError) {
    return {
      kind: 'error',
      lead: 'Linked plan details could not be loaded. You can still save and choose Yes or No.',
    };
  }
  if (!input.plan) {
    return {
      kind: 'unavailable',
      lead: 'The linked plan was removed. Saving will continue without it.',
    };
  }

  const detail = `Target ${input.plan.duration_minutes} min`;
  if (input.phase === 'active') {
    return { kind: 'plan', lead: 'Studying from plan:', title: input.plan.title, detail };
  }
  if (input.phase === 'paused') {
    return { kind: 'plan', lead: 'Paused session from plan:', title: input.plan.title, detail };
  }
  if (input.phase === 'pending-save') {
    return {
      kind: 'plan',
      lead: 'Session from plan:',
      title: input.plan.title,
      detail: `${detail} · awaiting save`,
    };
  }
  return null;
}

/** True only for an unresolved, explicitly paused session. */
export function isPaused(session: StudySession | null): boolean {
  return sessionPhase(session) === 'paused';
}

/**
 * Map an authoritative recovery row to the two UI states. Callers must apply
 * the generation guard BEFORE using this: a successful recovery with no row
 * means the session was discarded elsewhere, so BOTH states are cleared. No
 * local pending-save row is kept here — a stale response is never authoritative.
 */
export function recoveryStateFromRow(row: StudySession | null): {
  active: StudySession | null;
  pending: StudySession | null;
} {
  if (!row) return { active: null, pending: null };
  const phase = sessionPhase(row);
  return {
    // A paused session is still an unresolved active session: it must be
    // restored into the timer, but must not silently resume.
    active: phase === 'active' || phase === 'paused' ? row : null,
    pending: phase === 'pending-save' ? row : null,
  };
}

/** Only unresolved sessions can be discarded; saved history is never cancelled. */
export function isCancellable(session: StudySession | null): boolean {
  const phase = sessionPhase(session);
  return phase === 'active' || phase === 'paused' || phase === 'pending-save';
}

/** Active sessions take precedence over a stopped-but-unsaved one. */
export function cancelTarget(
  active: StudySession | null,
  pending: StudySession | null,
): StudySession | null {
  if (isCancellable(active)) return active;
  if (isCancellable(pending)) return pending;
  return null;
}

/**
 * Recovery returns an active session first, otherwise a completed but unsaved
 * session. A saved session is history, not something to resume.
 */
export function pickRecoverySession(session: StudySession | null): StudySession | null {
  const phase = sessionPhase(session);
  return phase === 'active' || phase === 'paused' || phase === 'pending-save' ? session : null;
}

/**
 * A plan is selectable when it belongs to the current user and has never been
 * logged. `completed` is an independent checklist flag and is deliberately
 * ignored, as are the planned date and duration.
 */
export function isPlanSelectable(
  plan: PlannedSession,
  userId: string,
): boolean {
  return plan.user_id === userId && plan.logged_at === null;
}

/** Ownership check mirrored from the RPCs' `where user_id = auth.uid()`. */
export function canControlSession(userId: string, session: StudySession | null): boolean {
  return Boolean(session && session.user_id === userId);
}

export type StartDecision = 'create' | 'resume' | 'save-previous';

/**
 * Mirrors study_sessions_one_unresolved_per_user and study_session_start():
 * an active session is resumed idempotently, a completed-but-unsaved session
 * must be saved first, and only then may a new session be created.
 * This is a client pre-flight check; the database index is authoritative.
 */
export function startDecision(unresolved: readonly StudySession[]): StartDecision {
  if (unresolved.some((session) => session.ended_at === null)) return 'resume';
  if (unresolved.some((session) => session.saved_at === null)) return 'save-previous';
  return 'create';
}

/** Mirrors study_sessions_duration_check: NULL minutes is not a valid finish. */
export function hasFinalDuration(session: StudySession): boolean {
  return (
    session.ended_at !== null &&
    session.duration_seconds !== null &&
    session.duration_minutes !== null &&
    session.duration_minutes > 0
  );
}

/** Parse a database timestamp without ever accepting a malformed value. */
export function parsedTimestamp(value: unknown): number | null {
  if (typeof value !== 'string' || value.trim() === '') return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Elapsed time is always derived from the server timestamp. The interval only
 * supplies `nowMs`; `clockOffsetMs` optionally corrects a wrong device clock.
 * Returns null for a missing/invalid timestamp instead of a silent zero.
 */
export function elapsedMs(
  startedAt: unknown,
  nowMs: number,
  clockOffsetMs = 0,
): number | null {
  const start = parsedTimestamp(startedAt);
  if (start === null) return null;
  const offset = Number.isFinite(clockOffsetMs) ? clockOffsetMs : 0;
  return Math.max(0, nowMs + offset - start);
}

/**
 * Focused elapsed time for a pause-aware session. Banked milliseconds are
 * always included; the open segment is added only while `running_since` is
 * set. While paused the displayed value is frozen, and a refresh/recovery
 * cannot change it because both values come from the server-owned row.
 * Returns null for a missing/invalid running segment timestamp.
 */
export function focusedElapsedMs(
  session: StudySession | null,
  nowMs: number,
  clockOffsetMs = 0,
): number | null {
  if (!session) return null;
  const banked = Number.isFinite(session.accumulated_ms)
    ? Math.max(0, session.accumulated_ms)
    : 0;
  if (session.running_since === null) return banked;
  const segment = elapsedMs(session.running_since, nowMs, clockOffsetMs);
  if (segment === null) return null;
  return banked + segment;
}

/** HH:MM:SS (hours are unbounded), for the live timer only. */
export function formatElapsed(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
}

/** Matches SQL `greatest(1, ceil(extract(epoch ...)/60.0))` exactly. */
export function minutesFromDuration(seconds: number | null): number {
  return Math.max(1, Math.ceil((seconds ?? 0) / 60));
}

/**
 * The number of minutes to display for a finished session. The database
 * computes duration_minutes from the un-floored elapsed time, so it is the
 * authoritative value. Fall back to deriving from duration_seconds only for
 * legacy/incomplete rows where that value is missing or unusable.
 */
export function finalDurationMinutes(session: StudySession): number {
  const minutes = session.duration_minutes;
  if (typeof minutes === 'number' && Number.isFinite(minutes) && minutes > 0) return minutes;
  return minutesFromDuration(session.duration_seconds);
}

export interface SaveStudyValues {
  title: string;
  skill: Skill;
  activity_date: string;
  /** User-confirmed focused minutes; prefilled from the server measurement. */
  duration_minutes: number;
}

export type SaveValueField = keyof SaveStudyValues;

const SAVE_VALUE_ERRORS: Record<SaveValueField, string> = {
  title: 'Enter a study title.',
  skill: 'Choose a valid skill.',
  duration_minutes: 'Enter a positive number of minutes.',
  activity_date: 'Choose an activity date.',
};

/**
 * Identifies which field failed, so the save form can show the message next to
 * the control the user must fix. The rules mirror validateSaveValues() and the
 * server-side study_session_save() checks.
 */
export function invalidSaveValueField(values: SaveStudyValues): SaveValueField | null {
  if (!values.title || values.title.trim().length === 0) return 'title';
  if (!SKILLS.includes(values.skill)) return 'skill';
  if (!Number.isInteger(values.duration_minutes) || values.duration_minutes <= 0) {
    return 'duration_minutes';
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(values.activity_date)) return 'activity_date';
  return null;
}

/** Validate the same rules enforced by study_session_save(). */
export function validateSaveValues(values: SaveStudyValues): string | null {
  const field = invalidSaveValueField(values);
  return field ? SAVE_VALUE_ERRORS[field] : null;
}

/** Seconds stored alongside a confirmed minute value; bigint-safe in SQL. */
export function confirmedDurationSeconds(minutes: number): number {
  return minutes * 60;
}

/**
 * The activity produced by a Study Room session is an ordinary activity with
 * one durable link back to its session. The plan link (if any) is resolved by
 * the save RPC from the session row, so a client cannot redirect it.
 */
export interface StudyActivityInsert extends ActivityInsert {
  /** Always resolved by the builder before it becomes an RPC argument. */
  activity_date: string;
}

export function buildActivityInsertFromStudySession(
  session: StudySession,
  values: SaveStudyValues,
): StudyActivityInsert {
  return {
    user_id: session.user_id,
    skill: values.skill,
    title: values.title.trim(),
    duration_minutes: values.duration_minutes,
    activity_date:
      values.activity_date ||
      session.activity_date ||
      toLocalDateString(new Date()),
    notes: '',
    source_url: '',
    planned_session_id: null,
    study_session_id: session.id,
  };
}

/** The stable presence key is the authenticated user id, not a random suffix. */
export function presenceIds(
  state: object | null | undefined,
): string[] {
  if (!state) return [];
  return Object.keys(state);
}

// ---------------------------------------------------------------------------
// RPC response validation
// ---------------------------------------------------------------------------

export interface SessionNormalization {
  /** A validated row, or null when the RPC legitimately returned no session. */
  session: StudySession | null;
  /** Non-null when untrusted data could not be interpreted as a session row. */
  error: string | null;
}

const UUID_LIKE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A Stop/Save RPC must never be called with an unvalidated session id. */
export function isValidSessionId(value: unknown): boolean {
  return typeof value === 'string' && UUID_LIKE.test(value);
}

/**
 * The Save RPC returns the created Activity UUID. A transport-level success
 * with NULL/invalid data is NOT a save: it is the database's documented branch
 * where saved_at was already set but the linked Activity no longer exists.
 */
export function isValidActivityId(value: unknown): boolean {
  return typeof value === 'string' && UUID_LIKE.test(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * PostgREST may represent an empty composite result as an object whose fields
 * are all NULL rather than as JSON null. That is "no session", not a valid row.
 */
function isEmptyComposite(value: Record<string, unknown>): boolean {
  const keys = Object.keys(value);
  return keys.length > 0 && keys.every((key) => value[key] === null || value[key] === undefined);
}

/**
 * The ONLY way untrusted RPC data becomes a StudySession. A flat row object or
 * a single-element array of one row is accepted; null/empty results mean no
 * session; anything else is an error with the RPC name attached.
 */
export function normalizeStudySessionResponse(
  value: unknown,
  rpcName = 'RPC',
): SessionNormalization {
  const invalid = (detail: string): SessionNormalization => ({
    session: null,
    error: `Invalid response from ${rpcName}: ${detail}.`,
  });

  if (value === null || value === undefined) return { session: null, error: null };

  if (Array.isArray(value)) {
    if (value.length === 0) return { session: null, error: null };
    if (value.length > 1) return invalid('expected a single session row');
    return normalizeStudySessionResponse(value[0], rpcName);
  }

  if (!isRecord(value)) return invalid('expected a session row object');
  if (isEmptyComposite(value)) return { session: null, error: null };

  for (const field of ['id', 'user_id', 'workspace_id'] as const) {
    const fieldValue = value[field];
    if (typeof fieldValue !== 'string' || !UUID_LIKE.test(fieldValue)) {
      return invalid(`missing or invalid ${field}`);
    }
  }

  const startedAt = value.started_at;
  if (typeof startedAt !== 'string' || parsedTimestamp(startedAt) === null) {
    return invalid('missing or invalid started_at');
  }
  const createdAt = value.created_at;
  if (typeof createdAt !== 'string' || parsedTimestamp(createdAt) === null) {
    return invalid('missing or invalid created_at');
  }

  const optionalTimestamp = (field: string): string | null | undefined => {
    const raw = value[field];
    if (raw === null || raw === undefined) return null;
    if (typeof raw === 'string' && parsedTimestamp(raw) !== null) return raw;
    return undefined;
  };
  const endedAt = optionalTimestamp('ended_at');
  if (endedAt === undefined) return invalid('invalid ended_at');
  const savedAt = optionalTimestamp('saved_at');
  if (savedAt === undefined) return invalid('invalid saved_at');
  const pausedAt = optionalTimestamp('paused_at');
  if (pausedAt === undefined) return invalid('invalid paused_at');
  const runningSince = optionalTimestamp('running_since');
  if (runningSince === undefined) return invalid('invalid running_since');

  const optionalNumber = (field: string): number | null | undefined => {
    const raw = value[field];
    if (raw === null || raw === undefined) return null;
    if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
    return undefined;
  };
  const durationSeconds = optionalNumber('duration_seconds');
  if (durationSeconds === undefined) return invalid('invalid duration_seconds');
  const durationMinutes = optionalNumber('duration_minutes');
  if (durationMinutes === undefined) return invalid('invalid duration_minutes');
  const accumulatedMs = optionalNumber('accumulated_ms');
  if (accumulatedMs === undefined) return invalid('invalid accumulated_ms');

  const rawPlanId = value.planned_session_id;
  if (
    rawPlanId !== null &&
    rawPlanId !== undefined &&
    (typeof rawPlanId !== 'string' || !UUID_LIKE.test(rawPlanId))
  ) {
    return invalid('invalid planned_session_id');
  }

  const title = value.title;
  if (title !== null && title !== undefined && (typeof title !== 'string' || title.trim() === '')) {
    return invalid('invalid title');
  }
  const skill = value.skill;
  if (
    skill !== null &&
    skill !== undefined &&
    (typeof skill !== 'string' || !SKILLS.some((candidate) => candidate === skill))
  ) {
    return invalid('invalid skill');
  }
  const activityDate = value.activity_date;
  if (
    activityDate !== null &&
    activityDate !== undefined &&
    (typeof activityDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(activityDate))
  ) {
    return invalid('invalid activity_date');
  }

  return {
    session: {
      id: value.id as string,
      workspace_id: value.workspace_id as string,
      user_id: value.user_id as string,
      started_at: startedAt,
      running_since: runningSince ?? null,
      paused_at: pausedAt ?? null,
      accumulated_ms: accumulatedMs ?? 0,
      ended_at: endedAt ?? null,
      duration_seconds: durationSeconds ?? null,
      duration_minutes: durationMinutes ?? null,
      saved_at: savedAt ?? null,
      title: (title as string | null | undefined) ?? null,
      skill: (skill as Skill | null | undefined) ?? null,
      activity_date: (activityDate as string | null | undefined) ?? null,
      planned_session_id: (rawPlanId as string | null | undefined) ?? null,
      created_at: createdAt,
    },
    error: null,
  };
}

// ---------------------------------------------------------------------------
// UI draft storage (never authoritative session state)
// ---------------------------------------------------------------------------

const DRAFT_PREFIX = 'et-study-draft:';

/**
 * UI-only draft. `markCompleted: null` means unanswered, which is never
 * coerced to Yes or No. Older drafts without the field are normalized to null.
 */
export interface StudySaveDraft extends SaveStudyValues {
  markCompleted: boolean | null;
}

export function normalizeStudyDraft(value: unknown): StudySaveDraft | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (
    typeof record.title !== 'string' ||
    typeof record.activity_date !== 'string' ||
    typeof record.duration_minutes !== 'number' ||
    !Number.isFinite(record.duration_minutes) ||
    typeof record.skill !== 'string' ||
    !SKILLS.some((candidate) => candidate === record.skill)
  ) {
    return null;
  }
  return {
    title: record.title,
    skill: record.skill as SaveStudyValues['skill'],
    activity_date: record.activity_date,
    duration_minutes: record.duration_minutes,
    markCompleted: typeof record.markCompleted === 'boolean' ? record.markCompleted : null,
  };
}

export function serializeStudyDraft(draft: StudySaveDraft): string {
  return JSON.stringify(draft);
}

export function readStudyDraft(sessionId: string): StudySaveDraft | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(`${DRAFT_PREFIX}${sessionId}`);
    return raw ? normalizeStudyDraft(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

export function saveStudyDraft(sessionId: string, values: StudySaveDraft): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(`${DRAFT_PREFIX}${sessionId}`, serializeStudyDraft(values));
  } catch {
    // Storage can be unavailable (private mode); the form still works in memory.
  }
}

export function clearStudyDraft(sessionId: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(`${DRAFT_PREFIX}${sessionId}`);
  } catch {
    // No-op.
  }
}
