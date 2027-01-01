# Catalogue startup and touch navigation

Target: MapStore Client 1abe4225242cadf75574393c677b6c0b3ac293d4,
MapStore2 de200ae0bce68bd24e146e84acd981d48115e5ea.

After the existing overlays, apply client-build-cache-version.patch to the
Django template tag, then catalogue-touch-link.patch and
catalogue-touch-style.patch to the isolated MapStore2 build context.
The tag fingerprints deployed entry files once per process. The resource card
keeps its interactive and active classes, opens a read-only resource on the
first `pointerup` or `touchend`, including hybrid-pointer browsers where the
media query misses touch. The browser's follow-up default navigation is
canceled while its bubble is preserved for card selection. Buttons and
meaningful nested links keep their own behavior.
The touch stylesheet keeps action menus visible and adds a pressed-card shadow
without removing the card highlight.

The touch handler opens the resource from non-link areas of the card. Same-tab
navigation uses `window.location.assign`; a nested link's explicit target is
preserved. `readOnly` controls editing, so it must not block resource
navigation. A card wrapper's own `role="button"` is not treated as a nested
action; real buttons and menu items inside the card keep their own behavior.
The tests dispatch coordinate-bearing `touchstart`/`touchend` events followed
by the synthetic `click`, assert one navigation and one selection, verify
action controls do not navigate, and check the active card class.

The initial API v4 endpoint discovery, resource collection, detail, and
configuration GETs retry transient network/5xx failures. Endpoint discovery
allows five attempts with a 5-second request timeout and 250/750/1500/3000 ms
backoff, capping the worst-case startup wait near 30.5 seconds. If startup
still fails, the static loader is replaced with an accessible error and Retry
action. The
legacy catalogue `extent` parameter is
normalized to the documented `filter[bbox]` parameter, including parameters
inside MapStore's request config. After deployment, the Cloud Run Chrome
acceptance check exercises a cold homepage, a direct resource, a raster bbox
filter, and first-tap mobile navigation. The 3D Tiles resource-detail shape is
covered by the v4 adapter fixture; validate its rendered view against the live
record separately because plugin-chunk loading can block independently of API
responses.
