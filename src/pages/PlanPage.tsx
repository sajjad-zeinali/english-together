import { useEffect, useState } from 'react';
import { useSession } from '../context/SessionContext';
import { useToast } from '../context/ToastContext';
import { supabase } from '../lib/supabase';
import { friendlyMessage } from '../lib/errors';
import { planDateGroupLabel, toLocalDateString } from '../lib/dates';
import { buildActivityInsertFromPlan } from '../lib/planLogging';
import { sumPlanMinutes } from '../lib/planProgress';
import { useRefreshOnVisible } from '../lib/useVisibilityRefresh';
import { ACTIVITIES_CHANGED_EVENT, notifyActivitiesChanged } from '../lib/activityEvents';
import type { Activity, PlannedSession } from '../types/database';
import { Button } from '../components/ui/Button';
import { Card, CardTitle } from '../components/ui/Card';
import { EmptyState, ErrorState } from '../components/ui/EmptyState';
import { Modal } from '../components/ui/Modal';
import { PlusIcon } from '../components/ui/Icons';
import { PlanForm, type PlanFormValues } from '../components/plan/PlanForm';
import { PlanRow } from '../components/plan/PlanRow';
import { ActivityForm, type ActivityFormValues } from '../components/activity/ActivityForm';
import { WeeklyPlannerPanel } from '../components/planner/WeeklyPlannerPanel';

