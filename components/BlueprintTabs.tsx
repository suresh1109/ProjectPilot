"use client";

import { useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { BlueprintSections } from "../lib/agents/shared";
import type { Feasibility, Level3, Milestones, Risks, Scope, TechStack } from "../lib/schemas";
import { VERDICT_LABEL } from "../lib/pipelineSteps";
import { ui } from "./ui-classes";

type TabKey = "feasibility" | "scope" | "stack" | "timeline" | "risks";

const TABS: { key: TabKey; label: string }[] = [
  { key: "feasibility", label: "Feasibility" },
  { key: "scope", label: "Scope" },
  { key: "stack", label: "Tech stack" },
  { key: "timeline", label: "Timeline" },
  { key: "risks", label: "Risks" },
];

/* ------------------------------------------------------------------ */
/* Small shared pieces                                                 */
/* ------------------------------------------------------------------ */

const LEVEL_BADGE: Record<Level3, string> = {
  high: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300",
  medium: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
  low: "bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-300",
};

function LevelBadge({ level }: { level: Level3 }) {
  return <span className={`${ui.badge} ${LEVEL_BADGE[level]}`}>{level}</span>;
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className={ui.card}>
      <h3 className="mb-3 text-base font-semibold">{title}</h3>
      {children}
    </section>
  );
}

function Bullets({ items, marker }: { items: string[]; marker?: string }) {
  if (items.length === 0) return <p className={ui.muted}>Nothing listed.</p>;
  return (
    <ul className="space-y-1.5 text-sm">
      {items.map((item, i) => (
        <li key={i} className="flex gap-2">
          <span aria-hidden className="mt-0.5 text-indigo-600">
            {marker ?? "•"}
          </span>
          <span>{item}</span>
        </li>
      ))}
    </ul>
  );
}

