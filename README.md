# factory

An agent software factory. Describe software in an issue or on the dashboard.
A Claude agent plans it, writes the code and tests, opens a pull request and
deploys a preview to Cloudflare. You approve the plan, the preview, the merge
and the production deploy. It runs at no cost on a Claude Pro or Max plan,
free GitHub Actions minutes (public repository) and the Cloudflare Workers
free plan.

- **Set it up and run it:** [docs/factory-sop.pdf](docs/factory-sop.pdf) (SOP-001)
- **Why it's safe to run:** [docs/threat-model.md](docs/threat-model.md) and [SECURITY.md](SECURITY.md)
- **Rules the agents follow:** [CLAUDE.md](CLAUDE.md)

## How a job flows

| Step | Who | Workflow |
|---|---|---|
| File a job (issue form or dashboard) | You | |
| Plan posted on the issue | Plan agent | `Factory plan` |
| **Gate 1:** add label `factory:approved` | You | |
| Code and tests written; checked; pull request opened | Build agent, then publish job | `Factory build` |
| Built and tested with no secrets | CI | `CI` |
| **Gate 2:** approve the preview deploy | You | `Deploy preview` |
| `/revise <feedback>` loops back, or **Gate 3:** merge | You | |
| **Gate 4:** approve the production deploy | You | `Deploy production` |

## Layout

```
apps/                  apps the factory builds (one folder each)
dashboard/             owner-only dashboard (Cloudflare Worker, no dependencies)
.factory/scripts/      checks the agent can't bypass: change allowlist, secret scan, config sanitizer
.factory/claude/       agent tool permissions and sandbox settings
.factory/prompts/      agent instructions
.factory/agent/        pinned Claude Code CLI
.factory/deploy/       pinned Wrangler
.github/workflows/     the pipeline
docs/                  SOP, threat model
```

## Tests

```
node --test .factory/tests/*.test.mjs
node --test dashboard/test/*.test.mjs
(cd apps/hello && npm test)
```
