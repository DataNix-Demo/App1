# gitops-config

Environment values for apps deployed by Argo CD. Push the contents of this folder
into the `sandbox/gitops-config` GitLab repo (it is shared by all apps).

```
environments/
  sandbox/
    crowdfund/values.yaml   ← image.tag is updated by the app's CI deploy job
```

Argo CD renders each app's Helm chart (from the app repo) with the chart's own
`values.yaml` first, then the matching file here on top.
