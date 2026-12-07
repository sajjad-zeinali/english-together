import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ACTIVITIES_CHANGED_EVENT, notifyActivitiesChanged } from './activityEvents';

const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');

beforeEach(() => {
  Object.defineProperty(globalThis, 'window', {
    value: new EventTarget(),
    configurable: true,
    writable: true,
  });
});

afterEach(() => {
  if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow);
  else Reflect.deleteProperty(globalThis, 'window');
});

describe('Activity mutation invalidation', () => {
  it('delivers the event to every mounted listener after a successful write', () => {
    const planPage = vi.fn();
    const otherView = vi.fn();
    window.addEventListener(ACTIVITIES_CHANGED_EVENT, planPage);
    window.addEventListener(ACTIVITIES_CHANGED_EVENT, otherView);

    notifyActivitiesChanged();

    expect(planPage).toHaveBeenCalledTimes(1);
    expect(otherView).toHaveBeenCalledTimes(1);
  });

  it('is a no-op without a browser window (SSR / node)', () => {
    Reflect.deleteProperty(globalThis, 'window');
    expect(() => notifyActivitiesChanged()).not.toThrow();
  });
});
