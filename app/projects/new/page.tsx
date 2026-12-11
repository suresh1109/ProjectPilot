import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "../../../lib/supabase/server";
import NewProjectForm from "../../../components/NewProjectForm";
import { ui } from "../../../components/ui-classes";

export default async function NewProjectPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: profile } = await supabase
    .from("profiles")
    .select("role, skills, hours_per_week, team_size, skill_level")
    .eq("id", user.id)
    .maybeSingle();

  if (profile?.role === "faculty") redirect("/faculty");
  // The plan depends on the student's skills, so the assessment comes first
  if (!profile || Object.keys(profile.skills ?? {}).length === 0) redirect("/onboarding");

  return (
    <div className={ui.page}>
      <main className="mx-auto max-w-3xl px-4 py-10">
        <Link href="/dashboard" className={`${ui.muted} hover:underline`}>
          &larr; Back to dashboard
        </Link>
        <h1 className="mt-3 text-2xl font-semibold">Describe your project idea</h1>
        <p className={`${ui.muted} mt-1`}>
          Two or three lines are enough. The mentor agents will check feasibility, define the
          scope, choose technologies, plan your weeks and list the risks, all automatically.
        </p>

        <div className="mt-6">
          <NewProjectForm
            hoursPerWeek={profile.hours_per_week ?? 5}
            teamSize={profile.team_size ?? 1}
            skillLevel={profile.skill_level ?? null}
          />
        </div>
      </main>
    </div>
  );
}
