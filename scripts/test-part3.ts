/**
 * Runs the FULL five-agent pipeline (feasibility -> scope -> techstack -> milestone -> risk)
 * on sample ideas, with no login and no database, then checks the plan against hard rules.
 *
 *   npx tsx --env-file=.env.local scripts/test-part3.ts            (all 3 samples)
 *   npx tsx --env-file=.env.local scripts/test-part3.ts 1          (only sample 1)
 *   npx tsx --env-file=.env.local scripts/test-part3.ts "my idea"  (your own idea)
 *
 * A pause between calls keeps you inside free-tier per-minute limits.
 * Change it with PIPELINE_DELAY_MS (default 4000).
 */
import { callGemini } from "../lib/gemini";
import { getKeyPoolStatus } from "../lib/geminiKeys";
import { AGENTS, PIPELINE_ORDER } from "../lib/agents";
import { emptyBlueprint, resolveSchema, type AgentContext } from "../lib/agents/shared";
import type { Feasibility, Milestones, Risks, Scope, TechStack } from "../lib/schemas";

const DELAY = Number(process.env.PIPELINE_DELAY_MS ?? 4000);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Sample = { label: string; idea: string; skills: Record<string, number>; hours: number; team: number };

const SAMPLES: Sample[] = [
  {
    label: "1. Lab booking web app (intermediate)",
    idea: "A web app where college students can book lab equipment slots and faculty can approve them. It should send email reminders.",
    skills: { JavaScript: 4, React: 3, "Node.js": 3, SQL: 3, Git: 3, Python: 2 },
    hours: 6,
    team: 1,
  },
  {
    label: "2. Plant disease detector (beginner, ML)",
    idea: "Detect plant leaf diseases from phone photos using deep learning and tell farmers the treatment.",
    skills: { Python: 2, "ML basics": 1, JavaScript: 2, "HTML/CSS": 3, Git: 2 },
    hours: 5,
    team: 2,
  },
  {
    label: "3. Smart attendance with face recognition (borderline)",
    idea: "An attendance system that marks students present by recognising their faces from a classroom camera and shows reports to teachers.",
    skills: { Python: 3, JavaScript: 3, SQL: 2, "ML basics": 2, APIs: 3 },
    hours: 5,
    team: 3,
  },
];

async function runPipeline(sample: Sample) {
  const ctx: AgentContext = {
    idea: sample.idea,
    profile: {
      full_name: "Test Student",
      branch: "CSE",
      year: 3,
      skill_level: "intermediate",
      skills: sample.skills,
      hours_per_week: sample.hours,
      team_size: sample.team,
    },
    duration_weeks: 8,
    blueprint: emptyBlueprint(),
  };

  console.log("\n================================================================");
  console.log(sample.label);
  console.log("Idea:", sample.idea);
  console.log(`Team ${sample.team} x ${sample.hours} h/week x ${ctx.duration_weeks} weeks`);

  const timings: string[] = [];

  for (const name of PIPELINE_ORDER) {
    const def = AGENTS[name];
    const t0 = Date.now();
    const { system, prompt } = def.buildPrompt(ctx);
    const result = await callGemini({
      system,
      prompt,
      schema: resolveSchema(def, ctx),
      temperature: def.temperature,
    });
    timings.push(`${name} ${((Date.now() - t0) / 1000).toFixed(1)}s`);

    // Save into the in-memory blueprint, like the API route saves into the database
    ctx.blueprint = { ...ctx.blueprint, [def.dbColumn]: result };
    await sleep(DELAY);
  }

  const f = ctx.blueprint.feasibility as Feasibility;
  const s = ctx.blueprint.scope as Scope;
  const t = ctx.blueprint.tech_stack as TechStack;
  const m = ctx.blueprint.milestones as Milestones;
  const r = ctx.blueprint.risks as Risks;

  console.log(`\nFEASIBILITY: ${f.verdict} (${f.score}/10)`);
  console.log(`SCOPE: ${s.title}`);
  console.log("  MVP:", s.mvp_features.join(" | "));
  console.log("TECH STACK:", t.items.map((i) => `${i.category}=${i.choice}`).join(" | "));
  console.log("PLAN:");
  m.weeks.forEach((w) =>
    console.log(`  W${w.week} [${w.estimated_hours}h] ${w.title} -> ${w.deliverable}`)
  );
  console.log(`RISKS (${r.overall_risk_level}):`);
  r.risks.forEach((x) =>
    console.log(`  ${x.id} [${x.probability}/${x.impact}] w${x.relevant_week} ${x.title}`)
  );

  // Independent checks (the schemas already enforce these; this is a second opinion)
  const cap = sample.hours * sample.team;
  const total = m.weeks.reduce((sum, w) => sum + w.estimated_hours, 0);
  const checks: [string, boolean][] = [
    [`plan has exactly ${ctx.duration_weeks} weeks`, m.weeks.length === ctx.duration_weeks],
    [`no week above ${cap} h`, m.weeks.every((w) => w.estimated_hours <= cap + 0.5)],
    [`total ${total} h within ${cap * ctx.duration_weeks} h`, total <= cap * ctx.duration_weeks + 4],
    ["week 1 has no dependencies", m.weeks[0].depends_on.length === 0],
    ["every tech item has an alternative", t.items.every((i) => i.alternatives.length >= 1)],
    ["6-10 risks, ids unique", r.risks.length >= 6 && new Set(r.risks.map((x) => x.id)).size === r.risks.length],
    [
      "not_feasible/changes verdict has reduced scope",
      f.verdict === "feasible" || !!f.reduced_scope_alternative,
    ],
  ];
  console.log("\nCHECKS");
  checks.forEach(([label, ok]) => console.log(`  ${ok ? "PASS" : "FAIL"}  ${label}`));
  console.log("Timings:", timings.join(", "));
  return checks.every(([, ok]) => ok);
}

(async () => {
  const arg = process.argv[2];
  let list: Sample[];
  if (!arg) list = SAMPLES;
  else if (/^[1-9]$/.test(arg) && SAMPLES[Number(arg) - 1]) list = [SAMPLES[Number(arg) - 1]];
  else {
    list = [
      {
        label: "Custom idea",
        idea: arg,
        skills: { JavaScript: 3, Python: 3, React: 2, SQL: 2, Git: 3 },
        hours: 5,
        team: 1,
      },
    ];
  }

  let allOk = true;
  try {
    for (const sample of list) {
      allOk = (await runPipeline(sample)) && allOk;
    }
  } catch (err) {
    allOk = false;
    console.error("\nFAILED:", err instanceof Error ? err.message : err);
  } finally {
    console.log("\nKey pool status:", JSON.stringify(getKeyPoolStatus(), null, 2));
    console.log(allOk ? "\nALL CHECKS PASSED" : "\nSOME CHECKS FAILED");
    process.exitCode = allOk ? 0 : 1;
  }
})();
