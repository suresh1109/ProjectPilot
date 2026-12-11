import { MilestonesSchema } from "../schemas";
import {
  capacity,
  json,
  replanBlock,
  skillSplit,
  studentBlock,
  weeklyCap,
  type AgentContext,
  type AgentDefinition,
  type AgentPrompt,
} from "./shared";

/**
 * Strict schema that depends on the project: exact number of weeks, weekly hour cap,
 * sequential week numbers, valid dependencies, and a testing/docs/demo final week.
 * If the model breaks a rule, callGemini retries once and lists the broken rules.
 */
export function milestoneSchemaFor(ctx: AgentContext) {
  const cap = weeklyCap(ctx);
  const { personHours } = capacity(ctx);
  const n = ctx.duration_weeks;

  return MilestonesSchema.superRefine((v, c) => {
    if (v.total_weeks !== n) {
      c.addIssue({
        code: "custom",
        path: ["total_weeks"],
        message: `total_weeks must be exactly ${n}`,
      });
    }
    if (v.weeks.length !== n) {
      c.addIssue({
        code: "custom",
        path: ["weeks"],
        message: `weeks must contain exactly ${n} entries (got ${v.weeks.length})`,
      });
    }

    let total = 0;
    v.weeks.forEach((w, i) => {
      total += w.estimated_hours;

      if (w.week !== i + 1) {
        c.addIssue({
          code: "custom",
          path: ["weeks", i, "week"],
          message: `week numbers must run 1..${n} in order; entry ${i + 1} has week ${w.week}`,
        });
      }
      if (w.tasks.length < 2 || w.tasks.length > 8) {
        c.addIssue({
          code: "custom",
          path: ["weeks", i, "tasks"],
          message: `week ${w.week} needs between 2 and 8 tasks (got ${w.tasks.length})`,
        });
      }
      if (w.estimated_hours <= 0 || w.estimated_hours > cap + 0.5) {
        c.addIssue({
          code: "custom",
          path: ["weeks", i, "estimated_hours"],
          message: `week ${w.week}: estimated_hours must be above 0 and at most ${cap} (the team's weekly capacity), got ${w.estimated_hours}`,
        });
      }
      if (w.depends_on.some((d) => d < 1 || d >= w.week)) {
        c.addIssue({
          code: "custom",
          path: ["weeks", i, "depends_on"],
          message: `week ${w.week}: depends_on may only list EARLIER week numbers (1..${w.week - 1}); week 1 must use []`,
        });
      }
    });

    if (total < personHours * 0.5) {
      c.addIssue({
        code: "custom",
        path: ["weeks"],
        message: `the plan only uses ${total} hours; the team has about ${personHours}. Plan at least ${Math.ceil(
          personHours * 0.5
        )} hours in total`,
      });
    }

    const last = v.weeks[v.weeks.length - 1];
    if (last) {
      const text = `${last.title} ${last.tasks.join(" ")} ${last.deliverable}`.toLowerCase();
      if (!/(test|document|report|demo|presentation)/.test(text)) {
        c.addIssue({
          code: "custom",
          path: ["weeks", v.weeks.length - 1, "tasks"],
          message: "the final week must cover testing, documentation/report and the demo",
        });
      }
    }
  });
}

