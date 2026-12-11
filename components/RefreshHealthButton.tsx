"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ui } from "./ui-classes";

/** Regenerates the mentor note for ONE project (faculty detail page). */
export default function RefreshHealthButton({ projectId }: { projectId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  async function refresh() {
    setBusy(true);
    setNote(null);
    try {
      const res = await fetch("/api/faculty/health", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setNote({ kind: "error", text: data.error ?? "Could not refresh the summary." });
        return;
      }
      setNote({
        kind: "ok",
        text:
          data.source === "rules"
            ? "Updated using the built-in rules (the AI was unavailable)."
            : "Summary updated.",
      });
      router.refresh();
    } catch {
      setNote({ kind: "error", text: "Network problem. Please try again." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col items-start gap-2">
      <button type="button" onClick={() => void refresh()} disabled={busy} className={ui.secondary}>
        {busy ? "Writing summary..." : "Refresh summary"}
      </button>
      {note ? (
        <span role={note.kind === "error" ? "alert" : "status"} className={note.kind === "error" ? "text-sm text-red-700" : ui.muted}>
          {note.text}
        </span>
      ) : null}
    </div>
  );
}
