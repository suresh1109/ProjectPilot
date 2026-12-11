/**
 * API key rotation and the Gemini wrapper, against a fake Gemini server that uses the real
 * @google/genai SDK. Covers: invalid key -> next key, exhausted key -> next key, answers that
 * fail validation are rewritten once with feedback, temporary errors are retried with backoff.
 */
import http from "node:http";
import { z } from "zod";

const ok = (b: boolean) => (b ? "PASS" : "FAIL");
const PORT = 8796;

process.env.GEMINI_BASE_URL = `http://127.0.0.1:${PORT}`;
process.env.GEMINI_API_KEYS = "AIzaKEY_AAAAAAAAAA, AIzaKEY_BBBBBBBBBB, AIzaKEY_CCCCCCCCCC, AIzaKEY_DDDDDDDDDD";
process.env.GEMINI_MODEL = "gemini-test";
delete process.env.GEMINI_API_KEY;
delete process.env.GEMINI_KEY_STRATEGY;

const { withKeyRotation, getKeyPoolStatus, resetKeyPool, classifyGeminiError, GeminiKeysExhaustedError, loadKeys } = await import("../../lib/geminiKeys");
const { callGemini, callGeminiText, extractJson, GeminiOutputError } = await import("../../lib/gemini");
const { milestoneAgent } = await import("../../lib/agents/milestone");
const { emptyBlueprint, resolveSchema } = await import("../../lib/agents/shared");

/* ---------------- key pool, no network ---------------- */
{
  console.log(ok(loadKeys().length === 4 && loadKeys()[1] === "AIzaKEY_BBBBBBBBBB"), "keys are read from GEMINI_API_KEYS (comma separated, trimmed)");
  const e = (status: number, message: string) => Object.assign(new Error(message), { status });
  console.log(ok(classifyGeminiError(e(429, "RESOURCE_EXHAUSTED")) === "quota" && classifyGeminiError(e(400, "API key not valid. Please pass a valid API key.")) === "invalid_key" && classifyGeminiError(e(403, "PERMISSION_DENIED")) === "invalid_key" && classifyGeminiError(e(503, "model overloaded")) === "transient" && classifyGeminiError(e(400, "bad request body")) === "other"), "errors are classified: quota, invalid key, temporary, other");

  const used: string[] = [];
  const r = await withKeyRotation(async (k) => {
    used.push(k.slice(-4));
    if (k.includes("AAAA")) throw e(400, "API key not valid. Please pass a valid API key.");
    if (k.includes("BBBB")) throw e(429, "RESOURCE_EXHAUSTED");
    return "ok:" + k.slice(-4);
  });
  console.log(ok(r === "ok:CCCC" && used.join() === "AAAA,BBBB,CCCC"), "invalid key, then exhausted key, then the third key serves the request");
  const used2: string[] = [];
  await withKeyRotation(async (k) => { used2.push(k.slice(-4)); return 1; });
  console.log(ok(used2.join() === "CCCC"), "the next call skips the paused keys");
  const st = getKeyPoolStatus();
  console.log(ok(!st[0].available && st[0].disabledForSeconds > 80000 && !st[1].available && st[1].disabledForSeconds <= 90 && st[2].available), "invalid key paused for a day, exhausted key for 90 seconds");

  resetKeyPool();
  let threw = "";
  try { await withKeyRotation(async () => { throw e(503, "model overloaded"); }); } catch (x) { threw = (x as Error).message; }
  console.log(ok(threw === "model overloaded" && getKeyPoolStatus().every((s) => s.available)), "temporary errors are re-thrown and do not pause any key");

  resetKeyPool();
  let exhausted: unknown = null;
  try { await withKeyRotation(async () => { throw e(429, "quota"); }); } catch (x) { exhausted = x; }
  console.log(ok(exhausted instanceof GeminiKeysExhaustedError && (exhausted as InstanceType<typeof GeminiKeysExhaustedError>).details.length === 4), "all keys exhausted: a clear error that lists the 4 keys tried");
  resetKeyPool();
}

/* ---------------- wrapper against a fake server ---------------- */
type Req = { key: string; prompt: string };
const log: Req[] = [];
let mode = "rotate";
let busyOnce = 0;

