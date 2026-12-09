#!/usr/bin/env node
// Turn a CI build artifact (untrusted) into a deployable folder with a
// sanitized wrangler.json. Nothing from the artifact is executed.
//
// Usage: node prepare-deploy.mjs --artifact DIR --app NAME --target preview|production --out DIR
import { cpSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { APP_NAME_RE, sanitizeWranglerConfig } from "./lib.mjs";

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, v, i, arr) => (i % 2 ? acc : [...acc, [v.replace(/^--/, ""), arr[i + 1]]]), []));
const { artifact, app, target, out } = args;
const fail = (m) => { console.error(`prepare-deploy: ${m}`); process.exit(1); };

if (!APP_NAME_RE.test(app ?? "")) fail("invalid --app");
if (!["preview", "production"].includes(target)) fail("invalid --target");
if (!artifact || !out) fail("--artifact and --out are required");

// Walk the artifact: regular files and folders only, bounded size and count.
let files = 0, bytes = 0;
function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const st = lstatSync(p);
    if (st.isSymbolicLink()) fail(`symlink in artifact: ${p}`);
    if (st.isDirectory()) walk(p);
    else if (st.isFile()) { files++; bytes += st.size; }
    else fail(`unexpected file type in artifact: ${p}`);
  }
}
walk(artifact);
if (files > 5000) fail(`too many files (${files})`);
if (bytes > 50 * 1024 * 1024) fail(`artifact too large (${bytes} bytes)`);

const meta = JSON.parse(readFileSync(join(artifact, "meta.json"), "utf8"));
if (meta.app !== app) fail(`artifact is for app "${meta.app}", expected "${app}"`);
const cfg = JSON.parse(readFileSync(join(artifact, "wrangler.json"), "utf8"));

const workerDir = join(artifact, "worker");
const scripts = readdirSync(workerDir).filter((f) => /\.m?js$/.test(f));
if (scripts.length !== 1) fail(`expected exactly one bundled script, found ${scripts.length}`);
const entry = scripts[0];
const hasAssets = existsSync(join(artifact, "assets"));

const { config, errors } = sanitizeWranglerConfig(cfg, { app, target, entry, hasAssets });
if (errors.length) fail(`wrangler.json rejected:\n  - ${errors.join("\n  - ")}`);

mkdirSync(join(out, "worker"), { recursive: true });
cpSync(join(workerDir, entry), join(out, "worker", entry));
if (hasAssets) cpSync(join(artifact, "assets"), join(out, "assets"), { recursive: true });
writeFileSync(join(out, "wrangler.json"), JSON.stringify(config, null, 2));
console.log(`Prepared ${config.name} (${target}) from ${files} artifact file(s).`);
console.log(JSON.stringify(config, null, 2));
