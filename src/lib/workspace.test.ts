import { describe, expect, it } from 'vitest';
import {
  createWorkspaceArgs,
  invitationCodeFromRpc,
  redeemInvitationArgs,
  workspaceIdFromRpc,
} from './workspace';

describe('workspace RPC contract', () => {
  it('uses the exact argument names expected by the migration', () => {
    expect(createWorkspaceArgs('  My Space  ')).toEqual({ p_name: 'My Space' });
    expect(createWorkspaceArgs('   ')).toEqual({ p_name: 'English Together' });
    expect(redeemInvitationArgs(' ab12cd34ef56 ')).toEqual({ p_code: 'AB12CD34EF56' });
  });

  it('accepts only string results from create_workspace and create_invitation', () => {
    const id = '11111111-1111-4111-8111-111111111111';
    expect(workspaceIdFromRpc(id)).toBe(id);
    expect(workspaceIdFromRpc(null)).toBeNull();
    expect(workspaceIdFromRpc({ id })).toBeNull();

    expect(invitationCodeFromRpc('AB12CD34EF56')).toBe('AB12CD34EF56');
    expect(invitationCodeFromRpc(undefined)).toBeNull();
  });
});
