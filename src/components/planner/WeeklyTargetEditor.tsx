import { useState, type FormEvent } from 'react';
import { useSession } from '../../context/SessionContext';
import { useToast } from '../../context/ToastContext';
import { supabase } from '../../lib/supabase';
import { friendlyMessage } from '../../lib/errors';
import { MAX_WEEKLY_TARGET_MINUTES } from '../../lib/weeklyPlanJson';
import { formatWeeklyTarget } from '../../lib/weeklyPlanPrompt';
import type { Profile } from '../../types/database';
import { Button } from '../ui/Button';
import { Field, inputClass } from '../ui/Field';
import { PencilIcon } from '../ui/Icons';

interface WeeklyTargetEditorProps {
  profile: Profile;
  weeklyTarget: number;
  onSaved: (minutes: number) => void;
}

export function WeeklyTargetEditor({ profile, weeklyTarget, onSaved }: WeeklyTargetEditorProps) {
  const { refresh } = useSession();
  const { showToast } = useToast();
  const [editing, setEditing] = useState(false);
  const [hours, setHours] = useState('0');
  const [minutes, setMinutes] = useState('0');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const open = () => {
    setHours(String(Math.floor(weeklyTarget / 60)));
    setMinutes(String(weeklyTarget % 60));
    setError('');
    setEditing(true);
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    const h = Number(hours);
    const m = Number(minutes);
    if (
      !Number.isInteger(h) || h < 0 ||
      !Number.isInteger(m) || m < 0 || m > 59
    ) {
      setError('Enter whole hours and minutes between 0 and 59.');
      return;
    }
    const total = h * 60 + m;
    if (total < 1 || total > MAX_WEEKLY_TARGET_MINUTES) {
      setError(`The weekly target must be between 1 and ${MAX_WEEKLY_TARGET_MINUTES} minutes.`);
      return;
    }

    setSaving(true);
    try {
      const { error: updateError } = await supabase
        .from('profiles')
        .update({ weekly_target_minutes: total })
        .eq('id', profile.id);
      if (updateError) throw updateError;
      // The same profile record powers the Dashboard, so refresh the context.
      await refresh();
      onSaved(total);
      setEditing(false);
      showToast('Weekly target updated.', 'success');
    } catch (caught) {
      showToast(friendlyMessage(caught), 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="rounded-xl border border-slate-200/80 bg-white/70 p-4 dark:border-slate-800 dark:bg-slate-900/60">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-100">Weekly target</h3>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {formatWeeklyTarget(weeklyTarget)} of focused study per Saturday–Friday week.
          </p>
        </div>
        {!editing && (
          <Button variant="secondary" size="sm" onClick={open}>
            <PencilIcon className="h-4 w-4" />
            Edit target
          </Button>
        )}
      </div>

      {editing && (
        <form onSubmit={save} className="mt-4 flex flex-wrap items-end gap-3" noValidate>
          <Field label="Hours" htmlFor="weekly-target-hours">
            <input
              id="weekly-target-hours"
              type="number"
              min="0"
              step="1"
              inputMode="numeric"
              className={inputClass}
              value={hours}
              onChange={(event) => setHours(event.target.value)}
            />
          </Field>
          <Field label="Minutes" htmlFor="weekly-target-minutes" error={error}>
            <input
              id="weekly-target-minutes"
              type="number"
              min="0"
              max="59"
              step="1"
              inputMode="numeric"
              className={inputClass}
              value={minutes}
              onChange={(event) => setMinutes(event.target.value)}
            />
          </Field>
          <Button type="submit" loading={saving}>
            Save target
          </Button>
          <Button
            type="button"
            variant="secondary"
            onClick={() => setEditing(false)}
            disabled={saving}
          >
            Cancel
          </Button>
        </form>
      )}
    </section>
  );
}
