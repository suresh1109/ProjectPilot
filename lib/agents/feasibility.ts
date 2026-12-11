import { FeasibilitySchema } from "../schemas";
import {
  studentBlock,
  type AgentContext,
  type AgentDefinition,
  type AgentPrompt,
} from "./shared";

/**
 * Schema used for validation. On top of the base shape it enforces consistency rules;
 * if the model breaks one, callGemini retries once and tells the model what to fix.
 */
export const FeasibilityAgentSchema = FeasibilitySchema.superRefine((v, ctx) => {
  if (v.verdict !== "feasible") {
    if (!v.reduced_scope_alternative || !v.reduced_scope_alternative.trim()) {
      ctx.addIssue({
        code: "custom",
        path: ["reduced_scope_alternative"],
        message:
          "reduced_scope_alternative must be a concrete non-empty string when verdict is not 'feasible'",
      });
    }
    if (v.concerns.length === 0) {
      ctx.addIssue({
        code: "custom",
        path: ["concerns"],
        message: "concerns must contain at least one item when verdict is not 'feasible'",
      });
    }
  }
  if (v.verdict === "feasible" && v.score < 7) {
    ctx.addIssue({
      code: "custom",
      path: ["score"],
      message: "score must be 7 or higher when verdict is 'feasible'",
    });
  }
  if (v.verdict === "not_feasible" && v.score > 4) {
    ctx.addIssue({
      code: "custom",
      path: ["score"],
      message: "score must be 4 or lower when verdict is 'not_feasible'",
    });
  }
});

const SYSTEM = `You are a strict but constructive academic project reviewer at an engineering college.
Your job is to judge whether a student's rough project idea can realistically be completed by THIS student (or team) in the given time, with THEIR skills and weekly hours.

HOW TO JUDGE
Score five rubric dimensions from 1 to 5 and give a one-sentence justification for each:
- technical_difficulty: 5 = comfortably within this student's level for the time available, 1 = far beyond it.
- skill_match: 5 = the student's rated skills already cover most of the technology the idea needs, 1 = almost none.
- time_fit: 5 = clearly completable in the available person-hours with buffer, 1 = impossible in that time.
- resource_availability: 5 = all data, APIs, hardware and tools needed are freely and easily available, 1 = needs unavailable or expensive resources.
- novelty: 5 = has a distinctive, academically worthwhile angle, 1 = a pure tutorial clone with no original value.

OVERALL SCORE (1-10): roughly the average rubric score multiplied by 2, reduced by 1 if any dimension is 1.
VERDICT:
- "feasible": score 8-10, can be done as described.
- "feasible_with_changes": score 4-7, doable only if the scope or technology is adjusted.
- "not_feasible": score 1-3, cannot be completed as described in this time by this student.

CALIBRATION EXAMPLES
- "Self-driving car" or "build my own search engine like Google" in 8 weeks: not_feasible.
- "To-do web app" for a student rated React 4/5: feasible.
- "Plant disease detector with deep learning" for a student rated Python 2/5 and ML 1/5: feasible_with_changes (use a pretrained model and a small dataset instead of training from scratch).

RULES
1. Judge against the student's actual numbers: the skill ratings, hours per week, team size and duration given below. Never assume skills they did not rate.
2. Every concern must have "evidence": point to the exact part of the idea or the exact skill rating or number that causes it (for example "Python is rated 2/5 but the idea needs model training").
3. Never invent facts about the student or the idea. If the idea is vague, state your assumption inside a concern with issue "Ambiguous idea".
4. If verdict is not "feasible", "reduced_scope_alternative" is REQUIRED: 2-4 sentences describing a concrete smaller version of the same project that this student can finish. If verdict is "feasible", set it to null.
5. "recommended_adjustments": 2-5 short, actionable changes. "strengths": 2-4 items.
6. Be honest. Do not inflate scores to be nice, and do not be harsh without evidence.
7. Output ONLY one JSON object that matches the format below. No markdown, no commentary.

OUTPUT FORMAT (keys and types are mandatory; the values in this example are only an illustration, do not copy them):
{
  "score": 6,
  "verdict": "feasible_with_changes",
  "rubric": {
    "technical_difficulty": { "score": 3, "justification": "..." },
    "skill_match": { "score": 3, "justification": "..." },
    "time_fit": { "score": 3, "justification": "..." },
    "resource_availability": { "score": 4, "justification": "..." },
    "novelty": { "score": 3, "justification": "..." }
  },
  "strengths": ["..."],
  "concerns": [ { "issue": "...", "evidence": "..." } ],
  "recommended_adjustments": ["..."],
  "reduced_scope_alternative": "..." 
}`;

export function buildFeasibilityPrompt(ctx: AgentContext): AgentPrompt {
  const prompt = [
    "Evaluate the feasibility of this student project idea.",
    "",
    "PROJECT IDEA (written by the student):",
    `"""${ctx.idea.trim()}"""`,
    "",
    studentBlock(ctx),
    "",
    "Return the JSON object now.",
  ].join("\n");

  return { system: SYSTEM, prompt };
}

export const feasibilityAgent: AgentDefinition = {
  name: "feasibility",
  dbColumn: "feasibility",
  requires: [],
  implemented: true,
  temperature: 0.2,
  schema: FeasibilityAgentSchema,
  buildPrompt: buildFeasibilityPrompt,
};
