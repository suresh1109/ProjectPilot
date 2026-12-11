import { milestoneSchemaFor } from "../../lib/agents/milestone";
import { riskSchemaFor } from "../../lib/agents/risk";
import { TechStackAgentSchema, buildTechStackPrompt } from "../../lib/agents/techstack";
import { buildMilestonePrompt } from "../../lib/agents/milestone";
import { buildRiskPrompt } from "../../lib/agents/risk";
import { AGENTS, PIPELINE_ORDER } from "../../lib/agents";
import { emptyBlueprint, type AgentContext } from "../../lib/agents/shared";

const base: AgentContext = {
  idea: "Lab booking app", duration_weeks: 8, blueprint: emptyBlueprint(),
  profile: { full_name: "T", branch: "CSE", year: 3, skill_level: "intermediate", skills: { React: 4, Python: 2 }, hours_per_week: 6, team_size: 1 },
};
const weeks = (n: number, hours = 5) => Array.from({ length: n }, (_, i) => ({
  week: i + 1, title: i === n - 1 ? "Final testing, report and demo" : `Week ${i + 1}`,
  tasks: ["Build thing A", "Write test B", i === n - 1 ? "Prepare demo and documentation" : "Review"],
  deliverable: i === n - 1 ? "Final report and demo" : "Working slice", estimated_hours: hours, depends_on: i === 0 ? [] : [i],
}));
const ok = (b: boolean) => (b ? "PASS" : "FAIL");
const msgs = (r: any) => r.success ? [] : r.error.issues.map((x: any) => x.message);

// Milestones
const ms = milestoneSchemaFor(base);
console.log(ok(ms.safeParse({ total_weeks: 8, weeks: weeks(8) }).success), "milestone valid 8 weeks accepted");
console.log(ok(!ms.safeParse({ total_weeks: 7, weeks: weeks(7) }).success), "milestone 7 weeks rejected:", msgs(ms.safeParse({ total_weeks: 7, weeks: weeks(7) }))[0]);
console.log(ok(!ms.safeParse({ total_weeks: 8, weeks: weeks(8, 9) }).success), "milestone 9h/week over cap 6 rejected");
const badDep = weeks(8); badDep[2].depends_on = [5];
console.log(ok(!ms.safeParse({ total_weeks: 8, weeks: badDep }).success), "milestone forward dependency rejected");
const noDemo = weeks(8); noDemo[7] = { ...noDemo[7], title: "More coding", tasks: ["Add feature", "Add another feature"], deliverable: "More features" };
console.log(ok(!ms.safeParse({ total_weeks: 8, weeks: noDemo }).success), "milestone final week without test/docs/demo rejected");
console.log(ok(!ms.safeParse({ total_weeks: 8, weeks: weeks(8, 1) }).success), "milestone far-too-few total hours rejected");

// Risks
const risk = (i: number, cat: string, p: any = "medium", im: any = "medium", wk = 3) => ({ id: `R${i}`, title: `Risk ${i}`, category: cat, probability: p, impact: im, mitigation: "Do a concrete action by week two.", early_warning_signs: "Task still open on Friday", relevant_week: wk });
const cats = ["technical", "skill_gap", "schedule", "scope", "resource", "dependency"];
const rs = riskSchemaFor(base);
const six = cats.map((c, i) => risk(i + 1, c));
console.log(ok(rs.safeParse({ overall_risk_level: "medium", risks: six }).success), "risk valid register accepted");
console.log(ok(!rs.safeParse({ overall_risk_level: "medium", risks: six.slice(0, 4) }).success), "risk only 4 risks rejected");
console.log(ok(!rs.safeParse({ overall_risk_level: "medium", risks: [...six.slice(0, 5), { ...six[5], id: "R1" }] }).success), "risk duplicate id rejected");
console.log(ok(!rs.safeParse({ overall_risk_level: "low", risks: [risk(1, "technical", "high", "high"), ...six.slice(1)] }).success), "risk low overall with high/high rejected");
console.log(ok(!rs.safeParse({ overall_risk_level: "medium", risks: [risk(1, "technical", "medium", "medium", 12), ...six.slice(1)] }).success), "risk week beyond duration rejected");

// Tech stack
const item = (c: string) => ({ category: c, choice: "Something specific", reasoning: "Fits the MVP booking feature and React 4/5.", alternatives: [{ name: "Alt", reason_rejected: "Student rated it 2/5." }] });
console.log(ok(TechStackAgentSchema.safeParse({ items: ["Frontend", "Backend", "Database", "Hosting"].map(item), summary: "ok" }).success), "techstack valid accepted");
console.log(ok(!TechStackAgentSchema.safeParse({ items: [item("Frontend"), item("Frontend"), item("Database"), item("Hosting")], summary: "ok" }).success), "techstack duplicate category rejected");
console.log(ok(!TechStackAgentSchema.safeParse({ items: [{ ...item("Frontend"), alternatives: [] }, item("Backend"), item("Database"), item("Hosting")], summary: "ok" }).success), "techstack item without alternatives rejected");

// Prompts incl. replan path
const full: AgentContext = { ...base, blueprint: { feasibility: { score: 7, verdict: "feasible", rubric: {} as any, strengths: [], concerns: [{ issue: "x", evidence: "y" }], recommended_adjustments: ["Keep email optional"], reduced_scope_alternative: null },
  scope: { title: "Lab Booking", problem_statement: "p", objectives: ["o"], in_scope: ["i"], out_of_scope: ["x"], deliverables: ["d"], mvp_features: ["Book slot"], stretch_features: ["Email"] },
  tech_stack: { items: [{ category: "Frontend", choice: "React", reasoning: "r", alternatives: [] }], summary: "s" },
  milestones: { total_weeks: 8, weeks: weeks(8) } as any, risks: null } };
console.log(ok(buildTechStackPrompt(full).prompt.includes("Weak skills")), "techstack prompt built");
const first = buildMilestonePrompt({ ...full, blueprint: { ...full.blueprint, milestones: null } }).prompt;
console.log(ok(!first.includes("REPLAN CONTEXT") && !first.includes("CURRENT PLAN")), "milestone first-run prompt has no replan block");
const re = buildMilestonePrompt({ ...full, replan_reason: "Student behind on login", progress_updates: [{ id: "1", project_id: "p", week: 3, summary: "Login half done", completion_pct: 40, blockers: ["OAuth bug"], created_at: "" }] }).prompt;
console.log(ok(re.includes("REPLAN CONTEXT") && re.includes("OAuth bug") && re.includes("CURRENT PLAN")), "milestone replan prompt includes progress + current plan");
console.log(ok(buildRiskPrompt(full).prompt.includes("WEEKLY PLAN")), "risk prompt built");
console.log(ok(PIPELINE_ORDER.every((n) => AGENTS[n].implemented)), "all 5 agents implemented, order:", PIPELINE_ORDER.join(">"));
