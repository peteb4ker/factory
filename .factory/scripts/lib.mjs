// Shared security checks for the factory pipeline.
//
// These functions are the enforcement layer that sits OUTSIDE the agent:
// whatever the agent was told or tricked into doing, its output only reaches
// the repo or Cloudflare after passing through here. Keep them small, strict
// and covered by tests (see ../tests/lib.test.mjs).

export const APP_NAME_RE = /^[a-z][a-z0-9-]{1,30}$/;
const BINDING_RE = /^[A-Za-z_][A-Za-z0-9_]{0,62}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const FLAG_RE = /^[a-z0-9_]{1,64}$/;

export const LIMITS = {
  maxFiles: 300,
  maxFileBytes: 512 * 1024,
  maxPatchBytes: 4 * 1024 * 1024,
  maxPlanBytes: 64 * 1024,
};

// ---------------------------------------------------------------------------
// App manifests

export function validateManifest(manifest, dirName) {
  const errors = [];
  if (typeof manifest !== "object" || manifest === null || Array.isArray(manifest)) {
    return ["factory.json must be a JSON object"];
  }
  if (!APP_NAME_RE.test(String(manifest.name ?? ""))) {
    errors.push(`factory.json name must match ${APP_NAME_RE}`);
  }
  if (dirName !== undefined && manifest.name !== dirName) {
    errors.push(`factory.json name "${manifest.name}" must equal its folder name "${dirName}"`);
  }
  if (manifest.runtime !== "node") errors.push('factory.json runtime must be "node"');
  if (!["worker", "none"].includes(manifest.deploy)) {
    errors.push('factory.json deploy must be "worker" or "none"');
  }
  return errors;
}

// ---------------------------------------------------------------------------
// Agent change sets

// Parse `git diff --cached --raw -z --no-renames` output.
export function parseRawDiff(raw) {
  const parts = raw.split("\0").filter((p) => p.length > 0);
  const entries = [];
  for (let i = 0; i < parts.length; i += 2) {
    const meta = parts[i];
    const path = parts[i + 1];
    const m = /^:(\d{6}) (\d{6}) [0-9a-f]+ [0-9a-f]+ ([A-Z])\d*$/.exec(meta);
    if (!m || path === undefined) throw new Error(`unparseable raw diff entry: ${JSON.stringify(meta)}`);
    entries.push({ oldMode: m[1], newMode: m[2], status: m[3], path });
  }
  return entries;
}

// The agent may only add, modify or delete regular files under apps/<name>/.
export function validateChangedPath(path) {
  const errors = [];
  if (!/^[A-Za-z0-9._@+\-/]+$/.test(path)) errors.push(`${path}: unusual characters in path`);
  const segs = path.split("/");
  if (segs[0] !== "apps" || segs.length < 3) errors.push(`${path}: outside apps/<name>/`);
  else if (!APP_NAME_RE.test(segs[1])) errors.push(`${path}: app folder must match ${APP_NAME_RE}`);
  for (const s of segs) {
    if (s === "" || s === "." || s === "..") errors.push(`${path}: empty or relative path segment`);
    const lower = s.toLowerCase();
    if (lower === ".git" || lower === ".github" || lower === ".claude" || lower.startsWith(".git")) {
      errors.push(`${path}: "${s}" folders and git metadata are not allowed`);
    }
    if (lower === ".npmrc" || lower === ".yarnrc" || lower === ".yarnrc.yml") {
      errors.push(`${path}: package-manager config files are not allowed (they can redirect registries)`);
    }
    if (lower === "node_modules") errors.push(`${path}: node_modules must not be committed`);
  }
  return errors;
}

export function validateEntries(entries) {
  const errors = [];
  if (entries.length === 0) errors.push("the change set is empty");
  if (entries.length > LIMITS.maxFiles) errors.push(`too many files changed (${entries.length} > ${LIMITS.maxFiles})`);
  for (const e of entries) {
    errors.push(...validateChangedPath(e.path));
    if (!["A", "M", "D"].includes(e.status)) errors.push(`${e.path}: unsupported change type ${e.status}`);
    if (e.status !== "D" && !["100644", "100755"].includes(e.newMode)) {
      errors.push(`${e.path}: file mode ${e.newMode} is not allowed (no symlinks or submodules)`);
    }
  }
  return errors;
}

// ---------------------------------------------------------------------------
// Secret scanning
//
// Two layers: well-known credential formats, plus exact literals (the agent
// job passes its own Claude token so an exact leak is always caught).

