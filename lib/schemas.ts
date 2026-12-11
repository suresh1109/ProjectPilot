import { z } from "zod";

/* ------------------------------------------------------------------ */
/* Agent names + mapping to blueprint DB columns                       */
/* ------------------------------------------------------------------ */

export const AGENT_NAMES = [
  "feasibility",
  "scope",
  "techstack",
  "milestone",
  "risk",
] as const;
export type AgentName = (typeof AGENT_NAMES)[number];

/** Which blueprints column each pipeline agent writes to. */
export const AGENT_DB_COLUMN: Record<AgentName, string> = {
  feasibility: "feasibility",
  scope: "scope",
  techstack: "tech_stack",
  milestone: "milestones",
  risk: "risks",
};

/* ------------------------------------------------------------------ */
/* Shared helpers                                                      */
/* ------------------------------------------------------------------ */

export const Level3 = z.enum(["low", "medium", "high"]);
export type Level3 = z.infer<typeof Level3>;

/* ------------------------------------------------------------------ */
/* 1. Feasibility                                                      */
/* ------------------------------------------------------------------ */

const RubricItem = z.object({
  score: z.number().min(1).max(5),
  justification: z.string(),
});

export const FeasibilitySchema = z.object({
  score: z.number().min(1).max(10),
  verdict: z.enum(["feasible", "feasible_with_changes", "not_feasible"]),
  rubric: z.object({
    technical_difficulty: RubricItem,
    skill_match: RubricItem,
    time_fit: RubricItem,
    resource_availability: RubricItem,
    novelty: RubricItem,
  }),
  strengths: z.array(z.string()),
  concerns: z.array(
    z.object({
      issue: z.string(),
      evidence: z.string(),
    })
  ),
  recommended_adjustments: z.array(z.string()),
  reduced_scope_alternative: z.string().nullable(),
});
export type Feasibility = z.infer<typeof FeasibilitySchema>;

/* ------------------------------------------------------------------ */
/* 2. Scope                                                            */
/* ------------------------------------------------------------------ */

export const ScopeSchema = z.object({
  title: z.string(),
  problem_statement: z.string(),
  objectives: z.array(z.string()),
  in_scope: z.array(z.string()),
  out_of_scope: z.array(z.string()),
  deliverables: z.array(z.string()),
  mvp_features: z.array(z.string()),
  stretch_features: z.array(z.string()),
});
export type Scope = z.infer<typeof ScopeSchema>;

/* ------------------------------------------------------------------ */
/* 3. Tech stack                                                       */
/* ------------------------------------------------------------------ */

export const TechStackSchema = z.object({
  items: z.array(
    z.object({
      category: z.string(),
      choice: z.string(),
      reasoning: z.string(),
      alternatives: z.array(
        z.object({
          name: z.string(),
          reason_rejected: z.string(),
        })
      ),
    })
  ),
  summary: z.string(),
});
export type TechStack = z.infer<typeof TechStackSchema>;

/* ------------------------------------------------------------------ */
/* 4. Milestones                                                       */
/* ------------------------------------------------------------------ */

export const MilestonesSchema = z.object({
  total_weeks: z.number().int().min(1),
  weeks: z.array(
    z.object({
      week: z.number().int().min(1),
      title: z.string(),
      tasks: z.array(z.string()),
      deliverable: z.string(),
      estimated_hours: z.number().min(0),
      depends_on: z.array(z.number().int()),
    })
  ),
});
export type Milestones = z.infer<typeof MilestonesSchema>;

/* ------------------------------------------------------------------ */
/* 5. Risks                                                            */
/* ------------------------------------------------------------------ */

export const RisksSchema = z.object({
  overall_risk_level: Level3,
  risks: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      category: z.string(),
      probability: Level3,
      impact: Level3,
      mitigation: z.string(),
      early_warning_signs: z.string(),
      relevant_week: z.number().int().min(0),
    })
  ),
});
export type Risks = z.infer<typeof RisksSchema>;

/* ------------------------------------------------------------------ */
/* 6. Mentor chat reply                                                */
/* ------------------------------------------------------------------ */

