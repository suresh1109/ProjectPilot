import { JSDOM } from "jsdom";
const dom = new JSDOM("<!doctype html><html><body><div id='root'></div></body></html>", { pretendToBeVisual: true, url: "http://localhost/" });
const g: any = globalThis;
g.window = dom.window; g.document = dom.window.document;
for (const k of ["HTMLElement", "HTMLAnchorElement", "Node", "MouseEvent", "Event", "getComputedStyle", "SVGElement", "Element", "Blob"]) g[k] = (dom.window as any)[k];
Object.defineProperty(globalThis, "navigator", { value: dom.window.navigator, configurable: true });
g.IS_REACT_ACT_ENVIRONMENT = true;

const { act, createElement } = await import("react");
const { createRoot } = await import("react-dom/client");
const { renderToString } = await import("react-dom/server");
const { default: DocsPanel } = await import("../../components/DocsPanel");
const { default: MarkdownView } = await import("../../components/MarkdownView");

const ok = (b: boolean) => (b ? "PASS" : "FAIL");
const SYN = "# Lab Booking System\n\n## 1. Introduction\nThis **project** will build a booking app.\n\n- Booking\n- Approval\n\n| Week | Focus |\n| --- | --- |\n| 1 | Setup |";
const SYN2 = "# Lab Booking System v2\n\n## 1. Introduction\nSecond version text.";

let counter = 0;
const calls: { url: string; body: any }[] = [];
let script: (url: string, body: any) => Promise<any> | any;
g.fetch = async (url: string, init: any) => {
  const body = JSON.parse(init.body); calls.push({ url, body });
  const r = await script(url, body);
  return {
    ok: r.status < 300, status: r.status,
    json: async () => r.body, blob: async () => new dom.window.Blob(["docx-bytes"]),
    headers: { get: (h: string) => (h.toLowerCase() === "content-disposition" ? r.disposition ?? null : null) },
  };
};
const okDoc = (type: string, content: string) => ({ status: 200, body: { document: { id: `d${++counter}`, type, content, created_at: new Date(Date.now() + counter * 1000).toISOString() } } });

const root = createRoot(document.getElementById("root")!);
const render = (initial: any[] = []) => act(async () => { root.render(createElement(DocsPanel, { projectId: "p1", initialDocs: initial })); });
const text = () => document.body.textContent ?? "";
const btn = (label: string) => (Array.from(document.querySelectorAll("button")) as HTMLButtonElement[]).find((b) => b.textContent!.trim().startsWith(label));
const click = (el: Element) => act(async () => { el.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true })); });
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 20)); });

// 1 empty state
await render();
console.log(ok(text().includes("No documents yet") && !!btn("Generate synopsis") && !!btn("Generate methodology") && !!btn("Generate progress report")), "empty state with three generate buttons");

// 2 generate synopsis (slow response, check loading state)
let release!: () => void;
script = async (url, body) => { await new Promise<void>((r) => (release = r)); return okDoc(body.type, SYN); };
await click(btn("Generate synopsis")!);
console.log(ok(text().includes("Writing...") && text().includes("about 10 to 30 seconds") && ["Generate methodology", "Generate progress report"].every((l) => btn(l)!.disabled)), "while writing: spinner text shown and other buttons disabled");
await act(async () => { release(); await new Promise((r) => setTimeout(r, 20)); });
console.log(ok(calls[0].url === "/api/docs" && calls[0].body.projectId === "p1" && calls[0].body.type === "synopsis"), "posts projectId and type to /api/docs");
const article = document.querySelector("article[aria-label='Document preview']")!;
console.log(ok(!!article && article.querySelector("h1")!.textContent === "Lab Booking System" && !!article.querySelector("h2") && article.querySelectorAll("li").length === 2 && !!article.querySelector("table") && article.querySelector("strong")!.textContent === "project"), "preview renders title, heading, bold, list and table");
console.log(ok(!article.textContent!.includes("**") && !article.textContent!.includes("| ---")), "no raw markdown marks left in the preview");
console.log(ok(text().includes("Synopsis · version 1 of 1") && text().includes("Synopsis v1")), "version label and history entry");
console.log(ok(btn("Generate a new version") !== undefined && !btn("Generate synopsis")), "button changes to 'Generate a new version' once one exists");

