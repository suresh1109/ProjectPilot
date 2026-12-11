import http from "node:http";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";

/* ---------------------------------------------------------------- */
/* Fake Supabase (auth + a tiny PostgREST) on :54321                 */
/* ---------------------------------------------------------------- */

const DAY = 86_400_000;
const P1 = "11111111-1111-4111-8111-111111111111"; // u1, complete blueprint, created 20 days ago (week 3)
const P2 = "22222222-2222-4222-8222-222222222222"; // belongs to u2
const P3 = "33333333-3333-4333-8333-333333333333"; // u1, blueprint incomplete

const feasibility = { score: 7, verdict: "feasible", rubric: {}, strengths: ["s"], concerns: [{ issue: "OAuth is new", evidence: "Node.js rated 3/5" }], recommended_adjustments: ["Keep email optional"], reduced_scope_alternative: null };
const scope = { title: "Lab Booking", problem_statement: "Students cannot book lab slots.", objectives: ["Build booking"], in_scope: ["Booking"], out_of_scope: ["Payments"], deliverables: ["Report"], mvp_features: ["Book a slot", "Approve a slot"], stretch_features: ["Email reminders"] };
const tech_stack = { summary: "Next.js + Supabase", items: [{ category: "Frontend", choice: "Next.js", reasoning: "React is rated 4/5 by the student.", alternatives: [{ name: "Vue", reason_rejected: "Not rated" }] }] };
const weeks = (prefix: string) => Array.from({ length: 8 }, (_, i) => ({ week: i + 1, title: i === 7 ? "Final testing, report and demo" : `${prefix} ${i + 1}`, tasks: [`Task A${i + 1}`, `Task B${i + 1}`], deliverable: i === 7 ? "Report and demo" : `Deliverable ${i + 1}`, estimated_hours: 5, depends_on: i === 0 ? [] : [i] }));
const milestones = { total_weeks: 8, weeks: weeks("Week") };
const risk = (i: number, cat: string, title = `Risk ${i}`) => ({ id: `R${i}`, title, category: cat, probability: i === 1 ? "high" : "medium", impact: "medium", mitigation: "Spike it early in week one.", early_warning_signs: "Not working by Friday", relevant_week: 2 });
const cats = ["technical", "skill_gap", "schedule", "scope", "resource", "dependency"];
const risks = { overall_risk_level: "medium", risks: cats.map((c, i) => risk(i + 1, c)) };

type Row = Record<string, any>;
const db: Record<string, Row[]> = {
  profiles: [
    { id: "u1", full_name: "Asha Rao", role: "student", branch: "CSE", year: 3, skill_level: "intermediate", skills: { React: 4, "Node.js": 3, SQL: 3, Git: 3, Python: 2 }, hours_per_week: 6, team_size: 1 },
    { id: "u2", full_name: "Other", role: "student", branch: "CSE", year: 3, skill_level: "beginner", skills: { React: 1 }, hours_per_week: 5, team_size: 1 },
  ],
  projects: [
    { id: P1, student_id: "u1", idea_text: "A web app for booking lab equipment slots.", title: "Lab Booking", status: "active", current_stage: "blueprint_ready", duration_weeks: 8, created_at: new Date(Date.now() - 20 * DAY).toISOString() },
    { id: P2, student_id: "u2", idea_text: "Someone else's idea", title: null, status: "planning", current_stage: "submitted", duration_weeks: 8, created_at: new Date().toISOString() },
    { id: P3, student_id: "u1", idea_text: "Half built project idea here.", title: null, status: "planning", current_stage: "feasibility_done", duration_weeks: 8, created_at: new Date().toISOString() },
  ],
  blueprints: [
    { id: randomUUID(), project_id: P1, feasibility, scope, tech_stack, milestones, risks, version: 1, updated_at: "2026-09-01T00:00:00.000Z" },
    { id: randomUUID(), project_id: P3, feasibility, scope: null, tech_stack: null, milestones: null, risks: null, version: 1, updated_at: "2026-09-01T00:00:00.000Z" },
  ],
  chat_messages: [],
  progress_updates: [],
  documents: [],
};

