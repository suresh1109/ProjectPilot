import { JSDOM } from "jsdom";
const dom = new JSDOM("<!doctype html><html><body><div id='root'></div></body></html>", { pretendToBeVisual: true });
const g: any = globalThis;
g.window = dom.window; g.document = dom.window.document;
for (const k of ["HTMLElement", "Node", "MouseEvent", "KeyboardEvent", "Event", "getComputedStyle", "SVGElement", "Element"]) g[k] = (dom.window as any)[k];
Object.defineProperty(globalThis, "navigator", { value: dom.window.navigator, configurable: true });
g.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
g.IS_REACT_ACT_ENVIRONMENT = true;

const { act, createElement } = await import("react");
const { createRoot } = await import("react-dom/client");
const { default: BlueprintTabs } = await import("../../components/BlueprintTabs");

const rubric = (s: number) => ({ score: s, justification: `why ${s}` });
const bp: any = {
  feasibility: { score: 6, verdict: "feasible_with_changes", rubric: { technical_difficulty: rubric(3), skill_match: rubric(3), time_fit: rubric(3), resource_availability: rubric(4), novelty: rubric(3) }, strengths: ["Clear users"], concerns: [{ issue: "ML is new", evidence: "Python rated 2/5" }], recommended_adjustments: ["Use pretrained model"], reduced_scope_alternative: "Classify 3 diseases only." },
  scope: { title: "Leaf Doctor", problem_statement: "Farmers need quick checks.", objectives: ["Build a classifier"], in_scope: ["Photo upload"], out_of_scope: ["Offline mode"], deliverables: ["Report"], mvp_features: ["Upload photo"], stretch_features: ["Hindi UI"] },
  tech_stack: { summary: "Simple stack.", items: [{ category: "Frontend", choice: "React", reasoning: "Rated 4/5.", alternatives: [{ name: "Vue", reason_rejected: "Not rated" }] }] },
  milestones: { total_weeks: 2, weeks: [{ week: 1, title: "Setup", tasks: ["Create repo"], deliverable: "Repo ready", estimated_hours: 5, depends_on: [] }, { week: 2, title: "Build", tasks: ["Upload page"], deliverable: "Upload works", estimated_hours: 6, depends_on: [1] }] },
  risks: { overall_risk_level: "medium", risks: [{ id: "R1", title: "Model accuracy", category: "technical", probability: "high", impact: "medium", mitigation: "Use a pretrained model early.", early_warning_signs: "Accuracy below 60% in week 3", relevant_week: 2 }] },
};
const ok = (b: boolean) => (b ? "PASS" : "FAIL");
const root = document.getElementById("root")!;
const text = () => document.querySelector("[role=tabpanel]")!.textContent ?? "";
const tabs = () => Array.from(document.querySelectorAll("[role=tab]")) as HTMLElement[];
const selected = () => tabs().find(t => t.getAttribute("aria-selected") === "true")!.textContent!.replace("(empty)", "").trim();
const click = async (label: string) => act(async () => { tabs().find(t => t.textContent!.startsWith(label))!.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true })); });
const key = async (k: string) => act(async () => { tabs().find(t => t.getAttribute("aria-selected") === "true")!.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: k, bubbles: true })); });

const r = createRoot(root);
await act(async () => { r.render(createElement(BlueprintTabs, { blueprint: bp, weeklyCapacity: 6 })); });

console.log(ok(tabs().length === 5 && selected() === "Feasibility"), "5 tabs, Feasibility selected first");
console.log(ok(text().includes("Feasible with changes") && text().includes("Skill match") && text().includes("Evidence: Python rated 2/5") && text().includes("Suggested reduced scope")), "feasibility panel: verdict, rubric, evidence, reduced scope");
console.log(ok(!!document.querySelector("[aria-label='Feasibility score 6 out of 10']")), "score gauge has accessible label");
const panel = document.querySelector("[role=tabpanel]")!;
console.log(ok(panel.getAttribute("aria-labelledby") === "bp-tab-feasibility" && document.getElementById("bp-tab-feasibility")!.getAttribute("aria-controls") === panel.id), "panel and tab are linked by aria ids");

await click("Scope");
console.log(ok(selected() === "Scope" && text().includes("Leaf Doctor") && text().includes("MVP features") && text().includes("Out of scope") && text().includes("Hindi UI")), "scope panel");
await click("Tech stack");
console.log(ok(text().includes("Considered and rejected") && text().includes("Vue") && text().includes("React")), "tech stack panel with rejected alternatives");
await click("Timeline");
console.log(ok(text().includes("Week 2") && text().includes("Deliverable: Upload works") && text().includes("Builds on week 1") && text().includes("2 weeks · 11 hours planned")), "timeline panel: weeks, deliverables, dependencies, totals");
console.log(ok(!!document.querySelector("[aria-label='Bar chart of planned hours per week']")), "hours chart container rendered");
await click("Risks");
console.log(ok(text().includes("R1: Model accuracy") && text().includes("Watch for: Accuracy below 60%") && text().includes("1 risks identified")), "risks table with mitigation and warning signs");

await key("ArrowRight");
console.log(ok(selected() === "Feasibility"), "ArrowRight on last tab wraps to first");
await key("ArrowLeft");
console.log(ok(selected() === "Risks"), "ArrowLeft on first tab wraps to last");
await key("Home");
console.log(ok(selected() === "Feasibility"), "Home goes to first tab");
await key("End");
console.log(ok(selected() === "Risks"), "End goes to last tab");
console.log(ok(tabs().filter(t => t.tabIndex === 0).length === 1), "only the active tab is in the tab order");

await act(async () => { r.render(createElement(BlueprintTabs, { blueprint: { feasibility: null, scope: null, tech_stack: null, milestones: null, risks: null } })); });
await click("Feasibility");
console.log(ok(text().includes("has not been generated yet") && tabs().every(t => t.textContent!.includes("(empty)"))), "empty blueprint shows placeholders and (empty) markers");
for (const l of ["Scope", "Tech stack", "Timeline", "Risks"]) { await click(l); if (!text().includes("has not been generated yet")) console.log("FAIL empty", l); }
console.log("PASS all empty panels render without crashing");
process.exit(0);
