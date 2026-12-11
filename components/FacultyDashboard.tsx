"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import HealthBadge from "./HealthBadge";
import HealthPieChart from "./HealthPieChart";
import { STATUS_LABEL, type RowStatus } from "../lib/health";
import { countByStatus, type FacultyRow } from "../lib/facultyRows";
import { refreshAllHealth } from "../lib/healthRefresh";
import { ui } from "./ui-classes";

type Filter = "all" | RowStatus;

const FILTERS: { key: Filter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "red", label: STATUS_LABEL.red },
  { key: "amber", label: STATUS_LABEL.amber },
  { key: "green", label: STATUS_LABEL.green },
  { key: "planning", label: STATUS_LABEL.planning },
];

function lastUpdateText(row: FacultyRow): string {
  if (row.status === "planning") return "–";
  if (row.daysSinceUpdate === null) return "No updates";
  if (row.daysSinceUpdate === 0) return "Today";
  return `${row.daysSinceUpdate} day${row.daysSinceUpdate === 1 ? "" : "s"} ago`;
}

function ProgressCell({ row }: { row: FacultyRow }) {
  if (row.status === "planning") return <span className={ui.muted}>–</span>;
  const reported = row.reportedPct ?? 0;
  return (
    <div className="w-40">
      <div
        className="relative h-2 rounded-full bg-neutral-200 dark:bg-neutral-800"
        role="img"
        aria-label={`${row.reportedPct === null ? "No progress reported" : `${reported}% reported`}, ${row.plannedPct}% planned`}
      >
        <div className="h-full rounded-full bg-indigo-600" style={{ width: `${reported}%` }} />
        {/* the planned position */}
        <div
          className="absolute -top-1 h-4 w-0.5 bg-neutral-700 dark:bg-neutral-300"
          style={{ left: `${Math.min(row.plannedPct, 100)}%` }}
        />
      </div>
      <div className={`${ui.muted} mt-1 text-xs`}>
        {row.reportedPct === null ? "–" : `${reported}%`} of {row.plannedPct}% planned
      </div>
    </div>
  );
}

