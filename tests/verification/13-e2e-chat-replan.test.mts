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
    glog.push({ agent, prompt });

    let out: unknown = {};
    if (agent === "mentor") {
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

const ok = (b: boolean) => (b ? "PASS" : "FAIL");
let failures = 0;
const check = (b: boolean, label: string) => { if (!b) failures++; console.log(ok(b), label); };

await new Promise<void>((r) => supa.listen(54321, r));
await new Promise<void>((r) => gem.listen(8797, r));

const child = spawn("node", ["node_modules/next/dist/bin/next", "start", "-p", "3057"], {
  env: { ...process.env, GEMINI_BASE_URL: "http://127.0.0.1:8797", GEMINI_API_KEYS: "AIzaE2E_KEY_ONE", GEMINI_MODEL: "fake", NODE_ENV: "production" },
  stdio: "ignore",
});

const BASE = "http://127.0.0.1:3057";
for (let i = 0; i < 40; i++) {
  try { const r = await fetch(`${BASE}/login`); if (r.ok) break; } catch {}
  await new Promise((r) => setTimeout(r, 500));
}

const session = { access_token: "fake.jwt.token", refresh_token: "refresh", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: "u1", aud: "authenticated", role: "authenticated", email: "asha@college.edu", app_metadata: {}, user_metadata: { role: "student" }, created_at: "2026-01-01T00:00:00Z" } };
const cookie = `sb-127-auth-token=base64-${Buffer.from(JSON.stringify(session)).toString("base64url")}`;

const call = async (path: string, body: unknown, withAuth = true) => {
  const r = await fetch(BASE + path, { method: "POST", headers: { "content-type": "application/json", ...(withAuth ? { cookie } : {}) }, body: JSON.stringify(body) });
  return { status: r.status, json: (await r.json().catch(() => ({}))) as any };
};
const chat = (message: string, projectId = P1) => call("/api/chat", { projectId, message });

