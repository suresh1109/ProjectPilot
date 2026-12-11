import { NextResponse } from "next/server";
import { GeminiOutputError } from "./gemini";
import { GeminiKeysExhaustedError, classifyGeminiError } from "./geminiKeys";

export function fail(status: number, error: string, code: string) {
  return NextResponse.json({ error, code }, { status });
}

/** Turns any error thrown while calling the AI into a clear JSON response. */
export function aiErrorResponse(err: unknown, label: string) {
  console.error(`[${label}]`, err);

  if (err instanceof GeminiKeysExhaustedError) {
    return fail(
      503,
      "All AI API keys are out of quota or invalid. Wait a minute and retry, or add a new key.",
      "KEYS_EXHAUSTED"
    );
  }
  if (err instanceof GeminiOutputError) {
    return fail(502, "The AI returned an invalid answer twice. Please try again.", "INVALID_AI_OUTPUT");
  }
  if (classifyGeminiError(err) === "transient") {
    return fail(503, "The AI service is busy. Please try again in a few seconds.", "AI_BUSY");
  }
  return fail(500, err instanceof Error ? err.message : "Unexpected error", "INTERNAL");
}