export const ProgressUpdateInputSchema = z.object({
  week: z.number().int().min(0),
  completion_pct: z.number().int().min(0).max(100),
  blockers: z.array(z.string()),
  summary: z.string(),
});
export type ProgressUpdateInput = z.infer<typeof ProgressUpdateInputSchema>;

export const MentorReplySchema = z.object({
  reply: z.string(),
  progress_update: ProgressUpdateInputSchema.nullable(),
  replan_needed: z.boolean(),
  replan_reason: z.string().nullable(),
});
export type MentorReply = z.infer<typeof MentorReplySchema>;

/* ------------------------------------------------------------------ */
/* 7. Faculty health summary                                           */
/* ------------------------------------------------------------------ */

export const HealthSchema = z.object({
  status: z.enum(["green", "amber", "red"]),
  summary: z.string(),
  flags: z.array(z.string()),
});
export type Health = z.infer<typeof HealthSchema>;

/* ------------------------------------------------------------------ */
/* Database row types                                                  */
/* ------------------------------------------------------------------ */

export const SkillLevel = z.enum(["beginner", "intermediate", "advanced"]);
export type SkillLevel = z.infer<typeof SkillLevel>;

export const ProfileSchema = z.object({
  id: z.string().uuid(),
  full_name: z.string(),
  role: z.enum(["student", "faculty"]),
  branch: z.string().nullable(),
  year: z.number().int().nullable(),
  skill_level: SkillLevel.nullable(),
  skills: z.record(z.string(), z.number().min(1).max(5)),
  hours_per_week: z.number().int().min(1).max(80),
  team_size: z.number().int().min(1).max(10),
  created_at: z.string().optional(),
});
export type Profile = z.infer<typeof ProfileSchema>;

/** Body accepted by POST/PUT /api/profile (id and role come from the session). */
export const ProfileInputSchema = ProfileSchema.omit({
  id: true,
  role: true,
  created_at: true,
});
export type ProfileInput = z.infer<typeof ProfileInputSchema>;

export const ProjectSchema = z.object({
  id: z.string().uuid(),
  student_id: z.string().uuid(),
  idea_text: z.string(),
  title: z.string().nullable(),
  status: z.enum(["planning", "active", "completed"]),
  current_stage: z.string(),
  duration_weeks: z.number().int().min(1).max(52),
  health: HealthSchema.nullable(),
  created_at: z.string(),
});
export type Project = z.infer<typeof ProjectSchema>;

export const NewProjectInputSchema = z.object({
  idea_text: z.string().min(20, "Describe your idea in at least 20 characters"),
  duration_weeks: z.number().int().min(1).max(52).default(8),
});
export type NewProjectInput = z.infer<typeof NewProjectInputSchema>;

export const BlueprintSchema = z.object({
  id: z.string().uuid(),
  project_id: z.string().uuid(),
  feasibility: FeasibilitySchema.nullable(),
  scope: ScopeSchema.nullable(),
  tech_stack: TechStackSchema.nullable(),
  milestones: MilestonesSchema.nullable(),
  risks: RisksSchema.nullable(),
  version: z.number().int(),
  updated_at: z.string(),
});
export type Blueprint = z.infer<typeof BlueprintSchema>;

export const ProgressUpdateSchema = z.object({
  id: z.string().uuid(),
  project_id: z.string().uuid(),
  week: z.number().int(),
  summary: z.string(),
  completion_pct: z.number().int().min(0).max(100),
  blockers: z.array(z.string()),
  created_at: z.string(),
});
export type ProgressUpdate = z.infer<typeof ProgressUpdateSchema>;

export const ChatMessageSchema = z.object({
  id: z.string().uuid(),
  project_id: z.string().uuid(),
  role: z.enum(["user", "assistant"]),
  content: z.string(),
  created_at: z.string(),
});
export type ChatMessage = z.infer<typeof ChatMessageSchema>;

export const DocumentType = z.enum(["synopsis", "methodology", "progress_report"]);
export type DocumentType = z.infer<typeof DocumentType>;

export const DocumentSchema = z.object({
  id: z.string().uuid(),
  project_id: z.string().uuid(),
  type: DocumentType,
  content: z.string(),
  created_at: z.string(),
});
export type DocumentRow = z.infer<typeof DocumentSchema>;
