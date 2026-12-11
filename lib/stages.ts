/** Human-readable labels for projects.current_stage (written by the agent route). */
export const STAGE_LABELS: Record<string, string> = {
  submitted: "Idea submitted",
  feasibility_done: "Feasibility checked",
  scope_done: "Scope defined",
  techstack_done: "Tech stack chosen",
  milestone_done: "Weekly plan created",
  blueprint_ready: "Blueprint ready",
};

export function stageLabel(stage: string | null | undefined): string {
  if (!stage) return "Idea submitted";
  return STAGE_LABELS[stage] ?? stage.replace(/_/g, " ");
}
