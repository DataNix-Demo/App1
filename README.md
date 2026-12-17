# Springfund – SandBox Setup Package

A crowdfunding app (campaigns with goals, donations, progress) built on the SandBox
GitLab → GitOps → Argo CD template. Everything here targets the **sandbox**
environment only.

```
.gitlab-ci.yml            validate → sast → build → test → deploy → dast
app-springfund/           Node.js 24 + Express 5 app, Dockerfile, unit tests
  helm-chart/             Deployment, Service, Ingress, ServiceAccount,
                          in-cluster Postgres; HPA, PDB and NetworkPolicy
                          templates are included but switched off
argocd/                   AppProject + sandbox Application
                          (multi-source: chart + gitops values)
runner/                   GitLab runner Helm values (token supplied at install)
gitops-config/            Contents for the shared SandBox/gitops-config repo
docker-compose.yml        Local development only (app + Postgres on your laptop)
```

## How a change reaches the cluster

```
push to main ─► hadolint, helm lint/render, SAST, secret scan
            ─► kaniko build <short-sha> ─► npm test, image check, trivy
            ─► deploy:sandbox (manual) writes image.tag into gitops-config
            ─► Argo CD sees the commit and syncs namespace `sandbox`
            ─► dast:scan (manual) runs ZAP against the live URL
```

## What to create in GitLab

  SandBox / springfund        ← this repo, minus the gitops-config/ folder
  SandBox / gitops-config     ← contents of gitops-config/ (shared by all apps)

## Setup order

Step 1 – Create SandBox/springfund in GitLab (gitops-config already exists if zion is set up)

Step 2 – Push files
  Push everything except gitops-config/ into SandBox/springfund
  Copy gitops-config/environments/sandbox/springfund/ into SandBox/gitops-config and push
  Do not enable Auto DevOps on SandBox/springfund: it replaces this pipeline.

Step 3 – Deploy token (skip if zion already has one)
  SandBox/gitops-config → Settings → Repository → Deploy tokens
  Name: sandbox-ci-writer
  Scopes: read_repository + write_repository

Step 4 – Add CI/CD variables to SandBox/springfund
  Settings → CI/CD → Variables:
  GITOPS_DEPLOY_USER  = sandbox-ci-writer        Protected: YES  Masked: NO
  GITOPS_DEPLOY_TOKEN = (token from step 3)      Protected: YES  Masked: YES
  GITOPS_REPO_PATH    = sandbox/gitops-config    Protected: NO   Masked: NO

Step 5 – Protect main branch
  SandBox/springfund → Settings → Repository → Protected branches
  main → Allowed to push: No one → Allowed to merge: Maintainers

Step 6 – GitLab runner (once – skip if already installed for zion)
  Edit runner/runner-values.yaml → set gitlabUrl. Do not put the token in the file.
  kubectl create namespace gitlab-runner
  helm install gitlab-runner gitlab/gitlab-runner -n gitlab-runner \
    -f runner/runner-values.yaml --set runnerToken="$GITLAB_RUNNER_TOKEN"

Step 7 – Registry pull secret (skip if it already exists in `sandbox`)
  kubectl create namespace sandbox
  kubectl create secret docker-registry gitlab-registry-secret \
    --docker-server=registry.dnixx.comm:5050 \
    --docker-username=<your-username> \
    --docker-password=<personal-access-token-read_registry> \
    -n sandbox

Step 8 – Database secret (new for this app)
  The chart never stores passwords in Git. It reads this Secret, and the
  in-cluster Postgres is created from the same values:
  kubectl create secret generic springfund-db -n sandbox \
    --from-literal=username=springfund \
    --from-literal=password="$(openssl rand -base64 24)" \
    --from-literal=database=springfund

Step 9 – ArgoCD (once – skip if already installed for zion)
  kubectl create namespace argocd
  kubectl apply -n argocd -f https://raw.githubusercontent.com/argoproj/argo-cd/stable/manifests/install.yaml
  kubectl wait --for=condition=Ready pods --all -n argocd --timeout=180s
  kubectl get secret argocd-initial-admin-secret -n argocd -o jsonpath="{.data.password}" | base64 -d && echo
  kubectl port-forward svc/argocd-server -n argocd 8080:443

Step 10 – Connect the repos to ArgoCD
  gitops-config is already connected if zion is set up. Add the app repo:
  argocd login <argocd-url> --username admin --insecure
  argocd repo add https://dnixxgitlab.dnixx.comm/sandbox/springfund.git \
    --username <user> --password <read_repository-token> --insecure-skip-server-verification

Step 11 – Apply ArgoCD manifests
  kubectl apply -f argocd/project.yaml -n argocd
  kubectl apply -f argocd/argocd-app-sandbox.yaml -n argocd
  Then in ArgoCD UI → springfund-sandbox → Sync (first time only)

Step 12 – Run the pipeline
  Push to main (or Run pipeline on main), then click deploy:sandbox.

App URL: http://springfund.sandbox.dnixx.comm

## Configuration

Environment values live in `gitops-config/environments/sandbox/springfund/values.yaml`.
CI owns `image.tag`; edit everything else directly.

| Value | Sandbox | Notes |
| --- | --- | --- |
| `postgresql.enabled` | `true` | Single in-cluster Postgres (5Gi PVC), no backups. |
| `database.existingSecret` | `springfund-db` | Keys: `username`, `password`, `database`. |
| `database.host` | `""` | Empty = use the in-cluster Postgres. |
| `autoscaling.enabled` | `false` | Turns on an HPA and stops pinning `replicaCount`. |
| `podDisruptionBudget.enabled` | `false` | Only useful with 2+ replicas. |
| `networkPolicy.enabled` | `false` | Needs a CNI that enforces NetworkPolicy. |
| `ingress.annotations` | `{}` | Extra nginx ingress annotations. |

## Run locally

  docker compose up --build        → http://localhost:8080
  cd app-springfund && npm ci && npm test

docker-compose.yml is only for your laptop: it starts the app and a Postgres
together. The pipeline, Argo CD and Kubernetes do not use it.

## API

| Method | Path | Body |
| --- | --- | --- |
| GET | `/api/campaigns` | |
| POST | `/api/campaigns` | `{ title, organizer, goal, description? }` |
| GET | `/api/campaigns/:id` | campaign + recent donations |
| POST | `/api/campaigns/:id/donations` | `{ amount, donorName?, message? }` |
| GET | `/health`, `/ready` | liveness / readiness (DB check) |

Donations are recorded as pledges only; no payment provider is connected.

## Adding a second app

Copy `app-springfund/`, rename it, update `APP_NAME`/`APP_DIR`, the environment
name/URL and `resource_group` in `.gitlab-ci.yml`, add
`gitops-config/environments/sandbox/<app>/values.yaml`, and copy the `argocd/`
manifests with the names and paths changed.
