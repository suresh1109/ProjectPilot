import type { Milestones, MentorReply, ProgressUpdate } from "./schemas";

/**
 * Progress maths shared by the chat route, the chat page and the chart.
 *
 * "completion_pct" is the OVERALL percentage of the whole project that is finished.
 * "planned %" for a week is the cumulative planned hours up to that week divided by the
 * total planned hours, so the two can be compared directly (a burn-up chart).
 */

/** Behind plan by this many percentage points (or more) triggers an automatic replan. */
export const REPLAN_LAG_THRESHOLD = 20;

const DAY_MS = 86_400_000;

/** Current project week: 1-based, counted from the day the project was created, clamped to the plan. */
export function currentWeek(createdAtIso: string, durationWeeks: number, now: Date = new Date()): number {
  const days = Math.floor((now.getTime() - new Date(createdAtIso).getTime()) / DAY_MS);
  const week = Math.floor(Math.max(0, days) / 7) + 1;
  return Math.max(1, Math.min(durationWeeks, week));
}

export function isPastDeadline(createdAtIso: string, durationWeeks: number, now: Date = new Date()): boolean {
  return now.getTime() - new Date(createdAtIso).getTime() >= durationWeeks * 7 * DAY_MS;
}

/** Cumulative planned progress (0-100) at the END of the given week. */
export function plannedPct(milestones: Milestones, week: number): number {
  const total = milestones.weeks.reduce((sum, w) => sum + w.estimated_hours, 0);
  if (total <= 0) return 0;
  const upTo = milestones.weeks
    .filter((w) => w.week <= week)
    .reduce((sum, w) => sum + w.estimated_hours, 0);
  return Math.round((upTo / total) * 100);
}

/** Positive = behind plan, negative = ahead of plan (in percentage points). */
export function lagPoints(milestones: Milestones, week: number, completionPct: number): number {
  return plannedPct(milestones, week) - completionPct;
}

type UpdateLike = Pick<ProgressUpdate, "week" | "completion_pct" | "created_at">;

/** The newest update (by time). */
export function latestUpdate<T extends UpdateLike>(updates: T[]): T | null {
  if (updates.length === 0) return null;
  return updates.reduce((best, u) =>
    new Date(u.created_at).getTime() >= new Date(best.created_at).getTime() ? u : best
  );
}

export type SeriesPoint = { week: number; label: string; planned: number; actual: number | null };

/** Planned vs reported progress for every week, plus a start point at 0. */
export function buildProgressSeries(milestones: Milestones, updates: UpdateLike[]): SeriesPoint[] {
  const newestPerWeek = new Map<number, UpdateLike>();
  for (const u of updates) {
    const existing = newestPerWeek.get(u.week);
    if (!existing || new Date(u.created_at).getTime() >= new Date(existing.created_at).getTime()) {
      newestPerWeek.set(u.week, u);
    }
  }

  const series: SeriesPoint[] = [{ week: 0, label: "Start", planned: 0, actual: 0 }];
  for (const w of milestones.weeks) {
    series.push({
      week: w.week,
      label: `W${w.week}`,
      planned: plannedPct(milestones, w.week),
      actual: newestPerWeek.get(w.week)?.completion_pct ?? null,
    });
  }
  return series;
}

export type Pace = { key: "none" | "ahead" | "on_track" | "slightly_behind" | "behind"; label: string };

/** Friendly status from the lag in percentage points (null = no updates yet). */
export function paceStatus(lag: number | null): Pace {
  if (lag === null) return { key: "none", label: "No updates yet" };
  if (lag <= -10) return { key: "ahead", label: "Ahead of plan" };
  if (lag < 10) return { key: "on_track", label: "On track" };
  if (lag < REPLAN_LAG_THRESHOLD) return { key: "slightly_behind", label: "Slightly behind" };
  return { key: "behind", label: "Behind plan" };
}

/* ------------------------------------------------------------------ */
/* Replan decision (runs on the server after the mentor answered)      */
/* ------------------------------------------------------------------ */

export type ReplanDecision = {
  needed: boolean;
  reason: string | null;
  /** Set when a replan was wanted but skipped (for example a very recent replan). */
  skipped?: string;
};

export const DEFAULT_REPLAN_COOLDOWN_MS = 5 * 60 * 1000;

/**
 * Combines the mentor's own judgement with a hard rule, so a student who is clearly behind
 * always gets a new plan even if the AI forgot to ask for one:
 *   replan if the mentor says so, OR the reported progress is >= 20 points behind the plan.
 * A replan is skipped if the plan was already changed a few minutes ago (avoids loops and cost).
 */
export function decideReplan(args: {
  reply: Pick<MentorReply, "replan_needed" | "replan_reason">;
  update: { week: number; completion_pct: number } | null;
  milestones: Milestones;
  blueprintVersion: number;
  blueprintUpdatedAt: string;
  now?: Date;
  cooldownMs?: number;
}): ReplanDecision {
  const now = args.now ?? new Date();
  const cooldownMs = args.cooldownMs ?? DEFAULT_REPLAN_COOLDOWN_MS;

  let needed = args.reply.replan_needed;
  let reason = args.reply.replan_reason?.trim() || null;

  if (!needed && args.update) {
    const planned = plannedPct(args.milestones, args.update.week);
    const lag = planned - args.update.completion_pct;
    if (lag >= REPLAN_LAG_THRESHOLD) {
      needed = true;
      reason = `You reported ${args.update.completion_pct}% complete in week ${args.update.week}, about ${lag} points behind the planned ${planned}%.`;
    }
  }

  if (!needed) return { needed: false, reason: null };
  if (!reason) reason = "Your situation changed and the plan needs adjusting.";

  const recentlyReplanned =
    args.blueprintVersion > 1 &&
    now.getTime() - new Date(args.blueprintUpdatedAt).getTime() < cooldownMs;
  if (recentlyReplanned) {
    return {
      needed: false,
      reason,
      skipped: "Your plan was updated a few minutes ago. I will re-check it at your next update.",
    };
  }

  return { needed: true, reason };
}
