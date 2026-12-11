import { redirect } from "next/navigation";
import { createClient } from "../../lib/supabase/server";
import { buildFacultyRows } from "../../lib/facultyRows";
import FacultyDashboard from "../../components/FacultyDashboard";
import SignOutButton from "../../components/SignOutButton";
import { ui } from "../../components/ui-classes";

export const dynamic = "force-dynamic";

export default async function FacultyPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: me } = await supabase
    .from("profiles")
    .select("role, full_name")
    .eq("id", user.id)
    .maybeSingle();
  if (me?.role !== "faculty") redirect("/dashboard");

  // Row Level Security lets faculty read every student's project data
  const { data: projects } = await supabase
    .from("projects")
    .select("id, student_id, title, idea_text, created_at, duration_weeks, health")
    .order("created_at", { ascending: false })
    .limit(500);

  const projectList = projects ?? [];
  const projectIds = projectList.map((p) => p.id as string);
  const studentIds = Array.from(new Set(projectList.map((p) => p.student_id as string)));

  const [profilesRes, blueprintsRes, updatesRes] =
    projectList.length === 0
      ? [{ data: [] }, { data: [] }, { data: [] }]
      : await Promise.all([
          supabase.from("profiles").select("id, full_name, branch").in("id", studentIds),
          supabase
            .from("blueprints")
            .select("project_id, scope, milestones, risks, version")
            .in("project_id", projectIds),
          supabase
            .from("progress_updates")
            .select("project_id, week, completion_pct, summary, blockers, created_at")
            .in("project_id", projectIds)
            .order("created_at", { ascending: true })
            .limit(5000),
        ]);

  const rows = buildFacultyRows({
    projects: projectList as Parameters<typeof buildFacultyRows>[0]["projects"],
    profiles: (profilesRes.data ?? []) as Parameters<typeof buildFacultyRows>[0]["profiles"],
    blueprints: (blueprintsRes.data ?? []) as Parameters<typeof buildFacultyRows>[0]["blueprints"],
    updates: (updatesRes.data ?? []) as Parameters<typeof buildFacultyRows>[0]["updates"],
  });

  return (
    <div className={ui.page}>
      <header className="border-b border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-900">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3">
          <div className="text-sm font-semibold">AI Academic Project Mentor · Faculty</div>
          <SignOutButton />
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-6 px-4 py-8">
        <div>
          <h1 className="text-2xl font-semibold">
            Faculty dashboard{me?.full_name ? `, ${me.full_name.split(" ")[0]}` : ""}
          </h1>
          <p className={`${ui.muted} mt-1`}>
            Every student project at a glance, most serious first. Open a project to see its
            blueprint, progress, check-ins and documents.
          </p>
        </div>

        <FacultyDashboard rows={rows} />
      </main>
    </div>
  );
}
