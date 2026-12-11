import { callGeminiText, GeminiOutputError } from "../gemini";
import type { DocumentType, ProgressUpdate } from "../schemas";
import { buildProgressSeries, latestUpdate, paceStatus, plannedPct } from "../progress";
import { parseMarkdown } from "../markdown";
import type { AgentPrompt, BlueprintSections } from "./shared";

export { DOC_LABELS, DOC_DESCRIPTIONS } from "../docTypes";
import { DOC_LABELS } from "../docTypes";

export type DocumentContext = {
  idea: string;
  student: { name: string; branch: string | null; year: number | null };
  duration_weeks: number;
  current_week: number;
  plan_version: number;
  /** All five sections must be present. */
  blueprint: BlueprintSections;
  progress_updates: ProgressUpdate[];
  /** Already formatted, for example "15 October 2026". */
  report_date: string;
};

/* ------------------------------------------------------------------ */
/* Prompts                                                             */
/* ------------------------------------------------------------------ */

const COMMON_RULES = `You are an academic writing assistant helping a college student prepare a project document for their faculty mentor. The document must be accurate to the project data provided and written in clear, formal English.

STRICT RULES
1. Use ONLY the project data given below. Do not invent facts, numbers, statistics, survey results, citations, references, tools, features, users or team members. If something is not in the data, leave it out or keep the statement general.
2. Describe planned work in the future tense ("will"). Describe work as finished ONLY when a progress update says so.
3. Third person ("the project", "the team"); never "I" or "we". Plain, specific language. No hype words (revolutionary, cutting-edge, seamless) and no filler.
4. FORMAT: Markdown using only: one "# " title as the very first line, "## " section headings, "### " sub-headings, paragraphs, "- " bullet lists, "1. " numbered lists, **bold**, *italic*, and simple pipe tables (a header row, a "| --- |" separator row, then rows). No code fences, no HTML, no images, no links, no emojis.
5. Use the section headings exactly as listed, in the listed order. Keep table cells short (a few words each).
6. Output ONLY the document itself. No introduction such as "Here is your document" and no closing remarks.`;

const STRUCTURES: Record<DocumentType, string> = {
  synopsis: `DOCUMENT: PROJECT SYNOPSIS (about 700 to 1000 words)

Structure:
# <Project title>
**Submitted by:** <name>, <branch>, Year <year>   (leave out any part that is not given)

**Duration:** <N> weeks

## 1. Introduction
Two short paragraphs: the area and context of the problem, and what this project will do about it.
## 2. Problem Statement
## 3. Objectives
A numbered list taken from the project objectives.
## 4. Scope
### In Scope
### Out of Scope
## 5. Proposed Methodology
One short paragraph on the approach (MVP first, weekly deliverables), then a numbered list of 3 to 5 phases built from the weekly plan.
## 6. Technology Stack
A table with columns: Category | Technology | Purpose. The purpose is a short phrase from the reasoning.
## 7. Expected Outcomes
Bullets: the deliverables and the MVP features.
## 8. Project Timeline
A table with columns: Week | Focus | Deliverable. One row per week of the plan.`,

  methodology: `DOCUMENT: METHODOLOGY (about 600 to 900 words)

Structure:
# <Project title> - Methodology
## 1. Overview
Two or three sentences on what is being built and how the method fits it.
## 2. Development Approach
Explain the MVP-first, incremental approach: how work is prioritised, how each week ends with a checkable deliverable, and how stretch features are handled. Base it on the weekly plan.
## 3. Phases and Timeline
A table with columns: Phase | Weeks | Main activities | Output. Group the weekly plan into 3 to 5 phases using the real week numbers and deliverables.
## 4. Tools and Technologies
Bullets: each tool from the stack and what it is used for.
## 5. Testing and Quality Assurance
What will be tested, how and when, tied to the MVP features. Only mention testing approaches that suit a student project (manual testing, testing with sample data, trial use by a few users); do not claim tools that are not in the stack.
## 6. Risk Management
A table with columns: Risk | Mitigation | Early warning. Use the 4 to 5 most important risks from the data.
## 7. Evaluation Criteria
How success will be judged: one measurable check for each objective.`,

  progress_report: `DOCUMENT: PROGRESS REPORT (about 400 to 700 words)

Structure:
# <Project title> - Progress Report
**Report date:** <date> | **Week:** <current week> of <total weeks> | **Plan version:** <version>
## 1. Summary
Two to four sentences: overall status, planned versus reported progress, and the pace.
## 2. Progress Against Plan
A table with columns: Week | Planned cumulative % | Reported %. Use the PROGRESS TABLE numbers EXACTLY as given; do not calculate or change any number.
## 3. Completed Work
One bullet per week that has a progress update, taken from the update summaries. If there are no updates, write "No progress updates have been reported yet."
## 4. Issues and Blockers
Bullets from the blockers in the updates. If there are none, say that no blockers have been reported.
## 5. Risks
The 2 or 3 most relevant risks for the coming weeks, each with its mitigation.
## 6. Plan Changes
If the plan version is above 1, state that the plan has been revised based on progress (give the version number). Otherwise state that the original plan is unchanged.
## 7. Next Steps
Bullets from the planned tasks of this week and next week.`,
};

