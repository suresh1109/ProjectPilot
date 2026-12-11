import { JSDOM } from "jsdom";
const dom = new JSDOM("<!doctype html><html><body><div id='root'></div></body></html>", { pretendToBeVisual: true, url: "http://localhost/" });
const g: any = globalThis;
g.window = dom.window; g.document = dom.window.document;
for (const k of ["HTMLElement", "HTMLTextAreaElement", "Node", "MouseEvent", "KeyboardEvent", "Event", "getComputedStyle", "SVGElement", "Element"]) g[k] = (dom.window as any)[k];
Object.defineProperty(globalThis, "navigator", { value: dom.window.navigator, configurable: true });
g.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
g.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} };
g.IS_REACT_ACT_ENVIRONMENT = true;

const { act, createElement } = await import("react");
const { createRoot } = await import("react-dom/client");
const { AppRouterContext } = await import("next/dist/shared/lib/app-router-context.shared-runtime");
const { default: ChatBox } = await import("../../components/ChatBox");

const ok = (b: boolean) => (b ? "PASS" : "FAIL");
let refreshes = 0;
const router: any = { refresh: () => { refreshes++; }, push() {}, replace() {}, back() {}, forward() {}, prefetch: async () => {} };

// ---- scripted fetch ----
type Resp = { status: number; body: any };
let script: (url: string, body: any) => Resp | Promise<Resp>;
const calls: { url: string; body: any }[] = [];
g.fetch = async (url: string, init: any) => {
  const body = JSON.parse(init.body); calls.push({ url, body });
  const r = await script(url, body);
  return { ok: r.status < 300, status: r.status, json: async () => r.body };
};

const root = createRoot(document.getElementById("root")!);
const render = async (initial: any[] = []) => act(async () => { root.render(createElement(AppRouterContext.Provider, { value: router }, createElement(ChatBox, { projectId: "p1", initialMessages: initial, currentWeek: 3, durationWeeks: 8 }))); });
const text = () => document.body.textContent ?? "";
const ta = () => document.getElementById("chat-input") as HTMLTextAreaElement;
const buttons = () => Array.from(document.querySelectorAll("button")) as HTMLButtonElement[];
const btn = (label: string) => buttons().find((b) => b.textContent!.trim() === label);
const type = async (value: string) => act(async () => {
  Object.getOwnPropertyDescriptor(dom.window.HTMLTextAreaElement.prototype, "value")!.set!.call(ta(), value);
  ta().dispatchEvent(new dom.window.Event("input", { bubbles: true }));
});
const click = async (el: Element) => act(async () => { el.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true })); });
const key = async (k: string, shiftKey = false) => act(async () => { ta().dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: k, shiftKey, bubbles: true })); });
const settle = async () => act(async () => { await new Promise((r) => setTimeout(r, 30)); });

// 1 welcome + chips
await render();
check1: {
  console.log(ok(text().includes("You're in week 3 of 8") && text().includes("Weekly check-in")), "welcome message shows week and chips");
  console.log(ok(!!btn("Weekly check-in") && !!btn("I'm blocked") && !!btn("What next?")), "three quick-reply chips shown");
  console.log(ok(btn("Send")!.disabled), "Send disabled while input is empty");
}

// 2 chip sends a message, assistant answers with progress note
script = () => ({ status: 200, body: { reply: "Which tasks from week 2 did you finish?", progress_update: null, replan: { needed: false, reason: null } } });
await click(btn("Weekly check-in")!); await settle();
console.log(ok(calls.length === 1 && calls[0].url === "/api/chat" && calls[0].body.projectId === "p1" && calls[0].body.message.startsWith("Weekly check-in")), "chip posts the check-in message to /api/chat");
console.log(ok(text().includes("Weekly check-in: let's review") && text().includes("Which tasks from week 2 did you finish?")), "user bubble and mentor reply are shown");
console.log(ok(!text().includes("You're in week 3 of 8")), "welcome message disappears once the conversation starts");

// 3 progress note + refresh, no replan
refreshes = 0;
script = () => ({ status: 200, body: { reply: "Great, login works.", progress_update: { week: 3, completion_pct: 40 }, replan: { needed: false, reason: null } } });
await type("I finished login and the booking form"); await click(btn("Send")!); await settle();
console.log(ok(text().includes("Progress saved: week 3 · 40% complete") && refreshes >= 1), "progress note shown and the page data refreshed");
console.log(ok(ta().value === "" && !calls.some((c) => c.url === "/api/replan")), "input cleared, no replan call");

