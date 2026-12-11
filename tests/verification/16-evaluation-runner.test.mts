import http from "node:http";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/* ---------------- fake Gemini (all five agents) on :8797 ---------------- */

let requests = 0;
let quotaAfter: number | null = null; // after this many requests every call answers 429
const feasRequests: string[] = []; // idea text of every feasibility request
let techRejectedOnce = new Set<string>();

const CATS = ["technical", "skill_gap", "schedule", "scope", "resource", "dependency"];
const risk = (i: number, week: number) => ({
  id: `R${i + 1}`, title: `Risk ${i + 1} about ${CATS[i]}`, category: CATS[i],
  probability: i === 0 ? "high" : "medium", impact: "medium",
  mitigation: "Try the risky part early in a small spike.", early_warning_signs: "Task still open at week end.", relevant_week: Math.min(week, 3),
});

function answer(agent: string, prompt: string): unknown {
  const idea = (prompt.match(/"""([\s\S]*?)"""/) ?? [])[1] ?? "";
  const n = Number((prompt.match(/Number of weeks: exactly (\d+)/) ?? prompt.match(/Total weeks: (\d+)/) ?? [])[1] ?? 8);
  const cap = Number((prompt.match(/Weekly capacity: (\d+(?:\.\d+)?) hours/) ?? [])[1] ?? 5);
  const rubric = (s: number) => ({ score: s, justification: `Reason for ${s}` });

  if (agent === "feasibility") {
    feasRequests.push(idea);
    const hard = /self-driving|Instagram/i.test(idea);
    const changes = /face|train our own|IoT|classifies student feedback/i.test(idea);
    const verdict = hard ? "not_feasible" : changes ? "feasible_with_changes" : "feasible";
    return {
      score: hard ? 2 : changes ? 5 : 8, verdict,
      rubric: { technical_difficulty: rubric(3), skill_match: rubric(3), time_fit: rubric(3), resource_availability: rubric(4), novelty: rubric(3) },
      strengths: ["Clear users"],
      concerns: verdict === "feasible" ? [] : [{ issue: "Too big", evidence: "Python rated 2/5" }],
      recommended_adjustments: ["Keep stretch features optional"],
      reduced_scope_alternative: verdict === "feasible" ? null : "Build a much smaller version of the idea.",
    };
  }
  if (agent === "scope") {
    if (/online store/i.test(prompt)) return "I am sorry, this is not JSON at all";
    return { title: "Test project", problem_statement: "A clear problem statement.", objectives: ["Build it", "Test it", "Present it"], in_scope: ["Core flow"], out_of_scope: ["Payments"], deliverables: ["Prototype"], mvp_features: ["Feature A", "Feature B", "Feature C", "Feature D"], stretch_features: ["Extra"] };
  }
  if (agent === "techstack") {
    const items = ["Frontend", "Backend", "Database", "Hosting / Deployment", "Version control & collaboration"].map((c) => ({
      category: c, choice: `Tool for ${c}`, reasoning: `Chosen because the student rated the matching skill 3/5.`, alternatives: [{ name: "Other", reason_rejected: "Not rated by the student." }],
    }));
    // Idea 2 (the only Information Technology student with a team of 2): the first answer has an item
    // without alternatives, which the schema rejects; the rewrite is fine. (The tech-stack prompt does
    // not contain the idea text, so the student's profile is used to recognise it.)
    const isIdea2 = /Information Technology \/ 3/.test(prompt) && /Team size: 2/.test(prompt);
    if (isIdea2 && !prompt.includes("previous answer was rejected") && !techRejectedOnce.has("idea2")) {
      techRejectedOnce.add("idea2");
      items[0].alternatives = [];
    }
    return { items, summary: "A simple stack." };
  }
  if (agent === "milestone") {
    const hours = Math.round(cap * 0.8 * 10) / 10;
    return { total_weeks: n, weeks: Array.from({ length: n }, (_, i) => ({ week: i + 1, title: i === n - 1 ? "Final testing, report and demo" : `Week ${i + 1} focus`, tasks: ["Build part A", "Build part B", "Write notes"], deliverable: i === n - 1 ? "Report and demo" : `Increment ${i + 1}`, estimated_hours: hours, depends_on: i === 0 ? [] : [i] })) };
  }
  return { overall_risk_level: "medium", risks: CATS.map((_, i) => risk(i, n)) };
}

