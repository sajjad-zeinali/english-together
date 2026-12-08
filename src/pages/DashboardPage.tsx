import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useSession } from '../context/SessionContext';
import { useToast } from '../context/ToastContext';
import { supabase } from '../lib/supabase';
import { friendlyMessage } from '../lib/errors';
import { useRefreshOnVisible } from '../lib/useVisibilityRefresh';
import { ACTIVITIES_CHANGED_EVENT } from '../lib/activityEvents';
import { formatActivityDate, formatDuration, weekRange } from '../lib/dates';
import { SKILL_LABELS } from '../lib/constants';
import { MAX_WEEKLY_TARGET_MINUTES } from '../lib/weeklyPlanJson';
import {
  activitiesInRange,
  minutesBySkill,
  percentOfTarget,
  remainingMinutes,
  sortByDateDesc,
  sumMinutes,
} from '../lib/progress';
import type { Activity, PlannedSession } from '../types/database';
import { Button } from '../components/ui/Button';
import { ErrorState } from '../components/ui/EmptyState';
import { Card, CardTitle } from '../components/ui/Card';
import { inputClass } from '../components/ui/Field';
import { PencilIcon } from '../components/ui/Icons';
import { ProgressBar } from '../components/ui/ProgressBar';
import { SkillBreakdown } from '../components/progress/SkillBreakdown';
import { MemberSummaryCard } from '../components/progress/MemberSummaryCard';
import { RecentActivities } from '../components/progress/RecentActivities';

