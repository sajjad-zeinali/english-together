import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useSession } from '../context/SessionContext';
import { useToast } from '../context/ToastContext';
import { supabase } from '../lib/supabase';
import { friendlyMessage } from '../lib/errors';
import { formatDuration, weekRange } from '../lib/dates';
import {
  activitiesInRange,
  minutesBySkill,
  percentOfTarget,
  remainingMinutes,
  sortByDateDesc,
  sumMinutes,
} from '../lib/progress';
import type { Activity } from '../types/database';
import { Button } from '../components/ui/Button';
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
  const week = useMemo(() => weekRange(), []);
  const [activities, setActivities] = useState<Activity[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingTarget, setEditingTarget] = useState(false);
  const [targetInput, setTargetInput] = useState('');
  const [savingTarget, setSavingTarget] = useState(false);

  useEffect(() => {
    if (!profile) return;
    let active = true;
    setLoading(true);

    void (async () => {
      // RLS returns both members' activities in the current week.
      const { data, error } = await supabase
        .from('activities')
        .select('*')
        .gte('activity_date', week.start)
        .lte('activity_date', week.end);
      if (!active) return;
      if (error) showToast(friendlyMessage(error), 'error');
      else setActivities(data ?? []);
      setLoading(false);
    })();

    return () => {
      active = false;
    };
  }, [profile, showToast, week.end, week.start]);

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
    if (!Number.isInteger(value) || value < 1 || value > 10080) {
      showToast('Choose a weekly target between 1 and 10080 minutes.', 'error');
      return;
    }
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
          <h2 className="text-2xl font-semibold text-slate-900 dark:text-slate-100">This week</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">{week.label} · Monday–Sunday</p>
        </div>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => {
            setTargetInput(String(target));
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
                max="10080"
                step="1"
                className={`${inputClass} mt-1.5`}
                value={targetInput}
                onChange={(event) => setTargetInput(event.target.value)}
              />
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
          <div className="grid gap-6 lg:grid-cols-3">
            <Card className="lg:col-span-2">
              <CardTitle>Your focused learning</CardTitle>
              <div className="mt-4 flex flex-wrap items-baseline gap-3">
                <span className="text-4xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                  {formatDuration(total)}
                </span>
                <span className="text-sm text-slate-500 dark:text-slate-400">
                  of {formatDuration(target)}
                </span>
                <span className="text-sm font-semibold text-indigo-600 dark:text-indigo-300">
                  {percent}%
                </span>
              </div>
              <div className="mt-4">
                <ProgressBar percent={percent} label="Your weekly progress" />
              </div>
              <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">
                {remainingMinutes(total, target) === 0
                  ? 'You have reached your weekly target.'
                  : `${formatDuration(remainingMinutes(total, target))} left to reach your target.`}
                {' '}Only completed activities count.
              </p>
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
                  Share your invitation code from the welcome screen to see shared progress here.
                </p>
              </Card>
            )}
          </div>

          <RecentActivities
            activities={sortByDateDesc(activities).slice(0, 5)}
            title="Recent activities (both members)"
          />
        </>
      )}
    </div>
  );
}