const SECRET_PATTERNS = [
  ["Anthropic key or token", /sk-ant-[A-Za-z0-9_-]{8,}/],
  ["GitHub token", /\bgh[pousr]_[A-Za-z0-9]{20,}/],
  ["GitHub fine-grained token", /\bgithub_pat_[A-Za-z0-9_]{20,}/],
  ["AWS access key", /\b(AKIA|ASIA)[0-9A-Z]{16}\b/],
  ["Private key", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ["Slack token", /\bxox[abposr]-[A-Za-z0-9-]{10,}/],
  ["Stripe live key", /\b(sk|rk)_live_[A-Za-z0-9]{10,}/],
  ["Google API key", /\bAIza[0-9A-Za-z_-]{35}\b/],
];

export function scanForSecrets(text, literals = []) {
  const findings = [];
  for (const [name, re] of SECRET_PATTERNS) if (re.test(text)) findings.push(name);
  for (const lit of literals) {
    if (lit && lit.length >= 8 && text.includes(lit)) findings.push("a protected secret value");
  }
  return findings;
}

export function literalsFromEnv(env = process.env) {
  return String(env.FACTORY_PROTECTED_LITERALS ?? "")
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);
}

// ---------------------------------------------------------------------------
// Wrangler config sanitizing
//
// The deploy job never trusts an app's wrangler.json as-is. It builds a new
// config that keeps only an allowlist of fields, forces the Worker name into
// the factory's namespace (so an app can never overwrite the dashboard or
// another app), drops custom build commands, routes, service bindings and
// Durable Objects, and points at the pre-built bundle so nothing is compiled
// or executed while deploy credentials are present.

function cleanVars(vars, errors, where) {
  if (vars === undefined) return undefined;
  if (typeof vars !== "object" || vars === null || Array.isArray(vars)) {
    errors.push(`${where}.vars must be an object`);
    return undefined;
  }
  const out = {};
  for (const [k, v] of Object.entries(vars)) {
    if (!BINDING_RE.test(k)) errors.push(`${where}.vars key "${k}" is not a valid binding name`);
    else if (!["string", "number", "boolean"].includes(typeof v)) errors.push(`${where}.vars.${k} must be a string, number or boolean`);
    else if (String(v).length > 4096) errors.push(`${where}.vars.${k} is too long`);
    else out[k] = v;
  }
  return out;
}

function cleanList(list, fields, errors, where) {
  if (list === undefined) return undefined;
  if (!Array.isArray(list) || list.length > 20) {
    errors.push(`${where} must be an array of at most 20 entries`);
    return undefined;
  }
  return list.map((item, i) => {
    const out = {};
    for (const f of fields) {
      const v = item?.[f];
      if (typeof v !== "string" || v.length === 0 || v.length > 128 || !/^[A-Za-z0-9_\-.]+$/.test(v)) {
        errors.push(`${where}[${i}].${f} is missing or invalid`);
      } else out[f] = v;
    }
    if (out.binding !== undefined && !BINDING_RE.test(out.binding)) errors.push(`${where}[${i}].binding is not a valid binding name`);
    return out;
  });
}

export function workerName(app, target) {
  return target === "preview" ? `app-${app}-preview` : `app-${app}`;
}