const SYSTEM = `You are an experienced academic project planner. You turn a project scope and technology stack into a realistic week-by-week execution plan for a student or small team.

RULES
1. Produce EXACTLY the number of weeks given. "total_weeks" equals that number. Weeks are numbered 1, 2, 3 ... in order.
2. Each week has a short "title", 3-6 specific "tasks", one concrete "deliverable" that can be checked at the end of the week, "estimated_hours", and "depends_on" (numbers of EARLIER weeks whose deliverables this week needs; week 1 uses []).
3. Tasks are specific and start with a verb (for example "Create the database tables for bookings and users"), each doable in a few hours. No vague tasks such as "work on backend".
4. HOURS: each week's estimated_hours must be realistic, between about 60% and 100% of the weekly capacity given below and NEVER above it. Total hours across all weeks must stay within the total capacity.
5. SHAPE OF THE PLAN
   - First week(s): environment setup, repository, design/wireframes, data model, and learning tasks for any technology the student rated 2/5 or lower.
   - Middle weeks: build the MVP features, most important and riskiest first, each feature as a vertical slice that works end to end.
   - Stretch features only after all MVP features are done, and only if time remains.
   - Second to last week: integration, bug fixing, testing with real users or sample data.
   - LAST week: final testing, documentation and project report, demo preparation and rehearsal. No new features in the last two weeks except polish and bug fixes.
6. Use the chosen technology stack in the tasks (name the real tools). Do not introduce tools that are not in the stack.
7. If the project has an external API or free-tier service, include an early task that proves it works (a "spike") before building on it.
8. If REPLAN CONTEXT is given: keep the same number of weeks; weeks up to the latest reported week describe what was actually done (start their deliverable with "Done:" or "Partly done:" based on the reported completion); redistribute unfinished work over the remaining weeks; cut or move stretch features first, then lowest-priority MVP items; keep the final week for testing, documentation and demo; mention the adjustment in the affected weeks' tasks.
9. Output ONLY one JSON object in the format below. No markdown, no commentary.

OUTPUT FORMAT (the values are only an illustration):
{
  "total_weeks": 8,
  "weeks": [
    {
      "week": 1,
      "title": "...",
      "tasks": ["...", "..."],
      "deliverable": "...",
      "estimated_hours": 5,
      "depends_on": []
    }
  ]
}`;

export function buildMilestonePrompt(ctx: AgentContext): AgentPrompt {
  const scope = ctx.blueprint.scope;
  const stack = ctx.blueprint.tech_stack;
  const { strong, weak } = skillSplit(ctx.profile.skills);
  const cap = weeklyCap(ctx);
  const { personHours, mvpBudget } = capacity(ctx);

  const scopeBlock = scope
    ? json({
        title: scope.title,
        objectives: scope.objectives,
        mvp_features: scope.mvp_features,
        stretch_features: scope.stretch_features,
        deliverables: scope.deliverables,
      })
    : "No scope available.";

  const stackBlock = stack
    ? stack.items.map((i) => `- ${i.category}: ${i.choice}`).join("\n")
    : "No tech stack available.";

  const replan = replanBlock(ctx);
  const previous = ctx.blueprint.milestones
    ? `CURRENT PLAN (to be adjusted):\n${json(ctx.blueprint.milestones)}`
    : "";

  const prompt = [
    replan ? "Re-plan the remaining weeks of this project." : "Create the week-by-week plan for this project.",
    "",
    "PROJECT SCOPE:",
    scopeBlock,
    "",
    "TECHNOLOGY STACK:",
    stackBlock,
    "",
    studentBlock(ctx),
    "",
    `PLAN CONSTRAINTS`,
    `- Number of weeks: exactly ${ctx.duration_weeks}`,
    `- Weekly capacity: ${cap} hours (never exceed it)`,
    `- Total capacity: about ${personHours} hours; MVP work should fit in about ${mvpBudget} hours`,
    `- Strong skills: ${strong.length ? strong.join(", ") : "none rated"}`,
    `- Weak skills (add learning tasks early): ${weak.length ? weak.join(", ") : "none rated"}`,
    replan ? "" : "",
    replan,
    previous ? "" : "",
    previous,
    "",
    "Return the JSON object now.",
  ]
    .filter((line, i, arr) => !(line === "" && (i === 0 || arr[i - 1] === "")))
    .join("\n");

  return { system: SYSTEM, prompt };
}

export const milestoneAgent: AgentDefinition = {
  name: "milestone",
  dbColumn: "milestones",
  requires: ["feasibility", "scope", "tech_stack"],
  implemented: true,
  temperature: 0.3,
  schema: MilestonesSchema,
  schemaFor: milestoneSchemaFor,
  buildPrompt: buildMilestonePrompt,
};
