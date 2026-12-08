#!/usr/bin/env bash
# FXR: let GitHub Actions runs on one branch sign in to Azure as the deploy identity.
# The build job needs this to push the image. Run it one time for each branch that builds.
#
#   fxr/infra/n8n/allow-branch.sh staging
#
# Requires: az CLI logged in with rights on the deploy identity. Safe to run again.
set -euo pipefail

BRANCH="${1:?Give the branch name, for example: staging}"
GITHUB_REPO="${GITHUB_REPO:-FxrRacing/n8n}"
IDENTITY_RG="${IDENTITY_RG:-n8n-rg}"
DEPLOY_IDENTITY="${DEPLOY_IDENTITY:-id-n8n-github-deploy}"
SUBJECT="repo:${GITHUB_REPO}:ref:refs/heads/${BRANCH}"

if az identity federated-credential list -g "$IDENTITY_RG" --identity-name "$DEPLOY_IDENTITY" \
  --query "[].subject" -o tsv | grep -qx "$SUBJECT"; then
  echo "already present: $SUBJECT"
  exit 0
fi

az identity federated-credential create -g "$IDENTITY_RG" --identity-name "$DEPLOY_IDENTITY" \
  --name "github-branch-${BRANCH//\//-}" \
  --issuer https://token.actions.githubusercontent.com \
  --subject "$SUBJECT" --audiences api://AzureADTokenExchange -o none
echo "created: $SUBJECT"
