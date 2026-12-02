# GeoNoXT MapStore overlay

All GeoNoXT-specific MapStore customizations live in this directory inside the
`geonoxt-mapstore-client` repository. OIDC source modules are under `src/`, and
patches contain the wiring for GeoNode plus the framework changes needed by the
client build. The regular package sources and the pinned MapStore2 submodule
remain clean in this repository; the overlay is applied by the wheel build.

The dataset-scoped `/gsxt` gateway is required for style editing, style creation,
printing, and related operations. It replaces `/gs` for these routes and uses
the active OIDC Bearer token. Keep these requests on `/gsxt`; do not route them
directly to GeoServer.

GeoNode is the current OIDC provider. Its published configuration supplies the
provider's discovery URL, client, callback, scopes, and audience. A future switch
to Keycloak or another OIDC provider must update that configuration and be
validated across MapStore login/refresh, GeoNode API, `/gsxt`, GeoServer OGC,
issuer/audience validation, CORS, and GeoNode permissions. This overlay does not
add a generic token validator or migrate providers.

The companion repair record is in `docs/wfs-styles-oidc-repair.md`. Deployment
storage rules belong in the GeoNode repository: WhiteNoise serves static assets
from the image; GCSFuse serves user uploads/media and Assets.

## Build

From the repository root, the wheel workflows run:

```sh
./veogeo/apply-overlay.sh
cd geonode_mapstore_client/client
npm ci
npm run lint:ci
npm test
npm run compile
```

The script is idempotent. The submodule pointer stays pinned; the patches are
build inputs and are not commits to the upstream MapStore2 repository. Do not
commit generated `static/mapstore/dist/` output as overlay source.
