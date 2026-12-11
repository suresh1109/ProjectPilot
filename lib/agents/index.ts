import type { AgentName } from "../schemas";
import { feasibilityAgent } from "./feasibility";
import { scopeAgent } from "./scope";
import { techStackAgent } from "./techstack";
import { milestoneAgent } from "./milestone";
import { riskAgent } from "./risk";
import type { AgentDefinition } from "./shared";

/** Pipeline order. Each agent needs the output of the ones before it. */
export const PIPELINE_ORDER: AgentName[] = [
  "feasibility",
  "scope",
  "techstack",
  "milestone",
  "risk",
];

export const AGENTS: Record<AgentName, AgentDefinition> = {
  feasibility: feasibilityAgent,
  scope: scopeAgent,
  techstack: techStackAgent,
  milestone: milestoneAgent,
  risk: riskAgent,
};

export function getAgent(name: AgentName): AgentDefinition {
  return AGENTS[name];
}
