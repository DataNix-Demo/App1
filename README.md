# Springfund – SandBox Setup Package

A crowdfunding app (campaigns with goals, donations, progress) built on the SandBox
GitLab → GitOps → Argo CD template.

```
.gitlab-ci.yml            validate → sast → build → test → deploy → dast
app-springfund/            Node.js 24 + Express 5 app, Dockerfile, unit tests
  helm-chart/             Deployment, Service, Ingress, HPA, PDB, NetworkPolicy,
                          ServiceAccount, optional in-cluster Postgres (sandbox)
argocd/                   AppProject + one Application per environment
                          (multi-source: chart + gitops values)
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
            ─► deploy:production (manual, protected) copies the same tag
               into environments/production → Argo CD syncs `production`
```

Production only ever runs an image tag that sandbox already ran and DAST scanned.

## What to create in GitLab

  SandBox / springfund        ← this repo, minus the gitops-config/ folder
  SandBox / gitops-config    ← contents of gitops-config/ (shared by all apps)

## Setup order

Step 1 – Create SandBox/springfund and SandBox/gitops-config in GitLab

Step 2 – Push files
  Push everything except gitops-config/ into SandBox/springfund
  Push the contents of gitops-config/ into SandBox/gitops-config

Step 3 – Create deploy token
  SandBox/gitops-config → Settings → Repository → Deploy tokens
  Name: sandbox-ci-writer
  Scopes: read_repository + write_repository

Step 4 – Add CI/CD variables to SandBox/springfund
  Settings → CI/CD → Variables:
  GITOPS_DEPLOY_USER  = sandbox-ci-writer        Protected: YES  Masked: NO
  GITOPS_DEPLOY_TOKEN = (token from step 3)      Protected: YES  Masked: YES
  GITOPS_REPO_PATH    = sandbox/gitops-config    Protected: NO   Masked: NO

Step 5 – Protect main branch and the production environment
  SandBox/springfund → Settings → Repository → Protected branches
  main → Allowed to push: No one → Allowed to merge: Maintainers
  SandBox/springfund → Settings → CI/CD → Protected environments
  production → Allowed to deploy: Maintainers → Required approvals: 1+
  SandBox/gitops-config → protect main the same way (CI pushes with the deploy token)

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

Step 8 – Create the database secrets (new for this app)
  The chart never stores passwords in Git; it reads this Secret in each namespace.
  Sandbox (in-cluster Postgres is created from these values):
  kubectl create secret generic springfund-db -n sandbox \
    --from-literal=username=springfund \
    --from-literal=password="$(openssl rand -base64 24)" \
    --from-literal=database=springfund
  Production (credentials of your managed DB, e.g. RDS):
  kubectl create namespace production
  kubectl create secret generic springfund-db -n production \
    --from-literal=username=<db-user> --from-literal=password=<db-password> \
    --from-literal=database=springfund
  Also create gitlab-registry-secret in `production` as in Step 7.
  For a fully GitOps setup, manage both with External Secrets or Sealed Secrets.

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
  argocd repo add https://dnixxgitlab.dnixx.comm/sandbox/springfund.git \
    --username <user> --password <read_repository-token> --insecure-skip-server-verification

Step 11 – Apply ArgoCD manifests
  kubectl apply -f argocd/project.yaml -n argocd
  kubectl apply -f argocd/argocd-app-sandbox.yaml -n argocd
  Then in ArgoCD UI → springfund-sandbox → Sync (first time only)

Step 12 – Production (when ready)
  Edit gitops-config/environments/production/springfund/values.yaml: every line
  marked ← UPDATE (host, cert issuer, database.host, ingress namespace).
  The chart refuses to render production without database.host.
  Cluster needs: cert-manager (or another TLS source), metrics-server (HPA),
  and a CNI that enforces NetworkPolicy.
  kubectl apply -f argocd/argocd-app-production.yaml -n argocd

App URLs: http://springfund.sandbox.dnixx.comm, https://springfund.dnixx.comm

## Configuration

Environment values live in `gitops-config/environments/<sandbox|production>/springfund/values.yaml`.
CI owns `image.tag`; edit everything else directly (production through a merge request).

| Value | Default | Notes |
| --- | --- | --- |
| `postgresql.enabled` | `true` | Single in-cluster Postgres, no backups. Use for sandbox only. |
| `database.host` | `""` | Set to a managed DB (e.g. RDS) and disable `postgresql` for production. |
| `database.existingSecret` | `springfund-db` | Keys: `username`, `password`, `database`. |
| `database.sslmode` | `""` | Set `require` (or `verify-full`) for a managed DB. Production uses `require`. |
| `autoscaling.enabled` | `false` | Turns on an HPA and stops pinning `replicaCount`. On in production (2–6). |
| `podDisruptionBudget.enabled` | `false` | Keeps one pod up during drains. On in production. |
| `topologySpreadConstraints` | `[]` | Production spreads pods across zones and nodes. |
| `networkPolicy.enabled` | `false` | App accepts traffic only from the ingress namespace; Postgres only from the app. |
| `ingress.annotations` | `{}` | Production sets TLS via cert-manager, HTTPS redirect and an edge rate limit. |

## Run locally

  docker compose up --build        → http://localhost:8080
  cd app-springfund && npm ci && npm test

## API

| Method | Path | Body |
| --- | --- | --- |
| GET | `/api/campaigns` | |
| POST | `/api/campaigns` | `{ title, organizer, goal, description? }` |
| GET | `/api/campaigns/:id` | campaign + recent donations |
| POST | `/api/campaigns/:id/donations` | `{ amount, donorName?, message? }` |
| GET | `/health`, `/ready` | liveness / readiness (DB check) |

## Production readiness

In place:
- Immutable image tags (commit SHA), promoted sandbox → production, never rebuilt
- SAST, secret detection, hadolint, helm lint + render of both environments,
  unit tests, Trivy (fails on CRITICAL), ZAP DAST before production
- Non-root, read-only root filesystem, all capabilities dropped, seccomp,
  no service-account token mounted
- Startup/readiness/liveness probes, preStop drain, zero-downtime rolling updates
- HPA, PDB and zone/node spreading in production; NetworkPolicy
- TLS + HSTS, CSP and other security headers, edge rate limit
- No secrets in Git; production uses a managed DB over TLS
- Argo CD AppProject limits the apps to their repos, namespaces and resource kinds

Still yours to decide before going live:
- **Payments.** Donations are recorded as pledges only. Integrate a payment provider
  (for example Stripe Checkout) and update `raised_cents` from its webhook.
- **Auth.** Anyone can create campaigns; add organizer accounts and moderation.
- **Shared infrastructure** (comes from the template, affects every app): the runner
  is privileged and skips TLS verification, and CI uses `GIT_SSL_NO_VERIFY` and
  kaniko `--skip-tls-verify` against an insecure registry. Install the GitLab CA
  (`certsSecretName`) and remove these. `hadolint:latest`, `trivy:latest` and
  `zaproxy:stable` are unpinned.
- **Observability.** Logs go to stdout only; add metrics, alerting and log shipping.
- **Database.** Backups, point-in-time recovery and schema migrations beyond
  `CREATE TABLE IF NOT EXISTS` (e.g. node-pg-migrate) as the schema changes.

## Adding a second app

Copy `app-springfund/`, rename it, update `APP_NAME`/`APP_DIR`, the environment
names/URLs and `resource_group`s in `.gitlab-ci.yml`, add
`gitops-config/environments/{sandbox,production}/<app>/values.yaml`, and copy the
`argocd/` manifests with the names and paths changed.
