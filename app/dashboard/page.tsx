import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "../../lib/supabase/server";
import { LEVEL_LABELS } from "../../lib/skills";
import { stageLabel } from "../../lib/stages";
import SignOutButton from "../../components/SignOutButton";
import { ui } from "../../components/ui-classes";

const STATUS_STYLE: Record<string, string> = {
  planning: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
  active: "bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-300",
  completed: "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300",
};

const LEVEL_STYLE: Record<string, string> = {
  beginner: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
  intermediate: "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300",
  advanced: "bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-300",
};

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export default async function DashboardPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: profile } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", user.id)
    .maybeSingle();

  if (profile?.role === "faculty") redirect("/faculty");

  const skills: Record<string, number> = profile?.skills ?? {};
  // New students must finish the skill assessment first
  if (!profile || Object.keys(skills).length === 0) redirect("/onboarding");

  const { data: projects } = await supabase
    .from("projects")
    .select("id, title, idea_text, status, current_stage, duration_weeks, created_at")
    .eq("student_id", user.id)
    .order("created_at", { ascending: false });

  const topSkills = Object.entries(skills)
    .filter(([, v]) => v >= 2)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6);

  const firstName = (profile.full_name || "there").split(" ")[0];

  return (
    <div className={ui.page}>
      <header className="border-b border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-900">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3">
          <div className="text-sm font-semibold">AI Academic Project Mentor</div>
          <SignOutButton />
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-8 px-4 py-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold">Hi {firstName}</h1>
            <p className={`${ui.muted} mt-1`}>
              Turn a rough idea into a complete, realistic project blueprint.
            </p>
          </div>
          <Link href="/projects/new" className={ui.primary}>
            + New project
          </Link>
        </div>

        {/* ---------- Profile summary ---------- */}
        <section className={ui.card}>
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h2 className="text-lg font-semibold">Your profile</h2>
              <p className={`${ui.muted} mt-1`}>
                {profile.branch ?? "Branch not set"}
                {profile.year ? ` · Year ${profile.year}` : ""} · {profile.hours_per_week} h/week ·
                team of {profile.team_size}
              </p>
            </div>
            <div className="flex items-center gap-2">
              {profile.skill_level ? (
                <span
                  className={`${ui.badge} ${LEVEL_STYLE[profile.skill_level] ?? ""}`}
                >
                  {LEVEL_LABELS[profile.skill_level as keyof typeof LEVEL_LABELS] ??
                    profile.skill_level}
                </span>
              ) : null}
              <Link href="/onboarding" className={ui.secondary}>
                Edit profile
              </Link>
            </div>
          </div>

          {topSkills.length > 0 ? (
            <div className="mt-4 flex flex-wrap gap-2">
              {topSkills.map(([name, value]) => (
                <span
                  key={name}
                  className="rounded-full border border-neutral-300 px-3 py-1 text-xs dark:border-neutral-700"
                >
                  {name} · {value}/5
                </span>
              ))}
            </div>
          ) : null}
        </section>

        {/* ---------- Projects ---------- */}
        <section>
          <h2 className="mb-3 text-lg font-semibold">Your projects</h2>

          {!projects || projects.length === 0 ? (
            <div className={`${ui.card} text-center`}>
              <p className="font-medium">No projects yet</p>
              <p className={`${ui.muted} mt-1`}>
                Describe your idea in 2-3 lines and the mentor agents will build your blueprint.
              </p>
              <Link href="/projects/new" className={`${ui.primary} mt-4`}>
                Start your first project
              </Link>
            </div>
          ) : (
            <ul className="grid gap-3">
              {projects.map((p) => {
                const title =
                  p.title ||
                  (p.idea_text.length > 70 ? `${p.idea_text.slice(0, 70)}...` : p.idea_text);
                return (
                  <li key={p.id}>
                    <Link
                      href={`/projects/${p.id}`}
                      className={`${ui.card} block transition hover:border-indigo-400`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h3 className="truncate font-medium">{title}</h3>
                          <p className={`${ui.muted} mt-1`}>
                            {stageLabel(p.current_stage)} · {p.duration_weeks} weeks · started{" "}
                            {formatDate(p.created_at)}
                          </p>
                        </div>
                        <span className={`${ui.badge} ${STATUS_STYLE[p.status] ?? ""}`}>
                          {p.status}
                        </span>
                      </div>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </main>
    </div>
  );
}
