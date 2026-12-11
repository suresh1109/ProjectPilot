import type { StoredHealth } from "./health";

/**
 * Refreshes the mentor notes for many projects, ONE AT A TIME, from the browser.
 * One request per project keeps every call inside the serverless time limit, and the pause
 * between AI calls keeps the free Gemini quota safe. Plain TypeScript, tested separately.
 *
 * If the AI turns out to be unavailable (for example all keys are out of quota), the runner
 * stops asking the AI and the remaining projects get the built-in rule-based note.
 */

export type RefreshResult = {
  total: number;
  done: number;
  ai: number;
  rules: number;
  failed: { projectId: string; message: string }[];
  /** true when the whole run was cancelled because the session ended or access was denied */
  aborted: boolean;
};

export async function refreshAllHealth(opts: {
  projectIds: string[];
  onProgress?: (info: {
    done: number;
    total: number;
    projectId: string;
    health: StoredHealth | null;
  }) => void;
  fetchImpl?: typeof fetch;
  sleepImpl?: (ms: number) => Promise<void>;
  pauseMs?: number;
}): Promise<RefreshResult> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const sleep = opts.sleepImpl ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const pauseMs = opts.pauseMs ?? 1500;

  const result: RefreshResult = {
    total: opts.projectIds.length,
    done: 0,
    ai: 0,
    rules: 0,
    failed: [],
    aborted: false,
  };

  let useAi = true;

  for (let i = 0; i < opts.projectIds.length; i++) {
    const projectId = opts.projectIds[i];
    let health: StoredHealth | null = null;
    let usedAiThisTime = false;

    try {
      const res = await fetchImpl("/api/faculty/health", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectId, useAi }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        health?: StoredHealth;
        source?: "ai" | "rules";
        aiError?: { code: string };
        error?: string;
      };

      if (res.ok && data.health) {
        health = data.health;
        if (data.source === "ai") {
          result.ai += 1;
          usedAiThisTime = true;
        } else {
          result.rules += 1;
          if (data.aiError) useAi = false; // the AI is down: stop trying for the rest
        }
      } else if (res.status === 401 || res.status === 403) {
        result.failed.push({ projectId, message: data.error ?? "You are not allowed to do this." });
        result.aborted = true;
        opts.onProgress?.({ done: result.done, total: result.total, projectId, health: null });
        return result;
      } else {
        result.failed.push({ projectId, message: data.error ?? `Request failed (${res.status}).` });
      }
    } catch {
      result.failed.push({ projectId, message: "Network problem." });
    }

    result.done += 1;
    opts.onProgress?.({ done: result.done, total: result.total, projectId, health });

    if (usedAiThisTime && i < opts.projectIds.length - 1) await sleep(pauseMs);
  }

  return result;
}
