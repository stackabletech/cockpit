# Changelog

All notable changes to this project will be documented in this file.

## [Unreleased]

### Added

- The Helm chart validates its values against a `values.schema.json`, so a misspelt or unknown key fails `helm install` instead of being ignored. It also ships install notes and the metadata Artifact Hub lists.

### Changed

- The S3 file browser uploads files larger than 5 MiB as multipart uploads, one request per 5 MiB part, up to about 48.8 GiB (52.4 GB) per file. Uploads interrupted by closing the browser stay incomplete; clean them up with a lifecycle rule or your S3 implementation's own mechanism, see the storage module docs.
- `BODY_SIZE_LIMIT` defaults to `6M` in the container image again, and the separate limit for requests other than uploads is gone. Proxies in front of Cockpit must accept 6 MiB request bodies.
  If you raised `BODY_SIZE_LIMIT` (Helm: `config.bodySizeLimit`) for large uploads, lower it back to `6M`: it now applies to every request, including unauthenticated ones. The ingress annotations `proxy-body-size: "5g"` and `proxy-request-buffering: "off"` are no longer needed; `6m` is enough.

### Fixed

- The app no longer fails to load when the browser blocks site data (local storage). UI settings such as the theme, panel widths and editor tabs are then kept only until the page is reloaded.

## [26.11.0] - 2026-11-20

## [26.11.0-rc1] - 2026-11-19

### Added

- Trino SQL query editor.
- S3 file browser.
- Bookmarks, including global bookmarks set by the administrator.
- OIDC login with user impersonation in Trino.

### Fixed

- Uploads larger than 6 MiB in the S3 file browser. `BODY_SIZE_LIMIT` now defaults to `5G` and caps the upload file size; all other requests are limited to 6 MiB (or the editable file size plus 1 MiB). Raise the body limit of an ingress or reverse proxy to match.
- `REQUEST_TIMEOUT`, the time in seconds to receive a whole request (default `3600` in the container image instead of Node's `300`), so large uploads don't time out after five minutes. The container now starts `server.js`, which wraps `build/index.js`.