const RESERVED = new Set(["select", "order", "limit", "offset", "on_conflict", "columns"]);
function applyFilters(rows: Row[], params: URLSearchParams) {
  let out = rows.filter((r) => {
    for (const [k, v] of params) {
      if (RESERVED.has(k)) continue;
      if (v.startsWith("eq.")) { if (String(r[k]) !== v.slice(3)) return false; }
    }
    return true;
  });
  const order = params.get("order");
  if (order) {
    const [col, dir] = order.split(".");
    out = [...out].sort((a, b) => (String(a[col]) < String(b[col]) ? -1 : String(a[col]) > String(b[col]) ? 1 : 0) * (dir === "desc" ? -1 : 1));
  }
  const limit = params.get("limit");
  if (limit) out = out.slice(0, Number(limit));
  return out;
}

const supa = http.createServer((req, res) => {
  const url = new URL(req.url!, "http://x");
  let body = "";
  req.on("data", (d) => (body += d));
  req.on("end", () => {
    const send = (code: number, obj?: unknown) => { res.writeHead(code, { "content-type": "application/json" }); res.end(obj === undefined ? "" : JSON.stringify(obj)); };
    if (url.pathname === "/auth/v1/user") {
      if (!String(req.headers.authorization ?? "").startsWith("Bearer ")) return send(401, { msg: "no token" });
      return send(200, { id: "u1", aud: "authenticated", role: "authenticated", email: "asha@college.edu", app_metadata: {}, user_metadata: { role: "student" }, created_at: "2026-01-01T00:00:00Z" });
    }
    const m = url.pathname.match(/^\/rest\/v1\/(\w+)$/);
    if (!m || !db[m[1]]) return send(404, { message: "unknown" });
    const table = db[m[1]];
    const accept = String(req.headers.accept ?? "");
    const wantsObject = accept.includes("vnd.pgrst.object");
    const returnRep = String(req.headers.prefer ?? "").includes("return=representation");
    const shape = (rows: Row[]) => (wantsObject ? (rows.length === 1 ? send(200, rows[0]) : send(406, { code: "PGRST116", message: "JSON object requested, multiple (or no) rows returned" })) : send(200, rows));

    if (req.method === "GET") return shape(applyFilters(table, url.searchParams));
    if (req.method === "POST") {
      const input = JSON.parse(body || "{}");
      const rows: Row[] = (Array.isArray(input) ? input : [input]).map((r) => ({ id: randomUUID(), created_at: new Date().toISOString(), ...r }));
      table.push(...rows);
      return returnRep ? (wantsObject ? send(201, rows[0]) : send(201, rows)) : send(201);
    }
    if (req.method === "PATCH") {
      const patch = JSON.parse(body || "{}");
      const hit = applyFilters(table, url.searchParams);
      hit.forEach((r) => Object.assign(r, patch, m[1] === "blueprints" ? { updated_at: new Date().toISOString() } : {}));
      return returnRep ? shape(hit) : send(204);
    }
    return send(405, { message: "unsupported" });
  });
});

/* ---------------------------------------------------------------- */
/* Fake Gemini on :8797                                              */
/* ---------------------------------------------------------------- */

type GLog = { agent: string; prompt: string };
const glog: GLog[] = [];
const wrap = (obj: unknown) => ({ candidates: [{ content: { role: "model", parts: [{ text: typeof obj === "string" ? obj : JSON.stringify(obj) }] }, finishReason: "STOP" }] });

