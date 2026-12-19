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

## Direct GeoServer requests and downloads

The configured GeoServer origin is included in MapStore's CORS list so OGC
requests go directly to it with the existing Bearer rule. External services
continue to use the existing CORS and proxy policy. The template patch follows
`gsxt-style-rest-print.patch`; it leaves the dataset-scoped /gsxt routes intact.

The framework patch exposes GeoPackage for WPS downloads using
`application/geopackage+sqlite3` and requests an unarchived result. WFS formats
FlatGeobuf, GeoParquet, Arrow and JSON-FG are shown only when advertised by
the service. File extensions are mapped explicitly.

Target MapStore2 `de200ae0bce68bd24e146e84acd981d48115e5ea`.
The patches run last in `apply-overlay.sh`. Verify with the existing wheel
workflow's lint and tests, then inspect the browser's network requests and
download a GeoPackage from a permitted vector layer.

## Additional WFS export formats

The final MapStore patch adds KMZ and explicit Excel labels to the advertised
WFS format list and maps KMZ and NetCDF-4 file extensions. NetCDF-4 mapping
alone does not enable WCS export. The raster dialog still requires a WCS
integration for NetCDF and COG. Verify against the deployed service after the
wheel build. Target MapStore2 `de200ae0bce68bd24e146e84acd981d48115e5ea`.

The subsequent `mapstore-wcs-netcdf.patch` requests NetCDF from WCS 2.0.1,
resolving the advertised coverage identifier and output format first. It
supports full coverage exports and requests an EPSG output CRS when selected.
Spatial, temporal and attribute filters are currently rejected to avoid
silently exporting an unfiltered coverage. NetCDF-4 needs native support.
Verify both formats with compatible multidimensional coverages in Actions
and the deployed browser.

The final `mapstore-cog-view-export.patch` offers COG for the current map
view when a GeoNoXT dataset ID is present. The scoped GeoNoXT endpoint
requests WCS coverage and encodes it with GDAL. The view is limited to 1024
pixels on its longest side. A selected EPSG CRS requests reprojection. Requires
the corresponding GeoNoXT overlay and download permission. Verify the output
with a COG validator after deploying both components.

## Advertised vector downloads

The final `mapstore-advertised-vector-downloads.patch` targets MapStore2
`de200ae0bce68bd24e146e84acd981d48115e5ea` after the NetCDF view patch.
The dialog previously preferred WPS for vector layers, hiding WFS outputs.
It now defaults to WFS when available and lists only formats advertised by
GetFeature. GeoPackage remains available through WPS Download when its
processes are present. The service selector retains the WPS alternatives.
File extensions are explicit for MIME-type aliases. Verify the materialized
overlay and the published wheel workflow, then inspect the menu without
starting a download. Large WFS exports can still time out.

After the advertised vector patch, `mapstore-use-advertised-wfs-formats.patch`
prevents the dialog from intersecting WFS capabilities with the WPS format
list. This previously hid WFS formats when GeoPackage was available.
Target MapStore2 `de200ae0bce68bd24e146e84acd981d48115e5ea`. Verify the wheel
build in Actions and check the deployed export dialog against WFS capabilities
without downloading data. GeoPackage still uses WPS.
