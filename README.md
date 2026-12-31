# GeoNode MapStore Client

![Build Status](https://github.com/GeoNode/geonode-mapstore-client/actions/workflows/build.yml/badge.svg)

![Build Status](https://github.com/GeoNode/geonode-mapstore-client/actions/workflows/test.yml/badge.svg)

GeoNode MapStore Client is a frontend application for navigating and discovering GeoNode resources. Upstream MapStore integrations retain GeoNode API v2 compatibility; the GeoNoXT overlay routes active first-party catalogue and resource flows through its JSON:API API v4 adapter. The client application provided by this repository is a MapStore downstream project based on the ReactJS MapStore framework.

## Tools tested versions

- node >=22 (recommended 24)
- npm >=10

## GeoNoXT overlay

GeoNoXT-specific MapStore code and framework patches live in `veogeo/` in this
repository. The wheel workflow applies `veogeo/apply-overlay.sh` before linting,
testing, and compiling. Keep the package baseline and pinned MapStore2 submodule
clean; deployment and static-file configuration belongs in the GeoNode repo.
The JSON:API response and endpoint filter contracts are documented in
[`veogeo/docs/api-v4-jsonapi-adapter.md`](veogeo/docs/api-v4-jsonapi-adapter.md).
