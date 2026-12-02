/** Turn raw PostgREST/Auth messages into short, user-friendly text. */
export function friendlyMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  const text = raw.toLowerCase();

  if (text.includes('invalid login credentials')) return 'Incorrect email or password.';
  if (text.includes('email not confirmed')) return 'Please confirm your email before signing in.';
  if (text.includes('already belongs to a workspace')) return 'You are already in a workspace.';
  if (text.includes('already been used')) return 'That invitation code has already been used.';
  if (text.includes('expired')) return 'That invitation code has expired.';
  if (text.includes('invalid invitation')) return 'That invitation code is not valid.';
  if (text.includes('already has two members')) return 'This workspace already has two members.';
  if (text.includes('create or join a workspace')) return 'Create or join a workspace first.';
  if (text.includes('failed to fetch') || text.includes('network'))
    return 'Cannot reach Supabase. Check your connection and configuration.';

  return raw || 'Something went wrong. Please try again.';
}
