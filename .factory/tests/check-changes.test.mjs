import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const script = resolve(import.meta.dirname, "../scripts/check-changes.mjs");

function repoWith(setup) {
  const dir = mkdtempSync(join(tmpdir(), "factory-check-"));
  const git = (...a) => execFileSync("git", a, { cwd: dir, encoding: "utf8" });
  git("init", "-q");
  git("-c", "user.email=t@t", "-c", "user.name=t", "commit", "-q", "--allow-empty", "-m", "base");
  setup(dir);
  git("add", "-A");
  writeFileSync(join(dir, ".patch"), git("diff", "--cached", "--binary"));
  git("rm", "-q", "--cached", "--ignore-unmatch", ".patch");
  return dir;
}

function run(dir, env = {}) {
  return spawnSync("node", [script, ".patch"], { cwd: dir, encoding: "utf8", env: { ...process.env, ...env } });
}

const write = (dir, rel, content) => { mkdirSync(join(dir, rel, ".."), { recursive: true }); writeFileSync(join(dir, rel), content); };

test("accepts a normal app change", () => {
  const dir = repoWith((d) => write(d, "apps/todo/src/index.js", "export default {};\n"));
  const r = run(dir);
  assert.equal(r.status, 0, r.stderr);
});

test("rejects a workflow change", () => {
  const dir = repoWith((d) => write(d, ".github/workflows/x.yml", "on: push\n"));
  const r = run(dir);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /outside apps/);
});

test("rejects symlinks", () => {
  const dir = repoWith((d) => { mkdirSync(join(d, "apps/todo"), { recursive: true }); symlinkSync("../../.github", join(d, "apps/todo/link")); });
  const r = run(dir);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /120000/);
});

test("rejects a leaked protected literal", () => {
  const secret = "s3cr3t-value-for-test-1234";
  const dir = repoWith((d) => write(d, "apps/todo/src/x.js", `const t = "${secret}";\n`));
  const r = run(dir, { FACTORY_PROTECTED_LITERALS: secret });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /protected secret/);
});

test("rejects an empty change set", () => {
  const dir = repoWith(() => {});
  assert.equal(run(dir).status, 1);
});
