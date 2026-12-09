#!/usr/bin/env node
// Reject agent-written text (plans, summaries) that is oversized or contains
// credentials before it is posted publicly.  Usage: node check-text.mjs <file>
import { readFileSync, statSync } from "node:fs";
import { LIMITS, scanForSecrets, literalsFromEnv } from "./lib.mjs";

const file = process.argv[2];
const size = statSync(file).size;
if (size === 0) { console.error(`${file} is empty`); process.exit(1); }
if (size > LIMITS.maxPlanBytes) { console.error(`${file} is too large (${size} bytes)`); process.exit(1); }
const findings = scanForSecrets(readFileSync(file, "utf8"), literalsFromEnv());
if (findings.length) { console.error(`${file} appears to contain: ${[...new Set(findings)].join(", ")}`); process.exit(1); }
console.log(`${file} OK`);