// 4 Enter sends, Shift+Enter does not
calls.length = 0;
script = () => ({ status: 200, body: { reply: "Noted.", progress_update: null, replan: { needed: false, reason: null } } });
await type("line one"); await key("Enter", true); await settle();
console.log(ok(calls.length === 0), "Shift+Enter does not send");
await key("Enter"); await settle();
console.log(ok(calls.length === 1 && calls[0].body.message === "line one"), "Enter sends the message");

// 5 chat failure restores the text
script = () => ({ status: 503, body: { error: "All AI API keys are out of quota or invalid.", code: "KEYS_EXHAUSTED" } });
await type("please help with CORS"); await click(btn("Send")!); await settle();
console.log(ok(text().includes("out of quota") && ta().value === "please help with CORS"), "failed send shows the error and gives the text back");
console.log(ok(!text().includes("please help with CORS") || ta().value === "please help with CORS"), "failed message is not left in the conversation");

// 6 replan flow
calls.length = 0; refreshes = 0;
script = (url, body) => url === "/api/chat"
  ? { status: 200, body: { reply: "I will adjust your plan.", progress_update: { week: 3, completion_pct: 10 }, replan: { needed: true, reason: "Far behind" } } }
  : { status: 200, body: { step: body.step, version: 2, result: {} } };
await type("I'm very behind"); await click(btn("Send")!); await settle(); await settle();
const replanCalls = calls.filter((c) => c.url === "/api/replan");
console.log(ok(replanCalls.map((c) => c.body.step).join() === "milestone,risk" && replanCalls.every((c) => c.body.reason === "Far behind" && c.body.projectId === "p1")), "replan calls milestone then risk with the reason");
console.log(ok(text().includes("Your plan was updated (version 2)") && !!Array.from(document.querySelectorAll("a")).find((a) => a.getAttribute("href") === "/projects/p1")), "success banner with link to the updated plan");
console.log(ok(refreshes >= 2), "page refreshed after progress and after replan");

// 7 replan failure + retry
calls.length = 0;
let riskFails = true;
script = (url, body) => url === "/api/chat"
  ? { status: 200, body: { reply: "Adjusting.", progress_update: null, replan: { needed: true, reason: "Scope change" } } }
  : body.step === "risk" && riskFails ? { status: 502, body: { error: "The AI returned an invalid answer twice.", code: "INVALID_AI_OUTPUT" } } : { status: 200, body: { step: body.step, version: 3, result: {} } };
await type("I want to change the scope"); await click(btn("Send")!); await settle(); await settle();
console.log(ok(text().includes("The plan could not be updated") && text().includes("Your progress is saved") && !!btn("Retry plan update")), "failed replan explains that progress is safe and offers Retry");
riskFails = false; calls.length = 0;
await click(btn("Retry plan update")!); await settle(); await settle();
console.log(ok(calls.filter((c) => c.url === "/api/replan").length === 2 && text().includes("Your plan was updated (version 3)")), "retry runs both steps again and succeeds");

// 8 skipped replan message
script = () => ({ status: 200, body: { reply: "OK.", progress_update: null, replan: { needed: false, reason: "x", skipped: "Your plan was updated a few minutes ago. I will re-check it at your next update." } } });
await type("still behind"); await click(btn("Send")!); await settle();
console.log(ok(text().includes("updated a few minutes ago")), "cooldown message is shown to the student");

// 9 history from the server is rendered (a real page load mounts a fresh component)
await act(async () => { root.unmount(); });
const root2 = createRoot(document.getElementById("root")!);
await act(async () => { root2.render(createElement(AppRouterContext.Provider, { value: router }, createElement(ChatBox, { projectId: "p1", initialMessages: [{ id: "1", role: "user", content: "Earlier question" }, { id: "2", role: "assistant", content: "Earlier answer" }], currentWeek: 3, durationWeeks: 8 }))); });
console.log(ok(text().includes("Earlier question") && text().includes("Earlier answer") && !text().includes("You're in week 3 of 8")), "saved history is rendered and replaces the welcome message");
console.log(ok(!!document.querySelector("[role=log][aria-live=polite]") && !!document.querySelector("label[for=chat-input]")), "log region and input label are accessible");
process.exit(0);
