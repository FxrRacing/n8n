# n8n environments (dev, staging)

`main.bicep` describes one n8n environment in its own resource group. `deploy.sh` creates or
updates it. Production (`n8n-rg`) was made by hand before this template and is not managed by it.

```mermaid
flowchart LR
    subgraph rg["n8n-&lt;env&gt;-rg"]
        app["n8n-&lt;env&gt;-app<br/>editor + webhooks"] --> pg[("fxr-n8n-&lt;env&gt;-pg<br/>Postgres")]
        worker["n8n-&lt;env&gt;-worker<br/>executions"] --> pg
        app --> redis["n8n-&lt;env&gt;-redis<br/>container, internal only"]
        worker --> redis
    end
    acr["fxrn8nacr<br/>shared registry"] -.image.-> app
    acr -.image.-> worker
```

## Use

```sh
ENVIRONMENT=staging WHAT_IF=1 fxr/infra/n8n/deploy.sh   # show the changes only
ENVIRONMENT=staging fxr/infra/n8n/deploy.sh             # create or update
QUEUE_MODE=false ENVIRONMENT=dev fxr/infra/n8n/deploy.sh  # one container, no worker or Redis
```

You must be an owner of the subscription, because the template assigns roles.

The script is safe to run again:

- **Secrets**: it makes the Postgres password, the Redis password and the n8n encryption key on
  the first run. After that it reads them back from the app. The encryption key never changes.
- **Image and modules**: after the first run they come from the running app, so the script does
  not undo a deploy from GitHub Actions. Set `IMAGE_TAG` or `ENABLED_MODULES` to override.
- **Sign-up code**: `fxr-signup` lets a person create an account with a code. Set `SIGNUP_CODE`
  (and `SIGNUP_ALLOWED_DOMAINS`, for example `fxrracing.com`) to turn it on or to change the
  code. After that the script reads both back from the app. The module must also be in
  `ENABLED_MODULES`.

A branch that builds images needs its own sign-in to Azure. Add it one time for each branch:

```sh
fxr/infra/n8n/allow-branch.sh staging
```

## What it creates

| Resource | Name | Notes |
|---|---|---|
| Container Apps environment | `n8n-<env>-env` | With its own Log Analytics workspace |
| Main app | `n8n-<env>-app` | 1 vCPU, 2 Gi, public HTTPS |
| Worker | `n8n-<env>-worker` | 1 vCPU, 2 Gi, one replica, queue mode only |
| Redis | `n8n-<env>-redis` | `redis:7.4-alpine` container, no volume, queue mode only |
| Postgres | `fxr-n8n-<env>-pg` | Burstable B1ms, same major version as production |
| Identity | `id-n8n-<env>-app` | The apps pull images with it (`AcrPull` on the registry) |

It also lets the GitHub deploy identity (`id-n8n-github-deploy`) update the apps in this
resource group, and adds its federated credential for the GitHub environment of the same name.

## Differences from production

- Redis is a container, not Azure Managed Redis. A restart drops the jobs that wait in the queue.
- The worker does not scale on queue depth.
- The apps pull images with a managed identity. Production uses the registry admin password.
- Postgres is one size smaller.

## After the first run

1. Create the GitHub environment and its variables (see `scripts/fxr/README.md`).
2. Add `https://<app address>/rest/fxr-sso/callback` as a redirect URI on the Entra app
   registration, if the environment uses `fxr-sso`.
3. Open the app address and create the owner account. The database starts empty.

Do not restore a production database into another environment with its workflows active:
schedules and triggers would then run in both places.
