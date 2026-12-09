# Threat model

Scope: the factory pipeline in this repository (GitHub Actions workflows,
`.factory/` scripts, the agent runtime), the apps it deploys to Cloudflare
Workers, and the dashboard Worker. Operating steps are in `docs/factory-sop.pdf`.

## What we protect

| Asset | Why it matters |
|---|---|
| Claude OAuth token | Runs Claude on the owner's subscription. Leaked: usage theft until revoked. |
| Cloudflare API tokens | Edit Workers on the owner's account. Leaked: defacement, phishing pages, data access. |
| Repository `main` | Everything deployed to production comes from it. |
| Dashboard session | Acts on issues and pull requests as the owner. |
| App data (KV, D1, R2) | Whatever the deployed apps store. |
| The owner's accounts | GitHub, Cloudflare and Claude. Takeover defeats every other control. |

## Who might attack

- **Anyone on the internet.** The repository is public, so anyone can open
  issues, comment, fork and send pull requests.
- **Text the agent reads.** Prompt injection through issue text, code,
  dependency files or tool output. The design assumes the agent can be
  steered by text it reads, and contains it instead of trusting it.
- **A compromised dependency or action.** A third-party npm package or
  GitHub Action is taken over upstream.
- **A visitor to a deployed app or the dashboard.** XSS, CSRF and session theft.

## Trust boundaries

```
owner ──(issue/label/comment, checked by login)──▶ gate job
gate ──▶ agent job [Claude token | read-only GitHub token | egress allowlist | no sudo | sandbox]
agent ──(patch artifact = data)──▶ publish job [write token, runs no agent or app code] ──▶ branch + PR
PR branch ──▶ CI [no secrets; runs app code] ──(bundle artifact = data)──▶ deploy job [Cloudflare token; runs no app code]
owner ──(environment approval)──▶ deploy job ──▶ Cloudflare
browser ──(encrypted HttpOnly cookie)──▶ dashboard Worker ──(owner's token)──▶ GitHub API
```

**Core rule:** no job both runs untrusted code and holds a secret worth stealing.
The agent job is the only exception: the agent needs its own token to work. It
is fenced in by the controls in section T2.

## Threats and controls

### T1 · A stranger triggers or steers the factory
- Every factory workflow checks that `sender.login` is the repository owner and
  that the sender is a `User`. Build and plan also require the job issue's
  author to be the owner.
- Comments from anyone else are removed before a prompt is built
  (`build-prompt.mjs`). Plans count only if posted by the factory bot with the
  marker.
- Concurrency is per job, so skipped runs triggered by strangers can't cancel
  real ones.
- The kill switch `FACTORY_ENABLED` is off unless set to exactly `true`.
- No `pull_request_target`. Fork workflows need approval, and fork pull
  requests never get previews.

### T2 · Prompt injection makes the agent leak a secret
- The agent's only secret is its Claude token.
  `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB=1` removes it from every command the agent
  runs. Every other runner credential is unset before Claude starts.
- `--restricted` mode confines the agent's file tools to the workspace and
  ignores repository settings files. `--tools` and a deny-by-default settings
  file control which tools exist. MCP servers and web tools are off.
- Network: harden-runner blocks all egress except Anthropic, GitHub and npm
  (plus Ubuntu mirrors for the sandbox install). A stolen value has nowhere to go.
- sudo and the Docker socket are removed before the agent starts, so code it
  runs can't lift the network block. Its commands run in the bubblewrap
  sandbox, which isolates the process view and file system.
- The only way out is the patch and the agent's final text. Both are scanned
  for the exact token value and for known credential formats before upload,
  and the patch is scanned again in the publish job.
- **Residual risk:** an encoded (for example base64) copy of the token placed
  in the patch would not match the scanners. That needs code running outside
  the sandbox, plus a reviewer who misses it in the diff. Mitigation: owner
  review, and revoking the token if one is ever suspected.

### T3 · The agent changes the pipeline or escapes its folder
- `check-changes.mjs` accepts only regular files under `apps/<name>/`. It
  rejects symlinks, submodules, `.git*`, `.github`, `.claude`, `.npmrc` and
  `node_modules`, and enforces size limits. It runs in the agent job and again
  on a clean checkout in the publish job.
- The workflow token can't modify workflow files, and the agent job's token is
  read-only anyway.
- Code owners and the `main` ruleset require a pull request, passing checks, no
  force pushes and no deletion. Nothing merges without the owner.

### T4 · Malicious app code steals deploy credentials
- App code runs only in CI and agent jobs, which have no Cloudflare secrets.
- Deploy jobs check out tooling from `main`, install pinned Wrangler with
  scripts disabled, and treat the CI artifact as data. `prepare-deploy.mjs`
  rejects symlinks and oversized artifacts and rebuilds `wrangler.json` from an
  allowlist: forced worker name, `no_bundle`, and no build commands, routes,
  service bindings or Durable Objects.
- Preview approval, merge and production approval are all owner clicks.

### T5 · A preview damages production
- Previews deploy to a separate worker, `app-<name>-preview`, and receive only
  the bindings under `env.preview`. Production KV, D1 and R2 IDs are never
  passed to a preview.

### T6 · Supply-chain compromise
- Third-party actions are pinned to full commit SHAs, and the owner's Actions
  policy only allows those actions. Dependabot updates the pins, with a 7-day
  cooldown on npm.
- The Claude CLI and Wrangler are pinned by lockfile with integrity hashes and
  installed with `--ignore-scripts`. Only the CLI's own postinstall runs,
  explicitly.
- Dependency review fails CI on moderate or worse advisories. CodeQL scans the
  JavaScript and the workflows. Secret scanning with push protection is on.

### T7 · Dashboard attacks
- Sign-in uses a GitHub App with state and PKCE (S256). The App is installed on
  this repository only, with minimal permissions and tokens that expire after
  8 hours.
- Any account other than the owner's is refused, and its token is revoked
  immediately.
- The token lives only in an AES-GCM-encrypted `__Host-` cookie: HttpOnly,
  Secure, SameSite=Strict, and bound to its cookie name. Page scripts never
  see it.
- Mutations require a same-origin `Origin`, a custom header and a JSON body.
  The API is a fixed list of operations, not a GitHub proxy.
- A strict CSP is set (`default-src 'none'`, no inline scripts, no third-party
  origins), plus `frame-ancestors 'none'`, HSTS and nosniff. All GitHub text is
  rendered with `textContent`.

### T8 · Account takeover
- Passkeys or two-factor authentication on GitHub, Cloudflare and Claude
  (SOP 6). The tokens expire, and rotation is tracked (SOP 14).

## Assumptions not yet verified in a live run

These were designed from the documentation but couldn't be exercised from the
build environment. Check them on the first real runs:

1. harden-runner's allowlist covers every host the jobs need, especially
   artifact storage (`*.blob.core.windows.net`) and anything Claude Code calls
   at start-up. A blocked host shows up in the run's harden-runner insights.
2. Bubblewrap works on `ubuntu-24.04` runners after the AppArmor sysctl
   change. The build agent fails closed with a clear error if it doesn't.
3. harden-runner's post step still works after the job removes sudo itself.
4. Check runs from a `workflow_dispatch` CI run appear on the pull request and
   satisfy the `CI result` required check.

## Known limits

- The repository is public: plans, code and logs are visible to everyone.
- Cloudflare API tokens can't be limited to specific worker names. The
  preview token could edit production workers if it were stolen from a deploy
  job. Deploy jobs run no untrusted code, which keeps that path closed.
- Version 1 deploys JavaScript and TypeScript Workers only.
