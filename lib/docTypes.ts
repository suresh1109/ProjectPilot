import type { DocumentType } from "./schemas";

/** Browser-safe labels for the document types (no AI code or prompts in here). */
export const DOC_TYPES: DocumentType[] = ["synopsis", "methodology", "progress_report"];

export const DOC_LABELS: Record<DocumentType, string> = {
  synopsis: "Synopsis",
  methodology: "Methodology",
  progress_report: "Progress report",
};

export const DOC_DESCRIPTIONS: Record<DocumentType, string> = {
  synopsis:
    "The standard project synopsis: problem, objectives, scope, methodology, stack, outcomes and timeline.",
  methodology:
    "How the work will be done: approach, phases, tools, testing, risks and evaluation.",
  progress_report:
    "Where the project stands this week: planned vs reported progress, blockers, risks and next steps.",
};
