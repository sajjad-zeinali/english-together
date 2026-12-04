import { SKILLS, SKILL_LABELS, type Skill } from '../../lib/constants';
import type { ImportedSession, ImportedWeek } from '../../lib/weeklyPlanJson';
import { Field, inputClass } from '../ui/Field';
import { Button } from '../ui/Button';
import { JalaliDatePicker } from '../ui/JalaliDatePicker';
import { TrashIcon } from '../ui/Icons';

export type SessionStatus = 'add' | 'duplicate-json' | 'duplicate-existing';

interface ImportedSessionRowProps {
  session: ImportedSession;
  index: number;
  week: ImportedWeek;
  status: SessionStatus;
  error?: string;
  onChange: (patch: Partial<ImportedSession>) => void;
  onRemove: () => void;
}

const BADGES: Record<SessionStatus, { label: string; className: string }> = {
  add: {
    label: 'Will be added',
    className: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300',
  },
  'duplicate-json': {
    label: 'Duplicate in JSON — skipped',
    className: 'bg-amber-50 text-amber-700 dark:bg-amber-950 dark:text-amber-300',
  },
  'duplicate-existing': {
    label: 'Already in your plan — skipped',
    className: 'bg-amber-50 text-amber-700 dark:bg-amber-950 dark:text-amber-300',
  },
};

export function ImportedSessionRow({
  session,
  index,
  week,
  status,
  error,
  onChange,
  onRemove,
}: ImportedSessionRowProps) {
  const badge = BADGES[status];
  return (
    <div className="rounded-xl border border-slate-200/80 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500">
            Session {index + 1}
          </span>
          <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${badge.className}`}>
            {badge.label}
          </span>
        </div>
        <Button type="button" variant="danger" size="sm" onClick={onRemove} aria-label={`Remove session ${index + 1}`}>
          <TrashIcon className="h-4 w-4" />
          Remove
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Skill" htmlFor={`import-skill-${index}`}>
          <select
            id={`import-skill-${index}`}
            className={inputClass}
            value={session.skill}
            onChange={(event) => onChange({ skill: event.target.value as Skill })}
          >
            {SKILLS.map((skill) => (
              <option key={skill} value={skill}>
                {SKILL_LABELS[skill]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Duration (minutes)" htmlFor={`import-duration-${index}`}>
          <input
            id={`import-duration-${index}`}
            type="number"
            min="1"
            max="480"
            step="1"
            inputMode="numeric"
            className={inputClass}
            value={session.duration_minutes}
            onChange={(event) => onChange({ duration_minutes: Number(event.target.value) })}
          />
        </Field>
      </div>

      <div className="mt-3">
        <Field label="Session title" htmlFor={`import-title-${index}`}>
          <input
            id={`import-title-${index}`}
            type="text"
            maxLength={200}
            className={inputClass}
            value={session.title}
            onChange={(event) => onChange({ title: event.target.value })}
          />
        </Field>
      </div>

      <div className="mt-3">
        <Field label="Planned date" htmlFor={`import-date-${index}`} hint="Choose a date in the Jalali calendar, inside the target week.">
          <JalaliDatePicker
            id={`import-date-${index}`}
            value={session.planned_date}
            min={week.start_date}
            max={week.end_date}
            onChange={(planned_date) => onChange({ planned_date })}
          />
        </Field>
      </div>

      {error && (
        <p className="mt-2 text-sm text-rose-600 dark:text-rose-400" role="alert">{error}</p>
      )}
    </div>
  );
}
