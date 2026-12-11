#!/usr/bin/env bash
# FXR: create or update one n8n environment (dev, staging) from main.bicep.
#
#   ENVIRONMENT=staging fxr/infra/n8n/deploy.sh            # create or update
#   ENVIRONMENT=staging WHAT_IF=1 fxr/infra/n8n/deploy.sh  # show the changes only
#
# Requires: az CLI logged in as an owner of the subscription (the template assigns roles).
# Idempotent. The secrets are made on the first run and read back from the app after that,
# so a second run never changes the encryption key. The image and the module list also come
# from the running app, so a second run does not undo a deploy from GitHub Actions.
set -euo pipefail

ENVIRONMENT="${ENVIRONMENT:?Set ENVIRONMENT to dev or staging}"
RG="${RG:-n8n-${ENVIRONMENT}-rg}"
LOCATION="${LOCATION:-eastus}"
QUEUE_MODE="${QUEUE_MODE:-true}"
GITHUB_REPO="${GITHUB_REPO:-FxrRacing/n8n}"
# Production, used for the shared deploy identity and for first-run defaults.
PROD_RG="${PROD_RG:-n8n-rg}"
PROD_APP="${PROD_APP:-n8n-app}"
DEPLOY_IDENTITY="${DEPLOY_IDENTITY:-id-n8n-github-deploy}"
APP="n8n-${ENVIRONMENT}-app"

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
log() { printf '\n==> %s\n' "$*"; }

app_exists() { az containerapp show -g "$RG" -n "$APP" >/dev/null 2>&1; }
app_secret() { az containerapp secret show -g "$RG" -n "$APP" --secret-name "$1" --query value -o tsv 2>/dev/null || true; }
app_env() { az containerapp show -g "$2" -n "$1" --query "properties.template.containers[0].env[?name=='$3'].value | [0]" -o tsv; }
random_secret() { openssl rand -hex 32; }

log "Resource group $RG ($LOCATION)"
[[ -n "${WHAT_IF:-}" ]] && [[ "$(az group exists -n "$RG")" == "false" ]] && echo "(what-if: creating the empty resource group so the preview can run)"
az group create -n "$RG" -l "$LOCATION" --tags app=n8n owner=fxr "environment=$ENVIRONMENT" -o none

if app_exists; then
  log "Reading the current settings from $APP"
  PG_PASSWORD="$(app_secret pg-password)"
  ENCRYPTION_KEY="$(app_secret n8n-encryption-key)"
  REDIS_PASSWORD="$(app_secret redis-password)"
  SIGNUP_CODE="${SIGNUP_CODE:-$(app_secret fxr-signup-code)}"
  SIGNUP_ALLOWED_DOMAINS="${SIGNUP_ALLOWED_DOMAINS:-$(app_env "$APP" "$RG" FXR_SIGNUP_ALLOWED_DOMAINS)}"
  CURRENT_IMAGE="$(az containerapp show -g "$RG" -n "$APP" --query "properties.template.containers[0].image" -o tsv)"
  IMAGE_TAG="${IMAGE_TAG:-${CURRENT_IMAGE##*:}}"
  ENABLED_MODULES="${ENABLED_MODULES:-$(app_env "$APP" "$RG" N8N_ENABLED_MODULES)}"
  [[ -n "$PG_PASSWORD" && -n "$ENCRYPTION_KEY" ]] || { echo "Could not read the secrets of $APP. Stop: a new key would make stored credentials unreadable." >&2; exit 1; }
else
  log "First run: new secrets, image and modules from production"
  PG_PASSWORD="$(random_secret)"
  ENCRYPTION_KEY="$(random_secret)"
  PROD_IMAGE="$(az containerapp show -g "$PROD_RG" -n "$PROD_APP" --query "properties.template.containers[0].image" -o tsv)"
  IMAGE_TAG="${IMAGE_TAG:-${PROD_IMAGE##*:}}"
  ENABLED_MODULES="${ENABLED_MODULES:-$(app_env "$PROD_APP" "$PROD_RG" N8N_ENABLED_MODULES)}"
fi
REDIS_PASSWORD="${REDIS_PASSWORD:-$(random_secret)}"
echo "image tag: $IMAGE_TAG"
echo "modules:   $ENABLED_MODULES"

DEPLOY_PRINCIPAL_ID="$(az identity show -g "$PROD_RG" -n "$DEPLOY_IDENTITY" --query principalId -o tsv)"

# The secrets go through a private file, not the command line.
params="$(mktemp)"
trap 'rm -f "$params"' EXIT
chmod 600 "$params"
cat > "$params" <<JSON
{
  "\$schema": "https://schema.management.azure.com/schemas/2019-04-01/deploymentParameters.json#",
  "contentVersion": "1.0.0.0",
  "parameters": {
    "environmentName": { "value": "$ENVIRONMENT" },
    "location": { "value": "$LOCATION" },
    "imageTag": { "value": "$IMAGE_TAG" },
    "queueMode": { "value": $QUEUE_MODE },
    "enabledModules": { "value": "$ENABLED_MODULES" },
    "deployPrincipalId": { "value": "$DEPLOY_PRINCIPAL_ID" },
    "postgresPassword": { "value": "$PG_PASSWORD" },
    "encryptionKey": { "value": "$ENCRYPTION_KEY" },
    "redisPassword": { "value": "$REDIS_PASSWORD" },
    "signupCode": { "value": "${SIGNUP_CODE:-}" },
    "signupAllowedDomains": { "value": "${SIGNUP_ALLOWED_DOMAINS:-}" }
  }
}
JSON

if [[ -n "${WHAT_IF:-}" ]]; then
  log "What-if"
  az deployment group what-if -g "$RG" --template-file "$here/main.bicep" --parameters "@$params"
  exit 0
fi

log "Deploying main.bicep (Postgres takes several minutes on the first run)"
az deployment group create -g "$RG" -n "n8n-${ENVIRONMENT}" --template-file "$here/main.bicep" \
  --parameters "@$params" --query "properties.outputs" -o json

log "Federated credential for the '$ENVIRONMENT' GitHub environment"
SUBJECT="repo:${GITHUB_REPO}:environment:${ENVIRONMENT}"
if az identity federated-credential list -g "$PROD_RG" --identity-name "$DEPLOY_IDENTITY" --query "[].subject" -o tsv | grep -qx "$SUBJECT"; then
  echo "already present"
else
  az identity federated-credential create -g "$PROD_RG" --identity-name "$DEPLOY_IDENTITY" \
    --name "github-env-${ENVIRONMENT}" --issuer https://token.actions.githubusercontent.com \
    --subject "$SUBJECT" --audiences api://AzureADTokenExchange -o none
  echo "created"
fi

log "Done"
az containerapp show -g "$RG" -n "$APP" --query "{app:name, url:properties.configuration.ingress.fqdn, image:properties.template.containers[0].image}" -o json
