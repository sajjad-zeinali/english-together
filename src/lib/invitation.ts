/** Invitation-code validation and expiry helpers shared by invite and join UIs. */

export const INVITATION_CODE_PATTERN = /^[0-9A-F]{12}$/;

export function normalizeInvitationCode(value: string): string {
  return value.toUpperCase().replace(/[^0-9A-F]/g, '');
}

export function isValidInvitationCode(value: string): boolean {
  return INVITATION_CODE_PATTERN.test(normalizeInvitationCode(value));
}

/** Missing or unparseable expiry dates are treated as unusable. */
export function isInvitationExpired(expiresAt: string | null, now: Date = new Date()): boolean {
  if (!expiresAt) return true;
  const expiry = new Date(expiresAt).getTime();
  if (Number.isNaN(expiry)) return true;
  return expiry <= now.getTime();
}
