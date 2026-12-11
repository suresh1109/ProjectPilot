import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { createClient } from "../../../lib/supabase/server";
import type { BlueprintSections } from "../../../lib/agents/shared";
import type { Milestones, ProgressUpdate, Risks } from "../../../lib/schemas";
import { DOC_LABELS } from "../../../lib/docTypes";
import {
  STATUS_LABEL,
  assessHealth,
  computeHealthSignals,
  ruleBasedSummary,
  type StoredHealth,
} from "../../../lib/health";
import { buildProgressSeries } from "../../../lib/progress";
import BlueprintTabs from "../../../components/BlueprintTabs";
import HealthBadge from "../../../components/HealthBadge";
import MarkdownView from "../../../components/MarkdownView";
import ProgressChart from "../../../components/ProgressChart";
import RefreshHealthButton from "../../../components/RefreshHealthButton";
import { ui } from "../../../components/ui-classes";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function when(iso: string) {
  return new Date(iso).toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default async function FacultyProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: me } = await supabase.from("profiles").select("role").eq("id", user.id).maybeSingle();
  if (me?.role !== "faculty") redirect("/dashboard");

  const { data: project } = await supabase.from("projects").select("*").eq("id", id).maybeSingle();
  if (!project) notFound();

  const [studentRes, bpRes, updatesRes, messagesRes, docsRes] = await Promise.all([
    supabase.from("profiles").select("*").eq("id", project.student_id).maybeSingle(),
    supabase.from("blueprints").select("*").eq("project_id", id).maybeSingle(),
    supabase
      .from("progress_updates")
      .select("*")
      .eq("project_id", id)
      .order("created_at", { ascending: true })
      .limit(200),
    supabase
      .from("chat_messages")
      .select("id, role, content, created_at")
      .eq("project_id", id)
      .order("created_at", { ascending: false })
      .limit(20),
    supabase
      .from("documents")
      .select("id, type, content, created_at")
      .eq("project_id", id)
      .order("created_at", { ascending: false })
      .limit(20),
  ]);

  const student = studentRes.data;
  const bp = bpRes.data;
  const updates = (updatesRes.data ?? []) as ProgressUpdate[];
  const messages = [...(messagesRes.data ?? [])].reverse() as {
    id: string;
    role: "user" | "assistant";
    content: string;
    created_at: string;
  }[];
  const docs = (docsRes.data ?? []) as { id: string; type: keyof typeof DOC_LABELS; content: string; created_at: string }[];

  const blueprint: BlueprintSections = {
    feasibility: bp?.feasibility ?? null,
    scope: bp?.scope ?? null,
    tech_stack: bp?.tech_stack ?? null,
    milestones: bp?.milestones ?? null,
    risks: bp?.risks ?? null,
  };

  const title: string = project.title || blueprint.scope?.title || "Untitled project";
  const duration: number = project.duration_weeks ?? 8;

  // Live health (always current) plus the stored mentor note
  const signals = blueprint.milestones
    ? computeHealthSignals({
        createdAt: project.created_at,
        durationWeeks: duration,
        milestones: blueprint.milestones as Milestones,
        risks: blueprint.risks as Risks | null,
        updates: updates.map((u) => ({ ...u, blockers: u.blockers ?? [] })),
        planVersion: bp?.version ?? 1,
      })
    : null;
  const assessment = signals ? assessHealth(signals) : null;
  const stored = (project.health ?? null) as StoredHealth | null;
  const outdated = !!(stored && assessment && stored.status !== assessment.status);

  const note =
    stored && !outdated
      ? stored.summary
      : signals && assessment
      ? ruleBasedSummary(title, signals, assessment.status)
      : null;

  const series = blueprint.milestones ? buildProgressSeries(blueprint.milestones as Milestones, updates) : [];
  const skills = Object.entries((student?.skills ?? {}) as Record<string, number>)
    .filter(([, v]) => v >= 3)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6);
  const weeklyCapacity = (student?.hours_per_week ?? 5) * (student?.team_size ?? 1);

  return (
    <div className={ui.page}>
      <main className="mx-auto max-w-6xl space-y-6 px-4 py-8">
        <div>
          <Link href="/faculty" className={`${ui.muted} hover:underline`}>
            &larr; All projects
          </Link>
          <div className="mt-3 flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h1 className="text-2xl font-semibold">{title}</h1>
              <p className={`${ui.muted} mt-1`}>
                {student?.full_name || "Unknown student"}
                {student?.branch ? ` · ${student.branch}` : ""}
                {student?.year ? ` · Year ${student.year}` : ""}
                {student?.skill_level ? ` · ${student.skill_level} level` : ""} · {duration} weeks
              </p>
              {skills.length > 0 ? (
                <div className="mt-2 flex flex-wrap gap-2">
                  {skills.map(([name, v]) => (
                    <span key={name} className="rounded-full border border-neutral-300 px-2.5 py-0.5 text-xs dark:border-neutral-700">
                      {name} · {v}/5
                    </span>
                  ))}
                </div>
              ) : null}
            </div>
            <HealthBadge status={assessment ? assessment.status : "planning"} />
          </div>
        </div>

        <section className={ui.card}>
          <div className="mb-1 text-sm font-medium text-neutral-500">Student's idea</div>
          <p className="text-sm">{project.idea_text}</p>
        </section>

        {/* ---------- Health ---------- */}
        <section className={ui.card} aria-labelledby="health-heading">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 id="health-heading" className="text-lg font-semibold">
                Project health
              </h2>
              {stored?.generated_at && !outdated ? (
                <p className={ui.muted}>
                  Mentor note {stored.source === "ai" ? "written by AI" : "from the built-in rules"}{" "}
                  on {when(stored.generated_at)}
                </p>
              ) : (
                <p className={ui.muted}>
                  {outdated
                    ? "The stored note is outdated, so this one comes from the built-in rules. Press Refresh summary for an AI note."
                    : "No AI note yet. This one comes from the built-in rules."}
                </p>
              )}
            </div>
            {signals ? <RefreshHealthButton projectId={id} /> : null}
          </div>

          {signals && assessment ? (
            <>
              <p className="mt-4 whitespace-pre-line text-sm leading-relaxed">{note}</p>

              {assessment.flags.length > 0 ? (
                <ul className="mt-4 space-y-1 text-sm">
                  {assessment.flags.map((f, i) => (
                    <li key={i} className="flex gap-2">
                      <span aria-hidden className="text-indigo-600">
                        •
                      </span>
                      <span>{f}</span>
                    </li>
                  ))}
                </ul>
              ) : null}

              <dl className="mt-5 grid grid-cols-2 gap-4 border-t border-neutral-200 pt-4 text-sm dark:border-neutral-800 sm:grid-cols-5">
                <div>
                  <dt className={ui.muted}>Week</dt>
                  <dd className="text-lg font-semibold">
                    {signals.currentWeek} / {signals.durationWeeks}
                  </dd>
                </div>
                <div>
                  <dt className={ui.muted}>Planned by now</dt>
                  <dd className="text-lg font-semibold">{signals.plannedPct}%</dd>
                </div>
                <div>
                  <dt className={ui.muted}>Reported</dt>
                  <dd className="text-lg font-semibold">
                    {signals.reportedPct === null ? "–" : `${signals.reportedPct}%`}
                  </dd>
                </div>
                <div>
                  <dt className={ui.muted}>Days since update</dt>
                  <dd className="text-lg font-semibold">{signals.hasUpdates ? signals.daysSinceUpdate : "–"}</dd>
                </div>
                <div>
                  <dt className={ui.muted}>Plan version</dt>
                  <dd className="text-lg font-semibold">{signals.planVersion}</dd>
                </div>
              </dl>
            </>
          ) : (
            <p className="mt-4 text-sm">
              The student has not finished the blueprint yet, so there is nothing to assess.{" "}
              <span className={ui.muted}>({STATUS_LABEL.planning})</span>
            </p>
          )}
        </section>

        {/* ---------- Progress ---------- */}
        {blueprint.milestones ? (
          <section className={ui.card}>
            <h2 className="mb-2 text-lg font-semibold">Progress over time</h2>
            <ProgressChart series={series} currentWeek={signals?.currentWeek ?? 1} />
            <p className={`${ui.muted} mt-2`}>Grey dashed = the plan. Blue = what the student reported.</p>
          </section>
        ) : null}

        {/* ---------- Check-ins ---------- */}
        <section className="grid gap-6 lg:grid-cols-2">
          <div className={ui.card}>
            <h2 className="mb-3 text-lg font-semibold">Progress updates</h2>
            {updates.length === 0 ? (
              <p className={ui.muted}>No progress updates yet.</p>
            ) : (
              <ul className="space-y-3 text-sm">
                {[...updates].reverse().map((u) => (
                  <li key={u.id} className="rounded-lg border border-neutral-200 p-3 dark:border-neutral-800">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium">
                        Week {u.week} · {u.completion_pct}% complete
                      </span>
                      <span className={ui.muted}>{when(u.created_at)}</span>
                    </div>
                    <p className="mt-1">{u.summary}</p>
                    {u.blockers && u.blockers.length > 0 ? (
                      <p className="mt-1 text-amber-700 dark:text-amber-400">Blockers: {u.blockers.join("; ")}</p>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className={ui.card}>
            <h2 className="text-lg font-semibold">Recent mentor conversation</h2>
            <p className={`${ui.muted} mb-3`}>Read-only. The student knows faculty can see this.</p>
            {messages.length === 0 ? (
              <p className={ui.muted}>No conversation yet.</p>
            ) : (
              <ul className="max-h-[420px] space-y-3 overflow-y-auto text-sm" aria-label="Conversation, oldest first">
                {messages.map((m) => (
                  <li key={m.id}>
                    <div className="text-xs font-semibold uppercase tracking-wide text-indigo-600">
                      {m.role === "user" ? "Student" : "Mentor"} · <span className="font-normal normal-case text-neutral-500">{when(m.created_at)}</span>
                    </div>
                    <p className="mt-0.5 whitespace-pre-wrap">{m.content}</p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        {/* ---------- Blueprint ---------- */}
        <section>
          <h2 className="mb-3 text-lg font-semibold">Blueprint</h2>
          <BlueprintTabs blueprint={blueprint} weeklyCapacity={weeklyCapacity} />
        </section>

        {/* ---------- Documents ---------- */}
        <section className={ui.card}>
          <h2 className="mb-3 text-lg font-semibold">Documents</h2>
          {docs.length === 0 ? (
            <p className={ui.muted}>The student has not generated any documents yet.</p>
          ) : (
            <div className="space-y-2">
              {docs.map((d) => (
                <details key={d.id} className="rounded-lg border border-neutral-200 px-4 py-2 dark:border-neutral-800">
                  <summary className="cursor-pointer text-sm font-medium">
                    {DOC_LABELS[d.type] ?? d.type} <span className={`${ui.muted} font-normal`}>· {when(d.created_at)}</span>
                  </summary>
                  <div className="mt-3 border-t border-neutral-200 pt-3 dark:border-neutral-800">
                    <MarkdownView markdown={d.content} />
                  </div>
                </details>
              ))}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
