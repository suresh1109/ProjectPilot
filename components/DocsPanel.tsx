"use client";

import { useMemo, useState } from "react";
import MarkdownView from "./MarkdownView";
import { DOC_DESCRIPTIONS, DOC_LABELS, DOC_TYPES } from "../lib/docTypes";
import type { DocumentType } from "../lib/schemas";
import { ui } from "./ui-classes";

export type DocView = {
  id: string;
  type: DocumentType;
  content: string;
  created_at: string;
};

function formatWhen(iso: string) {
  return new Date(iso).toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function DocsPanel({
  projectId,
  initialDocs,
}: {
  projectId: string;
  initialDocs: DocView[];
}) {
  // Newest first
  const [docs, setDocs] = useState<DocView[]>(initialDocs);
  const [selectedId, setSelectedId] = useState<string | null>(initialDocs[0]?.id ?? null);
  const [generating, setGenerating] = useState<DocumentType | null>(null);
  const [downloading, setDownloading] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selected = docs.find((d) => d.id === selectedId) ?? null;
  const busy = generating !== null || downloading !== null;

  // v1 = the oldest document of that type
  const versionOf = useMemo(() => {
    const map = new Map<string, { n: number; of: number }>();
    for (const t of DOC_TYPES) {
      const ofType = docs
        .filter((d) => d.type === t)
        .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
      ofType.forEach((d, i) => map.set(d.id, { n: i + 1, of: ofType.length }));
    }
    return map;
  }, [docs]);

  async function generate(type: DocumentType) {
    if (busy) return;
    setError(null);
    setCopied(false);
    setGenerating(type);
    try {
      const res = await fetch("/api/docs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectId, type }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.document) {
        setError(data.error ?? "Could not write the document. Please try again.");
        return;
      }
      const doc = data.document as DocView;
      setDocs((d) => [doc, ...d]);
      setSelectedId(doc.id);
    } catch {
      setError("Network problem. Please try again.");
    } finally {
      setGenerating(null);
    }
  }

  async function copy(doc: DocView) {
    setError(null);
    try {
      await navigator.clipboard.writeText(doc.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Your browser blocked copying. Select the text in the preview and copy it manually.");
    }
  }

  async function download(doc: DocView) {
    if (busy) return;
    setError(null);
    setDownloading(doc.id);
    try {
      const res = await fetch("/api/docs/export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ documentId: doc.id }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error ?? "Could not create the Word file.");
        return;
      }
      const blob = await res.blob();
      const name =
        /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1] ??
        `${doc.type}.docx`;

      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      setError("Network problem. Please try again.");
    } finally {
      setDownloading(null);
    }
  }

  return (
    <div className="space-y-6">
      {/* ---------- Generate ---------- */}
      <section className="grid gap-4 md:grid-cols-3">
        {DOC_TYPES.map((type) => {
          const count = docs.filter((d) => d.type === type).length;
          const active = generating === type;
          return (
            <div key={type} className={`${ui.card} flex flex-col`}>
              <h2 className="text-base font-semibold">{DOC_LABELS[type]}</h2>
              <p className={`${ui.muted} mt-1 flex-1`}>{DOC_DESCRIPTIONS[type]}</p>
              <button
                type="button"
                onClick={() => void generate(type)}
                disabled={busy}
                className={`${count === 0 ? ui.primary : ui.secondary} mt-4`}
              >
                {active ? (
                  <span className="inline-flex items-center gap-2">
                    <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
                    Writing...
                  </span>
                ) : count === 0 ? (
                  `Generate ${DOC_LABELS[type].toLowerCase()}`
                ) : (
                  "Generate a new version"
                )}
              </button>
            </div>
          );
        })}
      </section>

      {generating ? (
        <div
          role="status"
          className="rounded-lg border border-indigo-200 bg-indigo-50 px-4 py-3 text-sm text-indigo-900 dark:border-indigo-900 dark:bg-indigo-950/40 dark:text-indigo-200"
        >
          Writing your {DOC_LABELS[generating].toLowerCase()} from your blueprint and progress. This
          takes about 10 to 30 seconds.
        </div>
      ) : null}

      {error ? (
        <div role="alert" className={ui.error}>
          {error}
        </div>
      ) : null}

      {/* ---------- Preview + history ---------- */}
      {docs.length === 0 ? (
        <div className={`${ui.card} text-center`}>
          <p className="font-medium">No documents yet</p>
          <p className={`${ui.muted} mt-1`}>
            Pick a document above. Each one is written from your own blueprint and progress updates.
          </p>
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[1fr_280px]">
          <section className={ui.card} aria-live="polite">
            {selected ? (
              <>
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-neutral-200 pb-4 dark:border-neutral-800">
                  <div>
                    <div className="text-xs font-semibold uppercase tracking-wide text-indigo-600">
                      {DOC_LABELS[selected.type]} · version {versionOf.get(selected.id)?.n} of{" "}
                      {versionOf.get(selected.id)?.of}
                    </div>
                    <div className={ui.muted}>Written {formatWhen(selected.created_at)}</div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => void copy(selected)}
                      disabled={downloading !== null}
                      className={ui.secondary}
                    >
                      {copied ? "Copied" : "Copy text"}
                    </button>
                    <button
                      type="button"
                      onClick={() => void generate(selected.type)}
                      disabled={busy}
                      className={ui.secondary}
                    >
                      Regenerate
                    </button>
                    <button
                      type="button"
                      onClick={() => void download(selected)}
                      disabled={busy}
                      className={ui.primary}
                    >
                      {downloading === selected.id ? "Preparing..." : "Download .docx"}
                    </button>
                  </div>
                </div>

                <MarkdownView markdown={selected.content} />

                <p className={`${ui.muted} mt-6 border-t border-neutral-200 pt-4 dark:border-neutral-800`}>
                  This draft was written by AI from your project data. Read it carefully and correct
                  anything that is not right before you submit it.
                </p>
              </>
            ) : (
              <p className={ui.muted}>Select a document from the list.</p>
            )}
          </section>

          <aside className={ui.card}>
            <h2 className="mb-3 text-base font-semibold">Saved versions</h2>
            <ul className="space-y-2">
              {docs.map((d) => {
                const v = versionOf.get(d.id);
                const isSelected = d.id === selectedId;
                return (
                  <li key={d.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedId(d.id);
                        setCopied(false);
                      }}
                      aria-current={isSelected ? "true" : undefined}
                      className={`w-full rounded-lg border px-3 py-2 text-left text-sm transition ${
                        isSelected
                          ? "border-indigo-600 bg-indigo-50 dark:bg-indigo-950/40"
                          : "border-neutral-200 hover:bg-neutral-100 dark:border-neutral-800 dark:hover:bg-neutral-800"
                      }`}
                    >
                      <div className="font-medium">
                        {DOC_LABELS[d.type]} v{v?.n}
                      </div>
                      <div className={ui.muted}>{formatWhen(d.created_at)}</div>
                    </button>
                  </li>
                );
              })}
            </ul>
          </aside>
        </div>
      )}
    </div>
  );
}
