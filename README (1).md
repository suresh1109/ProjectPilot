# AI Academic Project Mentor

An agentic web platform that guides a student through a whole academic project. The student writes a rough idea in two or three lines. A pipeline of AI agents then checks feasibility, defines the scope, recommends free technologies, plans the weeks and lists the risks, with no further prompting. After that the student talks to a mentor chat for weekly check-ins, the plan adjusts itself when the student falls behind, and documents (synopsis, methodology, progress report) can be generated and downloaded as Word files. Faculty get a dashboard that shows the health of every project.

Everything runs on free tiers: Next.js, Supabase, Vercel and the Gemini API (with automatic switching between several API keys).

---

## What it does

| Module from the project statement | Where it lives |
| --- | --- |
| 1. Student profile and skill assessment | `/onboarding`, `components/SkillForm.tsx`, `lib/skills.ts` |
| 2. Idea submission and feasibility agent | `/projects/new`, `lib/agents/feasibility.ts` |
| 3. Scope and technology stack agents | `lib/agents/scope.ts`, `lib/agents/techstack.ts` |
| 4. Milestone and timeline agent | `lib/agents/milestone.ts` |
| 5. Risk assessment and mitigation agent | `lib/agents/risk.ts` |
| 6. Conversational mentor | `/projects/[id]/chat`, `lib/agents/mentor.ts`, `/api/replan` |
| 7. Documentation and report generation | `/projects/[id]/docs`, `lib/agents/documents.ts`, `lib/markdownToDocx.ts` |
| 8. Faculty monitoring dashboard | `/faculty`, `/faculty/[id]`, `lib/health.ts`, `lib/agents/faculty.ts` |

### Highlights