export function PlanPage() {
  const { profile } = useSession();
  const { showToast } = useToast();
  const [sessions, setSessions] = useState<PlannedSession[]>([]);
  const [loading, setLoading] = useState(true);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<PlannedSession | null>(null);
  const [logSession, setLogSession] = useState<PlannedSession | null>(null);
  const [busy, setBusy] = useState(false);
  const [plannerOpen, setPlannerOpen] = useState(false);
  const [linkedMinutes, setLinkedMinutes] = useState<Record<string, number>>({});
  const [refreshKey, setRefreshKey] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [progressError, setProgressError] = useState<string | null>(null);

  useRefreshOnVisible(() => setRefreshKey((key) => key + 1));

  // Activity Log writes are the source of truth for plan progress. Re-read
  // plans and linked minutes after a successful Activity create/edit/delete;
  // the database has already reconciled completed/logged_at in that write.
  useEffect(() => {
    const refresh = () => setRefreshKey((key) => key + 1);
    window.addEventListener(ACTIVITIES_CHANGED_EVENT, refresh);
    return () => window.removeEventListener(ACTIVITIES_CHANGED_EVENT, refresh);
  }, []);

  useEffect(() => {
    if (!profile) return;
    let active = true;
    setLoading(true);
    setLoadError(null);
    void (async () => {
      try {
        const { data, error } = await supabase
          .from('planned_sessions')
          .select('*')
          .eq('user_id', profile.id)
          .order('planned_date', { ascending: true })
          .order('created_at', { ascending: true });
        if (!active) return;
        if (error) throw error;
        setSessions(data ?? []);
      } catch (error) {
        // Keep the last validated list; a failed fetch is not an empty plan.
        if (active) {
          const message = friendlyMessage(error);
          showToast(message, 'error');
          setLoadError(message);
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [profile, showToast, refreshKey]);

  // Cumulative progress comes only from successfully saved Activities. RLS
  // exposes partner rows too, so filter by the current user explicitly.
  useEffect(() => {
    if (!profile) return;
    let active = true;
    setProgressError(null);
    void (async () => {
      try {
        const { data, error } = await supabase
          .from('activities')
          .select('user_id, planned_session_id, duration_minutes')
          .eq('user_id', profile.id)
          .not('planned_session_id', 'is', null);
        if (!active) return;
        if (error) throw error;
        const rows = (data ?? []) as Pick<Activity, 'user_id' | 'planned_session_id' | 'duration_minutes'>[];
        const totals: Record<string, number> = {};
        for (const plan of sessions) {
          totals[plan.id] = sumPlanMinutes(rows, plan.id, profile.id);
        }
        setLinkedMinutes(totals);
      } catch {
        // Keep the last known totals; progress is unavailable, not zero.
        if (active) setProgressError('We couldn’t load accumulated study time.');
      }
    })();
    return () => {
      active = false;
    };
  }, [profile, sessions, refreshKey]);

  if (!profile) return null;

  // logged_at is database-owned. Deleting the completion-marking Activity
  // clears it in the same transaction (migration 0010), so the refreshed plan
  // rows are the authoritative source for the Logged badge and re-study access.
  const loggedIds = new Set(
    sessions.filter((session) => Boolean(session.logged_at)).map((session) => session.id),
  );

  const openCreate = () => {
    setEditing(null);
    setFormOpen(true);
  };

  const openEdit = (session: PlannedSession) => {
    setEditing(session);
    setFormOpen(true);
  };

  // Called only after a confirmed successful import. Imported rows come
  // straight from the planned_sessions insert; no activity is created and no
  // existing row is touched. Return to the normal My Plan view afterwards.
  const handleImportComplete = (rows: PlannedSession[]) => {
    setSessions((current) => [...current, ...rows]);
    setPlannerOpen(false);
  };

  const savePlan = async (values: PlanFormValues) => {
    setBusy(true);
    try {
      if (editing) {
        const { error } = await supabase
          .from('planned_sessions')
          .update(values)
          .eq('id', editing.id)
          .eq('user_id', profile.id);
        if (error) throw error;
        setSessions((current) =>
          current.map((session) => (session.id === editing.id ? { ...session, ...values } : session)),
        );
        showToast('Planned session updated.', 'success');
      } else {
        const { data, error } = await supabase
          .from('planned_sessions')
          .insert({ ...values, user_id: profile.id })
          .select()
          .single();
        if (error) throw error;
        setSessions((current) => [...current, data]);
        showToast('Session added to your plan.', 'success');
      }
      setFormOpen(false);
      setEditing(null);
    } catch (error) {
      showToast(friendlyMessage(error), 'error');
    } finally {
      setBusy(false);
    }
  };

  const removePlan = async (session: PlannedSession) => {
    if (busy || !window.confirm(`Delete "${session.title}" from your plan?`)) return;
    setBusy(true);
    try {
      const { error } = await supabase
        .from('planned_sessions')
        .delete()
        .eq('id', session.id)
        .eq('user_id', profile.id);
      if (error) throw error;
      setSessions((current) => current.filter((item) => item.id !== session.id));
      showToast('Planned session deleted.', 'success');
    } catch (error) {
      showToast(friendlyMessage(error), 'error');
    } finally {
      setBusy(false);
    }
  };

  const toggleComplete = async (session: PlannedSession) => {
    if (busy) return;
    if (loggedIds.has(session.id)) {
      showToast('A logged session cannot be returned to pending.', 'error');
      return;
    }
    const completed = !session.completed;
    setBusy(true);
    try {
      const { error } = await supabase
        .from('planned_sessions')
        .update({ completed })
        .eq('id', session.id)
        .eq('user_id', profile.id);
      if (error) throw error;
      setSessions((current) =>
        current.map((item) => (item.id === session.id ? { ...item, completed } : item)),
      );
    } catch (error) {
      showToast(friendlyMessage(error), 'error');
    } finally {
      setBusy(false);
    }
  };

  // One atomic insert: the database links the plan and marks it completed.
  const logActivity = async (values: ActivityFormValues) => {
    if (!logSession || busy || logSession.completed || loggedIds.has(logSession.id)) return;
    const session = logSession;
    setBusy(true);
    try {
      const record = buildActivityInsertFromPlan(session, values);
      const { error } = await supabase.from('activities').insert(record);
      if (error) throw error;

      // The database owns logged_at. Re-read both tables from the shared
      // notification instead of patching local rows with a client timestamp.
      notifyActivitiesChanged();
      showToast('Activity logged. It now counts toward your week.', 'success');
      setLogSession(null);
    } catch (error) {
      showToast(friendlyMessage(error), 'error');
    } finally {
      setBusy(false);
    }
  };

  const pending = sessions.filter((session) => !session.completed);
  const completed = sessions.filter((session) => session.completed);
  const plannedMinutes = sessions.reduce((sum, session) => sum + session.duration_minutes, 0);

  const today = toLocalDateString(new Date());
  const tomorrowDate = new Date();
  tomorrowDate.setDate(tomorrowDate.getDate() + 1);
  const tomorrow = toLocalDateString(tomorrowDate);

  const grouped = pending.reduce<Record<string, PlannedSession[]>>((groups, session) => {
    const key = session.planned_date ?? 'none';
    (groups[key] ??= []).push(session);
    return groups;
  }, {});
  const groupKeys = Object.keys(grouped).sort((a, b) => {
    if (a === 'none') return 1;
    if (b === 'none') return -1;
    return a.localeCompare(b);
  });
  const groupLabel = (key: string) => planDateGroupLabel(key, today, tomorrow);
  const fetchError = loadError ?? progressError;
  const retryLoad = () => setRefreshKey((key) => key + 1);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="mb-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-indigo-600 dark:text-indigo-300">
            Learning plan
          </p>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            My Plan
          </h1>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            Saved activities count toward your week. Checklist completion and focus time are separate.
          </p>
        </div>
        <Button onClick={openCreate}>
          <PlusIcon className="h-4 w-4" />
          Add session
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-3 min-[380px]:grid-cols-3">
        {[
          { label: 'Pending', value: String(pending.length) },
          { label: 'Completed', value: String(completed.length) },
          { label: 'Planned time', value: `${plannedMinutes} min` },
        ].map((stat) => (
          <div
            key={stat.label}
            className="et-rise rounded-xl border border-slate-200/80 bg-white/70 px-3 py-3 text-center dark:border-slate-800 dark:bg-slate-900/60"
          >
            <p className="text-lg font-semibold tabular-nums text-slate-900 dark:text-white">{stat.value}</p>
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">{stat.label}</p>
          </div>
        ))}
      </div>

      <Card>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle>Weekly planner</CardTitle>
            <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
              Review your recent activity, copy a ready-made AI prompt, or import a prepared JSON plan — all without leaving My Plan.
            </p>
          </div>
          <Button
            variant="secondary"
            onClick={() => setPlannerOpen((open) => !open)}
            aria-expanded={plannerOpen}
          >
            {plannerOpen ? 'Hide planner' : 'Plan Next Week'}
          </Button>
        </div>
        {plannerOpen && (
          <WeeklyPlannerPanel
            profile={profile}
            sessions={sessions}
            onImported={handleImportComplete}
          />
        )}
      </Card>

      {loading ? (
        <p className="text-sm text-slate-500 dark:text-slate-400">Loading your plan…</p>
      ) : (
        <>
          {fetchError &&
            (sessions.length === 0 ? (
              <ErrorState message={fetchError} onRetry={retryLoad} />
            ) : (
              <ErrorState message={fetchError} onRetry={retryLoad} compact />
            ))}
          {sessions.length === 0 && !fetchError ? (
            <EmptyState
              title="Your plan is empty"
              description="Add a session with any duration and an optional date."
              action={<Button onClick={openCreate}>Add your first session</Button>}
            />
          ) : sessions.length > 0 ? (
            <div className="space-y-6">
              <Card>
                <h3 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  Pending ({pending.length})
                </h3>
                {pending.length === 0 ? (
                  <p className="text-sm text-slate-500 dark:text-slate-400">Nothing pending. Nice work.</p>
                ) : (
                  <div className="space-y-5">
                    {groupKeys.map((key) => (
                      <div key={key}>
                        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500">
                          {groupLabel(key)}
                        </p>
                        <ul className="space-y-2">
                          {grouped[key].map((session) => (
                            <PlanRow
                              key={session.id}
                              session={session}
                              onEdit={openEdit}
                              onDelete={(item) => void removePlan(item)}
                              onToggleComplete={(item) => void toggleComplete(item)}
                              onLogActivity={setLogSession}
                              logged={loggedIds.has(session.id)}
                              progressMinutes={linkedMinutes[session.id] ?? 0}
                            />
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>
                )}
              </Card>

              {completed.length > 0 && (
                <Card>
                  <h3 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    Completed ({completed.length})
                  </h3>
                  <ul className="space-y-2">
                    {completed.map((session) => (
                      <PlanRow
                        key={session.id}
                        session={session}
                        onEdit={openEdit}
                        onDelete={(item) => void removePlan(item)}
                        onToggleComplete={(item) => void toggleComplete(item)}
                        onLogActivity={setLogSession}
                        logged={loggedIds.has(session.id)}
                        progressMinutes={linkedMinutes[session.id] ?? 0}
                      />
                    ))}
                  </ul>
                </Card>
              )}
            </div>
          ) : null}
        </>
      )}

      <Modal
        open={formOpen}
        title={editing ? 'Edit planned session' : 'Add a planned session'}
        onClose={() => {
          setFormOpen(false);
          setEditing(null);
        }}
      >
        <PlanForm
          initial={editing ?? undefined}
          submitting={busy}
          lockComplete={Boolean(editing && loggedIds.has(editing.id))}
          onSubmit={savePlan}
          onCancel={() => {
            setFormOpen(false);
            setEditing(null);
          }}
        />
      </Modal>

      <Modal
        open={logSession !== null}
        title="Log this activity"
        onClose={() => setLogSession(null)}
      >
        {logSession && (
          <>
            <p className="mb-4 text-sm text-slate-500 dark:text-slate-400">
              Confirm the details below. The activity is saved only when you submit.
            </p>
            <ActivityForm
              initial={{
                skill: logSession.skill,
                title: logSession.title,
                duration_minutes: logSession.duration_minutes,
                activity_date: logSession.planned_date ?? toLocalDateString(new Date()),
              }}
              submitLabel="Confirm activity"
              submitting={busy}
              onSubmit={logActivity}
              onCancel={() => setLogSession(null)}
            />
          </>
        )}
      </Modal>
    </div>
  );
}
