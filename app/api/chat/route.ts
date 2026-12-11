import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "../../../lib/supabase/server";
import { callGemini } from "../../../lib/gemini";
import { aiErrorResponse, fail } from "../../../lib/apiErrors";
import { buildMentorPrompt, mentorSchemaFor, type MentorContext } from "../../../lib/agents/mentor";
import { currentWeek, decideReplan } from "../../../lib/progress";
import type { BlueprintSections } from "../../../lib/agents/shared";
import type { Milestones, ProgressUpdate } from "../../../lib/schemas";

export const maxDuration = 60;
export const dynamic = "force-dynamic";

const BodySchema = z.object({
  projectId: z.string().uuid(),
  message: z.string().trim().min(1, "Message is empty").max(2000, "Message is too long (max 2000 characters)"),
});

/**
 * POST /api/chat   { projectId, message }
 *
 * 1. asks the mentor agent for a reply (and an optional progress update),
 * 2. saves both chat messages and the progress update,
 * 3. DECIDES whether the plan needs adjusting, but does not rebuild it here.
 *    The browser then calls POST /api/replan (milestone, then risk) so every AI call gets
 *    its own time budget on free serverless hosting.
 *
 * Response: { reply, progress_update: {week, completion_pct} | null,
 *             replan: { needed, reason, skipped? } }
 */
export async function POST(request: Request) {
  let body: z.infer<typeof BodySchema>;
  try {
    body = BodySchema.parse(await request.json());
  } catch (e) {
    const message = e instanceof z.ZodError ? e.issues[0]?.message : undefined;
    return fail(400, message ?? 'Body must be JSON: { "projectId": "<uuid>", "message": "..." }', "BAD_REQUEST");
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

  const [profileRes, blueprintRes, messagesRes, updatesRes] = await Promise.all([
    supabase.from("profiles").select("*").eq("id", user.id).maybeSingle(),
    supabase.from("blueprints").select("*").eq("project_id", project.id).maybeSingle(),
    supabase
      .from("chat_messages")
      .select("role, content")
      .eq("project_id", project.id)
      .order("created_at", { ascending: false })
      .limit(10),
    supabase
      .from("progress_updates")
      .select("*")
      .eq("project_id", project.id)
      .order("created_at", { ascending: true })
      .limit(50),
  ]);

  const dbError = profileRes.error ?? blueprintRes.error ?? messagesRes.error ?? updatesRes.error;
  if (dbError) return fail(500, dbError.message, "DB_ERROR");

  const profile = profileRes.data;
  const bp = blueprintRes.data;
  if (!profile) return fail(404, "Profile not found. Complete onboarding first.", "NO_PROFILE");
  if (!bp || !bp.feasibility || !bp.scope || !bp.tech_stack || !bp.milestones || !bp.risks) {
    return fail(409, "Finish building your blueprint before chatting with the mentor.", "BLUEPRINT_INCOMPLETE");
  }

  const duration: number = project.duration_weeks ?? 8;
  const week = currentWeek(project.created_at, duration);
  const updates = (updatesRes.data ?? []) as ProgressUpdate[];
  const history = [...(messagesRes.data ?? [])].reverse() as MentorContext["history"];

  const blueprint: BlueprintSections = {
    feasibility: bp.feasibility,
    scope: bp.scope,
    tech_stack: bp.tech_stack,
    milestones: bp.milestones,
    risks: bp.risks,
  };

  const ctx: MentorContext = {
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
    duration_weeks: duration,
    current_week: week,
    blueprint,
    progress_updates: updates,
    history,
    user_message: body.message,
  };

  try {
    const { system, prompt } = buildMentorPrompt(ctx);
    const reply = await callGemini({
      system,
      prompt,
      schema: mentorSchemaFor(duration),
      temperature: 0.5,
    });

    // Save the conversation. Explicit timestamps keep the order right
    // (a batch insert would give both rows the same default now()).
    const userAt = new Date();
    const assistantAt = new Date(userAt.getTime() + 1);
    const { error: messageError } = await supabase.from("chat_messages").insert([
      { project_id: project.id, role: "user", content: body.message, created_at: userAt.toISOString() },
      { project_id: project.id, role: "assistant", content: reply.reply, created_at: assistantAt.toISOString() },
    ]);
    if (messageError) return fail(500, messageError.message, "DB_ERROR");

    // Save the progress update, if the mentor extracted one
    let savedUpdate: { week: number; completion_pct: number } | null = null;
    if (reply.progress_update) {
      const u = reply.progress_update;
      const row = {
        project_id: project.id,
        week: Math.max(1, Math.min(duration, Math.round(u.week))),
        completion_pct: Math.max(0, Math.min(100, Math.round(u.completion_pct))),
        summary: u.summary,
        blockers: u.blockers,
      };
      const { error: progressError } = await supabase.from("progress_updates").insert(row);
      if (progressError) {
        console.error("[chat] could not save progress update", progressError.message);
      } else {
        savedUpdate = { week: row.week, completion_pct: row.completion_pct };
      }
    }

    const replan = decideReplan({
      reply,
      update: savedUpdate,
      milestones: bp.milestones as Milestones,
      blueprintVersion: bp.version ?? 1,
      blueprintUpdatedAt: bp.updated_at,
      cooldownMs: process.env.REPLAN_COOLDOWN_MS ? Number(process.env.REPLAN_COOLDOWN_MS) : undefined,
    });

    return NextResponse.json({ reply: reply.reply, progress_update: savedUpdate, replan });
  } catch (err) {
    return aiErrorResponse(err, "chat");
  }
}
