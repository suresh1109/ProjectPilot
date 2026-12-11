/**
 * Gemini API key pool with automatic failover.
 *
 * - Reads 1..N keys from env (GEMINI_API_KEYS, GEMINI_API_KEY_1..10, GEMINI_API_KEY).
 * - If a key is invalid / expired / out of quota, it is put on a cooldown and the
 *   next key is used automatically, within the same request.
 * - Transient errors (503, timeouts) are NOT blamed on the key; they are re-thrown
 *   so the caller (lib/gemini.ts) can retry with backoff.
 *
 * Usage (inside lib/gemini.ts):
 *
 *   const result = await withKeyRotation(async (apiKey) => {
 *     const ai = new GoogleGenAI({ apiKey });
 *     return ai.models.generateContent({ ... });
 *   });
 *
 * Note: cooldown state lives in server memory. On serverless hosting each warm
 * instance keeps its own state, which is fine: a bad key simply gets skipped
 * again after one failed attempt.
 */

export type GeminiErrorKind = "invalid_key" | "quota" | "transient" | "other";

type KeyState = {
  disabledUntil: number; // epoch ms; 0 = available
  strikes: number; // consecutive quota failures
  lastError?: string;
};

type Pool = { states: Map<string, KeyState>; cursor: number };

const g = globalThis as unknown as { __geminiPool?: Pool };
const pool: Pool = (g.__geminiPool ??= { states: new Map(), cursor: 0 });

const HOUR = 60 * 60 * 1000;
const QUOTA_BASE_COOLDOWN_MS = 90 * 1000; // doubles with every consecutive strike
const QUOTA_MAX_COOLDOWN_MS = HOUR;
const INVALID_COOLDOWN_MS = 24 * HOUR;

export class GeminiKeysExhaustedError extends Error {
  constructor(message: string, public readonly details: string[]) {
    super(message);
    this.name = "GeminiKeysExhaustedError";
  }
}

/* ------------------------------------------------------------------ */
/* Loading keys                                                        */
/* ------------------------------------------------------------------ */

