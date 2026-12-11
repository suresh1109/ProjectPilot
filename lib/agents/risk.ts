import { RisksSchema } from "../schemas";
import {
  json,
  replanBlock,
  skillSplit,
  studentBlock,
  type AgentContext,
  type AgentDefinition,
  type AgentPrompt,
} from "./shared";

/** Strict schema that depends on the project duration. */
export function riskSchemaFor(ctx: AgentContext) {
  const n = ctx.duration_weeks;

  return RisksSchema.superRefine((v, c) => {
    if (v.risks.length < 6 || v.risks.length > 10) {
      c.addIssue({
        code: "custom",
        path: ["risks"],
        message: `risks must contain between 6 and 10 entries (got ${v.risks.length})`,
      });
    }

    const ids = new Set<string>();
    v.risks.forEach((r, i) => {
      if (ids.has(r.id)) {
        c.addIssue({
          code: "custom",
          path: ["risks", i, "id"],
          message: `duplicate id "${r.id}"; use R1, R2, R3 ...`,
        });
      }
      ids.add(r.id);

      if (r.relevant_week > n) {
        c.addIssue({
          code: "custom",
          path: ["risks", i, "relevant_week"],
          message: `relevant_week must be between 0 and ${n} (0 = whole project)`,
        });
      }
      if (r.mitigation.trim().length < 15) {
        c.addIssue({
          code: "custom",
          path: ["risks", i, "mitigation"],
          message: "mitigation must be a concrete action (at least one full sentence)",
        });
      }
      if (r.early_warning_signs.trim().length < 10) {
        c.addIssue({
          code: "custom",
          path: ["risks", i, "early_warning_signs"],
          message: "early_warning_signs must describe an observable sign",
        });
      }
    });

    const categories = new Set(v.risks.map((r) => r.category.trim().toLowerCase()));
    if (categories.size < 3) {
      c.addIssue({
        code: "custom",
        path: ["risks"],
        message: "cover at least 3 different risk categories",
      });
    }

    const hasHighHigh = v.risks.some((r) => r.probability === "high" && r.impact === "high");
    if (hasHighHigh && v.overall_risk_level === "low") {
      c.addIssue({
        code: "custom",
        path: ["overall_risk_level"],
        message: "overall_risk_level cannot be 'low' when a risk has high probability and high impact",
      });
    }
    if (
      v.overall_risk_level === "high" &&
      !v.risks.some((r) => r.probability === "high" || r.impact === "high")
    ) {
      c.addIssue({
        code: "custom",
        path: ["overall_risk_level"],
        message: "overall_risk_level 'high' needs at least one risk with high probability or high impact",
      });
    }
  });
}

const SYSTEM = `You are a risk analyst for student projects. You study the complete project blueprint (scope, technology stack, weekly plan, skills, hours) and find what is most likely to make THIS project fail or slip, and how to prevent that.

RULES
1. List 6 to 10 risks, sorted from most to least severe. Ids are "R1", "R2", ...
2. Every risk must be SPECIFIC to this project: tie it to a named task, week, technology, feature, API or skill gap from the blueprint. Generic risks such as "time may run out" or "team may not cooperate" are not allowed unless you connect them to a concrete part of the plan.
3. Fields:
   - "title": short and specific.
   - "category": choose from technical, skill_gap, schedule, scope, resource, dependency, quality, teamwork.
   - "probability" and "impact": low, medium or high, judged honestly from the student's skill ratings and the plan's hours.
   - "mitigation": a concrete action the student can take (what to do, by when), not advice like "be careful".
   - "early_warning_signs": an observable signal that the risk is happening (for example "Week 3 login still not working by Wednesday").
   - "relevant_week": the week number (1 to total weeks) when the risk is most likely to hit; 0 only for risks that apply to the whole project.
4. Look for these in particular and include the ones that apply:
   - technologies the student rated 2/5 or lower;
   - weeks whose estimated hours are close to the weekly capacity (no slack);
   - external APIs or free tiers (rate limits, quota, outages, changed terms);
   - features that depend on data, hardware or accounts the student may not have;
   - a final week that is too crowded with documentation and testing;
   - MVP features that are bigger than the plan assumes.
5. "overall_risk_level": "high" if any risk is high probability AND high impact, or several risks are high; "low" only if no risk is high on either; otherwise "medium".
6. If REPLAN CONTEXT is given, update the existing risks: re-rate them using the progress reported, add new risks created by the blockers or the changed plan, and remove risks that no longer apply.
7. Output ONLY one JSON object in the format below. No markdown, no commentary.

OUTPUT FORMAT (the values are only an illustration):
{
  "overall_risk_level": "medium",
  "risks": [
    {
      "id": "R1",
      "title": "...",
      "category": "technical",
      "probability": "high",
      "impact": "medium",
      "mitigation": "...",
      "early_warning_signs": "...",
      "relevant_week": 3
    }
  ]
}`;

export function buildRiskPrompt(ctx: AgentContext): AgentPrompt {
  const { feasibility, scope, tech_stack, milestones, risks } = ctx.blueprint;
  const { weak } = skillSplit(ctx.profile.skills);

  const planBlock = milestones
    ? milestones.weeks
        .map((w) => `Week ${w.week} (${w.estimated_hours} h) ${w.title}: ${w.tasks.join("; ")}`)
        .join("\n")
    : "No plan available.";

  const stackBlock = tech_stack
    ? tech_stack.items.map((i) => `- ${i.category}: ${i.choice}`).join("\n")
    : "No tech stack available.";

  const scopeBlock = scope
    ? json({ title: scope.title, mvp_features: scope.mvp_features, stretch_features: scope.stretch_features })
    : "No scope available.";

  const feasibilityBlock = feasibility
    ? `Verdict: ${feasibility.verdict} (score ${feasibility.score}/10)\nKnown concerns:\n${
        feasibility.concerns.map((x) => `- ${x.issue} (${x.evidence})`).join("\n") || "- none"
      }`
    : "No feasibility review available.";

  const replan = replanBlock(ctx);
  const previous = risks ? `CURRENT RISK REGISTER (to be updated):\n${json(risks)}` : "";

  const prompt = [
    "Assess the risks of this project and propose mitigations.",
    "",
    "SCOPE:",
    scopeBlock,
    "",
    "FEASIBILITY REVIEW:",
    feasibilityBlock,
    "",
    "TECHNOLOGY STACK:",
    stackBlock,
    "",
    "WEEKLY PLAN:",
    planBlock,
    "",
    studentBlock(ctx),
    `- Weak skills: ${weak.length ? weak.join(", ") : "none rated"}`,
    `- Weekly capacity: ${ctx.profile.hours_per_week * ctx.profile.team_size} hours`,
    `- Total weeks: ${ctx.duration_weeks}`,
    "",
    replan,
    previous,
    "Return the JSON object now.",
  ]
    .filter((line, i, arr) => !(line === "" && (i === 0 || arr[i - 1] === "")))
    .join("\n");

  return { system: SYSTEM, prompt };
}

export const riskAgent: AgentDefinition = {
  name: "risk",
  dbColumn: "risks",
  requires: ["feasibility", "scope", "tech_stack", "milestones"],
  implemented: true,
  temperature: 0.3,
  schema: RisksSchema,
  schemaFor: riskSchemaFor,
  buildPrompt: buildRiskPrompt,
};