function Missing({ what }: { what: string }) {
  return (
    <div className={`${ui.card} text-center`}>
      <p className={ui.muted}>{what} has not been generated yet.</p>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Feasibility                                                         */
/* ------------------------------------------------------------------ */

const VERDICT_COLOR = {
  feasible: "#16a34a",
  feasible_with_changes: "#d97706",
  not_feasible: "#dc2626",
} as const;

const RUBRIC_LABELS: Record<keyof Feasibility["rubric"], string> = {
  technical_difficulty: "Technical difficulty",
  skill_match: "Skill match",
  time_fit: "Time fit",
  resource_availability: "Resource availability",
  novelty: "Novelty",
};

function Gauge({ score, color }: { score: number; color: string }) {
  const r = 42;
  const circumference = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(10, score)) / 10;
  return (
    <div className="relative h-28 w-28 shrink-0">
      <svg
        viewBox="0 0 100 100"
        className="h-full w-full -rotate-90"
        role="img"
        aria-label={`Feasibility score ${score} out of 10`}
      >
        <circle
          cx="50"
          cy="50"
          r={r}
          fill="none"
          stroke="currentColor"
          strokeOpacity={0.12}
          strokeWidth="9"
        />
        <circle
          cx="50"
          cy="50"
          r={r}
          fill="none"
          stroke={color}
          strokeWidth="9"
          strokeLinecap="round"
          strokeDasharray={`${circumference * pct} ${circumference}`}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-2xl font-semibold leading-none">{score}</span>
        <span className={ui.muted}>/ 10</span>
      </div>
    </div>
  );
}

function FeasibilityPanel({ f }: { f: Feasibility }) {
  const color = VERDICT_COLOR[f.verdict];
  return (
    <div className="space-y-4">
      <section className={`${ui.card} flex flex-wrap items-center gap-6`}>
        <Gauge score={f.score} color={color} />
        <div>
          <div className={ui.muted}>Verdict</div>
          <div className="text-xl font-semibold" style={{ color }}>
            {VERDICT_LABEL[f.verdict]}
          </div>
          <p className={`${ui.muted} mt-1 max-w-md`}>
            Judged against your skill ratings, weekly hours, team size and project duration.
          </p>
        </div>
      </section>

      <Block title="How it was scored">
        <ul className="space-y-4">
          {(Object.keys(RUBRIC_LABELS) as (keyof Feasibility["rubric"])[]).map((key) => {
            const item = f.rubric[key];
            return (
              <li key={key}>
                <div className="mb-1 flex items-center justify-between text-sm">
                  <span className="font-medium">{RUBRIC_LABELS[key]}</span>
                  <span>{item.score}/5</span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-neutral-200 dark:bg-neutral-800">
                  <div
                    className="h-full rounded-full"
                    style={{ width: `${(item.score / 5) * 100}%`, backgroundColor: color }}
                  />
                </div>
                <p className={`${ui.muted} mt-1`}>{item.justification}</p>
              </li>
            );
          })}
        </ul>
      </Block>

      <div className="grid gap-4 md:grid-cols-2">
        <Block title="Strengths">
          <Bullets items={f.strengths} marker="✓" />
        </Block>
        <Block title="Recommended adjustments">
          <Bullets items={f.recommended_adjustments} marker="→" />
        </Block>
      </div>

      {f.concerns.length > 0 ? (
        <Block title="Concerns">
          <ul className="space-y-3 text-sm">
            {f.concerns.map((c, i) => (
              <li key={i} className="rounded-lg border border-neutral-200 p-3 dark:border-neutral-800">
                <div className="font-medium">{c.issue}</div>
                <div className={`${ui.muted} mt-1`}>Evidence: {c.evidence}</div>
              </li>
            ))}
          </ul>
        </Block>
      ) : null}

      {f.reduced_scope_alternative ? (
        <section className="rounded-xl border border-amber-300 bg-amber-50 p-6 text-sm dark:border-amber-900 dark:bg-amber-950/40">
          <div className="mb-1 font-semibold">Suggested reduced scope</div>
          {f.reduced_scope_alternative}
        </section>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Scope                                                               */
/* ------------------------------------------------------------------ */

function ScopePanel({ s }: { s: Scope }) {
  return (
    <div className="space-y-4">
      <section className={ui.card}>
        <h3 className="text-xl font-semibold">{s.title}</h3>
        <p className="mt-2 text-sm">{s.problem_statement}</p>
      </section>

      <Block title="Objectives">
        <ol className="list-decimal space-y-1.5 pl-5 text-sm">
          {s.objectives.map((o, i) => (
            <li key={i}>{o}</li>
          ))}
        </ol>
      </Block>

      <div className="grid gap-4 md:grid-cols-2">
        <Block title="In scope">
          <Bullets items={s.in_scope} marker="✓" />
        </Block>
        <Block title="Out of scope">
          <Bullets items={s.out_of_scope} marker="✕" />
        </Block>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <section className="rounded-xl border border-green-300 bg-green-50 p-6 dark:border-green-900 dark:bg-green-950/30">
          <h3 className="mb-3 text-base font-semibold">MVP features (must have)</h3>
          <Bullets items={s.mvp_features} marker="●" />
        </section>
        <section className={ui.card}>
          <h3 className="mb-3 text-base font-semibold">Stretch features (if time remains)</h3>
          <Bullets items={s.stretch_features} marker="○" />
        </section>
      </div>

      <Block title="Deliverables">
        <Bullets items={s.deliverables} />
      </Block>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Tech stack                                                          */
/* ------------------------------------------------------------------ */

function StackPanel({ t }: { t: TechStack }) {
  return (
    <div className="space-y-4">
      <section className={ui.card}>
        <h3 className="mb-1 text-base font-semibold">How it fits together</h3>
        <p className="text-sm">{t.summary}</p>
      </section>

      <div className="grid gap-4 md:grid-cols-2">
        {t.items.map((item, i) => (
          <section key={i} className={ui.card}>
            <div className="text-xs font-semibold uppercase tracking-wide text-indigo-600">
              {item.category}
            </div>
            <div className="mt-1 text-lg font-semibold">{item.choice}</div>
            <p className="mt-2 text-sm">{item.reasoning}</p>

            {item.alternatives.length > 0 ? (
              <div className="mt-4 border-t border-neutral-200 pt-3 dark:border-neutral-800">
                <div className={`${ui.muted} mb-2 font-medium`}>Considered and rejected</div>
                <ul className="space-y-1.5 text-sm">
                  {item.alternatives.map((alt, j) => (
                    <li key={j}>
                      <span className="font-medium">{alt.name}</span>
                      <span className={ui.muted}>: {alt.reason_rejected}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </section>
        ))}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Timeline                                                            */
/* ------------------------------------------------------------------ */

function TimelinePanel({ m, weeklyCapacity }: { m: Milestones; weeklyCapacity?: number }) {
  const data = m.weeks.map((w) => ({ name: `W${w.week}`, hours: w.estimated_hours, title: w.title }));
  const total = m.weeks.reduce((sum, w) => sum + w.estimated_hours, 0);

  return (
    <div className="space-y-4">
      <section className={ui.card}>
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-base font-semibold">Hours per week</h3>
          <span className={ui.muted}>
            {m.total_weeks} weeks · {total} hours planned
          </span>
        </div>
        <div className="h-56 w-full" role="img" aria-label="Bar chart of planned hours per week">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -16 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="currentColor" strokeOpacity={0.15} />
              <XAxis dataKey="name" tick={{ fill: "currentColor", fontSize: 12 }} />
              <YAxis tick={{ fill: "currentColor", fontSize: 12 }} allowDecimals={false} />
              <Tooltip
                formatter={(value) => [`${value} h`, "Planned"]}
                labelFormatter={(label, payload) => {
                  const title = payload?.[0]?.payload?.title;
                  return title ? `${label}: ${title}` : String(label);
                }}
                contentStyle={{
                  background: "rgba(255,255,255,0.97)",
                  color: "#111",
                  borderRadius: 8,
                  fontSize: 12,
                  border: "1px solid #ddd",
                }}
              />
              {weeklyCapacity ? (
                <ReferenceLine
                  y={weeklyCapacity}
                  stroke="#dc2626"
                  strokeDasharray="4 4"
                  label={{
                    value: `Capacity ${weeklyCapacity} h`,
                    position: "insideTopRight",
                    fill: "#dc2626",
                    fontSize: 11,
                  }}
                />
              ) : null}
              <Bar dataKey="hours" fill="#6366f1" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>

      <ol className="space-y-3">
        {m.weeks.map((w) => (
          <li key={w.week} className={ui.card}>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <div className="text-xs font-semibold uppercase tracking-wide text-indigo-600">
                  Week {w.week}
                </div>
                <h4 className="text-base font-semibold">{w.title}</h4>
              </div>
              <span className={`${ui.badge} bg-neutral-100 dark:bg-neutral-800`}>
                {w.estimated_hours} h
              </span>
            </div>

            <ul className="mt-3 space-y-1 text-sm">
              {w.tasks.map((task, i) => (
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
              {w.deliverable}
            </div>
            {w.depends_on.length > 0 ? (
              <div className={`${ui.muted} mt-2`}>
                Builds on week{w.depends_on.length > 1 ? "s" : ""} {w.depends_on.join(", ")}
              </div>
            ) : null}
          </li>
        ))}
      </ol>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Risks                                                               */
/* ------------------------------------------------------------------ */

function RisksPanel({ r }: { r: Risks }) {
  const high = r.risks.filter((x) => x.probability === "high" || x.impact === "high").length;
  return (
    <div className="space-y-4">
      <section className={`${ui.card} flex flex-wrap items-center gap-4`}>
        <div>
          <div className={ui.muted}>Overall risk level</div>
          <div className="mt-1">
            <LevelBadge level={r.overall_risk_level} />
          </div>
        </div>
        <div className={ui.muted}>
          {r.risks.length} risks identified · {high} with high probability or impact
        </div>
      </section>

      <div className={`${ui.card} overflow-x-auto p-0`}>
        <table className="w-full min-w-[720px] text-left text-sm">
          <thead>
            <tr className="border-b border-neutral-200 text-xs uppercase tracking-wide text-neutral-500 dark:border-neutral-800">
              <th className="px-4 py-3 font-medium">Risk</th>
              <th className="px-4 py-3 font-medium">Probability</th>
              <th className="px-4 py-3 font-medium">Impact</th>
              <th className="px-4 py-3 font-medium">Week</th>
              <th className="px-4 py-3 font-medium">Mitigation and warning signs</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
            {r.risks.map((risk) => (
              <tr key={risk.id} className="align-top">
                <td className="px-4 py-3">
                  <div className="font-medium">
                    {risk.id}: {risk.title}
                  </div>
                  <div className={ui.muted}>{risk.category.replace(/_/g, " ")}</div>
                </td>
                <td className="px-4 py-3">
                  <LevelBadge level={risk.probability} />
                </td>
                <td className="px-4 py-3">
                  <LevelBadge level={risk.impact} />
                </td>
                <td className="px-4 py-3">{risk.relevant_week === 0 ? "All" : risk.relevant_week}</td>
                <td className="px-4 py-3">
                  <div>{risk.mitigation}</div>
                  <div className={`${ui.muted} mt-1`}>
                    <span className="font-medium">Watch for:</span> {risk.early_warning_signs}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Tabs                                                                */
/* ------------------------------------------------------------------ */

export default function BlueprintTabs({
  blueprint,
  weeklyCapacity,
}: {
  blueprint: BlueprintSections;
  /** hours per week x team size; draws the capacity line on the chart */
  weeklyCapacity?: number;
}) {
  const [active, setActive] = useState<TabKey>("feasibility");
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  function select(key: TabKey, focus = false) {
    setActive(key);
    if (focus) tabRefs.current[key]?.focus();
  }

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const index = TABS.findIndex((t) => t.key === active);
    let next = index;
    if (e.key === "ArrowRight") next = (index + 1) % TABS.length;
    else if (e.key === "ArrowLeft") next = (index - 1 + TABS.length) % TABS.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = TABS.length - 1;
    else return;
    e.preventDefault();
    select(TABS[next].key, true);
  }

  const present: Record<TabKey, boolean> = {
    feasibility: !!blueprint.feasibility,
    scope: !!blueprint.scope,
    stack: !!blueprint.tech_stack,
    timeline: !!blueprint.milestones,
    risks: !!blueprint.risks,
  };

  return (
    <div>
      <div
        role="tablist"
        aria-label="Project blueprint"
        onKeyDown={onKeyDown}
        className="flex gap-1 overflow-x-auto border-b border-neutral-200 dark:border-neutral-800"
      >
        {TABS.map((tab) => {
          const selected = tab.key === active;
          return (
            <button
              key={tab.key}
              ref={(el) => {
                tabRefs.current[tab.key] = el;
              }}
              id={`bp-tab-${tab.key}`}
              role="tab"
              type="button"
              aria-selected={selected}
              aria-controls={`bp-panel-${tab.key}`}
              tabIndex={selected ? 0 : -1}
              onClick={() => select(tab.key)}
              className={`-mb-px whitespace-nowrap border-b-2 px-4 py-2 text-sm font-medium transition ${
                selected
                  ? "border-indigo-600 text-indigo-600"
                  : "border-transparent text-neutral-600 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-100"
              }`}
            >
              {tab.label}
              {!present[tab.key] ? (
                <span className="ml-1 text-xs text-neutral-400" aria-label="not generated">
                  (empty)
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      <div
        role="tabpanel"
        id={`bp-panel-${active}`}
        aria-labelledby={`bp-tab-${active}`}
        tabIndex={0}
        className="pt-5 outline-none"
      >
        {active === "feasibility" &&
          (blueprint.feasibility ? (
            <FeasibilityPanel f={blueprint.feasibility} />
          ) : (
            <Missing what="The feasibility review" />
          ))}
        {active === "scope" &&
          (blueprint.scope ? <ScopePanel s={blueprint.scope} /> : <Missing what="The scope" />)}
        {active === "stack" &&
          (blueprint.tech_stack ? (
            <StackPanel t={blueprint.tech_stack} />
          ) : (
            <Missing what="The technology stack" />
          ))}
        {active === "timeline" &&
          (blueprint.milestones ? (
            <TimelinePanel m={blueprint.milestones} weeklyCapacity={weeklyCapacity} />
          ) : (
            <Missing what="The weekly plan" />
          ))}
        {active === "risks" &&
          (blueprint.risks ? <RisksPanel r={blueprint.risks} /> : <Missing what="The risk assessment" />)}
      </div>
    </div>
  );
}
