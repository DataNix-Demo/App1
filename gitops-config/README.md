# gitops-config

Environment values for apps deployed by Argo CD. Push the contents of this folder
into the `sandbox/gitops-config` GitLab repo (it is shared by all apps).

```
environments/
  sandbox/
    springfund/values.yaml   ← image.tag is set by the app's deploy:sandbox job
```

Argo CD renders each app's Helm chart (from the app repo) with the chart's own
`values.yaml` first, then the matching file here on top.

CI owns `image.tag`. Everything else is safe to edit and commit directly.
