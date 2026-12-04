import { useEffect, useMemo, useState } from 'react';
import { useToast } from '../../context/ToastContext';
import { previousNWeeks, shiftWeek, weekRange } from '../../lib/dates';
import { friendlyMessage } from '../../lib/errors';
import { supabase } from '../../lib/supabase';
import { buildActivityContext } from '../../lib/weeklyPlanActivity';
import { buildWeeklyPlanPrompt } from '../../lib/weeklyPlanPrompt';
import type { Activity, PlannedSession, Profile } from '../../types/database';
import { ImportSection } from './ImportSection';
import { PromptSection, type ContextWindow } from './PromptSection';
import { WeeklyTargetEditor } from './WeeklyTargetEditor';

interface WeeklyPlannerPanelProps {
  profile: Profile;
  sessions: PlannedSession[];
  onImported: (rows: PlannedSession[]) => void;
}

export function WeeklyPlannerPanel({ profile, sessions, onImported }: WeeklyPlannerPanelProps) {
  const { showToast } = useToast();
  const [windowWeeks, setWindowWeeks] = useState<ContextWindow>(1);
  const [activities, setActivities] = useState<Activity[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [weeklyTarget, setWeeklyTarget] = useState(profile.weekly_target_minutes);

  const weeks = useMemo(() => previousNWeeks(windowWeeks), [windowWeeks]);
  const targetWeek = useMemo(() => shiftWeek(weekRange(), 1), []);

  // The Dashboard can change the same profile target while this panel is open.
  useEffect(() => {
    setWeeklyTarget(profile.weekly_target_minutes);
  }, [profile.weekly_target_minutes]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    const start = weeks[0].start;
    const end = weeks[weeks.length - 1].end;

    void (async () => {
      try {
        // RLS exposes the partner's activities too; filter explicitly by owner.
        const { data, error: fetchError } = await supabase
          .from('activities')
          .select('*')
          .eq('user_id', profile.id)
          .gte('activity_date', start)
          .lte('activity_date', end)
          .order('activity_date', { ascending: false })
          .order('created_at', { ascending: false });
        if (!active) return;
        if (fetchError) throw fetchError;
        setActivities(data ?? []);
      } catch (caught) {
        if (active) {
          setActivities([]);
          const message = friendlyMessage(caught);
          setError(message);
          showToast(message, 'error');
        }
      } finally {
        if (active) setLoading(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [profile.id, weeks, showToast]);

  const context = useMemo(
    () => buildActivityContext(activities, profile.id, weeks),
    [activities, profile.id, weeks],
  );
  const prompt = useMemo(
    () => buildWeeklyPlanPrompt({ context, targetWeek, weeklyTargetMinutes: weeklyTarget }),
    [context, targetWeek, weeklyTarget],
  );

  return (
    <div className="mt-6 space-y-4 border-t border-slate-100 pt-6 dark:border-slate-800">
      <WeeklyTargetEditor
        profile={profile}
        weeklyTarget={weeklyTarget}
        onSaved={setWeeklyTarget}
      />
      <PromptSection
        windowWeeks={windowWeeks}
        onWindowChange={setWindowWeeks}
        context={context}
        prompt={prompt}
        loading={loading}
        error={error}
      />
      <ImportSection
        userId={profile.id}
        existingSessions={sessions}
        weeklyTargetMinutes={weeklyTarget}
        onImported={onImported}
      />
      <p className="text-xs text-slate-500 dark:text-slate-400">
        Prefer to plan by hand? Use <strong>Add session</strong> above — My Plan still works exactly as before.
      </p>
    </div>
  );
}
