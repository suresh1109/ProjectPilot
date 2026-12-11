"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { createClient } from "../lib/supabase/client";
import type { AgentName } from "../lib/schemas";
import type { BlueprintSections } from "../lib/agents/shared";
import { PIPELINE_STEPS, VERDICT_LABEL } from "../lib/pipelineSteps";
import { runPipeline } from "../lib/pipelineRunner";
import type { Feasibility } from "../lib/schemas";
import { ui } from "./ui-classes";

type StepStatus = "pending" | "running" | "done" | "failed";

const EMPTY: BlueprintSections = {
  feasibility: null,
  scope: null,
  tech_stack: null,
  milestones: null,
  risks: null,
};

function initialStatus(bp: BlueprintSections): Record<AgentName, StepStatus> {
  const out = {} as Record<AgentName, StepStatus>;
  for (const s of PIPELINE_STEPS) out[s.name] = bp[s.column] ? "done" : "pending";
  return out;
}

/** One-line result teaser shown under a finished step. */
function teaser(name: AgentName, bp: BlueprintSections): string | null {
  switch (name) {
    case "feasibility":
      return bp.feasibility
        ? `${VERDICT_LABEL[bp.feasibility.verdict]} · score ${bp.feasibility.score}/10`
        : null;
    case "scope":
      return bp.scope ? bp.scope.title : null;
    case "techstack":
      return bp.tech_stack ? `${bp.tech_stack.items.length} technologies chosen` : null;
    case "milestone": {
      if (!bp.milestones) return null;
      const hours = bp.milestones.weeks.reduce((sum, w) => sum + w.estimated_hours, 0);
      return `${bp.milestones.weeks.length} weeks · ${hours} h planned`;
    }
    case "risk":
      return bp.risks
        ? `${bp.risks.risks.length} risks · overall ${bp.risks.overall_risk_level}`
        : null;
  }
}

function StatusIcon({ status }: { status: StepStatus }) {
  if (status === "running") {
    return (
      <span
        aria-label="Running"
        className="inline-block h-5 w-5 animate-spin rounded-full border-2 border-indigo-600 border-t-transparent"
      />
    );
  }
  if (status === "done") {
    return (
      <span
        aria-label="Done"
        className="flex h-5 w-5 items-center justify-center rounded-full bg-green-600 text-xs text-white"
      >
        ✓
      </span>
    );
  }
  if (status === "failed") {
    return (
      <span
        aria-label="Failed"
        className="flex h-5 w-5 items-center justify-center rounded-full bg-red-600 text-xs text-white"
      >
        !
      </span>
    );
  }
  return (
    <span
      aria-label="Waiting"
      className="inline-block h-5 w-5 rounded-full border-2 border-neutral-300 dark:border-neutral-700"
    />
  );
}