export function DashboardPage() {
  const { profile, partner, refresh } = useSession();
  const { showToast } = useToast();
  // Recomputed on refresh so a tab left open across the Saturday boundary
  // does not keep showing the previous week.
  const [week, setWeek] = useState(() => weekRange());
  const [activities, setActivities] = useState<Activity[]>([]);
  const [upcoming, setUpcoming] = useState<PlannedSession[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [upcomingError, setUpcomingError] = useState<string | null>(null);
  const [editingTarget, setEditingTarget] = useState(false);
  const [targetInput, setTargetInput] = useState('');
  const [targetError, setTargetError] = useState<string | null>(null);
  const [savingTarget, setSavingTarget] = useState(false);
  // Shared activity data can change while this tab is in the background, and
  // successful mutations dispatch a same-tab notification. Both paths share
  // one key so Dashboard issues one refresh per change, not one per effect.
  const [refreshKey, setRefreshKey] = useState(0);
  const requestRefresh = useCallback(() => {
    setWeek(weekRange());
    setRefreshKey((key) => key + 1);
  }, []);
  useRefreshOnVisible(requestRefresh);
  useEffect(() => {
    window.addEventListener(ACTIVITIES_CHANGED_EVENT, requestRefresh);
    return () => window.removeEventListener(ACTIVITIES_CHANGED_EVENT, requestRefresh);
  }, [requestRefresh]);

  useEffect(() => {
    if (!profile) return;
    let active = true;
    setLoading(true);
    setLoadError(null);

    void (async () => {
      try {
        // RLS returns both members' activities in the current week.
        const { data, error } = await supabase
          .from('activities')
          .select('*')
          .gte('activity_date', week.start)
          .lte('activity_date', week.end);
        if (!active) return;
        if (error) throw error;
        setActivities(data ?? []);
      } catch (error) {
        // Keep the last validated week; a failed fetch is not zero progress.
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
  }, [profile, showToast, week.end, week.start, refreshKey]);

  useEffect(() => {
    if (!profile) return;
    let active = true;
    setUpcomingError(null);
    void (async () => {
      try {
        const { data, error } = await supabase
          .from('planned_sessions')
          .select('*')
          .eq('user_id', profile.id)
          .eq('completed', false)
          .order('planned_date', { ascending: true })
          .order('created_at', { ascending: true })
          .limit(4);
        if (!active) return;
        if (error) throw error;
        setUpcoming(data ?? []);
      } catch {
        if (active) setUpcomingError('We couldn’t load your upcoming plan sessions.');
      }
    })();
    return () => {
      active = false;
    };
  }, [profile, refreshKey]);

  if (!profile) return null;

  const mine = activitiesInRange(activities, week).filter((a) => a.user_id === profile.id);
  const partnerActivities = activitiesInRange(activities, week).filter(
    (a) => a.user_id !== profile.id,
  );
  const total = sumMinutes(mine);
  const target = profile.weekly_target_minutes;
  const percent = percentOfTarget(total, target);

  const saveTarget = async (event: FormEvent) => {
    event.preventDefault();
    const value = Number(targetInput);
    if (!Number.isInteger(value) || value < 1 || value > MAX_WEEKLY_TARGET_MINUTES) {
      const message = `Choose a weekly target between 1 and ${MAX_WEEKLY_TARGET_MINUTES} minutes.`;
      setTargetError(message);
      showToast(message, 'error');
      return;
    }
    setTargetError(null);
    setSavingTarget(true);
    try {
      const { error } = await supabase
        .from('profiles')
        .update({ weekly_target_minutes: value })
        .eq('id', profile.id);
      if (error) throw error;
      await refresh();
      setEditingTarget(false);
      showToast('Weekly target updated.', 'success');
    } catch (error) {
      showToast(friendlyMessage(error), 'error');
    } finally {
      setSavingTarget(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="mb-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-indigo-600 dark:text-indigo-300">
            Overview
          </p>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            This week
          </h1>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            {week.label} · Saturday–Friday
          </p>
        </div>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => {
            setTargetInput(String(target));
            setTargetError(null);
            setEditingTarget(true);
          }}
        >
          <PencilIcon className="h-4 w-4" />
          Edit weekly target
        </Button>
      </div>

      {editingTarget && (
        <Card>
          <form onSubmit={saveTarget} className="flex flex-wrap items-end gap-3">
            <div className="min-w-40 flex-1">
              <label htmlFor="weekly-target" className="block text-sm font-medium text-slate-700 dark:text-slate-200">
                Weekly focused-learning target (minutes)
              </label>
              <input
                id="weekly-target"
                type="number"
                min="1"
                max={MAX_WEEKLY_TARGET_MINUTES}
                step="1"
                aria-invalid={Boolean(targetError)}
                aria-describedby={targetError ? 'weekly-target-error' : undefined}
                className={`${inputClass} mt-1.5`}
                value={targetInput}
                onChange={(event) => {
                  setTargetInput(event.target.value);
                  setTargetError(null);
                }}
              />
              {targetError && (
                <p id="weekly-target-error" role="alert" className="mt-1 text-sm text-rose-600 dark:text-rose-400">
                  {targetError}
                </p>
              )}
            </div>
            <Button type="submit" loading={savingTarget}>Save target</Button>
            <Button type="button" variant="secondary" onClick={() => setEditingTarget(false)}>
              Cancel
            </Button>
          </form>
        </Card>
      )}

      {loading ? (
        <p className="text-sm text-slate-500 dark:text-slate-400">Loading your week…</p>
      ) : (
        <>
          {loadError &&
            (activities.length === 0 ? (
              <ErrorState message={loadError} onRetry={requestRefresh} />
            ) : (
              <ErrorState message={loadError} onRetry={requestRefresh} compact />
            ))}
          {activities.length === 0 && loadError ? null : (
            <>
              <div className="grid gap-6 lg:grid-cols-3">
                <Card className="lg:col-span-2">
                  <div className="flex items-start justify-between gap-3">
                    <CardTitle>Your focused learning</CardTitle>
                    <span className="rounded-full bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-indigo-700 dark:bg-indigo-950 dark:text-indigo-200">
                      {percent}%
                    </span>
                  </div>
                  <div className="mt-5 flex flex-wrap items-end gap-x-4 gap-y-1">
                    <span className="text-4xl font-semibold tracking-tight tabular-nums text-slate-900 dark:text-white">
                      {formatDuration(total)}
                    </span>
                    <span className="pb-1 text-sm text-slate-500 dark:text-slate-400">
                      of {formatDuration(target)} target
                    </span>
                  </div>
                  <div className="mt-5">
                    <ProgressBar percent={percent} label="Your weekly progress" />
                  </div>
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm text-slate-500 dark:text-slate-400">
                    <span>
                      {remainingMinutes(total, target) === 0
                        ? 'Weekly target reached.'
                        : `${formatDuration(remainingMinutes(total, target))} remaining.`}
                    </span>
                    <span className="text-xs">Only completed activities count.</span>
                  </div>
                  <div className="mt-6 border-t border-slate-100 pt-5 dark:border-slate-800">
                    <SkillBreakdown minutes={minutesBySkill(mine)} />
                  </div>
                </Card>

                {partner ? (
                  <MemberSummaryCard
                    name={partner.display_name}
                    minutes={sumMinutes(partnerActivities)}
                    target={partner.weekly_target_minutes}
                    bySkill={minutesBySkill(partnerActivities)}
                  />
                ) : (
                  <Card>
                    <CardTitle>Your partner</CardTitle>
                    <p className="mt-4 text-sm text-slate-500 dark:text-slate-400">
                      Invite the other person from{' '}
                      <Link to="/shared" className="font-medium text-indigo-600 underline dark:text-indigo-300">
                        Shared Progress
                      </Link>
                      . Their learning will appear here once they join.
                    </p>
                  </Card>
                )}
              </div>

              <div className="grid gap-6 md:grid-cols-2">
                <Card>
                  <div className="flex items-center justify-between gap-3">
                    <CardTitle>Up next</CardTitle>
                    <Link
                      to="/plan"
                      className="min-w-0 wrap-anywhere text-right text-xs font-medium text-indigo-600 transition-colors hover:text-indigo-800 dark:text-indigo-300 dark:hover:text-indigo-200"
                    >
                      View plan →
                    </Link>
                  </div>
                  {upcomingError ? (
                    <div className="mt-3">
                      <ErrorState message={upcomingError} onRetry={requestRefresh} compact />
                    </div>
                  ) : upcoming.length === 0 ? (
                    <p className="mt-4 text-sm text-slate-500 dark:text-slate-400">
                      No pending sessions. Your plan is clear.
                    </p>
                  ) : (
                    <ul className="mt-4 divide-y divide-slate-100 dark:divide-slate-800">
                      {upcoming.map((session) => (
                        <li key={session.id} className="flex items-center justify-between gap-3 py-2.5">
                          <div className="min-w-0 flex-1">
                            <p className="wrap-anywhere text-sm font-medium text-slate-800 dark:text-slate-100">
                              {session.title}
                            </p>
                            <p className="mt-0.5 wrap-anywhere text-xs text-slate-500 dark:text-slate-400">
                              {SKILL_LABELS[session.skill]} · {formatDuration(session.duration_minutes)}
                            </p>
                          </div>
                          <span className="max-w-[45%] shrink-0 wrap-anywhere rounded-lg bg-slate-100 px-2 py-1 text-right text-xs text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                            {session.planned_date ? formatActivityDate(session.planned_date) : 'No date'}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </Card>

                <RecentActivities
                  activities={sortByDateDesc(activities).slice(0, 4)}
                  title="Recent activities"
                />
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