const gem = http.createServer((req, res) => {
  let body = "";
  req.on("data", (d) => (body += d));
  req.on("end", () => {
    const j = JSON.parse(body);
    const system: string = j.systemInstruction?.parts?.[0]?.text ?? "";
    const prompt: string = j.contents?.[0]?.parts?.[0]?.text ?? "";
    let agent = "unknown";
    if (system.includes("project mentor for a college student")) agent = "mentor";
    else if (system.includes("experienced academic project planner")) agent = "milestone";
    else if (system.includes("risk analyst for student projects")) agent = "risk";
    else if (system.includes("academic writing assistant")) agent = "docs";
    glog.push({ agent, prompt });

    let out: unknown = {};
    if (agent === "docs") {
      const long = "This section explains the project in clear and specific terms for the faculty mentor. ".repeat(3);
      if (system.includes("DOCUMENT: PROJECT SYNOPSIS")) {
        out = `# Lab Booking System\n\n**Submitted by:** Asha Rao, CSE, Year 3\n\n**Duration:** 8 weeks\n\n## 1. Introduction\n${long}\n\n## 2. Problem Statement\n${long}\n\n## 3. Objectives\n1. Build booking\n2. Build approval\n\n## 4. Scope\n### In Scope\n- Booking\n### Out of Scope\n- Payments\n\n## 5. Proposed Methodology\n${long}\n\n## 6. Technology Stack\n| Category | Technology | Purpose |\n| --- | --- | --- |\n| Frontend | Next.js | Screens |\n\n## 7. Expected Outcomes\n- A working prototype\n\n## 8. Project Timeline\n| Week | Focus | Deliverable |\n| --- | --- | --- |\n| 1 | Setup | Repo |`;
      } else if (system.includes("DOCUMENT: METHODOLOGY")) {
        const short = !prompt.includes("previous draft was rejected") && !globalThis.__methRetried;
        if (short) { (globalThis as any).__methRetried = true; out = "# Methodology\n\ntoo short"; }
        else out = `# Lab Booking System - Methodology\n\n## 1. Overview\n${long}\n\n## 2. Development Approach\n${long}\n\n## 3. Phases and Timeline\n| Phase | Weeks | Main activities | Output |\n| --- | --- | --- | --- |\n| Setup | 1-2 | Design | Repo |\n\n## 4. Tools and Technologies\n- Next.js\n\n## 5. Testing and Quality Assurance\n${long}\n\n## 6. Risk Management\n| Risk | Mitigation | Early warning |\n| --- | --- | --- |\n| OAuth | Spike | No login |\n\n## 7. Evaluation Criteria\n- Each objective has a check`;
      } else {
        const table = (prompt.match(/PROGRESS TABLE[^\n]*\n((?:\|[^\n]*\n?)+)/) ?? ["", ""])[1].trim();
        out = "```markdown\nSure, here you go:\n# Lab Booking System - Progress Report\n\n**Report date:** 15 October 2026 | **Week:** 3 of 8 | **Plan version:** 1\n\n## 1. Summary\n" + long + "\n\n## 2. Progress Against Plan\n" + table + "\n\n## 3. Completed Work\n- Week 1: Repository set up.\n\n## 4. Issues and Blockers\n- OAuth bug.\n\n## 5. Risks\n- OAuth is hard.\n\n## 6. Plan Changes\nThe original plan is unchanged.\n\n## 7. Next Steps\n- Finish login.\n```";
      }
    } else if (agent === "mentor") {
      const msg = (prompt.split('NEW STUDENT MESSAGE:')[1] ?? "").toLowerCase();
      const base = { reply: "Thanks for the update. Let's keep going with the next task.", progress_update: null, replan_needed: false, replan_reason: null };
      if (msg.includes("bad json")) out = prompt.includes("previous answer was rejected") ? { ...base, reply: "Recovered after one retry." } : "this is not json at all";
      else if (msg.includes("behind")) out = { ...base, reply: "That's okay. I will adjust your plan to fit the time left.", progress_update: { week: 3, completion_pct: 10, blockers: ["OAuth bug"], summary: "Login barely started" } };
      else if (msg.includes("switch")) out = { ...base, reply: "Switching database is fine; I'll update the plan.", replan_needed: true, replan_reason: "Switching database to Supabase" };
      else out = base;
    } else if (agent === "milestone") out = { total_weeks: 8, weeks: weeks("Replanned week") };
    else if (agent === "risk") out = { overall_risk_level: "medium", risks: cats.map((c, i) => risk(i + 1, c, i === 0 ? "Replanned risk" : `Risk ${i + 1}`)) };

    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify(wrap(out)));
  });
});


/* ---------------------------------------------------------------- */
/* Run the real built app against the fakes                          */
/* ---------------------------------------------------------------- */
import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const ok = (b: boolean) => (b ? "PASS" : "FAIL");
let failures = 0;
const check = (b: boolean, label: string) => { if (!b) failures++; console.log(ok(b), label); };

// progress for the report
db.progress_updates.push(
  { id: randomUUID(), project_id: P1, week: 1, summary: "Repository and database set up", completion_pct: 12, blockers: [], created_at: "2026-10-02T00:00:00.000Z" },
  { id: randomUUID(), project_id: P1, week: 2, summary: "Login half done", completion_pct: 20, blockers: ["OAuth bug"], created_at: "2026-10-09T00:00:00.000Z" },
);

