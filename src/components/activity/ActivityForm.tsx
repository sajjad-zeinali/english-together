import { useState, type FormEvent } from 'react';
import { SKILLS, SKILL_LABELS, type Skill } from '../../lib/constants';
import { toLocalDateString } from '../../lib/dates';
import { normalizeSourceUrl } from '../../lib/activityUrl';
import { Button } from '../ui/Button';
import { Field, inputClass } from '../ui/Field';
import { JalaliDatePicker } from '../ui/JalaliDatePicker';

export interface ActivityFormValues {
  skill: Skill;
  title: string;
  duration_minutes: number;
  activity_date: string;
  notes: string;
  source_url: string;
}

interface ActivityFormProps {
  initial?: Partial<ActivityFormValues>;
  submitLabel?: string;
  submitting?: boolean;
  onSubmit: (values: ActivityFormValues) => void | Promise<void>;
  onCancel: () => void;
}

export function ActivityForm({
  initial,
  submitLabel = 'Save activity',
  submitting = false,
  onSubmit,
  onCancel,
}: ActivityFormProps) {
  const [skill, setSkill] = useState<Skill>(initial?.skill ?? 'reading');
  const [title, setTitle] = useState(initial?.title ?? '');
  const [duration, setDuration] = useState(String(initial?.duration_minutes ?? 30));
  const [date, setDate] = useState(initial?.activity_date ?? toLocalDateString(new Date()));
  const [notes, setNotes] = useState(initial?.notes ?? '');
  const [sourceUrl, setSourceUrl] = useState(initial?.source_url ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const next: Record<string, string> = {};
    const minutes = Number(duration);

    if (!title.trim()) next.title = 'Enter an activity title.';
    if (!Number.isInteger(minutes) || minutes <= 0) next.duration = 'Enter a positive number of minutes.';
    if (!date) next.date = 'Choose an activity date.';
    const normalizedUrl = normalizeSourceUrl(sourceUrl);
    if (normalizedUrl === null) {
      next.sourceUrl = 'Enter a valid http or https URL, or leave this empty.';
    }

    setErrors(next);
    if (Object.keys(next).length > 0) return;

    await onSubmit({
      skill,
      title: title.trim(),
      duration_minutes: minutes,
      activity_date: date,
      notes: notes.trim(),
      source_url: normalizedUrl ?? '',
    });
  };

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Skill" htmlFor="activity-skill">
          <select
            id="activity-skill"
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

        <Field label="Duration (minutes)" htmlFor="activity-duration" error={errors.duration}>
          <input
            id="activity-duration"
            type="number"
            min="1"
            step="1"
            inputMode="numeric"
            className={inputClass}
            value={duration}
            onChange={(event) => setDuration(event.target.value)}
          />
        </Field>
      </div>

      <Field label="Activity title" htmlFor="activity-title" error={errors.title}>
        <input
          id="activity-title"
          type="text"
          maxLength={200}
          className={inputClass}
          placeholder="e.g. Read two articles about climate"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
        />
      </Field>

      <Field label="Activity date" htmlFor="activity-date" error={errors.date} hint="Choose a date in the Jalali calendar.">
        <JalaliDatePicker id="activity-date" value={date} onChange={setDate} />
      </Field>

      <Field label="Notes (optional)" htmlFor="activity-notes">
        <textarea
          id="activity-notes"
          rows={3}
          maxLength={2000}
          className={inputClass}
          placeholder="What did you learn?"
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
        />
      </Field>

      <Field label="Source URL (optional)" htmlFor="activity-url" error={errors.sourceUrl}>
        <input
          id="activity-url"
          type="url"
          className={inputClass}
          placeholder="https://…"
          value={sourceUrl}
          onChange={(event) => setSourceUrl(event.target.value)}
        />
      </Field>

      <div className="flex justify-end gap-2 pt-2">
        <Button type="button" variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" loading={submitting}>
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}
