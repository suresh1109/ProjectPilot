import type { AgentName } from "./schemas";
import type { BlueprintColumn } from "./agents/shared";

/**
 * The five pipeline steps as the UI shows them.
 * (Kept separate from lib/agents so the browser bundle never includes the AI prompts.)
 */
export const PIPELINE_STEPS: {
  name: AgentName;
  column: BlueprintColumn;
  label: string;
  description: string;
}[] = [
  {
    name: "feasibility",
    column: "feasibility",
    label: "Feasibility check",
    description: "Can you finish this with your skills and time?",
  },
  {
    name: "scope",
    column: "scope",
    label: "Scope definition",
    description: "Objectives, MVP features and what is out of scope",
  },
  {
    name: "techstack",
    column: "tech_stack",
    label: "Technology stack",
    description: "Free tools matched to your skills",
  },
  {
    name: "milestone",
    column: "milestones",
    label: "Weekly plan",
    description: "Week-by-week tasks, deliverables and hours",
  },
  {
    name: "risk",
    column: "risks",
    label: "Risk assessment",
    description: "What could go wrong, and how to prevent it",
  },
];

export const VERDICT_LABEL = {
  feasible: "Feasible",
  feasible_with_changes: "Feasible with changes",
  not_feasible: "Not feasible as described",
} as const;
