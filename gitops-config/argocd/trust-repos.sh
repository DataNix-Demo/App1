#!/usr/bin/env bash
# argocd/trust-repos.sh
# Tells Argo CD to skip TLS certificate checks for the GitLab repos it reads
# (GitLab uses a self-signed certificate). Safe to run again.
# Run from the root of the gitops-config clone:  bash argocd/trust-repos.sh
#
# Creates one secret per repo, holding only the URL and insecure=true.
# No username or token: those still come from creds-sandbox / creds-shared.
#
# Covers shared/gitops-config plus sandbox/<name> for every app folder in
# environments/sandbox/ and environments/production/. Run it again after
# onboarding a new app.
set -euo pipefail

NS_ARGO=argocd
GITLAB=https://dnixxgitlab.dnixx.comm

[ -d environments ] || { echo "Run this from the gitops-config folder."; exit 1; }

repos="shared/gitops-config"
for d in environments/*/*/; do
  repos="$repos sandbox/$(basename "$d")"
done
repos=$(echo "$repos" | tr ' ' '\n' | sort -u)

for r in $repos; do
  name="repo-insecure-$(echo "$r" | tr '/' '-')"
  kubectl apply -f - <<YAML
apiVersion: v1
kind: Secret
metadata:
  name: $name
  namespace: $NS_ARGO
  labels:
    argocd.argoproj.io/secret-type: repository
stringData:
  type: git
  url: $GITLAB/$r.git
  insecure: "true"
YAML
done
