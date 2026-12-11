import { GoogleGenAI } from "@google/genai";
import type { z } from "zod";
import {
  withKeyRotation,
  classifyGeminiError,
  GeminiKeysExhaustedError,
} from "./geminiKeys";

/**
 * Gemini wrapper used by every agent.
 *
 * - Creates the GoogleGenAI client INSIDE withKeyRotation, so an invalid/expired/
 *   out-of-quota key automatically fails over to the next key.
 * - Transient Google errors (503, timeouts) are retried with exponential backoff.
 * - JSON mode + Zod validation; one automatic retry that tells the model what was wrong.
 *
 * NOTE: do not import "server-only" here, so scripts (npx tsx) can reuse this file.
 */

export class GeminiOutputError extends Error {
  constructor(message: string, public readonly rawOutput: string) {
    super(message);
    this.name = "GeminiOutputError";
  }
}

const TRANSIENT_BACKOFF_MS = [2000, 4000, 8000];
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function getModelName(): string {
  return process.env.GEMINI_MODEL || "gemini-2.5-flash";
}

/* ------------------------------------------------------------------ */
/* Low level: one generation with key failover + transient backoff     */
/* ------------------------------------------------------------------ */

async function generate(opts: {
  system: string;
  prompt: string;
  temperature: number;
  json: boolean;
}): Promise<string> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await withKeyRotation(async (apiKey) => {
        const ai = new GoogleGenAI({
          apiKey,
          // Optional: only used for tests or a proxy
          ...(process.env.GEMINI_BASE_URL
            ? { httpOptions: { baseUrl: process.env.GEMINI_BASE_URL } }
            : {}),
        });

        const response = await ai.models.generateContent({
          model: getModelName(),
          contents: opts.prompt,
          config: {
            systemInstruction: opts.system,
            temperature: opts.temperature,
            ...(opts.json ? { responseMimeType: "application/json" } : {}),
          },
        });

        const text = response.text;
        if (!text || !text.trim()) {
          throw new Error(
            "Gemini returned an empty response (it may have been blocked by safety filters)."
          );
        }
        return text;
      });
    } catch (err) {
      // All keys failed: nothing more to try right now
      if (err instanceof GeminiKeysExhaustedError) throw err;

      if (
        classifyGeminiError(err) === "transient" &&
        attempt < TRANSIENT_BACKOFF_MS.length
      ) {
        await sleep(TRANSIENT_BACKOFF_MS[attempt]);
        continue;
      }
      throw err;
    }
  }
}

/* ------------------------------------------------------------------ */
/* JSON helpers                                                        */
/* ------------------------------------------------------------------ */

/** Parses JSON even if the model wrapped it in ```json fences or added text around it. */
export function extractJson(text: string): unknown {
  let t = text.trim();

  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) t = fence[1].trim();

  try {
    return JSON.parse(t);
  } catch {
    const start = t.indexOf("{");
    const end = t.lastIndexOf("}");
    if (start !== -1 && end > start) {
      return JSON.parse(t.slice(start, end + 1));
    }
    throw new Error("No JSON object found in the model output");
  }
}

function formatIssues(error: z.ZodError): string {
  return error.issues
    .slice(0, 12)
    .map((i) => `- ${i.path.join(".") || "(root)"}: ${i.message}`)
    .join("\n");
}

/* ------------------------------------------------------------------ */
/* Public API                                                          */
/* ------------------------------------------------------------------ */

/**
 * Calls Gemini in JSON mode and returns data validated by the Zod schema.
 * If the first answer is invalid, retries once and tells the model exactly what was wrong.
 */
export type AttemptInfo = {
  /** 1 for the first answer, 2 for the rewrite */
  attempt: number;
  valid: boolean;
  /** what was wrong, when valid is false */
  problem?: string;
};

export async function callGemini<T>(params: {
  system: string;
  prompt: string;
  schema: z.ZodType<T>;
  temperature?: number;
  /** Optional: called after every answer is checked. Used by the evaluation script. */
  onAttempt?: (info: AttemptInfo) => void;
}): Promise<T> {
  const { system, prompt, schema, temperature = 0.3, onAttempt } = params;

  let currentPrompt = prompt;
  let lastRaw = "";
  let lastProblem = "";

  for (let attempt = 0; attempt < 2; attempt++) {
    const raw = await generate({
      system,
      prompt: currentPrompt,
      temperature: attempt === 0 ? temperature : Math.min(temperature, 0.2),
      json: true,
    });
    lastRaw = raw;

    try {
      const parsed = extractJson(raw);
      const result = schema.safeParse(parsed);
      if (result.success) {
        onAttempt?.({ attempt: attempt + 1, valid: true });
        return result.data;
      }
      lastProblem = formatIssues(result.error);
    } catch (e) {
      lastProblem = `The output was not valid JSON (${
        e instanceof Error ? e.message : String(e)
      }).`;
    }
    onAttempt?.({ attempt: attempt + 1, valid: false, problem: lastProblem });

    currentPrompt =
      `${prompt}\n\n---\n` +
      `Your previous answer was rejected for these problems:\n${lastProblem}\n\n` +
      `Return the COMPLETE corrected JSON object only. No markdown fences, no commentary.`;
  }

  throw new GeminiOutputError(
    `Gemini returned invalid output twice. ${lastProblem}`,
    lastRaw
  );
}

/** Plain-text generation (used later for documents: synopsis, methodology, reports). */
export async function callGeminiText(params: {
  system: string;
  prompt: string;
  temperature?: number;
}): Promise<string> {
  const text = await generate({
    system: params.system,
    prompt: params.prompt,
    temperature: params.temperature ?? 0.5,
    json: false,
  });
  return text.trim();
}
