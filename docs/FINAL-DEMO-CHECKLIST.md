# Final demo checklist

## A. The 10 most valuable improvements before the demo

None of these are built yet. They are ranked by how much they protect or improve a live demo. Do the first four if you only have time for four.

| # | Improvement | Why it matters | Effort | Where to start |
| --- | --- | --- | --- | --- |
| 1 | **Limit AI calls per user** (for example 30 a day) | One curious classmate can use up your free Gemini quota before the demo | Small | A counter table in Supabase, checked at the top of `/api/agents/[agent]`, `/api/chat`, `/api/replan`, `/api/docs` |
| 2 | **Lock down faculty signup** | Today anyone can choose "Faculty" on the signup page and read every student's data | Small | Remove the role selector from `app/(auth)/signup/page.tsx` and set `profiles.role` yourself, or check an invite code or email domain in `supabase/schema.sql` |
| 3 | **Prepare a backup**: one finished demo project plus a screen recording of the full flow | AI calls can fail live (quota, slow network, busy model) | Small | Run `scripts/seed-demo.ts`, build one real project the day before, record 3 minutes of the whole flow |
| 4 | **Wrap the charts and big panels in `ErrorBoundary`** | One bad chart should never blank the page in front of examiners | Small | `components/ErrorBoundary.tsx` exists; wrap `ProgressChart`, `HealthPieChart` and the chart in `BlueprintTabs` |
| 5 | **Let students re-run a step or edit the idea after the blueprint is done** | Today the idea can only be edited when feasibility rejects it; changing your mind means a new project | Medium | Add "Regenerate" buttons on the blueprint tabs that call `/api/agents/[agent]` again (the route already overwrites) |
| 6 | **Download the blueprint itself as a Word file** | Students will want to hand in the plan, not only the generated documents | Medium | Build Markdown from the blueprint sections and reuse `lib/markdownToDocx.ts` |
| 7 | **Weekly nudge on the student dashboard** | Faculty health depends on updates; a banner "No update for 6 days, check in now" keeps projects green | Small | Use `computeHealthSignals` in `app/dashboard/page.tsx` and link to the chat page |
| 8 | **Faculty alert when a project turns red** | Faculty then do not need to open the dashboard to notice a problem | Medium | A Supabase scheduled function or a daily script that calls `assessHealth` and emails a digest |
| 9 | **Phone and accessibility pass** | Examiners often open the link on a phone; tables and tabs must scroll and be readable | Small | Test every page at phone width; check keyboard use and colour contrast |
| 10 | **Log agent attempts and timing** | Lets you show real reliability numbers (first-try validity, average time) from real use, not only from the test run | Medium | Save the `onAttempt` information from `lib/gemini.ts` into a small table and chart it |

A note from testing: I tried adding a page-wide `app/loading.tsx` (a spinner while server pages load). It made Next.js stream every page, and then a missing project or a redirect no longer gives a real 404 or 307 status. If you add loading spinners, add them only to individual pages where that does not matter.

## B. A 7-minute demo script (mapped to the five evaluation criteria)

| Time | Show | Say | Criterion |
| --- | --- | --- | --- |
| 0:00 | The home page and the architecture diagram from the README | "Students write two lines; five agents build a full plan; a mentor and a dashboard follow." | 5 |
| 0:45 | Sign in as a student, paste a two-line idea, press Generate | Watch the five steps finish live | 1 |
| 1:45 | The blueprint tabs: feasibility evidence, scope (MVP vs out of scope), stack with rejected alternatives, timeline chart, risks | "Every concern cites the student's own skill ratings." | 1, 2 |
| 3:00 | Submit the self-driving car idea | The pipeline pauses and offers a reduced scope: "It rejects what cannot be done." | 2 |
| 3:30 | Mentor chat: weekly check-in, then "I'm behind, only login is done" | The progress saves, the plan updates automatically, version 2 appears | 3 |
| 4:45 | Documents: generate the synopsis, download the Word file | "Written only from the project's own data." | 4 |
| 5:30 | Faculty dashboard with the demo data: filters, a red project, Refresh summaries, the project detail | "Health comes from clear rules; the AI writes the note." | 4 |
| 6:30 | `tests/results/results-summary.md` and the rubric averages | "We measured the agents on ten ideas." | 2, 5 |

## C. Before the demo

The day before:

- [ ] Run `npx tsx --env-file=.env.local scripts/test-part2.ts` to confirm the keys work and have quota.
- [ ] Run `scripts/run-tests.ts` once, score it with the rubric, and keep `results-summary.md` and the rubric table ready.
- [ ] Deploy to Vercel, set every environment variable, and sign up and run one project on the live site.
- [ ] Run `scripts/seed-demo.ts` against the live database, then press Refresh summaries once.
- [ ] Build one finished project on your own account (your backup), and record the backup video.

One hour before:

- [ ] Open the student and the faculty site in two separate browser profiles, both logged in.
- [ ] To demo replanning, make the backup project look three weeks old in the Supabase SQL editor: `update projects set created_at = now() - interval '20 days' where id = 'YOUR-PROJECT-ID';`
- [ ] Set `REPLAN_COOLDOWN_MS=0` while you rehearse so repeated tests are not skipped, then remove it.
- [ ] Close other tabs. Have the README, the CSV and the backup video one click away.

## D. Report outline

1. Introduction and problem statement
2. Objectives and outcomes
3. System architecture (the README diagrams)
4. Design of the agents: roles, prompts, validation rules, key rotation
5. Implementation by module (the eight modules in the README table)
6. Testing and evaluation: automated checks, the ten-idea run, rubric averages, before and after prompt tuning
7. Results and discussion (what worked, what did not)
8. Limitations and future work (use section A)
9. Conclusion
10. Appendices: sample blueprint, the prompts, the schemas, the scoring sheet
