# Crowdfund – SandBox Setup Package

A crowdfunding app (campaigns with goals, donations, progress) built on the SandBox
GitLab → GitOps → Argo CD template.

```
.gitlab-ci.yml            validate → sast → build → test → deploy → dast
app-crowdfund/            Node.js 24 + Express 5 app, Dockerfile, unit tests
  helm-chart/             Deployment, Service, Ingress, HPA, optional Postgres
argocd/                   Argo CD Application (multi-source: chart + gitops values)
runner/                   GitLab runner Helm values (token supplied at install)
gitops-config/            Contents for the shared SandBox/gitops-config repo
docker-compose.yml        Local development
```

## How a change reaches the cluster

```
push to main ─► lint, SAST, secret scan ─► kaniko build <short-sha> ─► unit tests + trivy
            ─► deploy:sandbox (manual) writes image.tag into gitops-config
            ─► Argo CD sees the commit and syncs namespace `sandbox`
            ─► dast:scan (manual) runs ZAP against the live URL
```

## What to create in GitLab

  SandBox / crowdfund        ← this repo, minus the gitops-config/ folder
  SandBox / gitops-config    ← contents of gitops-config/ (shared by all apps)

## Setup order

Step 1 – Create SandBox/crowdfund and SandBox/gitops-config in GitLab

Step 2 – Push files
  Push everything except gitops-config/ into SandBox/crowdfund
  Push the contents of gitops-config/ into SandBox/gitops-config

Step 3 – Create deploy token
  SandBox/gitops-config → Settings → Repository → Deploy tokens
  Name: sandbox-ci-writer
  Scopes: read_repository + write_repository

Step 4 – Add CI/CD variables to SandBox/crowdfund
  Settings → CI/CD → Variables:
  GITOPS_DEPLOY_USER  = sandbox-ci-writer        Protected: YES  Masked: NO
  GITOPS_DEPLOY_TOKEN = (token from step 3)      Protected: YES  Masked: YES
  GITOPS_REPO_PATH    = sandbox/gitops-config    Protected: NO   Masked: NO

Step 5 – Protect main branch
  SandBox/crowdfund → Settings → Repository → Protected branches
  main → Allowed to push: No one → Allowed to merge: Maintainers

Step 6 – Install GitLab runner (once – shared with Production)
  Edit runner/runner-values.yaml → set gitlabUrl. Do not put the token in the file.
  kubectl create namespace gitlab-runner
  helm install gitlab-runner gitlab/gitlab-runner -n gitlab-runner \
    -f runner/runner-values.yaml --set runnerToken="$GITLAB_RUNNER_TOKEN"

Step 7 – Create registry pull secret
  kubectl create namespace sandbox
  kubectl create secret docker-registry gitlab-registry-secret \
    --docker-server=registry.dnixx.comm:5050 \
    --docker-username=<your-username> \
    --docker-password=<personal-access-token-read_registry> \
    -n sandbox

Step 8 – Create the database secret (new for this app)
  The chart never stores passwords in Git; it reads this Secret:
  kubectl create secret generic crowdfund-db -n sandbox \
    --from-literal=username=crowdfund \
    --from-literal=password="$(openssl rand -base64 24)" \
    --from-literal=database=crowdfund

Step 9 – Install ArgoCD (once – shared with Production)
  kubectl create namespace argocd
  kubectl apply -n argocd -f https://raw.githubusercontent.com/argoproj/argo-cd/stable/manifests/install.yaml
  kubectl wait --for=condition=Ready pods --all -n argocd --timeout=180s
  kubectl get secret argocd-initial-admin-secret -n argocd -o jsonpath="{.data.password}" | base64 -d && echo
  kubectl port-forward svc/argocd-server -n argocd 8080:443

Step 10 – Connect both repos to ArgoCD
  argocd login <argocd-url> --username admin --insecure
  argocd repo add https://dnixxgitlab.dnixx.comm/sandbox/gitops-config.git \
    --username sandbox-ci-writer --password <token-from-step-3> --insecure-skip-server-verification
  argocd repo add https://dnixxgitlab.dnixx.comm/sandbox/crowdfund.git \
    --username <user> --password <read_repository-token> --insecure-skip-server-verification

Step 11 – Apply ArgoCD manifest
  kubectl apply -f argocd/argocd-app-sandbox.yaml -n argocd
  Then in ArgoCD UI → crowdfund-sandbox → Sync (first time only)

App URL: http://crowdfund.sandbox.dnixx.comm

## Configuration

Environment values live in `gitops-config/environments/sandbox/crowdfund/values.yaml`.
CI owns `image.tag`; edit everything else directly.

| Value | Default | Notes |
| --- | --- | --- |
| `postgresql.enabled` | `true` | Single in-cluster Postgres, no backups. Use for sandbox only. |
| `database.host` | `""` | Set to a managed DB (e.g. RDS) and disable `postgresql` for production. |
| `database.existingSecret` | `crowdfund-db` | Keys: `username`, `password`, `database`. |
| `autoscaling.enabled` | `false` | Turns on an HPA and stops pinning `replicaCount`. |

## Run locally

  docker compose up --build        → http://localhost:8080
  cd app-crowdfund && npm ci && npm test

## API

| Method | Path | Body |
| --- | --- | --- |
| GET | `/api/campaigns` | |
| POST | `/api/campaigns` | `{ title, organizer, goal, description? }` |
| GET | `/api/campaigns/:id` | campaign + recent donations |
| POST | `/api/campaigns/:id/donations` | `{ amount, donorName?, message? }` |
| GET | `/health`, `/ready` | liveness / readiness (DB check) |

## Before taking real money

Donations are recorded as pledges only. Integrate a payment provider (for example Stripe
Checkout) and update `raised_cents` from its webhook confirmation, add organizer
authentication and rate limiting, and move to a managed, backed-up Postgres.

## Adding a second app

Copy `app-crowdfund/`, rename it, update `APP_NAME`/`APP_DIR` in `.gitlab-ci.yml`, add
`gitops-config/environments/sandbox/<app>/values.yaml`, and copy
`argocd/argocd-app-sandbox.yaml` with the names and paths changed.
