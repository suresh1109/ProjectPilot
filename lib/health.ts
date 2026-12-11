import type { Health, Milestones, ProgressUpdate, Risks } from "./schemas";
import { currentWeek, isPastDeadline, latestUpdate, paceStatus, plannedPct } from "./progress";

/**
 * Project health for the faculty dashboard.
 *
 * The STATUS (green / amber / red) is decided here by plain, explainable rules, so it is always
 * up to date, costs nothing, and gives the same answer every time. The AI only writes the short
 * mentor note around it. Pure TypeScript with no AI or server imports, so it can run anywhere.
 */

const DAY_MS = 86_400_000;

export type HealthStatus = Health["status"];
/** "planning" = the blueprint is not finished yet, so there is nothing to assess. */
export type RowStatus = HealthStatus | "planning";

export type StoredHealth = Health & { generated_at?: string; source?: "ai" | "rules" };

export const STATUS_LABEL: Record<RowStatus, string> = {
  green: "On track",
  amber: "Needs attention",
  red: "At risk",
  planning: "Planning",
};

/** All thresholds in one place (percentage points of progress, or days). */
export const THRESHOLDS = {
  /** red: this far behind the plan or more */
  RED_LAG: 30,
  /** amber: this far behind the plan or more */
  AMBER_LAG: 15,
  /** red: no progress update for this many days */
  RED_SILENT_DAYS: 14,
  /** amber: no progress update for this many days */
  AMBER_SILENT_DAYS: 8,
  /** amber: reported blockers AND at least this far behind */
  BLOCKER_LAG: 10,
  /** red: the planned duration is over and less than this much is reported */
  OVERDUE_MIN_PCT: 90,
} as const;

export type HealthSignals = {
  currentWeek: number;
  durationWeeks: number;
  plannedPct: number;
  reportedPct: number | null;
  reportedWeek: number | null;
  /** planned minus reported, in percentage points; null when nothing was reported */
  lag: number | null;
  /** days since the latest update (or since the project started when there is none) */
  daysSinceUpdate: number;
  ageDays: number;
  hasUpdates: boolean;
  updateCount: number;
  /** titles of high-probability, high-impact risks due this week or next */
  dueSeriousRisks: string[];
  latestBlockers: string[];
  planVersion: number;
  pastDeadline: boolean;
  paceLabel: string;
};

type UpdateInput = Pick<ProgressUpdate, "week" | "completion_pct" | "created_at" | "blockers">;

export function computeHealthSignals(input: {
  createdAt: string;
  durationWeeks: number;
  milestones: Milestones;
  risks: Risks | null;
  updates: UpdateInput[];
  planVersion: number;
  now?: Date;
}): HealthSignals {
  const now = input.now ?? new Date();
  const week = currentWeek(input.createdAt, input.durationWeeks, now);
  const planned = plannedPct(input.milestones, week);
  const latest = latestUpdate(input.updates);

  const reportedPct = latest ? latest.completion_pct : null;
  const lag = latest ? planned - latest.completion_pct : null;

  const ageDays = Math.max(0, Math.floor((now.getTime() - new Date(input.createdAt).getTime()) / DAY_MS));
  const since = latest ? latest.created_at : input.createdAt;
  const daysSinceUpdate = Math.max(0, Math.floor((now.getTime() - new Date(since).getTime()) / DAY_MS));

  const dueSeriousRisks = (input.risks?.risks ?? [])
    .filter(
      (r) =>
        r.probability === "high" &&
        r.impact === "high" &&
        (r.relevant_week === 0 || (r.relevant_week >= week && r.relevant_week <= week + 1))
    )
    .map((r) => r.title);

  return {
    currentWeek: week,
    durationWeeks: input.durationWeeks,
    plannedPct: planned,
    reportedPct,
    reportedWeek: latest ? latest.week : null,
    lag,
    daysSinceUpdate,
    ageDays,
    hasUpdates: input.updates.length > 0,
    updateCount: input.updates.length,
    dueSeriousRisks,
    latestBlockers: latest ? latest.blockers : [],
    planVersion: input.planVersion,
    pastDeadline: isPastDeadline(input.createdAt, input.durationWeeks, now),
    paceLabel: paceStatus(lag).label,
  };
}

