import http from "node:http";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";

/* ================================================================ */
/* Fake Supabase: auth (+admin), and a small PostgREST on :54321      */
/* ================================================================ */

type Row = Record<string, any>;
const db: Record<string, Row[]> = { profiles: [], projects: [], blueprints: [], progress_updates: [], chat_messages: [], documents: [] };
const emails = new Map<string, string>(); // email -> user id
let triggerOn = false; // emulates the "create a profile on signup" database trigger

const RESERVED = new Set(["select", "order", "limit", "offset", "on_conflict", "columns"]);
function applyFilters(rows: Row[], params: URLSearchParams) {
  let out = rows.filter((r) => {
    for (const [k, v] of params) {
      if (RESERVED.has(k)) continue;
      if (v.startsWith("eq.") && String(r[k]) !== v.slice(3)) return false;
      if (v.startsWith("in.(")) {
        const set = v.slice(4, -1).split(",").map((x) => x.replace(/^"|"$/g, ""));
        if (!set.includes(String(r[k]))) return false;
      }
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

const authUser = (id: string) => {
  const p = db.profiles.find((x) => x.id === id);
  const email = [...emails.entries()].find(([, v]) => v === id)?.[0] ?? `${id}@example.com`;
  return { id, aud: "authenticated", role: "authenticated", email, app_metadata: {}, user_metadata: { role: p?.role ?? "student", full_name: p?.full_name ?? "" }, created_at: "2026-01-01T00:00:00Z" };
};

const supa = http.createServer((req, res) => {
  const url = new URL(req.url!, "http://x");
  let body = "";
  req.on("data", (d) => (body += d));
  req.on("end", () => {
    const send = (code: number, obj?: unknown) => { res.writeHead(code, { "content-type": "application/json" }); res.end(obj === undefined ? "" : JSON.stringify(obj)); };

    if (url.pathname === "/auth/v1/user") {
      const m = String(req.headers.authorization ?? "").match(/^Bearer fake\.jwt\.(.+)$/);
      if (!m || !db.profiles.some((p) => p.id === m[1])) return send(401, { msg: "invalid token" });
      return send(200, authUser(m[1]));
    }
    if (url.pathname === "/auth/v1/admin/users" && req.method === "POST") {
      const input = JSON.parse(body);
      if (emails.has(input.email)) return send(422, { code: 422, error_code: "email_exists", msg: "A user with this email address has already been registered" });
      const id = randomUUID();
      emails.set(input.email, id);
      if (triggerOn) {
        db.profiles.push({ id, full_name: input.user_metadata?.full_name ?? "", role: input.user_metadata?.role === "faculty" ? "faculty" : "student", skills: {}, hours_per_week: 5, team_size: 1 });
      }
      return send(200, { id, aud: "authenticated", role: "authenticated", email: input.email, user_metadata: input.user_metadata ?? {}, app_metadata: {}, created_at: new Date().toISOString() });
    }
    if (url.pathname === "/auth/v1/admin/users" && req.method === "GET") {
      return send(200, { aud: "authenticated", users: [...emails.entries()].map(([email, id]) => ({ id, email, aud: "authenticated", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" })) });
    }

    const m = url.pathname.match(/^\/rest\/v1\/(\w+)$/);
    if (!m || !db[m[1]]) return send(404, { message: "unknown" });
    const table = db[m[1]];
    const wantsObject = String(req.headers.accept ?? "").includes("vnd.pgrst.object");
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
      const hit = applyFilters(table, url.searchParams);
      hit.forEach((r) => Object.assign(r, JSON.parse(body || "{}")));
      return returnRep ? shape(hit) : send(204);
    }
    if (req.method === "DELETE") {
      const hit = applyFilters(table, url.searchParams);
      for (const r of hit) table.splice(table.indexOf(r), 1);
      if (m[1] === "projects") {
        const ids = new Set(hit.map((r) => r.id));
        for (const t of ["blueprints", "progress_updates", "chat_messages", "documents"]) db[t] = db[t].filter((r) => !ids.has(r.project_id));
      }
      return send(204);
    }
    return send(405, { message: "unsupported" });
  });
});

/* ================================================================ */
/* Fake Gemini on :8797 (faculty notes only)                          */
/* ================================================================ */

let gemMode: "ok" | "wrong-status-first" | "quota" = "ok";
const glog: { prompt: string }[] = [];
const gem = http.createServer((req, res) => {
  let body = "";
  req.on("data", (d) => (body += d));
  req.on("end", () => {
    const j = JSON.parse(body);
    const system: string = j.systemInstruction?.parts?.[0]?.text ?? "";
    const prompt: string = j.contents?.[0]?.parts?.[0]?.text ?? "";
    const json = (code: number, obj: unknown) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(obj)); };
    if (!system.includes("status note for a faculty mentor")) return json(400, { error: { code: 400, message: "unexpected agent", status: "INVALID_ARGUMENT" } });
    glog.push({ prompt });
    if (gemMode === "quota") return json(429, { error: { code: 429, message: "You exceeded your current quota", status: "RESOURCE_EXHAUSTED" } });

    const status = (prompt.match(/Status \(final, decided by rules\): (\w+)/) ?? [])[1] ?? "green";
    const project = (prompt.match(/Project: (.*)/) ?? [])[1] ?? "The project";
    const retry = prompt.includes("previous answer was rejected");
    const reported = status === "green" ? "ahead" : "behind";
    const answer = {
      status: gemMode === "wrong-status-first" && !retry ? (status === "green" ? "red" : "green") : status,
      summary: `${project} is ${reported} plan.\nThe numbers in the data show the reported and planned progress.\nCheck in with the student about the flagged items.`,
      flags: ["ignored by the server"],
    };
    json(200, { candidates: [{ content: { role: "model", parts: [{ text: JSON.stringify(answer) }] }, finishReason: "STOP" }] });
  });
});

/* ================================================================ */
/* Test run                                                           */
/* ================================================================ */

const ok = (b: boolean) => (b ? "PASS" : "FAIL");
let failures = 0;
const check = (b: boolean, label: string) => { if (!b) failures++; console.log(ok(b), label); };

const SUPA_URL = "http://127.0.0.1:54321";
const BASE = "http://127.0.0.1:3059";

await new Promise<void>((r) => supa.listen(54321, r));
await new Promise<void>((r) => gem.listen(8797, r));
let child: ReturnType<typeof spawn> | null = null;

// Must be asynchronous: the fake Supabase runs in THIS process, so a blocking spawn would deadlock it.
const seed = () =>
  new Promise<{ status: number | null; stdout: string; stderr: string }>((resolve) => {
    const c = spawn("npx", ["tsx", "scripts/seed-demo.ts"], { shell: process.platform === "win32", env: { ...process.env, NEXT_PUBLIC_SUPABASE_URL: SUPA_URL, SUPABASE_SERVICE_ROLE_KEY: "service" } });
    let stdout = "", stderr = "";
    c.stdout.on("data", (d) => (stdout += d));
    c.stderr.on("data", (d) => (stderr += d));
    c.on("close", (status) => resolve({ status, stdout, stderr }));
  });

try {
  /* ---------------- the seeder ---------------- */
  triggerOn = false; // first run: no signup trigger, so the script must insert profiles itself
  let s1 = await seed();
  check(s1.status === 0 && /Done\./.test(s1.stdout), "seed run 1 (no signup trigger) succeeds" + (s1.status === 0 ? "" : " :: " + (s1.stderr || s1.stdout).slice(0, 300)));
  const idsAfterFirst = new Map(emails);
  check(db.profiles.length === 8 && db.profiles.filter((p) => p.role === "faculty").length === 1, "8 profiles created (1 faculty, 7 students), inserted by the script");
  check(db.projects.length === 7 && db.blueprints.length === 7 && db.progress_updates.length === 13 && db.chat_messages.length === 6 && db.documents.length === 1, "7 projects, 7 blueprints, 13 updates, 6 chat messages, 1 document");
  check(db.blueprints.filter((b) => b.milestones && b.risks && b.tech_stack && b.scope).length === 6 && db.blueprints.filter((b) => !b.milestones).length === 1, "6 complete blueprints and 1 planning-only blueprint");
  check(db.profiles.filter((p) => p.role === "student").every((p) => p.skill_level === "intermediate" && Object.keys(p.skills).length >= 3 && p.hours_per_week === 5), "student profiles carry skills, level and hours");

  triggerOn = true; // second run: users exist, trigger is on
  const s2 = await seed();
  check(s2.status === 0, "seed run 2 (users already exist) succeeds");
  check(db.profiles.length === 8 && db.projects.length === 7 && db.blueprints.length === 7 && db.progress_updates.length === 13 && db.chat_messages.length === 6 && db.documents.length === 1, "re-running rebuilds the demo data without duplicating anything");
  check([...emails].every(([e, id]) => idsAfterFirst.get(e) === id) && emails.size === 8, "re-running reuses the same user accounts");

  /* ---------------- start the real app ---------------- */
  child = spawn("node", ["node_modules/next/dist/bin/next", "start", "-p", "3059"], {
    env: { ...process.env, GEMINI_BASE_URL: "http://127.0.0.1:8797", GEMINI_API_KEYS: "AIzaE2E_KEY_ONE", GEMINI_MODEL: "fake", NODE_ENV: "production" },
    stdio: "ignore",
  });
  for (let i = 0; i < 40; i++) { try { const r = await fetch(`${BASE}/login`); if (r.ok) break; } catch {} await new Promise((r) => setTimeout(r, 500)); }

  const cookieFor = (uid: string) => {
    const session = { access_token: `fake.jwt.${uid}`, refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: authUser(uid) };
    return `sb-127-auth-token=base64-${Buffer.from(JSON.stringify(session)).toString("base64url")}`;
  };
  const facultyId = emails.get("faculty.demo@example.com")!;
  const studentId = (name: string) => emails.get(`${name}.demo@example.com`)!;
  const projectOf = (name: string) => db.projects.find((p) => p.student_id === studentId(name))!;
  const F = cookieFor(facultyId);
  const STUDENT = cookieFor(studentId("meera"));
  const get = (path: string, cookie?: string) => fetch(BASE + path, { headers: cookie ? { cookie } : {}, redirect: "manual" });
  const text = async (r: Response) => (await r.text()).replace(/<!-- -->/g, "");
  const post = async (path: string, body: unknown, cookie?: string) => {
    const r = await fetch(BASE + path, { method: "POST", headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) });
    return { status: r.status, json: (await r.json().catch(() => ({}))) as any };
  };
  const loc = (r: Response) => r.headers.get("location") ?? "";

  /* ---------------- who can open what ---------------- */
  let r = await get("/faculty");
  check(r.status === 307 && loc(r).includes("/login"), "anonymous /faculty -> /login");
  r = await get("/faculty", STUDENT);
  check(r.status === 307 && loc(r).endsWith("/dashboard"), "student opening /faculty is sent to their dashboard");
  r = await get(`/faculty/${projectOf("rahul").id}`, STUDENT);
  check(r.status === 307 && loc(r).endsWith("/dashboard"), "student opening a faculty project page is sent to their dashboard");
  r = await get("/dashboard", F);
  check(r.status === 307 && loc(r).endsWith("/faculty"), "faculty opening the student dashboard is sent to /faculty");

  /* ---------------- faculty list ---------------- */
  r = await get("/faculty", F);
  let html = await text(r);
  check(r.status === 200 && html.includes("Faculty dashboard, Dr.") && html.includes("Refresh summaries"), "faculty dashboard renders for faculty");
  const names = ["Sneha Iyer", "Arjun Das", "Rahul Verma", "Divya Menon", "Meera Nair", "Kavya Reddy", "Imran Khan"];
  check(names.every((n) => html.includes(n)), "all 7 students are listed");
  check(["All (7)", "At risk (2)", "Needs attention (2)", "On track (2)", "Planning (1)"].every((t) => html.includes(t)), "filter buttons show the right counts: 2 at risk, 2 need attention, 2 on track, 1 planning");
  const at = (n: string) => html.indexOf(n);
  check(at("Sneha Iyer") < at("Arjun Das") && Math.max(at("Sneha Iyer"), at("Arjun Das")) < Math.min(at("Rahul Verma"), at("Divya Menon")) && Math.max(at("Rahul Verma"), at("Divya Menon")) < Math.min(at("Meera Nair"), at("Kavya Reddy")) && Math.max(at("Meera Nair"), at("Kavya Reddy")) < at("Imran Khan"), "rows are ordered at risk, needs attention, on track, planning (longest silence first)");
  check(html.includes("17 days ago") && html.includes("Today") === false || html.includes("17 days ago"), "last-update column shows relative days");
  check(html.includes("No progress update for 17 days") && html.includes("Far behind plan: 15% reported against 50% planned") && html.includes("High-risk item due soon: OAuth login is new to the team"), "the top flag explains each status");
  check(html.includes("Smart Attendance Tracker") && html.includes(`/faculty/${projectOf("meera").id}`), "project titles link to the detail page");
  check(html.includes("How health is decided"), "the page explains how health is decided");

  /* ---------------- the health API ---------------- */
  const rahul = projectOf("rahul"), sneha = projectOf("sneha"), arjun = projectOf("arjun"), imran = projectOf("imran");
  check((await post("/api/faculty/health", { projectId: rahul.id })).status === 401, "health API without login -> 401");
  check((await post("/api/faculty/health", { projectId: rahul.id }, STUDENT)).status === 403, "health API as a student -> 403");
  check((await post("/api/faculty/health", { projectId: "nope" }, F)).status === 400, "health API with a bad id -> 400");
  check((await post("/api/faculty/health", { projectId: randomUUID() }, F)).status === 404, "health API with an unknown project -> 404");
  let h = await post("/api/faculty/health", { projectId: imran.id }, F);
  check(h.status === 409 && h.json.code === "NO_PLAN", "project without a finished plan -> 409");
  check(glog.length === 0, "no AI call for rejected requests");

  // AI note (Rahul: amber)
  h = await post("/api/faculty/health", { projectId: rahul.id }, F);
  check(h.status === 200 && h.json.source === "ai" && h.json.health.status === "amber" && h.json.health.summary.split("\n").length === 3 && !h.json.aiError, "AI note: source ai, status amber, three lines");
  check(h.json.health.flags[0].startsWith("Behind plan: 30% reported against 50% planned") && h.json.health.flags.some((f: string) => f.startsWith("Blockers reported: Calendar API quota")) && !h.json.health.flags.includes("ignored by the server"), "flags come from the rules, not from the AI");
  const savedRahul = db.projects.find((p) => p.id === rahul.id)!.health;
  check(savedRahul?.status === "amber" && savedRahul.source === "ai" && typeof savedRahul.generated_at === "string" && savedRahul.summary === h.json.health.summary, "note saved in projects.health with source and time");
  const p1 = glog[0].prompt;
  check(p1.includes("Status (final, decided by rules): amber") && p1.includes("Rahul Verma") && p1.includes("Event list works. Calendar import is slow.") && p1.includes("Planned overall progress by now: 50%"), "prompt had the status, student, update text and planned progress");

  // AI answers with the wrong status first (Sneha: red)
  gemMode = "wrong-status-first";
  const before = glog.length;
  h = await post("/api/faculty/health", { projectId: sneha.id }, F);
  const calls = glog.slice(before);
  check(h.status === 200 && h.json.source === "ai" && h.json.health.status === "red" && calls.length === 2 && calls[1].prompt.includes('status must be exactly "red"'), "an AI status that disagrees with the rules is rejected and retried once");

  // AI out of quota (Arjun: red) -> rules note
  gemMode = "quota";
  h = await post("/api/faculty/health", { projectId: arjun.id }, F);
  check(h.status === 200 && h.json.source === "rules" && h.json.aiError?.code === "KEYS_EXHAUSTED" && h.json.health.status === "red", "AI out of quota: the built-in rules note is saved, status still red");
  check(/^Library Seat Booking: at risk in week 4 of 8\.\nReported 15% against 50% planned \(35 points behind\); last update 1 day ago\.\nContact the student this week/.test(h.json.health.summary), "the rules note has three lines with exact numbers");
  check(db.projects.find((p) => p.id === arjun.id)!.health?.source === "rules", "the rules note is saved too");

  // useAi false never calls the AI
  gemMode = "ok";
  const calls0 = glog.length;
  h = await post("/api/faculty/health", { projectId: rahul.id, useAi: false }, F);
  check(h.status === 200 && h.json.source === "rules" && !h.json.aiError && glog.length === calls0, "useAi=false: rules note, no AI call");

  /* ---------------- refresh everything like the button does ---------------- */
  const assessable = db.projects.filter((p) => p.id !== imran.id).map((p) => p.id);
  const results: any[] = [];
  for (const id of assessable) results.push(await post("/api/faculty/health", { projectId: id }, F));
  check(results.every((x) => x.status === 200 && x.json.source === "ai") && db.projects.filter((p) => p.health?.source === "ai").length === 6, "refreshing all 6 assessable projects writes 6 AI notes");
  check(db.projects.find((p) => p.id === imran.id)!.health == null, "the planning project is left alone");

  r = await get("/faculty", F);
  html = await text(r);
  check(html.includes("Mentor note") && !html.includes("(outdated)") && html.includes("Crop Disease Detector is behind plan."), "list shows the saved mentor notes");

  // make one stored note disagree with today's status
  db.projects.find((p) => p.id === sneha.id)!.health.status = "green";
  html = await text(await get("/faculty", F));
  check(html.includes("Mentor note (outdated)") && html.includes("Written before the status changed"), "a note written for a different status is marked outdated");

  /* ---------------- detail page ---------------- */
  const meera = projectOf("meera");
  r = await get(`/faculty/${meera.id}`, F);
  html = await text(r);
  check(r.status === 200 && html.includes("Smart Attendance Tracker") && html.includes("Meera Nair") && html.includes("Computer Science (CSE)") && html.includes("On track"), "detail page: title, student, branch and health badge");
  check(html.includes("Project health") && html.includes("Refresh summary") && html.includes("Planned by now") && html.includes("Days since update") && html.includes("Plan version"), "detail page: health card with signals and refresh button");
  check(html.includes("Attendance marking works on mobile.") && html.includes("Week 3 · 42% complete"), "detail page: progress updates");
  check(html.includes("Recent mentor conversation") && html.includes("Read-only") && html.includes("Last week you planned the marking screen") && html.includes("Student") && html.includes("Mentor"), "detail page: read-only conversation");
  check(html.includes("Blueprint") && html.includes("Feasibility") && html.includes("Timeline") && html.includes("Risks"), "detail page: blueprint tabs");
  check(html.includes("Synopsis") && html.includes("<details") && html.includes("Smart Attendance Tracker") && html.includes("Problem Statement"), "detail page: saved documents shown and expandable");
  check(html.includes("Progress over time") && html.includes("Line chart of planned versus reported project progress"), "detail page: progress chart");

  html = await text(await get(`/faculty/${rahul.id}`, F));
  check(html.includes("Needs attention") && html.includes("Blockers: Calendar API quota") && html.includes("Behind plan: 30% reported against 50% planned"), "detail page for an amber project: badge, blockers and flags");
  check(html.includes("written by AI") || html.includes("from the built-in rules"), "detail page says where the note came from");

  r = await get(`/faculty/${imran.id}`, F);
  html = await text(r);
  check(r.status === 200 && html.includes("has not finished the blueprint") && html.includes("Planning") && !html.includes("Refresh summary"), "planning project: explains there is nothing to assess, no refresh button");
  check((await get(`/faculty/${randomUUID()}`, F)).status === 404 && (await get("/faculty/not-a-uuid", F)).status === 404, "unknown or invalid project id -> 404");

  /* ---------------- student side: transparency notice ---------------- */
  r = await get(`/projects/${meera.id}/chat`, STUDENT);
  html = await text(r);
  check(r.status === 200 && html.includes("Your faculty mentor can read this conversation and your progress updates."), "student chat page tells the student that faculty can read the conversation");
} catch (e) {
  failures++;
  console.log("FAIL unexpected error:", e);
} finally {
  child?.kill("SIGTERM");
  supa.close();
  gem.close();
  console.log(failures === 0 ? "\nALL E2E CHECKS PASSED" : `\n${failures} E2E CHECK(S) FAILED`);
  process.exit(failures === 0 ? 0 : 1);
}
