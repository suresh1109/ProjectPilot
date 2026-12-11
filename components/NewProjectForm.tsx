"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "../lib/supabase/client";
import { NewProjectInputSchema } from "../lib/schemas";
import { ui } from "./ui-classes";

const MAX_CHARS = 500;
const DURATIONS = [4, 6, 8, 10, 12, 16];

const EXAMPLES = [
  "A web app where students book lab equipment slots and faculty approve them, with email reminders.",
  "An app that tracks my daily study hours and suggests a weekly timetable based on upcoming exams.",
  "A chatbot for our college website that answers admission and fee questions from a FAQ document.",
  "An IoT soil moisture monitor that sends a phone alert when plants need water.",
];

export default function NewProjectForm({
  hoursPerWeek,
  teamSize,
  skillLevel,
}: {
  hoursPerWeek: number;
  teamSize: number;
  skillLevel: string | null;
}) {
  const router = useRouter();
  const [idea, setIdea] = useState("");
  const [weeks, setWeeks] = useState("8");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);

    const parsed = NewProjectInputSchema.safeParse({
      idea_text: idea.trim(),
      duration_weeks: Number(weeks),
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Please check your idea and try again.");
      return;
    }

    setSaving(true);
    try {
      const supabase = createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) {
        router.push("/login");
        return;
      }

      const { data, error: insertError } = await supabase
        .from("projects")
        .insert({
          student_id: user.id,
          idea_text: parsed.data.idea_text,
          duration_weeks: parsed.data.duration_weeks,
        })
        .select("id")
        .single();

      if (insertError || !data) {
        setError(insertError?.message ?? "Could not save your project. Please try again.");
        return;
      }

      // run=1 tells the project page to start the agent pipeline right away
      router.push(`/projects/${data.id}?run=1`);
    } catch {
      setError("Network problem. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-6">
      <section className={ui.card}>
        <label htmlFor="idea" className={ui.label}>
          Your project idea
        </label>
        <textarea
          id="idea"
          value={idea}
          onChange={(e) => setIdea(e.target.value.slice(0, MAX_CHARS))}
          rows={5}
          className={ui.input}
          placeholder="Example: A web app where students can book lab equipment slots and faculty can approve them..."
        />
        <div className="mt-1 flex items-center justify-between">
          <span className={ui.muted}>At least 20 characters. Be specific about who uses it.</span>
          <span className={ui.muted}>
            {idea.length}/{MAX_CHARS}
          </span>
        </div>

        <div className="mt-4">
          <div className={`${ui.muted} mb-2`}>Need inspiration? Click an example:</div>
          <div className="flex flex-wrap gap-2">
            {EXAMPLES.map((ex) => (
              <button
                key={ex}
                type="button"
                onClick={() => setIdea(ex)}
                className="rounded-full border border-neutral-300 px-3 py-1 text-left text-xs transition hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800"
              >
                {ex.length > 60 ? `${ex.slice(0, 60)}...` : ex}
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className={ui.card}>
        <label htmlFor="weeks" className={ui.label}>
          Project duration
        </label>
        <select
          id="weeks"
          value={weeks}
          onChange={(e) => setWeeks(e.target.value)}
          className={`${ui.input} sm:w-48`}
        >
          {DURATIONS.map((w) => (
            <option key={w} value={w}>
              {w} weeks
            </option>
          ))}
        </select>
        <p className={`${ui.muted} mt-3`}>
          Your plan will be built for {hoursPerWeek} h/week
          {teamSize > 1 ? ` x ${teamSize} people` : ""}
          {skillLevel ? `, ${skillLevel} level` : ""}. You can change this in your profile.
        </p>
      </section>

      {error ? <div className={ui.error}>{error}</div> : null}

      <div className="flex justify-end">
        <button type="submit" disabled={saving} className={ui.primary}>
          {saving ? "Saving..." : "Generate my blueprint"}
        </button>
      </div>
    </form>
  );
}