export function loadKeys(): string[] {
  const raw: string[] = [];

  if (process.env.GEMINI_API_KEYS) {
    raw.push(...process.env.GEMINI_API_KEYS.split(/[,\s]+/));
  }
  for (let i = 1; i <= 10; i++) {
    const k = process.env[`GEMINI_API_KEY_${i}`];
    if (k) raw.push(k);
  }
  if (process.env.GEMINI_API_KEY) raw.push(process.env.GEMINI_API_KEY);

  const cleaned = raw
    .map((k) => k.trim().replace(/^["']|["']$/g, ""))
    .filter(Boolean);

  return Array.from(new Set(cleaned));
}

export function maskKey(key: string): string {
  if (key.length <= 10) return "****";
  return `${key.slice(0, 6)}...${key.slice(-4)}`;
}

function stateOf(key: string): KeyState {
  let s = pool.states.get(key);
  if (!s) {
    s = { disabledUntil: 0, strikes: 0 };
    pool.states.set(key, s);
  }
  return s;
}

/* ------------------------------------------------------------------ */
/* Error classification                                                */
/* ------------------------------------------------------------------ */

export function classifyGeminiError(err: unknown): GeminiErrorKind {
  const e = err as { status?: number; code?: number; message?: string } | undefined;
  const rawStatus = e?.status ?? e?.code;
  const status = typeof rawStatus === "number" ? rawStatus : Number(rawStatus);
  const msg = String(e?.message ?? err ?? "").toLowerCase();

  // Quota / rate limit (check first: a 429 body may also mention "key")
  if (
    status === 429 ||
    msg.includes("resource_exhausted") ||
    msg.includes("quota") ||
    msg.includes("rate limit") ||
    msg.includes("too many requests")
  ) {
    return "quota";
  }

  // Key problems: invalid, expired, revoked, not allowed
  if (
    status === 401 ||
    status === 403 ||
    msg.includes("api key not valid") ||
    msg.includes("api_key_invalid") ||
    msg.includes("api key expired") ||
    msg.includes("key expired") ||
    msg.includes("permission_denied") ||
    msg.includes("unauthenticated") ||
    (status === 400 && msg.includes("api key"))
  ) {
    return "invalid_key";
  }

  // Temporary Google-side problems
  if (
    status === 500 ||
    status === 502 ||
    status === 503 ||
    status === 504 ||
    msg.includes("unavailable") ||
    msg.includes("overloaded") ||
    msg.includes("deadline") ||
    msg.includes("fetch failed") ||
    msg.includes("econnreset") ||
    msg.includes("timeout")
  ) {
    return "transient";
  }

  return "other";
}

/* ------------------------------------------------------------------ */
/* Cooldown bookkeeping                                                */
/* ------------------------------------------------------------------ */

function markKeyFailed(key: string, kind: "invalid_key" | "quota", message: string) {
  const s = stateOf(key);
  s.lastError = message.slice(0, 200);

  if (kind === "invalid_key") {
    s.disabledUntil = Date.now() + INVALID_COOLDOWN_MS;
    return;
  }

  const cooldown = Math.min(
    QUOTA_BASE_COOLDOWN_MS * Math.pow(2, s.strikes),
    QUOTA_MAX_COOLDOWN_MS
  );
  s.strikes += 1;
  s.disabledUntil = Date.now() + cooldown;
}

function markKeyOk(key: string) {
  const s = stateOf(key);
  s.strikes = 0;
  s.disabledUntil = 0;
  s.lastError = undefined;
}

/* ------------------------------------------------------------------ */
/* Picking a key                                                       */
/* ------------------------------------------------------------------ */

function pickAvailable(keys: string[], tried: Set<string>): string | null {
  const now = Date.now();
  for (let i = 0; i < keys.length; i++) {
    const idx = (pool.cursor + i) % keys.length;
    const key = keys[idx];
    if (tried.has(key)) continue;
    if (stateOf(key).disabledUntil <= now) {
      pool.cursor = idx;
      return key;
    }
  }
  return null;
}

/** Last resort when every key is cooling down: try the one that recovers soonest. */
function pickSoonest(keys: string[], tried: Set<string>): string | null {
  let best: string | null = null;
  let bestAt = Infinity;
  for (const key of keys) {
    if (tried.has(key)) continue;
    const at = stateOf(key).disabledUntil;
    if (at < bestAt) {
      best = key;
      bestAt = at;
    }
  }
  return best;
}

/* ------------------------------------------------------------------ */
/* Public API                                                          */
/* ------------------------------------------------------------------ */

export type KeyInfo = { index: number; total: number; masked: string };

/**
 * Runs `fn` with an API key. If the key is invalid/expired or out of quota,
 * automatically retries the same call with the next key.
 * Other errors (including transient ones) are re-thrown unchanged.
 */
export async function withKeyRotation<T>(
  fn: (apiKey: string, info: KeyInfo) => Promise<T>
): Promise<T> {
  const keys = loadKeys();
  if (keys.length === 0) {
    throw new Error(
      "No Gemini API key configured. Set GEMINI_API_KEYS=key1,key2,key3 in .env.local"
    );
  }

  const roundRobin = process.env.GEMINI_KEY_STRATEGY === "round_robin";
  const tried = new Set<string>();
  const failures: string[] = [];

  while (tried.size < keys.length) {
    const key = pickAvailable(keys, tried) ?? pickSoonest(keys, tried);
    if (!key) break;
    tried.add(key);

    const info: KeyInfo = {
      index: keys.indexOf(key) + 1,
      total: keys.length,
      masked: maskKey(key),
    };

    try {
      const result = await fn(key, info);
      markKeyOk(key);
      if (roundRobin) pool.cursor = (keys.indexOf(key) + 1) % keys.length;
      return result;
    } catch (err) {
      const kind = classifyGeminiError(err);
      const message = err instanceof Error ? err.message : String(err);

      if (kind === "invalid_key" || kind === "quota") {
        markKeyFailed(key, kind, message);
        failures.push(`key ${info.index}/${info.total} (${info.masked}): ${kind}`);
        console.warn(
          `[gemini] key ${info.index}/${info.total} ${info.masked} failed (${kind}); trying next key`
        );
        continue;
      }

      // transient / other: let the caller decide (retry with backoff, or surface it)
      throw err;
    }
  }

  throw new GeminiKeysExhaustedError(
    "All Gemini API keys are invalid, expired or out of quota. Add a new key or wait for the quota to reset.",
    failures
  );
}

/** Safe-to-log status of the pool (keys are masked). Handy for a debug page. */
export function getKeyPoolStatus() {
  const now = Date.now();
  return loadKeys().map((key, i) => {
    const s = stateOf(key);
    return {
      slot: i + 1,
      key: maskKey(key),
      available: s.disabledUntil <= now,
      disabledForSeconds: Math.max(0, Math.round((s.disabledUntil - now) / 1000)),
      strikes: s.strikes,
      lastError: s.lastError ?? null,
    };
  });
}

/** Clears all cooldowns (useful after you replace a key or in tests). */
export function resetKeyPool() {
  pool.states.clear();
  pool.cursor = 0;
}