const server = http.createServer((req, res) => {
  let body = "";
  req.on("data", (d) => (body += d));
  req.on("end", () => {
    const key = String(req.headers["x-goog-api-key"] ?? "");
    const prompt = JSON.parse(body || "{}")?.contents?.[0]?.parts?.[0]?.text ?? "";
    log.push({ key, prompt });
    const send = (code: number, obj: unknown) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(obj)); };
    const text = (t: string) => send(200, { candidates: [{ content: { role: "model", parts: [{ text: t }] }, finishReason: "STOP" }] });
    const retry = prompt.includes("previous answer was rejected");

    if (mode === "rotate") {
      if (key.endsWith("AAAA")) return send(400, { error: { code: 400, message: "API key not valid. Please pass a valid API key.", status: "INVALID_ARGUMENT" } });
      if (key.endsWith("BBBB")) return send(429, { error: { code: 429, message: "You exceeded your current quota", status: "RESOURCE_EXHAUSTED" } });
      return text(JSON.stringify({ n: retry ? 1 : 0 }));
    }
    if (mode === "plain") return text(JSON.stringify({ n: 1 }));
    if (mode === "busy") return busyOnce++ === 0 ? send(503, { error: { code: 503, message: "The model is overloaded. Please try again later.", status: "UNAVAILABLE" } }) : text(JSON.stringify({ n: 1 }));
    if (mode === "weeks") {
      const n = retry ? 8 : 7;
      return text(JSON.stringify({ total_weeks: n, weeks: Array.from({ length: n }, (_, i) => ({ week: i + 1, title: i === n - 1 ? "Testing, report and demo" : `W${i + 1}`, tasks: ["Build A", "Test B"], deliverable: i === n - 1 ? "Report and demo" : "Slice", estimated_hours: 5, depends_on: i === 0 ? [] : [i] })) }));
    }
    if (mode === "garbage") return text("this is not json at all");
    if (mode === "fenced") return text("Sure! Here you go:\n```json\n{\"n\": 7}\n```\nHope that helps.");
    if (mode === "prose") return text("  Hello from the model.  \n");
    return send(500, { error: { code: 500, message: "unexpected mode", status: "INTERNAL" } });
  });
});
await new Promise<void>((r) => server.listen(PORT, r));

const Schema = z.object({ n: z.number().int().min(1) });
const reqs = () => log.map((l) => l.key.slice(-4)).join();

try {
  // 1: A invalid, B exhausted, C gives an answer that fails validation, the rewrite is fine
  const attempts: { attempt: number; valid: boolean }[] = [];
  const r1 = await callGemini({ system: "s", prompt: "p", schema: Schema, onAttempt: (a) => attempts.push({ attempt: a.attempt, valid: a.valid }) });
  console.log(ok(r1.n === 1 && reqs() === "AAAA,BBBB,CCCC,CCCC"), "wrapper: rotates past two bad keys and rewrites an invalid answer on the key that works");
  console.log(ok(log[3].prompt.includes("previous answer was rejected") && /n:/.test(log[3].prompt)), "wrapper: the rewrite prompt lists exactly what was wrong");
  console.log(ok(JSON.stringify(attempts) === JSON.stringify([{ attempt: 1, valid: false }, { attempt: 2, valid: true }])), "wrapper: onAttempt reports the rejected first answer and the valid rewrite");

  // 2: later calls go straight to the working key
  log.length = 0; mode = "plain";
  const attempts2: boolean[] = [];
  await callGemini({ system: "s", prompt: "p", schema: Schema, onAttempt: (a) => attempts2.push(a.valid) });
  console.log(ok(reqs() === "CCCC" && attempts2.join() === "true"), "wrapper: the next call uses the working key directly and is valid on the first try");

  // 3: temporary error is retried with backoff on the same key
  resetKeyPool(); log.length = 0; mode = "busy"; busyOnce = 0;
  const t0 = Date.now();
  await callGemini({ system: "s", prompt: "p", schema: Schema });
  const waited = Date.now() - t0;
  console.log(ok(log.length === 2 && waited >= 1800 && waited < 6000 && getKeyPoolStatus().every((s) => s.available)), `wrapper: a 503 is retried after a short wait (${Math.round(waited / 100) / 10} s) and no key is paused`);

  // 4: project-specific schema (an 8-week plan): the 7-week answer is rejected with a clear message
  resetKeyPool(); log.length = 0; mode = "weeks";
  const ctx: any = { idea: "x", duration_weeks: 8, blueprint: emptyBlueprint(), profile: { full_name: "T", branch: null, year: null, skill_level: null, skills: {}, hours_per_week: 6, team_size: 1 } };
  const plan: any = await callGemini({ system: "s", prompt: "p", schema: resolveSchema(milestoneAgent, ctx) });
  console.log(ok(plan.weeks.length === 8 && log.length === 2 && log[1].prompt.includes("total_weeks must be exactly 8")), "wrapper: a 7-week plan for an 8-week project is rewritten using the exact rule that was broken");

  // 5: not JSON twice
  resetKeyPool(); log.length = 0; mode = "garbage";
  let err: unknown = null;
  try { await callGemini({ system: "s", prompt: "p", schema: Schema }); } catch (e) { err = e; }
  console.log(ok(err instanceof GeminiOutputError && /invalid output twice/.test((err as Error).message) && log.length === 2), "wrapper: two unusable answers become a GeminiOutputError (the routes turn it into a 502)");

  // 6: JSON inside a fence with chatter around it
  mode = "fenced"; log.length = 0;
  console.log(ok((await callGemini({ system: "s", prompt: "p", schema: Schema })).n === 7), "wrapper: JSON inside a code fence with chatter around it is accepted");
  console.log(ok((extractJson('Intro {"a": [1, 2]} outro') as any).a.length === 2 && (() => { try { extractJson("nothing here"); return false; } catch { return true; } })()), "extractJson: finds the object in text, and fails clearly when there is none");

  // 7: plain text
  mode = "prose"; log.length = 0;
  console.log(ok((await callGeminiText({ system: "s", prompt: "p" })) === "Hello from the model."), "callGeminiText returns trimmed plain text");
} finally {
  server.close();
}
process.exit(0);
