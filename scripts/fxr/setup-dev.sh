#!/usr/bin/env bash
# FXR: prepare a fresh clone for local development.
#
#   scripts/fxr/setup-dev.sh              # install, build, custom nodes, .env.local
#   SKIP_BUILD=1 scripts/fxr/setup-dev.sh # custom nodes and .env.local only
#
# Safe to run again. It never overwrites an existing .env.local.
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$root"
log() { printf '\n==> %s\n' "$*"; }
fail() { printf 'error: %s\n' "$*" >&2; exit 1; }

log "Checking tools"
command -v node >/dev/null || fail "Node.js is not installed. Install version 24 or newer."
node_major="$(node -p 'process.versions.node.split(".")[0]')"
[ "$node_major" -ge 24 ] || fail "Node.js $(node -v) is too old. Install version 24 or newer."
want_pnpm="$(node -p 'require("./package.json").packageManager.split("@")[1]')"
command -v pnpm >/dev/null || fail "pnpm is not installed. Run: npm i -g pnpm@${want_pnpm}"
[ "$(pnpm -v)" = "$want_pnpm" ] || fail "pnpm $(pnpm -v) is installed, but this repo needs ${want_pnpm}. Run: npm i -g pnpm@${want_pnpm}"
echo "node $(node -v), pnpm $(pnpm -v)"

log "Git remotes"
if git remote get-url upstream >/dev/null 2>&1; then
  echo "upstream is set"
else
  git remote add upstream https://github.com/n8n-io/n8n.git
  echo "added upstream (n8n-io/n8n). You need it only to sync upstream changes."
fi

if [ -z "${SKIP_BUILD:-}" ]; then
  log "Installing dependencies"
  pnpm install
  log "Building all packages (10 minutes or more the first time). Output goes to build.log"
  pnpm build > build.log 2>&1 || { tail -n 30 build.log; fail "The build failed. See build.log"; }
fi

# Same compile as CI: it uses the monorepo TypeScript and n8n-workflow, so the node package
# needs no install of its own.
log "Building the FXR custom nodes"
pnpm exec tsc -p fxr/nodes/netsuite/tsconfig.ci.json
(cd fxr/nodes/netsuite && node scripts/copy-assets.mjs)

log "Local settings"
if [ -f .env.local ]; then
  echo ".env.local exists, left as it is"
else
  cat > .env.local <<ENV
# FXR local development. This file is not committed.
# Use it with: pnpm exec dotenvx run -f .env.local -- pnpm dev:be

# Local data: SQLite database, encryption key, logs. Kept apart from any other n8n install.
N8N_USER_FOLDER=${HOME}/.n8n-fxr-dev

# FXR backend modules. fxr-insights reads through the upstream insights module.
# Add fxr-sso only after you set up an identity provider for it.
N8N_ENABLED_MODULES=fxr-sharing,fxr-projects,fxr-insights,fxr-variables,fxr-users

# FXR custom nodes, loaded straight from the build output.
N8N_CUSTOM_EXTENSIONS=${root}/fxr/nodes/netsuite/dist
ENV
  echo "wrote .env.local"
fi

log "Done"
cat <<'NEXT'
Start the backend:   pnpm exec dotenvx run -f .env.local -- pnpm dev:be
Open:                http://localhost:5678
Editor hot reload:   pnpm dev:fe:editor          (second terminal; open the address it prints)
Read next:           scripts/fxr/DEVELOPING.md
NEXT
