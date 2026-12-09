// Factory dashboard: an owner-only control panel for the agent software factory.
//
// Security design (see docs/threat-model.md):
// - Sign-in is a GitHub App user flow with state and PKCE (S256). Only the
//   repository owner's account is accepted; anyone else's token is revoked.
// - The GitHub token lives only in an encrypted HttpOnly, Secure,
//   SameSite=Strict cookie. Page scripts never see it.
// - The API is a fixed allowlist of operations, not a GitHub proxy, so even a
//   page bug can only do what the owner could do from these buttons.
// - State-changing requests need same-origin Origin, a custom header and a
//   JSON body (CSRF). Every response carries a strict CSP and security headers.
import { gh, exchangeCode, revokeToken, GitHubError } from "./github.js";
import {
  importSessionKey, seal, unseal, randomToken, pkceChallenge, timingSafeEqual, readCookie, cookie,
} from "./session.js";

export const SESSION_COOKIE = "__Host-factory_session";
export const OAUTH_COOKIE = "__Host-factory_oauth";
const LABEL_PREFIX = "factory:";
const MAX_BODY = 32 * 1024;
const LIMITS = { title: 120, field: 8000, feedback: 8000 };

const SECURITY_HEADERS = {
  "Content-Security-Policy":
    "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: https://avatars.githubusercontent.com; " +
    "connect-src 'self'; font-src 'self'; manifest-src 'self'; frame-ancestors 'none'; base-uri 'none'; " +
    "form-action 'self' https://github.com; object-src 'none'; upgrade-insecure-requests",
  "Strict-Transport-Security": "max-age=63072000; includeSubDomains",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "no-referrer",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Resource-Policy": "same-origin",
};

function secure(response, { noStore = false } = {}) {
  const r = new Response(response.body, response);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) r.headers.set(k, v);
  if (noStore) r.headers.set("Cache-Control", "no-store");
  return r;
}

function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...extraHeaders },
  });
}

const error = (status, message) => json({ error: message }, status);

function htmlPage(status, title, message, { refreshTo } = {}) {
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const refresh = refreshTo ? `<meta http-equiv="refresh" content="0;url=${esc(refreshTo)}">` : "";
  return new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">` +
      `${refresh}<title>${esc(title)}</title><link rel="stylesheet" href="/style.css"></head>` +
      `<body><main class="notice"><h1>${esc(title)}</h1><p>${esc(message)}</p><p><a href="/">Back to the dashboard</a></p></main></body></html>`,
    { status, headers: { "Content-Type": "text/html; charset=utf-8" } },
  );
}

export function configured(env) {
  return Boolean(env.OWNER && env.REPO && env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET && env.SESSION_KEY) &&
    /^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/.test(env.REPO);
}

const sameLogin = (a, b) => typeof a === "string" && typeof b === "string" && a.toLowerCase() === b.toLowerCase();

// --------------------------------------------------------------------------
// Auth

async function login(request, env) {
  const origin = new URL(request.url).origin;
  const key = await importSessionKey(env.SESSION_KEY);
  const state = randomToken();
  const verifier = randomToken();
  const oauth = await seal({ state, verifier, exp: Date.now() + 10 * 60 * 1000 }, key, OAUTH_COOKIE);
  const authorize = new URL("https://github.com/login/oauth/authorize");
  authorize.searchParams.set("client_id", env.GITHUB_CLIENT_ID);
  authorize.searchParams.set("redirect_uri", `${origin}/auth/callback`);
  authorize.searchParams.set("state", state);
  authorize.searchParams.set("code_challenge", await pkceChallenge(verifier));
  authorize.searchParams.set("code_challenge_method", "S256");
  authorize.searchParams.set("allow_signup", "false");
  return new Response(null, {
    status: 302,
    // Lax, not Strict: this cookie must come back on the top-level redirect from github.com.
    headers: { Location: authorize.toString(), "Set-Cookie": cookie(OAUTH_COOKIE, oauth, { maxAge: 600, sameSite: "Lax" }) },
  });
}

