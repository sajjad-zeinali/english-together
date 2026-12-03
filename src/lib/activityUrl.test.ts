import { describe, expect, it } from 'vitest';
import { normalizeSourceUrl, safeSourceUrl } from './activityUrl';

describe('activity Source URL normalization', () => {
  it('accepts a valid http URL', () => {
    expect(normalizeSourceUrl('http://example.com/article')).toBe('http://example.com/article');
  });

  it('accepts a valid https URL and normalizes case', () => {
    expect(normalizeSourceUrl('HTTPS://EXAMPLE.COM/article')).toBe('https://example.com/article');
  });

  it('trims surrounding whitespace before validating', () => {
    expect(normalizeSourceUrl('  https://example.com/a  ')).toBe('https://example.com/a');
  });

  it('rejects javascript: URLs', () => {
    expect(normalizeSourceUrl('javascript:alert(1)')).toBeNull();
  });

  it('rejects data: URLs', () => {
    expect(normalizeSourceUrl('data:text/html,<script>alert(1)</script>')).toBeNull();
  });

  it('rejects vbscript: URLs', () => {
    expect(normalizeSourceUrl('vbscript:msgbox(1)')).toBeNull();
  });

  it('rejects file: URLs', () => {
    expect(normalizeSourceUrl('file:///etc/passwd')).toBeNull();
  });

  it('rejects malformed URLs', () => {
    expect(normalizeSourceUrl('not a url')).toBeNull();
    expect(normalizeSourceUrl('example.com')).toBeNull();
  });

  it('allows an empty optional value', () => {
    expect(normalizeSourceUrl('')).toBe('');
    expect(normalizeSourceUrl('   ')).toBe('');
  });

  it('never exposes an unsafe legacy value as a clickable link', () => {
    expect(safeSourceUrl('javascript:alert(1)')).toBeNull();
    expect(safeSourceUrl('https://example.com')).toBe('https://example.com/');
    expect(safeSourceUrl(null)).toBeNull();
  });
});
