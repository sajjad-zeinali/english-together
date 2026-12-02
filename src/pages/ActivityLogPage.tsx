import { useEffect, useState } from 'react';
import { useSession } from '../context/SessionContext';
import { useToast } from '../context/ToastContext';
import { supabase } from '../lib/supabase';
import { friendlyMessage } from '../lib/errors';
import { formatDuration } from '../lib/dates';
import { sumMinutes } from '../lib/progress';
import type { Activity, ActivityInsert } from '../types/database';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { EmptyState } from '../components/ui/EmptyState';
import { Modal } from '../components/ui/Modal';
import { PlusIcon } from '../components/ui/Icons';
import { ActivityForm, type ActivityFormValues } from '../components/activity/ActivityForm';
import { ActivityRow } from '../components/activity/ActivityRow';

export function ActivityLogPage() {
  const { profile } = useSession();
  const { showToast } = useToast();
  const [activities, setActivities] = useState<Activity[]>([]);
  const [loading, setLoading] = useState(true);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Activity | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!profile) return;
    let active = true;
    setLoading(true);
    void (async () => {
      // RLS allows reading the partner's rows too, so filter explicitly.
      const { data, error } = await supabase
        .from('activities')
        .select('*')
        .eq('user_id', profile.id)
        .order('activity_date', { ascending: false })
        .order('created_at', { ascending: false });
      if (!active) return;
      if (error) showToast(friendlyMessage(error), 'error');
      else setActivities(data ?? []);
      setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, [profile, showToast]);

  if (!profile) return null;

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

  const remove = async (activity: Activity) => {
    if (!window.confirm(`Delete "${activity.title}"?`)) return;
    const { error } = await supabase
      .from('activities')
      .delete()
      .eq('id', activity.id)
      .eq('user_id', profile.id);
    if (error) {
      showToast(friendlyMessage(error), 'error');
      return;
    }
    setActivities((current) => current.filter((item) => item.id !== activity.id));
    showToast('Activity deleted.', 'success');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-semibold text-slate-900 dark:text-slate-100">Activity Log</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {activities.length} recorded {activities.length === 1 ? 'activity' : 'activities'} ·{' '}
            {formatDuration(sumMinutes(activities))} all time
          </p>
        </div>
        <Button onClick={openCreate}>
          <PlusIcon className="h-4 w-4" />
          Add activity
        </Button>
      </div>

      {loading ? (
        <p className="text-sm text-slate-500 dark:text-slate-400">Loading activities…</p>
      ) : activities.length === 0 ? (
        <EmptyState
          title="No activities recorded"
          description="Add a completed reading, listening, speaking or writing session."
          action={<Button onClick={openCreate}>Add your first activity</Button>}
        />
      ) : (
        <Card>
          <ul className="space-y-2">
            {activities.map((activity) => (
              <ActivityRow
                key={activity.id}
                activity={activity}
                onEdit={openEdit}
                onDelete={(item) => void remove(item)}
              />
            ))}
          </ul>
        </Card>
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
    </div>
  );
}