export function sanitizeWranglerConfig(cfg, { app, target, entry, hasAssets }) {
  const errors = [];
  if (!APP_NAME_RE.test(app)) errors.push("invalid app name");
  if (!["preview", "production"].includes(target)) errors.push("target must be preview or production");
  if (typeof cfg !== "object" || cfg === null || Array.isArray(cfg)) return { errors: ["wrangler.json must be an object"] };
  if (!/^[A-Za-z0-9_\-]+\.m?js$/.test(entry ?? "")) errors.push("invalid bundled entry name");

  const out = {
    name: workerName(app, target),
    main: `worker/${entry}`,
    no_bundle: true,
    workers_dev: true,
    preview_urls: false,
  };

  if (typeof cfg.compatibility_date !== "string" || !DATE_RE.test(cfg.compatibility_date)) {
    errors.push("compatibility_date must be YYYY-MM-DD");
  } else out.compatibility_date = cfg.compatibility_date;

  if (cfg.compatibility_flags !== undefined) {
    if (!Array.isArray(cfg.compatibility_flags) || !cfg.compatibility_flags.every((f) => typeof f === "string" && FLAG_RE.test(f))) {
      errors.push("compatibility_flags must be an array of flag names");
    } else out.compatibility_flags = cfg.compatibility_flags;
  }

  if (hasAssets) {
    const a = cfg.assets ?? {};
    const assets = { directory: "assets" };
    if (a.binding !== undefined) {
      if (!BINDING_RE.test(a.binding)) errors.push("assets.binding is not a valid binding name");
      else assets.binding = a.binding;
    }
    if (a.run_worker_first !== undefined) {
      if (typeof a.run_worker_first !== "boolean") errors.push("assets.run_worker_first must be a boolean");
      else assets.run_worker_first = a.run_worker_first;
    }
    if (a.not_found_handling !== undefined) {
      if (!["none", "404-page", "single-page-application"].includes(a.not_found_handling)) errors.push("assets.not_found_handling is invalid");
      else assets.not_found_handling = a.not_found_handling;
    }
    if (a.html_handling !== undefined) {
      if (!["auto-trailing-slash", "force-trailing-slash", "drop-trailing-slash", "none"].includes(a.html_handling)) errors.push("assets.html_handling is invalid");
      else assets.html_handling = a.html_handling;
    }
    out.assets = assets;
  }

  // Previews never inherit production bindings: only what the app declares
  // under env.preview is used, so a preview cannot touch production data.
  const src = target === "preview" ? (cfg.env?.preview ?? {}) : cfg;
  const where = target === "preview" ? "env.preview" : "";
  const vars = cleanVars(src.vars, errors, where || "config");
  if (vars && Object.keys(vars).length) out.vars = vars;
  const kv = cleanList(src.kv_namespaces, ["binding", "id"], errors, `${where}kv_namespaces`);
  if (kv?.length) out.kv_namespaces = kv;
  const d1 = cleanList(src.d1_databases, ["binding", "database_name", "database_id"], errors, `${where}d1_databases`);
  if (d1?.length) out.d1_databases = d1;
  const r2 = cleanList(src.r2_buckets, ["binding", "bucket_name"], errors, `${where}r2_buckets`);
  if (r2?.length) out.r2_buckets = r2;

  if (target === "production" && cfg.triggers?.crons !== undefined) {
    const crons = cfg.triggers.crons;
    if (!Array.isArray(crons) || crons.length > 3 || !crons.every((c) => typeof c === "string" && /^[0-9*\/,\- A-Z?LW#]{9,64}$/.test(c))) {
      errors.push("triggers.crons must be up to 3 cron strings");
    } else out.triggers = { crons };
  }

  return { config: out, errors };
}

// Fields an app config may contain. Anything else fails CI early with a clear
// message instead of being silently dropped at deploy time.
const ALLOWED_TOP = new Set([
  "$schema", "name", "main", "compatibility_date", "compatibility_flags", "assets", "vars",
  "kv_namespaces", "d1_databases", "r2_buckets", "triggers", "env", "observability",
]);

export function lintAppWranglerConfig(cfg, app) {
  const errors = [];
  if (typeof cfg !== "object" || cfg === null || Array.isArray(cfg)) return ["wrangler.json must be an object"];
  for (const k of Object.keys(cfg)) {
    if (!ALLOWED_TOP.has(k)) errors.push(`wrangler.json: "${k}" is not supported by the factory deploy pipeline`);
  }
  if (cfg.name !== `app-${app}`) errors.push(`wrangler.json: name must be "app-${app}"`);
  if (typeof cfg.main !== "string" || !/^[A-Za-z0-9_\-./]+\.(m?js|ts)$/.test(cfg.main) || cfg.main.includes("..")) {
    errors.push("wrangler.json: main must be a relative .js or .ts path inside the app");
  }
  if (cfg.assets?.directory !== undefined && (typeof cfg.assets.directory !== "string" || cfg.assets.directory.includes(".."))) {
    errors.push("wrangler.json: assets.directory must be a relative path inside the app");
  }
  if (cfg.env !== undefined) {
    for (const k of Object.keys(cfg.env)) if (k !== "preview") errors.push(`wrangler.json: only env.preview is supported (found env.${k})`);
  }
  for (const target of ["production", "preview"]) {
    const { errors: e } = sanitizeWranglerConfig(cfg, { app, target, entry: "index.js", hasAssets: Boolean(cfg.assets) });
    errors.push(...e.map((m) => `wrangler.json (${target}): ${m}`));
  }
  return errors;
}
