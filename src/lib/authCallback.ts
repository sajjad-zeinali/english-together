/** Utilities for Supabase callback URLs (PKCE success and email-link errors). */

import type { AuthUrlProblem } from './errors';

const ERROR_KEYS = ['error', 'error_code', 'error_description'] as const;
const CALLBACK_KEYS = ['code', 'token_hash', 'type', 'access_token', 'refresh_token'] as const;

export function readAuthUrlProblem(search: string): AuthUrlProblem | null {
  const params = new URLSearchParams(search);
  const code = params.get('error_code') ?? params.get('error');
  const description = params.get('error_description') ?? params.get('error');
  if (!code && !description) return null;
  return { code: code ?? 'unspecified_error', description: description ?? '' };
}

/** Remove only auth error parameters, preserving path, hash and unrelated query values. */
export function clearAuthUrlParameters(href: string): string {
  const url = new URL(href);
  for (const key of ERROR_KEYS) url.searchParams.delete(key);
  return url.toString();
}

export function hasAuthCallbackParameters(search: string): boolean {
  const params = new URLSearchParams(search);
  return CALLBACK_KEYS.some((key) => params.has(key));
}