const gem = http.createServer((req, res) => {
  let body = "";
  req.on("data", (d) => (body += d));
  req.on("end", () => {
    const j = JSON.parse(body);
    const system: string = j.systemInstruction?.parts?.[0]?.text ?? "";
    const prompt: string = j.contents?.[0]?.parts?.[0]?.text ?? "";
    requests++;
    const send = (code: number, obj: unknown) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(obj)); };
    if (quotaAfter !== null && requests > quotaAfter) return send(429, { error: { code: 429, message: "You exceeded your current quota", status: "RESOURCE_EXHAUSTED" } });

    let agent = "unknown";
    if (system.includes("strict but constructive academic project reviewer")) agent = "feasibility";
    else if (system.includes("clear, achievable project scope")) agent = "scope";
    else if (system.includes("choose a technology stack")) agent = "techstack";
    else if (system.includes("experienced academic project planner")) agent = "milestone";
    else if (system.includes("risk analyst for student projects")) agent = "risk";
    const out = answer(agent, prompt);
    send(200, { candidates: [{ content: { role: "model", parts: [{ text: typeof out === "string" ? out : JSON.stringify(out) }] }, finishReason: "STOP" }] });
  });
});
await new Promise<void>((r) => gem.listen(8797, r));

/* ---------------- helpers ---------------- */

const ok = (b: boolean) => (b ? "PASS" : "FAIL");
let failures = 0;
const check = (b: boolean, label: string) => { if (!b) failures++; console.log(ok(b), label); };

function runScript(args: string[], env: Record<string, string> = {}) {
  return new Promise<{ code: number | null; out: string }>((resolve) => {
    const c = spawn("npx", ["tsx", "scripts/run-tests.ts", ...args], {
      shell: process.platform === "win32",
      env: { ...process.env, GEMINI_BASE_URL: "http://127.0.0.1:8797", GEMINI_API_KEYS: "AIzaFAKE_RUNNER_KEY", GEMINI_MODEL: "fake-model", ...env },
    });
    let out = "";
    c.stdout.on("data", (d) => (out += d));
    c.stderr.on("data", (d) => (out += d));
    c.on("close", (code) => resolve({ code, out }));
  });
}

// RFC 4180 reader
function parseCsv(text: string): string[][] {
  const rows: string[][] = []; let row: string[] = []; let cell = ""; let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') q = false; else cell += ch; }
    else if (ch === '"') q = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; }
    else if (ch !== "\r") cell += ch;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  return rows;
}
const table = (dir: string) => { const rows = parseCsv(readFileSync(`${dir}/results.csv`, "utf8")); const head = rows[0]; return rows.slice(1).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]]))) as Record<string, string>[]; };

const samples = JSON.parse(readFileSync("tests/sample-ideas.json", "utf8"));
const ROOT = join(tmpdir(), "mentor-verify-runner");
rmSync(ROOT, { recursive: true, force: true });
mkdirSync(ROOT, { recursive: true });

