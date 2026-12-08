import { useEffect, useState, type FormEvent } from 'react';
import { Button } from '../ui/Button';
import { Field, inputClass } from '../ui/Field';
import { JalaliDatePicker } from '../ui/JalaliDatePicker';
import { SKILLS, SKILL_LABELS, type Skill } from '../../lib/constants';
import { formatDuration, toLocalDateString } from '../../lib/dates';
import {
  clearStudyDraft,
  finalDurationMinutes,
  invalidSaveValueField,
  needsCompletionDecision,
  readStudyDraft,
  saveStudyDraft,
  validateSaveValues,
  type SaveStudyValues,
} from '../../lib/studyRoom';
import type { PlannedSession, StudySession } from '../../types/database';

interface SessionSaveFormProps {
  session: StudySession;
  /** Present only for Study-from-Plan sessions. */
  plan: PlannedSession | null;
  submitting: boolean;
  onSubmit: (values: SaveStudyValues, markCompleted: boolean) => Promise<boolean>;
  onCancel: () => void;
}

export function SessionSaveForm({
  session,
  plan,
  submitting,
  onSubmit,
  onCancel,
}: SessionSaveFormProps) {
  const draft = readStudyDraft(session.id);
  const [title, setTitle] = useState(draft?.title ?? plan?.title ?? session.title ?? '');
  const [skill, setSkill] = useState<Skill>(
    draft?.skill ?? plan?.skill ?? session.skill ?? 'reading',
  );
  const [date, setDate] = useState(draft?.activity_date ?? toLocalDateString(new Date()));
  const [duration, setDuration] = useState(String(draft?.duration_minutes ?? finalDurationMinutes(session)));
  // The decision is durable UI state, just like the other draft answers. It is
  // never inferred from the plan title or defaulted when the form remounts.
  const [markCompleted, setMarkCompleted] = useState<boolean | null>(
    draft?.markCompleted ?? null,
  );
  const [error, setError] = useState<string | null>(null);
  const [durationError, setDurationError] = useState<string | null>(null);
  const [dateError, setDateError] = useState<string | null>(null);
  const [completionError, setCompletionError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const values: SaveStudyValues = {
    title,
    skill,
    activity_date: date,
    duration_minutes: Number(duration),
  };
  useEffect(() => {
    saveStudyDraft(session.id, { ...values, markCompleted });
    // Values change on every keystroke; that is intentional for refresh safety.
  }, [session.id, title, skill, date, duration, markCompleted]);

  // The server measurement is authoritative until the user confirms a value.
  const measuredMinutes = finalDurationMinutes(session);
  // Derived from the session's durable plan link, not from a fetched plan row:
  // a failed lookup must never skip the mandatory Yes/No decision.
  const needsDecision = needsCompletionDecision(session);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const field = invalidSaveValueField(values);
    if (field) {
      const message = validateSaveValues(values);
      if (field === 'duration_minutes') setDurationError(message);
      else if (field === 'activity_date') setDateError(message);
      else if (field === 'title') setError(message);
      else setFormError(message);
      return;
    }
    if (needsDecision && markCompleted === null) {
      setCompletionError('Choose whether to mark this planned session as completed.');
      return;
    }
    setError(null);
    setDurationError(null);
    setDateError(null);
    setCompletionError(null);
    setFormError(null);
    const saved = await onSubmit({ ...values, title: title.trim() }, needsDecision ? markCompleted! : false);
    if (saved) clearStudyDraft(session.id);
    else setFormError('Save failed. Your answers are kept — please try again.');
  };

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 dark:border-slate-700 dark:bg-slate-800/60">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
          Focused study measured by the server
        </p>
        <p className="mt-1 text-xl font-semibold tabular-nums text-slate-900 dark:text-white">
          {formatDuration(measuredMinutes)}
        </p>
        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
          Calculated from the server start, pause and stop timestamps. Confirm or correct it below —
          the planned target is never used as the saved duration.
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
          onChange={(event) => {
            setTitle(event.target.value);
            setError(null);
          }}
        />
      </Field>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Skill" htmlFor="study-skill">
          <select
            id="study-skill"
            className={inputClass}
            value={skill}
            onChange={(event) => {
              setSkill(event.target.value as Skill);
              setFormError(null);
            }}
          >
            {SKILLS.map((value) => (
              <option key={value} value={value}>
                {SKILL_LABELS[value]}
              </option>
            ))}
          </select>
        </Field>

        <Field
          label="Actual duration (minutes)"
          htmlFor="study-duration"
          error={durationError ?? undefined}
          hint="Focused time only. You can correct the server measurement."
        >
          <input
            id="study-duration"
            type="number"
            min="1"
            step="1"
            inputMode="numeric"
            className={inputClass}
            value={duration}
            onChange={(event) => {
              setDuration(event.target.value);
              setDurationError(null);
            }}
          />
        </Field>
      </div>

      <Field
        label="Activity date"
        htmlFor="study-date"
        hint="Defaults to today. Choose a date in the Jalali calendar."
        error={dateError ?? undefined}
      >
        <JalaliDatePicker
          id="study-date"
          value={date}
          onChange={(value) => {
            setDate(value);
            setDateError(null);
          }}
        />
      </Field>

      {needsDecision && (
        <fieldset className="space-y-2 rounded-xl border border-slate-200 px-4 py-3 dark:border-slate-700">
          <legend className="px-1 text-sm font-medium text-slate-700 dark:text-slate-200">
            Mark &ldquo;{plan?.title ?? 'this planned session'}&rdquo; as completed?
          </legend>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Choosing No keeps the plan open with no logged date, so you can study it again later.
          </p>
          <label className="flex items-start gap-2 text-sm text-slate-700 dark:text-slate-200">
            <input
              type="radio"
              name="mark-completed"
              className="mt-1 accent-indigo-600"
              checked={markCompleted === true}
              onChange={() => {
                setMarkCompleted(true);
                setCompletionError(null);
              }}
            />
            <span>Yes — Mark as completed</span>
          </label>
          <label className="flex items-start gap-2 text-sm text-slate-700 dark:text-slate-200">
            <input
              type="radio"
              name="mark-completed"
              className="mt-1 accent-indigo-600"
              checked={markCompleted === false}
              onChange={() => {
                setMarkCompleted(false);
                setCompletionError(null);
              }}
            />
            <span>No — Keep the planned session open</span>
          </label>
          {completionError && (
            <p className="text-sm text-rose-600 dark:text-rose-400" role="alert">
              {completionError}
            </p>
          )}
        </fieldset>
      )}

      {formError && (
        <p
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950 dark:text-rose-200"
          role="alert"
        >
          {formError}
        </p>
      )}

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
