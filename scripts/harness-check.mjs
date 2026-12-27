#!/usr/bin/env node
/**
 * Standalone deterministic harness checker (zero external dependencies).
 * Reads `harness.json` from the trusted base ref (when available) or repo root and checks git diff added
 * lines against conflict markers, debug leftovers, banPatterns, and architectural import boundaries.
 *
 * Security note: `--run-checks` executes shell commands listed in `harness.json` (preferring `baseRef:harness.json`
 * so untrusted PR edits cannot inject commands). Do NOT run `--run-checks` in privileged `pull_request_target` workflows.
 *
 * Usage:
 *   node scripts/harness-check.mjs [baseRef]        # check diff against baseRef (default: origin/main or HEAD~1)
 *   node scripts/harness-check.mjs --run-checks     # also run checks.lint / typecheck / test from base harness.json
 */
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { extname, resolve } from "node:path";

const root = process.cwd();
const runChecks = process.argv.includes("--run-checks");
const explicitBase = process.argv.slice(2).find((a) => !a.startsWith("-"));

function gitOut(args) {
  try {
    return execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  } catch {
    return null;
  }
}

const baseRef =
  explicitBase ||
  (gitOut(["rev-parse", "--verify", "--quiet", "origin/main"]) ? "origin/main" : gitOut(["rev-parse", "--verify", "--quiet", "HEAD~1"]) ? "HEAD~1" : null);

function loadTrustedHarness() {
  for (const name of ["harness.json", ".agent-harness.json"]) {
    if (baseRef) {
      const fromBase = gitOut(["show", `${baseRef}:${name}`]);
      if (fromBase) return JSON.parse(fromBase);
    }
    const localPath = resolve(root, name);
    if (existsSync(localPath)) return JSON.parse(readFileSync(localPath, "utf8"));
  }
  return null;
}

let config;
try {
  config = loadTrustedHarness();
} catch (err) {
  console.error(`harness-check failed: invalid harness.json: ${err.message}`);
  process.exit(1);
}
if (!config) {
  console.log("harness-check: no harness.json found; skipping.");
  process.exit(0);
}

const DIFF_ARGS = ["-c", "core.quotePath=false", "diff", "--no-color", "--no-ext-diff", "--no-textconv", "-U0"];
const diffText = baseRef ? gitOut([...DIFF_ARGS, `${baseRef}...HEAD`]) : gitOut(DIFF_ARGS);
if (diffText === null) {
  console.error(`harness-check failed: could not compute git diff against ${baseRef || "working tree"}`);
  process.exit(1);
}

function isSafeRegex(pattern) {
  if (!pattern || pattern.length > 400 || /\\[1-9]/.test(pattern)) return false;
  const stack = [];
  let inClass = false;
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (c === "\\") { i++; continue; }
    if (inClass) { if (c === "]") inClass = false; continue; }
    if (c === "[") { inClass = true; continue; }
    if (c === "(") { stack.push({ q: false, a: false }); continue; }
    if (c === ")") {
      const top = stack.pop();
      if (!top) continue;
      const next = pattern[i + 1];
      const q = next === "+" || next === "*" || next === "{";
      if (q && (top.q || top.a)) return false;
      if (stack.length && (top.q || q)) stack[stack.length - 1].q = true;
      continue;
    }
    if (c === "|" && stack.length) stack[stack.length - 1].a = true;
    if ((c === "+" || c === "*" || c === "{") && stack.length) stack[stack.length - 1].q = true;
  }
  return true;
}

function safeRe(pattern, flags) {
  if (!isSafeRegex(pattern)) return null;
  try {
    return new RegExp(pattern, String(flags || "").replace(/[^imu]/g, ""));
  } catch {
    return null;
  }
}