async function callback(request, env) {
  const url = new URL(request.url);
  const key = await importSessionKey(env.SESSION_KEY);
  const pending = await unseal(readCookie(request, OAUTH_COOKIE), key, OAUTH_COOKIE);
  const clearOauth = cookie(OAUTH_COOKIE, "", { maxAge: 0, sameSite: "Lax" });
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  if (!pending || !code || !timingSafeEqual(state ?? "", pending.state)) {
    const r = htmlPage(400, "Sign-in expired", "The sign-in attempt could not be verified. Please try again.");
    r.headers.append("Set-Cookie", clearOauth);
    return r;
  }
  const { token, expiresIn } = await exchangeCode(env, { code, redirectUri: `${url.origin}/auth/callback`, verifier: pending.verifier });
  const user = await gh(token, "GET", "/user");
  if (!sameLogin(user?.login, env.OWNER)) {
    await revokeToken(env, token);
    const r = htmlPage(403, "Not allowed", "This dashboard only accepts the repository owner's GitHub account.");
    r.headers.append("Set-Cookie", clearOauth);
    return r;
  }
  const lifetime = Math.max(60, Math.min(expiresIn, 8 * 3600) - 300);
  const session = await seal({ token, login: user.login, exp: Date.now() + lifetime * 1000 }, key, SESSION_COOKIE);
  // An HTML hop (not a 302) so the next navigation is same-site and the
  // SameSite=Strict session cookie is sent with it.
  const r = htmlPage(200, "Signed in", "Opening the dashboard…", { refreshTo: "/" });
  r.headers.append("Set-Cookie", clearOauth);
  r.headers.append("Set-Cookie", cookie(SESSION_COOKIE, session, { maxAge: lifetime }));
  return r;
}

async function getSession(request, env) {
  const key = await importSessionKey(env.SESSION_KEY);
  const session = await unseal(readCookie(request, SESSION_COOKIE), key, SESSION_COOKIE);
  if (!session || !sameLogin(session.login, env.OWNER) || typeof session.token !== "string") return null;
  return session;
}

const clearSession = () => cookie(SESSION_COOKIE, "", { maxAge: 0 });

// --------------------------------------------------------------------------
// CSRF and input

function checkMutation(request) {
  const origin = request.headers.get("Origin");
  if (origin !== new URL(request.url).origin) return "cross-origin request refused";
  if (request.headers.get("X-Factory") !== "1") return "missing request header";
  if (!(request.headers.get("Content-Type") ?? "").startsWith("application/json")) return "JSON body required";
  return null;
}

async function readJson(request) {
  const text = await request.text();
  if (text.length > MAX_BODY) throw new GitHubError(413, "request too large");
  try {
    const value = JSON.parse(text || "{}");
    if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error();
    return value;
  } catch {
    throw new GitHubError(400, "invalid JSON");
  }
}

function text(value, max, field, { required = false } = {}) {
  if (value === undefined || value === null || value === "") {
    if (required) throw new GitHubError(400, `${field} is required`);
    return "";
  }
  if (typeof value !== "string") throw new GitHubError(400, `${field} must be text`);
  const v = value.replace(/\r\n/g, "\n").trim();
  if (v.length > max) throw new GitHubError(400, `${field} is too long (max ${max} characters)`);
  if (required && !v) throw new GitHubError(400, `${field} is required`);
  return v;
}

// --------------------------------------------------------------------------
// Jobs

export function stageOf(issue) {
  const labels = (issue.labels ?? []).map((l) => (typeof l === "string" ? l : l.name));
  if (issue.state === "closed") return issue.state_reason === "completed" ? "done" : "closed";
  for (const [label, stage] of [
    ["factory:failed", "failed"], ["factory:building", "building"], ["factory:in-review", "in-review"],
    ["factory:approved", "building"], ["factory:plan-ready", "plan-ready"], ["factory:planning", "planning"],
  ]) if (labels.includes(label)) return stage;
  return "queued";
}

