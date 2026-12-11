/**
 * Creates demo accounts and projects so the faculty dashboard has something to show.
 *
 *   npx tsx --env-file=.env.local scripts/seed-demo.ts
 *
 * Needs NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env.local (Node 20.6+).
 * Safe to run again: it only touches the demo accounts below (all @example.com) and rebuilds their
 * projects each time. It never calls the AI, so it costs no Gemini quota.
 *
 * Accounts (password: Demo@12345, or set DEMO_PASSWORD):
 *   faculty.demo@example.com   - faculty
 *   meera.demo@example.com     - on track          rahul.demo@example.com  - needs attention (behind)
 *   sneha.demo@example.com     - at risk (silent)  arjun.demo@example.com  - at risk (far behind, replanned)
 *   kavya.demo@example.com     - on track (ahead)  divya.demo@example.com  - needs attention (risk due)
 *   imran.demo@example.com     - still planning
 *
 * Use it on a development project, not on real student data.
 */
import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !serviceKey) {
  console.error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY. Run with --env-file=.env.local");
  process.exit(1);
}

const supabase = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
const PASSWORD = process.env.DEMO_PASSWORD ?? "Demo@12345";
const DAY = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString();

/* ------------------------------------------------------------------ */
/* Sample blueprint (valid for every agent schema; written by hand)    */
/* ------------------------------------------------------------------ */

function blueprint(title: string, risk1: { probability: "high" | "medium"; impact: "high" | "medium"; week: number; title: string }) {
  const rubric = (s: number, why: string) => ({ score: s, justification: why });
  const weeks = Array.from({ length: 8 }, (_, i) => ({
    week: i + 1,
    title: ["Setup and design", "Data model", "Core feature 1", "Core feature 2", "Integration", "Polish and fixes", "Testing", "Report and demo"][i],
    tasks:
      i === 7
        ? ["Run final testing", "Write the project report", "Prepare and rehearse the demo"]
        : [`Build part ${i + 1}A of ${title}`, `Build part ${i + 1}B of ${title}`, "Write short notes in the project log"],
    deliverable: i === 7 ? "Final report and demo" : `Working increment ${i + 1}`,
    estimated_hours: 5,
    depends_on: i === 0 ? [] : [i],
  }));
  const categories = ["technical", "skill_gap", "schedule", "scope", "resource", "dependency"];
  return {
    feasibility: {
      score: 7,
      verdict: "feasible",
      rubric: {
        technical_difficulty: rubric(3, "Within reach with the planned tools."),
        skill_match: rubric(4, "Most needed skills are already rated 3 or higher."),
        time_fit: rubric(3, "Fits the available hours with some buffer."),
        resource_availability: rubric(5, "All tools have free tiers."),
        novelty: rubric(3, "Useful and clearly scoped."),
      },
      strengths: ["Clear users", "Free tools"],
      concerns: [{ issue: "Some tools are new", evidence: "Cloud/deployment is rated 2/5" }],
      recommended_adjustments: ["Keep stretch features optional"],
      reduced_scope_alternative: null,
    },
    scope: {
      title,
      problem_statement: `Students and staff currently handle this by hand. ${title} will give them one simple place to do it.`,
      objectives: ["Build the core workflow", "Make it easy to use", "Deliver a tested prototype and report"],
      in_scope: ["Core workflow", "Simple login", "Basic reports"],
      out_of_scope: ["Payments", "Native mobile apps"],
      deliverables: ["Working prototype", "Source code", "Project report", "Final demo"],
      mvp_features: ["Create and view records", "Role-based login", "Simple dashboard"],
      stretch_features: ["Email reminders"],
    },
    tech_stack: {
      summary: "A simple web stack the student already knows, hosted on free tiers.",
      items: [
        { category: "Frontend", choice: "React with Next.js", reasoning: "The student rated React 4/5.", alternatives: [{ name: "Vue", reason_rejected: "Not rated by the student." }] },
        { category: "Database", choice: "Supabase (PostgreSQL)", reasoning: "Free tier with built-in login.", alternatives: [{ name: "MongoDB", reason_rejected: "SQL is rated higher." }] },
        { category: "Hosting / Deployment", choice: "Vercel", reasoning: "Free and simple for Next.js.", alternatives: [{ name: "Render", reason_rejected: "Sleeps when idle." }] },
        { category: "Version control & collaboration", choice: "Git and GitHub", reasoning: "Standard and free.", alternatives: [{ name: "GitLab", reason_rejected: "Team already uses GitHub." }] },
      ],
    },
    milestones: { total_weeks: 8, weeks },
    risks: {
      overall_risk_level: risk1.probability === "high" && risk1.impact === "high" ? "high" : "medium",
      risks: categories.map((category, i) => ({
        id: `R${i + 1}`,
        title: i === 0 ? risk1.title : `${category.replace("_", " ")} risk ${i + 1}`,
        category,
        probability: i === 0 ? risk1.probability : "medium",
        impact: i === 0 ? risk1.impact : "medium",
        mitigation: "Try the risky part early in a small spike and ask the mentor if it takes more than a day.",
        early_warning_signs: "The related task is still open at the end of its week.",
        relevant_week: i === 0 ? risk1.week : 3,
      })),
    },
  };
}

