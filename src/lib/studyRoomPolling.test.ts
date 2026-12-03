import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STUDY_POLL_INTERVAL_MS } from './studyRoom';
import { startStudyRoomPolling } from './studyRoomPolling';

describe('Study Room fallback polling', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('refreshes every 30 seconds while mounted', () => {
    const refresh = vi.fn();
    const stop = startStudyRoomPolling(refresh);

    vi.advanceTimersByTime(STUDY_POLL_INTERVAL_MS - 1);
    expect(refresh).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(refresh).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(STUDY_POLL_INTERVAL_MS * 2);
    expect(refresh).toHaveBeenCalledTimes(3);

    stop();
  });

  it('stops on cleanup and tolerates repeated cleanup', () => {
    const refresh = vi.fn();
    const stop = startStudyRoomPolling(refresh);

    vi.advanceTimersByTime(STUDY_POLL_INTERVAL_MS);
    expect(refresh).toHaveBeenCalledTimes(1);

    stop();
    stop(); // idempotent
    vi.advanceTimersByTime(STUDY_POLL_INTERVAL_MS * 3);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('supports a custom interval without overlapping starts', () => {
    const refresh = vi.fn();
    const stop = startStudyRoomPolling(refresh, 1_000);

    vi.advanceTimersByTime(3_000);
    expect(refresh).toHaveBeenCalledTimes(3);

    stop();
  });
});
