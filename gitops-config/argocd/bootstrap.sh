#!/usr/bin/env bash
# argocd/bootstrap.sh
# One-time Argo CD setup for every SandBox app. Safe to run again.
# Run from the root of the gitops-config clone:  bash argocd/bootstrap.sh
#
# It does:
#   1. Saves the two GitLab group deploy tokens as Argo CD credential templates
#      (creds-sandbox -> sandbox/*, creds-shared -> shared/*). Tokens are typed
#      at a hidden prompt, never stored in a file or in shell history.
#      Press Enter at a token prompt to keep the one already saved.
#   2. Deletes old per-repo secrets that hold a username/token (they would
#      override the templates). The TLS-skip secrets from step 3 are kept.
#   3. Runs trust-repos.sh: skip TLS verification for the GitLab repos.
#   4. Hands the existing apps over to the ApplicationSet without touching
#      the running pods (finalizer removed before delete).
#   5. Creates the springfund-db secret if it does not exist yet.
#   6. Applies the AppProject and the ApplicationSet.
set -euo pipefail

NS_ARGO=argocd
NS_APP=sandbox
GITLAB=https://dnixxgitlab.dnixx.comm

[ -f argocd/applicationset-sandbox.yaml ] || { echo "Run this from the gitops-config folder."; exit 1; }
kubectl get ns "$NS_ARGO" >/dev/null

# ---- 1. Credential templates -------------------------------------------------
save_creds() {  # name  url-prefix  username
  local name=$1 url=$2 user=$3 token
  read -rsp "Token for $user ($url) [Enter = keep current]: " token; echo
  if [ -z "$token" ]; then echo "Kept $name"; return; fi
  kubectl apply -f - <<YAML
apiVersion: v1
kind: Secret
metadata:
  name: $name
  namespace: $NS_ARGO
  labels:
    argocd.argoproj.io/secret-type: repo-creds
stringData:
  type: git
  url: $url
  username: $user
  password: $token
YAML
  unset token
}

read -rp "SandBox group deploy token username [argocd-sandbox-read]: " U1; U1=${U1:-argocd-sandbox-read}
save_creds creds-sandbox "$GITLAB/sandbox/" "$U1"
read -rp "Shared group deploy token username [argocd-shared-read]: " U2; U2=${U2:-argocd-shared-read}
save_creds creds-shared "$GITLAB/shared/" "$U2"

# ---- 2. Remove old per-repo secrets that carry credentials -------------------
for s in $(kubectl get secret -n "$NS_ARGO" -l argocd.argoproj.io/secret-type=repository -o name); do
  url=$(kubectl get -n "$NS_ARGO" "$s" -o jsonpath='{.data.url}' | base64 -d)
  pw=$(kubectl get -n "$NS_ARGO" "$s" -o jsonpath='{.data.password}')
  case "$url" in
    "$GITLAB"/sandbox/*|"$GITLAB"/shared/*)
      if [ -n "$pw" ]; then echo "Deleting $s ($url)"; kubectl delete -n "$NS_ARGO" "$s"; fi ;;
  esac
done

# ---- 3. Skip TLS verification (self-signed GitLab certificate) --------------
bash argocd/trust-repos.sh

# ---- 4. Hand existing apps over (pods keep running) --------------------------
for app in app-zion-sandbox app-springfund-sandbox springfund-sandbox zion-sandbox; do
  if kubectl get application "$app" -n "$NS_ARGO" >/dev/null 2>&1; then
    owner=$(kubectl get application "$app" -n "$NS_ARGO" -o jsonpath='{.metadata.ownerReferences[0].kind}')
    [ "$owner" = "ApplicationSet" ] && continue
    echo "Handing over $app"
    kubectl patch application "$app" -n "$NS_ARGO" --type json \
      -p '[{"op":"remove","path":"/metadata/finalizers"}]' 2>/dev/null || true
    kubectl delete application "$app" -n "$NS_ARGO" --wait=true
  fi
done

# ---- 5. springfund database secret -------------------------------------------
kubectl get ns "$NS_APP" >/dev/null 2>&1 || kubectl create ns "$NS_APP"
if ! kubectl get secret springfund-db -n "$NS_APP" >/dev/null 2>&1; then
  echo "Creating springfund-db secret (random password)"
  kubectl create secret generic springfund-db -n "$NS_APP" \
    --from-literal=username=springfund \
    --from-literal=database=springfund \
    --from-literal=password="$(openssl rand -hex 24)"
fi

# ---- 6. Project + ApplicationSet ---------------------------------------------
kubectl apply -f argocd/project-sandbox.yaml
kubectl apply -f argocd/applicationset-sandbox.yaml
kubectl rollout restart deploy/argocd-repo-server deploy/argocd-applicationset-controller -n "$NS_ARGO"

echo
echo "Done. Check in ~1 minute:"
echo "  kubectl get applicationsets,applications -n $NS_ARGO"
echo "  kubectl get pods -n $NS_APP"