/* ------------------------------------------------------------------ */
/* Scenarios                                                           */
/* ------------------------------------------------------------------ */

type Update = { week: number; pct: number; summary: string; blockers?: string[]; daysAgo: number };
type Scenario = {
  email: string;
  name: string;
  branch: string;
  skills: Record<string, number>;
  title: string | null;
  idea: string;
  createdDaysAgo: number;
  /** false = only the feasibility step finished (shows as "Planning") */
  hasPlan: boolean;
  version?: number;
  risk?: Parameters<typeof blueprint>[1];
  updates: Update[];
  chat?: { role: "user" | "assistant"; content: string; daysAgo: number }[];
  doc?: boolean;
};

const skillsA = { "HTML/CSS": 4, JavaScript: 4, React: 3, "Node.js": 3, SQL: 3, Git: 3, Python: 2, "Cloud/deployment": 2 };
const skillsB = { JavaScript: 3, React: 3, SQL: 2, Git: 3, Python: 3, APIs: 3, "ML basics": 2 };
const medRisk = { probability: "high" as const, impact: "medium" as const, week: 3, title: "Login integration takes longer than planned" };

const SCENARIOS: Scenario[] = [
  {
    email: "meera.demo@example.com", name: "Meera Nair", branch: "Computer Science (CSE)", skills: skillsA,
    title: "Smart Attendance Tracker", idea: "A web app where teachers mark attendance on a phone and students see their percentage.",
    createdDaysAgo: 25, hasPlan: true, risk: medRisk,
    updates: [
      { week: 1, pct: 12, summary: "Repository, database and wireframes ready.", daysAgo: 23 },
      { week: 2, pct: 25, summary: "Login and class list finished.", daysAgo: 16 },
      { week: 3, pct: 42, summary: "Attendance marking works on mobile.", daysAgo: 3 },
    ],
    chat: [
      { role: "user", content: "Weekly check-in: let's review how my week went.", daysAgo: 3 },
      { role: "assistant", content: "Last week you planned the marking screen and the percentage report. How did the marking screen go, and what got in the way?", daysAgo: 3 },
      { role: "user", content: "Marking works on my phone now. The report is next.", daysAgo: 3 },
      { role: "assistant", content: "Good progress. Start the report with one class and one student, then widen it. What is your plan for testing it with real data?", daysAgo: 3 },
    ],
    doc: true,
  },
  {
    email: "rahul.demo@example.com", name: "Rahul Verma", branch: "Information Technology", skills: skillsB,
    title: "Campus Event Finder", idea: "An app that lists college events and lets students register and get reminders.",
    createdDaysAgo: 25, hasPlan: true, risk: medRisk,
    updates: [
      { week: 1, pct: 10, summary: "Setup done, design half finished.", daysAgo: 22 },
      { week: 3, pct: 30, summary: "Event list works. Calendar import is slow.", blockers: ["Calendar API quota"], daysAgo: 2 },
    ],
  },
  {
    email: "sneha.demo@example.com", name: "Sneha Iyer", branch: "AI & Data Science", skills: skillsB,
    title: "Crop Disease Detector", idea: "Detect leaf diseases from phone photos using a pretrained model and show treatment tips.",
    createdDaysAgo: 30, hasPlan: true, risk: { probability: "high", impact: "high", week: 4, title: "Model accuracy is too low on phone photos" },
    updates: [
      { week: 1, pct: 12, summary: "Dataset downloaded and explored.", daysAgo: 28 },
      { week: 2, pct: 20, summary: "Pretrained model loads; accuracy untested.", daysAgo: 17 },
    ],
  },
  {
    email: "arjun.demo@example.com", name: "Arjun Das", branch: "Computer Science (CSE)", skills: skillsA,
    title: "Library Seat Booking", idea: "Students reserve study seats in the library and staff see live occupancy.",
    createdDaysAgo: 25, hasPlan: true, version: 2, risk: medRisk,
    updates: [
      { week: 2, pct: 10, summary: "Only the database tables are done.", blockers: ["Exam week", "OAuth bug"], daysAgo: 14 },
      { week: 3, pct: 15, summary: "Login still not working reliably.", blockers: ["OAuth bug"], daysAgo: 1 },
    ],
    chat: [
      { role: "user", content: "I am very behind because of exams and the login bug.", daysAgo: 14 },
      { role: "assistant", content: "That is okay, and thank you for saying so. I am adjusting your plan to fit the time left. Which part of the login fails: sign-in or sign-up?", daysAgo: 14 },
    ],
  },
  {
    email: "kavya.demo@example.com", name: "Kavya Reddy", branch: "Computer Science (CSE)", skills: skillsA,
    title: "Study Planner App", idea: "A planner that turns exam dates and subjects into a weekly timetable.",
    createdDaysAgo: 25, hasPlan: true, risk: medRisk,
    updates: [
      { week: 2, pct: 30, summary: "Timetable generator works for one subject.", daysAgo: 10 },
      { week: 3, pct: 55, summary: "Multiple subjects and reminders done.", daysAgo: 1 },
    ],
  },
  {
    email: "divya.demo@example.com", name: "Divya Menon", branch: "Information Technology", skills: skillsB,
    title: "Lab Equipment Booking", idea: "Students book lab equipment slots and faculty approve them.",
    createdDaysAgo: 10, hasPlan: true, risk: { probability: "high", impact: "high", week: 2, title: "OAuth login is new to the team" },
    updates: [{ week: 1, pct: 12, summary: "Repository and tables ready.", daysAgo: 7 }, { week: 2, pct: 24, summary: "Booking form works.", daysAgo: 2 }],
  },
  {
    email: "imran.demo@example.com", name: "Imran Khan", branch: "Civil", skills: { "HTML/CSS": 3, JavaScript: 2, Git: 2 },
    title: null, idea: "A portal where hostel students report problems and track the repair status.",
    createdDaysAgo: 4, hasPlan: false, updates: [],
  },
];

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

