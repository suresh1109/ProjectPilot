import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "../../../../lib/supabase/server";
import { fail } from "../../../../lib/apiErrors";
import { assessHealth, computeHealthSignals } from "../../../../lib/health";
import { generateHealth } from "../../../../lib/agents/faculty";
import type { Milestones, ProgressUpdate, Risks } from "../../../../lib/schemas";

export const maxDuration = 60;
export const dynamic = "force-dynamic";

const BodySchema = z.object({
  projectId: z.string().uuid(),
  /** set to false to skip the AI and use the built-in rule-based note */
  useAi: z.boolean().optional(),
});

/**
 * POST /api/faculty/health   { projectId, useAi? }      (faculty only)
 *
 * Works out the project's health with fixed rules, asks the AI for the three-line mentor note
 * (falling back to a rule-based note if the AI is unavailable), and saves the result in
 * projects.health. Response: { health, source: "ai" | "rules", aiError? }
 */
export async function POST(request: Request) {
  let body: z.infer<typeof BodySchema>;
  try {
    body = BodySchema.parse(await request.json());
  } catch {
    return fail(400, 'Body must be JSON: { "projectId": "<uuid>" }', "BAD_REQUEST");
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return fail(401, "Please log in.", "UNAUTHENTICATED");

  // Faculty only. (Row Level Security also limits who can read and update other students' projects.)
  const { data: me, error: meError } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();
  if (meError) return fail(500, meError.message, "DB_ERROR");
  if (me?.role !== "faculty") return fail(403, "Only faculty can do this.", "FORBIDDEN");

  const { data: project, error: projectError } = await supabase
    .from("projects")
    .select("*")
    .eq("id", body.projectId)
    .maybeSingle();
  if (projectError) return fail(500, projectError.message, "DB_ERROR");
  if (!project) return fail(404, "Project not found.", "PROJECT_NOT_FOUND");

  const [studentRes, blueprintRes, updatesRes] = await Promise.all([
    supabase.from("profiles").select("full_name").eq("id", project.student_id).maybeSingle(),
    supabase.from("blueprints").select("*").eq("project_id", project.id).maybeSingle(),
    supabase
      .from("progress_updates")
      .select("*")
      .eq("project_id", project.id)
      .order("created_at", { ascending: true })
      .limit(200),
  ]);
  const dbError = studentRes.error ?? blueprintRes.error ?? updatesRes.error;
  if (dbError) return fail(500, dbError.message, "DB_ERROR");

  const bp = blueprintRes.data;
  if (!bp || !bp.milestones) {
    return fail(409, "This project has no finished plan yet, so there is nothing to assess.", "NO_PLAN");
  }

  const updates = (updatesRes.data ?? []) as ProgressUpdate[];
  const signals = computeHealthSignals({
    createdAt: project.created_at,
    durationWeeks: project.duration_weeks ?? 8,
    milestones: bp.milestones as Milestones,
    risks: (bp.risks ?? null) as Risks | null,
    updates: updates.map((u) => ({ ...u, blockers: u.blockers ?? [] })),
    planVersion: bp.version ?? 1,
  });
  const { status, flags } = assessHealth(signals);

  const title: string =
    project.title || bp.scope?.title || (project.idea_text as string).slice(0, 60);

  const result = await generateHealth(
    {
      title,
      studentName: studentRes.data?.full_name || "the student",
      signals,
      status,
      flags,
      recentUpdates: updates,
    },
    { useAi: body.useAi }
  );

  // .select() so we can tell if the update was silently blocked (0 rows)
  const { data: saved, error: saveError } = await supabase
    .from("projects")
    .update({ health: result.health })
    .eq("id", project.id)
    .select("id");
  if (saveError) return fail(500, saveError.message, "DB_ERROR");
  if (!saved || saved.length === 0) {
    return fail(
      500,
      "The summary could not be saved. Check that the faculty update policy from supabase/schema.sql exists.",
      "SAVE_BLOCKED"
    );
  }

  return NextResponse.json({
    health: result.health,
    source: result.source,
    ...(result.aiError ? { aiError: result.aiError } : {}),
  });
}
