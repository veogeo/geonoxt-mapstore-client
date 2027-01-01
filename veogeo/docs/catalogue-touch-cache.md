# Catalogue startup and touch navigation

Target: MapStore Client 1abe4225242cadf75574393c677b6c0b3ac293d4,
MapStore2 de200ae0bce68bd24e146e84acd981d48115e5ea.

After the existing overlays, apply client-build-cache-version.patch to the
Django template tag, then catalogue-touch-link.patch and
catalogue-touch-style.patch to the isolated MapStore2 build context.
The tag fingerprints deployed entry files once per process. The resource card
keeps its interactive highlight on touch devices, opens public read-only
resources on the first tap, and leaves actual links and action controls alone.
Action menus remain visible on touch devices.

The touch handler opens the resource from non-link areas of the card. `readOnly`
controls editing, so it must not block resource navigation. A v4 collection
read retries transient server/network failures twice; catalogue `extent` is
translated to the documented `filter[bbox]` parameter before the request.
Target MapStore2 de200ae0bce68bd24e146e84acd981d48115e5ea. The existing
catalogue-touch-link patch applies before the touch style patch. Verify the
cold homepage, filtered catalogue, and first-tap navigation after deployment.
