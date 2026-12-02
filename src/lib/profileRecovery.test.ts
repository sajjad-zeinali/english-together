import { describe, expect, it } from 'vitest';
import type { Profile } from '../types/database';
import { ENSURE_PROFILE_RPC, needsProfileRepair, profileFromRpc, resolveProfile } from './profileRecovery';

const existing: Profile = {
  id: 'user-a',
  display_name: 'Chosen Name',
  weekly_target_minutes: 400,
  created_at: '2026-01-01T00:00:00Z',
};

const recovered: Profile = {
  id: 'user-a',
  display_name: 'alice',
  weekly_target_minutes: 270,
  created_at: '2026-02-01T00:00:00Z',
};

describe('profile recovery', () => {
  it('repairs only an authenticated user with no profile row', () => {
    expect(needsProfileRepair(null)).toBe(true);
    expect(needsProfileRepair(existing)).toBe(false);
    expect(ENSURE_PROFILE_RPC).toBe('ensure_profile');
  });

  it('reads both composite and one-row-array RPC results', () => {
    expect(profileFromRpc(recovered)).toEqual(recovered);
    expect(profileFromRpc([recovered])).toEqual(recovered);
  });

  it('rejects malformed RPC results', () => {
    expect(profileFromRpc(null)).toBeNull();
    expect(profileFromRpc([])).toBeNull();
    expect(profileFromRpc({ id: 'user-a' })).toBeNull();
    expect(profileFromRpc({ message: '[object Object]' })).toBeNull();
  });

  it('never overwrites an existing display name or weekly target', () => {
    const resolved = resolveProfile(existing, recovered);
    expect(resolved).toEqual(existing);
    expect(resolved?.display_name).toBe('Chosen Name');
    expect(resolved?.weekly_target_minutes).toBe(400);
    expect(existing.display_name).toBe('Chosen Name');
  });

  it('uses the recovered profile only when none exists, without duplicating it', () => {
    const first = resolveProfile(null, recovered);
    const second = resolveProfile(first, recovered);
    expect(first).toBe(recovered);
    expect(second).toBe(recovered);
    expect(second?.id).toBe('user-a');
  });
});
