/**
 * Runs the replan from the browser: milestone first, then risk, one request each,
 * so every AI call has its own time budget. Plain TypeScript, tested separately.
 */

export type ReplanStep = "milestone" | "risk";

export type ReplanResult =
  | { ok: true; version: number }
  | { ok: false; step: ReplanStep; message: string; code?: string };

export async function runReplan(opts: {
  projectId: string;
  reason: string | null;
  onStep?: (step: ReplanStep) => void;
  fetchImpl?: typeof fetch;
  sleepImpl?: (ms: number) => Promise<void>;
  busyRetryMs?: number;
}): Promise<ReplanResult> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const sleep = opts.sleepImpl ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const busyRetryMs = opts.busyRetryMs ?? 5000;

  let version = 0;

  for (const step of ["milestone", "risk"] as ReplanStep[]) {
    opts.onStep?.(step);

    for (let attempt = 0; ; attempt++) {
      let res: Response;
      try {
        res = await fetchImpl("/api/replan", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ projectId: opts.projectId, step, reason: opts.reason ?? undefined }),
        });
      } catch {
        return { ok: false, step, message: "Network problem while updating the plan.", code: "NETWORK" };
      }

      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        code?: string;
        version?: number;
      };

      if (res.ok) {
        if (step === "milestone" && typeof data.version === "number") version = data.version;
        break;
      }
      if (data.code === "AI_BUSY" && attempt < 1) {
        await sleep(busyRetryMs);
        continue;
      }
      return {
        ok: false,
        step,
        message: data.error ?? `Request failed (${res.status}).`,
        code: data.code,
      };
    }
  }

  return { ok: true, version };
}
