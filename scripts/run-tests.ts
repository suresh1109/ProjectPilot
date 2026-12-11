/**
 * Runs the five-agent pipeline on the sample ideas and measures how well it does.
 * No login and no database: it calls the agents directly, like scripts/test-part3.ts.
 *
 *   npx tsx --env-file=.env.local scripts/run-tests.ts                 all 10 ideas
 *   npx tsx --env-file=.env.local scripts/run-tests.ts --only=1,9      selected ideas
 *   npx tsx --env-file=.env.local scripts/run-tests.ts --limit=3       the first 3 ideas
 *   npx tsx --env-file=.env.local scripts/run-tests.ts --resume        continue a run that stopped
 *   npx tsx --env-file=.env.local scripts/run-tests.ts --delay=8000    pause between AI calls (ms)
 *
 * Output (folder tests/results/, or --out=folder):
 *   results.csv            one row per idea (columns: idea, expected_verdict, actual_verdict, json_valid,
 *                          score, number_of_risks, errors, then extra columns)
 *   results-detail.json    every agent output in full (also used by --resume)
 *   results-readable.md    the same outputs as readable text, for scoring with tests/evaluation-rubric.md
 *   results-summary.md     totals you can paste into your report
 *
 * A full run is about 50 AI calls. With the default 6 second pause it takes roughly 10 to 15 minutes.
 * If every API key runs out of quota the run stops cleanly; wait, then add --resume.
 * Needs Node 20.6+ (for --env-file).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { getModelName } from "../lib/gemini";
import { getKeyPoolStatus, loadKeys } from "../lib/geminiKeys";
import {
  RunAborted,
  SampleFileSchema,
  evaluateIdea,
  renderReadable,
  renderSummaryMd,
  summarize,
  toCsv,
  type IdeaResult,
} from "../lib/evaluation";

type Args = { only: number[] | null; limit: number | null; delay: number; resume: boolean; out: string; samples: string };

function parseArgs(argv: string[]): Args {
  const args: Args = { only: null, limit: null, delay: 6000, resume: false, out: "tests/results", samples: "tests/sample-ideas.json" };
  for (const a of argv) {
    if (a === "--resume") args.resume = true;
    else if (a.startsWith("--only=")) args.only = a.slice(7).split(",").map((x) => Number(x.trim())).filter((n) => Number.isInteger(n));
    else if (a.startsWith("--limit=")) args.limit = Number(a.slice(8));
    else if (a.startsWith("--delay=")) args.delay = Math.max(0, Number(a.slice(8)));
    else if (a.startsWith("--out=")) args.out = a.slice(6);
    else if (a.startsWith("--samples=")) args.samples = a.slice(10);
    else {
      console.error(`Unknown option: ${a}`);
      process.exit(1);
    }
  }
  return args;
}

function writeOutputs(dir: string, results: IdeaResult[], meta: { model: string; durationWeeks: number }) {
  const sorted = [...results].sort((a, b) => a.id - b.id);
  const generatedAt = new Date().toISOString();
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "results.csv"), toCsv(sorted));
  writeFileSync(
    join(dir, "results-detail.json"),
    JSON.stringify({ generated_at: generatedAt, model: meta.model, duration_weeks: meta.durationWeeks, results: sorted }, null, 2)
  );
  writeFileSync(join(dir, "results-readable.md"), renderReadable(sorted));
  writeFileSync(
    join(dir, "results-summary.md"),
    renderSummaryMd(summarize(sorted), { generatedAt, model: meta.model, durationWeeks: meta.durationWeeks })
  );
}

(async () => {
  const args = parseArgs(process.argv.slice(2));

  // ---- the sample file ----
  let samples;
  try {
    samples = SampleFileSchema.parse(JSON.parse(readFileSync(args.samples, "utf8")));
  } catch (e) {
    console.error(`Could not read ${args.samples}:`);
    if (e && typeof e === "object" && "issues" in e) {
      for (const issue of (e as { issues: { path: (string | number)[]; message: string }[] }).issues.slice(0, 8)) {
        console.error(`  - ${issue.path.join(".")}: ${issue.message}`);
      }
    } else {
      console.error(`  ${e instanceof Error ? e.message : e}`);
    }
    process.exit(1);
  }

  if (loadKeys().length === 0) {
    console.error("No Gemini API key found. Put GEMINI_API_KEYS=key1,key2 in .env.local and run with --env-file=.env.local");
    process.exit(1);
  }

  // ---- which ideas ----
  let ideas = samples.ideas;
  if (args.only) ideas = ideas.filter((i) => args.only!.includes(i.id));
  if (args.limit !== null && Number.isInteger(args.limit)) ideas = ideas.slice(0, args.limit);
  if (ideas.length === 0) {
    console.error("No ideas selected. Check --only / --limit.");
    process.exit(1);
  }

  // ---- previous results (for --resume) ----
  const results = new Map<number, IdeaResult>();
  const detailPath = join(args.out, "results-detail.json");
  if (args.resume && existsSync(detailPath)) {
    try {
      const previous = JSON.parse(readFileSync(detailPath, "utf8")) as { results: IdeaResult[] };
      for (const r of previous.results) results.set(r.id, r);
      console.log(`Resuming: ${[...results.values()].filter((r) => r.status === "complete").length} idea(s) already complete.`);
    } catch {
      console.warn("Could not read the previous results; starting fresh.");
    }
  }

  const model = getModelName();
  const meta = { model, durationWeeks: samples.duration_weeks };
  const todo = ideas.filter((i) => results.get(i.id)?.status !== "complete");

  console.log(`Model: ${model} | ideas to run: ${todo.length} | pause between calls: ${args.delay} ms | output: ${args.out}/`);

  let aborted = false;

  for (let n = 0; n < todo.length; n++) {
    const sample = todo[n];
    console.log(`\n[${n + 1}/${todo.length}] Idea ${sample.id} (${sample.category}): ${sample.idea.slice(0, 70)}...`);

    try {
      const result = await evaluateIdea(sample, {
        defaultDuration: samples.duration_weeks,
        delayMs: args.delay,
        onStep: (e) =>
          console.log(`  ${e.agent.padEnd(11)} ${String(e.seconds).padStart(5)} s  ${e.firstTryValid ? "valid" : "rewritten once"}`),
      });
      results.set(sample.id, result);

      const f = result.agents.feasibility?.output as { verdict: string; score: number } | undefined;
      if (result.status === "complete") {
        const passed = result.checks.filter((c) => c.pass).length;
        console.log(`  => ${f?.verdict} (${f?.score}/10), expected ${result.expected_verdict}, checks ${passed}/${result.checks.length}`);
      } else {
        console.log(`  => FAILED at ${result.failed_agent}: ${result.errors.join(" | ")}`);
      }
    } catch (e) {
      if (e instanceof RunAborted) {
        results.set(sample.id, e.partial);
        aborted = true;
        console.log(`  => STOPPED: ${e.reason}`);
        break;
      }
      throw e;
    }

    // Save after every idea, so a stopped run never loses finished work
    writeOutputs(args.out, [...results.values()], meta);
    if (n < todo.length - 1) await new Promise((r) => setTimeout(r, args.delay));
  }

  writeOutputs(args.out, [...results.values()], meta);

  const all = [...results.values()];
  const s = summarize(all);
  const pct = (a: number, b: number) => (b === 0 ? "n/a" : `${Math.round((a / b) * 100)}%`);

  console.log("\n================ SUMMARY ================");
  console.log(`Completed blueprints : ${s.completed}/${s.total}`);
  console.log(`Verdict acceptable   : ${s.verdictMatches}/${s.verdictChecked} (${pct(s.verdictMatches, s.verdictChecked)})`);
  console.log(`Unrealistic rejected : ${s.unrealisticRejected.rejected}/${s.unrealisticRejected.total}`);
  console.log(`Valid on first try   : ${s.agentsFirstTryValid}/${s.agentsRun} agent answers (${pct(s.agentsFirstTryValid, s.agentsRun)})`);
  console.log(`Plan checks passed   : ${s.checksPassed}/${s.checksTotal} (${pct(s.checksPassed, s.checksTotal)})`);
  console.log(`Files written to     : ${args.out}/ (results.csv, results-detail.json, results-readable.md, results-summary.md)`);
  console.log("Key pool:", JSON.stringify(getKeyPoolStatus().map((k) => ({ key: k.key, ok: k.available }))));

  if (aborted) {
    console.log("\nThe run stopped because every API key is out of quota. Wait a few minutes (or add keys), then run again with --resume.");
    process.exit(2);
  }
  process.exit(s.failed > 0 ? 1 : 0);
})().catch((e) => {
  console.error("\nUnexpected error:", e instanceof Error ? e.stack ?? e.message : e);
  process.exit(1);
});
