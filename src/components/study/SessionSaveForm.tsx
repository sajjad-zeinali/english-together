import { useEffect, useState, type FormEvent } from 'react';
import { Button } from '../ui/Button';
import { Field, inputClass } from '../ui/Field';
import { JalaliDatePicker } from '../ui/JalaliDatePicker';
import { SKILLS, SKILL_LABELS, type Skill } from '../../lib/constants';
import { formatDuration, toLocalDateString } from '../../lib/dates';
import {
  clearStudyDraft,
  finalDurationMinutes,
  readStudyDraft,
  saveStudyDraft,
  validateSaveValues,
  type SaveStudyValues,
} from '../../lib/studyRoom';
import type { StudySession } from '../../types/database';

interface SessionSaveFormProps {
  session: StudySession;
  submitting: boolean;
  onSubmit: (values: SaveStudyValues) => Promise<boolean>;
  onCancel: () => void;
}

function defaultDate(session: StudySession): string {
  const ended = session.ended_at ? new Date(session.ended_at) : new Date();
  return Number.isNaN(ended.getTime()) ? toLocalDateString(new Date()) : toLocalDateString(ended);
}

export function SessionSaveForm({
  session,
  submitting,
  onSubmit,
  onCancel,
}: SessionSaveFormProps) {
  const draft = readStudyDraft(session.id);
  const [title, setTitle] = useState(draft?.title ?? '');
  const [skill, setSkill] = useState<Skill>(draft?.skill ?? 'reading');
  const [date, setDate] = useState(draft?.activity_date ?? defaultDate(session));
  const [error, setError] = useState<string | null>(null);

  const values: SaveStudyValues = { title, skill, activity_date: date };
  useEffect(() => {
    saveStudyDraft(session.id, values);
    // Values change on every keystroke; that is intentional for refresh safety.
  }, [session.id, title, skill, date]);

  // Prefer the database's authoritative value; derive only for legacy rows.
  const minutes = finalDurationMinutes(session);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const invalid = validateSaveValues(values);
    if (invalid) {
      setError(invalid);
      return;
    }
    setError(null);
    const saved = await onSubmit({ ...values, title: title.trim() });
    if (saved) clearStudyDraft(session.id);
    else setError('Save failed. Your answers are kept — please try again.');
  };

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 dark:border-slate-700 dark:bg-slate-800/60">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
          Final duration
        </p>
        <p className="mt-1 text-xl font-semibold tabular-nums text-slate-900 dark:text-white">
          {formatDuration(minutes)}
        </p>
        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
          Calculated from the server start and stop timestamps. Minimum one minute.
        </p>
      </div>

      <Field label="Study title" htmlFor="study-title" error={error ?? undefined}>
        <input
          id="study-title"
          type="text"
          maxLength={200}
          className={inputClass}
          placeholder="e.g. Read two articles about climate"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
        />
      </Field>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Skill" htmlFor="study-skill">
          <select
            id="study-skill"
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

        <Field
          label="Activity date"
          htmlFor="study-date"
          hint="Choose a date in the Jalali calendar."
        >
          <JalaliDatePicker id="study-date" value={date} onChange={setDate} />
        </Field>
      </div>

      <div className="flex justify-end gap-2 pt-2">
        <Button type="button" variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" loading={submitting}>
          Save to Activity Log
        </Button>
      </div>
    </form>
  );
}