- **Feasibility is judged against the student's real skills, hours and team size**, with evidence for every concern and a concrete reduced scope when an idea is too big.
- **Every agent answer is validated** with Zod. A wrong answer is sent back once with the exact list of problems. Plans are checked against hard rules (right number of weeks, no week above the team's capacity, dependencies only on earlier weeks, a final week for testing and the demo).
- **The plan adjusts itself.** A progress update that is 20 or more points behind the plan, a long blocker or a scope change triggers a replan that keeps finished weeks and moves the rest.
- **Several Gemini keys, one pool.** An invalid, expired or exhausted key is paused and the same request is retried with the next key.
- **Faculty health is rule based and explainable.** The AI only writes a three-line note; if it is unavailable a rule-based note is used.

---

## How it fits together

```mermaid
flowchart LR
  subgraph Browser["Browser"]
    S["Student pages: dashboard, new project, blueprint, chat, documents"]
    F["Faculty pages: dashboard, project detail"]
  end
  subgraph App["Next.js app on Vercel"]
    MW["Middleware: login and role redirects"]
    API["API routes: agents, chat, replan, docs, faculty health, profile"]
    AG["Agents: feasibility, scope, tech stack, milestone, risk, mentor, documents, faculty note"]
    GW["Gemini wrapper: JSON mode, Zod validation, retry, key rotation"]
  end
  DB[("Supabase: Postgres, Auth, Row Level Security")]
  LLM["Gemini API"]
  S --> MW
  F --> MW
  MW --> API
  API --> AG
  AG --> GW
  GW --> LLM
  API <--> DB
```

Building a blueprint (each agent is its own request, so no single request gets close to a serverless time limit):

```mermaid
sequenceDiagram
  actor St as Student
  participant UI as Browser
  participant API as Agent API
  participant DB as Supabase
  participant G as Gemini
  St->>UI: Submit idea (2 to 3 lines)
  loop feasibility, scope, tech stack, milestone, risk
    UI->>API: POST projectId
    API->>DB: Load profile, project and blueprint so far
    API->>G: Prompt and expected JSON shape
    G-->>API: JSON answer
    API->>API: Validate with Zod (one rewrite if invalid)
    API->>DB: Save this section
    API-->>UI: Result
  end
  UI-->>St: Blueprint with five tabs
```

---

## Tech stack

| Layer | Choice | Why |
| --- | --- | --- |
| Web app | Next.js (App Router) and TypeScript | One codebase for pages and API routes |
| UI | Tailwind CSS, Recharts | Plain and fast, no component library to install |
| Database and login | Supabase (Postgres, Auth, Row Level Security) | Free tier, students see only their own data |
| AI | Gemini API via `@google/genai`, several keys | Free tier, JSON mode, automatic key switching |
| Validation | Zod | Every AI answer and every request body is checked |
| Documents | `docx` | Real Word files (lists, tables, page numbers) |
| Hosting | Vercel | Free tier, matches Next.js |

---

## Getting started

You need Node.js 20.6 or newer, a free Supabase project and one or more free Gemini API keys from Google AI Studio.

### 1. Install

This folder is a complete project, nothing else to create.

```bash
npm install
```

### 2. Create the database

In the Supabase dashboard open **SQL Editor**, paste all of `supabase/schema.sql` and run it. Then go to **Authentication → Providers → Email** and turn off "Confirm email" while developing.

### 3. Add your keys

Copy `.env.local.example` to `.env.local` and fill it in:

| Variable | What it is |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase, Project Settings, API |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase, same page. Server only. Never expose it |
| `GEMINI_API_KEYS` | Three or four keys separated by commas |
| `GEMINI_KEY_STRATEGY` | `failover` (default) or `round_robin` |
| `GEMINI_MODEL` | The current free Flash model name from Google AI Studio |
| `REPLAN_COOLDOWN_MS` | Optional. Minimum time between automatic replans (default 5 minutes) |

> Keys created in the same Google Cloud project share one quota. For real extra capacity create each key in a different project or account.

### 4. Run it

```bash
npm run dev
```

Open http://localhost:3000, sign up as a student, rate your skills and submit an idea.

### 5. Optional demo data for the faculty dashboard

```bash
npm run seed
```

This creates `faculty.demo@example.com` and seven demo students (password `Demo@12345`). Use a development project, not real data.

---

## Scripts and tests

All commands run with `npm run <name>`:

| Command | What it does |
| --- | --- |
| `dev`, `build`, `start` | The usual Next.js commands |
| `typecheck` | TypeScript check of the whole project |
| `seed` | Demo accounts and projects for the faculty dashboard (no AI calls) |
| `test:agents` | Feasibility and scope agents on three sample ideas (real Gemini) |
| `test:pipeline` | The full five-agent pipeline on sample ideas with PASS/FAIL checks (real Gemini) |
| `evaluate` | **The evaluation run for your report.** Ten ideas (6 realistic, 2 borderline, 2 unrealistic) through all five agents. Writes `tests/results/results.csv`, a readable report, the full JSON and a summary. Options: `-- --only=1,9`, `-- --limit=3`, `-- --delay=8000`, `-- --resume` |
| `verify` | **The verification suite** (see below). Offline, free, no keys needed |

A full `evaluate` run is about 50 AI calls and takes roughly 10 to 15 minutes with the default pause. If every key runs out of quota it stops cleanly and `--resume` continues later. Score the results with `tests/evaluation-rubric.md` and `tests/scoring-sheet.csv`.

### The verification suite (`npm run verify`)

16 test files, 445 checks, in `tests/verification/`. It starts its own fake Supabase and fake Gemini, so it needs no internet, no keys and no database, and it builds the app into a separate `.next-verify` folder so your normal build and your `.env.local` are never touched.

| Files | What they cover |
| --- | --- |
| 01 to 04 | API key rotation and the Gemini wrapper, agent schemas and prompts, skills and profile rules, the pipeline runner |
| 05, 07, 09, 11, 12 | The screens in a simulated browser: blueprint tabs, mentor chat, documents, faculty dashboard, error pages |
| 06, 08, 10 | Progress and replan rules, Markdown and document logic, faculty health rules |
| 13 to 15 | End to end: the real built app against the fakes (chat and replanning, documents and Word export, the faculty dashboard and the demo-data script) |
| 16 | The evaluation runner itself (output files, resume, errors) |

`npm run verify -- --fast` runs only the quick tests (about 40 seconds, no build). `npm run verify -- 13 15` runs selected files. Tested on Linux; on Windows use WSL or Git Bash.

The suite proves the code behaves as designed. It cannot tell you how good the real model's answers are; that is what `evaluate` and the rubric are for.

---

## How the agents work

1. **Pipeline.** Feasibility, scope, technology stack, milestone plan, risk assessment. Each step reads the saved output of the earlier steps from the database. If feasibility says "not feasible", the student chooses to continue with the reduced scope or to edit the idea.
2. **Structured output.** Every agent returns JSON that must match its Zod schema, plus rules that depend on the project (exact number of weeks, weekly hour limit, valid dependencies, risk count and categories). The first invalid answer is returned to the model with the list of problems; a second invalid answer becomes a clear error with a Retry button.
3. **Key rotation.** `lib/geminiKeys.ts` pools the keys. Invalid or expired keys are paused for 24 hours, exhausted keys for 90 seconds (doubling, up to 1 hour), and the request moves to the next key. Temporary Google errors are retried with backoff.
4. **Mentor and replanning.** The chat route saves the conversation and any progress update, then decides whether a replan is needed. The browser then calls `/api/replan` for the milestone agent and the risk agent, one request each.
5. **Documents.** Written from the saved blueprint and progress updates only. The prompts forbid invented facts, planned work is written in the future tense, and the progress table is calculated by the app, not by the AI.

---

## How faculty health is decided

| Status | When (any one is enough) |
| --- | --- |
| At risk | No progress update for 14 or more days, 30 or more points behind the plan, or the planned duration is over with under 90% reported |
| Needs attention | 15 to 29 points behind, no update for 8 to 13 days, a high-probability and high-impact risk due this or next week, or blockers while 10 or more points behind |
| On track | None of the above |
| Planning | The blueprint is not finished yet |

"Points" compare the progress the student reported with the progress the plan expects by now (from the planned hours). All thresholds are in one object, `THRESHOLDS`, in `lib/health.ts`.

---

## Deploying to Vercel

1. Push the project to GitHub and import it in Vercel.
2. Add the same variables as in `.env.local` under **Settings → Environment Variables**. Keep `SUPABASE_SERVICE_ROLE_KEY` and the Gemini keys private (do not prefix them with `NEXT_PUBLIC_`).
3. In Supabase, go to **Authentication → URL Configuration** and add your Vercel address as the Site URL and as a redirect URL.
4. Deploy, open the site, sign up and run one project end to end.

The long routes declare `maxDuration = 60`. Vercel's own limits page (updated mid-2026) lists a higher maximum for the Hobby plan, but older articles quote lower limits, so check the current limits page for your plan. The app is built so that no single request needs more than one or two AI calls. Vercel's Hobby plan is meant for personal, non-commercial projects, which an academic project is.

---

## Folder structure

```text
package.json, package-lock.json, tsconfig.json, next.config.ts, postcss.config.mjs
.env.local.example                                       settings template (copy to .env.local)
middleware.ts                                            login and role-based redirects (student or faculty)
supabase/schema.sql                                      tables, Row Level Security policies, signup trigger
app/
  layout.tsx, globals.css, page.tsx, icon.svg            page shell, Tailwind, home redirect, icon
  (auth)/login, signup                                   sign in and create an account
  onboarding/                                            skill assessment (also "edit profile")
  dashboard/                                             student home
  projects/new/                                          idea submission
  projects/[id]/                                         live pipeline, then the blueprint tabs
  projects/[id]/chat/                                    mentor chat, progress panel, chart
  projects/[id]/docs/                                    generate, preview and download documents
  faculty/, faculty/[id]/                                faculty dashboard and project detail
  api/agents/[agent]/                                    runs one pipeline agent and saves it
  api/chat/, api/replan/                                 mentor reply, then plan adjustment
  api/docs/, api/docs/export/                            document generation and Word export
  api/faculty/health/                                    health status and mentor note (faculty only)
  api/profile/                                           read and save the student profile
  error.tsx, global-error.tsx, not-found.tsx             friendly error pages
components/                                              UI pieces (forms, tabs, charts, chat, dashboard, error boundary)
lib/
  schemas.ts                                             Zod schemas and types for every agent and table
  gemini.ts, geminiKeys.ts                               AI wrapper and API key pool
  agents/                                                one file per agent plus shared helpers and the registry
  health.ts, facultyRows.ts                              faculty health rules and table rows
  progress.ts                                            week maths, planned vs reported progress, replan decision
  pipelineRunner.ts, replanRunner.ts, healthRefresh.ts   browser-side runners
  markdown.ts, markdownToDocx.ts                         document preview and Word export
  evaluation.ts                                          evaluation harness used by scripts/run-tests.ts
scripts/                                                 seed, agent tests and the evaluation run
tests/                                                   sample ideas, scoring rubric and sheet
tests/verification/                                      the 16-file verification suite and its runner
docs/                                                    final demo checklist
```

---

## Security and privacy notes

- Students can only read and write their own data (Row Level Security). The service role key bypasses those rules, so it is used only in trusted server code and never sent to the browser.
- **Faculty accounts are self-service in this demo.** The signup page lets anyone choose "Faculty mentor". Before real use, create faculty accounts yourself (set `profiles.role`) or restrict signup by invitation or email domain.
- Faculty can read students' mentor conversations and progress updates, as the project statement asks. The student chat page says so.
- On the free Gemini tier, Google may use prompts and answers to improve its models. Do not put real personal or sensitive data into the demo.
- AI drafts can contain mistakes. The documents page reminds the student to read and correct them before submitting.

---

## Troubleshooting

| Problem | What to do |
| --- | --- |
| "Invalid login credentials" right after signup | Turn off "Confirm email" in Supabase, or confirm the email first |
| "new row violates row-level security policy" | Run `supabase/schema.sql` again |
| A step shows "All AI API keys are out of quota" | Wait a minute and press Retry, or add more keys from different Google projects |
| "The AI returned an invalid answer twice" | Press Retry; if one agent keeps failing, tighten its prompt in `lib/agents/` |
| Faculty dashboard redirects to the student dashboard | The account's `profiles.role` must be `faculty` |
| "The summary could not be saved" on the faculty page | The faculty update policy is missing; run `supabase/schema.sql` again |
| Next.js warns that `middleware.ts` is deprecated | It still works. To silence it, rename the file to `proxy.ts` and the function to `proxy` |
| Model not found | Update `GEMINI_MODEL` from Google AI Studio |

---

## Known limitations

- The week of a project is counted from the day it was created.
- Faculty see documents but cannot download a student's Word files.
- The quality of the AI's judgement depends on the model; use the evaluation run and the rubric to measure it, and tune the prompts in `lib/agents/` where it falls short.
- Free-tier limits and model names change over time. Check Google AI Studio for the current ones.