const CODE_EXTS = new Set([".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".py", ".go", ".rs", ".java", ".kt", ".rb"]);
const TEST_RE = /(?:^|\/)(?:test|tests|__tests__|spec|specs)\/|\.(?:test|spec)\.[^.]+$|_test\.[^.]+$/i;
const CONFLICT_RE = /^(?:<{7}(?:\s|$)|={7}$|>{7}(?:\s|$))/;
const DEBUG_RES = [/^\s*debugger\s*;?\s*$/, /\bbreakpoint\s*\(\s*\)/, /\bpdb\.set_trace\s*\(\s*\)/];
const IMPORT_RES = [
  /\b(?:import|export)\s+(?:[^"'\`\n]*?\s+from\s+)?["']([^"']+)["']/,
  /\brequire\s*\(\s*["']([^"']+)["']\s*\)/,
  /^\s*from\s+([A-Za-z0-9_.]+)\s+import\b/,
  /^\s*import\s+(?:static\s+)?([A-Za-z0-9_.]+)/,
];

const added = [];
let file = "";
let line = 0;
let inHeader = false;
for (const raw of diffText.split("\n")) {
  if (raw.startsWith("diff --git ")) { inHeader = true; file = ""; continue; }
  if (inHeader) {
    if (raw.startsWith("+++ b/")) { file = raw.slice(6).trim(); continue; }
    if (raw.startsWith("+++ /dev/null")) { file = ""; continue; }
    if (raw.startsWith("@@ ")) { inHeader = false; const m = /\+(\d+)/.exec(raw); line = m ? Number(m[1]) : 0; continue; }
    continue;
  }
  if (raw.startsWith("@@ ")) { const m = /\+(\d+)/.exec(raw); line = m ? Number(m[1]) : 0; continue; }
  if (!file || raw.startsWith("\\ ")) continue;
  if (raw.startsWith("+")) { added.push({ file, line, text: raw.slice(1) }); line++; }
  else if (!raw.startsWith("-")) line++;
}

const violations = [];
const rules = config.rules ?? {};
const disallowDebug = rules.disallowDebug !== false;
const bans = (rules.banPatterns ?? []).map((bp) => ({ ...bp, re: safeRe(bp.pattern, bp.flags), filesRe: bp.files ? safeRe(bp.files) : null, excludeRe: bp.excludeFiles ? safeRe(bp.excludeFiles) : null }));
const boundaries = (rules.boundaries ?? []).map((b) => ({ ...b, fromRe: safeRe(b.from), disallowRe: safeRe(b.disallowImport) }));

for (const e of added) {
  const ext = extname(e.file).toLowerCase();
  const isTest = TEST_RE.test(e.file);
  const scanned = e.text.length > 2000 ? e.text.slice(0, 2000) : e.text;
  if (CONFLICT_RE.test(scanned)) {
    violations.push(`${e.file}:${e.line} [conflict-marker] Unresolved conflict marker`);
  }
  if (disallowDebug && CODE_EXTS.has(ext) && !isTest && !e.file.endsWith("harness-check.mjs")) {
    for (const re of DEBUG_RES) {
      if (re.test(scanned)) violations.push(`${e.file}:${e.line} [no-debug-leftover] Remove debug breakpoint before shipping`);
    }
  }
  for (const bp of bans) {
    if (!bp.re) continue;
    if (bp.filesRe && !bp.filesRe.test(e.file)) continue;
    if (bp.excludeRe && bp.excludeRe.test(e.file)) continue;
    if (bp.re.test(scanned)) {
      violations.push(`${e.file}:${e.line} [${bp.id || "ban"}] ${bp.message}${bp.remediation ? ` — Fix: ${bp.remediation}` : ""}`);
    }
  }
  if (boundaries.length && CODE_EXTS.has(ext)) {
    const specs = IMPORT_RES.map((re) => re.exec(scanned)?.[1]).filter(Boolean);
    for (const b of boundaries) {
      if (!b.fromRe || !b.disallowRe || !b.fromRe.test(e.file)) continue;
      for (const spec of specs) {
        if (b.disallowRe.test(spec)) {
          violations.push(`${e.file}:${e.line} [${b.id || "boundary"}] ${b.message} (imported "${spec}")${b.remediation ? ` — Fix: ${b.remediation}` : ""}`);
        }
      }
    }
  }
}

if (violations.length) {
  for (const v of violations) console.error(v);
  console.error(`\nharness-check failed: ${violations.length} violation(s)`);
  process.exit(1);
}
console.log(`harness-check passed (${added.length} added line(s) checked, 0 violations)`);

if (runChecks) {
  const checks = [...(config.checks?.lint ?? []), ...(config.checks?.typecheck ?? []), ...(config.checks?.test ?? [])];
  for (const cmd of checks) {
    console.log(`\n$ ${cmd}`);
    const r = spawnSync("sh", ["-c", cmd], { cwd: root, stdio: "inherit" });
    if (r.status !== 0) process.exit(r.status ?? 1);
  }
}