await new Promise<void>((r) => supa.listen(54321, r));
await new Promise<void>((r) => gem.listen(8797, r));
const child = spawn("node", ["node_modules/next/dist/bin/next", "start", "-p", "3058"], {
  env: { ...process.env, GEMINI_BASE_URL: "http://127.0.0.1:8797", GEMINI_API_KEYS: "AIzaE2E_KEY_ONE", GEMINI_MODEL: "fake", NODE_ENV: "production" },
  stdio: "ignore",
});
const BASE = "http://127.0.0.1:3058";
for (let i = 0; i < 40; i++) { try { const r = await fetch(`${BASE}/login`); if (r.ok) break; } catch {} await new Promise((r) => setTimeout(r, 500)); }

const session = { access_token: "fake.jwt.token", refresh_token: "refresh", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: "u1", aud: "authenticated", role: "authenticated", email: "asha@college.edu", app_metadata: {}, user_metadata: { role: "student" }, created_at: "2026-01-01T00:00:00Z" } };
const cookie = `sb-127-auth-token=base64-${Buffer.from(JSON.stringify(session)).toString("base64url")}`;
const post = async (path: string, body: unknown, auth = true) => {
  const r = await fetch(BASE + path, { method: "POST", headers: { "content-type": "application/json", ...(auth ? { cookie } : {}) }, body: JSON.stringify(body) });
  return { status: r.status, res: r, json: async () => r.clone().json().catch(() => ({})) as Promise<any> };
};
const docsOf = (pid: string) => db.documents.filter((d) => d.project_id === pid);
const docsCalls = () => glog.filter((g) => g.agent === "docs");

