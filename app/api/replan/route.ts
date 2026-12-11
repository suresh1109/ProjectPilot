import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "../../../lib/supabase/server";
import { callGemini } from "../../../lib/gemini";
import { aiErrorResponse, fail } from "../../../lib/apiErrors";
import { AGENTS } from "../../../lib/agents";
import {
  resolveSchema,
  type AgentContext,
  type BlueprintSections,
} from "../../../lib/agents/shared";
import type { ProgressUpdate } from "../../../lib/schemas";

export const maxDuration = 60;
export const dynamic = "force-dynamic";

const BodySchema = z.object({
  projectId: z.string().uuid(),
  step: z.enum(["milestone", "risk"]),
  reason: z.string().trim().max(300).optional(),
});

/**
 * POST /api/replan   { projectId, step: "milestone" | "risk", reason? }
 *
 * Re-runs ONE planning agent with the student's progress history and the reason for the change.
 * The browser calls "milestone" first (this bumps blueprints.version), then "risk"
 * (which sees the new plan). One step per request keeps each call inside the time limit.
 */
export async function POST(request: Request) {
  let body: z.infer<typeof BodySchema>;
  try {
    body = BodySchema.parse(await request.json());
  } catch {
    return fail(400, 'Body must be JSON: { "projectId": "<uuid>", "step": "milestone" | "risk" }', "BAD_REQUEST");
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return fail(401, "Please log in.", "UNAUTHENTICATED");

  const { data: project, error: projectError } = await supabase
    .from("projects")
    .select("*")
    .eq("id", body.projectId)
    .eq("student_id", user.id)
    .maybeSingle();
  if (projectError) return fail(500, projectError.message, "DB_ERROR");
  if (!project) return fail(404, "Project not found.", "PROJECT_NOT_FOUND");

  const [profileRes, blueprintRes, updatesRes] = await Promise.all([
    supabase.from("profiles").select("*").eq("id", user.id).maybeSingle(),
    supabase.from("blueprints").select("*").eq("project_id", project.id).maybeSingle(),
    supabase
      .from("progress_updates")
      .select("*")
      .eq("project_id", project.id)
      .order("created_at", { ascending: true })
      .limit(50),
  ]);
  const dbError = profileRes.error ?? blueprintRes.error ?? updatesRes.error;
  if (dbError) return fail(500, dbError.message, "DB_ERROR");

  const profile = profileRes.data;
  const bp = blueprintRes.data;
  if (!profile) return fail(404, "Profile not found.", "NO_PROFILE");
  if (!bp || !bp.feasibility || !bp.scope || !bp.tech_stack || !bp.milestones || !bp.risks) {
    return fail(409, "There is no complete plan to adjust yet.", "BLUEPRINT_INCOMPLETE");
  }

  const sections: BlueprintSections = {
    feasibility: bp.feasibility,
    scope: bp.scope,
    tech_stack: bp.tech_stack,
    milestones: bp.milestones,
    risks: bp.risks,
  };

  const ctx: AgentContext = {
    idea: project.idea_text,
    profile: {
      full_name: profile.full_name ?? "",
      branch: profile.branch ?? null,
      year: profile.year ?? null,
      skill_level: profile.skill_level ?? null,
      skills: profile.skills ?? {},
      hours_per_week: profile.hours_per_week ?? 5,
      team_size: profile.team_size ?? 1,
    },
    duration_weeks: project.duration_weeks ?? 8,
    blueprint: sections,
    progress_updates: (updatesRes.data ?? []) as ProgressUpdate[],
    replan_reason: body.reason || "The student's progress or situation changed.",
  };

  const def = AGENTS[body.step];

  try {
    const { system, prompt } = def.buildPrompt(ctx);
    const result = await callGemini({
      system,
      prompt,
      schema: resolveSchema(def, ctx),
      temperature: def.temperature,
    });

    const version = (bp.version ?? 1) + (body.step === "milestone" ? 1 : 0);
    const update =
      body.step === "milestone" ? { milestones: result, version } : { risks: result };

    const { error: saveError } = await supabase
      .from("blueprints")
      .update(update)
      .eq("project_id", project.id);
    if (saveError) return fail(500, saveError.message, "DB_ERROR");

    return NextResponse.json({ step: body.step, version, result });
  } catch (err) {
    return aiErrorResponse(err, `replan:${body.step}`);
  }
}