function summarize(issue) {
  return {
    number: issue.number,
    title: issue.title,
    state: issue.state,
    stage: stageOf(issue),
    labels: (issue.labels ?? []).map((l) => l.name).filter((n) => n?.startsWith(LABEL_PREFIX)),
    updated_at: issue.updated_at,
    url: issue.html_url,
  };
}

async function loadJobIssue(token, env, n) {
  const issue = await gh(token, "GET", `/repos/${env.REPO}/issues/${n}`);
  const isJob = (issue.labels ?? []).some((l) => l.name === "factory:job");
  if (issue.pull_request || !isJob || !sameLogin(issue.user?.login, env.OWNER)) throw new GitHubError(404, "job not found");
  return issue;
}

async function findPull(token, env, n) {
  const owner = env.REPO.split("/")[0];
  const pulls = await gh(token, "GET", `/repos/${env.REPO}/pulls?state=all&per_page=5&head=${encodeURIComponent(`${owner}:factory/issue-${n}`)}`);
  return pulls?.[0] ?? null;
}

async function listJobs(token, env) {
  const q = new URLSearchParams({ labels: "factory:job", state: "all", creator: env.OWNER, sort: "updated", per_page: "50" });
  const issues = await gh(token, "GET", `/repos/${env.REPO}/issues?${q}`);
  return issues.filter((i) => !i.pull_request).map(summarize);
}

async function jobDetail(token, env, n) {
  const issue = await loadJobIssue(token, env, n);
  const comments = await gh(token, "GET", `/repos/${env.REPO}/issues/${n}/comments?per_page=100`);
  const pr = await findPull(token, env, n);
  let runs = [];
  if (pr) {
    const r = await gh(token, "GET", `/repos/${env.REPO}/actions/runs?per_page=20&head_sha=${encodeURIComponent(pr.head.sha)}`);
    runs = (r?.workflow_runs ?? []).map((w) => ({ name: w.name, status: w.status, conclusion: w.conclusion, url: w.html_url }));
  }
  return {
    ...summarize(issue),
    body: issue.body ?? "",
    // Only the owner's and the factory's own comments are shown.
    comments: comments
      .filter((c) => sameLogin(c.user?.login, env.OWNER) || c.user?.login === "github-actions[bot]")
      .map((c) => ({
        author: c.user.login === "github-actions[bot]" ? "factory" : "you",
        plan: c.user.login === "github-actions[bot]" && c.body.startsWith("<!-- factory:plan -->"),
        body: c.body.replace(/^<!-- factory:plan -->\s*/, ""),
        created_at: c.created_at,
        url: c.html_url,
      })),
    pr: pr ? { number: pr.number, state: pr.state, merged: Boolean(pr.merged_at), url: pr.html_url } : null,
    runs,
  };
}

async function createJob(token, env, input) {
  const title = text(input.title, LIMITS.title, "Title", { required: true });
  const what = text(input.what, LIMITS.field, "What should be built", { required: true });
  const who = text(input.who, LIMITS.field, "Who it is for");
  const musts = text(input.musts, LIMITS.field, "Must-haves");
  const body = [
    "### What should be built or changed?", "", what, "",
    "### Who is it for and how will they use it?", "", who || "_No response_", "",
    "### Must-haves and must-nots", "", musts || "_No response_",
  ].join("\n");
  const issue = await gh(token, "POST", `/repos/${env.REPO}/issues`, { title: `Job: ${title}`, body, labels: ["factory:job"] });
  return summarize(issue);
}

async function approve(token, env, n) {
  const issue = await loadJobIssue(token, env, n);
  if (stageOf(issue) !== "plan-ready") throw new GitHubError(409, "There is no plan waiting for approval.");
  await gh(token, "POST", `/repos/${env.REPO}/issues/${n}/labels`, { labels: ["factory:approved"] });
  return { ok: true };
}

