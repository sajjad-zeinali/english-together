import { useEffect, useMemo, useState } from 'react';
import { useSession } from '../../context/SessionContext';
import { useToast } from '../../context/ToastContext';
import { supabase } from '../../lib/supabase';
import { friendlyMessage } from '../../lib/errors';
import { formatActivityDate, formatDuration } from '../../lib/dates';
import { SKILL_LABELS } from '../../lib/constants';
import { useRefreshOnVisible } from '../../lib/useVisibilityRefresh';
import type { PlannedSession } from '../../types/database';
import { Button } from '../ui/Button';
import { Card, CardTitle } from '../ui/Card';
import { ErrorState } from '../ui/EmptyState';
import { Field, inputClass } from '../ui/Field';
import { ClockIcon } from '../ui/Icons';

interface PlanStudyPickerProps {
  /** Disabled while any unresolved Study Room session exists. */
  disabled: boolean;
  busy: boolean;
  /** Increment after a save to drop a newly logged plan from the list. */
  reloadToken?: number;
  onStart: (planId: string) => void;
}

/**
 * Only the current user's unlogged plans are listed. RLS also exposes the
 * partner's rows, so the user_id filter is required; logged_at is checked
 * independently of the `completed` checklist flag.
 */
export function PlanStudyPicker({
  disabled,
  busy,
  reloadToken = 0,
  onStart,
}: PlanStudyPickerProps) {
  const { profile } = useSession();
  const { showToast } = useToast();
  const [plans, setPlans] = useState<PlannedSession[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  useRefreshOnVisible(() => setRefreshKey((key) => key + 1));

  useEffect(() => {
    if (!profile) return;
    let active = true;
    setLoading(true);
    setLoadError(null);
    void (async () => {
      try {
        const { data, error } = await supabase
          .from('planned_sessions')
          .select('*')
          .eq('user_id', profile.id)
          .is('logged_at', null)
          .order('planned_date', { ascending: true })
          .order('created_at', { ascending: true });
        if (!active) return;
        if (error) throw error;
        setPlans(data ?? []);
      } catch (error) {
        // Keep the last validated list; a failed fetch is not an empty plan.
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
  }, [profile, showToast, refreshKey, reloadToken]);

  const selected = useMemo(
    () => plans.find((plan) => plan.id === selectedId) ?? null,
    [plans, selectedId],
  );

  return (
    <Card>
      <CardTitle>Study from My Plan</CardTitle>
      <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
        Pick one of your unlogged planned sessions — past, today or future. The planned duration is a
        target, not a time limit. Free Study remains available above.
      </p>
      {loading ? (
        <p className="mt-4 text-sm text-slate-500 dark:text-slate-400">Loading your plan…</p>
      ) : loadError && plans.length === 0 ? (
        <div className="mt-4">
          <ErrorState
            message={loadError}
            onRetry={() => setRefreshKey((key) => key + 1)}
            compact
          />
        </div>
      ) : plans.length === 0 ? (
        <p className="mt-4 text-sm text-slate-500 dark:text-slate-400">
          You have no unlogged planned sessions. Add one in My Plan or use Free Study.
        </p>
      ) : (
        <div className="mt-4 space-y-3">
          {loadError && (
            <ErrorState
              message={loadError}
              onRetry={() => setRefreshKey((key) => key + 1)}
              compact
            />
          )}
          <Field label="Planned session" htmlFor="plan-study-select">
            <select
              id="plan-study-select"
              className={inputClass}
              value={selectedId}
              onChange={(event) => setSelectedId(event.target.value)}
              disabled={disabled}
            >
              <option value="">Choose a planned session…</option>
              {plans.map((plan) => (
                <option key={plan.id} value={plan.id}>
                  {plan.title} · {SKILL_LABELS[plan.skill]} · {formatDuration(plan.duration_minutes)} ·{' '}
                  {plan.planned_date ? formatActivityDate(plan.planned_date) : 'No date'}
                </option>
              ))}
            </select>
          </Field>
          {selected && (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {SKILL_LABELS[selected.skill]} · Target {formatDuration(selected.duration_minutes)} ·{' '}
              {selected.planned_date ? formatActivityDate(selected.planned_date) : 'No date'}
            </p>
          )}
          <Button
            disabled={disabled || !selected}
            loading={busy}
            onClick={() => selected && onStart(selected.id)}
          >
            <ClockIcon className="h-4 w-4" />
            Start from plan
          </Button>
        </div>
      )}
    </Card>
  );
}