try {
  /* ---------------- sample file ---------------- */
  check(samples.ideas.length === 10 && ["realistic", "borderline", "unrealistic"].map((c) => samples.ideas.filter((i: any) => i.category === c).length).join() === "6,2,2", "sample file: 10 ideas (6 realistic, 2 borderline, 2 unrealistic)");
  check(samples.ideas.every((i: any) => i.acceptable_verdicts.includes(i.expected_verdict) && Object.keys(i.profile.skills).length === 15), "sample file: every idea has an expected verdict among the acceptable ones and all 15 skills");
  check(samples.ideas.filter((i: any) => i.category === "unrealistic").every((i: any) => i.expected_verdict === "not_feasible" && i.acceptable_verdicts.length === 1), "sample file: unrealistic ideas must be rejected");

  /* ---------------- full run ---------------- */
  const full = `${ROOT}/full`;
  let r = await runScript([`--out=${full}`, "--delay=0"]);
  check(r.code === 1 && /SUMMARY/.test(r.out) && /Completed blueprints : 9\/10/.test(r.out), "full run: exit code 1 because one idea failed; summary printed (9/10 completed)");
  check(["results.csv", "results-detail.json", "results-readable.md", "results-summary.md"].every((f) => existsSync(`${full}/${f}`)), "full run: all four output files written");

  const head = readFileSync(`${full}/results.csv`, "utf8").split("\n")[0];
  check(head.startsWith("idea,expected_verdict,actual_verdict,json_valid,score,number_of_risks,errors,"), "csv: the required columns come first, in the required order");
  const rows = table(full);
  const byId = Object.fromEntries(rows.map((x) => [x.id, x]));
  check(rows.length === 10, "csv: one row per idea");
  check(samples.ideas.every((s: any) => byId[s.id].idea === s.idea), "csv: idea text survives quoting (commas and quotes) exactly");
  check(byId[9].actual_verdict === "not_feasible" && byId[9].verdict_match === "yes" && byId[10].actual_verdict === "not_feasible" && byId[10].verdict_match === "yes", "csv: both unrealistic ideas rejected and counted as matches");
  check(byId[1].actual_verdict === "feasible" && byId[1].score === "8" && byId[1].json_valid === "yes" && byId[1].number_of_risks === "6", "csv: a realistic idea (verdict, score, valid, 6 risks)");
  check(byId[4].actual_verdict === "feasible_with_changes" && byId[4].verdict_match === "yes", "csv: feasible_with_changes counted as acceptable where listed");
  check(byId[5].json_valid === "no" && /^scope:/.test(byId[5].errors) && byId[5].actual_verdict === "feasible" && byId[5].number_of_risks === "" && byId[5].checks_passed === "", "csv: the failing idea shows json_valid=no, the failing agent in errors, blanks after it");
  check(byId[2].agents_valid_first_try === "4/5" && byId[1].agents_valid_first_try === "5/5", "csv: first-try validity counts a rewritten agent answer (idea 2: 4/5) and a clean run (5/5)");
  check(rows.filter((x) => x.json_valid === "yes").every((x) => x.checks_passed === "8/8" && x.weeks_planned === "8"), "csv: all completed ideas pass the 8 automatic plan checks and plan 8 weeks");
  check(Number(byId[1].hours_planned) === 8 * 4.8 && Number(byId[1].seconds) >= 0, "csv: hours planned and seconds are filled in (idea 1: 8 weeks x 4.8 h)");

  const detail = JSON.parse(readFileSync(`${full}/results-detail.json`, "utf8"));
  check(detail.model === "fake-model" && detail.results.length === 10 && detail.results.find((x: any) => x.id === 1).agents.milestone.output.weeks.length === 8, "detail json: model name and full agent outputs saved");
  check(detail.results.find((x: any) => x.id === 2).agents.techstack.attempts === 2 && detail.results.find((x: any) => x.id === 2).agents.techstack.first_try_valid === false, "detail json: the rewritten attempt is recorded");
  const readable = readFileSync(`${full}/results-readable.md`, "utf8");
  check(readable.includes("## Idea 9 (unrealistic)") && readable.includes("Reduced scope: Build a much smaller version") && readable.includes("### Weekly plan") && readable.includes("PASS: plan has exactly 8 weeks") && readable.includes("**Errors:** scope:"), "readable report: sections, reduced scope, plan table, checks and the error");
  const summary = readFileSync(`${full}/results-summary.md`, "utf8");
  check(/Blueprints completed.*9 \/ 10 \(90%\)/.test(summary) && /Unrealistic ideas rejected \| 2 \/ 2/.test(summary) && /Feasibility verdict acceptable \| 9 \/ 10 \(90%\)/.test(summary) && /Agent answers valid on the first try \| 45 \/ 46/.test(summary), "summary: completion 90%, 2/2 rejected, 9/10 acceptable verdicts, 45/46 first-try valid");
  check(/\| realistic \| 6 \/ 6 \|/.test(summary) && /\| borderline \| 1 \/ 2 \|/.test(summary) && /\| unrealistic \| 2 \/ 2 \|/.test(summary), "summary: accuracy by category (borderline 1/2)");
  // The fake answers "feasible" for idea 8 (its pattern misses the wording), which is NOT in that idea's acceptable list
  check(byId[8].actual_verdict === "feasible" && byId[8].verdict_match === "no" && byId[7].verdict_match === "yes", "csv: a verdict outside the acceptable list is reported as verdict_match=no");

  /* ---------------- options ---------------- */
  const only = `${ROOT}/only`;
  r = await runScript(["--only=9,10", `--out=${only}`, "--delay=0"]);
  check(r.code === 0 && table(only).map((x) => x.id).join() === "9,10", "--only runs just the chosen ideas (exit code 0 when all complete)");
  const lim = `${ROOT}/limit`;
  r = await runScript(["--limit=1", `--out=${lim}`, "--delay=0"]);
  check(r.code === 0 && table(lim).length === 1 && table(lim)[0].id === "1", "--limit runs the first idea only");
  r = await runScript(["--bogus"]);
  check(r.code === 1 && /Unknown option: --bogus/.test(r.out), "unknown option is refused with a message");
  r = await runScript(["--only=999", `--out=${ROOT}/none`]);
  check(r.code === 1 && /No ideas selected/.test(r.out), "no matching ideas is reported");

  writeFileSync(`${ROOT}/bad.json`, JSON.stringify({ version: 1, duration_weeks: 8, ideas: [samples.ideas[0], { ...samples.ideas[1], id: 1 }] }));
  r = await runScript([`--samples=${ROOT}/bad.json`, `--out=${ROOT}/bad`]);
  check(r.code === 1 && /duplicate idea id 1/.test(r.out), "a broken sample file is rejected with a clear message (duplicate id)");
  writeFileSync(`${ROOT}/bad2.json`, JSON.stringify({ version: 1, duration_weeks: 8, ideas: [{ ...samples.ideas[0], expected_verdict: "not_feasible" }] }));
  r = await runScript([`--samples=${ROOT}/bad2.json`, `--out=${ROOT}/bad2`]);
  check(r.code === 1 && /expected_verdict must be one of acceptable_verdicts/.test(r.out), "expected verdict outside the acceptable list is rejected");
  r = await runScript([`--out=${ROOT}/nokey`], { GEMINI_API_KEYS: "" });
  check(r.code === 1 && /No Gemini API key found/.test(r.out), "missing API key is explained before anything runs");

  /* ---------------- quota stop and resume ---------------- */
  const qdir = `${ROOT}/quota`;
  requests = 0; feasRequests.length = 0; techRejectedOnce = new Set();
  quotaAfter = 8; // idea 1 uses 5 calls; idea 2 runs out during its third agent
  r = await runScript(["--only=1,2,3", `--out=${qdir}`, "--delay=0"]);
  check(r.code === 2 && /STOPPED/.test(r.out) && /--resume/.test(r.out), "quota exhausted: the run stops cleanly with exit code 2 and tells you to use --resume");
  let t = table(qdir);
  check(t.length === 2 && t[0].json_valid === "yes" && t[1].json_valid === "no" && /techstack:|scope:/.test(t[1].errors), "partial results saved: idea 1 complete, idea 2 marked failed, idea 3 not started");
  check(feasRequests.filter((x) => x.includes("study planner")).length === 1, "idea 1 was asked only once so far");

  quotaAfter = null;
  const feasBefore = feasRequests.length;
  r = await runScript(["--only=1,2,3", `--out=${qdir}`, "--delay=0", "--resume"]);
  t = table(qdir);
  check(r.code === 0 && /Resuming: 1 idea\(s\) already complete/.test(r.out) && t.length === 3 && t.every((x) => x.json_valid === "yes"), "--resume finishes the remaining ideas (3 complete rows, exit code 0)");
  check(feasRequests.slice(feasBefore).every((x) => !x.includes("study planner")) && feasRequests.length - feasBefore === 2, "--resume did not repeat the idea that was already complete");
} catch (e) {
  failures++;
  console.log("FAIL unexpected error:", e);
} finally {
  gem.close();
  console.log(failures === 0 ? "\nALL RUNNER CHECKS PASSED" : `\n${failures} RUNNER CHECK(S) FAILED`);
  process.exit(failures === 0 ? 0 : 1);
}
