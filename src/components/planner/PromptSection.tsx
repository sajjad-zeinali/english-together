import { useState } from 'react';
import { formatDuration } from '../../lib/dates';
import { formatJalaliWeekLabel } from '../../lib/jalali';
import { SKILL_LABELS, SKILLS } from '../../lib/constants';
import { copyText } from '../../lib/clipboard';
import { useToast } from '../../context/ToastContext';
import type { ActivityContext } from '../../lib/weeklyPlanActivity';
import { Button } from '../ui/Button';
import { EmptyState } from '../ui/EmptyState';
import { CopyIcon } from '../ui/Icons';

export type ContextWindow = 1 | 2 | 4;

interface PromptSectionProps {
  windowWeeks: ContextWindow;
  onWindowChange: (weeks: ContextWindow) => void;
  context: ActivityContext;
  prompt: string;
  loading: boolean;
  error: string | null;
}

const OPTIONS: Array<{ value: ContextWindow; label: string }> = [
  { value: 1, label: 'Previous week' },
  { value: 2, label: 'Previous 2 weeks' },
  { value: 4, label: 'Previous 4 weeks' },
];

export function PromptSection({
  windowWeeks,
  onWindowChange,
  context,
  prompt,
  loading,
  error,
}: PromptSectionProps) {
  const { showToast } = useToast();
  const [copying, setCopying] = useState(false);

  const copy = async () => {
    if (copying) return;
    setCopying(true);
    try {
      const ok = await copyText(prompt);
      showToast(
        ok ? 'Prompt copied. Paste it into your preferred AI tool.' : 'Could not copy the prompt. Use the expanded view to select it.',
        ok ? 'success' : 'error',
      );
    } finally {
      setCopying(false);
    }
  };

  return (
    <section className="rounded-xl border border-slate-200/80 bg-white/70 p-4 dark:border-slate-800 dark:bg-slate-900/60">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-100">
            1. Choose your activity history
          </h3>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Only your completed activities are used. The current week is excluded.
          </p>
        </div>
        <Button variant="secondary" onClick={() => void copy()} loading={copying}>
          <CopyIcon className="h-4 w-4" />
          Copy prompt
        </Button>
      </div>

      <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Activity history period">
        {OPTIONS.map((option) => (
          <button
            key={option.value}
            type="button"
            aria-pressed={windowWeeks === option.value}
            onClick={() => onWindowChange(option.value)}
            className={`min-h-10 rounded-full border px-3 py-1.5 text-xs font-medium transition-all duration-200 active:scale-95 md:min-h-0 ${
              windowWeeks === option.value
                ? 'border-indigo-600 bg-indigo-600 text-white shadow-sm shadow-indigo-600/20'
                : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
            }`}
          >
            {option.label}
          </button>
        ))}
      </div>

      {loading ? (
        <p className="mt-4 text-sm text-slate-500 dark:text-slate-400">Loading your recent activity…</p>
      ) : error ? (
        <p className="mt-4 text-sm text-rose-600 dark:text-rose-400" role="alert">{error}</p>
      ) : (
        <>
          {context.start && (
            <p className="mt-4 text-xs text-slate-500 dark:text-slate-400">
              Selected: {formatJalaliWeekLabel(context.start, context.end)} · {context.start} to {context.end}
            </p>
          )}

          {context.activityCount === 0 ? (
            <div className="mt-4">
              <EmptyState
                title="No completed activity in this window"
                description="The prompt will say so honestly and ask for a gentle starter plan instead of inventing progress."
              />
            </div>
          ) : (
            <div className="mt-4 rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
              <p className="text-sm font-medium text-slate-800 dark:text-slate-100">
                {formatDuration(context.totalMinutes)} across {context.activityCount} recorded{' '}
                {context.activityCount === 1 ? 'activity' : 'activities'}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                {SKILLS.map((skill) => (
                  <span
                    key={skill}
                    className="rounded-full bg-white px-2.5 py-1 text-xs text-slate-600 shadow-sm dark:bg-slate-900 dark:text-slate-300"
                  >
                    {SKILL_LABELS[skill]} {context.minutes[skill]} min
                  </span>
                ))}
              </div>
              {context.omittedCount > 0 && (
                <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                  {context.omittedCount} older {context.omittedCount === 1 ? 'activity is' : 'activities are'} summarised in the prompt but not listed individually.
                </p>
              )}
            </div>
          )}

          <details className="group mt-4 rounded-xl border border-slate-200/80 p-3 dark:border-slate-800">
            <summary className="cursor-pointer text-sm font-medium text-indigo-600 hover:text-indigo-800 dark:text-indigo-300 dark:hover:text-indigo-200">
              View full prompt
            </summary>
            <pre className="mt-3 max-h-96 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-slate-50 p-3 text-xs leading-relaxed text-slate-700 dark:bg-slate-950 dark:text-slate-200">
              {prompt}
            </pre>
          </details>
        </>
      )}
    </section>
  );
}
