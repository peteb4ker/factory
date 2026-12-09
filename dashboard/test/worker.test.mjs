import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import worker, { SESSION_COOKIE, OAUTH_COOKIE, stageOf } from "../src/index.js";
import { importSessionKey, seal, unseal, pkceChallenge } from "../src/session.js";

const ORIGIN = "https://factory-dashboard.example.workers.dev";
const KEY = Buffer.alloc(32, 7).toString("base64");
const env = {
  OWNER: "peteb4ker", REPO: "peteb4ker/factory",
  GITHUB_CLIENT_ID: "Iv1.test", GITHUB_CLIENT_SECRET: "secret-value", SESSION_KEY: KEY,
  ASSETS: { fetch: async () => new Response("<!doctype html>", { headers: { "Content-Type": "text/html" } }) },
};

let calls;
let routes;
const realFetch = globalThis.fetch;
beforeEach(() => {
  calls = [];
  routes = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input);
    const method = init.method ?? "GET";
    calls.push({ url, method, body: init.body ? JSON.parse(init.body) : undefined, headers: init.headers });
    for (const [m, re, handler] of routes) {
      if (m === method && re.test(url)) return handler(url, init);
    }
    return new Response(JSON.stringify({ message: `unexpected ${method} ${url}` }), { status: 500 });
  };
});
afterEach(() => { globalThis.fetch = realFetch; });

const on = (method, re, body, status = 200) =>
  routes.push([method, re, async () => new Response(body === null ? null : JSON.stringify(body), { status })]);

async function sessionCookie(login = "peteb4ker", exp = Date.now() + 3600_000) {
  const key = await importSessionKey(KEY);
  return `${SESSION_COOKIE}=${await seal({ token: "ghu_test", login, exp }, key, SESSION_COOKIE)}`;
}

const req = (path, init = {}) => new Request(ORIGIN + path, init);
const post = async (path, body, { cookie, origin = ORIGIN, header = "1" } = {}) =>
  worker.fetch(req(path, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: origin, ...(header ? { "X-Factory": header } : {}), ...(cookie ? { Cookie: cookie } : {}) },
    body: JSON.stringify(body),
  }), env);

// ---------------------------------------------------------------- sessions

test("sealed cookies round-trip and reject tampering, renaming and expiry", async () => {
  const key = await importSessionKey(KEY);
  const sealed = await seal({ a: 1, exp: Date.now() + 1000 }, key, "x");
  assert.equal((await unseal(sealed, key, "x")).a, 1);
  assert.equal(await unseal(sealed, key, "y"), null);
  const flipped = sealed.slice(0, -2) + (sealed.endsWith("A") ? "B" : "A") + sealed.slice(-1);
  assert.equal(await unseal(flipped, key, "x"), null);
  const old = await seal({ exp: Date.now() - 1 }, key, "x");
  assert.equal(await unseal(old, key, "x"), null);
  await assert.rejects(importSessionKey("c2hvcnQ="), /32 random bytes/);
});

// ---------------------------------------------------------------- headers

test("security headers on static assets and API responses", async () => {
  for (const path of ["/", "/api/me"]) {
    const res = await worker.fetch(req(path), env);
    assert.match(res.headers.get("Content-Security-Policy"), /default-src 'none'; script-src 'self'/);
    assert.match(res.headers.get("Content-Security-Policy"), /frame-ancestors 'none'/);
    assert.equal(res.headers.get("X-Content-Type-Options"), "nosniff");
    assert.equal(res.headers.get("X-Frame-Options"), "DENY");
    assert.equal(res.headers.get("Referrer-Policy"), "no-referrer");
  }
  assert.equal((await worker.fetch(req("/api/me"), env)).headers.get("Cache-Control"), "no-store");
});

test("unconfigured dashboard explains itself instead of failing open", async () => {
  const res = await worker.fetch(req("/api/me"), { ...env, SESSION_KEY: "" });
  assert.equal(res.status, 503);
});

// ---------------------------------------------------------------- login

