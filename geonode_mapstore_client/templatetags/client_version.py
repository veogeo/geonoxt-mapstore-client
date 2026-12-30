"""Version static entry points by their deployed contents."""
import hashlib
from functools import lru_cache
from pathlib import Path

from django import template
from django.conf import settings
from django.contrib.staticfiles import finders

register = template.Library()


@lru_cache(maxsize=2)
def _client_version(debug, static_root):
    names = ("mapstore/version.txt", "mapstore/dist/js/gn-components.js",
             "mapstore/dist/js/gn-catalogue.js", "mapstore/dist/js/gn-map.js",
             "mapstore/dist/js/gn-geostory.js", "mapstore/dist/js/gn-dashboard.js",
             "mapstore/dist/themes/geonode.css")
    digest = hashlib.sha256()
    for name in names:
        path = finders.find(name) if debug else Path(static_root) / name
        if path and Path(path).is_file():
            digest.update(name.encode())
            with open(path, "rb") as stream:
                for chunk in iter(lambda: stream.read(1024 * 1024), b""):
                    digest.update(chunk)
    return "build=" + digest.hexdigest()[:20]


@register.simple_tag
def client_version():
    return _client_version(settings.DEBUG, str(settings.STATIC_ROOT or ""))
