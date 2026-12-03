/**
 * Source URL validation for activities. The stored value is later rendered as
 * an <a href>, so only absolute http(s) URLs are accepted. React does not
 * sanitize href values, and `javascript:`/`data:` would otherwise run script
 * in the app origin (where Supabase tokens are persisted).
 *
 * Returns:
 *   ''   -> empty optional value (valid, nothing to store as a link)
 *   null -> malformed or unsafe scheme (invalid)
 *   string -> normalized absolute http(s) URL (valid)
 */
export function normalizeSourceUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (trimmed === '') return '';

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

/** True only for a non-empty, safe, clickable URL. Used before rendering links. */
export function safeSourceUrl(value: unknown): string | null {
  const normalized = normalizeSourceUrl(value);
  return normalized && normalized.length > 0 ? normalized : null;
}
