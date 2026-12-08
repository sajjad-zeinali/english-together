import { useMemo, useRef, useState, type ChangeEvent } from 'react';
import { useToast } from '../../context/ToastContext';
import { friendlyMessage } from '../../lib/errors';
import { formatJalaliWeekLabel } from '../../lib/jalali';
import {
  formatImportSuccessMessage,
  initialImportState,
  nextImportState,
  type ImportUiState,
} from '../../lib/weeklyPlanImportState';
import { supabase } from '../../lib/supabase';
import {
  importFingerprint,
  parseImportedPlan,
  selectImportableSessions,
  validateSessionFields,
  type ImportedSession,
  type ParseResult,
} from '../../lib/weeklyPlanJson';
import { formatWeeklyTarget } from '../../lib/weeklyPlanPrompt';
import type { PlannedSession, PlannedSessionInsert } from '../../types/database';
import { Button } from '../ui/Button';
import { Field, inputClass } from '../ui/Field';
import { Modal } from '../ui/Modal';
import { ImportedSessionRow, type SessionStatus } from './ImportedSessionRow';

interface ImportSectionProps {
  userId: string;
  existingSessions: PlannedSession[];
  weeklyTargetMinutes: number;
  onImported: (rows: PlannedSession[]) => void;
}

const MAX_FILE_BYTES = 256 * 1024;
const PLACEHOLDER = `{
  "schema_version": 1,
  "target_week": { "start_date": "YYYY-MM-DD", "end_date": "YYYY-MM-DD" },
  "weekly_target_minutes": 270,
  "sessions": [
    { "skill": "reading", "title": "Read two short articles", "duration_minutes": 45, "planned_date": "YYYY-MM-DD" }
  ]
}`;

