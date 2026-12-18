# gitops-config

GitLab: `shared/gitops-config` — one repo shared by every SandBox app.
It holds only environment values and the Argo CD setup. **No pipeline**
(no `.gitlab-ci.yml`).

```
argocd/
  project-sandbox.yaml             AppProject "sandbox"
  applicationset-sandbox.yaml      one Argo CD app per folder in environments/sandbox/
  bootstrap.sh                     one-time setup (tokens, hand-over, apply)
  project-production.yaml          AppProject "production"
  applicationset-production.yaml   one Argo CD app per folder in environments/production/
  bootstrap-production.sh          one-time production setup (namespace, secrets, apply)
  trust-repos.sh                   skip TLS checks for the GitLab repos (self-signed cert)
environments/
  sandbox/
    zion/values.yaml               image.tag set by deploy:sandbox
    springfund/values.yaml
  production/
    zion/values.yaml               image.tag + chartRevision set by deploy:production
    springfund/values.yaml
```

Promotion: deploy:sandbox → test → deploy:production (manual, same image).
Production renders the Helm chart from `chartRevision`, the commit that was
approved, so a chart change on main does not reach production by itself.

Argo CD renders each app's Helm chart (from the app repo) with the chart's own
`values.yaml` first, then the matching file here on top.

CI owns `image.tag` (and `chartRevision` in production). Everything else is safe to edit and commit directly.

## One-time setup

1. Tokens (GitLab):
   - `argocd-sandbox-read` — SandBox group deploy token, `read_repository`
   - `argocd-shared-read` — Shared group deploy token, `read_repository`
   - `ci-gitops-write` — project access token on `shared/gitops-config`,
     role Maintainer, scope `write_repository`
2. SandBox group → Settings → CI/CD → Variables:
   - `GITOPS_DEPLOY_USER` = `ci-gitops-write` (Protected)
   - `GITOPS_DEPLOY_TOKEN` = the `ci-gitops-write` token (Protected, Masked)
   - `GITOPS_REPO_PATH` = `shared/gitops-config`

   Delete the same variables from the zion and springfund projects.
3. Cluster: `bash argocd/bootstrap.sh` (asks for the two read tokens).
4. Production: `bash argocd/bootstrap-production.sh` (no new tokens).

## Onboard a new app

1. App repo `sandbox/<name>` with the chart at `app-<name>/helm-chart` and
   `APP_NAME: <name>` in `.gitlab-ci.yml`.
2. Add `environments/sandbox/<name>/values.yaml` here (and
   `environments/production/<name>/values.yaml` for production) and push.
3. Run `bash argocd/trust-repos.sh` (GitLab's certificate is self-signed).

Argo CD creates `app-<name>-sandbox` (and `app-<name>-production`) and syncs it by itself. No new tokens,
no manual sync.
