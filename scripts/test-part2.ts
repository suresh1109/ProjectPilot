/**
 * Runs the Feasibility and Scope agents directly (no login, no database).
 *
 *   npx tsx --env-file=.env.local scripts/test-part2.ts
 *   npx tsx --env-file=.env.local scripts/test-part2.ts "your own idea text here"
 *
 * Requires Node 20.6+ (for --env-file) and your Gemini keys in .env.local.
 */
import { callGemini } from "../lib/gemini";
import { getKeyPoolStatus } from "../lib/geminiKeys";
import { feasibilityAgent } from "../lib/agents/feasibility";
import { scopeAgent } from "../lib/agents/scope";
import { emptyBlueprint, type AgentContext } from "../lib/agents/shared";
import type { Feasibility, Scope } from "../lib/schemas";

const SAMPLES: { label: string; idea: string; skills: Record<string, number>; hours: number }[] = [
  {
    label: "Realistic (intermediate web student)",
    idea: "A web app where college students can book lab equipment slots and faculty can approve them. It should send email reminders.",
    skills: { JavaScript: 4, React: 3, "Node.js": 3, SQL: 3, Git: 3, Python: 2 },
    hours: 6,
  },
  {
    label: "Needs changes (beginner, ML idea)",
    idea: "Detect plant leaf diseases from phone photos using deep learning and tell farmers the treatment.",
    skills: { Python: 2, "ML basics": 1, JavaScript: 2, HTML_CSS: 3 },
    hours: 5,
  },
  {
    label: "Unrealistic (should be rejected)",
    idea: "Build a fully autonomous self-driving car that can drive on city roads.",
    skills: { Python: 2, "IoT/hardware": 1, JavaScript: 2 },
    hours: 5,
  },
];

async function run(label: string, idea: string, skills: Record<string, number>, hours: number) {
  const base: AgentContext = {
    idea,
    profile: {
      full_name: "Test Student",
      branch: "CSE",
      year: 3,
      skill_level: "intermediate",
      skills,
      hours_per_week: hours,
      team_size: 1,
    },
    duration_weeks: 8,
    blueprint: emptyBlueprint(),
  };

  console.log("\n==============================================");
  console.log(label);
  console.log("Idea:", idea);

  const f = feasibilityAgent.buildPrompt(base);
  const feasibility = (await callGemini({
    ...f,
    schema: feasibilityAgent.schema,
    temperature: feasibilityAgent.temperature,
  })) as Feasibility;
  console.log(`\nFEASIBILITY: ${feasibility.verdict} (score ${feasibility.score}/10)`);
  feasibility.concerns.forEach((c) => console.log(` - concern: ${c.issue} | evidence: ${c.evidence}`));
  if (feasibility.reduced_scope_alternative) {
    console.log(" - reduced scope:", feasibility.reduced_scope_alternative);
  }

  const s = scopeAgent.buildPrompt({
    ...base,
    blueprint: { ...emptyBlueprint(), feasibility },
  });
  const scope = (await callGemini({
    ...s,
    schema: scopeAgent.schema,
    temperature: scopeAgent.temperature,
  })) as Scope;
  console.log(`\nSCOPE: ${scope.title}`);
  console.log(" MVP:", scope.mvp_features.join(" | "));
  console.log(" Out of scope:", scope.out_of_scope.join(" | "));
}

(async () => {
  const custom = process.argv[2];
  try {
    if (custom) {
      await run("Custom idea", custom, { JavaScript: 3, Python: 3, React: 2, SQL: 2 }, 5);
    } else {
      for (const s of SAMPLES) {
        await run(s.label, s.idea, s.skills, s.hours);
      }
    }
  } catch (err) {
    console.error("\nFAILED:", err instanceof Error ? err.message : err);
    process.exitCode = 1;
  } finally {
    console.log("\nKey pool status:", JSON.stringify(getKeyPoolStatus(), null, 2));
  }
})();
