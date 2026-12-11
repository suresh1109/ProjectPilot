import type { SkillLevel } from "./schemas";

/** Skills the student rates during onboarding (keys are stored in profiles.skills). */
export const SKILL_LIST = [
  "HTML/CSS",
  "JavaScript",
  "React",
  "Node.js",
  "Python",
  "Java",
  "SQL",
  "APIs",
  "Git",
  "ML basics",
  "UI design",
  "Testing",
  "Cloud/deployment",
  "Mobile dev",
  "IoT/hardware",
] as const;

export const RATING_LABELS: Record<number, string> = {
  1: "Never used",
  2: "Beginner",
  3: "Can follow tutorials",
  4: "Comfortable",
  5: "Can build alone",
};

/** Every skill starts at 1 ("never used"), which is an honest default. */
export function defaultSkills(): Record<string, number> {
  return Object.fromEntries(SKILL_LIST.map((s) => [s, 1]));
}

/**
 * Overall level from the average of the student's 6 strongest skills.
 * (A plain average over all 15 skills would label a good web developer
 * a "beginner" just because they never touched mobile or IoT.)
 *   below 2.5 -> beginner,  below 3.8 -> intermediate,  otherwise advanced
 */
export function computeSkillLevel(skills: Record<string, number>): SkillLevel {
  const top = Object.values(skills ?? {})
    .filter((v) => Number.isFinite(v))
    .sort((a, b) => b - a)
    .slice(0, 6);
  if (top.length === 0) return "beginner";
  const avg = top.reduce((sum, v) => sum + v, 0) / top.length;
  if (avg < 2.5) return "beginner";
  if (avg < 3.8) return "intermediate";
  return "advanced";
}

export const LEVEL_LABELS: Record<SkillLevel, string> = {
  beginner: "Beginner",
  intermediate: "Intermediate",
  advanced: "Advanced",
};

export const BRANCHES = [
  "Computer Science (CSE)",
  "Information Technology",
  "AI & Data Science",
  "Electronics (ECE)",
  "Electrical (EEE)",
  "Mechanical",
  "Civil",
  "Other",
] as const;