async function replan(token, env, n, input) {
  await loadJobIssue(token, env, n);
  const feedback = text(input.feedback, LIMITS.feedback, "Feedback");
  await gh(token, "POST", `/repos/${env.REPO}/issues/${n}/comments`, { body: `/replan${feedback ? `\n\n${feedback}` : ""}` });
  return { ok: true };
}

async function revise(token, env, n, input) {
  await loadJobIssue(token, env, n);
  const feedback = text(input.feedback, LIMITS.feedback, "Feedback", { required: true });
  const pr = await findPull(token, env, n);
  if (!pr || pr.state !== "open") throw new GitHubError(409, "There is no open pull request for this job.");
  await gh(token, "POST", `/repos/${env.REPO}/issues/${pr.number}/comments`, { body: `/revise\n\n${feedback}` });
  return { ok: true };
}

async function cancel(token, env, n) {
  await loadJobIssue(token, env, n);
  await gh(token, "PATCH", `/repos/${env.REPO}/issues/${n}`, { state: "closed", state_reason: "not_planned" });
  return { ok: true };
}

// --------------------------------------------------------------------------
// Router

async function api(request, env, url) {
  const session = await getSession(request, env);
  if (!session) return error(401, "Sign in required");
  const token = session.token;
  const method = request.method;
  const path = url.pathname;

  if (method !== "GET" && method !== "HEAD") {
    const csrf = checkMutation(request);
    if (csrf) return error(403, csrf);
  }

  if (path === "/api/me" && method === "GET") return json({ login: session.login, repo: env.REPO });
  if (path === "/api/jobs" && method === "GET") return json(await listJobs(token, env));
  if (path === "/api/jobs" && method === "POST") return json(await createJob(token, env, await readJson(request)), 201);

  const m = /^\/api\/jobs\/([1-9][0-9]{0,8})(?:\/(approve|replan|revise|cancel))?$/.exec(path);
  if (!m) return error(404, "Not found");
  const n = Number(m[1]);
  const action = m[2];
  if (!action && method === "GET") return json(await jobDetail(token, env, n));
  if (action && method === "POST") {
    const input = await readJson(request);
    if (action === "approve") return json(await approve(token, env, n));
    if (action === "replan") return json(await replan(token, env, n, input));
    if (action === "revise") return json(await revise(token, env, n, input));
    if (action === "cancel") return json(await cancel(token, env, n));
  }
  return error(405, "Method not allowed");
}

export async function handle(request, env) {
  const url = new URL(request.url);
  const path = url.pathname;
  if (path.startsWith("/api/") || path.startsWith("/auth/")) {
    if (!configured(env)) return error(503, "The dashboard is not configured yet. See SOP-001 section 9.");
    try {
      if (path === "/auth/login" && request.method === "GET") return await login(request, env);
      if (path === "/auth/callback" && request.method === "GET") return await callback(request, env);
      if (path === "/auth/logout" && request.method === "POST") {
        const csrf = checkMutation(request);
        if (csrf) return error(403, csrf);
        const session = await getSession(request, env);
        if (session) await revokeToken(env, session.token);
        return json({ ok: true }, 200, { "Set-Cookie": clearSession() });
      }
      if (path.startsWith("/api/")) return await api(request, env, url);
      return error(404, "Not found");
    } catch (e) {
      if (e instanceof GitHubError) {
        if (e.status === 401) return json({ error: "Your GitHub session ended. Please sign in again." }, 401, { "Set-Cookie": clearSession() });
        const status = [400, 403, 404, 409, 413, 422].includes(e.status) ? e.status : 502;
        return error(status, e.message);
      }
      return error(500, "Something went wrong.");
    }
  }
  if (request.method !== "GET" && request.method !== "HEAD") return error(405, "Method not allowed");
  if (env.ASSETS) return env.ASSETS.fetch(request);
  return error(404, "Not found");
}

export default {
  async fetch(request, env) {
    const res = await handle(request, env);
    const path = new URL(request.url).pathname;
    return secure(res, { noStore: path.startsWith("/api/") || path.startsWith("/auth/") });
  },
};
