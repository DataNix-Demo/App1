# Springfund

A crowdfunding web app: people sign up, start campaigns, and pledge to the
causes they care about. Built on the SandBox GitLab → GitOps → Argo CD setup.

## Features (v0.2)

- **Accounts:** sign up, log in, log out. Passwords are hashed with scrypt.
  Sessions use an HttpOnly cookie, and the database stores only a hash of the
  session token.
- **Campaigns:** create, edit, delete (organizer only), with categories,
  search and sorting (newest, most raised, closest to goal).
- **Pledges:** logged-in users pledge with an optional message, or
  anonymously. Progress bars and a supporters list update immediately.
- **Dashboard:** your campaigns, your pledges, and totals.
- **Security:** strict CSP (no inline scripts), CSRF guard (same-origin + JSON
  only), login rate limit (10 per 15 min per IP), equal-time login answers,
  parameterised SQL, and all user text rendered as text, never as HTML.

Pledges are recorded only, and no money moves. To take real payments, add a
provider (for example Stripe Checkout + webhook) and update `raised_cents` from
its confirmation.

```
.gitlab-ci.yml            validate → sast → build → test → deploy → dast
app-springfund/
  src/                    Express 5 API (auth, campaigns, dashboard)
  public/                 Front end: index.html, styles.css, app.js (no build step)
  test/                   Unit tests + end-to-end API test (needs PostgreSQL)
  helm-chart/             Deployment, Service, Ingress, Postgres, optional HPA/PDB/NetworkPolicy
dast/zap-rules.txt        ZAP rules (IGNORE / WARN / FAIL per rule id)
runner/                   GitLab runner Helm values (token supplied at install)
docker-compose.yml        Local development (app + Postgres)
```

Environment values and the Argo CD setup live in the shared
`shared/gitops-config` repo, not here.

## API

| Method | Path | Who |
|---|---|---|
| POST | `/api/auth/signup` `{name,email,password}` | anyone |
| POST | `/api/auth/login` `{email,password}` | anyone |
| POST | `/api/auth/logout` | anyone |
| GET | `/api/auth/me` | anyone (null when logged out) |
| GET | `/api/campaigns?q=&category=&sort=new\|popular\|close` | anyone |
| GET | `/api/campaigns/stats`, `/api/campaigns/categories` | anyone |
| GET | `/api/campaigns/:id` | anyone |
| POST | `/api/campaigns` `{title,description,category,goal}` | logged in |
| PATCH / DELETE | `/api/campaigns/:id` | organizer |
| POST | `/api/campaigns/:id/donations` `{amount,message,anonymous}` | logged in |
| GET | `/api/me/dashboard` | logged in |
| GET | `/health`, `/ready` | probes |

The database schema is created and upgraded automatically at startup
(`src/db.js`). It is safe to run against a database from v0.1: existing
campaigns are kept, with category `Other` and no organizer account.

## Local development

```bash
docker compose up --build
```
Open http://localhost:8080.

Run the tests (the end-to-end test runs only when `PGHOST` is set):
```bash
cd app-springfund && npm ci && npm test
```
```bash
PGHOST=localhost PGUSER=springfund PGPASSWORD=springfund-local PGDATABASE=springfund npm test
```

## How a change reaches the cluster

```
push to main ─► hadolint, helm lint/render, SAST, secret scan
            ─► kaniko build <short-sha> ─► npm test, image check, trivy
            ─► deploy:sandbox (manual)    writes image.tag to gitops-config
            ─► Argo CD syncs namespace sandbox
            ─► dast:scan (manual)         ZAP against the live URL
            ─► deploy:production (manual) same image + pinned chart → namespace production
```

## One-time setup (already done for sandbox)

- GitLab project `sandbox/springfund`, Auto DevOps **off**, `main` protected.
- CI variables come from the SandBox group: `GITOPS_DEPLOY_USER`,
  `GITOPS_DEPLOY_TOKEN`, `GITOPS_REPO_PATH=shared/gitops-config`.
- Database secret per namespace (created by gitops-config's bootstrap scripts):
  ```bash
  kubectl create secret generic springfund-db -n sandbox \
    --from-literal=username=springfund --from-literal=database=springfund \
    --from-literal=password="$(openssl rand -hex 24)"
  ```
- Argo CD picks the app up from `shared/gitops-config/environments/<env>/springfund/values.yaml`.
- Runner (once per cluster): install with `--set runnerToken=...`. Never put
  the token in `runner/runner-values.yaml`.

## Ideas for next versions

- Email verification and password reset (needs an SMTP service)
- Campaign images (upload to MinIO, already on the cluster)
- Real payments (Stripe), campaign end dates, updates/comments from organizers
- Admin role to moderate campaigns
