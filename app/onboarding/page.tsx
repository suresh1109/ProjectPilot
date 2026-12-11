import { redirect } from "next/navigation";
import { createClient } from "../../lib/supabase/server";
import SkillForm from "../../components/SkillForm";
import { ui } from "../../components/ui-classes";

export default async function OnboardingPage() {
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

  const hasSkills = Object.keys(profile?.skills ?? {}).length > 0;

  return (
    <div className={ui.page}>
      <main className="mx-auto max-w-3xl px-4 py-10">
        <div className="mb-6">
          <div className="text-xs font-semibold uppercase tracking-widest text-indigo-600">
            AI Academic Project Mentor
          </div>
          <h1 className="mt-2 text-2xl font-semibold">
            {hasSkills ? "Edit your profile" : "Tell us about yourself"}
          </h1>
          <p className={`${ui.muted} mt-1`}>
            Your skills and available time are used to judge feasibility, pick technologies and
            plan your weeks.
          </p>
        </div>

        <SkillForm
          initial={{
            full_name: profile?.full_name ?? (user.user_metadata?.full_name as string | undefined),
            branch: profile?.branch,
            year: profile?.year,
            hours_per_week: profile?.hours_per_week,
            team_size: profile?.team_size,
            skills: profile?.skills,
          }}
        />
      </main>
    </div>
  );
}
