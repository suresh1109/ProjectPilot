import type { AgentName, Feasibility } from "./schemas";
import type { BlueprintSections } from "./agents/shared";
import { PIPELINE_STEPS } from "./pipelineSteps";

/**
 * Runs the five agents one after another by calling POST /api/agents/{name}.
 * Plain TypeScript (no React) so it can be tested on its own.
 *
 * - Steps whose result already exists in `blueprint` are skipped (resume after a failure).
 * - After feasibility, if the verdict is "not_feasible" and the student has not yet accepted
 *   the reduced scope, it stops with status "gate" so the UI can ask what to do.
 * - A temporary "AI busy" answer is retried once after a short wait.
 */

export class StepError extends Error {
  constructor(
    public readonly step: AgentName,
    message: string,
    public readonly code?: string
  ) {
    super(message);
    this.name = "StepError";
  }
}

export type RunOutcome =
  | { status: "finished" }
  | { status: "gate"; feasibility: Feasibility }
  | { status: "error"; step: AgentName; message: string; code?: string };

export type RunOptions = {
  projectId: string;
  blueprint: BlueprintSections;
  acknowledgedReducedScope: boolean;
  onStepStart: (step: AgentName) => void;
  onStepDone: (step: AgentName, blueprint: BlueprintSections) => void;
  fetchImpl?: typeof fetch;
  sleepImpl?: (ms: number) => Promise<void>;
  /** Pause between steps to stay inside free-tier per-minute limits. */
  pauseMs?: number;
  /** Wait before the single retry after an "AI busy" answer. */
  busyRetryMs?: number;
};

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function callAgent(
  step: AgentName,
  projectId: string,
  fetchImpl: typeof fetch,
  sleep: (ms: number) => Promise<void>,
  busyRetryMs: number
): Promise<unknown> {
  for (let attempt = 0; ; attempt++) {
    let res: Response;
    try {
      res = await fetchImpl(`/api/agents/${step}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectId }),
      });
    } catch {
      throw new StepError(step, "Network problem. Check your connection and retry.", "NETWORK");
    }

    const data = (await res.json().catch(() => ({}))) as {
      result?: unknown;
      error?: string;
      code?: string;
    };

    if (res.ok && data.result !== undefined) return data.result;

    if (data.code === "AI_BUSY" && attempt < 1) {
      await sleep(busyRetryMs);
      continue;
    }

    throw new StepError(step, data.error ?? `Request failed (${res.status}).`, data.code);
  }
}

export async function runPipeline(opts: RunOptions): Promise<RunOutcome> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const sleep = opts.sleepImpl ?? defaultSleep;
  const pauseMs = opts.pauseMs ?? 1500;
  const busyRetryMs = opts.busyRetryMs ?? 5000;

  let bp: BlueprintSections = { ...opts.blueprint };

  for (let i = 0; i < PIPELINE_STEPS.length; i++) {
    const step = PIPELINE_STEPS[i];
    let ranNow = false;

    if (!bp[step.column]) {
      opts.onStepStart(step.name);
      try {
        const result = await callAgent(step.name, opts.projectId, fetchImpl, sleep, busyRetryMs);
        bp = { ...bp, [step.column]: result } as BlueprintSections;
        opts.onStepDone(step.name, bp);
        ranNow = true;
      } catch (e) {
        if (e instanceof StepError) {
          return { status: "error", step: e.step, message: e.message, code: e.code };
        }
        return {
          status: "error",
          step: step.name,
          message: e instanceof Error ? e.message : "Unexpected error",
        };
      }
    }

    if (
      step.name === "feasibility" &&
      bp.feasibility?.verdict === "not_feasible" &&
      !opts.acknowledgedReducedScope
    ) {
      return { status: "gate", feasibility: bp.feasibility };
    }

    if (ranNow && i < PIPELINE_STEPS.length - 1) await sleep(pauseMs);
  }

  return { status: "finished" };
}
