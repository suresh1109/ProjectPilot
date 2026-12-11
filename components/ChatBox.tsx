"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { runReplan, type ReplanStep } from "../lib/replanRunner";
import { ui } from "./ui-classes";

export type ChatMessageView = { id: string; role: "user" | "assistant"; content: string };

type Msg = ChatMessageView & { note?: string };

type PlanState =
  | null
  | { state: "running"; step: ReplanStep }
  | { state: "done"; version: number }
  | { state: "failed"; message: string; reason: string | null; step: ReplanStep };

const MAX_CHARS = 2000;

const QUICK_REPLIES = [
  { label: "Weekly check-in", text: "Weekly check-in: let's review how my week went." },
  { label: "I'm blocked", text: "I'm stuck on something and need help getting unblocked." },
  { label: "What next?", text: "What should I focus on next?" },
];

export default function ChatBox({
  projectId,
  initialMessages,
  currentWeek,
  durationWeeks,
}: {
  projectId: string;
  initialMessages: ChatMessageView[];
  currentWeek: number;
  durationWeeks: number;
}) {
  const router = useRouter();
  const [messages, setMessages] = useState<Msg[]>(initialMessages);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [plan, setPlan] = useState<PlanState>(null);
  const [info, setInfo] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  const replanning = plan?.state === "running";
  const busy = sending || replanning;

  useEffect(() => {
    endRef.current?.scrollIntoView?.({ behavior: "smooth", block: "end" });
  }, [messages, plan]);

  async function startReplan(reason: string | null) {
    setInfo(null);
    setPlan({ state: "running", step: "milestone" });
    const result = await runReplan({
      projectId,
      reason,
      onStep: (step) => setPlan({ state: "running", step }),
    });
    if (result.ok) {
      setPlan({ state: "done", version: result.version });
    } else {
      setPlan({ state: "failed", message: result.message, reason, step: result.step });
    }
    router.refresh();
  }

  async function send(text: string) {
    const content = text.trim();
    if (!content || busy) return;

    setError(null);
    setInfo(null);
    setPlan(null);
    setSending(true);

    const tempId = `tmp-${Date.now()}`;
    setMessages((m) => [...m, { id: tempId, role: "user", content }]);
    setInput("");

    let replanReason: string | null = null;
    let shouldReplan = false;

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectId, message: content }),
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        // Nothing was saved: take the message back so the student can resend it
        setMessages((m) => m.filter((x) => x.id !== tempId));
        setInput(content);
        setError(data.error ?? "The mentor could not answer. Please try again.");
        return;
      }

      const note = data.progress_update
        ? `Progress saved: week ${data.progress_update.week} · ${data.progress_update.completion_pct}% complete`
        : undefined;

      setMessages((m) => [
        ...m,
        { id: `a-${Date.now()}`, role: "assistant", content: String(data.reply ?? ""), note },
      ]);

      if (data.progress_update) router.refresh();

      if (data.replan?.needed) {
        shouldReplan = true;
        replanReason = data.replan.reason ?? null;
      } else if (data.replan?.skipped) {
        setInfo(data.replan.skipped);
      }
    } catch {
      setMessages((m) => m.filter((x) => x.id !== tempId));
      setInput(content);
      setError("Network problem. Please try again.");
    } finally {
      setSending(false);
    }

    if (shouldReplan) await startReplan(replanReason);
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void send(input);
    }
  }

  return (
    <div className={`${ui.card} flex flex-col p-0`}>
      <div
        role="log"
        aria-live="polite"
        aria-label="Conversation with your mentor"
        className="max-h-[60vh] min-h-[320px] space-y-4 overflow-y-auto p-5"
      >
        {messages.length === 0 ? (
          <div className="flex justify-start">
            <div className="max-w-[85%] rounded-2xl rounded-bl-sm bg-neutral-100 px-4 py-3 text-sm dark:bg-neutral-800">
              Hi! I'm your project mentor. You're in week {currentWeek} of {durationWeeks}. Tell me
              how things are going, ask me anything about your plan, or tap{" "}
              <strong>Weekly check-in</strong> and we'll go through your week together.
            </div>
          </div>
        ) : null}

        {messages.map((m) => (
          <div key={m.id} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
            <div className="max-w-[85%]">
              <div
                className={`whitespace-pre-wrap rounded-2xl px-4 py-3 text-sm ${
                  m.role === "user"
                    ? "rounded-br-sm bg-indigo-600 text-white"
                    : "rounded-bl-sm bg-neutral-100 dark:bg-neutral-800"
                }`}
              >
                {m.content}
              </div>
              {m.note ? (
                <div className="mt-1 text-xs text-green-700 dark:text-green-400">✓ {m.note}</div>
              ) : null}
            </div>
          </div>
        ))}

        {sending ? (
          <div className="flex justify-start" aria-label="Mentor is typing">
            <div className="rounded-2xl rounded-bl-sm bg-neutral-100 px-4 py-3 dark:bg-neutral-800">
              <span className="inline-flex gap-1">
                <span className="h-2 w-2 animate-bounce rounded-full bg-neutral-400 [animation-delay:-0.3s]" />
                <span className="h-2 w-2 animate-bounce rounded-full bg-neutral-400 [animation-delay:-0.15s]" />
                <span className="h-2 w-2 animate-bounce rounded-full bg-neutral-400" />
              </span>
            </div>
          </div>
        ) : null}

        <div ref={endRef} />
      </div>

      {/* ---------- Plan update banners ---------- */}
      {plan?.state === "running" ? (
        <div
          role="status"
          className="border-t border-indigo-200 bg-indigo-50 px-5 py-3 text-sm text-indigo-900 dark:border-indigo-900 dark:bg-indigo-950/40 dark:text-indigo-200"
        >
          Updating your plan...{" "}
          {plan.step === "milestone"
            ? "re-planning the remaining weeks (step 1 of 2)"
            : "re-checking the risks (step 2 of 2)"}
        </div>
      ) : null}

      {plan?.state === "done" ? (
        <div
          role="status"
          className="border-t border-green-200 bg-green-50 px-5 py-3 text-sm text-green-900 dark:border-green-900 dark:bg-green-950/40 dark:text-green-200"
        >
          Your plan was updated{plan.version > 1 ? ` (version ${plan.version})` : ""}.{" "}
          <Link href={`/projects/${projectId}`} className="font-medium underline">
            View the updated plan
          </Link>
        </div>
      ) : null}

      {plan?.state === "failed" ? (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-3 border-t border-red-200 bg-red-50 px-5 py-3 text-sm text-red-900 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200"
        >
          <span>
            The plan could not be updated ({plan.message}). Your progress is saved, so nothing is lost.
          </span>
          <button
            type="button"
            onClick={() => void startReplan(plan.reason)}
            className={ui.secondary}
          >
            Retry plan update
          </button>
        </div>
      ) : null}

      {info ? (
        <div role="status" className="border-t border-neutral-200 px-5 py-2 text-xs text-neutral-600 dark:border-neutral-800 dark:text-neutral-400">
          {info}
        </div>
      ) : null}

      {/* ---------- Composer ---------- */}
      <div className="border-t border-neutral-200 p-4 dark:border-neutral-800">
        {error ? <div className={`${ui.error} mb-3`}>{error}</div> : null}

        {input.trim().length === 0 && !busy ? (
          <div className="mb-3 flex flex-wrap gap-2">
            {QUICK_REPLIES.map((q) => (
              <button
                key={q.label}
                type="button"
                onClick={() => void send(q.text)}
                className="rounded-full border border-neutral-300 px-3 py-1 text-xs transition hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800"
              >
                {q.label}
              </button>
            ))}
          </div>
        ) : null}

        <div className="flex items-end gap-2">
          <label htmlFor="chat-input" className="sr-only">
            Message to your mentor
          </label>
          <textarea
            id="chat-input"
            rows={2}
            value={input}
            disabled={busy}
            onChange={(e) => setInput(e.target.value.slice(0, MAX_CHARS))}
            onKeyDown={onKeyDown}
            placeholder="Tell your mentor how the week went, or ask a question... (Enter to send, Shift+Enter for a new line)"
            className={ui.input}
          />
          <button
            type="button"
            onClick={() => void send(input)}
            disabled={busy || input.trim().length === 0}
            className={ui.primary}
          >
            Send
          </button>
        </div>
      </div>
    </div>
  );
}
