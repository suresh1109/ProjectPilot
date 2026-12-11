import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "../../../../lib/supabase/server";
import { callGemini, GeminiOutputError } from "../../../../lib/gemini";
import { GeminiKeysExhaustedError, classifyGeminiError } from "../../../../lib/geminiKeys";
import { AGENT_NAMES, type AgentName } from "../../../../lib/schemas";
import { AGENTS } from "../../../../lib/agents";
import { resolveSchema, type AgentContext, type BlueprintSections } from "../../../../lib/agents/shared";

export const maxDuration = 60;
export const dynamic = "force-dynamic";

const BodySchema = z.object({ projectId: z.string().uuid() });

function fail(status: number, error: string, code: string) {
  return NextResponse.json({ error, code }, { status });
}

/**
 * POST /api/agents/{feasibility|scope|techstack|milestone|risk}
 * Body: { projectId: "<uuid>" }
 * Loads the project context, runs ONE agent, saves its output into `blueprints`.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ agent: string }> }
) {
  const { agent } = await params;

  if (!(AGENT_NAMES as readonly string[]).includes(agent)) {
    return fail(404, `Unknown agent "${agent}"`, "UNKNOWN_AGENT");
  }
  const agentName = agent as AgentName;
  const def = AGENTS[agentName];

  if (!def.implemented) {
    return fail(501, `Agent "${agentName}" is not implemented yet.`, "NOT_IMPLEMENTED");
  }

  let body: z.infer<typeof BodySchema>;
  try {
    body = BodySchema.parse(await request.json());
  } catch {
    return fail(400, 'Body must be JSON: { "projectId": "<uuid>" }', "BAD_REQUEST");
  }

  // ---- Auth ----
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return fail(401, "Please log in.", "UNAUTHENTICATED");

  // ---- Load project (only the student's own project) ----
  const { data: project, error: projectError } = await supabase
    .from("projects")
    .select("*")
    .eq("id", body.projectId)
    .eq("student_id", user.id)
    .maybeSingle();

  if (projectError) return fail(500, projectError.message, "DB_ERROR");
  if (!project) return fail(404, "Project not found.", "PROJECT_NOT_FOUND");

  const [{ data: profile, error: profileError }, { data: blueprint, error: blueprintError }] =
    await Promise.all([
      supabase.from("profiles").select("*").eq("id", user.id).maybeSingle(),
      supabase.from("blueprints").select("*").eq("project_id", project.id).maybeSingle(),
    ]);

  if (profileError || blueprintError) {
    return fail(500, (profileError ?? blueprintError)!.message, "DB_ERROR");
  }
  if (!profile) return fail(404, "Profile not found. Complete onboarding first.", "NO_PROFILE");

  // ---- Prerequisites (e.g. scope needs feasibility) ----
  const missing = def.requires.filter((column) => !blueprint?.[column]);
  if (missing.length > 0) {
    return fail(
      409,
      `Run these steps first: ${missing.join(", ")}.`,
      "MISSING_PREREQUISITE"
    );
  }

  const sections: BlueprintSections = {
    feasibility: blueprint?.feasibility ?? null,
    scope: blueprint?.scope ?? null,
    tech_stack: blueprint?.tech_stack ?? null,
    milestones: blueprint?.milestones ?? null,
    risks: blueprint?.risks ?? null,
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
  };

  // ---- Run the agent ----
  try {
    const { system, prompt } = def.buildPrompt(ctx);
    const result = await callGemini({
      system,
      prompt,
      schema: resolveSchema(def, ctx),
      temperature: def.temperature,
    });

    // Save into blueprints (insert on first agent, update afterwards; other columns untouched)
    const { error: saveError } = await supabase
      .from("blueprints")
      .upsert({ project_id: project.id, [def.dbColumn]: result }, { onConflict: "project_id" });
    if (saveError) return fail(500, saveError.message, "DB_ERROR");

    // Track progress on the project
    const projectUpdate: Record<string, unknown> = { current_stage: `${agentName}_done` };
    if (agentName === "scope") {
      const title = (result as { title?: string }).title;
      if (title) projectUpdate.title = title;
    }
    if (agentName === "risk") {
      projectUpdate.current_stage = "blueprint_ready";
      projectUpdate.status = "active";
    }
    await supabase.from("projects").update(projectUpdate).eq("id", project.id);

    return NextResponse.json({ agent: agentName, result });
  } catch (err) {
    console.error(`[agent:${agentName}]`, err);

    if (err instanceof GeminiKeysExhaustedError) {
      return fail(
        503,
        "All AI API keys are out of quota or invalid. Wait a minute and retry, or add a new key.",
        "KEYS_EXHAUSTED"
      );
    }
    if (err instanceof GeminiOutputError) {
      return fail(
        502,
        "The AI returned an invalid answer twice. Please retry this step.",
        "INVALID_AI_OUTPUT"
      );
    }
    if (classifyGeminiError(err) === "transient") {
      return fail(503, "The AI service is busy. Please retry in a few seconds.", "AI_BUSY");
    }
    return fail(500, err instanceof Error ? err.message : "Unexpected error", "INTERNAL");
  }
}
