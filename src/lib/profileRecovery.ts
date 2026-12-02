/** Safe handling of an authenticated user whose profile row is missing. */

import type { Profile } from '../types/database';

export const ENSURE_PROFILE_RPC = 'ensure_profile';

export function needsProfileRepair(profile: Profile | null): boolean {
  return profile === null;
}

/** Accept both a single composite result and a one-row array from PostgREST. */
export function profileFromRpc(data: unknown): Profile | null {
  const row = Array.isArray(data) ? data[0] : data;
  if (!row || typeof row !== 'object') return null;

  const candidate = row as Record<string, unknown>;
  if (
    typeof candidate.id !== 'string' ||
    typeof candidate.display_name !== 'string' ||
    typeof candidate.weekly_target_minutes !== 'number'
  ) {
    return null;
  }

  return {
    id: candidate.id,
    display_name: candidate.display_name,
    weekly_target_minutes: candidate.weekly_target_minutes,
    created_at: typeof candidate.created_at === 'string' ? candidate.created_at : '',
  };
}

/** An existing profile always wins: recovery must never overwrite user data. */
export function resolveProfile(existing: Profile | null, recovered: Profile | null): Profile | null {
  return existing ?? recovered;
}
