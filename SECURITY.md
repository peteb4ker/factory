# Security policy

## Reporting a vulnerability

Please use GitHub's **private vulnerability reporting** (Security tab, then
"Report a vulnerability"). Don't open a public issue for security problems.

## How this repository is protected

This repository runs an agent software factory: Claude agents plan and write
code from jobs filed by the owner, and the owner approves every stage. The
design assumes the agent can be manipulated by text it reads, so the agent is
contained rather than trusted:

- Only the repository owner can trigger the factory or approve anything.
- The agent runs with read-only repository access, a network allowlist, no
  root or container access, sandboxed commands and credentials scrubbed from
  its commands. Its output leaves only as a patch artifact.
- A separate job with no access to the agent's credentials validates every
  change (only `apps/`, no symlinks, size limits, secret scan) before
  opening a pull request.
- Agent-written code is built and tested only where no secrets exist. Deploy
  jobs upload prebuilt files with a config rebuilt from an allowlist.
- Preview, production and dashboard deploys each wait for the owner's approval.
- Every third-party action is pinned to a commit; tools are pinned by
  lockfile; install scripts are disabled; CodeQL, dependency review, secret
  scanning and OpenSSF Scorecard run continuously.

Details: [docs/threat-model.md](docs/threat-model.md). Operating procedure:
[docs/factory-sop.pdf](docs/factory-sop.pdf).
