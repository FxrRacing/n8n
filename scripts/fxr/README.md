# FXR fork workflow

| Branch | Purpose |
|---|---|
| `master` | Pristine mirror of upstream `n8n-io/n8n`. Never commit here. |
| `staging` | The staging environment. Merge feature work here first. |
| `fxr` | The production environment. Receives merges from `staging`. |

- **New on the team**: start with [DEVELOPING.md](DEVELOPING.md).
- **Feature work**: branch from `staging`, open a PR into `staging`.
- **Release**: open a PR from `staging` into `fxr` and merge it with a merge commit.
- **Checks**: a PR into `staging` or `fxr` runs `.github/workflows/fxr-checks.yml`: typecheck,
  lint, tests and formatting for `@n8n/backend-module-fxr`, and compile plus tests for the
  custom nodes.
- **Deploy**: `.github/workflows/fxr-deploy.yml` runs on every push to `staging` and `fxr`.
  See [Environments](#environments).
- **Sync upstream**: `scripts/fxr/sync-upstream.sh` merges upstream into `fxr`. Until the script
  targets `staging`, merge `master` into a branch and open a PR into `staging` instead, so the
  sync is tested before production.

## Environments

```mermaid
flowchart LR
    feature[Feature branch] -->|PR| staging[staging branch]
    staging -->|build + deploy| stgenv[Staging environment]
    staging -->|PR, merge commit| fxr[fxr branch]
    fxr -->|same image, no build| prodenv[Production environment]
```

| Branch | Environment | Address |
|---|---|---|
| `staging` | `staging` (`n8n-staging-rg`) | <https://n8n-staging-app.nicebay-048c3158.eastus.azurecontainerapps.io> |
| `fxr` | `production` (`n8n-rg`) | <https://n8n-app.politebush-2336dce7.eastus.azurecontainerapps.io> |

A push to `staging` builds an image and deploys it to staging. The image gets two tags:
`fxr-<commit>` and `tree-<hash of the files>`.

A push to `fxr` looks for an image with the same `tree-` tag. A merge of `staging` into `fxr`
has the same files as `staging`, so the image exists: the build is skipped and production gets
the image that staging tested. When `fxr` has files that `staging` does not have (a hotfix or a
squash merge), there is no such image and the workflow builds a new one. Use a merge commit for
the release PR, and merge `fxr` back into `staging` after a hotfix.

Add required reviewers to the `production` GitHub environment to make it wait for approval.

Each GitHub environment sets its own variables. The deploy has no defaults and stops when one
is missing:

| Variable | Example | Notes |
|---|---|---|
| `CONTAINERAPP_NAME` | `n8n-app` | Main container app |
| `CONTAINERAPP_RG` | `n8n-rg` | Resource group |
| `CONTAINERAPP_WORKER_NAME` | `n8n-worker` | Only for queue mode. Do not set it at repo level |
| `N8N_PUBLIC_URL` | `https://…` | Editor, webhook and SSO callback address |
| `N8N_ENABLED_MODULES` | `fxr-sharing,fxr-projects,…` | Backend modules to enable |

The deploy identity (`id-n8n-github-deploy`) needs these federated credentials:

- One for each GitHub environment: `repo:FxrRacing/n8n:environment:<name>`. The deploy job
  uses it.
- One for each branch that builds: `repo:FxrRacing/n8n:ref:refs/heads/<branch>`. The build job
  uses it to push the image. Add it with `fxr/infra/n8n/allow-branch.sh <branch>`.

Manual runs (Actions → "FXR: Build & Deploy" → Run workflow):

- **Deploy this commit to one environment**: choose the environment, leave `image_tag` empty.
- **Roll back**: choose the environment and give an existing `image_tag` (`fxr-<sha>`). No
  build runs. n8n migrates the database when it starts, so do not roll back across a migration.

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
- Accounts and roles: production creates accounts through `fxr-sso`. Staging has no email and
  no SSO, so it uses `fxr-signup`: a person creates an account with a sign-up code
  (`FXR_SIGNUP_CODE`, see `fxr/infra/n8n/README.md`). `fxr-users` lets an owner or admin change a
  user between Member and Admin in Settings → Users. Each module has a README in
  `packages/modules/fxr/backend/src/`.