test("login redirects to GitHub with state and PKCE, and sets a Lax HttpOnly cookie", async () => {
  const res = await worker.fetch(req("/auth/login"), env);
  assert.equal(res.status, 302);
  const loc = new URL(res.headers.get("Location"));
  assert.equal(loc.origin + loc.pathname, "https://github.com/login/oauth/authorize");
  assert.equal(loc.searchParams.get("code_challenge_method"), "S256");
  assert.equal(loc.searchParams.get("redirect_uri"), `${ORIGIN}/auth/callback`);
  assert.ok(loc.searchParams.get("state").length >= 43);
  const set = res.headers.get("Set-Cookie");
  assert.match(set, new RegExp(`^${OAUTH_COOKIE}=`));
  assert.match(set, /HttpOnly/); assert.match(set, /Secure/); assert.match(set, /SameSite=Lax/);
  const key = await importSessionKey(KEY);
  const pending = await unseal(set.split(";")[0].split("=")[1], key, OAUTH_COOKIE);
  assert.equal(await pkceChallenge(pending.verifier), loc.searchParams.get("code_challenge"));
});

async function startLogin() {
  const res = await worker.fetch(req("/auth/login"), env);
  const state = new URL(res.headers.get("Location")).searchParams.get("state");
  return { state, cookie: res.headers.get("Set-Cookie").split(";")[0] };
}

test("callback with a wrong state is refused before any token exchange", async () => {
  const { cookie } = await startLogin();
  const res = await worker.fetch(req("/auth/callback?code=abc&state=wrong", { headers: { Cookie: cookie } }), env);
  assert.equal(res.status, 400);
  assert.equal(calls.length, 0);
});

test("callback for someone other than the owner is refused and the token revoked", async () => {
  const { state, cookie } = await startLogin();
  on("POST", /login\/oauth\/access_token/, { access_token: "ghu_stranger", expires_in: 28800 });
  on("GET", /api\.github\.com\/user$/, { login: "stranger" });
  on("DELETE", /applications\/.+\/token/, null, 204);
  const res = await worker.fetch(req(`/auth/callback?code=abc&state=${state}`, { headers: { Cookie: cookie } }), env);
  assert.equal(res.status, 403);
  assert.ok(!res.headers.getSetCookie().some((c) => c.startsWith(`${SESSION_COOKIE}=`) && !c.includes("Max-Age=0")));
  const revoke = calls.find((c) => c.method === "DELETE");
  assert.deepEqual(revoke.body, { access_token: "ghu_stranger" });
  const exchange = calls.find((c) => c.url.includes("access_token"));
  assert.ok(exchange.body.code_verifier, "PKCE verifier is sent with the exchange");
});

test("owner callback sets an encrypted Strict session cookie and never exposes the token", async () => {
  const { state, cookie } = await startLogin();
  on("POST", /login\/oauth\/access_token/, { access_token: "ghu_owner", expires_in: 28800 });
  on("GET", /api\.github\.com\/user$/, { login: "PeteB4ker" });
  const res = await worker.fetch(req(`/auth/callback?code=abc&state=${state}`, { headers: { Cookie: cookie } }), env);
  assert.equal(res.status, 200);
  const session = res.headers.getSetCookie().find((c) => c.startsWith(`${SESSION_COOKIE}=`));
  assert.match(session, /HttpOnly/); assert.match(session, /Secure/); assert.match(session, /SameSite=Strict/);
  assert.doesNotMatch(session, /ghu_owner/);
  assert.doesNotMatch(await res.text(), /ghu_owner/);
});

// ---------------------------------------------------------------- API auth and CSRF

test("API requires a valid owner session", async () => {
  assert.equal((await worker.fetch(req("/api/jobs"), env)).status, 401);
  const stranger = await sessionCookie("stranger");
  assert.equal((await worker.fetch(req("/api/jobs", { headers: { Cookie: stranger } }), env)).status, 401);
  const expired = await sessionCookie("peteb4ker", Date.now() - 1);
  assert.equal((await worker.fetch(req("/api/jobs", { headers: { Cookie: expired } }), env)).status, 401);
});

test("mutations need same origin, the custom header and JSON", async () => {
  const cookie = await sessionCookie();
  assert.equal((await post("/api/jobs/1/approve", {}, { cookie, origin: "https://evil.example" })).status, 403);
  assert.equal((await post("/api/jobs/1/approve", {}, { cookie, header: null })).status, 403);
  const form = await worker.fetch(req("/api/jobs/1/approve", {
    method: "POST", headers: { Cookie: cookie, Origin: ORIGIN, "X-Factory": "1", "Content-Type": "text/plain" }, body: "{}",
  }), env);
  assert.equal(form.status, 403);
  assert.equal(calls.length, 0, "no GitHub call is made for a refused request");
});

test("only allowlisted routes exist", async () => {
  const cookie = await sessionCookie();
  for (const path of ["/api/jobs/abc", "/api/jobs/1/merge", "/api/repos/x", "/api/jobs/0"]) {
    assert.equal((await worker.fetch(req(path, { headers: { Cookie: cookie } }), env)).status, 404, path);
  }
});

