# Cockpit Helm Chart

This Helm chart deploys the Stackable Data Platform (SDP) Cockpit UI on Kubernetes.

## Requirements

- A Kubernetes cluster
- [Helm](https://helm.sh/docs/intro/install/) 3.8 or newer, for OCI support
- A PostgreSQL database. The chart does not deploy one. See [Database Parameters](#database-parameters).

## Installing the Chart

### Basic Installation

```bash
kubectl create secret generic cockpit-database --from-literal=database-password='<password>'

helm install cockpit oci://oci.stackable.tech/sdp-charts/cockpit \
  --set database.host=postgresql.example.svc \
  --set database.password.secretKeyRef.name=cockpit-database
```

OIDC is enabled by default, so also set the `auth.oidc.*` values or disable it (see [Authentication Parameters](#authentication-parameters)).

Add `--version <version>` to pin a release.
Released versions are listed in the [SDP release notes](https://docs.stackable.tech/home/stable/release-notes/) and on the [Stackable Hub](https://hub.stackable.tech/components/cockpit).

The chart is published to two registries:

- `oci://oci.stackable.tech/sdp-charts/cockpit`
- `oci://quay.io/stackable/sdp-charts/cockpit`

Both hold the same chart, but the registry you install from also decides where the Cockpit image is pulled from.

### Installation with Values File

```bash
helm install cockpit oci://oci.stackable.tech/sdp-charts/cockpit \
  -f my-values.yaml
```

The chart validates values against `values.schema.json`, so a misspelt key fails the install instead of being ignored.

### Upgrading

New chart versions can add values. `helm upgrade --reuse-values` doesn't merge their defaults, so templates that read them fail to render. Use `--reset-then-reuse-values` instead.

## Uninstalling the Chart

```bash
helm uninstall cockpit
```

## Configuration

The following table lists the configurable parameters of the Cockpit chart and their default values.

### Global Parameters

| Parameter | Description | Default |
| --- | --- | --- |
| `replicaCount` | Number of replicas | `1` |
| `image.registry` | Container image registry. Published chart packages default to the registry they come from (`oci.stackable.tech` or `quay.io`) | `oci.stackable.tech` |
| `image.repository` | Container image repository (`stackable/sdp/cockpit` for the quay.io chart) | `sdp/cockpit` |
| `image.pullPolicy` | Image pull policy | `IfNotPresent` |
| `image.tag` | Image tag (overrides appVersion) | `""` |
| `nameOverride` | String to partially override fullname | `""` |
| `fullnameOverride` | String to fully override fullname | `""` |

### Service Parameters

| Parameter | Description | Default |
| --- | --- | --- |
| `service.type` | Kubernetes service type | `ClusterIP` |
| `service.port` | Service port | `3000` |
| `service.targetPort` | Container port | `3000` |
| `service.annotations` | Service annotations | `{}` |

### Ingress Parameters

| Parameter | Description | Default |
| --- | --- | --- |
| `ingress.enabled` | Enable ingress controller resource | `false` |
| `ingress.className` | Ingress class name | `""` |
| `ingress.annotations` | Ingress annotations | `{}` |
| `ingress.hosts` | Ingress hosts configuration | See values.yaml |
| `ingress.tls` | Ingress TLS configuration | `[]` |

### Reverse Proxy Parameters

| Parameter | Description | Default |
| --- | --- | --- |
| `origin` | Public origin for SvelteKit CSRF check. Leave empty when relying on forwarded headers. | `http://localhost:3000` |
| `proxy.protocolHeader` | Trusted forwarded protocol header (e.g. `x-forwarded-proto`). | `""` |
| `proxy.hostHeader` | Trusted forwarded host header (e.g. `x-forwarded-host`). | `""` |

### Application Configuration

| Parameter | Description | Default |
| --- | --- | --- |
| `config.nodeEnv` | Node.js environment | `production` |
| `config.bodySizeLimit` | Sets `BODY_SIZE_LIMIT`, the largest request body Cockpit accepts (e.g. `12M`). The largest requests are upload parts, fixed at 5 MiB, and text editor saves of up to `storage.maxEditableFileSize` (5 MiB by default). `BODY_SIZE_LIMIT` must be larger than both; the default `6M` leaves 1 MiB of headroom. Raise it when you raise `storage.maxEditableFileSize`. | `""` (image default `6M`) |
| `tmp.sizeLimit` | Size limit of the `/tmp` emptyDir. The kubelet evicts the pod when it is exceeded. Keep it above `storage.archiveCacheMaxMb`. Empty means no limit. | `1Gi` |

### Database Parameters

Cockpit stores sessions, users and storage connections in PostgreSQL. Migrations run automatically at startup.

| Parameter | Description | Default |
| --- | --- | --- |
| `database.host` | PostgreSQL host. Required. | `""` |
| `database.port` | PostgreSQL port. | `5432` |
| `database.name` | Database name. | `cockpit` |
| `database.user` | Database user. | `cockpit` |
| `database.password.secretKeyRef.name` | Name of the Secret holding the database password. Required. | `""` |
| `database.password.secretKeyRef.key` | Key inside the Secret. | `database-password` |
| `database.tls.mode` | `verify-full` (verify certificate and host name), `require` (encrypt without verification) or `disable`. | `""` (application default: `verify-full` when `config.nodeEnv` is `production`, otherwise `disable`) |

### Feature Parameters

All feature parameters are optional. Omit them to use the application defaults.

| Parameter | Description | Default |
| --- | --- | --- |
| `features.trino.completion.enabled` | Enable SQL code completion. | `true` (application default) |
| `features.storage.enabled` | Show the S3/HDFS file browser and enable routes under `/storage`. | `false` (application default) |
| `features.storage.transfer` | Show Cut, Copy, Paste and Rename and allow drag-and-drop move. The transfer API rejects copies, moves and renames while this is disabled. | `false` (application default) |

### Storage Browser Parameters

Limits and tuning for the file browser. Empty values use the application defaults; invalid values stop the application at startup.

| Parameter | Description | Default |
| --- | --- | --- |
| `storage.pageSizes` | Comma-separated page size options. | `""` (application default `25,50,100`) |
| `storage.defaultPageSize` | Default page size; must be included in `pageSizes`. | `""` (application default Smallest page size) |
| `storage.maxRecentFiles` | Number of recently visited storage locations retained locally. | `""` (application default `15`) |
| `storage.uploadConcurrency` | Maximum parallel requests for file uploads. | `""` (application default `3`) |
| `storage.transferConcurrency` | Objects copied at once within one copy, move or rename request. | `""` (application default `8`) |
| `storage.textPreviewBytes` | Maximum bytes fetched for text, TSV, and JSON previews. Editable text files (text types except CSV/TSV, up to the editable file size limit) are always fetched completely. | `""` (application default `262144`) |
| `storage.imagePreviewBytes` | Maximum bytes fetched for image previews. | `""` (application default `5242880`) |
| `storage.pdfPreviewBytes` | Maximum bytes fetched for PDF previews. | `""` (application default `26214400`) |
| `storage.filePreviewRows` | Maximum rows in tabular file previews. | `""` (application default `250`) |
| `storage.filePreviewColumns` | Maximum columns in tabular file previews. | `""` (application default `50`) |
| `storage.maxEditableFileSize` | Maximum size in bytes of files that can be edited and saved in the text editor. `config.bodySizeLimit` must be at least this large. | `""` (application default `5242880`) |
| `storage.archivePreviewMaxMb` | Maximum size in MB of an archive opened for preview, checked against its compressed size, the total size of the listed entries and the size of an extracted entry. The archive cache is raised to at least twice this value, so keep `tmp.sizeLimit` above that. | `""` (application default `100`) |
| `storage.archiveCacheMaxMb` | Maximum total size in MB of the archive preview cache in `/tmp`. Keep it below `tmp.sizeLimit`. | `""` (application default `512`) |
| `storage.parquetPreviewDisallowedCompressionTypes` | Comma-separated Parquet compression codecs that are not previewed. A `-no_offset` suffix (e.g. `gzip-no_offset`) only blocks files without an offset index. | `""` (application default `gzip-no_offset`) |
| `storage.downloadHistoryRetentionDays` | Days a user's download history is kept. Integer from 1 to 3650. | `""` (application default `30`) |

### Bookmark Parameters

| Parameter | Description | Default |
| --- | --- | --- |
| `bookmarks.global` | Bookmarks shown to every user, before their own; users cannot change them. A list of entries with `productId` (e.g. `trino`, `superset` or `custom`; unknown ids show as a custom link), `name` (up to 40 characters) and an HTTP(S) `url`, plus optional `environment` and `pinned`. Must be a YAML list, not a JSON string. URLs must not contain a user name or password, and are visible to every user in the page source, so do not put tokens or other secrets in them. Invalid entries stop the application at startup. | `[]` |

### Authentication Parameters

OIDC is the only supported auth mechanism. Disable it for local testing only: without OIDC there is no sign-in, and everyone acts as one shared local user with the same storage connections (including their credentials), bookmarks and recent searches. Switching OIDC on or off signs everyone out. The local user's data stays in the database, but OIDC users cannot reach it.

| Parameter | Description | Default |
| --- | --- | --- |
| `auth.baseUrl` | Publicly accessible base URL of the app (used for OIDC callbacks). | `http://localhost:3000` |
| `auth.oidc.enabled` | Enable OIDC authentication. Disable to deploy without sign-in (shared local user, see above). | `true` |
| `auth.oidc.discoveryUrl` | OIDC `.well-known/openid-configuration` URL. Required when enabled. | `""` |
| `auth.oidc.clientId` | OIDC client ID. Required when enabled. | `""` |
| `auth.oidc.clientSecret.secretKeyRef.name` | Name of the Secret holding the OIDC client secret. Required when enabled. | `""` |
| `auth.oidc.clientSecret.secretKeyRef.key` | Key inside the Secret. | `oidc-client-secret` |
| `auth.oidc.extraScopes` | List of extra OIDC scopes to request in addition to `openid profile email`. Set when the claim to use as identifier in Trino is only released under a custom scope. | `[]` |

At startup, the cockpit fetches the OIDC discovery document once and logs the cause if that fails, e.g. a provider certificate from a private CA that is missing in `tls.caCerts` or `tls.secretClasses`.

### Trino Connection Parameters

Optional pre-configured Trino endpoint. When `trino.url` is set, the in-app connection form is hidden.
Otherwise users enter their own connection, and `trino.userConnection.tls.allowInsecure` lets them skip TLS certificate verification.

| Parameter | Description | Default |
| --- | --- | --- |
| `trino.url` | Trino coordinator URL. | `""` |
| `trino.publicUrl` | Browser-facing URL for "View in Trino" deep links. Defaults to `trino.url`. | `""` |
| `trino.userImpersonation.enabled` | Forward the logged-in user to Trino as `X-Trino-User`. When `false`, all queries run as `trino.auth.username` (no per-user authorization/audit in Trino). | `true` |
| `trino.userImpersonation.userClaim` | OIDC claim used as the Trino user. Only consumed when impersonation is enabled and OIDC is configured. | `preferred_username` |
| `trino.auth.type` | `"none"` or `"basic"`. | `""` |
| `trino.auth.username` | Username for basic auth. | `""` |
| `trino.auth.password.secretKeyRef.name` | Name of the Secret holding the Trino password. Required when `type=basic`. | `""` |
| `trino.auth.password.secretKeyRef.key` | Key inside the Secret. | `trino-auth-password` |
| `trino.tls.insecure` | Skip TLS certificate verification for `trino.url`. Requires `trino.url`. Logs a warning in production; for a private CA, use `tls.caCerts` or `tls.secretClasses` instead. | `false` |
| `trino.userConnection.tls.allowInsecure` | Let users skip TLS certificate verification for the connection they enter in the UI. Requires an empty `trino.url`. | `false` |
| `trino.queryTtl` | Query result TTL in seconds. | `1800` (application default) |

### Security Parameters

| Parameter | Description | Default |
| --- | --- | --- |
| `sessionSecret.secretKeyRef.name` | Name of a Secret holding a stable session secret. If empty, the chart generates the Secret `<fullname>-session`. | `""` |
| `sessionSecret.secretKeyRef.key` | Key inside the Secret. | `session-secret` |
| `storage.encryptionKey.secretKeyRef.name` | Name of the Secret holding the key that encrypts stored storage connection credentials: 64 hex characters, e.g. from `openssl rand -hex 32`. Required when `features.storage.enabled` is `true`. Keep it stable: changing or losing it makes all stored credentials unreadable. | `""` |
| `storage.encryptionKey.secretKeyRef.key` | Key inside the Secret. | `storage-encryption-key` |
| `podSecurityContext` | Pod security context | See values.yaml |
| `securityContext` | Container security context | See values.yaml |

| `tls.caCerts` | List of PEM files inside the container with CA certificates, e.g. mounted via `extraVolumes`. | `[]` |
| `tls.secretClasses` | List of Stackable SecretClasses that provide a CA certificate. The Secret Operator mounts each one's `ca.crt` into `/stackable/tls-ca/<secretClass>`. | `[]` |

The CA certificates from `tls.caCerts` and `tls.secretClasses` are trusted for all outgoing TLS connections (OIDC provider, Trino, PostgreSQL, S3, etc.), in addition to the CAs bundled with Node.js, so publicly trusted endpoints keep working. A missing or invalid certificate stops the application at startup.

### Volume Parameters

| Parameter | Description | Default |
| --- | --- | --- |
| `extraVolumes` | Additional pod volumes, e.g. a Secret holding a CA certificate for `tls.caCerts`. | `[]` |
| `extraVolumeMounts` | Additional volume mounts for the Cockpit container. | `[]` |

### Environment Parameters

| Parameter | Description | Default |
| --- | --- | --- |
| `extraEnv` | Additional environment variables for the Cockpit container, e.g. settings the chart does not expose. Do not repeat a variable the chart already sets. | `[]` |
| `extraEnvFrom` | Additional `envFrom` sources (ConfigMaps or Secrets) for the Cockpit container. | `[]` |

### Resource Parameters

| Parameter | Description | Default |
| --- | --- | --- |
| `resources.limits.cpu` | CPU limit | `500m` |
| `resources.limits.memory` | Memory limit | `512Mi` |
| `resources.requests.cpu` | CPU request | `100m` |
| `resources.requests.memory` | Memory request | `128Mi` |

### Service Account Parameters

| Parameter | Description | Default |
| --- | --- | --- |
| `serviceAccount.create` | Create a service account | `true` |
| `serviceAccount.automount` | Automount service account token | `true` |
| `serviceAccount.annotations` | Service account annotations | `{}` |
| `serviceAccount.name` | Service account name | `""` (generated) |

## Support

For issues and questions:

- GitHub: <https://github.com/stackabletech/cockpit/issues>
- Documentation: <https://docs.stackable.tech/>
- Email: <info@stackable.tech>