// 3 second version selected, history click selects older
script = async (_u, body) => okDoc(body.type, SYN2);
await click(btn("Regenerate")!); await settle();
console.log(ok(text().includes("version 2 of 2") && text().includes("Second version text.") && text().includes("Synopsis v1") && text().includes("Synopsis v2")), "regenerate adds version 2 and selects it");
const v1Button = (Array.from(document.querySelectorAll("aside button")) as HTMLButtonElement[]).find((b) => b.textContent!.includes("Synopsis v1"))!;
await click(v1Button);
console.log(ok(text().includes("version 1 of 2") && text().includes("This project will build") && v1Button.getAttribute("aria-current") === "true"), "clicking a saved version shows it");

// 4 copy
let copied = "";
Object.defineProperty(dom.window.navigator, "clipboard", { value: { writeText: async (t: string) => { copied = t; } }, configurable: true });
await click(btn("Copy text")!); await settle();
console.log(ok(copied === SYN && text().includes("Copied")), "copy puts the raw document text on the clipboard");
Object.defineProperty(dom.window.navigator, "clipboard", { value: { writeText: async () => { throw new Error("denied"); } }, configurable: true });
await click(btn("Copied") ?? btn("Copy text")!); await settle();
console.log(ok(text().includes("blocked copying")), "clipboard failure shows a helpful message");

// 5 download
(dom.window.URL as any).createObjectURL = () => "blob:fake"; (dom.window.URL as any).revokeObjectURL = () => {};
g.URL = dom.window.URL;
const downloaded: string[] = [];
dom.window.document.addEventListener("click", (e: any) => { if (e.target?.tagName === "A" && e.target.download) { downloaded.push(e.target.download); e.preventDefault(); } }, true);
script = async () => ({ status: 200, body: {}, disposition: 'attachment; filename="lab-booking-synopsis.docx"' });
calls.length = 0;
await click(btn("Download .docx")!); await settle();
console.log(ok(calls[0].url === "/api/docs/export" && calls[0].body.documentId === "d1" && downloaded[0] === "lab-booking-synopsis.docx"), "download posts the document id and saves the file under the server's name");
console.log(ok(!!btn("Download .docx") && !btn("Download .docx")!.disabled), "download button is enabled again afterwards");

// 6 errors
script = async () => ({ status: 503, body: { error: "All AI API keys are out of quota or invalid.", code: "KEYS_EXHAUSTED" } });
await click(btn("Regenerate")!); await settle();
console.log(ok(!!document.querySelector("[role=alert]") && text().includes("out of quota") && text().includes("version 1 of 2")), "failed generation shows the error and keeps the current document");
script = async () => ({ status: 404, body: { error: "Document not found." } });
await click(btn("Download .docx")!); await settle();
console.log(ok(text().includes("Document not found.")), "failed download shows the error");

// 7 initial docs from the server, newest first
await act(async () => { root.unmount(); });
const root2 = createRoot(document.getElementById("root")!);
await act(async () => { root2.render(createElement(DocsPanel, { projectId: "p1", initialDocs: [
  { id: "n2", type: "methodology", content: "# M\n\n## 1. Overview\nnewest", created_at: "2026-10-16T10:00:00Z" },
  { id: "n1", type: "synopsis", content: "# S\n\n## 1. Introduction\noldest", created_at: "2026-10-15T10:00:00Z" } ] })); });
console.log(ok(text().includes("Methodology · version 1 of 1") && text().includes("newest") && text().includes("Synopsis v1")), "server-provided history: newest is selected first");

// 8 markdown view safety
const html = renderToString(createElement(MarkdownView, { markdown: "# T\n\n<script>alert(1)</script>\n\n<img src=x onerror=alert(2)>\n\n- <b>bold?</b>\n\n| a |\n| - |\n| <i>x</i> |" }));
console.log(ok(!html.includes("<script") && !html.includes("<img") && !html.includes("<b>") && !html.includes("<i>") && html.includes("&lt;script&gt;")), "HTML inside a document is shown as text and never executed");
process.exit(0);
