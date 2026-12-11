import { JSDOM } from "jsdom";
const dom = new JSDOM("<!doctype html><html><body><div id='root'></div></body></html>", { pretendToBeVisual: true, url: "http://localhost/" });
const g: any = globalThis;
g.window = dom.window; g.document = dom.window.document;
for (const k of ["HTMLElement", "HTMLInputElement", "Node", "MouseEvent", "Event", "getComputedStyle", "SVGElement", "Element"]) g[k] = (dom.window as any)[k];
Object.defineProperty(globalThis, "navigator", { value: dom.window.navigator, configurable: true });
g.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
g.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} };
g.IS_REACT_ACT_ENVIRONMENT = true;

const { act, createElement } = await import("react");
const { createRoot } = await import("react-dom/client");
const { AppRouterContext } = await import("next/dist/shared/lib/app-router-context.shared-runtime");
const { default: FacultyDashboard } = await import("../../components/FacultyDashboard");

const ok = (b: boolean) => (b ? "PASS" : "FAIL");
let refreshes = 0;
const router: any = { refresh: () => { refreshes++; }, push() {}, replace() {}, back() {}, forward() {}, prefetch: async () => {} };

const row = (o: any) => ({ id: o.id, studentName: o.name, branch: "CSE", title: o.title, week: 4, durationWeeks: 8, reportedPct: 30, plannedPct: 50, status: o.status, flags: [o.flag ?? "A flag"], daysSinceUpdate: o.days ?? 2, planVersion: 1, summary: o.summary ?? null, summaryAt: null, summarySource: null, summaryOutdated: !!o.outdated });
const ROWS = [
  row({ id: "r1", name: "Sneha Iyer", title: "Crop Disease Detector", status: "red", days: 17, flag: "No progress update for 17 days" }),
  row({ id: "a1", name: "Rahul Verma", title: "Campus Event Finder", status: "amber", flag: "Behind plan: 30% reported against 50% planned", summary: "Line one\nLine two\nLine three", outdated: true }),
  row({ id: "g1", name: "Meera Nair", title: "Smart Attendance Tracker", status: "green", flag: "" }),
  { ...row({ id: "p1", name: "Imran Khan", title: "Hostel Portal", status: "planning", flag: "Blueprint not finished yet" }), reportedPct: null, plannedPct: 0, daysSinceUpdate: null, week: 1 },
];
ROWS[2].flags = [];

const calls: { id: string; useAi: boolean }[] = [];
let script: (id: string, n: number) => { status: number; body: any } | Promise<{ status: number; body: any }>;
g.fetch = async (url: string, init: any) => {
  const b = JSON.parse(init.body); calls.push({ id: b.projectId, useAi: b.useAi });
  const r = await script(b.projectId, calls.length);
  return { ok: r.status < 300, status: r.status, json: async () => r.body };
};
const healthFor = (id: string, source: "ai" | "rules") => ({ status: "amber", summary: `Fresh note for ${id}\nsecond\nthird`, flags: [], generated_at: "2026-10-18T10:00:00Z", source });

const root = createRoot(document.getElementById("root")!);
const render = (rows: any[]) => act(async () => { root.render(createElement(AppRouterContext.Provider, { value: router }, createElement(FacultyDashboard, { rows, pauseMs: 5 }))); });
const text = () => document.body.textContent ?? "";
const btn = (label: string) => (Array.from(document.querySelectorAll("button")) as HTMLButtonElement[]).find((b) => b.textContent!.trim().startsWith(label));
const click = (el: Element) => act(async () => { el.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true })); });
const type = (value: string) => act(async () => {
  const input = document.getElementById("faculty-search") as HTMLInputElement;
  Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value")!.set!.call(input, value);
  input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
});
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 60)); });
const names = () => Array.from(document.querySelectorAll("tbody tr")).map((tr) => tr.querySelector("td div.font-medium")!.textContent);

await render(ROWS);

// cards, chart, filters
console.log(ok(text().includes("Total projects") && !!document.querySelector("[aria-label^='Project health:']")), "summary cards and the health chart are shown");
console.log(ok(document.querySelector("[aria-label^='Project health:']")!.getAttribute("aria-label") === "Project health: 1 at risk, 1 needs attention, 1 on track, 1 planning"), "chart has an accessible text summary of the counts");
console.log(ok(["All (4)", "At risk (1)", "Needs attention (1)", "On track (1)", "Planning (1)"].every((t) => btn(t))), "filter buttons carry counts");
console.log(ok(names().join() === "Sneha Iyer,Rahul Verma,Meera Nair,Imran Khan"), "rows keep the server's order (most serious first)");
console.log(ok(btn("All (4)")!.getAttribute("aria-pressed") === "true" && btn("At risk (1)")!.getAttribute("aria-pressed") === "false"), "'All' starts pressed");

// table content
const trs = Array.from(document.querySelectorAll("tbody tr")) as HTMLElement[];
console.log(ok(trs[0].textContent!.includes("17 days ago") && trs[0].textContent!.includes("No progress update for 17 days") && trs[0].textContent!.includes("At risk")), "row: last update, top flag and badge");
console.log(ok(trs[3].textContent!.includes("Planning") && trs[3].textContent!.includes("Blueprint not finished yet") && trs[3].querySelector("td:nth-child(2)")!.textContent === "–"), "planning row shows dashes instead of progress");
console.log(ok(!!(trs[0].querySelector("a") as HTMLAnchorElement).getAttribute("href")?.endsWith("/faculty/r1")), "project title links to the detail page");
console.log(ok(!!trs[0].querySelector("[aria-label='30% reported, 50% planned']")), "progress bar has an accessible description");
console.log(ok(trs[1].textContent!.includes("Mentor note (outdated)") && trs[1].textContent!.includes("Written before the status changed") && !trs[0].textContent!.includes("Mentor note")), "stored note shown only where it exists, outdated one is marked");

