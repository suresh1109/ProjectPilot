import { z } from "zod";
import { AGENTS, PIPELINE_ORDER } from "./agents";
import { emptyBlueprint, resolveSchema, type AgentContext } from "./agents/shared";
import { callGemini } from "./gemini";
import { GeminiKeysExhaustedError } from "./geminiKeys";
import { computeSkillLevel } from "./skills";
import type { AgentName, Feasibility, Milestones, Risks, Scope, TechStack } from "./schemas";

/**
 * The evaluation harness behind scripts/run-tests.ts (and your report).
 * Runs the five agents on sample ideas with no login and no database, checks every plan against
 * hard rules, and produces the CSV, a readable report and a summary.
 */

/* ------------------------------------------------------------------ */
/* Sample file                                                         */
/* ------------------------------------------------------------------ */

const Verdict = z.enum(["feasible", "feasible_with_changes", "not_feasible"]);
export type VerdictName = z.infer<typeof Verdict>;

export const SampleIdeaSchema = z
  .object({
    id: z.number().int().positive(),
    category: z.enum(["realistic", "borderline", "unrealistic"]),
    idea: z.string().min(20),
    expected_verdict: Verdict,
    /** Verdicts that count as a correct answer (LLMs may reasonably differ on borderline cases). */
    acceptable_verdicts: z.array(Verdict).min(1),
    profile: z.object({
      branch: z.string().nullable().optional(),
      year: z.number().int().nullable().optional(),
      skills: z.record(z.string(), z.number().min(1).max(5)),
      hours_per_week: z.number().int().min(1).max(80),
      team_size: z.number().int().min(1).max(10),
    }),
    duration_weeks: z.number().int().min(1).max(52).optional(),
    notes: z.string().optional(),
  })
  .refine((v) => v.acceptable_verdicts.includes(v.expected_verdict), {
    message: "expected_verdict must be one of acceptable_verdicts",
    path: ["expected_verdict"],
  });
export type SampleIdea = z.infer<typeof SampleIdeaSchema>;

export const SampleFileSchema = z
  .object({
    version: z.number().int(),
    duration_weeks: z.number().int().min(1).max(52),
    ideas: z.array(SampleIdeaSchema).min(1),
  })
  .superRefine((v, c) => {
    const seen = new Set<number>();
    v.ideas.forEach((idea, i) => {
      if (seen.has(idea.id)) {
        c.addIssue({ code: "custom", path: ["ideas", i, "id"], message: `duplicate idea id ${idea.id}` });
      }
      seen.add(idea.id);
    });
  });
export type SampleFile = z.infer<typeof SampleFileSchema>;

/* ------------------------------------------------------------------ */
/* Results                                                             */
/* ------------------------------------------------------------------ */

export type AgentRun = {
  output: unknown;
  /** how many answers were needed (2 = the first one was rejected and rewritten) */
  attempts: number;
  first_try_valid: boolean;
  seconds: number;
};

export type Check = { label: string; pass: boolean };

export type IdeaResult = {
  id: number;
  category: SampleIdea["category"];
  idea: string;
  expected_verdict: VerdictName;
  acceptable_verdicts: VerdictName[];
  profile: { skill_level: string; hours_per_week: number; team_size: number; duration_weeks: number };
  status: "complete" | "failed";
  agents: Partial<Record<AgentName, AgentRun>>;
  failed_agent?: AgentName;
  errors: string[];
  checks: Check[];
};

/** Thrown when every API key is out of quota: the run should stop and be resumed later. */
export class RunAborted extends Error {
  constructor(public readonly partial: IdeaResult, public readonly reason: string) {
    super(reason);
    this.name = "RunAborted";
  }
}

const round1 = (n: number) => Math.round(n * 10) / 10;
const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/* ------------------------------------------------------------------ */
/* Run one idea through the five agents                                */
/* ------------------------------------------------------------------ */

