{{- define "app.name" -}}
{{- default .Chart.Name .Values.nameOverride | trunc 63 | trimSuffix "-" }}
{{- end }}

{{- define "app.fullname" -}}
{{- if .Values.fullnameOverride }}
{{- .Values.fullnameOverride | trunc 63 | trimSuffix "-" }}
{{- else }}
{{- default .Chart.Name .Values.nameOverride | trunc 63 | trimSuffix "-" }}
{{- end }}
{{- end }}

{{- define "app.postgresName" -}}
{{- printf "%s-postgres" (include "app.fullname" .) | trunc 63 | trimSuffix "-" }}
{{- end }}

{{- define "app.dbHost" -}}
{{- if .Values.database.host }}
{{- .Values.database.host }}
{{- else }}
{{- include "app.postgresName" . }}
{{- end }}
{{- end }}
