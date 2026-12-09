# Factory conventions (read by the factory agents and by humans)

This repository is an agent software factory. Agents build apps under
`apps/<name>/`; the owner reviews and approves every stage. The factory's own
machinery (`.github/`, `.factory/`, `dashboard/`, this file) is owner-only:
agent changes outside `apps/` are rejected automatically.

## App layout

```
apps/<name>/
  factory.json        required: {"name": "<name>", "description": "...", "runtime": "node", "deploy": "worker" | "none"}
  package.json        "type": "module"; scripts: "test" (required), optional "build" and "lint"
  package-lock.json   required if there are any dependencies
  wrangler.json       required for deploy "worker"; plain JSON (not TOML or JSONC)
  src/index.js        Worker entry (or .ts if the app has a build step)
  public/             static assets, if any
  test/*.test.js      node:test tests; no network access in tests
```

`<name>` is lowercase letters, digits and hyphens, 2 to 31 characters, starting
with a letter, and equals the folder name.

## wrangler.json rules

The deploy pipeline rebuilds the config from an allowlist. Anything else fails CI.

- `name` must be `app-<name>`. The factory forces it anyway.
- Allowed fields: `$schema`, `name`, `main`, `compatibility_date`,
  `compatibility_flags`, `assets` (`directory`, `binding`, `run_worker_first`,
  `not_found_handling`, `html_handling`), `vars`, `kv_namespaces`,
  `d1_databases`, `r2_buckets`, `triggers.crons` (production only),
  `observability`, `env.preview`.
- Not allowed: `build` commands, `routes`, custom domains, service bindings,
  Durable Objects, any `env` other than `preview`.
- Previews get only the bindings declared under `env.preview`. Declare separate
  preview KV, D1 or R2 resources there, or the preview has none.
- Storage resources (KV namespaces, D1 databases, R2 buckets) and runtime
  secrets are created by the owner in Cloudflare. List what is needed in the
  plan's "Data & secrets" section; never invent IDs.

## App security baseline

Every app must:

1. Send security headers on every response (copy `withSecurityHeaders` from
   `apps/hello/src/index.js`): a strict Content-Security-Policy with no inline
   scripts, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`,
   `frame-ancestors 'none'`.
2. Validate every input (type, length, format) on the server side.
3. Render user-supplied text with `textContent` or proper escaping; never
   `innerHTML` with untrusted data; no `eval` or `new Function`.
4. Read secrets only from `env` bindings at runtime. Never put credentials,
   tokens or keys in code, config, tests or comments.
5. For state-changing endpoints: require POST/PUT/DELETE with a JSON body and
   check the `Origin` header.
6. Make no outbound requests to hosts the plan didn't name and justify.

## Dependencies

Prefer the platform and the standard library. Every new dependency must be
widely used, actively maintained, and justified in the plan. Install scripts
are disabled everywhere in the pipeline, so dependencies must work without them.

## Tests

`npm test` must pass in the app folder with no network access and no secrets.
Test the security baseline too (headers present, bad input rejected).
