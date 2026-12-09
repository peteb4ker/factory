#!/usr/bin/env node
// Validate the agent's staged change set before it can leave the job.
// Runs twice: in the agent job (with the Claude token as a protected literal)
// and again in the publish job on a fresh checkout (authoritative).
//
// Usage: node check-changes.mjs <patch-file>
//   (run inside a git repo where the patch has been applied with --index)
import { execFileSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import { LIMITS, parseRawDiff, validateEntries, scanForSecrets, literalsFromEnv } from "./lib.mjs";

const patchFile = process.argv[2];
if (!patchFile) { console.error("usage: check-changes.mjs <patch-file>"); process.exit(2); }

const errors = [];
const size = statSync(patchFile).size;
if (size > LIMITS.maxPatchBytes) errors.push(`patch is too large (${size} bytes)`);

const raw = execFileSync("git", ["diff", "--cached", "--raw", "-z", "--no-renames", "--no-abbrev"], { encoding: "utf8" });
const entries = parseRawDiff(raw);
errors.push(...validateEntries(entries));

for (const e of entries) {
  if (e.status === "D") continue;
  const blob = execFileSync("git", ["rev-parse", `:${e.path}`], { encoding: "utf8" }).trim();
  const bytes = Number(execFileSync("git", ["cat-file", "-s", blob], { encoding: "utf8" }).trim());
  if (bytes > LIMITS.maxFileBytes) errors.push(`${e.path}: file too large (${bytes} bytes)`);
}

const findings = scanForSecrets(readFileSync(patchFile, "latin1"), literalsFromEnv());
for (const f of new Set(findings)) errors.push(`patch appears to contain ${f}`);

if (errors.length) {
  console.error("Change set REJECTED:");
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}
console.log(`Change set OK: ${entries.length} file(s) under apps/.`);
