import { useEffect, useMemo, useState } from 'react';
import { useSession } from '../context/SessionContext';
import { useStudyRoom } from '../context/StudyRoomContext';
import { useToast } from '../context/ToastContext';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { friendlyMessage } from '../lib/errors';
import { isPaused, linkedPlanNotice, memberStatus, sessionPhase } from '../lib/studyRoom';
import { startStudyRoomPolling } from '../lib/studyRoomPolling';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Modal } from '../components/ui/Modal';
import { ClockIcon } from '../components/ui/Icons';
import { MemberPresence } from '../components/study/MemberPresence';
import { StudyTimer } from '../components/study/StudyTimer';
import { SessionSaveForm } from '../components/study/SessionSaveForm';
import { PlanStudyPicker } from '../components/study/PlanStudyPicker';
import { RecentStudySessions } from '../components/study/RecentStudySessions';
import type { PlannedSession } from '../types/database';

export function StudyRoomPage() {
  const { profile, partner } = useSession();
  const { showToast } = useToast();
  const {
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
  } = useStudyRoom();
  const [saveOpen, setSaveOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [reloadToken, setReloadToken] = useState(0);
  const [linkedPlan, setLinkedPlan] = useState<PlannedSession | null>(null);
  const [planLoading, setPlanLoading] = useState(false);
  const [planLookupError, setPlanLookupError] = useState(false);

  // Reopen the review form automatically after a refresh: the completed
  // session is recovered from PostgreSQL, not from browser state.
  useEffect(() => {
    if (pendingSave) setSaveOpen(true);
  }, [pendingSave?.id]);

  // Cancellation from another device/tab converges both clients to Idle.
  useEffect(() => {
    if (!activeSession && !pendingSave) {
      setSaveOpen(false);
      setCancelOpen(false);
    }
  }, [activeSession, pendingSave]);

  // Resolve the plan linked to the current session explicitly by owner: RLS
  // also exposes the partner's plans. The form needs it for prefill and for
  // the mandatory completion question.
  const linkedPlanId =
    activeSession?.planned_session_id ?? pendingSave?.planned_session_id ?? null;
  useEffect(() => {
    if (!profile || !linkedPlanId) {
      setLinkedPlan(null);
      setPlanLookupError(false);
      setPlanLoading(false);
      return;
    }
    let active = true;
    setPlanLoading(true);
    setPlanLookupError(false);
    void (async () => {
      try {
        const { data, error } = await supabase
          .from('planned_sessions')
          .select('*')
          .eq('user_id', profile.id)
          .eq('id', linkedPlanId)
          .maybeSingle();
        if (!active) return;
        if (error) throw error;
        setLinkedPlan(data ?? null);
        setPlanLookupError(false);
      } catch (error) {
        if (active) {
          showToast(friendlyMessage(error), 'error');
          setLinkedPlan(null);
          // A failed lookup is not a deleted plan. Keep the retryable error
          // state so the save form does not lose the mandatory decision.
          setPlanLookupError(true);
        }
      } finally {
        if (active) setPlanLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [profile, linkedPlanId, reloadToken, showToast]);

  // Realtime is primary; this slow poll guarantees convergence if a DELETE
  // event is missed or filtered out. Cleanup prevents refreshes after unmount.
  useEffect(() => {
    if (!isSupabaseConfigured) return;
    return startStudyRoomPolling(() => {
      // A hidden tab is covered by the provider's visibility/focus recovery.
      if (document.visibilityState === 'visible') void refresh();
    });
  }, [refresh]);

  const confirmCancel = async () => {
    const discarded = await cancel();
    if (discarded) setCancelOpen(false);
  };

  const present = useMemo(() => new Set(presentUserIds), [presentUserIds]);
  if (!profile) return null;

  const partnerActive = partner
    ? workspaceActives.find((session) => session.user_id === partner.id) ?? null
    : null;

  // Before the first presence sync we know this client is connected, but we do
  // not yet know anything about the partner — show "Connecting…" for them.
  const selfPaused = isPaused(activeSession);
  const selfStatus = memberStatus(
    presenceReady ? present.has(profile.id) : true,
    Boolean(activeSession),
    selfPaused,
  );
  const partnerStatus = partner
    ? memberStatus(
        presenceReady && present.has(partner.id),
        Boolean(partnerActive),
        Boolean(partnerActive?.paused_at),
      )
    : null;

  const phase = activeSession
    ? sessionPhase(activeSession)
    : pendingSave
      ? 'pending-save'
      : 'idle';
  const idle = phase === 'idle';

  return (
    <div className="space-y-6">
      <div>
        <p className="mb-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-indigo-600 dark:text-indigo-300">
          Together
        </p>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
          Study Room
        </h1>
        <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
          Study side by side, at your own pace. Pause whenever you like — only you control your timer.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <MemberPresence name={profile.display_name} status={selfStatus} isSelf />
        {partner ? (
          <MemberPresence
            name={partner.display_name}
            status={partnerStatus!}
            connecting={!presenceReady}
          />
        ) : (
          <MemberPresence name="Your partner" status="offline" connecting />
        )}
      </div>

      <Card>
        <div className="mx-auto max-w-xl space-y-6 py-4">
          <StudyTimer
            session={activeSession}
            clockOffsetMs={clockOffsetMs}
            finishedMinutes={pendingSave?.duration_minutes ?? null}
          />

          {(() => {
            const notice = linkedPlanNotice({
              hasPlanLink: Boolean(linkedPlanId),
              phase,
              plan: linkedPlan,
              loading: planLoading,
              lookupError: planLookupError,
            });
            if (!notice) return null;
            const tone =
              notice.kind === 'error' || notice.kind === 'unavailable'
                ? 'text-amber-700 dark:text-amber-300'
                : notice.kind === 'free'
                  ? 'text-slate-500 dark:text-slate-400'
                  : 'text-indigo-600 dark:text-indigo-300';
            return (
              <p className={`text-center text-xs ${tone}`}>
                {notice.lead}
                {notice.title && (
                  <>
                    {' '}
                    <span className="font-semibold">{notice.title}</span>
                  </>
                )}
                {notice.detail && <> · {notice.detail}</>}
              </p>
            );
          })()}

          <div className="flex flex-col items-center gap-3">
            {phase === 'active' ? (
              <>
                <Button
                  variant="secondary"
                  className="px-6 py-3.5 text-base"
                  loading={busy}
                  onClick={() => void pause()}
                >
                  Pause study time
                </Button>
                <Button
                  variant="danger"
                  className="px-6 py-3.5 text-base"
                  loading={busy}
                  onClick={() => void stop()}
                >
                  <ClockIcon className="h-5 w-5" />
                  Stop &amp; review
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={busy}
                  onClick={() => setCancelOpen(true)}
                >
                  Cancel session
                </Button>
              </>
            ) : phase === 'paused' ? (
              <>
                <Button
                  className="px-6 py-3.5 text-base"
                  loading={busy}
                  onClick={() => void resume()}
                >
                  Resume study time
                </Button>
                <Button
                  variant="danger"
                  className="px-6 py-3.5 text-base"
                  loading={busy}
                  onClick={() => void stop()}
                >
                  <ClockIcon className="h-5 w-5" />
                  Stop &amp; review
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={busy}
                  onClick={() => setCancelOpen(true)}
                >
                  Discard session
                </Button>
              </>
            ) : phase === 'pending-save' ? (
              <>
                <Button
                  variant="secondary"
                  className="px-6 py-3.5 text-base"
                  loading={busy}
                  onClick={() => setSaveOpen(true)}
                >
                  Continue saving
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={busy}
                  onClick={() => setCancelOpen(true)}
                >
                  Discard session
                </Button>
              </>
            ) : (
              <Button
                className="px-6 py-3.5 text-base"
                loading={busy}
                onClick={() => void start(null)}
              >
                <ClockIcon className="h-5 w-5" />
                Start Study
              </Button>
            )}
            <p className="text-center text-xs text-slate-500 dark:text-slate-400">
              {phase === 'active'
                ? 'Only you can pause or stop your session. Closing the app will not stop it.'
                : phase === 'paused'
                  ? 'Paused time is not counted. It stays paused until you press Resume.'
                  : phase === 'pending-save'
                    ? 'Session stopped and awaiting save. Reopen “Continue saving” to finish.'
                    : 'One unresolved session at a time. It survives refreshes and disconnections.'}
            </p>
          </div>
        </div>
      </Card>

      <PlanStudyPicker
        disabled={!idle}
        busy={busy}
        reloadToken={reloadToken}
        onStart={(planId) => void start(planId)}
      />

      <Modal
        open={saveOpen && pendingSave !== null}
        title="Save your study session"
        onClose={() => setSaveOpen(false)}
      >
        {pendingSave && (
          <>
            <p className="mb-4 text-sm text-slate-500 dark:text-slate-400">
              Review the details. The activity is saved only when you submit — you can retry safely
              if the connection fails.
            </p>
            {planLookupError && linkedPlanId && (
              <div className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200">
                <span>Linked plan details could not be loaded.</span>
                <Button type="button" variant="secondary" onClick={() => setReloadToken((token) => token + 1)}>
                  Retry
                </Button>
              </div>
            )}
            {planLoading && linkedPlanId ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">Loading plan details…</p>
            ) : (
              <SessionSaveForm
                session={pendingSave}
                plan={linkedPlan}
                submitting={busy}
                onCancel={() => setSaveOpen(false)}
                onSubmit={async (values, markCompleted) => {
                  const saved = await save(values, markCompleted);
                  if (saved) {
                    setSaveOpen(false);
                    setReloadToken((token) => token + 1);
                  }
                  return saved;
                }}
              />
            )}
          </>
        )}
      </Modal>

      <Modal
        open={cancelOpen && phase !== 'idle'}
        title="Discard study session?"
        onClose={() => setCancelOpen(false)}
      >
        <p className="text-sm text-slate-500 dark:text-slate-400">
          This removes the session from both members&apos; Study Room history. No activity will be
          saved, and no planned session changes. This cannot be undone.
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={() => setCancelOpen(false)}>
            Keep session
          </Button>
          <Button
            type="button"
            variant="danger"
            loading={busy}
            onClick={() => void confirmCancel()}
          >
            Discard session
          </Button>
        </div>
      </Modal>

      {loading ? (
        <p className="text-sm text-slate-500 dark:text-slate-400">Loading your study room…</p>
      ) : (
        <RecentStudySessions
          sessions={recentSessions}
          selfId={profile.id}
          partnerName={partner?.display_name ?? null}
        />
      )}

      <button
        type="button"
        onClick={() => void refresh()}
        className="text-xs font-medium text-indigo-600 underline dark:text-indigo-300"
      >
        Refresh status
      </button>
    </div>
  );
}