const days = (n: number) => `${n} day${n === 1 ? "" : "s"}`;

export type Assessment = { status: HealthStatus; flags: string[] };

/**
 * RED   (any):  no update for 14+ days · 30+ points behind plan · duration over with under 90% reported
 * AMBER (any):  15-29 points behind · no update for 8-13 days · a high/high risk due soon ·
 *               blockers reported while 10+ points behind
 * GREEN: otherwise.
 * Flags list the reasons, most serious first (at most 6).
 */
export function assessHealth(s: HealthSignals): Assessment {
  const T = THRESHOLDS;
  const red: string[] = [];
  const amber: string[] = [];
  const info: string[] = [];

  // ----- red -----
  if (s.daysSinceUpdate >= T.RED_SILENT_DAYS) {
    red.push(
      s.hasUpdates
        ? `No progress update for ${days(s.daysSinceUpdate)}`
        : `No progress update since the project started ${days(s.daysSinceUpdate)} ago`
    );
  }
  if (s.lag !== null && s.lag >= T.RED_LAG) {
    red.push(`Far behind plan: ${s.reportedPct}% reported against ${s.plannedPct}% planned`);
  }
  if (s.pastDeadline && (s.reportedPct ?? 0) < T.OVERDUE_MIN_PCT) {
    red.push(`Planned duration is over with only ${s.reportedPct ?? 0}% reported`);
  }

  // ----- amber -----
  if (s.lag !== null && s.lag >= T.AMBER_LAG && s.lag < T.RED_LAG) {
    amber.push(`Behind plan: ${s.reportedPct}% reported against ${s.plannedPct}% planned`);
  }
  if (
    s.daysSinceUpdate >= T.AMBER_SILENT_DAYS &&
    s.daysSinceUpdate < T.RED_SILENT_DAYS &&
    s.ageDays >= T.AMBER_SILENT_DAYS
  ) {
    amber.push(
      s.hasUpdates
        ? `No progress update for ${days(s.daysSinceUpdate)}`
        : `No progress update since the project started ${days(s.daysSinceUpdate)} ago`
    );
  }
  if (s.dueSeriousRisks.length > 0) {
    amber.push(`High-risk item due soon: ${s.dueSeriousRisks.join("; ")}`);
  }
  if (s.latestBlockers.length > 0 && s.lag !== null && s.lag >= T.BLOCKER_LAG) {
    amber.push(`Blockers reported: ${s.latestBlockers.join("; ")}`);
  }

  // ----- information only -----
  if (!s.hasUpdates && red.length === 0 && amber.length === 0) info.push("No progress updates yet");
  if (s.planVersion > 1) info.push(`Plan revised ${s.planVersion - 1} time${s.planVersion - 1 === 1 ? "" : "s"}`);

  const status: HealthStatus = red.length > 0 ? "red" : amber.length > 0 ? "amber" : "green";
  return { status, flags: [...red, ...amber, ...info].slice(0, 6) };
}

/** Plain three-line mentor note, used when the AI is not available. */
export function ruleBasedSummary(title: string, s: HealthSignals, status: HealthStatus): string {
  const line1 = `${title}: ${STATUS_LABEL[status].toLowerCase()} in week ${s.currentWeek} of ${s.durationWeeks}.`;

  const line2 =
    s.reportedPct === null
      ? `No progress has been reported yet; ${s.plannedPct}% was planned by now.`
      : `Reported ${s.reportedPct}% against ${s.plannedPct}% planned (${
          s.lag! > 0 ? `${s.lag} points behind` : s.lag! < 0 ? `${-s.lag!} points ahead` : "exactly on plan"
        }); last update ${s.daysSinceUpdate === 0 ? "today" : `${days(s.daysSinceUpdate)} ago`}.`;

  const line3 =
    status === "red"
      ? "Contact the student this week to agree a recovery plan."
      : status === "amber"
      ? "Ask about the flagged items at the next meeting."
      : "No action needed; review again after the next update.";

  return [line1, line2, line3].join("\n");
}