// ---------------------------------------------------------------- jobs

const issue = (over = {}) => ({
  number: 7, title: "Job: Todo", state: "open", body: "Build it", user: { login: "peteb4ker" },
  labels: [{ name: "factory:job" }, { name: "factory:plan-ready" }], html_url: "https://github.com/peteb4ker/factory/issues/7",
  updated_at: "2026-12-09T00:00:00Z", ...over,
});

test("job list only asks for the owner's factory jobs", async () => {
  on("GET", /\/issues\?/, [issue(), { ...issue({ number: 8 }), pull_request: {} }]);
  const res = await worker.fetch(req("/api/jobs", { headers: { Cookie: await sessionCookie() } }), env);
  const jobs = await res.json();
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].stage, "plan-ready");
  const url = new URL(calls[0].url);
  assert.equal(url.searchParams.get("creator"), "peteb4ker");
  assert.equal(url.searchParams.get("labels"), "factory:job");
  assert.equal(calls[0].headers.Authorization, "Bearer ghu_test");
});

test("approve adds the label only when a plan is waiting", async () => {
  on("GET", /\/issues\/7$/, issue());
  on("POST", /\/issues\/7\/labels$/, []);
  const ok = await post("/api/jobs/7/approve", {}, { cookie: await sessionCookie() });
  assert.equal(ok.status, 200);
  assert.deepEqual(calls.at(-1).body, { labels: ["factory:approved"] });

  routes = [];
  on("GET", /\/issues\/7$/, issue({ labels: [{ name: "factory:job" }, { name: "factory:building" }] }));
  assert.equal((await post("/api/jobs/7/approve", {}, { cookie: await sessionCookie() })).status, 409);
});

test("jobs filed by someone else are invisible", async () => {
  on("GET", /\/issues\/7$/, issue({ user: { login: "stranger" } }));
  assert.equal((await post("/api/jobs/7/approve", {}, { cookie: await sessionCookie() })).status, 404);
});

test("revise comments on the job's open pull request", async () => {
  on("GET", /\/issues\/7$/, issue({ labels: [{ name: "factory:job" }, { name: "factory:in-review" }] }));
  on("GET", /\/pulls\?/, [{ number: 12, state: "open", head: { sha: "a".repeat(40) } }]);
  on("POST", /\/issues\/12\/comments$/, {});
  const res = await post("/api/jobs/7/revise", { feedback: "Make it blue" }, { cookie: await sessionCookie() });
  assert.equal(res.status, 200);
  assert.equal(calls.at(-1).body.body, "/revise\n\nMake it blue");
  assert.match(decodeURIComponent(calls.find((c) => c.url.includes("/pulls?")).url), /head=peteb4ker:factory\/issue-7/);
});

test("new jobs are validated and labelled", async () => {
  const cookie = await sessionCookie();
  assert.equal((await post("/api/jobs", { title: "", what: "x" }, { cookie })).status, 400);
  assert.equal((await post("/api/jobs", { title: "x".repeat(121), what: "x" }, { cookie })).status, 400);
  on("POST", /\/repos\/peteb4ker\/factory\/issues$/, issue({ number: 9, labels: [{ name: "factory:job" }] }));
  const res = await post("/api/jobs", { title: "Todo", what: "A todo app" }, { cookie });
  assert.equal(res.status, 201);
  assert.deepEqual(calls.at(-1).body.labels, ["factory:job"]);
  assert.equal(calls.at(-1).body.title, "Job: Todo");
});

test("a revoked GitHub token signs the owner out", async () => {
  on("GET", /\/issues\?/, { message: "Bad credentials" }, 401);
  const res = await worker.fetch(req("/api/jobs", { headers: { Cookie: await sessionCookie() } }), env);
  assert.equal(res.status, 401);
  assert.match(res.headers.get("Set-Cookie"), /Max-Age=0/);
});

test("stage is derived from labels and state", () => {
  assert.equal(stageOf({ state: "open", labels: [{ name: "factory:planning" }] }), "planning");
  assert.equal(stageOf({ state: "open", labels: [{ name: "factory:failed" }, { name: "factory:building" }] }), "failed");
  assert.equal(stageOf({ state: "closed", state_reason: "completed", labels: [] }), "done");
  assert.equal(stageOf({ state: "closed", state_reason: "not_planned", labels: [] }), "closed");
});