async function ensureUser(email: string, fullName: string, role: "student" | "faculty"): Promise<string> {
  const { data, error } = await supabase.auth.admin.createUser({
    email,
    password: PASSWORD,
    email_confirm: true,
    user_metadata: { full_name: fullName, role },
  });
  if (data?.user) return data.user.id;

  if (error && /already|registered|exists/i.test(error.message)) {
    for (let page = 1; page <= 20; page++) {
      const list = await supabase.auth.admin.listUsers({ page, perPage: 200 });
      const found = list.data?.users.find((u) => u.email?.toLowerCase() === email);
      if (found) return found.id;
      if (!list.data || list.data.users.length < 200) break;
    }
  }
  throw new Error(`Could not create or find ${email}: ${error?.message ?? "unknown error"}`);
}

async function saveProfile(id: string, fields: Record<string, unknown>) {
  // The signup trigger normally created the row already; insert it if it did not
  const { data, error } = await supabase.from("profiles").update(fields).eq("id", id).select("id");
  if (error) throw new Error(`profiles update: ${error.message}`);
  if (!data || data.length === 0) {
    const ins = await supabase.from("profiles").insert({ id, ...fields });
    if (ins.error) throw new Error(`profiles insert: ${ins.error.message}`);
  }
}

function must<T>(res: { data: T | null; error: { message: string } | null }, what: string): T {
  if (res.error || res.data === null) throw new Error(`${what}: ${res.error?.message ?? "no data"}`);
  return res.data;
}

