# Crowdfund — crowdfunding app template

A minimal crowdfunding app (campaigns with goals, donations, progress), packaged for
Kubernetes and deployed by **Argo CD** using GitOps.

```
app/                 Node.js 22 + Express 5 API and static frontend, Postgres storage
k8s/base/            Deployment, Service, HPA, Ingress, ConfigMap, Postgres StatefulSet
k8s/overlays/dev     namespace crowdfund-dev, 1–2 replicas, generated dev DB secret
k8s/overlays/prod    namespace crowdfund, 3–10 replicas, TLS, external DB secret
argocd/              AppProject, dev + prod Applications, app-of-apps root
.github/workflows/   CI: test, render manifests, build & push image, bump dev tag
docker-compose.yml   Local development
```

## How deployment flows

```
push to main ─► CI tests ─► image ghcr.io/datanix-demo/app1:<sha>
                         └► CI commits new tag to k8s/overlays/dev ─► Argo CD auto-syncs dev
promote: set the same <sha> in k8s/overlays/prod, merge ─► sync crowdfund-prod in Argo CD
```

## Run locally

```bash
docker compose up --build
```

Open http://localhost:8080. Unit tests: `cd app && npm ci && npm test`.

## Deploy to a cluster with Argo CD

Prerequisites: a cluster with Argo CD in the `argocd` namespace and an NGINX ingress
controller (or change `ingressClassName` in `k8s/base/app.yaml`).

1. **Replace placeholders.** Set your hostnames in `k8s/overlays/*/kustomization.yaml`
   (`*.example.com`). If you fork the repo, update `repoURL` in `argocd/` and the image
   name in `k8s/` and `.github/workflows/ci.yaml`.
2. **Let the cluster pull the image.** GHCR packages start private. Either make the
   `app1` package public (GitHub → Packages → Settings), or create a pull secret in each
   namespace and add `imagePullSecrets` to the Deployment.
3. **Give Argo CD repo access** if the repo is private:
   ```bash
   argocd repo add https://github.com/DataNix-Demo/App1.git --username <user> --password <github-token>
   ```
4. **Create the production secret** (dev generates its own):
   ```bash
   kubectl create namespace crowdfund
   kubectl -n crowdfund create secret generic crowdfund-db \
     --from-literal=username=crowdfund \
     --from-literal=password="$(openssl rand -base64 24)" \
     --from-literal=database=crowdfund
   ```
   For real use, manage this with Sealed Secrets or External Secrets instead.
5. **Bootstrap Argo CD** (app-of-apps):
   ```bash
   kubectl apply -n argocd -f argocd/root-app.yaml
   ```
   Dev syncs automatically. Prod is manual:
   ```bash
   argocd app sync crowdfund-prod
   ```

The Argo CD Applications track the `main` branch. CI builds and bumps the image only on
pushes to `main`.

## Before taking real money

Donations are recorded as pledges only. To accept payments, integrate a provider (for
example Stripe Checkout), and update `raised_cents` from its webhook confirmation rather
than from the donate endpoint. Also add authentication for campaign organizers, rate
limiting, and a managed/backed-up Postgres (the in-cluster StatefulSet is a single
instance with no backups).

## API

| Method | Path | Body |
| --- | --- | --- |
| GET | `/api/campaigns` | |
| POST | `/api/campaigns` | `{ title, organizer, goal, description? }` |
| GET | `/api/campaigns/:id` | returns campaign + recent donations |
| POST | `/api/campaigns/:id/donations` | `{ amount, donorName?, message? }` |
| GET | `/healthz`, `/readyz` | liveness / readiness (DB check) |