export function ImportSection({
  userId,
  existingSessions,
  weeklyTargetMinutes,
  onImported,
}: ImportSectionProps) {
  const { showToast } = useToast();
  const [importState, setImportState] = useState<ImportUiState>(initialImportState);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const {
    raw,
    fileName,
    fileError,
    result,
    draft,
    week,
    importedTarget,
    confirmOpen,
    busy,
    lastFingerprint,
  } = importState;

  const patch = (changes: Partial<ImportUiState>) => {
    setImportState((current) => ({ ...current, ...changes }));
  };

  const runValidation = (text: string): ParseResult => {
    const next = parseImportedPlan(text, weeklyTargetMinutes);
    patch({
      result: next,
      draft: next.ok && next.plan ? next.plan.sessions.map((session) => ({ ...session })) : [],
      week: next.ok && next.plan ? { ...next.plan.target_week } : null,
      importedTarget: next.ok && next.plan ? next.plan.weekly_target_minutes : null,
      confirmOpen: false,
    });
    return next;
  };

  const updateRaw = (value: string) => {
    patch({
      raw: value,
      fileName: null,
      fileError: null,
      result: null,
      draft: [],
      week: null,
      importedTarget: null,
      confirmOpen: false,
    });
  };

  const onFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    // Allow choosing the same file again after a successful import.
    event.target.value = '';
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.json')) {
      patch({ fileError: 'Choose a file with a .json extension.' });
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      patch({ fileError: 'That file is too large. The limit is 256 KB.' });
      return;
    }
    try {
      const text = await file.text();
      patch({ fileName: file.name, fileError: null, raw: text });
      const next = runValidation(text);
      showToast(
        next.ok ? 'File loaded. Review the preview below.' : 'The file has validation errors. Review them below.',
        next.ok ? 'success' : 'error',
      );
    } catch {
      patch({ fileError: 'Could not read that file. Try again.' });
    }
  };

  const onValidate = () => {
    if (!raw.trim()) {
      showToast('Paste a JSON plan or choose a .json file first.', 'error');
      return;
    }
    const next = runValidation(raw);
    showToast(
      next.ok ? 'Plan is valid. Review the preview below.' : 'Fix the validation errors below.',
      next.ok ? 'success' : 'error',
    );
  };

  const draftErrors = useMemo(
    () =>
      week
        ? draft.flatMap((session, index) =>
            validateSessionFields(session, week, `Session ${index + 1}`).errors,
          )
        : [],
    [draft, week],
  );

  const selection = useMemo(
    () =>
      week
        ? selectImportableSessions(existingSessions, draft, week, userId)
        : { toAdd: [], skippedInternalIndexes: [], skippedExistingIndexes: [] },
    [existingSessions, draft, week, userId],
  );

  const fingerprint = week ? importFingerprint(raw, draft, week) : '';
  const alreadyImported = lastFingerprint !== null && fingerprint === lastFingerprint;
  const skippedCount = selection.skippedInternalIndexes.length + selection.skippedExistingIndexes.length;
  const canImport =
    Boolean(result?.ok && week && draft.length > 0) &&
    draftErrors.length === 0 &&
    selection.toAdd.length > 0 &&
    !alreadyImported &&
    !busy;

  const updateSession = (index: number, change: Partial<ImportedSession>) => {
    setImportState((current) => ({
      ...current,
      confirmOpen: false,
      draft: current.draft.map((session, position) =>
        position === index ? { ...session, ...change } : session,
      ),
    }));
  };

  const removeSession = (index: number) => {
    setImportState((current) => ({
      ...current,
      confirmOpen: false,
      draft: current.draft.filter((_, position) => position !== index),
    }));
  };

  // Keep the confirmation visible while the insert is in flight; dismissing it
  // mid-request would hide progress without cancelling the write.
  const closeConfirm = () => {
    if (!busy) patch({ confirmOpen: false });
  };

  const statusFor = (index: number): SessionStatus => {
    if (selection.skippedInternalIndexes.includes(index)) return 'duplicate-json';
    if (selection.skippedExistingIndexes.includes(index)) return 'duplicate-existing';
    return 'add';
  };

  const confirmImport = async () => {
    if (!week || !canImport) return;
    patch({ busy: true });
    try {
      const records: PlannedSessionInsert[] = selection.toAdd.map((session) => ({
        user_id: userId,
        skill: session.skill,
        title: session.title,
        duration_minutes: session.duration_minutes,
        planned_date: session.planned_date,
        completed: false,
      }));
      // No logged_at, no activities, no deletes or updates of existing plans.
      const { data, error } = await supabase.from('planned_sessions').insert(records).select();
      if (error) throw error;

      const inserted = data ?? [];
      const added = inserted.length;
      const skipped = skippedCount;

      // Reset only here: the insert has been confirmed successful. Finish the
      // importer reset before the parent closes this panel via onImported.
      setImportState((current) => nextImportState(current, 'success'));
      if (fileInputRef.current) fileInputRef.current.value = '';

      // The toast provider lives above My Plan, so this stays visible after
      // the panel collapses.
      showToast(formatImportSuccessMessage(added, skipped), 'success');
      onImported(inserted);
    } catch (caught) {
      // Keep the JSON, preview and duplicate results intact on a failed insert.
      showToast(friendlyMessage(caught), 'error');
    } finally {
      patch({ busy: false });
    }
  };

  return (
    <section className="rounded-xl border border-slate-200/80 bg-white/70 p-4 dark:border-slate-800 dark:bg-slate-900/60">
      <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-100">
        2. Import a plan from JSON
      </h3>
      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
        Works on its own — you do not have to generate or copy a prompt first.
      </p>

      <div className="mt-4 space-y-4">
        <Field label="Paste plan JSON" htmlFor="import-json" hint="One JSON object matching schema version 1.">
          <textarea
            id="import-json"
            rows={8}
            spellCheck={false}
            className={`${inputClass} font-mono text-xs leading-relaxed`}
            placeholder={PLACEHOLDER}
            value={raw}
            onChange={(event) => updateRaw(event.target.value)}
          />
        </Field>

        <div className="flex flex-wrap items-end gap-3">
          <Field
            label="Or select a .json file"
            htmlFor="import-file"
            error={fileError ?? undefined}
            hint={fileName ? `Selected: ${fileName}` : undefined}
          >
            <input
              id="import-file"
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              className={`${inputClass} py-2 text-xs`}
              onChange={(event) => void onFile(event)}
            />
          </Field>
          <Button type="button" onClick={onValidate} disabled={!raw.trim()}>
            Validate &amp; preview
          </Button>
        </div>
      </div>

      {result && result.errors.length > 0 && (
        <ul className="mt-4 space-y-1 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950 dark:text-rose-200" role="alert">
          {result.errors.map((message, index) => (
            <li key={`${message}-${index}`}>• {message}</li>
          ))}
        </ul>
      )}

      {result && result.warnings.length > 0 && (
        <ul className="mt-4 space-y-1 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200">
          {result.warnings.map((message, index) => (
            <li key={`${message}-${index}`}>• {message}</li>
          ))}
        </ul>
      )}

      {result?.ok && week && draft.length > 0 && (
        <div className="mt-5 space-y-4 border-t border-slate-100 pt-5 dark:border-slate-800">
          <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
            <p className="text-sm font-medium text-slate-800 dark:text-slate-100">
              Target week: {formatJalaliWeekLabel(week.start_date, week.end_date)}
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {week.start_date} to {week.end_date} · Saturday–Friday
            </p>
            <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
              Weekly target for this plan: {formatWeeklyTarget(importedTarget ?? weeklyTargetMinutes)}. This is advisory only — your saved target is{' '}
              {formatWeeklyTarget(weeklyTargetMinutes)} and is not changed by importing.
            </p>
          </div>

          <div className="flex flex-wrap gap-2 text-xs">
            <span className="rounded-full bg-emerald-50 px-2.5 py-1 font-medium text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
              {selection.toAdd.length} to add
            </span>
            <span className="rounded-full bg-amber-50 px-2.5 py-1 font-medium text-amber-700 dark:bg-amber-950 dark:text-amber-300">
              {skippedCount} skipped duplicates
            </span>
            <span className="rounded-full bg-slate-100 px-2.5 py-1 font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              {existingSessions.length} existing sessions preserved
            </span>
          </div>

          {draftErrors.length > 0 && (
            <ul className="space-y-1 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950 dark:text-rose-200" role="alert">
              {draftErrors.map((message, index) => (
                <li key={`${message}-${index}`}>• {message}</li>
              ))}
            </ul>
          )}

          <div className="space-y-3">
            {draft.map((session, index) => (
              <ImportedSessionRow
                key={index}
                session={session}
                index={index}
                week={week}
                status={statusFor(index)}
                error={draftErrors.find((message) => message.startsWith(`Session ${index + 1}.`))}
                onChange={(change) => updateSession(index, change)}
                onRemove={() => removeSession(index)}
              />
            ))}
          </div>

          {alreadyImported && (
            <p className="rounded-xl border border-indigo-200 bg-indigo-50 p-3 text-sm text-indigo-800 dark:border-indigo-900 dark:bg-indigo-950 dark:text-indigo-200">
              This exact plan has already been imported. Change the JSON or edit a session to import again.
            </p>
          )}

          <div className="flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => patch({ result: null, draft: [], week: null, confirmOpen: false })}
            >
              Clear preview
            </Button>
            <Button type="button" onClick={() => patch({ confirmOpen: true })} disabled={!canImport}>
              Confirm import
            </Button>
          </div>
        </div>
      )}

      <Modal open={confirmOpen} title="Confirm import" onClose={closeConfirm}>
        {week && (
          <div className="space-y-4">
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Add <strong>{selection.toAdd.length}</strong> new {selection.toAdd.length === 1 ? 'session' : 'sessions'} to your plan for{' '}
              {formatJalaliWeekLabel(week.start_date, week.end_date)}?
            </p>
            {skippedCount > 0 && (
              <p className="text-sm text-amber-700 dark:text-amber-300">
                {skippedCount} {skippedCount === 1 ? 'duplicate is' : 'duplicates are'} skipped.
              </p>
            )}
            <p className="text-sm text-slate-500 dark:text-slate-400">
              All existing sessions are preserved. Nothing is deleted, marked complete or added to your Activity Log.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="secondary" onClick={closeConfirm} disabled={busy}>
                Cancel
              </Button>
              <Button type="button" onClick={() => void confirmImport()} loading={busy}>
                Import {selection.toAdd.length} {selection.toAdd.length === 1 ? 'session' : 'sessions'}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </section>
  );
}
