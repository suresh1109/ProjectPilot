import { firstHeading, parseInline, parseMarkdown, stripInline } from "../../lib/markdown";
import {
  buildDocumentPrompt,
  checkDocument,
  generateDocument,
  normalizeDocument,
  type DocumentContext,
} from "../../lib/agents/documents";
import { GeminiOutputError } from "../../lib/gemini";
import type { Milestones, Risks, Scope, TechStack } from "../../lib/schemas";

const ok = (b: boolean) => (b ? "PASS" : "FAIL");

/* ---------------- inline ---------------- */
let i = parseInline("A **bold** and *italic* and `code` word");
console.log(ok(i.length === 7 && i[1].bold === true && i[3].italic === true && i[5].code === true && i[1].text === "bold"), "inline: bold, italic, code");
console.log(ok(parseInline("5 * 3 * 2 = 30").map((p) => p.text).join("") === "5 * 3 * 2 = 30" && parseInline("5 * 3 * 2").length === 1), "inline: spaced asterisks stay plain text");
console.log(ok(parseInline("use user_id and my_var_name").length === 1), "inline: underscores are never markup (snake_case safe)");
console.log(ok(parseInline("**unclosed bold").length === 1 && parseInline("")[0].text === ""), "inline: unclosed marker and empty text are safe");
console.log(ok(stripInline("**Lab** Booking *App*") === "Lab Booking App"), "stripInline removes markers");

/* ---------------- blocks ---------------- */
const md = `# Title here

Intro line one
continues here.

## 1. Section

- first
- second
  - nested
- third

1. step one
2. step two

| Week | Focus |
| --- | --- |
| 1 | Setup |
| 2 | Build | extra ignored |
| 3 |

---

### Sub *heading*

Final paragraph.`;
const b = parseMarkdown(md);
console.log(ok(b[0].type === "heading" && (b[0] as any).level === 1 && (b[0] as any).text === "Title here"), "blocks: h1");
console.log(ok(b[1].type === "paragraph" && (b[1] as any).text === "Intro line one continues here."), "blocks: consecutive lines join into one paragraph");
const ul: any = b.find((x) => x.type === "ul");
console.log(ok(ul.items.length === 4 && ul.items[2].level === 1 && ul.items[2].text === "nested" && ul.items[3].level === 0), "blocks: bullet list with one nested level");
const ol: any = b.find((x) => x.type === "ol");
console.log(ok(ol.items.length === 2 && ol.items[1].text === "step two"), "blocks: numbered list");
const tbl: any = b.find((x) => x.type === "table");
console.log(ok(tbl.header.join() === "Week,Focus" && tbl.rows.length === 3 && tbl.rows[1].length === 2 && tbl.rows[2][1] === ""), "blocks: table (extra cells dropped, short rows padded)");
console.log(ok(b.some((x) => x.type === "hr") && b.some((x) => x.type === "heading" && (x as any).level === 3)), "blocks: horizontal rule and h3");
console.log(ok(b[b.length - 1].type === "paragraph" && (b[b.length - 1] as any).text === "Final paragraph."), "blocks: ends with the last paragraph");
console.log(ok((parseMarkdown("#### Deep") [0] as any).level === 3), "blocks: h4+ becomes h3");
console.log(ok(parseMarkdown("```\nplain\n```").every((x) => x.type === "paragraph")), "blocks: code fence lines are dropped");
console.log(ok(parseMarkdown("").length === 0 && parseMarkdown("\n\n  \n").length === 0), "blocks: empty input gives no blocks");
console.log(ok(parseMarkdown("- a\r\n- b\r\n").length === 1), "blocks: Windows line endings handled");
const mixed = parseMarkdown("- bullet\n1. number");
console.log(ok(mixed.length === 2 && mixed[0].type === "ul" && mixed[1].type === "ol"), "blocks: switching list type starts a new list");
console.log(ok(firstHeading("intro\n\n# **My** Title\n## x") === "My Title" && firstHeading("no heading") === null), "firstHeading");
console.log(ok((parseMarkdown("<script>alert(1)</script>")[0] as any).text === "<script>alert(1)</script>"), "blocks: HTML is kept as literal text (never interpreted)");

