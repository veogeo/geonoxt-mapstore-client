# Catalogue startup and touch navigation

Target: MapStore Client 1abe4225242cadf75574393c677b6c0b3ac293d4,
MapStore2 de200ae0bce68bd24e146e84acd981d48115e5ea.

After the existing overlays, apply client-build-cache-version.patch to the
Django template tag, then catalogue-touch-link.patch and
catalogue-touch-style.patch to the isolated MapStore2 build context.
The tag fingerprints deployed entry files once per process. The resource card
keeps its interactive and active classes, opens a read-only resource on the
first `pointerup` or `touchend`, including hybrid-pointer browsers where the
media query misses touch. The browser's follow-up compatibility click is
canceled after selection. Buttons and meaningful nested links keep their own
behavior.
The touch stylesheet keeps action menus visible and adds a pressed-card shadow
without removing the card highlight. When a resource refresh keeps old cards
visible under a loading mask, touch devices can pass the tap through that mask
to the visible card. Empty result grids still have no card to activate.

The touch handler opens the resource from the card body or its primary full-card
link. Same-tab navigation uses the `_self` browsing context; the primary link's
explicit target is preserved. Touch activation dispatches one
compatibility-style click through React before navigation, so the original
`onClick` callback still receives a click event. The active highlight does not
depend on the browser emitting its own click. A later compatibility click is
canceled and does not call selection twice. `readOnly` controls editing, so it
must not block resource navigation. The card wrapper's own `role="button"` is
not treated as an inner action. Buttons, menu items, and nested links retain
their own click behavior and do not select the card. Pointer type is read from
React's native event with a synthetic-event fallback; mouse and keyboard clicks
retain their normal behavior.

The unit tests exercise stateful selection on touchend, one navigation, click
deduplication, nested action buttons and links, and the native `pointerType`
fallback. A local Chrome Headless touch smoke uses Playwright/CDP against a
bundle containing the patched `ResourceCard`: one real touch issues exactly one
`window.open(..., '_self')` call and selects once, then inner button and link
touches run once without selecting the card. The Cloud Run Chrome acceptance
check verifies actual same-tab navigation after release.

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