export async function evaluateIdea(
  sample: SampleIdea,
  opts: {
    defaultDuration: number;
    /** pause between AI calls, to stay inside free-tier per-minute limits */
    delayMs?: number;
    callFn?: typeof callGemini;
    sleepFn?: (ms: number) => Promise<void>;
    onStep?: (e: { agent: AgentName; seconds: number; attempts: number; firstTryValid: boolean }) => void;
  }
): Promise<IdeaResult> {
  const call = opts.callFn ?? callGemini;
  const sleep = opts.sleepFn ?? defaultSleep;
  const delay = opts.delayMs ?? 6000;
  const duration = sample.duration_weeks ?? opts.defaultDuration;
  const p = sample.profile;
  const skillLevel = computeSkillLevel(p.skills);

  const ctx: AgentContext = {
    idea: sample.idea,
    profile: {
      full_name: "Test Student",
      branch: p.branch ?? null,
      year: p.year ?? null,
      skill_level: skillLevel,
      skills: p.skills,
      hours_per_week: p.hours_per_week,
      team_size: p.team_size,
    },
    duration_weeks: duration,
    blueprint: emptyBlueprint(),
  };

  const result: IdeaResult = {
    id: sample.id,
    category: sample.category,
    idea: sample.idea,
    expected_verdict: sample.expected_verdict,
    acceptable_verdicts: sample.acceptable_verdicts,
    profile: { skill_level: skillLevel, hours_per_week: p.hours_per_week, team_size: p.team_size, duration_weeks: duration },
    status: "complete",
    agents: {},
    errors: [],
    checks: [],
  };

  for (let i = 0; i < PIPELINE_ORDER.length; i++) {
    const name = PIPELINE_ORDER[i];
    const def = AGENTS[name];
    const started = Date.now();
    let attempts = 0;
    let firstTryValid = false;

    try {
      const { system, prompt } = def.buildPrompt(ctx);
      const output = await call({
        system,
        prompt,
        schema: resolveSchema(def, ctx),
        temperature: def.temperature,
        onAttempt: (a) => {
          attempts = a.attempt;
          if (a.attempt === 1) firstTryValid = a.valid;
        },
      });

      const seconds = round1((Date.now() - started) / 1000);
      result.agents[name] = { output, attempts, first_try_valid: firstTryValid, seconds };
      ctx.blueprint = { ...ctx.blueprint, [def.dbColumn]: output };
      opts.onStep?.({ agent: name, seconds, attempts, firstTryValid });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      result.status = "failed";
      result.failed_agent = name;
      result.errors.push(`${name}: ${message}`);
      if (err instanceof GeminiKeysExhaustedError) throw new RunAborted(result, message);
      break; // later agents depend on this one
    }

    if (i < PIPELINE_ORDER.length - 1) await sleep(delay);
  }

  if (result.status === "complete") result.checks = runChecks(result);
  return result;
}

/* ------------------------------------------------------------------ */
/* Independent checks (a second opinion next to the schemas)            */
/* ------------------------------------------------------------------ */

