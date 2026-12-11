import { runPipeline } from "../../lib/pipelineRunner";
import type { BlueprintSections } from "../../lib/agents/shared";

const empty: BlueprintSections = { feasibility: null, scope: null, tech_stack: null, milestones: null, risks: null };
const feas = (verdict: string) => ({ score: verdict === "not_feasible" ? 2 : 7, verdict, rubric: {}, strengths: [], concerns: [], recommended_adjustments: [], reduced_scope_alternative: verdict === "feasible" ? null : "Smaller version" });
const ok = (b: boolean) => (b ? "PASS" : "FAIL");

function fakeFetch(script: (agent: string, call: number) => { status: number; body: any } | "throw") {
  const calls: string[] = [];
  const impl = (async (url: string) => {
    const agent = String(url).split("/").pop()!;
    calls.push(agent);
    const r = script(agent, calls.filter(c => c === agent).length);
    if (r === "throw") throw new TypeError("fetch failed");
    return { ok: r.status >= 200 && r.status < 300, status: r.status, json: async () => r.body } as Response;
  }) as unknown as typeof fetch;
  return { impl, calls };
}
const good = (verdict = "feasible") => (agent: string) => ({ status: 200, body: { agent, result: agent === "feasibility" ? feas(verdict) : { marker: agent } } });
const run = (f: ReturnType<typeof fakeFetch>, bp = empty, ack = false) => {
  const started: string[] = [], done: string[] = [], sleeps: number[] = [];
  const p = runPipeline({ projectId: "p1", blueprint: bp, acknowledgedReducedScope: ack, onStepStart: s => started.push(s), onStepDone: s => done.push(s), fetchImpl: f.impl, sleepImpl: async ms => { sleeps.push(ms); }, pauseMs: 100, busyRetryMs: 777 });
  return p.then(outcome => ({ outcome, started, done, sleeps }));
};

(async () => {
  // 1 full success
  let f = fakeFetch(good()); let r = await run(f);
  console.log(ok(r.outcome.status === "finished" && f.calls.join(",") === "feasibility,scope,techstack,milestone,risk"), "1 full run calls 5 agents in order");
  console.log(ok(r.started.length === 5 && r.done.length === 5), "1 callbacks fired for every step");
  console.log(ok(r.sleeps.length === 4 && r.sleeps.every(s => s === 100)), "1 pauses between steps but not after the last");

  // 2 resume
  f = fakeFetch(good()); const half = { ...empty, feasibility: feas("feasible") as any, scope: { marker: "s" } as any };
  r = await run(f, half);
  console.log(ok(r.outcome.status === "finished" && f.calls.join(",") === "techstack,milestone,risk"), "2 resume skips finished steps");

  // 3 gate on fresh not_feasible
  f = fakeFetch(good("not_feasible")); r = await run(f);
  console.log(ok(r.outcome.status === "gate" && f.calls.length === 1 && r.sleeps.length === 0), "3 not_feasible stops after feasibility (gate)");

  // 3b acknowledged continues
  f = fakeFetch(good("not_feasible")); r = await run(f, empty, true);
  console.log(ok(r.outcome.status === "finished" && f.calls.length === 5), "3b acknowledged reduced scope continues to the end");

  // 4 gate from stored feasibility on page reload, no fetch at all
  f = fakeFetch(good()); r = await run(f, { ...empty, feasibility: feas("not_feasible") as any });
  console.log(ok(r.outcome.status === "gate" && f.calls.length === 0), "4 stored not_feasible shows gate without calling the API");

  // 5 AI_BUSY once then ok
  f = fakeFetch((agent, call) => agent === "scope" && call === 1 ? { status: 503, body: { error: "busy", code: "AI_BUSY" } } : good()(agent));
  r = await run(f);
  console.log(ok(r.outcome.status === "finished" && f.calls.filter(c => c === "scope").length === 2 && r.sleeps.includes(777)), "5 AI_BUSY is retried once after the wait");

  // 6 AI_BUSY twice
  f = fakeFetch((agent) => agent === "scope" ? { status: 503, body: { error: "busy", code: "AI_BUSY" } } : good()(agent));
  r = await run(f);
  console.log(ok(r.outcome.status === "error" && r.outcome.step === "scope" && f.calls.filter(c => c === "scope").length === 2), "6 second AI_BUSY becomes an error on that step");

  // 7 keys exhausted stops pipeline
  f = fakeFetch((agent) => agent === "techstack" ? { status: 503, body: { error: "keys", code: "KEYS_EXHAUSTED" } } : good()(agent));
  r = await run(f);
  console.log(ok(r.outcome.status === "error" && r.outcome.code === "KEYS_EXHAUSTED" && !f.calls.includes("milestone") && r.done.join() === "feasibility,scope"), "7 KEYS_EXHAUSTED stops, earlier results kept");

  // 8 network failure
  f = fakeFetch(() => "throw"); r = await run(f);
  console.log(ok(r.outcome.status === "error" && r.outcome.code === "NETWORK" && r.outcome.step === "feasibility"), "8 network failure reported on first step");

  // 9 non-JSON error body
  const f9 = { calls: [] as string[], impl: (async () => ({ ok: false, status: 500, json: async () => { throw new Error("not json"); } })) as unknown as typeof fetch };
  r = await run(f9 as any);
  console.log(ok(r.outcome.status === "error" && /500/.test((r.outcome as any).message)), "9 non-JSON error body handled");
})();