/* ---------------- normalize ---------------- */
console.log(ok(normalizeDocument("```markdown\n# T\n\nbody\n```", "F") === "# T\n\nbody"), "normalize: unwraps an outer code fence");
console.log(ok(normalizeDocument("Sure! Here is your document:\n\n# Real Title\n\nbody", "F").startsWith("# Real Title")), "normalize: drops chatter before the title");
console.log(ok(normalizeDocument("## 1. Intro\ntext", "Fallback").startsWith("# Fallback\n\n## 1. Intro")), "normalize: adds a title when missing");
console.log(ok(normalizeDocument("# A\n\n## B\ntext", "F") === "# A\n\n## B\ntext"), "normalize: leaves a good document unchanged");

/* ---------------- sample project ---------------- */
const scope: Scope = { title: "Lab Booking System", problem_statement: "Students cannot easily book lab equipment.", objectives: ["Build booking", "Build approval"], in_scope: ["Booking"], out_of_scope: ["Payments"], deliverables: ["Report", "Demo"], mvp_features: ["Book a slot", "Approve a slot"], stretch_features: ["Email reminders"] };
const tech_stack: TechStack = { summary: "s", items: [{ category: "Frontend", choice: "Next.js", reasoning: "React is rated 4/5.", alternatives: [] }] };
const milestones: Milestones = { total_weeks: 8, weeks: Array.from({ length: 8 }, (_, k) => ({ week: k + 1, title: `Week ${k + 1} focus`, tasks: [`Task A${k + 1}`, `Task B${k + 1}`], deliverable: `Deliverable ${k + 1}`, estimated_hours: 5, depends_on: k === 0 ? [] : [k] })) };
const risks: Risks = { overall_risk_level: "medium", risks: [{ id: "R1", title: "OAuth is hard", category: "technical", probability: "high", impact: "high", mitigation: "Spike it in week 1.", early_warning_signs: "No login by week 2", relevant_week: 2 }] };
const ctx: DocumentContext = {
  idea: "A web app for booking lab slots.", student: { name: "Asha Rao", branch: "CSE", year: 3 }, duration_weeks: 8, current_week: 3, plan_version: 2, report_date: "15 October 2026",
  blueprint: { feasibility: null, scope, tech_stack, milestones, risks },
  progress_updates: [
    { id: "1", project_id: "p", week: 1, summary: "Repo and database set up", completion_pct: 12, blockers: [], created_at: "2026-10-02T00:00:00Z" },
    { id: "2", project_id: "p", week: 2, summary: "Login half done", completion_pct: 20, blockers: ["OAuth bug"], created_at: "2026-10-09T00:00:00Z" },
  ],
};

/* ---------------- prompts ---------------- */
const syn = buildDocumentPrompt("synopsis", ctx);
console.log(ok(syn.system.includes("PROJECT SYNOPSIS") && syn.system.includes("## 8. Project Timeline") && syn.system.includes("Do not invent facts") && syn.prompt.includes("Lab Booking System") && syn.prompt.includes("Asha Rao, CSE, Year 3")), "synopsis prompt: structure, honesty rule and project data");
console.log(ok(!syn.prompt.includes("PROGRESS DATA")), "synopsis prompt has no progress data");
const met = buildDocumentPrompt("methodology", ctx);
console.log(ok(met.system.includes("## 4. Tools and Technologies") && met.prompt.includes("OAuth is hard") && met.prompt.includes("Week 5 (5 h)")), "methodology prompt: structure, risks and weekly plan");
const rep = buildDocumentPrompt("progress_report", ctx);
console.log(ok(rep.prompt.includes("| W1 | 13% | 12% |") && rep.prompt.includes("| W2 | 25% | 20% |") && rep.prompt.includes("| W3 | 38% | - |")), "report prompt: progress table with exact planned/reported numbers");
console.log(ok(!rep.prompt.includes("| W4 |") && rep.prompt.includes("Plan version: 2") && rep.prompt.includes("Pace: Slightly behind") && rep.prompt.includes("Login half done. Blockers: OAuth bug.")), "report prompt: only weeks up to now, version, pace and blockers");
console.log(ok(rep.prompt.includes("Task A3") && rep.prompt.includes("Task A4") && rep.prompt.includes("Report date: 15 October 2026")), "report prompt: this week's and next week's tasks, report date");
console.log(ok(rep.system.includes("ONLY when a progress update says so") && rep.temperature === 0.3), "report prompt: only claims finished work from updates, low temperature");

