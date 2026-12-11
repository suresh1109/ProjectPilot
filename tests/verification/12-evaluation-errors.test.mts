import { JSDOM } from "jsdom";
const dom = new JSDOM("<!doctype html><html><body><div id='root'></div></body></html>", { pretendToBeVisual: true, url: "http://localhost/" });
const g: any = globalThis;
g.window = dom.window; g.document = dom.window.document;
for (const k of ["HTMLElement", "Node", "MouseEvent", "Event", "getComputedStyle", "SVGElement", "Element"]) g[k] = (dom.window as any)[k];
Object.defineProperty(globalThis, "navigator", { value: dom.window.navigator, configurable: true });
g.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} };
g.IS_REACT_ACT_ENVIRONMENT = true;

const ok = (b: boolean) => (b ? "PASS" : "FAIL");
const { act, createElement, useState } = await import("react");
const { createRoot } = await import("react-dom/client");
const { renderToString } = await import("react-dom/server");
const { AppRouterContext } = await import("next/dist/shared/lib/app-router-context.shared-runtime");
const { default: ErrorBoundary, ErrorPanel } = await import("../../components/ErrorBoundary");
const { default: RouteError } = await import("../../app/error");
const { default: GlobalError } = await import("../../app/global-error");
const { default: NotFound } = await import("../../app/not-found");
const { csvEscape, runChecks, summarize, toCsv, SampleFileSchema } = await import("../../lib/evaluation");

const router: any = { refresh() {}, push() {}, replace() {}, back() {}, forward() {}, prefetch: async () => {} };
const wrap = (el: any) => createElement(AppRouterContext.Provider, { value: router }, el);

/* ---------------- evaluation helpers ---------------- */
console.log(ok(csvEscape("plain") === "plain" && csvEscape("a,b") === '"a,b"' && csvEscape('say "hi"') === '"say ""hi"""' && csvEscape("two\nlines") === '"two\nlines"' && csvEscape(null) === "" && csvEscape(0) === "0"), "csv: escaping of commas, quotes, newlines, null and zero");
console.log(ok(summarize([]).total === 0 && summarize([]).avgSecondsPerIdea === 0 && toCsv([]).split("\n").length === 2), "summary and csv cope with no results");

const out = (o: any) => ({ output: o, attempts: 1, first_try_valid: true, seconds: 1 });
const goodWeeks = (n: number, hours = 4) => Array.from({ length: n }, (_, i) => ({ week: i + 1, title: i === n - 1 ? "Testing and demo" : "W", tasks: ["a", "b"], deliverable: i === n - 1 ? "Report" : "d", estimated_hours: hours, depends_on: i === 0 ? [] : [i] }));
const base = (over: any = {}): any => ({
  id: 1, category: "realistic", idea: "x", expected_verdict: "feasible", acceptable_verdicts: ["feasible"],
  profile: { skill_level: "intermediate", hours_per_week: 5, team_size: 1, duration_weeks: 8 }, status: "complete", errors: [], checks: [],
  agents: {
    feasibility: out({ score: 8, verdict: "feasible", reduced_scope_alternative: null }),
    scope: out({ mvp_features: ["a", "b", "c"] }),
    techstack: out({ items: [{ alternatives: [{}] }] }),
    milestone: out({ total_weeks: 8, weeks: goodWeeks(8, 4) }),
    risk: out({ risks: Array.from({ length: 6 }, (_, i) => ({ id: `R${i}` })) }),
    ...over,
  },
});
const fails = (r: any) => runChecks(r).filter((c) => !c.pass).map((c) => c.label);
console.log(ok(runChecks(base()).length === 8 && fails(base()).length === 0), "checks: a good plan passes all 8");
console.log(ok(fails(base({ milestone: out({ total_weeks: 7, weeks: goodWeeks(7) }) })).some((l) => /exactly 8 weeks/.test(l))), "checks: wrong number of weeks is caught");
console.log(ok(fails(base({ milestone: out({ total_weeks: 8, weeks: goodWeeks(8, 9) }) })).some((l) => /weekly capacity \(5 h\)/.test(l))), "checks: a week above the capacity is caught");
const badDeps = goodWeeks(8); badDeps[2].depends_on = [5];
console.log(ok(fails(base({ milestone: out({ total_weeks: 8, weeks: badDeps }) })).some((l) => /dependency/.test(l))), "checks: a dependency on a later week is caught");
const noDemo = goodWeeks(8); noDemo[7] = { ...noDemo[7], title: "More coding", tasks: ["x", "y"], deliverable: "More" };
console.log(ok(fails(base({ milestone: out({ total_weeks: 8, weeks: noDemo }) })).some((l) => /final week/.test(l))), "checks: a final week without testing/docs/demo is caught");
console.log(ok(fails(base({ techstack: out({ items: [{ alternatives: [] }] }) })).some((l) => /rejected alternative/.test(l))), "checks: a technology without alternatives is caught");
console.log(ok(fails(base({ scope: out({ mvp_features: ["a", "b"] }) })).some((l) => /3 to 7 MVP/.test(l)) && fails(base({ scope: out({ mvp_features: Array(8).fill("x") }) })).some((l) => /3 to 7 MVP/.test(l))), "checks: too few or too many MVP features are caught");
console.log(ok(fails(base({ risk: out({ risks: [{ id: "R1" }, { id: "R1" }, { id: "R3" }, { id: "R4" }, { id: "R5" }, { id: "R6" }] }) })).some((l) => /unique ids/.test(l)) && fails(base({ risk: out({ risks: [{ id: "R1" }] }) })).some((l) => /6 to 10/.test(l))), "checks: duplicate ids and too few risks are caught");
console.log(ok(fails(base({ feasibility: out({ score: 3, verdict: "not_feasible", reduced_scope_alternative: "  " }) })).some((l) => /reduced scope/.test(l)) && fails(base({ feasibility: out({ score: 3, verdict: "not_feasible", reduced_scope_alternative: "Smaller" }) })).length === 0), "checks: a rejected idea needs a reduced scope");
console.log(ok(runChecks({ ...base(), agents: { feasibility: out({}) } } as any).length === 0), "checks: nothing is checked when agents are missing");

