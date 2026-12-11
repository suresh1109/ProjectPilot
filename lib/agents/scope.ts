import { ScopeSchema } from "../schemas";
import {
  capacity,
  json,
  studentBlock,
  type AgentContext,
  type AgentDefinition,
  type AgentPrompt,
} from "./shared";

export const ScopeAgentSchema = ScopeSchema.superRefine((v, ctx) => {
  const needs: [keyof typeof v, number][] = [
    ["objectives", 2],
    ["in_scope", 1],
    ["out_of_scope", 1],
    ["deliverables", 1],
    ["mvp_features", 1],
  ];
  for (const [key, min] of needs) {
    const value = v[key];
    if (Array.isArray(value) && value.length < min) {
      ctx.addIssue({
        code: "custom",
        path: [key],
        message: `${String(key)} must contain at least ${min} item(s)`,
      });
    }
  }
});

const SYSTEM = `You are an academic project mentor who turns a rough idea into a clear, achievable project scope.
The scope must fit what THIS student (or team) can really deliver in the available time with their skills.

RULES
1. Apply EVERY recommended adjustment from the feasibility review.
2. If the feasibility verdict is "feasible_with_changes" or "not_feasible", build the scope on the "reduced_scope_alternative" (plus the adjustments), not on the original over-ambitious idea.
3. "title": at most 10 words, specific and professional.
4. "problem_statement": 2-4 sentences: who has the problem, what the problem is, why it matters.
5. "objectives": 3-5 measurable objectives, each starting with an action verb (Design, Build, Evaluate...).
6. "in_scope": 4-8 concrete items. "out_of_scope": 3-6 items that are explicitly NOT built (this protects the student from scope creep).
7. "deliverables": 4-7 concrete artifacts (for example working prototype, source code repository, project report, final demo, user guide).
8. "mvp_features": 3-7 features that together can be built within the MVP hour budget given below, using skills the student actually has. Each feature is one short sentence of what the user can do.
9. "stretch_features": 2-4 optional features to add only if the MVP is finished early.
10. Do not invent requirements the student never implied, and do not list technologies here (technology is chosen in the next step).
11. Output ONLY one JSON object in the format below. No markdown, no commentary.

OUTPUT FORMAT (the values are only an illustration):
{
  "title": "...",
  "problem_statement": "...",
  "objectives": ["..."],
  "in_scope": ["..."],
  "out_of_scope": ["..."],
  "deliverables": ["..."],
  "mvp_features": ["..."],
  "stretch_features": ["..."]
}`;

export function buildScopePrompt(ctx: AgentContext): AgentPrompt {
  const f = ctx.blueprint.feasibility;
  const { mvpBudget } = capacity(ctx);

  const feasibilityBlock = f
    ? json({
        verdict: f.verdict,
        score: f.score,
        concerns: f.concerns,
        recommended_adjustments: f.recommended_adjustments,
        reduced_scope_alternative: f.reduced_scope_alternative,
      })
    : "No feasibility review available.";

  const prompt = [
    "Define the project scope.",
    "",
    "ORIGINAL IDEA (written by the student):",
    `"""${ctx.idea.trim()}"""`,
    "",
    "FEASIBILITY REVIEW (summary):",
    feasibilityBlock,
    "",
    studentBlock(ctx),
    "",
    `MVP hour budget: about ${mvpBudget} hours in total. The MVP features must fit inside it.`,
    "",
    "Return the JSON object now.",
  ].join("\n");

  return { system: SYSTEM, prompt };
}

export const scopeAgent: AgentDefinition = {
  name: "scope",
  dbColumn: "scope",
  requires: ["feasibility"],
  implemented: true,
  temperature: 0.3,
  schema: ScopeAgentSchema,
  buildPrompt: buildScopePrompt,
};