export function runChecks(r: IdeaResult): Check[] {
  const f = r.agents.feasibility?.output as Feasibility | undefined;
  const s = r.agents.scope?.output as Scope | undefined;
  const t = r.agents.techstack?.output as TechStack | undefined;
  const m = r.agents.milestone?.output as Milestones | undefined;
  const k = r.agents.risk?.output as Risks | undefined;
  if (!f || !s || !t || !m || !k) return [];

  const cap = r.profile.hours_per_week * r.profile.team_size;
  const n = r.profile.duration_weeks;
  const last = m.weeks[m.weeks.length - 1];
  const lastText = last ? `${last.title} ${last.tasks.join(" ")} ${last.deliverable}`.toLowerCase() : "";

  return [
    { label: `plan has exactly ${n} weeks`, pass: m.weeks.length === n && m.total_weeks === n },
    { label: `no week above the weekly capacity (${cap} h)`, pass: m.weeks.every((w) => w.estimated_hours <= cap + 0.5) },
    {
      label: "week 1 has no dependencies and every dependency points to an earlier week",
      pass: m.weeks.length > 0 && m.weeks[0].depends_on.length === 0 && m.weeks.every((w) => w.depends_on.every((d) => d >= 1 && d < w.week)),
    },
    { label: "final week covers testing, documentation or the demo", pass: /(test|document|report|demo|presentation)/.test(lastText) },
    { label: "every technology has at least one rejected alternative", pass: t.items.length > 0 && t.items.every((i) => i.alternatives.length >= 1) },
    { label: "scope has 3 to 7 MVP features", pass: s.mvp_features.length >= 3 && s.mvp_features.length <= 7 },
    { label: "6 to 10 risks with unique ids", pass: k.risks.length >= 6 && k.risks.length <= 10 && new Set(k.risks.map((x) => x.id)).size === k.risks.length },
    {
      label: "a reduced scope is given when the verdict is not 'feasible'",
      pass: f.verdict === "feasible" || !!f.reduced_scope_alternative?.trim(),
    },
  ];
}

/* ------------------------------------------------------------------ */
/* CSV                                                                 */
/* ------------------------------------------------------------------ */

export const CSV_COLUMNS = [
  "idea",
  "expected_verdict",
  "actual_verdict",
  "json_valid",
  "score",
  "number_of_risks",
  "errors",
  // extra columns
  "id",
  "category",
  "verdict_match",
  "agents_valid_first_try",
  "checks_passed",
  "weeks_planned",
  "hours_planned",
  "seconds",
] as const;