// filters
await click(btn("At risk (1)")!);
console.log(ok(names().join() === "Sneha Iyer" && btn("At risk (1)")!.getAttribute("aria-pressed") === "true"), "filter: at risk");
await click(btn("Planning (1)")!);
console.log(ok(names().join() === "Imran Khan"), "filter: planning");
await click(btn("All (4)")!);

// search
await type("verma");
console.log(ok(names().join() === "Rahul Verma"), "search by student name (case-insensitive)");
await type("attendance");
console.log(ok(names().join() === "Meera Nair"), "search by project title");
await click(btn("At risk (1)")!);
console.log(ok(text().includes("No projects match this filter.")), "filter and search combine; empty result message");
await type(""); await click(btn("All (4)")!);

// refresh: all AI (the first response is held open so the in-progress state can be observed)
let release!: () => void;
const gate = new Promise<void>((r) => (release = r));
script = async (id) => { await gate; return { status: 200, body: { health: healthFor(id, "ai"), source: "ai" } }; };
refreshes = 0; calls.length = 0;
await click(btn("Refresh summaries")!);
console.log(ok(btn("Refreshing 0 of 3") !== undefined && btn("Refreshing 0 of 3")!.disabled), "button shows progress and is disabled while refreshing");
await act(async () => { release(); await new Promise((r) => setTimeout(r, 40)); });
await settle(); await settle();
console.log(ok(calls.map((c) => c.id).join() === "r1,a1,g1" && calls.every((c) => c.useAi === true)), "refresh asks for each assessable project in order, skipping the planning one");
console.log(ok(text().includes("Updated 3 summaries.") && !text().includes("built-in rules") && refreshes === 1), "success message and a page refresh");
const afterTrs = Array.from(document.querySelectorAll("tbody tr")) as HTMLElement[];
console.log(ok(afterTrs[0].textContent!.includes("Fresh note for r1") && afterTrs[1].textContent!.includes("Fresh note for a1") && !afterTrs[1].textContent!.includes("outdated") && afterTrs[2].textContent!.includes("Fresh note for g1") && !afterTrs[3].textContent!.includes("Mentor note")), "new notes appear in the table immediately; outdated mark cleared; planning row untouched");
console.log(ok(btn("Refresh summaries") !== undefined && !btn("Refresh summaries")!.disabled), "button is available again");

// refresh when the AI is down
await render(ROWS);
await act(async () => { root.unmount(); });
const root2 = createRoot(document.getElementById("root")!);
await act(async () => { root2.render(createElement(AppRouterContext.Provider, { value: router }, createElement(FacultyDashboard, { rows: ROWS, pauseMs: 5 }))); });
calls.length = 0;
script = (id, n) => n === 1 ? { status: 200, body: { health: healthFor(id, "rules"), source: "rules", aiError: { code: "KEYS_EXHAUSTED" } } } : { status: 200, body: { health: healthFor(id, "rules"), source: "rules" } };
await click(btn("Refresh summaries")!); await settle(); await settle();
console.log(ok(calls.map((c) => c.useAi).join() === "true,false,false" && text().includes("0 written by AI, 3 from the built-in rules because the AI was unavailable")), "AI down: later projects skip the AI and the message explains");

// partial failure
await act(async () => { root2.unmount(); });
const root3 = createRoot(document.getElementById("root")!);
await act(async () => { root3.render(createElement(AppRouterContext.Provider, { value: router }, createElement(FacultyDashboard, { rows: ROWS, pauseMs: 5 }))); });
script = (id) => id === "a1" ? { status: 409, body: { error: "No plan" } } : { status: 200, body: { health: healthFor(id, "ai"), source: "ai" } };
await click(btn("Refresh summaries")!); await settle(); await settle();
console.log(ok(!!document.querySelector("[role=alert]") && text().includes("Updated 2 of 3 summaries. 1 failed: No plan")), "partial failure is reported without hiding the successes");

// forbidden stops the run
script = () => ({ status: 403, body: { error: "Only faculty can do this." } });
await click(btn("Refresh summaries")!); await settle(); await settle();
console.log(ok(text().includes("Only faculty can do this.")), "403 shows the server's message");

// empty states
await act(async () => { root3.unmount(); });
const root4 = createRoot(document.getElementById("root")!);
await act(async () => { root4.render(createElement(AppRouterContext.Provider, { value: router }, createElement(FacultyDashboard, { rows: [], pauseMs: 5 }))); });
console.log(ok(text().includes("No student projects yet.") && btn("Refresh summaries")!.disabled && text().includes("No projects to chart yet.")), "no projects: friendly message, chart placeholder, refresh disabled");
await act(async () => { root4.unmount(); });
const root5 = createRoot(document.getElementById("root")!);
await act(async () => { root5.render(createElement(AppRouterContext.Provider, { value: router }, createElement(FacultyDashboard, { rows: [ROWS[3]], pauseMs: 5 }))); });
console.log(ok(btn("Refresh summaries")!.disabled), "only planning projects: refresh disabled");
process.exit(0);
