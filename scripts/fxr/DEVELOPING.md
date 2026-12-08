# Developing on the FXR fork

This page takes a new team member from a fresh clone to a running local n8n with the FXR
modules and custom nodes. For the deploy pipeline and environments, see [README.md](README.md).

## Before you start

| You need | Notes |
|---|---|
| Write access to `FxrRacing/n8n` | Ask a repo admin |
| Node.js 24 or newer | `node -v` |
| pnpm, the exact version in the root `package.json` | `npm i -g pnpm@<version>` |

You do not need Azure access, a database or Redis to develop. A local instance uses SQLite and
runs in one process.

## Set up

```sh
git clone https://github.com/FxrRacing/n8n.git fxr-n8n
cd fxr-n8n
git checkout staging
scripts/fxr/setup-dev.sh
```

The script is safe to run again. It does these steps:

1. Checks the Node.js and pnpm versions.
2. Adds the `upstream` remote (`n8n-io/n8n`).
3. Installs dependencies and builds all packages. The first build takes 10 minutes or more.
   The output goes to `build.log`.
4. Builds the FXR custom nodes.
5. Writes `.env.local` if it does not exist. Git ignores this file.

## Run

```sh
pnpm exec dotenvx run -f .env.local -- pnpm dev:be
```

Open <http://localhost:5678> and create the owner account. The backend rebuilds and restarts
when you change a file.

To change the editor with hot reload, start it in a second terminal and open the address that
it prints:

```sh
pnpm dev:fe:editor
```

`.env.local` sets three things:

| Variable | Value | Why |
|---|---|---|
| `N8N_USER_FOLDER` | `~/.n8n-fxr-dev` | Local database, encryption key and logs. Delete the folder to start again |
| `N8N_ENABLED_MODULES` | The FXR modules | An FXR module does not load unless it is in this list |
| `N8N_CUSTOM_EXTENSIONS` | `fxr/nodes/netsuite/dist` | Loads the FXR nodes from the build output |

`fxr-sso` is not in the default list, because it needs an identity provider. See its README
before you enable it.

## Where the FXR code is

| What | Where | How to check a change |
|---|---|---|
| Backend modules | `packages/modules/fxr/backend/src/fxr-*/` | `pnpm typecheck`, `pnpm lint` and `pnpm test` in `packages/modules/fxr/backend` |
| Frontend for the modules | `packages/frontend/editor-ui/src/features/fxr/` | Run the editor and look |
| Custom nodes | `fxr/nodes/netsuite/` | `pnpm exec tsc -p fxr/nodes/netsuite/tsconfig.ci.json`, then restart the backend |
| Infrastructure | `fxr/infra/` | See the README in each folder |
| Pipeline | `.github/workflows/fxr-*.yml` | `actionlint` |
| Specs and notes | `scripts/fxr/` | |

To run the node tests, the node package needs its own install one time:

```sh
cd fxr/nodes/netsuite
pnpm install
pnpm test
```

Everything else in the repository is upstream n8n. Change upstream files only when an FXR
feature needs a hook there, and keep the change small: each one is a possible conflict in the
next upstream sync. The root `AGENTS.md` has the code rules for the whole repository.

## Make a change

```mermaid
flowchart LR
    branch[Branch from staging] --> pr[PR into staging] --> checks[FXR checks pass] --> merge[Merge]
    merge --> stg[Staging environment] --> release[PR staging into fxr] --> production[Production]
```

1. Branch from an up-to-date `staging`. Do not commit to `master`: it mirrors upstream.
2. Open a pull request **into `staging`**. GitHub suggests `master` as the base, so change it.
3. Wait for "FXR: Checks" to pass.
4. Merge. The change deploys to the staging environment. Test it there.
5. To release, open a pull request from `staging` into `fxr` and merge it with a merge commit.
   Production gets the image that staging tested. See [README.md](README.md).

This repository is public. Do not commit secrets, customer names or internal addresses.

## Problems

| Problem | Fix |
|---|---|
| Errors after you pull or change branch | `pnpm install`, then `pnpm build > build.log 2>&1` |
| Errors that stay after a rebuild | `pnpm reset`, which cleans and rebuilds |
| An FXR route returns 404 | The module is not in `N8N_ENABLED_MODULES`, or the backend started without `.env.local` |
| The NetSuite node is not in the node list | Run the compile command from the table above and restart the backend |
| Port 5678 is in use | Another n8n runs. Stop it, or set `N8N_PORT` in `.env.local` |
