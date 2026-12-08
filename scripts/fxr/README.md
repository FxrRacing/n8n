# FXR fork workflow

| Branch | Purpose |
|---|---|
| `master` | Pristine mirror of upstream `n8n-io/n8n`. Never commit here. |
| `fxr` | Our line. Upstream + FXR changes. Push here to deploy. |

- **New on the team**: start with [DEVELOPING.md](DEVELOPING.md).
- **Checks**: a PR into `fxr` runs `.github/workflows/fxr-checks.yml`: typecheck, lint, tests
  and formatting for `@n8n/backend-module-fxr`, and compile plus tests for the custom nodes.
- **Deploy**: every push to `fxr` runs `.github/workflows/fxr-deploy.yml`. It builds the image
  one time, pushes it to `fxrn8nacr.azurecr.io/n8n:fxr-<sha>`, and deploys that same image to
  each environment in turn. See [Environments](#environments).
- **Sync upstream**: `scripts/fxr/sync-upstream.sh`, then push `fxr`.
- **Feature work**: branch from `fxr`, open a PR into `fxr`.

## Environments

```mermaid
flowchart LR
    build[Build image] --> dev[dev] --> staging[staging] --> production[production]
```

`fxr-deploy.yml` calls `fxr-deploy-env-reusable.yml` one time for each environment. On a push,
`dev` and `staging` run only when the repo variable `FXR_AUTO_DEPLOY` names them (for example
`dev,staging`). `production` always runs, after the stages before it pass. Add required
reviewers to the `production` GitHub environment to make it wait for approval.

Each GitHub environment sets its own variables. The deploy has no defaults and stops when one
is missing:

| Variable | Example | Notes |
|---|---|---|
| `CONTAINERAPP_NAME` | `n8n-app` | Main container app |
| `CONTAINERAPP_RG` | `n8n-rg` | Resource group |
| `CONTAINERAPP_WORKER_NAME` | `n8n-worker` | Only for queue mode. Do not set it at repo level |
| `N8N_PUBLIC_URL` | `https://…` | Editor, webhook and SSO callback address |
| `N8N_ENABLED_MODULES` | `fxr-sharing,fxr-projects,…` | Backend modules to enable |

The deploy identity (`id-n8n-github-deploy`) needs one federated credential for each
environment, with the subject `repo:FxrRacing/n8n:environment:<name>`.

Manual runs (Actions → "FXR: Build & Deploy" → Run workflow):

- **Deploy this commit to one environment**: choose the environment, leave `image_tag` empty.
- **Promote or roll back**: choose the environment and give an existing `image_tag`
  (`fxr-<sha>`). No build runs. n8n migrates the database when it starts, so do not roll back
  across a migration.

Upstream n8n's own GitHub workflows are disabled in the repo's Actions settings; leave them
disabled after each sync (new upstream workflow files need disabling once).

## Queue mode

Production runs in queue mode: `n8n-app` serves the editor and webhooks, `n8n-worker`
runs executions, Azure Managed Redis (`fxr-n8n-redis`) is the queue. Both apps must run the
same image and share the `n8n-encryption-key` secret. The pipeline deploys both when the
`CONTAINERAPP_WORKER_NAME` repo variable is set. Worker replicas scale 1 to 3 on queue depth.
- Licensed features inventory: see LICENSED-FEATURES.md
- Team collaboration spec: see SPEC-team-collaboration.md
- FXR backend modules live in `packages/modules/fxr/backend/src/fxr-*/` (one workspace package, `@n8n/backend-module-fxr`, registered in `packages/cli/src/modules/modules.manifest.ts`) and are enabled per environment via
  `N8N_ENABLED_MODULES` (set by the deploy workflow). First one: `fxr-sharing`.
- fxr-projects spec: see SPEC-fxr-projects.md
- FXR custom nodes live in `fxr/nodes/<name>/` as standalone n8n community-node packages
  (own `package.json`, built with `tsc`). CI builds them into `compiled/fxr-nodes/` so they ship in
  the image; n8n loads them via `N8N_CUSTOM_EXTENSIONS`. First one: `netsuite` (SuiteTalk REST,
  SuiteQL, raw requests, Token-Based Auth). Local dev: see DEVELOPING.md.
- fxr-sso spec: see SPEC-fxr-sso.md
