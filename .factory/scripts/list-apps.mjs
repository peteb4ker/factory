#!/usr/bin/env node
// List and validate factory apps.
//   node list-apps.mjs --all                  -> JSON [{name, deploy}] of every app
//   node list-apps.mjs --changed BASE HEAD    -> same, only apps touched between two commits
//   node list-apps.mjs --check NAME           -> validate one app's manifest and wrangler.json
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { APP_NAME_RE, validateManifest, lintAppWranglerConfig } from "./lib.mjs";

function readJson(path) {
  try { return JSON.parse(readFileSync(path, "utf8")); }
  catch (e) { throw new Error(`${path}: ${e.message}`); }
}

export function checkApp(name) {
  const dir = `apps/${name}`;
  if (!APP_NAME_RE.test(name)) return [`apps/${name}: invalid app folder name`];
  if (!existsSync(`${dir}/factory.json`)) return [`${dir}: missing factory.json`];
  let manifest;
  try { manifest = readJson(`${dir}/factory.json`); } catch (e) { return [e.message]; }
  const errors = validateManifest(manifest, name);
  if (manifest.deploy === "worker") {
    if (!existsSync(`${dir}/wrangler.json`)) errors.push(`${dir}: deploy "worker" needs a wrangler.json (JSON, not TOML/JSONC)`);
    else {
      try { errors.push(...lintAppWranglerConfig(readJson(`${dir}/wrangler.json`), name).map((m) => `${dir}/${m}`)); }
      catch (e) { errors.push(e.message); }
    }
  }
  for (const f of ["wrangler.toml", "wrangler.jsonc"]) if (existsSync(`${dir}/${f}`)) errors.push(`${dir}/${f}: use wrangler.json instead`);
  if (existsSync(`${dir}/package.json`)) {
    const pkg = readJson(`${dir}/package.json`);
    const hasDeps = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).length > 0;
    if (hasDeps && !existsSync(`${dir}/package-lock.json`)) errors.push(`${dir}: has dependencies but no package-lock.json`);
  }
  return errors;
}

function allApps() {
  if (!existsSync("apps")) return [];
  return readdirSync("apps", { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(`apps/${d.name}/factory.json`))
    .map((d) => d.name)
    .sort();
}

function describe(names) {
  return names.map((name) => {
    const errors = checkApp(name);
    if (errors.length) { console.error(errors.join("\n")); process.exit(1); }
    return { name, deploy: readJson(`apps/${name}/factory.json`).deploy };
  });
}

const [mode, a, b] = process.argv.slice(2);
if (mode === "--all") {
  console.log(JSON.stringify(describe(allApps())));
} else if (mode === "--changed") {
  if (!/^[0-9a-f]{40}$/.test(a ?? "") || !/^[0-9a-f]{40}$/.test(b ?? "")) { console.error("--changed needs two full commit SHAs"); process.exit(2); }
  const files = execFileSync("git", ["diff", "--name-only", a, b, "--", "apps/"], { encoding: "utf8" }).split("\n");
  const touched = new Set(files.map((f) => f.split("/")[1]).filter(Boolean));
  console.log(JSON.stringify(describe(allApps().filter((n) => touched.has(n)))));
} else if (mode === "--check") {
  const errors = checkApp(a ?? "");
  if (errors.length) { console.error(errors.join("\n")); process.exit(1); }
  console.log(`apps/${a}: OK`);
} else {
  console.error("usage: list-apps.mjs --all | --changed BASE HEAD | --check NAME");
  process.exit(2);
}
