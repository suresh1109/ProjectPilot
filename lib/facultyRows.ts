import type { Milestones, Risks } from "./schemas";
import {
  assessHealth,
  computeHealthSignals,
  type RowStatus,
  type StoredHealth,
} from "./health";
import { latestUpdate } from "./progress";

/** One line of the faculty table. Plain data, safe to pass to a client component. */
export type FacultyRow = {
  id: string;
  studentName: string;
  branch: string | null;
  title: string;
  week: number;
  durationWeeks: number;
  reportedPct: number | null;
  plannedPct: number;
  status: RowStatus;
  flags: string[];
  daysSinceUpdate: number | null;
  planVersion: number;
  /** the stored AI (or rule-based) mentor note, if one was generated */
  summary: string | null;
  summaryAt: string | null;
  summarySource: "ai" | "rules" | null;
  /** true when the stored note was written for a different status than today's */
  summaryOutdated: boolean;
};

type ProjectInput = {
  id: string;
  student_id: string;
  title: string | null;
  idea_text: string;
  created_at: string;
  duration_weeks: number | null;
  health: StoredHealth | null;
};
type ProfileInput = { id: string; full_name: string | null; branch?: string | null };
type BlueprintInput = {
  project_id: string;
  scope: { title?: string } | null;
  milestones: Milestones | null;
  risks: Risks | null;
  version: number | null;
};
type UpdateInput = {
  project_id: string;
  week: number;
  completion_pct: number;
  summary: string;
  blockers: string[] | null;
  created_at: string;
};

const SEVERITY: Record<RowStatus, number> = { red: 0, amber: 1, green: 2, planning: 3 };

export function buildFacultyRows(input: {
  projects: ProjectInput[];
  profiles: ProfileInput[];
  blueprints: BlueprintInput[];
  updates: UpdateInput[];
  now?: Date;
}): FacultyRow[] {
  const names = new Map(input.profiles.map((p) => [p.id, p]));
  const blueprints = new Map(input.blueprints.map((b) => [b.project_id, b]));
  const updatesByProject = new Map<string, UpdateInput[]>();
  for (const u of input.updates) {
    const list = updatesByProject.get(u.project_id) ?? [];
    list.push(u);
    updatesByProject.set(u.project_id, list);
  }

  const rows = input.projects.map((p): FacultyRow => {
    const student = names.get(p.student_id);
    const bp = blueprints.get(p.id);
    const duration = p.duration_weeks ?? 8;
    const title = p.title || bp?.scope?.title || (p.idea_text.length > 60 ? `${p.idea_text.slice(0, 60)}...` : p.idea_text);

    const base = {
      id: p.id,
      studentName: student?.full_name || "Unknown student",
      branch: student?.branch ?? null,
      title,
      durationWeeks: duration,
    };

    // No finished plan yet: nothing to assess
    if (!bp || !bp.milestones) {
      return {
        ...base,
        week: 1,
        reportedPct: null,
        plannedPct: 0,
        status: "planning",
        flags: ["Blueprint not finished yet"],
        daysSinceUpdate: null,
        planVersion: 1,
        summary: null,
        summaryAt: null,
        summarySource: null,
        summaryOutdated: false,
      };
    }

    const updates = (updatesByProject.get(p.id) ?? []).map((u) => ({ ...u, blockers: u.blockers ?? [] }));
    const signals = computeHealthSignals({
      createdAt: p.created_at,
      durationWeeks: duration,
      milestones: bp.milestones,
      risks: bp.risks,
      updates,
      planVersion: bp.version ?? 1,
      now: input.now,
    });
    const { status, flags } = assessHealth(signals);
    const latest = latestUpdate(updates);
    const stored = p.health;

    return {
      ...base,
      week: signals.currentWeek,
      reportedPct: signals.reportedPct,
      plannedPct: signals.plannedPct,
      status,
      flags,
      daysSinceUpdate: latest ? signals.daysSinceUpdate : null,
      planVersion: signals.planVersion,
      summary: stored?.summary ?? null,
      summaryAt: stored?.generated_at ?? null,
      summarySource: stored?.source ?? null,
      summaryOutdated: !!stored && stored.status !== status,
    };
  });

  return sortRows(rows);
}

/** Most serious first; within a status, the longest silence first. */
export function sortRows(rows: FacultyRow[]): FacultyRow[] {
  return [...rows].sort((a, b) => {
    const s = SEVERITY[a.status] - SEVERITY[b.status];
    if (s !== 0) return s;
    return (b.daysSinceUpdate ?? -1) - (a.daysSinceUpdate ?? -1);
  });
}

export function countByStatus(rows: Pick<FacultyRow, "status">[]): Record<RowStatus, number> {
  const counts: Record<RowStatus, number> = { red: 0, amber: 0, green: 0, planning: 0 };
  for (const r of rows) counts[r.status] += 1;
  return counts;
}
