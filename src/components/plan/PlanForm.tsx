import { useState, type FormEvent } from 'react';
import { SKILLS, SKILL_LABELS, type Skill } from '../../lib/constants';
import { Button } from '../ui/Button';
import { Field, inputClass } from '../ui/Field';
import { JalaliDatePicker } from '../ui/JalaliDatePicker';
import type { PlannedSession } from '../../types/database';

export interface PlanFormValues {
  skill: Skill;
  title: string;
  duration_minutes: number;
  planned_date: string | null;
  completed: boolean;
}

interface PlanFormProps {
  initial?: PlannedSession;
  submitting?: boolean;
  /** A logged plan stays completed; its completion checkbox is locked. */
  lockComplete?: boolean;
  onSubmit: (values: PlanFormValues) => void | Promise<void>;
  onCancel: () => void;
}

export function PlanForm({
  initial,
  submitting = false,
  lockComplete = false,
  onSubmit,
  onCancel,
}: PlanFormProps) {
  const [skill, setSkill] = useState<Skill>(initial?.skill ?? 'reading');
  const [title, setTitle] = useState(initial?.title ?? '');
  const [duration, setDuration] = useState(String(initial?.duration_minutes ?? 30));
  const [plannedDate, setPlannedDate] = useState(initial?.planned_date ?? '');
  const [completed, setCompleted] = useState(initial?.completed ?? false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const next: Record<string, string> = {};
    const minutes = Number(duration);
    if (!title.trim()) next.title = 'Enter a session title.';
    if (!Number.isInteger(minutes) || minutes <= 0) next.duration = 'Enter a positive number of minutes.';

    setErrors(next);
    if (Object.keys(next).length > 0) return;

    await onSubmit({
      skill,
      title: title.trim(),
      duration_minutes: minutes,
      planned_date: plannedDate || null,
      completed: lockComplete ? true : completed,
    });
  };

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <Field label="Skill" htmlFor="plan-skill">
        <select
          id="plan-skill"
          className={inputClass}
          value={skill}
          onChange={(event) => setSkill(event.target.value as Skill)}
        >
          {SKILLS.map((value) => (
            <option key={value} value={value}>
              {SKILL_LABELS[value]}
            </option>
          ))}
        </select>
      </Field>

      <Field label="Session title" htmlFor="plan-title" error={errors.title}>
        <input
          id="plan-title"
          type="text"
          maxLength={200}
          className={inputClass}
          placeholder="e.g. Listen to a short podcast episode"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
        />
      </Field>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field
          label="Duration (minutes)"
          htmlFor="plan-duration"
          error={errors.duration}
          hint="Any length is fine."
        >
          <input
            id="plan-duration"
            type="number"
            min="1"
            step="1"
            inputMode="numeric"
            className={inputClass}
            value={duration}
            onChange={(event) => setDuration(event.target.value)}
          />
        </Field>

        <Field label="Planned date (optional)" htmlFor="plan-date" hint="Choose a date in the Jalali calendar.">
          <JalaliDatePicker
            id="plan-date"
            value={plannedDate}
            onChange={setPlannedDate}
            optional
          />
        </Field>
      </div>

      <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-200">
        <input
          type="checkbox"
          className="h-4 w-4 rounded border-slate-300 accent-indigo-600"
          checked={lockComplete ? true : completed}
          disabled={lockComplete}
          onChange={(event) => setCompleted(event.target.checked)}
        />
        Mark as complete (this does not add learning time)
      </label>

      <div className="flex justify-end gap-2 pt-2">
        <Button type="button" variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" loading={submitting}>
          {initial ? 'Save changes' : 'Add to plan'}
        </Button>
      </div>
    </form>
  );
}