try {
  // ---- access control + validation ----
  check((await post("/api/docs", { projectId: P1, type: "synopsis" }, false)).status === 401, "generate without login -> 401");
  check((await post("/api/docs", { projectId: P1, type: "poem" })).status === 400, "unknown document type -> 400");
  check((await post("/api/docs", { projectId: "nope", type: "synopsis" })).status === 400, "bad project id -> 400");
  check((await post("/api/docs", { projectId: P2, type: "synopsis" })).status === 404, "someone else's project -> 404");
  let r = await post("/api/docs", { projectId: P3, type: "synopsis" });
  check(r.status === 409 && (await r.json()).code === "BLUEPRINT_INCOMPLETE", "unfinished blueprint -> 409");
  check(docsCalls().length === 0, "no AI call was made for rejected requests");

  // ---- synopsis ----
  r = await post("/api/docs", { projectId: P1, type: "synopsis" });
  let j = await r.json();
  check(r.status === 200 && j.document?.type === "synopsis" && j.document.content.startsWith("# Lab Booking System") && typeof j.document.id === "string", "synopsis generated and returned");
  check(docsOf(P1).length === 1 && docsOf(P1)[0].type === "synopsis", "synopsis saved as a new row");
  const synPrompt = docsCalls()[0].prompt;
  check(synPrompt.includes("Asha Rao, CSE, Year 3") && synPrompt.includes("Lab Booking") && synPrompt.includes("Book a slot") && synPrompt.includes("Week 5 (5 h)"), "AI prompt was built from the profile, scope and weekly plan");
  const synId = j.document.id as string;

  // ---- methodology: first draft too short -> one rewrite inside the route ----
  const before = docsCalls().length;
  r = await post("/api/docs", { projectId: P1, type: "methodology" });
  j = await r.json();
  const metCalls = docsCalls().slice(before);
  check(r.status === 200 && metCalls.length === 2 && metCalls[1].prompt.includes("previous draft was rejected") && metCalls[1].prompt.includes("far too short"), "too-short draft was rewritten once with the problems listed");
  check(j.document.content.includes("## 7. Evaluation Criteria") && docsOf(P1).length === 2, "rewritten methodology saved (only the good draft)");

  // ---- progress report: exact numbers, fence + chatter cleaned ----
  r = await post("/api/docs", { projectId: P1, type: "progress_report" });
  j = await r.json();
  const repPrompt = docsCalls().at(-1)!.prompt;
  check(repPrompt.includes("| W1 | 13% | 12% |") && repPrompt.includes("| W2 | 25% | 20% |") && repPrompt.includes("| W3 | 38% | - |") && repPrompt.includes("Current week: 3 of 8") && repPrompt.includes("Plan version: 1"), "report prompt carries exact planned vs reported numbers and the real week");
  check(j.document.content.startsWith("# Lab Booking System - Progress Report") && !j.document.content.includes("```") && !j.document.content.includes("Sure, here you go"), "code fence and chatter around the report were removed");
  check(j.document.content.includes("| W3 | 38% | - |"), "the saved report contains the exact table");

  // ---- new version of the same type ----
  r = await post("/api/docs", { projectId: P1, type: "synopsis" });
  check(r.status === 200 && docsOf(P1).filter((d) => d.type === "synopsis").length === 2 && docsOf(P1).length === 4, "regenerating adds a second synopsis version (4 documents)");

  // ---- list ----
  const list = await fetch(`${BASE}/api/docs?projectId=${P1}`, { headers: { cookie } });
  const lj = await list.json();
  check(list.status === 200 && lj.documents.length === 4 && lj.documents[0].created_at >= lj.documents[3].created_at && lj.documents.every((d: any) => d.content && d.type), "GET lists all versions, newest first, with content");
  check((await fetch(`${BASE}/api/docs?projectId=${P1}`)).status === 401, "list without login -> 401");
  check((await fetch(`${BASE}/api/docs?projectId=nope`, { headers: { cookie } })).status === 400, "list with bad id -> 400");
  check((await fetch(`${BASE}/api/docs?projectId=${P2}`, { headers: { cookie } })).status === 404, "list for someone else's project -> 404");

  // ---- export ----
  r = await post("/api/docs/export", { documentId: synId });
  const bytes = Buffer.from(await r.res.arrayBuffer());
  const ct = r.res.headers.get("content-type") ?? "";
  const cd = r.res.headers.get("content-disposition") ?? "";
  check(r.status === 200 && ct.includes("wordprocessingml.document") && cd === 'attachment; filename="lab-booking-synopsis.docx"', "export returns a .docx with a safe file name");
  check(bytes.length > 3000 && bytes[0] === 0x50 && bytes[1] === 0x4b, "export body is a real zip/docx file");
  writeFileSync(join(tmpdir(), "e2e-synopsis.docx"), bytes);
  check((await post("/api/docs/export", { documentId: synId }, false)).status === 401, "export without login -> 401");
  check((await post("/api/docs/export", { documentId: "bad" })).status === 400, "export with bad id -> 400");
  check((await post("/api/docs/export", { documentId: randomUUID() })).status === 404, "export of a missing document -> 404");
  const foreign = { id: randomUUID(), project_id: P2, type: "synopsis", content: "# Secret\n\nnot yours", created_at: new Date().toISOString() };
  db.documents.push(foreign);
  check((await post("/api/docs/export", { documentId: foreign.id })).status === 404, "export of someone else's document -> 404");

  // ---- the page ----
  const pageRes = await fetch(`${BASE}/projects/${P1}/docs`, { headers: { cookie }, redirect: "manual" });
  const html = (await pageRes.text()).replace(/<!-- -->/g, "");
  check(pageRes.status === 200 && html.includes("Documents") && html.includes("Saved versions"), "docs page renders for the owner");
  check(html.includes("Synopsis v1") && html.includes("Synopsis v2") && html.includes("Methodology v1") && html.includes("Progress report v1"), "page lists every saved version with its version number");
  check(html.includes("Download .docx") && html.includes("Regenerate") && html.includes("Copy text") && html.includes("Generate a new version"), "page offers download, regenerate, copy and new-version buttons");
  check(html.includes("version 2 of 2") && html.includes("Lab Booking System") && !html.includes("```"), "newest document is previewed and rendered");
  check(!html.includes("Secret") && !html.includes("not yours"), "another student's document never appears");
  const other = await fetch(`${BASE}/projects/${P2}/docs`, { headers: { cookie }, redirect: "manual" });
  check(other.status === 404, "docs page for someone else's project -> 404");
  const inc = await fetch(`${BASE}/projects/${P3}/docs`, { headers: { cookie }, redirect: "manual" });
  check(inc.status === 307 && (inc.headers.get("location") ?? "").endsWith(`/projects/${P3}`), "docs page with unfinished blueprint redirects to the project page");
  const anon = await fetch(`${BASE}/projects/${P1}/docs`, { redirect: "manual" });
  check(anon.status === 307 && (anon.headers.get("location") ?? "").includes("/login"), "docs page without login redirects to /login");
} catch (e) {
  failures++;
  console.log("FAIL unexpected error:", e);
} finally {
  child.kill("SIGTERM");
  supa.close();
  gem.close();
  console.log(failures === 0 ? "\nALL E2E CHECKS PASSED" : `\n${failures} E2E CHECK(S) FAILED`);
  process.exit(failures === 0 ? 0 : 1);
}
