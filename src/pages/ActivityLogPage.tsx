import { useEffect, useState } from 'react';
import { useSession } from '../context/SessionContext';
import { useToast } from '../context/ToastContext';
import { supabase } from '../lib/supabase';
import { friendlyMessage } from '../lib/errors';
import { useRefreshOnVisible } from '../lib/useVisibilityRefresh';
import { notifyActivitiesChanged } from '../lib/activityEvents';
import { formatDuration } from '../lib/dates';
import { SKILLS, SKILL_LABELS, type Skill } from '../lib/constants';
import { sumMinutes } from '../lib/progress';
import type { Activity, ActivityInsert } from '../types/database';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { EmptyState, ErrorState } from '../components/ui/EmptyState';
import { Modal } from '../components/ui/Modal';
import { PlusIcon } from '../components/ui/Icons';
import { ActivityForm, type ActivityFormValues } from '../components/activity/ActivityForm';
import { ActivityRow } from '../components/activity/ActivityRow';
import {
  activityDeletionMessage,
  hasOtherCompletionActivity,
} from '../lib/activityDeletionMessage';

export function ActivityLogPage() {
  const { profile } = useSession();
  const { showToast } = useToast();
  const [activities, setActivities] = useState<Activity[]>([]);
  const [loading, setLoading] = useState(true);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Activity | null>(null);
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<Activity | null>(null);
  const [filter, setFilter] = useState<Skill | 'all'>('all');
  // Re-read on return so a partner's changes are visible without a reload.
  const [refreshKey, setRefreshKey] = useState(0);
  useRefreshOnVisible(() => {
    setRefreshKey((key) => key + 1);
  });

  useEffect(() => {
    if (!profile) return;
    let active = true;
    setLoading(true);
    setLoadError(null);
    void (async () => {
      try {
        // RLS allows reading the partner's rows too, so filter explicitly.
        const { data, error } = await supabase
          .from('activities')
          .select('*')
          .eq('user_id', profile.id)
          .order('activity_date', { ascending: false })
          .order('created_at', { ascending: false });
        if (!active) return;
        if (error) throw error;
        setActivities(data ?? []);
      } catch (error) {
        // Keep the last validated list; a failed fetch is not an empty log.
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

  if (!profile) return null;

  const visibleActivities =
    filter === 'all' ? activities : activities.filter((activity) => activity.skill === filter);

  const openCreate = () => {
    setEditing(null);
    setFormOpen(true);
  };

  const openEdit = (activity: Activity) => {
    setEditing(activity);
    setFormOpen(true);
  };

  const save = async (values: ActivityFormValues) => {
    setBusy(true);
    try {
      if (editing) {
        const { data, error } = await supabase
          .from('activities')
          .update(values)
          .eq('id', editing.id)
          .eq('user_id', profile.id)
          .select()
          .single();
        if (error) throw error;
        setActivities((current) =>
          current.map((activity) => (activity.id === editing.id ? data : activity)),
        );
        notifyActivitiesChanged();
        showToast('Activity updated.', 'success');
      } else {
        const record: ActivityInsert = { ...values, user_id: profile.id };
        const { data, error } = await supabase
          .from('activities')
          .insert(record)
          .select()
          .single();
        if (error) throw error;
        setActivities((current) => [data, ...current]);
        notifyActivitiesChanged();
        showToast('Activity saved.', 'success');
      }
      setFormOpen(false);
      setEditing(null);
    } catch (error) {
      showToast(friendlyMessage(error), 'error');
    } finally {
      setBusy(false);
    }
  };

  const confirmDelete = async () => {
    const activity = deleting;
    if (!activity || busy) return;
    setBusy(true);
    try {
      const outcome = activityDeletionMessage({
        hasPlanLink: activity.planned_session_id !== null,
        marksPlanCompleted: activity.marks_plan_completed,
        hasOtherCompletionActivity: hasOtherCompletionActivity(
          activities,
          activity.id,
          activity.planned_session_id,
        ),
      });
      const { error } = await supabase
        .from('activities')
        .delete()
        .eq('id', activity.id)
        .eq('user_id', profile.id);
      if (error) throw error;
      setActivities((current) => current.filter((item) => item.id !== activity.id));
      // The database reconciles the linked plan in this same DELETE transaction.
      // Invalidate any mounted plan/dashboard view so it re-reads both tables.
      notifyActivitiesChanged();
      showToast(outcome.success, 'success');
      setDeleting(null);
    } catch (error) {
      showToast(friendlyMessage(error), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="mb-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-indigo-600 dark:text-indigo-300">
            Your record
          </p>
          <h2 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Activity Log
          </h2>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            {activities.length} recorded {activities.length === 1 ? 'activity' : 'activities'} ·{' '}
            {formatDuration(sumMinutes(activities))} all time
          </p>
        </div>
        <Button onClick={openCreate}>
          <PlusIcon className="h-4 w-4" />
          Add activity
        </Button>
      </div>

      {!loading && activities.length > 0 && (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Filter activities by skill">
          {(['all', ...SKILLS] as const).map((skill) => {
            const active = filter === skill;
            const count = skill === 'all' ? activities.length : activities.filter((a) => a.skill === skill).length;
            return (
              <button
                key={skill}
                type="button"
                aria-pressed={active}
                onClick={() => setFilter(skill)}
                className={`min-h-10 rounded-full border px-3 py-1.5 text-xs font-medium transition-all duration-200 active:scale-95 md:min-h-0 ${
                  active
                    ? 'border-indigo-600 bg-indigo-600 text-white shadow-sm shadow-indigo-600/20'
                    : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                }`}
              >
                {skill === 'all' ? 'All' : SKILL_LABELS[skill]}
                <span className={active ? 'ml-1.5 text-white/80' : 'ml-1.5 text-slate-400'}>
                  {count}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {loading ? (
        <p className="text-sm text-slate-500 dark:text-slate-400">Loading activities…</p>
      ) : (
        <>
          {loadError &&
            (activities.length === 0 ? (
              <ErrorState
                message={loadError}
                onRetry={() => setRefreshKey((key) => key + 1)}
              />
            ) : (
              <ErrorState
                message={loadError}
                onRetry={() => setRefreshKey((key) => key + 1)}
                compact
              />
            ))}
          {activities.length === 0 && !loadError ? (
            <EmptyState
              title="No activities recorded"
              description="Add a completed reading, listening, speaking or writing session."
              action={<Button onClick={openCreate}>Add your first activity</Button>}
            />
          ) : activities.length > 0 ? (
            visibleActivities.length === 0 ? (
              <EmptyState
                title={`No ${SKILL_LABELS[filter as Skill].toLowerCase()} activities yet`}
                description="Try a different skill filter, or add a new activity."
                action={
                  <Button variant="secondary" onClick={() => setFilter('all')}>
                    Show all activities
                  </Button>
                }
              />
            ) : (
              <Card>
                <ul className="space-y-2">
                  {visibleActivities.map((activity) => (
                    <ActivityRow
                      key={activity.id}
                      activity={activity}
                      onEdit={openEdit}
                      onDelete={setDeleting}
                    />
                  ))}
                </ul>
              </Card>
            )
          ) : null}
        </>
      )}

      <Modal
        open={formOpen}
        title={editing ? 'Edit activity' : 'Add a completed activity'}
        onClose={() => {
          setFormOpen(false);
          setEditing(null);
        }}
      >
        <ActivityForm
          initial={
            editing
              ? {
                  skill: editing.skill,
                  title: editing.title,
                  duration_minutes: editing.duration_minutes,
                  activity_date: editing.activity_date,
                  notes: editing.notes ?? '',
                  source_url: editing.source_url ?? '',
                }
              : undefined
          }
          submitting={busy}
          onSubmit={save}
          onCancel={() => {
            setFormOpen(false);
            setEditing(null);
          }}
        />
      </Modal>

      <Modal
        open={deleting !== null}
        title="Delete activity?"
        onClose={() => setDeleting(null)}
      >
        {deleting && (
          <>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              {activityDeletionMessage({
                hasPlanLink: deleting.planned_session_id !== null,
                marksPlanCompleted: deleting.marks_plan_completed,
                hasOtherCompletionActivity: hasOtherCompletionActivity(
                  activities,
                  deleting.id,
                  deleting.planned_session_id,
                ),
              }).detail}
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <Button type="button" variant="secondary" onClick={() => setDeleting(null)}>
                Keep activity
              </Button>
              <Button type="button" variant="danger" loading={busy} onClick={() => void confirmDelete()}>
                Delete activity
              </Button>
            </div>
          </>
        )}
      </Modal>
    </div>
  );
}
