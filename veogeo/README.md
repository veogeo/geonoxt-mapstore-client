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

## Acceso al catálogo

Por defecto el catálogo de MapStore permite entrar como visitante. Para
obligar al inicio de sesión desde el catálogo con OIDC habilitado, configura
`NOXT_MAPSTORE_OIDC_REQUIRE_LOGIN=true` en el entorno del proceso GeoNode.
Sin la variable o con `false`, una sesión de GeoNode puede obtener un token
OIDC en silencio y un visitante puede consultar los recursos públicos.
Los permisos de cada recurso se siguen aplicando en GeoNode y GeoServer.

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
build inputs and are not commits to the upstream MapStore2 repository. All
GeoNoXT framework changes must be stored under `veogeo/patches/`; never edit,
stage, commit, push, or update the MapStore2 gitlink. Running the overlay
materializes patches in the submodule for the build. After local builds or patch
inspection, restore the submodule worktree so it is clean. Do not commit
generated `static/mapstore/dist/` output as overlay source.

## Dataset viewer URLs

The ordered `dataset-3dtiles-cog-detail-url.patch` overlay targets the pinned GeoNode client hook. It preserves the subtype for 3D Tiles and COG viewers, which select their rendering mode from the route. Apply the overlay and run `python3 -m unittest discover -s veogeo/tests` to verify specialized and standard URLs.

The `dataset-3dtiles-skip-2d-zoom.patch` overlay avoids a 2D extent operation for Cesium datasets. The 3D viewer controls its camera. The dataset extent regression tests cover 3D and 2D behavior.