const TEMPERATURE: Record<DocumentType, number> = {
  synopsis: 0.4,
  methodology: 0.4,
  progress_report: 0.3,
};

function projectData(ctx: DocumentContext): string {
  const { scope, tech_stack, milestones, risks } = ctx.blueprint;
  const lines: string[] = [];

  lines.push("PROJECT DATA");
  lines.push(`Title: ${scope?.title ?? "Untitled project"}`);
  lines.push(
    `Student: ${ctx.student.name || "not given"}` +
      `${ctx.student.branch ? `, ${ctx.student.branch}` : ""}` +
      `${ctx.student.year ? `, Year ${ctx.student.year}` : ""}`
  );
  lines.push(`Duration: ${ctx.duration_weeks} weeks`);
  lines.push(`Original idea (student's words): ${ctx.idea.trim()}`);

  if (scope) {
    lines.push("", "PROBLEM STATEMENT:", scope.problem_statement);
    lines.push("", "OBJECTIVES:", ...scope.objectives.map((o, i) => `${i + 1}. ${o}`));
    lines.push("", "IN SCOPE:", ...scope.in_scope.map((x) => `- ${x}`));
    lines.push("", "OUT OF SCOPE:", ...scope.out_of_scope.map((x) => `- ${x}`));
    lines.push("", "DELIVERABLES:", ...scope.deliverables.map((x) => `- ${x}`));
    lines.push("", "MVP FEATURES:", ...scope.mvp_features.map((x) => `- ${x}`));
    lines.push("", "STRETCH FEATURES:", ...scope.stretch_features.map((x) => `- ${x}`));
  }

  if (tech_stack) {
    lines.push("", "TECHNOLOGY STACK:");
    for (const item of tech_stack.items) {
      lines.push(`- ${item.category}: ${item.choice}. Reason: ${item.reasoning}`);
    }
  }

  if (milestones) {
    lines.push("", "WEEKLY PLAN:");
    for (const w of milestones.weeks) {
      lines.push(`Week ${w.week} (${w.estimated_hours} h): ${w.title}`);
      lines.push(`  Tasks: ${w.tasks.join("; ")}`);
      lines.push(`  Deliverable: ${w.deliverable}`);
    }
  }

  if (risks) {
    lines.push("", "RISKS (most important first):");
    for (const r of risks.risks.slice(0, 6)) {
      lines.push(
        `- ${r.title} [${r.probability} probability, ${r.impact} impact, week ${r.relevant_week || "all"}]. ` +
          `Mitigation: ${r.mitigation} Early warning: ${r.early_warning_signs}`
      );
    }
  }

  return lines.join("\n");
}

function progressData(ctx: DocumentContext): string {
  const { milestones } = ctx.blueprint;
  if (!milestones) return "";

  const week = ctx.current_week;
  const planned = plannedPct(milestones, week);
  const latest = latestUpdate(ctx.progress_updates);
  const lag = latest ? planned - latest.completion_pct : null;
  const pace = paceStatus(lag);

  const table = buildProgressSeries(milestones, ctx.progress_updates)
    .filter((p) => p.week >= 1 && p.week <= week)
    .map((p) => `| ${p.label} | ${p.planned}% | ${p.actual === null ? "-" : `${p.actual}%`} |`);

  const updates = [...ctx.progress_updates]
    .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime())
    .slice(-12)
    .map((u) => {
      const summary = u.summary.trim().replace(/[.\s]+$/, "");
      const blockers = u.blockers.length ? ` Blockers: ${u.blockers.join("; ")}.` : "";
      return `- Week ${u.week}, ${u.completion_pct}% complete: ${summary}.${blockers}`;
    });

  const thisWeek = milestones.weeks.find((w) => w.week === week);
  const nextWeek = milestones.weeks.find((w) => w.week === week + 1);

  return [
    "PROGRESS DATA",
    `Report date: ${ctx.report_date}`,
    `Current week: ${week} of ${ctx.duration_weeks}`,
    `Plan version: ${ctx.plan_version}`,
    `Planned overall progress by the end of this week: ${planned}%`,
    `Latest reported overall progress: ${latest ? `${latest.completion_pct}% (week ${latest.week})` : "none reported yet"}`,
    `Pace: ${pace.label}`,
    "",
    "PROGRESS TABLE (use these numbers exactly):",
    "| Week | Planned cumulative % | Reported % |",
    "| --- | --- | --- |",
    ...table,
    "",
    "PROGRESS UPDATES REPORTED BY THE STUDENT (oldest first):",
    ...(updates.length ? updates : ["- none"]),
    "",
    "PLANNED TASKS THIS WEEK:",
    ...(thisWeek ? thisWeek.tasks.map((t) => `- ${t}`) : ["- none"]),
    "PLANNED TASKS NEXT WEEK:",
    ...(nextWeek ? nextWeek.tasks.map((t) => `- ${t}`) : ["- none (end of the plan)"]),
  ].join("\n");
}

