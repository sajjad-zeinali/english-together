import { createClient } from '@supabase/supabase-js';
import type { Database } from '../types/database';

const url = import.meta.env.VITE_SUPABASE_URL;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

/** False until real values are provided in .env.local or GitHub Actions secrets. */
export const isSupabaseConfigured = Boolean(url && anonKey);

export const supabase = createClient<Database>(
  // Placeholders keep the app renderable before configuration; every request
  // will fail until real values are supplied.
  url || 'http://localhost:54321',
  anonKey || 'missing-anon-key',
  {
    auth: {
      flowType: 'pkce',
      detectSessionInUrl: true,
      persistSession: true,
      autoRefreshToken: true,
    },
  },
);

/** Origin + pathname without a hash — safe as an email redirect target. */
export function appRedirectUrl(): string {
  return `${window.location.origin}${window.location.pathname}`;
}
