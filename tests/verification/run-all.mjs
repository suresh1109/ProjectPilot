/**
 * Runs the whole verification suite:   npm run verify
 *
 *   node tests/verification/run-all.mjs               everything (about 6 to 10 minutes)
 *   node tests/verification/run-all.mjs --fast        only the quick tests (no build, no end-to-end)
 *   node tests/verification/run-all.mjs --skip-build  reuse the last verification build
 *   node tests/verification/run-all.mjs 10 15         only the tests whose file name starts with 10 or 15
 *
 * It uses a FAKE Supabase and a FAKE Gemini that the tests start themselves, so it needs no
 * internet, no API keys and no database, and it never touches your real data or your real build:
 * the end-to-end tests build the app into ".next-verify" with fake settings.
 * Tested on Linux and macOS; on Windows use WSL or Git Bash.
 */
import { spawn } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");
process.chdir(root);

const args = process.argv.slice(2);
const fast = args.includes("--fast");
const skipBuild = args.includes("--skip-build");
const only = args.filter((a) => /^\d+$/.test(a));

// Fixed settings for the tests. They override anything in your .env.local.
const env = {
  ...process.env,
  NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon",
  SUPABASE_SERVICE_ROLE_KEY: "service",
  GEMINI_API_KEYS: "AIzaVERIFYKEY",
  GEMINI_API_KEY: "",
  GEMINI_API_KEY_1: "",
  GEMINI_API_KEY_2: "",
  GEMINI_API_KEY_3: "",
  GEMINI_API_KEY_4: "",
  GEMINI_KEY_STRATEGY: "failover",
  GEMINI_MODEL: "fake-model",
  REPLAN_COOLDOWN_MS: "",
  NEXT_DIST_DIR: ".next-verify",
};

const isE2E = (f) => /^(13|14|15)-/.test(f);
const tests = readdirSync(here)
  .filter((f) => /^\d\d-.*\.test\.m?ts$/.test(f))
  .sort()
  .filter((f) => (only.length ? only.some((n) => f.startsWith(n.padStart(2, "0"))) : true))
  .filter((f) => (fast ? !isE2E(f) && !f.startsWith("16-") : true));

function run(cmd, cmdArgs, quiet = true) {
  return new Promise((resolve) => {
    const child = spawn(cmd, cmdArgs, { env, cwd: root, shell: process.platform === "win32" && cmd === "npx" });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (out += d));
    child.on("close", (code) => {
      if (!quiet) process.stdout.write(out);
      resolve({ code, out });
    });
  });
}

const line = (ok, name, detail) => console.log(`${ok ? "PASS" : "FAIL"}  ${name.padEnd(40)} ${detail}`);

(async () => {
  const started = Date.now();
  console.log(`Verification suite: ${tests.length} test file(s)${fast ? " (fast mode)" : ""}\n`);

  // The end-to-end tests run the real built app, so build it once with the fake settings.
  if (tests.some(isE2E)) {
    if (skipBuild && existsSync(join(root, ".next-verify", "BUILD_ID"))) {
      console.log("Reusing the existing verification build.\n");
    } else {
      process.stdout.write("Building the app for the end-to-end tests (about a minute)... ");
      const b = await run(process.execPath, [join("node_modules", "next", "dist", "bin", "next"), "build"]);
      if (b.code !== 0) {
        console.log("FAILED\n");
        console.log(b.out.split("\n").slice(-40).join("\n"));
        process.exit(1);
      }
      console.log("done\n");
    }
  }

  let totalPass = 0;
  let totalFail = 0;
  const failedFiles = [];

  for (const file of tests) {
    const t0 = Date.now();
    const r = await run("npx", ["tsx", "--tsconfig", "tsconfig.test.json", join("tests", "verification", file)]);
    const lines = r.out.split("\n");
    const pass = lines.filter((l) => l.startsWith("PASS")).length;
    const fail = lines.filter((l) => l.startsWith("FAIL")).length;
    const crashed = r.code !== 0 && fail === 0;
    const secs = ((Date.now() - t0) / 1000).toFixed(1);

    totalPass += pass;
    totalFail += fail + (crashed ? 1 : 0);
    const ok = fail === 0 && !crashed && pass > 0;
    line(ok, file, `${pass} passed${fail ? `, ${fail} FAILED` : ""}${crashed ? ", crashed" : ""}  (${secs} s)`);
    if (!ok) {
      failedFiles.push(file);
      const show = lines.filter((l) => l.startsWith("FAIL")).slice(0, 6);
      for (const l of show) console.log(`      ${l}`);
      if (crashed || pass === 0) console.log(lines.filter((l) => l.trim()).slice(-8).map((l) => `      ${l}`).join("\n"));
    }
  }

  const secs = Math.round((Date.now() - started) / 1000);
  console.log(`\n${totalPass} checks passed, ${totalFail} failed, in ${secs} s.`);
  if (failedFiles.length) {
    console.log(`Failed: ${failedFiles.join(", ")}`);
    process.exit(1);
  }
  console.log("ALL VERIFICATION CHECKS PASSED");
})();
