import { SKILLS, SKILL_COLORS, SKILL_LABELS } from '../../lib/constants';
import { formatDuration } from '../../lib/dates';
import { maxSkillMinutes, type SkillMinutes } from '../../lib/progress';
import { ProgressBar } from '../ui/ProgressBar';

export function SkillBreakdown({ minutes }: { minutes: SkillMinutes }) {
  const max = maxSkillMinutes(minutes);

  return (
    <div className="space-y-3">
      {SKILLS.map((skill) => {
        const value = minutes[skill];
        return (
          <div key={skill} className="space-y-1.5">
            <div className="flex items-center justify-between text-sm">
              <span className="text-slate-600 dark:text-slate-300">{SKILL_LABELS[skill]}</span>
              <span className="font-medium tabular-nums text-slate-900 dark:text-slate-100">
                {formatDuration(value)}
              </span>
            </div>
            <ProgressBar
              percent={(value / max) * 100}
              colorClass={SKILL_COLORS[skill]}
              label={`${SKILL_LABELS[skill]} minutes`}
            />
          </div>
        );
      })}
    </div>
  );
}
