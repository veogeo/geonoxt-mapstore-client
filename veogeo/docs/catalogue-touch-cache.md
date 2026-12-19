# Catalogue startup and touch navigation

Target: MapStore Client 1abe4225242cadf75574393c677b6c0b3ac293d4,
MapStore2 de200ae0bce68bd24e146e84acd981d48115e5ea.

After the existing overlays, apply client-build-cache-version.patch to the
Django template tag, then catalogue-touch-link.patch and
catalogue-touch-style.patch to the isolated MapStore2 build context.
The tag fingerprints deployed entry files once per process. Touch cards
avoid interactive hover styling and preserve native link navigation; action
menus remain visible. Verify the cold homepage and a single real touch event
in Chrome after deployment. The live user must confirm the result.

The touch handler also opens the resource from non-link areas of the card. Chrome tracing showed that the first tap reached the card icon without an active link. It uses the resource detail URL or the catalogue route when the viewer URL is absent, and leaves action buttons and real links alone. Target MapStore2 de200ae0bce68bd24e146e84acd981d48115e5ea. The existing catalogue-touch-link patch applies before the touch style patch. Verify with the GeoNoXT cloud single-touch diagnostic after deployment.
