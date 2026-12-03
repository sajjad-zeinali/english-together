import { useEffect, useMemo, useState } from 'react';
import { useSession } from '../context/SessionContext';
import { useStudyRoom } from '../context/StudyRoomContext';
import { memberStatus } from '../lib/studyRoom';
import { startStudyRoomPolling } from '../lib/studyRoomPolling';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Modal } from '../components/ui/Modal';
import { ClockIcon } from '../components/ui/Icons';
import { MemberPresence } from '../components/study/MemberPresence';
import { StudyTimer } from '../components/study/StudyTimer';
import { SessionSaveForm } from '../components/study/SessionSaveForm';
import { RecentStudySessions } from '../components/study/RecentStudySessions';

export function StudyRoomPage() {
  const { profile, partner } = useSession();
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
    stop,
    save,
    cancel,
  } = useStudyRoom();
  const [saveOpen, setSaveOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);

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

  // Realtime is primary; this slow poll guarantees convergence if a DELETE
  // event is missed or filtered out. Cleanup prevents refreshes after unmount.
  useEffect(() => startStudyRoomPolling(() => refresh()), [refresh]);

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
  const selfStatus = memberStatus(presenceReady ? present.has(profile.id) : true, Boolean(activeSession));
  const partnerStatus = partner
    ? memberStatus(presenceReady && present.has(partner.id), Boolean(partnerActive))
    : null;

  const phase = activeSession ? 'active' : pendingSave ? 'pending-save' : 'idle';

  return (
    <div className="space-y-6">
      <div>
        <p className="mb-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-indigo-600 dark:text-indigo-300">
          Together
        </p>
        <h2 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
          Study Room
        </h2>
        <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
          Study side by side, at your own pace. Your timer keeps running until you stop it.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <MemberPresence
          name={profile.display_name}
          status={selfStatus}
          isSelf
        />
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
            startedAt={activeSession?.started_at ?? null}
            clockOffsetMs={clockOffsetMs}
            finishedMinutes={pendingSave?.duration_minutes ?? null}
          />

          <div className="flex flex-col items-center gap-3">
            {phase === 'active' ? (
              <>
                <Button
                  variant="danger"
                  className="px-6 py-3.5 text-base"
                  loading={busy}
                  onClick={() => void stop()}
                >
                  <ClockIcon className="h-5 w-5" />
                  Stop &amp; Save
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
                onClick={() => void start()}
              >
                <ClockIcon className="h-5 w-5" />
                Start Study
              </Button>
            )}
            <p className="text-center text-xs text-slate-500 dark:text-slate-400">
              {phase === 'active'
                ? 'Only you can stop your session. Closing the app will not pause it.'
                : phase === 'pending-save'
                  ? 'Your session is stopped but not saved yet. Finish the form below.'
                  : 'One active session at a time. It survives refreshes and disconnections.'}
            </p>
          </div>
        </div>
      </Card>

      <Modal
        open={saveOpen && pendingSave !== null}
        title="Save your study session"
        onClose={() => setSaveOpen(false)}
      >
        {pendingSave && (
          <>
            <p className="mb-4 text-sm text-slate-500 dark:text-slate-400">
              Review the details. The activity is saved only when you submit — you can retry
              safely if the connection fails.
            </p>
            <SessionSaveForm
              session={pendingSave}
              submitting={busy}
              onCancel={() => setSaveOpen(false)}
              onSubmit={async (values) => {
                const saved = await save(values);
                if (saved) setSaveOpen(false);
                return saved;
              }}
            />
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
          saved, and this cannot be undone.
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
