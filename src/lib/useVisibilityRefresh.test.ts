import { describe, expect, it } from 'vitest';
import { shouldRefreshOnReturn } from './useVisibilityRefresh';

describe('visibility refresh trigger (F-05)', () => {
  it('refreshes only when visible, mounted and not already refreshing', () => {
    expect(shouldRefreshOnReturn('visible', true, false)).toBe(true);
  });

  it('ignores a hidden document', () => {
    expect(shouldRefreshOnReturn('hidden', true, false)).toBe(false);
  });

  it('ignores an unmounted page', () => {
    expect(shouldRefreshOnReturn('visible', false, false)).toBe(false);
  });

  it('ignores overlapping refreshes', () => {
    expect(shouldRefreshOnReturn('visible', true, true)).toBe(false);
  });
});