export function buildDocumentPrompt(
  type: DocumentType,
  ctx: DocumentContext
): AgentPrompt & { temperature: number } {
  const system = `${COMMON_RULES}\n\n${STRUCTURES[type]}`;
  const prompt = [
    `Write the ${DOC_LABELS[type].toLowerCase()} for this student project.`,
    "",
    projectData(ctx),
    type === "progress_report" ? `\n${progressData(ctx)}` : "",
    "",
    "Write the document now.",
  ]
    .filter((line, i, arr) => !(line === "" && arr[i - 1] === ""))
    .join("\n");

  return { system, prompt, temperature: TEMPERATURE[type] };
}

/* ------------------------------------------------------------------ */
/* Clean-up and checks                                                 */
/* ------------------------------------------------------------------ */

/** Removes a wrapping code fence and any chatter before the title; makes sure there is a "# " title. */
export function normalizeDocument(raw: string, fallbackTitle: string): string {
  let t = raw.replace(/\r\n?/g, "\n").trim();

  const fence = t.match(/^```(?:markdown|md)?[ \t]*\n([\s\S]*?)\n```[ \t]*$/i);
  if (fence) t = fence[1].trim();

  const firstTitle = t.search(/^#[ \t]+\S/m);
  if (firstTitle > 0) t = t.slice(firstTitle);
  if (firstTitle === -1) t = `# ${fallbackTitle}\n\n${t}`;

  return t.trim();
}

const REQUIRED_SECTIONS: Record<DocumentType, string[]> = {
  synopsis: ["introduction", "problem", "objectives", "scope", "methodology", "technology", "outcomes", "timeline"],
  methodology: ["overview", "approach", "phases", "tools", "testing", "risk", "evaluation"],
  progress_report: ["summary", "progress", "completed", "issues", "risks", "next steps"],
};

export type DocumentCheck = {
  /** Problems that make the draft unusable (too short, no structure). */
  hard: string[];
  /** Missing sections: the draft is still useful. */
  soft: string[];
};

export function checkDocument(type: DocumentType, markdown: string): DocumentCheck {
  const hard: string[] = [];
  const soft: string[] = [];

  const blocks = parseMarkdown(markdown);
  const headings = blocks.filter((b) => b.type === "heading");
  const headingText = headings.map((h) => (h.type === "heading" ? h.text.toLowerCase() : "")).join("\n");

  if (markdown.length < 400) hard.push("The document is far too short.");
  if (markdown.length > 14000) hard.push("The document is far too long.");
  if (headings.length < 4) hard.push("The document needs a title and at least three section headings.");

  for (const keyword of REQUIRED_SECTIONS[type]) {
    if (!headingText.includes(keyword)) soft.push(`Missing a section heading about "${keyword}".`);
  }
  return { hard, soft };
}

/* ------------------------------------------------------------------ */
/* Generator                                                           */
/* ------------------------------------------------------------------ */

type TextFn = (p: { system: string; prompt: string; temperature?: number }) => Promise<string>;

/**
 * Writes the document. A draft with problems gets ONE rewrite with the exact problems listed.
 * After the rewrite, a draft that only misses a section is still accepted;
 * a draft that is too short or has no structure is rejected.
 */
export async function generateDocument(
  type: DocumentType,
  ctx: DocumentContext,
  textFn: TextFn = callGeminiText
): Promise<string> {
  const built = buildDocumentPrompt(type, ctx);
  const title = ctx.blueprint.scope?.title ?? "Project document";

  let prompt = built.prompt;
  let lastRaw = "";
  let last: DocumentCheck = { hard: [], soft: [] };
  let markdown = "";

  for (let attempt = 0; attempt < 2; attempt++) {
    lastRaw = await textFn({ system: built.system, prompt, temperature: built.temperature });
    markdown = normalizeDocument(lastRaw, title);
    last = checkDocument(type, markdown);

    if (last.hard.length === 0 && last.soft.length === 0) return markdown;

    prompt =
      `${built.prompt}\n\n---\nYour previous draft was rejected for these problems:\n` +
      `${[...last.hard, ...last.soft].map((p) => `- ${p}`).join("\n")}\n\n` +
      `Write the COMPLETE document again, following the structure exactly.`;
  }

  if (last.hard.length > 0) {
    throw new GeminiOutputError(`The document was unusable: ${last.hard.join(" ")}`, lastRaw);
  }
  return markdown;
}
