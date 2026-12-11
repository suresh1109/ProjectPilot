import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { createClient } from "../../../lib/supabase/server";
import type { BlueprintSections } from "../../../lib/agents/shared";
import { stageLabel } from "../../../lib/stages";
import BlueprintTabs from "../../../components/BlueprintTabs";
import PipelineProgress from "../../../components/PipelineProgress";
import { ui } from "../../../components/ui-classes";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function ProjectPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ run?: string }>;
}) {
  const { id } = await params;
  const { run } = await searchParams;

  if (!UUID.test(id)) notFound();

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  // RLS plus the student_id filter: a student can only open their own projects
  const { data: project } = await supabase
    .from("projects")
    .select("*")
    .eq("id", id)
    .eq("student_id", user.id)
    .maybeSingle();
  if (!project) notFound();

  const [{ data: bp }, { data: profile }] = await Promise.all([
    supabase.from("blueprints").select("*").eq("project_id", id).maybeSingle(),
    supabase.from("profiles").select("hours_per_week, team_size").eq("id", user.id).maybeSingle(),
  ]);

  const blueprint: BlueprintSections = {
    feasibility: bp?.feasibility ?? null,
    scope: bp?.scope ?? null,
    tech_stack: bp?.tech_stack ?? null,
    milestones: bp?.milestones ?? null,
    risks: bp?.risks ?? null,
  };

  const complete = Object.values(blueprint).every((section) => section !== null);
  const weeklyCapacity = (profile?.hours_per_week ?? 5) * (profile?.team_size ?? 1);

  const title = project.title || "Your project blueprint";

  return (
    <div className={ui.page}>
      <main className="mx-auto max-w-5xl space-y-6 px-4 py-8">
        <div>
          <Link href="/dashboard" className={`${ui.muted} hover:underline`}>
            &larr; Back to dashboard
          </Link>
          <div className="mt-3 flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h1 className="text-2xl font-semibold">{title}</h1>
              <p className={`${ui.muted} mt-1`}>
                {stageLabel(project.current_stage)} · {project.duration_weeks} weeks
              </p>
            </div>
            {complete ? (
              <div className="flex gap-2">
                <Link href={`/projects/${id}/chat`} className={ui.primary}>
                  Mentor chat
                </Link>
                <Link href={`/projects/${id}/docs`} className={ui.secondary}>
                  Documents
                </Link>
              </div>
            ) : null}
          </div>
        </div>

        <section className={ui.card}>
          <div className={`${ui.muted} mb-1 font-medium`}>Your idea</div>
          <p className="text-sm">{project.idea_text}</p>
        </section>

        {complete ? (
          <BlueprintTabs blueprint={blueprint} weeklyCapacity={weeklyCapacity} />
        ) : (
          <PipelineProgress
            projectId={id}
            idea={project.idea_text}
            initialBlueprint={blueprint}
            autoRun={run === "1"}
          />
        )}
      </main>
    </div>
  );
}
