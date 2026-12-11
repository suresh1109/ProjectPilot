import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { createClient } from "../../../../lib/supabase/server";
import type { Milestones, ProgressUpdate } from "../../../../lib/schemas";
import {
  buildProgressSeries,
  currentWeek,
  isPastDeadline,
  latestUpdate,
  paceStatus,
  plannedPct,
} from "../../../../lib/progress";
import ChatBox, { type ChatMessageView } from "../../../../components/ChatBox";
import ProgressChart from "../../../../components/ProgressChart";
import { ui } from "../../../../components/ui-classes";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const PACE_STYLE = {
  none: "bg-neutral-100 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300",
  ahead: "bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-300",
  on_track: "bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-300",
  slightly_behind: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
  behind: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300",
} as const;

export default async function ChatPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: project } = await supabase
    .from("projects")
    .select("*")
    .eq("id", id)
    .eq("student_id", user.id)
    .maybeSingle();
  if (!project) notFound();

  const { data: bp } = await supabase.from("blueprints").select("*").eq("project_id", id).maybeSingle();
  // The mentor needs the finished plan
  if (!bp || !bp.feasibility || !bp.scope || !bp.tech_stack || !bp.milestones || !bp.risks) {
    redirect(`/projects/${id}`);
  }

  const [{ data: msgs }, { data: updates }] = await Promise.all([
    supabase
      .from("chat_messages")
      .select("id, role, content")
      .eq("project_id", id)
      .order("created_at", { ascending: true })
      .limit(100),
    supabase
      .from("progress_updates")
      .select("*")
      .eq("project_id", id)
      .order("created_at", { ascending: true })
      .limit(100),
  ]);

  const milestones = bp.milestones as Milestones;
  const progress = (updates ?? []) as ProgressUpdate[];
  const duration: number = project.duration_weeks ?? 8;
  const week = currentWeek(project.created_at, duration);
  const overdue = isPastDeadline(project.created_at, duration);

  const planned = plannedPct(milestones, week);
  const latest = latestUpdate(progress);
  const lag = latest ? planned - latest.completion_pct : null;
  const pace = paceStatus(lag);
  const thisWeek = milestones.weeks.find((w) => w.week === week);
  const series = buildProgressSeries(milestones, progress);

  return (
    <div className={ui.page}>
      <main className="mx-auto max-w-6xl space-y-6 px-4 py-8">
        <div>
          <Link href={`/projects/${id}`} className={`${ui.muted} hover:underline`}>
            &larr; Back to blueprint
          </Link>
          <h1 className="mt-3 text-2xl font-semibold">Mentor chat</h1>
          <p className={`${ui.muted} mt-1`}>{bp.scope.title}</p>
          <p className={`${ui.muted} mt-1`}>
            Your faculty mentor can read this conversation and your progress updates.
          </p>
        </div>

        <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
          <ChatBox
            projectId={id}
            initialMessages={(msgs ?? []) as ChatMessageView[]}
            currentWeek={week}
            durationWeeks={duration}
          />

          <aside className="space-y-4">
            <section className={ui.card}>
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-semibold uppercase tracking-wide text-indigo-600">
                  Week {week} of {duration}
                </div>
                <span className={`${ui.badge} ${PACE_STYLE[pace.key]}`}>{pace.label}</span>
              </div>

              <dl className="mt-3 grid grid-cols-2 gap-3 text-sm">
                <div>
                  <dt className={ui.muted}>Planned by now</dt>
                  <dd className="text-lg font-semibold">{planned}%</dd>
                </div>
                <div>
                  <dt className={ui.muted}>You reported</dt>
                  <dd className="text-lg font-semibold">
                    {latest ? `${latest.completion_pct}%` : "–"}
                  </dd>
                </div>
              </dl>

              {overdue ? (
                <p className={`${ui.muted} mt-3`}>
                  The planned duration has ended. Tell your mentor what is left and it will help you
                  finish.
                </p>
              ) : null}
              <p className={`${ui.muted} mt-3`}>Plan version {bp.version ?? 1}</p>
            </section>

            {thisWeek ? (
              <section className={ui.card}>
                <h2 className="text-base font-semibold">This week: {thisWeek.title}</h2>
                <ul className="mt-3 space-y-1.5 text-sm">
                  {thisWeek.tasks.map((task, i) => (
                    <li key={i} className="flex gap-2">
                      <span aria-hidden className="text-neutral-400">
                        ☐
                      </span>
                      <span>{task}</span>
                    </li>
                  ))}
                </ul>
                <div className="mt-3 rounded-lg bg-neutral-50 p-3 text-sm dark:bg-neutral-800/60">
                  <span className="font-medium">Deliverable: </span>
                  {thisWeek.deliverable}
                </div>
              </section>
            ) : null}

            <section className={ui.card}>
              <h2 className="mb-2 text-base font-semibold">Progress over time</h2>
              <ProgressChart series={series} currentWeek={week} />
              <p className={`${ui.muted} mt-2`}>
                Grey dashed = the plan. Blue = what you reported in your check-ins.
              </p>
            </section>
          </aside>
        </div>
      </main>
    </div>
  );
}