const sf = SampleFileSchema.safeParse({ version: 1, duration_weeks: 8, ideas: [] });
console.log(ok(!sf.success), "sample file: an empty list is rejected");

/* ---------------- error boundary ---------------- */
const realError = console.error; console.error = () => {};
const root = createRoot(document.getElementById("root")!);
const text = () => document.body.textContent ?? "";
const btn = (label: string) => (Array.from(document.querySelectorAll("button")) as HTMLButtonElement[]).find((b) => b.textContent!.trim() === label);
const click = (el: Element) => act(async () => { el.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true })); });

let shouldThrow = true;
let resets = 0;
function Bomb() { if (shouldThrow) throw new Error("chart exploded"); return createElement("p", null, "Chart is fine"); }
await act(async () => { root.render(wrap(createElement("div", null, createElement("p", null, "Sibling content"), createElement(ErrorBoundary, { title: "The chart could not be shown", onReset: () => { resets++; } }, createElement(Bomb))))); });
console.log(ok(text().includes("The chart could not be shown") && text().includes("Sibling content") && !text().includes("chart exploded") && !!document.querySelector("[role=alert]")), "boundary: shows a friendly panel, keeps the rest of the page, hides the technical message");
await click(btn("Try again")!);
console.log(ok(text().includes("The chart could not be shown") && resets === 1), "boundary: Try again re-renders (still broken, so the panel returns) and calls onReset");
shouldThrow = false;
await click(btn("Try again")!);
console.log(ok(text().includes("Chart is fine") && !document.querySelector("[role=alert]") && resets === 2), "boundary: once the problem is gone, Try again shows the content");
await act(async () => { root.render(wrap(createElement(ErrorBoundary, { fallback: createElement("p", null, "Custom fallback") }, createElement(() => { throw new Error("x"); })))); });
console.log(ok(text().includes("Custom fallback")), "boundary: a custom fallback replaces the default panel");
await act(async () => { root.render(wrap(createElement(ErrorPanel, { reference: "abc123", onRetry: () => {} }))); });
console.log(ok(text().includes("Reference: abc123") && !!btn("Try again") && Array.from(document.querySelectorAll("a")).some((a) => a.getAttribute("href") === "/")), "panel: reference, retry button and a link to the home page");
await act(async () => { root.render(wrap(createElement(ErrorPanel, { showHome: false }))); });
console.log(ok(!btn("Try again") && document.querySelectorAll("a").length === 0), "panel: retry and home link are optional");

/* ---------------- Next.js special pages ---------------- */
let reset = 0;
await act(async () => { root.render(wrap(createElement(RouteError, { error: Object.assign(new Error("boom"), { digest: "d1g3st" }), reset: () => { reset++; } }))); });
console.log(ok(text().includes("Something went wrong") && text().includes("Reference: d1g3st") && !text().includes("boom")), "error.tsx: friendly page with the reference, never the raw message");
await click(btn("Try again")!);
console.log(ok(reset === 1), "error.tsx: Try again calls Next's reset");
console.error = realError;

const globalHtml = renderToString(createElement(GlobalError, { error: Object.assign(new Error("root failed"), { digest: "g1" }), reset: () => {} })).replace(/<!-- -->/g, "");
console.log(ok(globalHtml.startsWith("<html") && globalHtml.includes("Something went wrong") && globalHtml.includes("Reference: g1") && globalHtml.includes("Try again") && !globalHtml.includes("root failed")), "global-error.tsx: brings its own html/body, reference shown, no raw message");
const nf = renderToString(wrap(createElement(NotFound)));
console.log(ok(nf.includes("404") && nf.includes("We could not find that page") && nf.includes('href="/"')), "not-found.tsx: 404 message with a way home");
process.exit(0);
