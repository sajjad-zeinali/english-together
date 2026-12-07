/**
 * Converts any thrown/rejected value into a short, actionable English message.
 * Supabase/PostgREST errors are plain objects (not Error instances), so reading
 * only `String(error)` would render "[object Object]".
 */

export interface AuthUrlProblem {
  code: string;
  description: string;
}

const GENERIC = 'Something went wrong. Please try again.';

const EXPIRED_LINK = 'Your confirmation link has expired. Please request a new one.';
const USED_LINK = 'This link has already been used. Please sign in instead.';
const INVALID_LINK = 'This link is invalid. Please request a new one.';

const RULES: Array<[RegExp, string]> = [
  [/refresh_token_not_found|refresh token|session not found|invalid.*jwt|jwt.*invalid/i, 'Your session could not be restored. Please sign in again.'],
  [/email link is invalid or has expired|expired.*(confirmation|email) link|confirmation link.*expired/i, EXPIRED_LINK],
  [/invalid.*(link|token)|token.*invalid/i, INVALID_LINK],
  [/invalid login credentials/i, 'Incorrect email or password.'],
  [/email not confirmed/i, 'Please confirm your email before signing in.'],
  [/already belong(s)? to a workspace/i, 'You are already in a workspace.'],
  [/invalid invitation/i, 'That invitation code is not valid.'],
  [/already been used/i, 'That invitation code has already been used.'],
  [/already has two members/i, 'This workspace already has two members.'],
  [/create or join a workspace/i, 'Create or join a workspace first.'],
  [/expired/i, 'That invitation code has expired.'],
  [/permission denied|row-level security/i, 'You do not have permission to do that.'],
  [/already been logged|planned session.*already/i, 'This planned session has already been logged.'],
  [/duplicate key|unique constraint/i, 'That item already exists. Please refresh and try again.'],
  [/failed to fetch|fetch failed|network/i, 'Cannot reach Supabase. Check your connection and configuration.'],
];

function isAuthUrlProblem(value: unknown): value is AuthUrlProblem {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.code === 'string' &&
    typeof candidate.description === 'string' &&
    !('message' in candidate)
  );
}

function rawText(error: unknown): string {
  if (typeof error === 'string') return error.trim();
  if (error instanceof Error) return error.message.trim();

  if (error && typeof error === 'object') {
    const candidate = error as Record<string, unknown>;
    for (const key of ['message', 'error_description', 'error', 'details', 'hint', 'code']) {
      const value = candidate[key];
      if (typeof value === 'string' && value.trim()) return value.trim();
      if (value && typeof value === 'object' && 'message' in value) {
        const nested = (value as Record<string, unknown>).message;
        if (typeof nested === 'string' && nested.trim()) return nested.trim();
      }
    }
  }
  return '';
}

function looksSensitive(text: string): boolean {
  return (
    /\[object object\]/i.test(text) ||
    /\beyj[A-Za-z0-9_-]{10,}/.test(text) ||
    /[A-Fa-f0-9]{32,}/.test(text) ||
    /\bbearer\b/i.test(text) ||
    /\b(access[_-]?token|refresh[_-]?token|api[_-]?key|password)\s*[:=]/i.test(text) ||
    /^select\b|^insert\b|^update\b|^delete\b/i.test(text)
  );
}

function firstRule(text: string): string | null {
  const matched = RULES.find(([pattern]) => pattern.test(text));
  return matched ? matched[1] : null;
}

function authUrlMessage(problem: AuthUrlProblem): string {
  // The URL code is more specific than its generic error_description.
  const code = problem.code.toLowerCase();
  if (code === 'otp_expired') return EXPIRED_LINK;
  if (code === 'identity_already_exists') return USED_LINK;
  if (code.includes('invalid')) return INVALID_LINK;
  return firstRule(problem.description) ?? GENERIC;
}

/** Log diagnostics only in development; never show them to the user. */
export function logErrorDiagnostic(error: unknown): void {
  if (import.meta.env.DEV) {
    console.error('[English Together] diagnostic:', error);
  }
}

/**
 * Study Room errors must not be reported as authentication failures. A
 * PostgREST function can raise "Study session not found.", which the generic
 * rules would otherwise turn into a misleading "sign in again" message.
 */
export function studyRoomMessage(error: unknown): string {
  const raw = rawText(error);

  if (/study session not found/i.test(raw)) {
    return 'That study session is no longer available. Refresh and try again.';
  }
  if (/cannot be discarded/i.test(raw)) {
    return 'This study session has already been saved and cannot be discarded.';
  }
  if (/already been saved/i.test(raw)) {
    return 'This study session has already been saved.';
  }
  if (/finish the session before saving/i.test(raw)) {
    return 'Finish the session before saving it.';
  }
  if (/save your previous study session/i.test(raw)) {
    return 'Save your previous study session before starting a new one.';
  }
  if (/another study session is already running/i.test(raw)) {
    return 'Another study session is already running. Finish it before starting a different one.';
  }
  if (/invalid response from/i.test(raw)) {
    // Generated by our own normalizer: contains only the RPC name and a field
    // name, never credentials. Still guard against unknown upstream text.
    return looksSensitive(raw) ? GENERIC : raw;
  }
  if (/refresh_token_not_found|refresh token|invalid.*jwt|jwt.*invalid|auth session missing/i.test(raw)) {
    return 'Your session could not be restored. Please sign in again.';
  }

  return friendlyMessage(error);
}

/** Always returns a safe, human-readable English string. */
export function friendlyMessage(error: unknown): string {
  logErrorDiagnostic(error);

  if (isAuthUrlProblem(error)) return authUrlMessage(error);

  const raw = rawText(error);
  if (!raw || looksSensitive(raw)) return GENERIC;
  return firstRule(raw) ?? GENERIC;
}