export default function PipelineProgress({
  projectId,
  idea,
  initialBlueprint,
  autoRun,
}: {
  projectId: string;
  idea: string;
  initialBlueprint: BlueprintSections;
  autoRun: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname();

  const [blueprint, setBlueprint] = useState<BlueprintSections>(initialBlueprint);
  const [status, setStatus] = useState<Record<AgentName, StepStatus>>(() =>
    initialStatus(initialBlueprint)
  );
  const [error, setError] = useState<{ step: AgentName; message: string; code?: string } | null>(
    null
  );
  const [gate, setGate] = useState<Feasibility | null>(null);
  const [running, setRunning] = useState(false);
  const [finished, setFinished] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(idea);
  const [editError, setEditError] = useState<string | null>(null);

  const bpRef = useRef<BlueprintSections>(initialBlueprint);
  const runningRef = useRef(false);
  const startedRef = useRef(false);
  const ackRef = useRef(false);

  const run = useCallback(async () => {
    if (runningRef.current) return;
    runningRef.current = true;
    setRunning(true);
    setError(null);
    setGate(null);

    try {
      const outcome = await runPipeline({
        projectId,
        blueprint: bpRef.current,
        acknowledgedReducedScope: ackRef.current,
        onStepStart: (step) => setStatus((s) => ({ ...s, [step]: "running" })),
        onStepDone: (step, bp) => {
          bpRef.current = bp;
          setBlueprint(bp);
          setStatus((s) => ({ ...s, [step]: "done" }));
        },
      });

      if (outcome.status === "finished") {
        setFinished(true);
        // Drop ?run=1 and reload server data: the page now shows the finished blueprint
        router.replace(pathname);
        router.refresh();
      } else if (outcome.status === "gate") {
        setGate(outcome.feasibility);
      } else {
        setStatus((s) => ({ ...s, [outcome.step]: "failed" }));
        setError({ step: outcome.step, message: outcome.message, code: outcome.code });
      }
    } finally {
      runningRef.current = false;
      setRunning(false);
    }
  }, [projectId, pathname, router]);

  // Start automatically right after the idea was submitted (guarded against React StrictMode)
  useEffect(() => {
    if (autoRun && !startedRef.current) {
      startedRef.current = true;
      void run();
    }
  }, [autoRun, run]);

  function continueWithReducedScope() {
    ackRef.current = true;
    void run();
  }

  async function saveIdeaAndRerun() {
    setEditError(null);
    const text = draft.trim();
    if (text.length < 20) {
      setEditError("Describe your idea in at least 20 characters.");
      return;
    }
    try {
      const supabase = createClient();
      const { error: updateError } = await supabase
        .from("projects")
        .update({ idea_text: text, title: null, current_stage: "submitted" })
        .eq("id", projectId);
      if (updateError) {
        setEditError(updateError.message);
        return;
      }
    } catch {
      setEditError("Network problem. Please try again.");
      return;
    }

    // Start over with the new idea
    ackRef.current = false;
    bpRef.current = EMPTY;
    setBlueprint(EMPTY);
    setStatus(initialStatus(EMPTY));
    setEditing(false);
    void run();
  }

  const doneCount = PIPELINE_STEPS.filter((s) => status[s.name] === "done").length;
  const percent = Math.round((doneCount / PIPELINE_STEPS.length) * 100);
  const canResume =
    !autoRun && !running && !finished && !gate && !error && doneCount < PIPELINE_STEPS.length;

  return (
    <div className="space-y-6">
      <section className={ui.card}>
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold">
              {finished ? "Blueprint ready" : "Building your blueprint"}
            </h2>
            <p className={`${ui.muted} mt-1`}>
              {finished
                ? "Opening your blueprint..."
                : "Five agents work one after another. This usually takes one to three minutes."}
            </p>
          </div>
          <div className="text-right text-sm font-medium">{percent}%</div>
        </div>

        <div
          className="mt-4 h-2 w-full overflow-hidden rounded-full bg-neutral-200 dark:bg-neutral-800"
          role="progressbar"
          aria-valuenow={percent}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div
            className="h-full rounded-full bg-indigo-600 transition-all duration-500"
            style={{ width: `${percent}%` }}
          />
        </div>

        <ol className="mt-5 space-y-3">
          {PIPELINE_STEPS.map((step, i) => {
            const st = status[step.name];
            const line = st === "done" ? teaser(step.name, blueprint) : null;
            return (
              <li
                key={step.name}
                className={`flex items-start gap-3 rounded-lg border px-3 py-3 ${
                  st === "running"
                    ? "border-indigo-300 bg-indigo-50 dark:border-indigo-900 dark:bg-indigo-950/40"
                    : st === "failed"
                    ? "border-red-300 bg-red-50 dark:border-red-900 dark:bg-red-950/40"
                    : "border-neutral-200 dark:border-neutral-800"
                }`}
              >
                <div className="mt-0.5">
                  <StatusIcon status={st} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium">
                    {i + 1}. {step.label}
                  </div>
                  <div className={ui.muted}>{line ?? step.description}</div>
                </div>
              </li>
            );
          })}
        </ol>

        {error ? (
          <div className="mt-5 space-y-3">
            <div className={ui.error}>
              <strong>
                {PIPELINE_STEPS.find((s) => s.name === error.step)?.label ?? "Step"} failed.
              </strong>{" "}
              {error.message}
              {error.code === "KEYS_EXHAUSTED"
                ? " Wait about a minute, then press Retry."
                : null}
            </div>
            <button type="button" onClick={() => void run()} disabled={running} className={ui.primary}>
              Retry from this step
            </button>
          </div>
        ) : null}

        {canResume ? (
          <div className="mt-5">
            <button type="button" onClick={() => void run()} className={ui.primary}>
              Resume building
            </button>
          </div>
        ) : null}
      </section>

      {gate ? (
        <section className="rounded-xl border border-amber-300 bg-amber-50 p-6 dark:border-amber-900 dark:bg-amber-950/40">
          <h2 className="text-lg font-semibold">
            Your idea is too big for the time and skills you have
          </h2>
          <p className={`${ui.muted} mt-1`}>
            Feasibility score {gate.score}/10. A realistic smaller version is shown below.
          </p>

          {gate.concerns.length > 0 ? (
            <ul className="mt-3 list-disc space-y-1 pl-5 text-sm">
              {gate.concerns.slice(0, 3).map((c, i) => (
                <li key={i}>
                  <span className="font-medium">{c.issue}</span>{" "}
                  <span className={ui.muted}>({c.evidence})</span>
                </li>
              ))}
            </ul>
          ) : null}

          {gate.reduced_scope_alternative ? (
            <div className="mt-4 rounded-lg border border-amber-300 bg-white p-4 text-sm dark:border-amber-900 dark:bg-neutral-900">
              <div className="mb-1 font-medium">Suggested reduced scope</div>
              {gate.reduced_scope_alternative}
            </div>
          ) : null}

          {editing ? (
            <div className="mt-4 space-y-2">
              <label htmlFor="ideaDraft" className={ui.label}>
                Edit your idea
              </label>
              <textarea
                id="ideaDraft"
                rows={4}
                value={draft}
                onChange={(e) => setDraft(e.target.value.slice(0, 500))}
                className={ui.input}
              />
              {editError ? <div className={ui.error}>{editError}</div> : null}
              <div className="flex gap-2">
                <button type="button" onClick={() => void saveIdeaAndRerun()} className={ui.primary}>
                  Save and check again
                </button>
                <button type="button" onClick={() => setEditing(false)} className={ui.secondary}>
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <div className="mt-4 flex flex-wrap gap-2">
              <button type="button" onClick={continueWithReducedScope} className={ui.primary}>
                Continue with reduced scope
              </button>
              <button type="button" onClick={() => setEditing(true)} className={ui.secondary}>
                Edit my idea
              </button>
            </div>
          )}
        </section>
      ) : null}
    </div>
  );
}
