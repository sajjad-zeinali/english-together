import { useCallback, useEffect, useState } from 'react';
import { useSession } from '../context/SessionContext';
import { useToast } from '../context/ToastContext';
import { supabase } from '../lib/supabase';
import { friendlyMessage } from '../lib/errors';
import { useRefreshOnVisible } from '../lib/useVisibilityRefresh';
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
import { EmptyState, ErrorState } from '../components/ui/EmptyState';
import { CardTitle } from '../components/ui/Card';
import { MemberSummaryCard } from '../components/progress/MemberSummaryCard';
import { RecentActivities } from '../components/progress/RecentActivities';
import { WeeklyBars } from '../components/progress/WeeklyBars';
import { InvitationCard } from '../components/workspace/InvitationCard';

export function SharedProgressPage() {
  const { profile, partner } = useSession();
  const { showToast } = useToast();
  // Kept in state so a tab left open across the Saturday boundary recomputes
  // its week windows instead of showing the previous week indefinitely.
  const [weeks, setWeeks] = useState(() => lastNWeeks(WEEKS_OF_HISTORY));
  const [activities, setActivities] = useState<Activity[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  // Shared totals can change while this tab is in the background.
  const [refreshKey, setRefreshKey] = useState(0);
  const requestRefresh = useCallback(() => {
    setWeeks(lastNWeeks(WEEKS_OF_HISTORY));
    setRefreshKey((key) => key + 1);
  }, []);
  useRefreshOnVisible(requestRefresh);

  useEffect(() => {
    if (!profile) return;
    let active = true;
    setLoading(true);
    setLoadError(null);
    void (async () => {
      try {
        // RLS returns only members of the current workspace.
        const { data, error } = await supabase
          .from('activities')
          .select('*')
          .gte('activity_date', weeks[0].start)
          .lte('activity_date', weeks[weeks.length - 1].end);
        if (!active) return;
        if (error) throw error;
        setActivities(data ?? []);
      } catch (error) {
        // Keep the last validated totals: a failed fetch is not zero progress.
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
  }, [profile, showToast, weeks, refreshKey]);

  if (!profile) return null;

  const currentWeek = weeks[weeks.length - 1];
  const mine = activitiesInRange(activities, currentWeek).filter((a) => a.user_id === profile.id);
  const partnerActivities = activitiesInRange(activities, currentWeek).filter(
    (a) => a.user_id !== profile.id,
  );

  return (
    <div className="space-y-6">
      <div>
        <p className="mb-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-indigo-600 dark:text-indigo-300">
          Together
        </p>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
          Shared Progress
        </h1>
        <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
          A calm, side-by-side view of focused learning. No rankings — just a clear picture.
        </p>
      </div>

      {!partner ? (
        <div className="space-y-5">
          <EmptyState
            title="One member so far"
            description="Once the other person joins with your invitation code, both members can see shared progress here."
          />
          <InvitationCard />
        </div>
      ) : loading ? (
        <p className="text-sm text-slate-500 dark:text-slate-400">Loading shared progress…</p>
      ) : (
        <>
          {loadError && (
            <ErrorState
              message={loadError}
              onRetry={requestRefresh}
              compact={activities.length > 0}
            />
          )}
          <div>
            <CardTitle>This week at a glance</CardTitle>
          </div>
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
            !loadError && (
              <EmptyState title="No activities yet" description="Completed activities will appear here." />
            )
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
