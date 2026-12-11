"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  BRANCHES,
  LEVEL_LABELS,
  RATING_LABELS,
  SKILL_LIST,
  computeSkillLevel,
  defaultSkills,
} from "../lib/skills";
import { ui } from "./ui-classes";

export type SkillFormInitial = {
  full_name?: string | null;
  branch?: string | null;
  year?: number | null;
  hours_per_week?: number | null;
  team_size?: number | null;
  skills?: Record<string, number> | null;
};

const LEVEL_STYLE = {
  beginner: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
  intermediate: "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300",
  advanced: "bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-300",
} as const;

export default function SkillForm({
  initial,
  redirectTo = "/dashboard",
}: {
  initial?: SkillFormInitial;
  redirectTo?: string;
}) {
  const router = useRouter();

  const [fullName, setFullName] = useState(initial?.full_name ?? "");
  const [branch, setBranch] = useState(initial?.branch ?? BRANCHES[0]);
  const [year, setYear] = useState(String(initial?.year ?? 3));
  const [hours, setHours] = useState(String(initial?.hours_per_week ?? 5));
  const [team, setTeam] = useState(String(initial?.team_size ?? 1));
  const [skills, setSkills] = useState<Record<string, number>>({
    ...defaultSkills(),
    ...(initial?.skills ?? {}),
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const level = useMemo(() => computeSkillLevel(skills), [skills]);

  function rate(skill: string, value: number) {
    setSkills((prev) => ({ ...prev, [skill]: value }));
  }

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);

    const hoursNum = Number(hours);
    const teamNum = Number(team);
    if (fullName.trim().length < 2) return setError("Please enter your full name.");
    if (!Number.isInteger(hoursNum) || hoursNum < 1 || hoursNum > 40) {
      return setError("Hours per week must be a whole number between 1 and 40.");
    }
    if (!Number.isInteger(teamNum) || teamNum < 1 || teamNum > 6) {
      return setError("Team size must be a whole number between 1 and 6.");
    }

    setSaving(true);
    try {
      const res = await fetch("/api/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          full_name: fullName.trim(),
          branch,
          year: Number(year) || null,
          skill_level: level, // the server recomputes it anyway
          skills,
          hours_per_week: hoursNum,
          team_size: teamNum,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Could not save your profile. Please try again.");
        return;
      }
      router.push(redirectTo);
      router.refresh();
    } catch {
      setError("Network problem. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-8">
      {/* ---------- About you ---------- */}
      <section className={ui.card}>
        <h2 className="text-lg font-semibold">About you</h2>
        <p className={`${ui.muted} mb-4`}>
          This decides how realistic your project plan will be.
        </p>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label htmlFor="fullName" className={ui.label}>
              Full name
            </label>
            <input
              id="fullName"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className={ui.input}
            />
          </div>

          <div>
            <label htmlFor="branch" className={ui.label}>
              Branch
            </label>
            <select
              id="branch"
              value={branch ?? ""}
              onChange={(e) => setBranch(e.target.value)}
              className={ui.input}
            >
              {BRANCHES.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="year" className={ui.label}>
              Year of study
            </label>
            <select
              id="year"
              value={year}
              onChange={(e) => setYear(e.target.value)}
              className={ui.input}
            >
              {[1, 2, 3, 4].map((y) => (
                <option key={y} value={y}>
                  Year {y}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="hours" className={ui.label}>
              Hours per week you can give (per person)
            </label>
            <input
              id="hours"
              type="number"
              min={1}
              max={40}
              value={hours}
              onChange={(e) => setHours(e.target.value)}
              className={ui.input}
            />
          </div>

          <div>
            <label htmlFor="team" className={ui.label}>
              Team size
            </label>
            <input
              id="team"
              type="number"
              min={1}
              max={6}
              value={team}
              onChange={(e) => setTeam(e.target.value)}
              className={ui.input}
            />
          </div>
        </div>
      </section>

      {/* ---------- Skills ---------- */}
      <section className={ui.card}>
        <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">Rate your skills</h2>
          <span className={`${ui.badge} ${LEVEL_STYLE[level]}`}>
            Estimated level: {LEVEL_LABELS[level]}
          </span>
        </div>
        <p className={`${ui.muted} mb-4`}>
          Be honest: 1 = never used, 3 = can follow tutorials, 5 = can build on my own. Honest
          ratings give you a plan you can actually finish.
        </p>

        <ul className="divide-y divide-neutral-200 dark:divide-neutral-800">
          {SKILL_LIST.map((skill) => {
            const value = skills[skill] ?? 1;
            return (
              <li
                key={skill}
                className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <span className="text-sm font-medium sm:w-44">{skill}</span>

                <div
                  role="radiogroup"
                  aria-label={`${skill} rating`}
                  className="flex items-center gap-1"
                >
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button
                      key={n}
                      type="button"
                      role="radio"
                      aria-checked={value === n}
                      title={RATING_LABELS[n]}
                      onClick={() => rate(skill, n)}
                      className={`h-9 w-9 rounded-lg border text-sm font-medium transition ${
                        value === n
                          ? "border-indigo-600 bg-indigo-600 text-white"
                          : "border-neutral-300 hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800"
                      }`}
                    >
                      {n}
                    </button>
                  ))}
                </div>

                <span className={`${ui.muted} sm:w-40 sm:text-right`}>{RATING_LABELS[value]}</span>
              </li>
            );
          })}
        </ul>
      </section>

      {error ? <div className={ui.error}>{error}</div> : null}

      <div className="flex justify-end">
        <button type="submit" disabled={saving} className={ui.primary}>
          {saving ? "Saving..." : "Save profile"}
        </button>
      </div>
    </form>
  );
}
