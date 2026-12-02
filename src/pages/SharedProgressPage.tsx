import { useEffect, useMemo, useState } from 'react';
import { useSession } from '../context/SessionContext';
import { useToast } from '../context/ToastContext';
import { supabase } from '../lib/supabase';
import { friendlyMessage } from '../lib/errors';
import { lastNWeeks } from '../lib/dates';
import { WEEKS_OF_HISTORY } from '../lib/constants';
import {
  activitiesInRange,
  minutesBySkill,
  sortByDateDesc,
  sumMinutes,
  weeklySeries,
} from '../lib/progress';
import type { Activity } from '../types/database';
import { EmptyState } from '../components/ui/EmptyState';
import { MemberSummaryCard } from '../components/progress/MemberSummaryCard';
import { RecentActivities } from '../components/progress/RecentActivities';
import { WeeklyBars } from '../components/progress/WeeklyBars';

export function SharedProgressPage() {
  const { profile, partner } = useSession();
  const { showToast } = useToast();
  const weeks = useMemo(() => lastNWeeks(WEEKS_OF_HISTORY), []);
  const [activities, setActivities] = useState<Activity[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!profile) return;
    let active = true;
    setLoading(true);
    void (async () => {
      // RLS returns only members of the current workspace.
      const { data, error } = await supabase
        .from('activities')
        .select('*')
        .gte('activity_date', weeks[0].start)
        .lte('activity_date', weeks[weeks.length - 1].end);
      if (!active) return;
      if (error) showToast(friendlyMessage(error), 'error');
      else setActivities(data ?? []);
      setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, [profile, showToast, weeks]);

  if (!profile) return null;

  const currentWeek = weeks[weeks.length - 1];
  const mine = activitiesInRange(activities, currentWeek).filter((a) => a.user_id === profile.id);
  const partnerActivities = activitiesInRange(activities, currentWeek).filter(
    (a) => a.user_id !== profile.id,
  );

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-semibold text-slate-900 dark:text-slate-100">Shared Progress</h2>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          A shared view of focused learning for you and your partner. No rankings — just a clear picture.
        </p>
      </div>

      {!partner ? (
        <EmptyState
          title="One member so far"
          description="Once the other person joins with your invitation code, their progress will appear here."
        />
      ) : loading ? (
        <p className="text-sm text-slate-500 dark:text-slate-400">Loading shared progress…</p>
      ) : (
        <>
          <div className="grid gap-6 lg:grid-cols-2">
            <MemberSummaryCard
              name={profile.display_name}
              minutes={sumMinutes(mine)}
              target={profile.weekly_target_minutes}
              bySkill={minutesBySkill(mine)}
              isSelf
            />
            <MemberSummaryCard
              name={partner.display_name}
              minutes={sumMinutes(partnerActivities)}
              target={partner.weekly_target_minutes}
              bySkill={minutesBySkill(partnerActivities)}
            />
          </div>

          <WeeklyBars
            weeks={weeks}
            selfSeries={weeklySeries(
              activities.filter((a) => a.user_id === profile.id),
              weeks,
            )}
            partnerSeries={weeklySeries(
              activities.filter((a) => a.user_id === partner.id),
              weeks,
            )}
            selfName={profile.display_name}
            partnerName={partner.display_name}
          />

          {activities.length === 0 ? (
            <EmptyState title="No activities yet" description="Completed activities will appear here." />
          ) : (
            <RecentActivities
              activities={sortByDateDesc(activities).slice(0, 8)}
              title={`Latest completed activities · last ${WEEKS_OF_HISTORY} weeks`}
            />
          )}
        </>
      )}
    </div>
  );
}
