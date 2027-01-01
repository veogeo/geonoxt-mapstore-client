#!/usr/bin/env bash
set -euo pipefail
repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
overlay_root="$repo_root/veogeo"
mapstore_core="$repo_root/geonode_mapstore_client/client/MapStore2"

apply_patch() {
    local target_repo="$1"
    local patch_file="$2"
    # Some checked-in GeoNode files use CRLF; tolerate checkout line-ending normalization.
    if git -C "$target_repo" apply --ignore-space-change --reverse --check "$patch_file" >/dev/null 2>&1; then
        echo "Already applied: $(basename "$patch_file")"
    else
        git -C "$target_repo" apply --ignore-space-change --check "$patch_file"
        git -C "$target_repo" apply --ignore-space-change "$patch_file"
        echo "Applied: $(basename "$patch_file")"
    fi
}

# Keep GeoNoXT-specific API v4 and dataset grid behavior out of upstream files.
apply_patch "$repo_root" "$overlay_root/patches/metadata-embed-frame-policy.patch"
apply_patch "$repo_root" "$overlay_root/patches/dataset-3dtiles-cog-detail-url.patch"
apply_patch "$repo_root" "$overlay_root/patches/mapstore-api-v4-jsonapi-adapter.patch"
apply_patch "$repo_root" "$overlay_root/patches/api-v4-catalogue-reliability.patch"
apply_patch "$repo_root" "$overlay_root/patches/catalogue-bootstrap-recovery.patch"
apply_patch "$repo_root" "$overlay_root/patches/api-v4-catalogue-consumer-bbox.patch"
apply_patch "$mapstore_core" "$overlay_root/patches/mapstore-geonode-api-v4.patch"
apply_patch "$mapstore_core" "$overlay_root/patches/mapstore-protected-geostory-guard.patch"
mkdir -p "$repo_root/geonode_mapstore_client/noxt"
cp -R "$overlay_root/src/python/geonode_mapstore_client/noxt/." "$repo_root/geonode_mapstore_client/noxt/"
mkdir -p "$repo_root/geonode_mapstore_client/client/js/noxt/oidc"
cp -R "$overlay_root/src/client/js/noxt/oidc/." "$repo_root/geonode_mapstore_client/client/js/noxt/oidc/"
apply_patch "$repo_root" "$overlay_root/patches/mapstore-viewer-lifecycle.patch"
apply_patch "$repo_root" "$overlay_root/patches/stable-layer-cache-version.patch"
apply_patch "$repo_root" "$overlay_root/patches/dataset-3dtiles-skip-2d-zoom.patch"
apply_patch "$repo_root" "$overlay_root/patches/dataset-3dtiles-camera-limit.patch"
apply_patch "$repo_root" "$overlay_root/patches/mapstore-direct-geoserver.patch"
apply_patch "$repo_root" "$overlay_root/patches/feature-save-notification.patch"

for patch_name in \
    mapstore-wfst-schema-location.patch \
    mapstore-static-assets.patch \
    mapstore-core-gsxt-style-rest.patch \
    mapstore-wfst-namespace-fallback.patch \
    mapstore-wfs-query-url.patch \
    mapstore-extent-and-osm-limits.patch \
    mapstore-style-initialization.patch \
    mapstore-wps-geopackage.patch \
    mapstore-extra-export-formats.patch \
    mapstore-wcs-netcdf.patch \
    mapstore-cog-view-export.patch \
    mapstore-netcdf-view-export.patch \
    mapstore-advertised-vector-downloads.patch \
    mapstore-use-advertised-wfs-formats.patch
do
    apply_patch "$mapstore_core" "$overlay_root/patches/$patch_name"
done

# Version deployed entry points and avoid hover interception on touch devices.
apply_patch "$repo_root" "$overlay_root/patches/client-build-cache-version.patch"
apply_patch "$mapstore_core" "$overlay_root/patches/catalogue-touch-link.patch"
apply_patch "$mapstore_core" "$overlay_root/patches/catalogue-touch-style.patch"

# Security dependency overrides, the SheetJS tarball and query-string decoder
# install hook are now committed in the client package manifest.

# Pin Patcher in the isolated MapStore2 checkout.
apply_patch "$mapstore_core" "$overlay_root/patches/patcher-source-pin.patch"
# Install the audited lock only in the isolated build checkout.
python3 - "$overlay_root/locks/mapstore-package-lock.json" "$repo_root/geonode_mapstore_client/client/package-lock.json" <<'PY'
import hashlib, pathlib, shutil, sys
source, destination = map(pathlib.Path, sys.argv[1:])
assert hashlib.sha256(source.read_bytes()).hexdigest() == "42180baf2b7cfc32d27fca3e905dde81e53fa11d269cfecff7258fff564b7271"
shutil.copyfile(source, destination)
PY

# Disable PDF.js evaluation when previewing print output.
apply_patch "$mapstore_core" "$overlay_root/patches/pdf-preview-no-eval.patch"

# Render PDF documents with PDF.js and disable content evaluation.
apply_patch "$repo_root" "$overlay_root/patches/pdf-document-preview.patch"
