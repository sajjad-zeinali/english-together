/**
 * Local-only prompt construction. No network calls, credentials or AI SDKs are
 * involved: the caller copies the returned text into an external AI tool.
 *
 * The context object is built exclusively from the current user's completed
 * Activity Log records (see weeklyPlanActivity.ts), never from planned sessions,
 * partner data, private notes or source URLs.
 */

import { SKILL_LABELS } from './constants';
import { formatDuration, type DateRange } from './dates';
import { sparseSkills, type ActivityContext } from './weeklyPlanActivity';

export interface WeeklyPlanPromptInput {
  context: ActivityContext;
  targetWeek: DateRange;
  weeklyTargetMinutes: number;
}

/** Human-readable form used in the UI and in the prompt. */
export function formatWeeklyTarget(minutes: number): string {
  return `${formatDuration(minutes)} (${minutes} min)`;
}

function safeTitle(title: string): string {
  return title.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function historyLines(context: ActivityContext): string[] {
  const lines: string[] = [];
  const periods = context.weeks.map((week) => week.label).join('; ');
  lines.push(`- Selected completed period: ${periods}.`);
  lines.push(
    `- Gregorian bounds: ${context.start} through ${context.end} (inclusive, Saturday–Friday weeks).`,
  );

  if (context.activityCount === 0) {
    lines.push(
      '- No completed study activities were recorded in this period. Do not invent progress or claim the learner practiced anything.',
    );
    lines.push('- Propose a gentle, realistic starter plan instead.');
    return lines;
  }

  lines.push(
    `- Completed focused study: ${context.totalMinutes} min across ${context.activityCount} recorded ${
      context.activityCount === 1 ? 'activity' : 'activities'
    }.`,
  );
  lines.push(
    `- Per-week totals (oldest first): ${context.weeklyMinutes
      .map((minutes, index) => `${context.weeks[index]?.label ?? index}: ${minutes} min`)
      .join('; ')}.`,
  );
  lines.push(
    `- By skill: ${(['reading', 'listening', 'speaking', 'writing'] as const)
      .map((skill) => `${SKILL_LABELS[skill]} ${context.minutes[skill]} min`)
      .join('; ')}.`,
  );

  const sparse = sparseSkills(context.minutes);
  lines.push(
    sparse.length > 0
      ? `- Skills with little or no practice: ${sparse.map((skill) => SKILL_LABELS[skill]).join(', ')}.`
      : '- All four skills received some practice; keep the balance going.',
  );

  if (context.activities.length > 0) {
    lines.push(`- Completed activities (most recent first, ${context.activities.length} shown):`);
    context.activities.forEach((item, index) => {
      lines.push(
        `  ${index + 1}. ${item.activity_date} · ${SKILL_LABELS[item.skill]} · ${item.duration_minutes} min · ${JSON.stringify(safeTitle(item.title))}`,
      );
    });
  }
  if (context.omittedCount > 0) {
    lines.push(
      `- ${context.omittedCount} older ${
        context.omittedCount === 1 ? 'activity is' : 'activities are'
      } omitted from this list to keep the prompt short. They are still included in the totals above.`,
    );
  }
  return lines;
}

function jsonContract(targetWeek: DateRange, weeklyTargetMinutes: number): string {
  return `{
  "schema_version": 1,
  "target_week": {
    "start_date": "${targetWeek.start}",
    "end_date": "${targetWeek.end}"
  },
  "weekly_target_minutes": ${weeklyTargetMinutes},
  "sessions": [
    {
      "skill": "reading",
      "title": "Read two short articles about a topic you enjoy",
      "duration_minutes": 45,
      "planned_date": "${targetWeek.start}"
    }
  ]
}`;
}

export function buildWeeklyPlanPrompt({
  context,
  targetWeek,
  weeklyTargetMinutes,
}: WeeklyPlanPromptInput): string {
  const target = formatWeeklyTarget(weeklyTargetMinutes);
  const lines: string[] = [
    'You are helping an adult learner plan the next week of independent English study.',
    'The learner works on four skills: Reading, Listening, Speaking and Writing. The plan should build a consistent habit and develop the skills in balanced ways.',
    '',
    'LEARNER CONTEXT (facts only):',
    `- Saved weekly focused-study target: ${target}. Build a realistic plan around this target; the total planned time should be close to it but must not exceed it.`,
    '- The history below contains only completed Activity Log records. Planned sessions are not counted and must not be described as completed.',
    "- No historical weekly targets were recorded, so the target above is the learner's current target, not a past one.",
    '',
    'SELECTED COMPLETED STUDY HISTORY:',
    ...historyLines(context),
    '',
    `TARGET WEEK: ${targetWeek.label} (${targetWeek.start} to ${targetWeek.end}), Saturday–Friday.`,
    '',
    'PLANNING RULES:',
    '- Propose 3 to 8 sessions spread across the target week, with a specific planned date for each session.',
    '- Every planned_date must be a valid Gregorian YYYY-MM-DD date inside the target week.',
    '- Cover all four skills where practical, giving extra attention to any skill with little or no recent practice.',
    '- Give each session a specific, practical title and a short focus area; avoid vague or repetitive titles.',
    '- Choose realistic durations in whole minutes (1 to 480 per session). Do not create unrealistic workloads or duplicate the same session several times.',
    '- Ask for concrete topics, learning objectives and practical session focus, not just skill names.',
    '- Do not invent completed progress, mention other people, or include private notes, links or personal identifiers.',
    '',
    'OUTPUT CONTRACT — return one JSON object with exactly this structure:',
    jsonContract(targetWeek, weeklyTargetMinutes),
    '',
    'STRICT OUTPUT RULES:',
    '- Use schema_version 1 exactly. Do not invent another schema version.',
    '- Use only the properties shown above. Do not add comments, metadata or unsupported properties at any level.',
    '- "skill" must be exactly one of: reading, listening, speaking, writing (lowercase).',
    '- "duration_minutes" must be a positive whole number; "planned_date" must be inside the target week.',
    '- "weekly_target_minutes" must be the learner\'s saved target shown above.',
    '- The "sessions" array must not be empty.',
    '- Return EXACTLY one valid JSON object. No Markdown code fences, no explanations, no commentary, and no text before or after the JSON.',
  ];
  return lines.join('\n');
}
