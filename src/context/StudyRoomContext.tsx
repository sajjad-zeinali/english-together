import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { useSession } from './SessionContext';
import { useToast } from './ToastContext';
import { studyRoomMessage } from '../lib/errors';
import { notifyActivitiesChanged } from '../lib/activityEvents';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import {
  STUDY_HISTORY_LIMIT,
  STUDY_RPC,
  buildActivityInsertFromStudySession,
  canControlSession,
  cancelTarget,
  clearStudyDraft,
  hasFinalDuration,
  isValidActivityId,
  isValidSessionId,
  normalizeStudySessionResponse,
  presenceIds,
  recoveryStateFromRow,
  startDecision,
  studyChannelName,
  studySessionChangeFilter,
  type SaveStudyValues,
} from '../lib/studyRoom';
import type { StudySession } from '../types/database';

interface StudyRoomValue {
  /** Authenticated user ids currently present in the workspace channel. */
  presentUserIds: string[];
  /** False until the first presence sync; avoids claiming a partner is offline. */
  presenceReady: boolean;
  activeSession: StudySession | null;
  /** All active sessions in the workspace, used for the partner's status. */
  workspaceActives: StudySession[];
  /** Stopped but not yet saved; recoverable after refresh or reconnection. */
  pendingSave: StudySession | null;
  recentSessions: StudySession[];
  loading: boolean;
  busy: boolean;
  clockOffsetMs: number;
  refresh: () => Promise<void>;
  /** `plannedSessionId` is null for Free Study. */
  start: (plannedSessionId?: string | null) => Promise<boolean>;
  /** Explicitly stop accumulating focused time; persists across refresh. */
  pause: () => Promise<boolean>;
  /** Explicitly resume after a pause; never called automatically. */
  resume: () => Promise<boolean>;
  stop: () => Promise<boolean>;
  /** `markCompleted` is the user's explicit Yes/No decision for a plan link. */
  save: (values: SaveStudyValues, markCompleted: boolean) => Promise<boolean>;
  /** Discard an active or stopped-but-unsaved session; creates no Activity. */
  cancel: () => Promise<boolean>;
}

const StudyRoomContext = createContext<StudyRoomValue | null>(null);

/** Development-only diagnostic. Logs shapes and field names, never values. */
function logInvalidResponse(rpcName: string, data: unknown): void {
  if (!import.meta.env.DEV) return;
  const shape = Array.isArray(data)
    ? `array(${data.length})`
    : data !== null && typeof data === 'object'
      ? `object(${Object.keys(data as object).join(',') || 'empty'})`
      : typeof data;
  console.error(`[Study Room] invalid response from ${rpcName}: ${shape}`);
}

/**
 * Mounted inside ProtectedLayout, so Presence reflects an active application
 * connection on every page — not only while Study Room is open. Teardown is
 * tied to the authenticated user/workspace and also runs on logout or account
 * switch, so no channel is left behind.
 */