try {
  // ---- access control and validation ----
  check((await call("/api/chat", { projectId: P1, message: "hi" }, false)).status === 401, "chat without login -> 401");
  check((await chat("   ")).status === 400, "empty message -> 400");
  check((await call("/api/chat", { projectId: "nope", message: "hi" })).status === 400, "bad project id -> 400");
  check((await chat("hello", P2)).status === 404, "someone else's project -> 404");
  let r = await chat("hello", P3);
  check(r.status === 409 && r.json.code === "BLUEPRINT_INCOMPLETE", "incomplete blueprint -> 409");

  // ---- plain conversation ----
  r = await chat("hello mentor");
  check(r.status === 200 && typeof r.json.reply === "string" && r.json.progress_update === null && r.json.replan.needed === false, "plain message: reply, no progress, no replan");
  const msgs = db.chat_messages.filter((m) => m.project_id === P1);
  check(msgs.length === 2 && msgs[0].role === "user" && msgs[1].role === "assistant" && msgs[0].created_at < msgs[1].created_at, "both messages saved, user before assistant");

  // ---- invalid AI output is retried inside the route ----
  const before = glog.filter((g) => g.agent === "mentor").length;
  r = await chat("bad json please");
  const mentorCalls = glog.filter((g) => g.agent === "mentor").slice(before);
  check(r.status === 200 && r.json.reply === "Recovered after one retry." && mentorCalls.length === 2 && mentorCalls[1].prompt.includes("previous answer was rejected"), "invalid JSON from the AI is retried once and recovers");

  // ---- conversation memory ----
  check(mentorCalls[0].prompt.includes("Student: hello mentor"), "earlier messages are included as conversation history");

  // ---- progress + forced replan (AI did NOT ask for a replan) ----
  r = await chat("I am behind, only the login is started");
  check(r.status === 200 && r.json.progress_update?.week === 3 && r.json.progress_update?.completion_pct === 10, "progress update returned");
  const prog = db.progress_updates.filter((p) => p.project_id === P1);
  check(prog.length === 1 && prog[0].week === 3 && prog[0].completion_pct === 10 && prog[0].blockers[0] === "OAuth bug" && prog[0].summary === "Login barely started", "progress update saved with blockers and summary");
  check(r.json.replan.needed === true && /10%/.test(r.json.replan.reason), "28 points behind forces a replan even though the AI said no");

  // ---- replan route ----
  check((await call("/api/replan", { projectId: P1, step: "milestone" }, false)).status === 401, "replan without login -> 401");
  check((await call("/api/replan", { projectId: P1, step: "hack" })).status === 400, "replan with unknown step -> 400");
  check((await call("/api/replan", { projectId: P2, step: "milestone" })).status === 404, "replan on someone else's project -> 404");

  const reason = r.json.replan.reason as string;
  let rp = await call("/api/replan", { projectId: P1, step: "milestone", reason });
  const bp = db.blueprints.find((b) => b.project_id === P1)!;
  check(rp.status === 200 && rp.json.version === 2 && bp.version === 2, "replan milestone: version bumped to 2");
  check(bp.milestones.weeks[0].title === "Replanned week 1" && bp.milestones.weeks.length === 8, "replan milestone: new plan saved (8 weeks)");
  const mp = glog.filter((g) => g.agent === "milestone").at(-1)!.prompt;
  check(mp.includes("REPLAN CONTEXT") && mp.includes(reason) && mp.includes("Login barely started") && mp.includes("OAuth bug") && mp.includes("CURRENT PLAN"), "milestone prompt had the reason, progress history, blockers and current plan");

  rp = await call("/api/replan", { projectId: P1, step: "risk", reason });
  check(rp.status === 200 && rp.json.version === 2 && bp.version === 2 && bp.risks.risks[0].title === "Replanned risk", "replan risk: risks saved, version unchanged");
  const rkp = glog.filter((g) => g.agent === "risk").at(-1)!.prompt;
  check(rkp.includes("REPLAN CONTEXT") && rkp.includes("Replanned week 3") && rkp.includes("CURRENT RISK REGISTER"), "risk prompt saw the NEW plan and the current risk register");

  // ---- cooldown, then AI-requested replan after the cooldown ----
  r = await chat("I am behind again, sorry");
  check(r.json.replan.needed === false && typeof r.json.replan.skipped === "string", "second replan right away is skipped (cooldown) with a message");
  bp.updated_at = new Date(Date.now() - 3600_000).toISOString();
  r = await chat("I want to switch to Supabase for the database");
  check(r.json.replan.needed === true && r.json.replan.reason === "Switching database to Supabase", "AI-requested replan honoured after the cooldown");

  // ---- the chat page itself (server rendered, through the real middleware) ----
  const pageRes = await fetch(`${BASE}/projects/${P1}/chat`, { headers: { cookie }, redirect: "manual" });
  const html = (await pageRes.text()).replace(/<!-- -->/g, "");
  check(pageRes.status === 200, "chat page renders for the owner");
  check(html.includes("Mentor chat") && html.includes("Week 3 of 8") && html.includes("Planned by now") && html.includes("38%"), "page shows week 3 of 8 and planned 38%");
  check(html.includes("You reported") && html.includes("10%") && html.includes("Plan version 2"), "page shows the reported 10% and plan version 2");
  check(html.includes("hello mentor") && html.includes("Recovered after one retry."), "page shows saved chat history");
  check(html.includes("Replanned week 3") && html.includes("Behind plan"), "page shows this week's new tasks and the 'Behind plan' status");
  const other = await fetch(`${BASE}/projects/${P2}/chat`, { headers: { cookie }, redirect: "manual" });
  check(other.status === 404, "chat page for someone else's project -> 404");
  const incomplete = await fetch(`${BASE}/projects/${P3}/chat`, { headers: { cookie }, redirect: "manual" });
  check(incomplete.status === 307 && (incomplete.headers.get("location") ?? "").endsWith(`/projects/${P3}`), "chat page with unfinished blueprint redirects to the project page");
  const anon = await fetch(`${BASE}/projects/${P1}/chat`, { redirect: "manual" });
  check(anon.status === 307 && (anon.headers.get("location") ?? "").includes("/login"), "chat page without login redirects to /login");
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
