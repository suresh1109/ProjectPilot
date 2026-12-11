import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "../../../lib/supabase/server";
import { aiErrorResponse, fail } from "../../../lib/apiErrors";
import { generateDocument, type DocumentContext } from "../../../lib/agents/documents";
import { currentWeek } from "../../../lib/progress";
import { DocumentType, type ProgressUpdate } from "../../../lib/schemas";

export const maxDuration = 60;
export const dynamic = "force-dynamic";

const BodySchema = z.object({
  projectId: z.string().uuid(),
  type: DocumentType,
});

/**
 * POST /api/docs   { projectId, type: "synopsis" | "methodology" | "progress_report" }
 * Writes the document with the AI from the saved blueprint and progress updates,
 * saves it as a NEW version in `documents`, and returns it: { document }.
 */
export async function POST(request: Request) {
  let body: z.infer<typeof BodySchema>;
  try {
    body = BodySchema.parse(await request.json());
  } catch {
    return fail(
      400,
      'Body must be JSON: { "projectId": "<uuid>", "type": "synopsis" | "methodology" | "progress_report" }',
      "BAD_REQUEST"
    );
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
      .limit(100),
  ]);
  const dbError = profileRes.error ?? blueprintRes.error ?? updatesRes.error;
  if (dbError) return fail(500, dbError.message, "DB_ERROR");

  const profile = profileRes.data;
  const bp = blueprintRes.data;
  if (!profile) return fail(404, "Profile not found.", "NO_PROFILE");
  if (!bp || !bp.feasibility || !bp.scope || !bp.tech_stack || !bp.milestones || !bp.risks) {
    return fail(409, "Finish building your blueprint before generating documents.", "BLUEPRINT_INCOMPLETE");
  }

  const duration: number = project.duration_weeks ?? 8;

  const ctx: DocumentContext = {
    idea: project.idea_text,
    student: {
      name: profile.full_name ?? "",
      branch: profile.branch ?? null,
      year: profile.year ?? null,
    },
    duration_weeks: duration,
    current_week: currentWeek(project.created_at, duration),
    plan_version: bp.version ?? 1,
    blueprint: {
      feasibility: bp.feasibility,
      scope: bp.scope,
      tech_stack: bp.tech_stack,
      milestones: bp.milestones,
      risks: bp.risks,
    },
    progress_updates: (updatesRes.data ?? []) as ProgressUpdate[],
    report_date: new Date().toLocaleDateString("en-GB", {
      day: "numeric",
      month: "long",
      year: "numeric",
    }),
  };

  try {
    const content = await generateDocument(body.type, ctx);

    const { data: document, error: saveError } = await supabase
      .from("documents")
      .insert({ project_id: project.id, type: body.type, content })
      .select()
      .single();
    if (saveError) return fail(500, saveError.message, "DB_ERROR");

    return NextResponse.json({ document });
  } catch (err) {
    return aiErrorResponse(err, `docs:${body.type}`);
  }
}

/** GET /api/docs?projectId=<uuid>  ->  { documents } (newest first) */
export async function GET(request: Request) {
  const projectId = new URL(request.url).searchParams.get("projectId") ?? "";
  if (!z.string().uuid().safeParse(projectId).success) {
    return fail(400, "projectId must be a valid id.", "BAD_REQUEST");
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return fail(401, "Please log in.", "UNAUTHENTICATED");

  const { data: project, error: projectError } = await supabase
    .from("projects")
    .select("id")
    .eq("id", projectId)
    .eq("student_id", user.id)
    .maybeSingle();
  if (projectError) return fail(500, projectError.message, "DB_ERROR");
  if (!project) return fail(404, "Project not found.", "PROJECT_NOT_FOUND");

  const { data: documents, error } = await supabase
    .from("documents")
    .select("*")
    .eq("project_id", projectId)
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) return fail(500, error.message, "DB_ERROR");

  return NextResponse.json({ documents: documents ?? [] });
}
