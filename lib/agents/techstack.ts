import { TechStackSchema } from "../schemas";
import {
  json,
  skillSplit,
  studentBlock,
  type AgentContext,
  type AgentDefinition,
  type AgentPrompt,
} from "./shared";

export const TechStackAgentSchema = TechStackSchema.superRefine((v, c) => {
  if (v.items.length < 4 || v.items.length > 10) {
    c.addIssue({
      code: "custom",
      path: ["items"],
      message: `items must contain between 4 and 10 entries (got ${v.items.length})`,
    });
  }

  const seen = new Set<string>();
  v.items.forEach((item, i) => {
    const key = item.category.trim().toLowerCase();
    if (seen.has(key)) {
      c.addIssue({
        code: "custom",
        path: ["items", i, "category"],
        message: `duplicate category "${item.category}"; merge it into one item`,
      });
    }
    seen.add(key);

    if (item.reasoning.trim().length < 20) {
      c.addIssue({
        code: "custom",
        path: ["items", i, "reasoning"],
        message: "reasoning must be a real 1-2 sentence explanation tied to the project or the student's skills",
      });
    }
    if (item.alternatives.length < 1 || item.alternatives.length > 3) {
      c.addIssue({
        code: "custom",
        path: ["items", i, "alternatives"],
        message: "each item needs 1 to 3 alternatives, each with a specific reason_rejected",
      });
    }
  });

  if (!v.summary.trim()) {
    c.addIssue({ code: "custom", path: ["summary"], message: "summary must not be empty" });
  }
});

const SYSTEM = `You are a senior software engineer mentoring a student who must choose a technology stack for an academic project.
Recommend the stack that THIS student can realistically learn and use to finish the MVP in the given time, at zero cost.

RULES
1. Everything must be FREE for a student: open source, or a free tier that is enough for a project of this size. If a free tier has a limit that matters (for example API rate limits or database size), mention it in the reasoning.
2. Match the student's skills. Prefer technologies they rated 3/5 or higher. You may include AT MOST ONE core technology that they rated 2/5 or lower (or did not rate), only if it is clearly the best fit; in that case say in the reasoning that it is a learning cost and what to learn first.
3. Choose the SIMPLEST stack that delivers the MVP features. No microservices, containers orchestration or enterprise tooling for a student project. Fewer moving parts means a finished project.
4. Use these category names when they apply: "Frontend", "Backend", "Database", "AI / ML" (only if the scope really needs it), "Hosting / Deployment", "Version control & collaboration", "Testing", "Other tools" (libraries or external APIs). Give 5 to 9 items, one per category, no duplicates. Skip a category that the project does not need (for example no Frontend for a pure hardware project).
5. For each item:
   - "choice": the specific tool or tools (for example "React with Vite and Tailwind CSS"), never a vague category.
   - "reasoning": 1-2 sentences that connect the choice to a concrete MVP feature or to the student's skill ratings.
   - "alternatives": 1 or 2 realistic alternatives, each with a "reason_rejected" that is specific to this student and project (not just "worse" or "less popular").
6. For AI or machine-learning features, prefer hosted free APIs or pretrained models over training a model from scratch, unless training is the explicit goal of the project.
7. "summary": 2-3 sentences explaining how the pieces fit together and the main trade-off you made.
8. Do not invent facts about the student. Use only the skill ratings given.
9. Output ONLY one JSON object in the format below. No markdown, no commentary.

OUTPUT FORMAT (the values are only an illustration):
{
  "items": [
    {
      "category": "Frontend",
      "choice": "...",
      "reasoning": "...",
      "alternatives": [ { "name": "...", "reason_rejected": "..." } ]
    }
  ],
  "summary": "..."
}`;

export function buildTechStackPrompt(ctx: AgentContext): AgentPrompt {
  const scope = ctx.blueprint.scope;
  const f = ctx.blueprint.feasibility;
  const { strong, weak } = skillSplit(ctx.profile.skills);

  const scopeBlock = scope
    ? json({
        title: scope.title,
        problem_statement: scope.problem_statement,
        in_scope: scope.in_scope,
        mvp_features: scope.mvp_features,
        stretch_features: scope.stretch_features,
        deliverables: scope.deliverables,
      })
    : "No scope available.";

  const prompt = [
    "Recommend the technology stack for this project.",
    "",
    "PROJECT SCOPE:",
    scopeBlock,
    "",
    f && f.recommended_adjustments.length
      ? `FEASIBILITY ADJUSTMENTS TO RESPECT:\n- ${f.recommended_adjustments.join("\n- ")}`
      : "",
    "",
    studentBlock(ctx),
    "",
    `Strong skills (3/5 or higher): ${strong.length ? strong.join(", ") : "none rated"}`,
    `Weak skills (2/5 or lower): ${weak.length ? weak.join(", ") : "none rated"}`,
    "",
    "Return the JSON object now.",
  ]
    .filter((line, i, arr) => !(line === "" && arr[i - 1] === ""))
    .join("\n");

  return { system: SYSTEM, prompt };
}

export const techStackAgent: AgentDefinition = {
  name: "techstack",
  dbColumn: "tech_stack",
  requires: ["feasibility", "scope"],
  implemented: true,
  temperature: 0.3,
  schema: TechStackAgentSchema,
  buildPrompt: buildTechStackPrompt,
};
