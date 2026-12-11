import { ProfileInputSchema, type ProfileInput } from "./schemas";
import { computeSkillLevel } from "./skills";

export type ProfileValidation =
  | { ok: true; data: ProfileInput }
  | { ok: false; error: string };

/**
 * Validates the body sent to /api/profile.
 * - The skill level is ALWAYS recomputed on the server for students (never trusted from the browser).
 * - Students must rate at least 5 skills; faculty only need a name.
 */
export function validateProfileBody(raw: unknown, role: "student" | "faculty"): ProfileValidation {
  const parsed = ProfileInputSchema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const where = issue.path.length ? issue.path.join(".") : "profile";
    return { ok: false, error: `${where}: ${issue.message}` };
  }

  const d = parsed.data;
  const name = d.full_name.trim();
  if (name.length < 2) {
    return { ok: false, error: "Please enter your full name." };
  }
  if (role === "student" && Object.keys(d.skills).length < 5) {
    return { ok: false, error: "Please rate at least 5 skills." };
  }

  return {
    ok: true,
    data: {
      ...d,
      full_name: name,
      branch: d.branch?.trim() || null,
      skill_level: role === "student" ? computeSkillLevel(d.skills) : d.skill_level,
    },
  };
}