export function csvEscape(value: unknown): string {
  const s = value === null || value === undefined ? "" : String(value);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(results: IdeaResult[]): string {
  const lines = [CSV_COLUMNS.join(",")];

  for (const r of results) {
    const f = r.agents.feasibility?.output as Feasibility | undefined;
    const m = r.agents.milestone?.output as Milestones | undefined;
    const k = r.agents.risk?.output as Risks | undefined;
    const ran = Object.values(r.agents);
    const firstTry = ran.filter((a) => a?.first_try_valid).length;
    const seconds = round1(ran.reduce((sum, a) => sum + (a?.seconds ?? 0), 0));
    const passed = r.checks.filter((c) => c.pass).length;

    const row: Record<(typeof CSV_COLUMNS)[number], unknown> = {
      idea: r.idea,
      expected_verdict: r.expected_verdict,
      actual_verdict: f?.verdict ?? "",
      json_valid: r.status === "complete" ? "yes" : "no",
      score: f?.score ?? "",
      number_of_risks: k?.risks.length ?? "",
      errors: r.errors.join(" | "),
      id: r.id,
      category: r.category,
      verdict_match: f ? (r.acceptable_verdicts.includes(f.verdict) ? "yes" : "no") : "",
      agents_valid_first_try: ran.length ? `${firstTry}/${ran.length}` : "",
      checks_passed: r.checks.length ? `${passed}/${r.checks.length}` : "",
      weeks_planned: m?.weeks.length ?? "",
      hours_planned: m ? m.weeks.reduce((sum, w) => sum + w.estimated_hours, 0) : "",
      seconds: ran.length ? seconds : "",
    };
    lines.push(CSV_COLUMNS.map((c) => csvEscape(row[c])).join(","));
  }
  return lines.join("\n") + "\n";
}

/* ------------------------------------------------------------------ */
/* Summary                                                             */
/* ------------------------------------------------------------------ */

export type Summary = {
  total: number;
  completed: number;
  failed: number;
  /** ideas whose verdict is one of the acceptable ones, out of ideas that got a verdict */
  verdictMatches: number;
  verdictChecked: number;
  byCategory: Record<string, { total: number; matched: number }>;
  unrealisticRejected: { rejected: number; total: number };
  agentsRun: number;
  agentsFirstTryValid: number;
  checksPassed: number;
  checksTotal: number;
  avgSecondsPerIdea: number;
};

export function summarize(results: IdeaResult[]): Summary {
  const byCategory: Summary["byCategory"] = {};
  let verdictMatches = 0;
  let verdictChecked = 0;
  let agentsRun = 0;
  let agentsFirstTryValid = 0;
  let checksPassed = 0;
  let checksTotal = 0;
  let seconds = 0;
  let timed = 0;
  let rejected = 0;
  let unrealistic = 0;

  for (const r of results) {
    const f = r.agents.feasibility?.output as Feasibility | undefined;
    const cat = (byCategory[r.category] ??= { total: 0, matched: 0 });
    cat.total += 1;

    if (f) {
      verdictChecked += 1;
      if (r.acceptable_verdicts.includes(f.verdict)) {
        verdictMatches += 1;
        cat.matched += 1;
      }
    }
    if (r.category === "unrealistic") {
      unrealistic += 1;
      if (f?.verdict === "not_feasible") rejected += 1;
    }

    const runs = Object.values(r.agents);
    agentsRun += runs.length;
    agentsFirstTryValid += runs.filter((a) => a?.first_try_valid).length;
    checksTotal += r.checks.length;
    checksPassed += r.checks.filter((c) => c.pass).length;
    if (runs.length) {
      timed += 1;
      seconds += runs.reduce((sum, a) => sum + (a?.seconds ?? 0), 0);
    }
  }

  return {
    total: results.length,
    completed: results.filter((r) => r.status === "complete").length,
    failed: results.filter((r) => r.status === "failed").length,
    verdictMatches,
    verdictChecked,
    byCategory,
    unrealisticRejected: { rejected, total: unrealistic },
    agentsRun,
    agentsFirstTryValid,
    checksPassed,
    checksTotal,
    avgSecondsPerIdea: timed ? round1(seconds / timed) : 0,
  };
}

const pct = (a: number, b: number) => (b === 0 ? "n/a" : `${Math.round((a / b) * 100)}%`);

export function renderSummaryMd(s: Summary, meta: { generatedAt: string; model: string; durationWeeks: number }): string {
  const cats = Object.entries(s.byCategory)
    .map(([name, c]) => `| ${name} | ${c.matched} / ${c.total} | ${pct(c.matched, c.total)} |`)
    .join("\n");

  return `# Pipeline evaluation summary

Generated: ${meta.generatedAt}  
Model: ${meta.model}  
Project duration used: ${meta.durationWeeks} weeks

| Measure | Result |
| --- | --- |
| Ideas run | ${s.total} |
| Blueprints completed (all 5 agents returned valid JSON) | ${s.completed} / ${s.total} (${pct(s.completed, s.total)}) |
| Blueprints that failed | ${s.failed} |
| Feasibility verdict acceptable | ${s.verdictMatches} / ${s.verdictChecked} (${pct(s.verdictMatches, s.verdictChecked)}) |
| Unrealistic ideas rejected | ${s.unrealisticRejected.rejected} / ${s.unrealisticRejected.total} |
| Agent answers valid on the first try | ${s.agentsFirstTryValid} / ${s.agentsRun} (${pct(s.agentsFirstTryValid, s.agentsRun)}) |
| Automatic plan checks passed | ${s.checksPassed} / ${s.checksTotal} (${pct(s.checksPassed, s.checksTotal)}) |
| Average AI time per idea | ${s.avgSecondsPerIdea} s (excluding the pauses between calls) |

## Verdict accuracy by category

| Category | Acceptable | Share |
| --- | --- | --- |
${cats}

"Acceptable" means the verdict is one of the \`acceptable_verdicts\` listed for that idea in \`tests/sample-ideas.json\`.
The automatic checks are listed per idea in \`results-readable.md\`. They do not replace the manual rubric in \`tests/evaluation-rubric.md\`.
`;
}

/* ------------------------------------------------------------------ */
/* Readable report (for manual scoring with the rubric)                */
/* ------------------------------------------------------------------ */

const cell = (t: unknown) => String(t ?? "").replace(/\|/g, "\\|").replace(/\s*\n\s*/g, " ");

export function renderReadable(results: IdeaResult[]): string {
  const out: string[] = ["# Pipeline outputs, readable (use with tests/evaluation-rubric.md)", ""];

  for (const r of results) {
    const f = r.agents.feasibility?.output as Feasibility | undefined;
    const s = r.agents.scope?.output as Scope | undefined;
    const t = r.agents.techstack?.output as TechStack | undefined;
    const m = r.agents.milestone?.output as Milestones | undefined;
    const k = r.agents.risk?.output as Risks | undefined;

    out.push(`## Idea ${r.id} (${r.category}): ${r.idea.length > 80 ? `${r.idea.slice(0, 80)}...` : r.idea}`, "");
    out.push(`**Idea:** ${r.idea}`, "");
    out.push(
      `**Profile:** ${r.profile.skill_level} level, ${r.profile.hours_per_week} h/week, team of ${r.profile.team_size}, ${r.profile.duration_weeks} weeks`,
      ""
    );
    out.push(
      `**Expected verdict:** ${r.expected_verdict} (acceptable: ${r.acceptable_verdicts.join(", ")})  `,
      `**Actual verdict:** ${f ? `${f.verdict}, score ${f.score}/10` : "none"}`,
      ""
    );

    if (r.errors.length) out.push(`**Errors:** ${r.errors.join(" | ")}`, "");

    if (f) {
      out.push("### Feasibility", "");
      out.push("| Dimension | Score | Justification |", "| --- | --- | --- |");
      for (const [key, item] of Object.entries(f.rubric)) out.push(`| ${key.replace(/_/g, " ")} | ${item.score}/5 | ${cell(item.justification)} |`);
      out.push("");
      if (f.concerns.length) out.push("Concerns:", ...f.concerns.map((c) => `- ${c.issue} (evidence: ${c.evidence})`), "");
      if (f.recommended_adjustments.length) out.push("Adjustments:", ...f.recommended_adjustments.map((a) => `- ${a}`), "");
      if (f.reduced_scope_alternative) out.push(`Reduced scope: ${f.reduced_scope_alternative}`, "");
    }

    if (s) {
      out.push("### Scope", "", `**${s.title}**`, "", s.problem_statement, "");
      out.push("MVP features:", ...s.mvp_features.map((x) => `- ${x}`), "");
      out.push("Stretch features:", ...s.stretch_features.map((x) => `- ${x}`), "");
      out.push("Out of scope:", ...s.out_of_scope.map((x) => `- ${x}`), "");
    }

    if (t) {
      out.push("### Technology stack", "", "| Category | Choice | Reasoning |", "| --- | --- | --- |");
      for (const i of t.items) out.push(`| ${cell(i.category)} | ${cell(i.choice)} | ${cell(i.reasoning)} |`);
      out.push("");
    }

    if (m) {
      out.push("### Weekly plan", "", "| Week | Hours | Title | Deliverable |", "| --- | --- | --- | --- |");
      for (const w of m.weeks) out.push(`| ${w.week} | ${w.estimated_hours} | ${cell(w.title)} | ${cell(w.deliverable)} |`);
      out.push("");
    }

    if (k) {
      out.push(`### Risks (overall ${k.overall_risk_level})`, "", "| Id | Risk | Probability | Impact | Week | Mitigation |", "| --- | --- | --- | --- | --- | --- |");
      for (const x of k.risks) out.push(`| ${x.id} | ${cell(x.title)} | ${x.probability} | ${x.impact} | ${x.relevant_week} | ${cell(x.mitigation)} |`);
      out.push("");
    }

    if (r.checks.length) {
      out.push("### Automatic checks", "", ...r.checks.map((c) => `- ${c.pass ? "PASS" : "FAIL"}: ${c.label}`), "");
    }
    out.push("---", "");
  }
  return out.join("\n");
}
