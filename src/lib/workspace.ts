/** Frontend side of the RPC contract in supabase/migrations/0001_initial_schema.sql. */

export const CREATE_WORKSPACE_RPC = 'create_workspace';
export const CREATE_INVITATION_RPC = 'create_invitation';
export const REDEEM_INVITATION_RPC = 'redeem_invitation';

export function createWorkspaceArgs(name: string): { p_name: string } {
  return { p_name: name.trim() || 'English Together' };
}

export function redeemInvitationArgs(code: string): { p_code: string } {
  return { p_code: code.trim().toUpperCase() };
}

/** create_workspace returns a uuid string; reject anything else. */
export function workspaceIdFromRpc(data: unknown): string | null {
  return typeof data === 'string' && data.length > 0 ? data : null;
}

export function invitationCodeFromRpc(data: unknown): string | null {
  return typeof data === 'string' && data.length > 0 ? data : null;
}
