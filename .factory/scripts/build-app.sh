#!/usr/bin/env bash
# Build, test and bundle one app. Runs in CI jobs that hold NO secrets:
# this is the only place where app code (agent-written) is executed.
#
# Usage: build-app.sh <app-name>
# Output: .factory-out/<app>/{meta.json,wrangler.json,worker/,assets/}
set -euo pipefail

app="${1:?usage: build-app.sh <app-name>}"
root="$(git rev-parse --show-toplevel)"
cd "$root"

node .factory/scripts/list-apps.mjs --check "$app"

dir="apps/$app"
out="$root/.factory-out/$app"
wrangler="$root/.factory/deploy/node_modules/.bin/wrangler"
rm -rf "$out"
mkdir -p "$out"

# Refuse symlinks anywhere in the app: they could point outside the folder.
if [ -n "$(find "$dir" -type l -not -path '*/node_modules/*' -print -quit)" ]; then
  echo "::error::$dir contains symlinks, which are not allowed"
  exit 1
fi

pushd "$dir" >/dev/null
if [ -f package-lock.json ]; then
  # Lifecycle scripts stay off: dependencies may not run code at install time.
  npm ci --ignore-scripts --no-audit --no-fund
fi
if [ -f package.json ]; then
  npm run build --if-present
  npm test --if-present
  npm run lint --if-present
fi

deploy="$(node -p 'require("./factory.json").deploy')"
if [ "$deploy" = "worker" ]; then
  WRANGLER_SEND_METRICS=false "$wrangler" deploy --dry-run --env="" --config wrangler.json --outdir "$out/worker"
  rm -f "$out/worker/README.md" "$out/worker/"*.map
  assets_dir="$(node -p 'const c=require("./wrangler.json"); (c.assets && c.assets.directory) || ""')"
  if [ -n "$assets_dir" ]; then
    if [ -n "$(find "$assets_dir" -type l -print -quit)" ]; then
      echo "::error::$assets_dir contains symlinks"; exit 1
    fi
    cp -R "$assets_dir" "$out/assets"
  fi
  cp wrangler.json "$out/wrangler.json"
fi
popd >/dev/null

sha="${GITHUB_SHA:-$(git rev-parse HEAD)}"
node -e 'const [app,sha,deploy]=process.argv.slice(1); console.log(JSON.stringify({app,sha,deploy}))' "$app" "$sha" "$deploy" > "$out/meta.json"
echo "Built $app ($deploy) at $sha"
