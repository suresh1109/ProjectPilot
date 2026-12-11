import type { z } from "zod";
import type {
  AgentName,
  Feasibility,
  Milestones,
  Profile,
  ProgressUpdate,
  Risks,
  Scope,
  TechStack,
} from "../schemas";

/** Column names of the `blueprints` table that hold agent output. */
export type BlueprintColumn =
  | "feasibility"
  | "scope"
  | "tech_stack"
  | "milestones"
  | "risks";

export type BlueprintSections = {
  feasibility: Feasibility | null;
  scope: Scope | null;
  tech_stack: TechStack | null;
  milestones: Milestones | null;
  risks: Risks | null;
};

export type StudentProfile = Pick<
  Profile,
  "full_name" | "branch" | "year" | "skill_level" | "skills" | "hours_per_week" | "team_size"
>;

/** Everything an agent may need. The API route builds this from the database. */
export type AgentContext = {
  idea: string;
  profile: StudentProfile;
  duration_weeks: number;
  blueprint: BlueprintSections;
  /** Used by replanning (Part 6) */
  progress_updates?: ProgressUpdate[];
  replan_reason?: string;
};

export type AgentPrompt = { system: string; prompt: string };

export type AgentDefinition = {
  name: AgentName;
  dbColumn: BlueprintColumn;
  /** Blueprint sections that must already exist before this agent can run. */
  requires: BlueprintColumn[];
  /** false = placeholder */
  implemented: boolean;
  temperature: number;
  /** Context-free schema (shape + basic rules). */
  schema: z.ZodType;
  /**
   * Optional stricter schema that depends on the project (duration, weekly hours...).
   * Use resolveSchema(def, ctx) to pick the right one.
   */
  schemaFor?: (ctx: AgentContext) => z.ZodType;
  buildPrompt: (ctx: AgentContext) => AgentPrompt;
};

/** The schema to validate with for this project. */
export function resolveSchema(def: AgentDefinition, ctx: AgentContext): z.ZodType {
  return def.schemaFor ? def.schemaFor(ctx) : def.schema;
}

export function emptyBlueprint(): BlueprintSections {
  return { feasibility: null, scope: null, tech_stack: null, milestones: null, risks: null };
}

/* ------------------------------------------------------------------ */
/* Prompt helpers                                                      */
/* ------------------------------------------------------------------ */

export function formatSkills(skills: Record<string, number>): string {
  const entries = Object.entries(skills ?? {}).sort((a, b) => b[1] - a[1]);
  if (entries.length === 0) {
    return "No skill ratings provided (assume beginner-to-intermediate and say so in your output where relevant)";
  }
  return entries.map(([name, level]) => `${name}: ${level}/5`).join(", ");
}

/** Splits rated skills into strong (>= 3) and weak (<= 2). */
export function skillSplit(skills: Record<string, number>) {
  const entries = Object.entries(skills ?? {});
  return {
    strong: entries.filter(([, v]) => v >= 3).map(([k, v]) => `${k} (${v}/5)`),
    weak: entries.filter(([, v]) => v <= 2).map(([k, v]) => `${k} (${v}/5)`),
  };
}

export function weeklyCap(ctx: Pick<AgentContext, "profile">): number {
  return ctx.profile.hours_per_week * ctx.profile.team_size;
}

export function capacity(ctx: Pick<AgentContext, "profile" | "duration_weeks">) {
  const personHours = ctx.profile.hours_per_week * ctx.duration_weeks * ctx.profile.team_size;
  // ~60% of time for building the MVP; the rest for testing, documentation and demo
  const mvpBudget = Math.round(personHours * 0.6);
  return { personHours, mvpBudget };
}

export function studentBlock(ctx: Pick<AgentContext, "profile" | "duration_weeks">): string {
  const p = ctx.profile;
  const { personHours, mvpBudget } = capacity(ctx);
  return [
    "STUDENT PROFILE",
    `- Branch / year: ${p.branch ?? "not given"} / ${p.year ?? "not given"}`,
    `- Self-assessed level: ${p.skill_level ?? "not assessed"}`,
    `- Team size: ${p.team_size}`,
    `- Hours per week per person: ${p.hours_per_week}`,
    `- Skill ratings (1 = never used, 3 = can follow tutorials, 5 = can build alone): ${formatSkills(
      p.skills
    )}`,
    "",
    "TIME BUDGET",
    `- Duration: ${ctx.duration_weeks} weeks`,
    `- Total capacity: about ${personHours} person-hours`,
    `- Plan the MVP around ${mvpBudget} hours; the rest is for testing, documentation and the final demo`,
  ].join("\n");
}

/**
 * Extra context when the plan is being adjusted after student progress updates.
 * Returns an empty string for a first-time plan.
 */
export function replanBlock(ctx: AgentContext): string {
  const updates = [...(ctx.progress_updates ?? [])].sort((a, b) => a.week - b.week).slice(-6);
  if (updates.length === 0 && !ctx.replan_reason) return "";

  const lines: string[] = ["REPLAN CONTEXT (the student is already working; adjust the existing plan)"];
  if (ctx.replan_reason) lines.push(`- Why the plan must change: ${ctx.replan_reason}`);
  if (updates.length > 0) {
    const latest = updates[updates.length - 1];
    lines.push(`- Latest reported week: ${latest.week} (completion ${latest.completion_pct}%)`);
    lines.push("- Progress history:");
    for (const u of updates) {
      const blockers = u.blockers.length ? ` | blockers: ${u.blockers.join("; ")}` : "";
      lines.push(`  * week ${u.week}: ${u.completion_pct}% - ${u.summary}${blockers}`);
    }
  }
  return lines.join("\n");
}

export function json(value: unknown): string {
  return JSON.stringify(value, null, 2);
}