/* ---------------- check ---------------- */
const goodSynopsis = `# Title\n\n## 1. Introduction\n${"text ".repeat(40)}\n\n## 2. Problem Statement\ntext\n\n## 3. Objectives\n1. a\n\n## 4. Scope\ntext\n\n## 5. Proposed Methodology\ntext\n\n## 6. Technology Stack\ntext\n\n## 7. Expected Outcomes\ntext\n\n## 8. Project Timeline\ntext`;
let c = checkDocument("synopsis", goodSynopsis);
console.log(ok(c.hard.length === 0 && c.soft.length === 0), "check: complete synopsis passes");
c = checkDocument("synopsis", goodSynopsis.replace("## 8. Project Timeline", "## 8. Something else"));
console.log(ok(c.hard.length === 0 && c.soft.length === 1 && /timeline/.test(c.soft[0])), "check: missing section is a soft problem");
c = checkDocument("synopsis", "# Title\n\nshort");
console.log(ok(c.hard.length >= 2), "check: too short / no structure is a hard problem");

/* ---------------- generateDocument ---------------- */
const calls: string[] = [];
const makeFn = (outputs: string[]) => async (p: { prompt: string }) => { calls.push(p.prompt); return outputs[Math.min(calls.length - 1, outputs.length - 1)]; };

(async () => {
  calls.length = 0;
  let md1 = await generateDocument("synopsis", ctx, makeFn(["```markdown\n" + goodSynopsis + "\n```"]));
  console.log(ok(calls.length === 1 && md1.startsWith("# Title") && !md1.includes("```")), "generate: good draft accepted on the first try, fence removed");

  calls.length = 0;
  md1 = await generateDocument("synopsis", ctx, makeFn(["# T\n\nshort", goodSynopsis]));
  console.log(ok(calls.length === 2 && calls[1].includes("previous draft was rejected") && calls[1].includes("far too short") && md1 === goodSynopsis), "generate: bad draft gets one rewrite that lists the problems");

  calls.length = 0;
  const missingOne = goodSynopsis.replace("## 8. Project Timeline", "## 8. Wrap up");
  md1 = await generateDocument("synopsis", ctx, makeFn([missingOne, missingOne]));
  console.log(ok(calls.length === 2 && md1 === missingOne), "generate: after the rewrite a draft that only misses a section is still accepted");

  calls.length = 0;
  let threw = false;
  try { await generateDocument("synopsis", ctx, makeFn(["# T\n\nshort", "# T\n\nstill short"])); } catch (e) { threw = e instanceof GeminiOutputError; }
  console.log(ok(threw && calls.length === 2), "generate: unusable draft twice -> GeminiOutputError (becomes a 502)");
})();

// ---- byline lines (added after the fix) ----
{
  const bl = parseMarkdown("**Submitted by:** Asha, CSE\n**Duration:** 8 weeks\n\nNormal text\ncontinues **bold** here.");
  console.log(ok(bl.length === 3 && (bl[0] as any).text === "**Submitted by:** Asha, CSE" && (bl[1] as any).text === "**Duration:** 8 weeks"), "byline: consecutive **Label:** lines become separate paragraphs");
  console.log(ok((bl[2] as any).text === "Normal text continues **bold** here."), "byline: ordinary lines still join, inline bold mid-line does not split");
  const one = parseMarkdown("**Report date:** 15 October 2026 | **Week:** 3 of 8 | **Plan version:** 2");
  console.log(ok(one.length === 1), "byline: a single header line with several labels stays one paragraph");
}