const SYNOPSIS = `# Smart Attendance Tracker

**Submitted by:** Meera Nair, Computer Science (CSE), Year 3

**Duration:** 8 weeks

## 1. Introduction
Attendance in many classes is still taken on paper and counted by hand at the end of the month. This project will build a web application that makes marking and checking attendance quick for teachers and transparent for students.

## 2. Problem Statement
Teachers lose class time marking attendance, and students cannot see their percentage until it is too late to correct it.

## 3. Objectives
1. Build a mobile-friendly attendance marking screen.
2. Show each student their attendance percentage.
3. Deliver a tested prototype with a report and a demo.

## 4. Scope
### In Scope
- Teacher login and class lists
- Marking attendance on a phone
### Out of Scope
- Biometric attendance
- Native mobile apps

## 5. Proposed Methodology
The project will follow an MVP-first approach with a checkable deliverable at the end of each week.

## 6. Technology Stack
| Category | Technology | Purpose |
| --- | --- | --- |
| Frontend | React with Next.js | Marking and report screens |
| Database | Supabase | Users, classes and attendance |

## 7. Expected Outcomes
- A working prototype, source code, a report and a demo

## 8. Project Timeline
| Week | Focus | Deliverable |
| --- | --- | --- |
| 1 | Setup and design | Repository and wireframes |
| 8 | Report and demo | Final report and demo |
`;

/* ------------------------------------------------------------------ */
/* Run                                                                 */
/* ------------------------------------------------------------------ */

(async () => {
  console.log("Seeding demo data...");

  const facultyId = await ensureUser("faculty.demo@example.com", "Dr. Anita Sharma", "faculty");
  await saveProfile(facultyId, { full_name: "Dr. Anita Sharma", role: "faculty" });
  console.log("  faculty.demo@example.com ready");

  for (const s of SCENARIOS) {
    const id = await ensureUser(s.email, s.name, "student");
    await saveProfile(id, {
      full_name: s.name, role: "student", branch: s.branch, year: 3,
      skill_level: "intermediate", skills: s.skills, hours_per_week: 5, team_size: 1,
    });

    // Rebuild this student's projects from scratch (children are removed by the cascade)
    const del = await supabase.from("projects").delete().eq("student_id", id);
    if (del.error) throw new Error(`delete projects: ${del.error.message}`);

    const project = must(
      await supabase
        .from("projects")
        .insert({
          student_id: id,
          idea_text: s.idea,
          title: s.hasPlan ? s.title : null,
          status: s.hasPlan ? "active" : "planning",
          current_stage: s.hasPlan ? "blueprint_ready" : "feasibility_done",
          duration_weeks: 8,
          created_at: ago(s.createdDaysAgo),
        })
        .select("id")
        .single(),
      `insert project for ${s.email}`
    ) as { id: string };

    const bp = blueprint(s.title ?? "Project", s.risk ?? medRisk);
    const bpRow = s.hasPlan
      ? { project_id: project.id, ...bp, version: s.version ?? 1 }
      : { project_id: project.id, feasibility: bp.feasibility, version: 1 };
    const bpRes = await supabase.from("blueprints").insert(bpRow);
    if (bpRes.error) throw new Error(`insert blueprint: ${bpRes.error.message}`);

    if (s.updates.length > 0) {
      const res = await supabase.from("progress_updates").insert(
        s.updates.map((u) => ({
          project_id: project.id, week: u.week, completion_pct: u.pct, summary: u.summary,
          blockers: u.blockers ?? [], created_at: ago(u.daysAgo),
        }))
      );
      if (res.error) throw new Error(`insert progress: ${res.error.message}`);
    }

    if (s.chat?.length) {
      const res = await supabase.from("chat_messages").insert(
        s.chat.map((m, i) => ({
          project_id: project.id, role: m.role, content: m.content,
          created_at: new Date(Date.now() - m.daysAgo * DAY + i * 1000).toISOString(),
        }))
      );
      if (res.error) throw new Error(`insert chat: ${res.error.message}`);
    }

    if (s.doc) {
      const res = await supabase.from("documents").insert({ project_id: project.id, type: "synopsis", content: SYNOPSIS, created_at: ago(2) });
      if (res.error) throw new Error(`insert document: ${res.error.message}`);
    }

    console.log(`  ${s.email.padEnd(26)} ${s.hasPlan ? "project + plan" : "project (planning)"}${s.updates.length ? `, ${s.updates.length} updates` : ""}`);
  }

  console.log(`\nDone. Log in at /login with password ${PASSWORD}`);
  console.log("  Faculty: faculty.demo@example.com   Student example: meera.demo@example.com");
  console.log("Then press 'Refresh summaries' on the faculty dashboard to write the mentor notes.");
})().catch((e) => {
  console.error("\nSeeding failed:", e instanceof Error ? e.message : e);
  process.exit(1);
});
