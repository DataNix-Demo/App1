#!/usr/bin/env bash
# argocd/bootstrap-production.sh
# One-time Argo CD setup for production. Safe to run again.
# Run after bootstrap.sh (sandbox), from the root of the gitops-config clone:
#   bash argocd/bootstrap-production.sh
#
# It does:
#   1. Creates the `production` namespace.
#   2. Copies the registry pull secret (gitlab-registry-secret) from sandbox.
#   3. Creates the springfund-db secret in production (own random password,
#      never the sandbox one) if it does not exist yet.
#   4. Runs trust-repos.sh (skip TLS checks for the GitLab repos).
#   5. Applies the production AppProject and ApplicationSet.
# The GitLab tokens (creds-sandbox, creds-shared) are shared with sandbox.
set -euo pipefail

NS_ARGO=argocd
NS_APP=production

[ -f argocd/applicationset-production.yaml ] || { echo "Run this from the gitops-config folder."; exit 1; }
kubectl get secret creds-sandbox creds-shared -n "$NS_ARGO" >/dev/null || { echo "Run argocd/bootstrap.sh first."; exit 1; }

# ---- 1. Namespace -------------------------------------------------------------
kubectl get ns "$NS_APP" >/dev/null 2>&1 || kubectl create ns "$NS_APP"

# ---- 2. Registry pull secret --------------------------------------------------
if ! kubectl get secret gitlab-registry-secret -n "$NS_APP" >/dev/null 2>&1; then
  echo "Copying gitlab-registry-secret from sandbox"
  tmp=$(mktemp)
  kubectl get secret gitlab-registry-secret -n sandbox -o go-template='{{index .data ".dockerconfigjson"}}' | base64 -d > "$tmp"
  kubectl create secret generic gitlab-registry-secret -n "$NS_APP" \
    --type=kubernetes.io/dockerconfigjson --from-file=.dockerconfigjson="$tmp"
  rm -f "$tmp"
fi

# ---- 3. springfund database secret -------------------------------------------
if ! kubectl get secret springfund-db -n "$NS_APP" >/dev/null 2>&1; then
  echo "Creating springfund-db secret in $NS_APP (random password)"
  kubectl create secret generic springfund-db -n "$NS_APP" \
    --from-literal=username=springfund \
    --from-literal=database=springfund \
    --from-literal=password="$(openssl rand -hex 24)"
fi

# ---- 4. Skip TLS verification -------------------------------------------------
bash argocd/trust-repos.sh

# ---- 5. Project + ApplicationSet ---------------------------------------------
kubectl apply -f argocd/project-production.yaml
kubectl apply -f argocd/applicationset-production.yaml

echo
echo "Done. Check in ~1 minute:"
echo "  kubectl get applications -n $NS_ARGO"
echo "  kubectl get pods -n $NS_APP"
