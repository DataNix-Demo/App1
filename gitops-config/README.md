# gitops-config

Environment values for apps deployed by Argo CD. Push the contents of this folder
into the `sandbox/gitops-config` GitLab repo (it is shared by all apps).

```
environments/
  sandbox/
    springfund/values.yaml   ← image.tag set by the app's deploy:sandbox job
  production/
    springfund/values.yaml   ← image.tag set by deploy:production (promotes the sandbox tag)
```

Protect `main` here: only the CI deploy token pushes directly; people change
production values through merge requests.

Argo CD renders each app's Helm chart (from the app repo) with the chart's own
`values.yaml` first, then the matching file here on top.