export default function FacultyDashboard({
  rows: initialRows,
  pauseMs = 1500,
}: {
  rows: FacultyRow[];
  /** pause between AI calls while refreshing (kept low in tests) */
  pauseMs?: number;
}) {
  const router = useRouter();
  const [rows, setRows] = useState<FacultyRow[]>(initialRows);
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  const counts = useMemo(() => countByStatus(rows), [rows]);
  const assessable = rows.filter((r) => r.status !== "planning");

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter(
      (r) =>
        (filter === "all" || r.status === filter) &&
        (q === "" || r.studentName.toLowerCase().includes(q) || r.title.toLowerCase().includes(q))
    );
  }, [rows, filter, query]);

  async function refresh() {
    if (progress) return;
    setMessage(null);
    setProgress({ done: 0, total: assessable.length });

    const result = await refreshAllHealth({
      projectIds: assessable.map((r) => r.id),
      pauseMs,
      onProgress: ({ done, total, projectId, health }) => {
        setProgress({ done, total });
        if (health) {
          setRows((prev) =>
            prev.map((r) =>
              r.id === projectId
                ? {
                    ...r,
                    summary: health.summary,
                    summaryAt: health.generated_at ?? null,
                    summarySource: health.source ?? null,
                    summaryOutdated: false,
                  }
                : r
            )
          );
        }
      },
    });

    setProgress(null);

    if (result.aborted) {
      setMessage({ kind: "error", text: result.failed[0]?.message ?? "Refreshing was stopped." });
    } else if (result.failed.length > 0) {
      setMessage({
        kind: "error",
        text: `Updated ${result.done - result.failed.length} of ${result.total} summaries. ${result.failed.length} failed: ${result.failed[0].message}`,
      });
    } else {
      setMessage({
        kind: "ok",
        text:
          `Updated ${result.done} summar${result.done === 1 ? "y" : "ies"}` +
          (result.rules > 0
            ? ` (${result.ai} written by AI, ${result.rules} from the built-in rules because the AI was unavailable).`
            : "."),
      });
    }
    router.refresh();
  }

  return (
    <div className="space-y-6">
      {/* ---------- Summary cards + chart ---------- */}
      <section className="grid gap-4 lg:grid-cols-[1fr_320px]">
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          {(
            [
              { label: "Total projects", value: rows.length, tone: "" },
              { label: STATUS_LABEL.red, value: counts.red, tone: "text-red-700 dark:text-red-400" },
              { label: STATUS_LABEL.amber, value: counts.amber, tone: "text-amber-700 dark:text-amber-400" },
              { label: STATUS_LABEL.green, value: counts.green, tone: "text-green-700 dark:text-green-400" },
            ] as const
          ).map((card) => (
            <div key={card.label} className={ui.card}>
              <div className={ui.muted}>{card.label}</div>
              <div className={`mt-1 text-3xl font-semibold ${card.tone}`}>{card.value}</div>
            </div>
          ))}
          <div className={`${ui.card} col-span-2 sm:col-span-4`}>
            <p className="text-sm">
              <span className="font-medium">How health is decided.</span> <strong>At risk</strong>: no
              update for 14+ days, 30+ points behind plan, or the planned duration is over.{" "}
              <strong>Needs attention</strong>: 15+ points behind, no update for 8+ days, a high-risk
              item due soon, or blockers while behind. Otherwise <strong>on track</strong>. &quot;Points&quot;
              compare the progress the student reported with the progress the plan expects by now.
            </p>
          </div>
        </div>

        <div className={ui.card}>
          <h2 className="mb-2 text-base font-semibold">Health overview</h2>
          <HealthPieChart counts={counts} />
        </div>
      </section>

      {/* ---------- Filters ---------- */}
      <section className="flex flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label="Filter by health" className="flex flex-wrap gap-2">
          {FILTERS.map((f) => {
            const n = f.key === "all" ? rows.length : counts[f.key];
            const active = filter === f.key;
            return (
              <button
                key={f.key}
                type="button"
                aria-pressed={active}
                onClick={() => setFilter(f.key)}
                className={`rounded-full border px-3 py-1 text-sm transition ${
                  active
                    ? "border-indigo-600 bg-indigo-600 text-white"
                    : "border-neutral-300 hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800"
                }`}
              >
                {f.label} ({n})
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="faculty-search" className="sr-only">
            Search by student or project
          </label>
          <input
            id="faculty-search"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search student or project"
            className={`${ui.input} w-56`}
          />
          <button
            type="button"
            onClick={() => void refresh()}
            disabled={progress !== null || assessable.length === 0}
            className={ui.primary}
          >
            {progress ? `Refreshing ${progress.done} of ${progress.total}...` : "Refresh summaries"}
          </button>
        </div>
      </section>

      {message ? (
        <div role={message.kind === "error" ? "alert" : "status"} className={message.kind === "error" ? ui.error : ui.notice}>
          {message.text}
        </div>
      ) : null}

      {/* ---------- Table ---------- */}
      <section className={`${ui.card} overflow-x-auto p-0`}>
        {visible.length === 0 ? (
          <p className="p-8 text-center text-sm text-neutral-500">
            {rows.length === 0 ? "No student projects yet." : "No projects match this filter."}
          </p>
        ) : (
          <table className="w-full min-w-[820px] text-left text-sm">
            <caption className="sr-only">Student projects, most serious first</caption>
            <thead>
              <tr className="border-b border-neutral-200 text-xs uppercase tracking-wide text-neutral-500 dark:border-neutral-800">
                <th scope="col" className="px-4 py-3 font-medium">Student and project</th>
                <th scope="col" className="px-4 py-3 font-medium">Week</th>
                <th scope="col" className="px-4 py-3 font-medium">Progress</th>
                <th scope="col" className="px-4 py-3 font-medium">Health</th>
                <th scope="col" className="px-4 py-3 font-medium">Last update</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
              {visible.map((row) => (
                <tr key={row.id} className="align-top">
                  <td className="px-4 py-3">
                    <div className="font-medium">{row.studentName}</div>
                    <Link href={`/faculty/${row.id}`} className="text-indigo-600 hover:underline">
                      {row.title}
                    </Link>
                    {row.summary ? (
                      <details className="mt-2 max-w-md">
                        <summary className={`${ui.muted} cursor-pointer`}>
                          Mentor note{row.summaryOutdated ? " (outdated)" : ""}
                        </summary>
                        <p className="mt-1 whitespace-pre-line text-sm">{row.summary}</p>
                        {row.summaryOutdated ? (
                          <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">
                            Written before the status changed. Press Refresh summaries.
                          </p>
                        ) : null}
                      </details>
                    ) : null}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    {row.status === "planning" ? "–" : `${row.week} / ${row.durationWeeks}`}
                  </td>
                  <td className="px-4 py-3">
                    <ProgressCell row={row} />
                  </td>
                  <td className="px-4 py-3">
                    <HealthBadge status={row.status} />
                    {row.flags[0] ? <div className={`${ui.muted} mt-1 max-w-[220px] text-xs`}>{row.flags[0]}</div> : null}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">{lastUpdateText(row)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