export function StudyRoomProvider({ children }: { children: ReactNode }) {
  const { session, profile, workspaceId } = useSession();
  const { showToast } = useToast();
  const userId = session?.user.id ?? null;
  const displayName = profile?.display_name ?? null;

  const [presentUserIds, setPresentUserIds] = useState<string[]>([]);
  const [presenceReady, setPresenceReady] = useState(false);
  const [activeSession, setActiveSession] = useState<StudySession | null>(null);
  const [workspaceActives, setWorkspaceActives] = useState<StudySession[]>([]);
  const [pendingSave, setPendingSave] = useState<StudySession | null>(null);
  const [recentSessions, setRecentSessions] = useState<StudySession[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [clockOffsetMs, setClockOffsetMs] = useState(0);

  // Refs keep callbacks stable and prevent an action from using stale session
  // ids while a Realtime refetch is in flight.
  const activeRef = useRef<StudySession | null>(null);
  activeRef.current = activeSession;
  const pendingRef = useRef<StudySession | null>(null);
  pendingRef.current = pendingSave;
  const refreshRef = useRef<() => Promise<void>>(async () => undefined);
  const generationRef = useRef(0);
  const inFlightRef = useRef(false);
  const followUpRef = useRef(false);
  // Background refreshes can fail every 30 seconds while offline. Report a
  // recovery failure once, then stay quiet until a recovery succeeds again.
  const lastRecoveryErrorRef = useRef<string | null>(null);

  const calibrateClock = useCallback(async () => {
    if (!isSupabaseConfigured) return;
    try {
      const before = Date.now();
      const { data, error } = await supabase.rpc(STUDY_RPC.serverNow);
      const after = Date.now();
      if (error || typeof data !== 'string') return;
      const serverMs = Date.parse(data);
      if (Number.isFinite(serverMs)) setClockOffsetMs(serverMs - (before + after) / 2);
    } catch {
      // Clock calibration is optional; stored durations remain server-authored.
    }
  }, []);

  /**
   * One authoritative read. Every state write is gated by `generation`, so a
   * slow response from an older trigger can never overwrite newer state.
   */
  const loadFromDatabase = useCallback(
    async (generation: number) => {
      if (!workspaceId) return;
      const isCurrent = () => generation === generationRef.current;

      try {
        const { data, error } = await supabase.rpc(STUDY_RPC.recover);
        if (error) throw error;
        const { session: row, error: invalid } = normalizeStudySessionResponse(
          data,
          STUDY_RPC.recover,
        );
        if (invalid) {
          logInvalidResponse(STUDY_RPC.recover, data);
          throw new Error(invalid);
        }
        if (!isCurrent()) return;

        // Authoritative and still current (the generation guard above already
        // discarded stale responses). A NULL row means the session was
        // discarded on another device: converge to Idle by clearing BOTH
        // active and pending state. A failed recovery never reaches here — it
        // throws and keeps the last validated state for a safe retry.
        lastRecoveryErrorRef.current = null;
        const next = recoveryStateFromRow(row);
        setActiveSession(next.active);
        setPendingSave(next.pending);
        // Keep the refs in step with state immediately, before the next render.
        activeRef.current = next.active;
        pendingRef.current = next.pending;
      } catch (error) {
        // Keep the last validated state on failure; never clear pendingSave.
        const message = studyRoomMessage(error);
        if (lastRecoveryErrorRef.current !== message) showToast(message, 'error');
        lastRecoveryErrorRef.current = message;
      }

      try {
        const { data, error } = await supabase
          .from('study_sessions')
          .select('*')
          .eq('workspace_id', workspaceId)
          .is('ended_at', null);
        if (error) throw error;
        if (isCurrent()) setWorkspaceActives((data ?? []) as StudySession[]);
      } catch {
        // Keep the last known active statuses on a transient failure.
      }

      try {
        const { data, error } = await supabase
          .from('study_sessions')
          .select('*')
          .eq('workspace_id', workspaceId)
          .order('started_at', { ascending: false })
          .limit(STUDY_HISTORY_LIMIT);
        if (error) throw error;
        if (isCurrent()) setRecentSessions((data ?? []) as StudySession[]);
      } catch {
        // A history failure keeps the previously loaded history.
      } finally {
        if (isCurrent()) setLoading(false);
      }
    },
    [workspaceId, showToast],
  );

  /**
   * Coalesces bursts of recovery triggers: at most one request at a time, with
   * one follow-up if a newer trigger arrived while the first was in flight.
   */
  const refresh = useCallback(async () => {
    if (!isSupabaseConfigured || !workspaceId || !userId) {
      setLoading(false);
      return;
    }
    generationRef.current += 1;
    if (inFlightRef.current) {
      followUpRef.current = true;
      return;
    }
    inFlightRef.current = true;
    try {
      do {
        followUpRef.current = false;
        await loadFromDatabase(generationRef.current);
      } while (followUpRef.current);
    } finally {
      inFlightRef.current = false;
    }
  }, [workspaceId, userId, loadFromDatabase]);
  refreshRef.current = refresh;

  useEffect(() => {
    if (!isSupabaseConfigured || !workspaceId || !userId || !displayName) {
      setPresentUserIds([]);
      setPresenceReady(false);
      setActiveSession(null);
      setWorkspaceActives([]);
      setPendingSave(null);
      setRecentSessions([]);
      setLoading(false);
      return;
    }

    let active = true;
    let refreshTimer: number | undefined;
    setLoading(true);
    setPresentUserIds([]);
    setPresenceReady(false);
    setActiveSession(null);
    setWorkspaceActives([]);
    setPendingSave(null);

    const scheduleRefresh = () => {
      if (window.clearTimeout) window.clearTimeout(refreshTimer);
      refreshTimer = window.setTimeout(() => {
        if (active) void refreshRef.current();
      }, 150);
    };

    const channel: RealtimeChannel = supabase.channel(studyChannelName(workspaceId), {
      config: { presence: { key: userId } },
    });

    channel
      .on('presence', { event: 'sync' }, () => {
        if (!active) return;
        setPresentUserIds(presenceIds(channel.presenceState()));
        setPresenceReady(true);
      })
      .on('presence', { event: 'join' }, scheduleRefresh)
      .on('presence', { event: 'leave' }, scheduleRefresh)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'study_sessions',
          filter: studySessionChangeFilter(workspaceId),
        },
        scheduleRefresh,
      )
      .subscribe((status) => {
        if (!active) return;
        if (status === 'SUBSCRIBED') {
          void channel.track({ user_id: userId, display_name: displayName }).catch(() => undefined);
          void refreshRef.current();
          void calibrateClock();
        } else if (status === 'CLOSED' || status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          // Presence is best effort. Drop the online indicators but keep study
          // state, which is authoritative in PostgreSQL.
          setPresenceReady(false);
          setPresentUserIds([]);
          void refreshRef.current();
        }
      });

    const recoverOnReturn = () => {
      if (!active) return;
      void refreshRef.current();
      void calibrateClock();
      if (channel.state === 'joined') {
        void channel.track({ user_id: userId, display_name: displayName }).catch(() => undefined);
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') recoverOnReturn();
    };

    window.addEventListener('online', recoverOnReturn);
    window.addEventListener('focus', recoverOnReturn);
    document.addEventListener('visibilitychange', onVisibility);
    void refreshRef.current();
    void calibrateClock();

    return () => {
      active = false;
      window.clearTimeout(refreshTimer);
      window.removeEventListener('online', recoverOnReturn);
      window.removeEventListener('focus', recoverOnReturn);
      document.removeEventListener('visibilitychange', onVisibility);
      void channel.unsubscribe();
    };
  }, [workspaceId, userId, displayName, calibrateClock]);

  const start = useCallback(
    async (plannedSessionId: string | null = null): Promise<boolean> => {
      if (!isSupabaseConfigured || busy) return false;
      // Avoid a doomed round trip, but rely on the database index as the real
      // guard (another device may have changed state since the last refetch).
      const unresolved = [activeRef.current, pendingRef.current].filter(
        (value): value is StudySession => value !== null,
      );
      if (startDecision(unresolved) === 'save-previous') {
        showToast('Save your previous study session before starting a new one.', 'error');
        return false;
      }
      setBusy(true);
      try {
        const { data, error } = await supabase.rpc(STUDY_RPC.start, {
          p_planned_session_id: plannedSessionId,
        });
        if (error) throw error;
        const { session: row, error: invalid } = normalizeStudySessionResponse(
          data,
          STUDY_RPC.start,
        );
        if (invalid) {
          logInvalidResponse(STUDY_RPC.start, data);
          throw new Error(invalid);
        }
        if (!row) {
          throw new Error(`Invalid response from ${STUDY_RPC.start}: no session row returned.`);
        }
        // A newer local action wins over any refresh already in flight.
        generationRef.current += 1;
        setActiveSession(row);
        setPendingSave(null);
        await refresh();
        return true;
      } catch (error) {
        showToast(studyRoomMessage(error), 'error');
        return false;
      } finally {
        setBusy(false);
      }
    },
    [busy, refresh, showToast],
  );

  /** Shared Pause/Resume path: both are explicit, idempotent RPC calls. */
  const transitionActive = useCallback(
    async (rpc: typeof STUDY_RPC.pause | typeof STUDY_RPC.resume): Promise<boolean> => {
      const current = activeRef.current;
      if (!isSupabaseConfigured || !current || busy) return false;
      if (!canControlSession(userId ?? '', current) || !isValidSessionId(current.id)) {
        showToast('That study session is no longer available. Refresh and try again.', 'error');
        return false;
      }
      setBusy(true);
      try {
        const { data, error } = await supabase.rpc(rpc, { p_session_id: current.id });
        if (error) throw error;
        const { session: row, error: invalid } = normalizeStudySessionResponse(data, rpc);
        if (invalid) {
          logInvalidResponse(rpc, data);
          throw new Error(invalid);
        }
        if (!row) throw new Error(`Invalid response from ${rpc}: no session row returned.`);
        // A newer local action wins over any refresh already in flight.
        generationRef.current += 1;
        setActiveSession(row);
        await refresh();
        return true;
      } catch (error) {
        // Failure leaves the validated session untouched so the user can retry.
        showToast(studyRoomMessage(error), 'error');
        return false;
      } finally {
        setBusy(false);
      }
    },
    [busy, refresh, showToast, userId],
  );

  const pause = useCallback(() => transitionActive(STUDY_RPC.pause), [transitionActive]);
  const resume = useCallback(() => transitionActive(STUDY_RPC.resume), [transitionActive]);

  const stop = useCallback(async (): Promise<boolean> => {
    const current = activeRef.current;
    if (!isSupabaseConfigured || !current || busy) return false;
    if (!canControlSession(userId ?? '', current) || !isValidSessionId(current.id)) {
      showToast('That study session is no longer available. Refresh and try again.', 'error');
      return false;
    }
    setBusy(true);
    try {
      const { data, error } = await supabase.rpc(STUDY_RPC.stop, { p_session_id: current.id });
      if (error) throw error;
      const { session: row, error: invalid } = normalizeStudySessionResponse(
        data,
        STUDY_RPC.stop,
      );
      if (invalid) {
        logInvalidResponse(STUDY_RPC.stop, data);
        throw new Error(invalid);
      }
      if (!row) throw new Error(`Invalid response from ${STUDY_RPC.stop}: no session row returned.`);
      // A failed Stop leaves `activeSession` untouched (see catch below).
      generationRef.current += 1;
      setActiveSession(null);
      // Keep the validated completed row so the save form survives refresh/retry.
      setPendingSave(row);
      await refresh();
      return true;
    } catch (error) {
      showToast(studyRoomMessage(error), 'error');
      return false;
    } finally {
      setBusy(false);
    }
  }, [busy, refresh, showToast, userId]);

  const save = useCallback(
    async (values: SaveStudyValues, markCompleted: boolean): Promise<boolean> => {
      const current = pendingRef.current;
      if (!isSupabaseConfigured || !current || busy) return false;
      if (!canControlSession(userId ?? '', current) || !isValidSessionId(current.id)) {
        showToast('That study session is no longer available. Refresh and try again.', 'error');
        return false;
      }
      if (!hasFinalDuration(current)) {
        showToast('This session has no final duration. Refresh and try again.', 'error');
        return false;
      }
      setBusy(true);
      try {
        // One ordinary activity shape; the RPC is the only writer.
        const record = buildActivityInsertFromStudySession(current, values);
        const { data, error } = await supabase.rpc(STUDY_RPC.save, {
          p_session_id: current.id,
          p_title: record.title,
          p_skill: record.skill,
          p_activity_date: record.activity_date,
          p_duration_minutes: record.duration_minutes,
          p_mark_completed: markCompleted,
        });
        if (error) throw error;
        // Transport success is not proof of a save. The RPC returns NULL when
        // saved_at is already set but the linked Activity was deleted, so a
        // missing/invalid id must keep the pending session and draft for retry.
        if (!isValidActivityId(data)) {
          throw new Error(`Invalid response from ${STUDY_RPC.save}: no activity id returned.`);
        }
        generationRef.current += 1;
        setPendingSave(null);
        showToast('Study session saved. It now counts toward your week.', 'success');
        // Mounted plan and dashboard views must re-read after a successful save.
        notifyActivitiesChanged();
        await refresh();
        return true;
      } catch (error) {
        // The completed session and the form draft stay put for a safe retry.
        showToast(studyRoomMessage(error), 'error');
        return false;
      } finally {
        setBusy(false);
      }
    },
    [busy, refresh, showToast, userId],
  );

  const cancel = useCallback(async (): Promise<boolean> => {
    const target = cancelTarget(activeRef.current, pendingRef.current);
    if (!isSupabaseConfigured || !target || busy) return false;
    if (!canControlSession(userId ?? '', target) || !isValidSessionId(target.id)) {
      showToast('That study session is no longer available. Refresh and try again.', 'error');
      return false;
    }
    setBusy(true);
    try {
      const { error } = await supabase.rpc(STUDY_RPC.cancel, { p_session_id: target.id });
      if (error) throw error;
      // A newer local action wins over any refresh already in flight.
      generationRef.current += 1;
      clearStudyDraft(target.id);
      setActiveSession(null);
      setPendingSave(null);
      showToast('Study session discarded. No activity was saved.', 'success');
      await refresh();
      return true;
    } catch (error) {
      // Failure leaves the validated session untouched so the user can retry.
      showToast(studyRoomMessage(error), 'error');
      return false;
    } finally {
      setBusy(false);
    }
  }, [busy, refresh, showToast, userId]);

  const value = useMemo<StudyRoomValue>(
    () => ({
      presentUserIds,
      presenceReady,
      activeSession,
      workspaceActives,
      pendingSave,
      recentSessions,
      loading,
      busy,
      clockOffsetMs,
      refresh,
      start,
      pause,
      resume,
      stop,
      save,
      cancel,
    }),
    [
      presentUserIds,
      presenceReady,
      activeSession,
      workspaceActives,
      pendingSave,
      recentSessions,
      loading,
      busy,
      clockOffsetMs,
      refresh,
      start,
      pause,
      resume,
      stop,
      save,
      cancel,
    ],
  );

  return <StudyRoomContext.Provider value={value}>{children}</StudyRoomContext.Provider>;
}

export function useStudyRoom(): StudyRoomValue {
  const value = useContext(StudyRoomContext);
  if (!value) throw new Error('useStudyRoom must be used inside StudyRoomProvider');
  return value;
}
