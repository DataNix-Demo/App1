# gitops-config

Shared deployment settings for every app in the SandBox GitLab group, and the
Argo CD setup that deploys them.

```
argocd/
  project-sandbox.yaml          one Argo CD project for all SandBox apps
  applicationset-sandbox.yaml   one Argo CD app per folder in environments/sandbox/
environments/
  sandbox/
    zion/values.yaml            image.tag is set by each app's deploy:sandbox job
    springfund/values.yaml
```

## How it works

Argo CD watches `environments/sandbox/`. Every folder there becomes an Argo CD
app called `app-<name>-sandbox`, built from the Helm chart in
`sandbox/<name>` (`app-<name>/helm-chart`) plus the folder's `values.yaml`.
Apps sync automatically; you never click Sync.

CI owns `image.tag`. Everything else in a values file is safe to edit and commit.

## One-time setup

1. One read-only login for every SandBox repo (pick one):
   - Group deploy token: SandBox group → Settings → Repository → Deploy tokens
     (needs group Owner, e.g. the Administrator account), scope read_repository
   - Or a bot user added to the SandBox group as Reporter, with a personal
     access token (scope read_repository)
   Save it in Argo CD as a credential template:
     read "U?Username: "; read -s "T?Token: "; echo
     kubectl create secret generic creds-sandbox -n argocd \
       --from-literal=type=git --from-literal=url=https://dnixxgitlab.dnixx.comm/sandbox/ \
       --from-literal=username="$U" --from-literal=password="$T" --from-literal=insecure=true
     kubectl label secret creds-sandbox -n argocd argocd.argoproj.io/secret-type=repo-creds
     unset T
   Delete per-repo secrets (kubectl get secrets -n argocd -l
   argocd.argoproj.io/secret-type=repository): they override the template.

2. CI/CD variables on the SandBox group (Settings → CI/CD → Variables), so every
   project inherits them: GITOPS_DEPLOY_USER, GITOPS_DEPLOY_TOKEN, GITOPS_REPO_PATH.

3. kubectl apply -f argocd/project-sandbox.yaml
   kubectl apply -f argocd/applicationset-sandbox.yaml

## Onboarding a new app

1. Create the repo `sandbox/<name>` from an existing app (zion or springfund),
   with the chart at `app-<name>/helm-chart` and APP_NAME/APP_DIR set in
   `.gitlab-ci.yml`.
2. Add `environments/sandbox/<name>/values.yaml` here and commit.
3. Create any secrets the app needs in the `sandbox` namespace (e.g. a database
   secret).
4. Run the app's pipeline and click deploy:sandbox.

Argo CD creates and syncs `app-<name>-sandbox` by itself.

Removing a folder removes the Argo CD app but leaves its resources running.
Delete those with kubectl if the app is really gone.
