#!/usr/bin/env python3
"""Exercise the real MapStore v4 plugin in the real GeoNoXT API host.

With Django, DRF and drf-spectacular installed, run:
  python veogeo/checks/check_api_v4_contract.py --wheel DIST.whl \
    --host-source /path/to/veogeo-geonode-api/src

Alternatively, replace --wheel with --mapstore-source <materialized
geonode_mapstore_client package directory>. Without --host-source, rely on
the API host already installed in the same interpreter.

The test uses a minimal Django AppConfig with the production app name, the
shipped URL registration and request handlers, and a synthetic session user.
It does not run full GeoNode startup or start services, use a DB, create real
tokens, or access the network.
"""

import argparse
import ast
import importlib
import pathlib
import sys
import tempfile
import zipfile


def stage_candidate(read, target):
    paths = [
        "api/__init__.py",
        "api/v4/__init__.py",
        "api/v4/plugin.py",
        "api/v4/urls.py",
        "api/v4/views.py",
        "noxt/oidc.py",
        "registry.py",
        "apps.py",
    ]
    for path in paths:
        dst = target / path
        dst.parent.mkdir(parents=True, exist_ok=True)
        dst.write_bytes(read(path))
    tree = ast.parse(read("views.py"))
    req = next(
        node
        for node in tree.body
        if isinstance(node, ast.ClassDef) and node.name == "RequestConfigurationView"
    )
    # Execute the unmodified v2 request-rules class without importing unrelated
    # GeoNode models and integrations required by the complete views module.
    (target / "views.py").write_text(
        "from rest_framework.views import APIView\n"
        "from rest_framework.response import Response\n"
        "from .noxt.oidc import OIDCClientConfigView\n" + ast.unparse(req) + "\n",
        encoding="utf-8",
    )
    (target / "__init__.py").touch()
    (target / "noxt/__init__.py").touch()
    (target / "fixture_config.py").write_text(
        "from django.apps import AppConfig\n"
        "class MapStoreFixtureConfig(AppConfig):\n"
        "    name = 'geonode_mapstore_client'\n",
        encoding="utf-8",
    )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument("--mapstore-source", type=pathlib.Path)
    source.add_argument("--wheel", type=pathlib.Path)
    parser.add_argument("--host-source", type=pathlib.Path)
    args = parser.parse_args()
    if args.host_source:
        sys.path.insert(0, str(args.host_source.resolve()))
    with tempfile.TemporaryDirectory(prefix="mapstore-v4-contract-") as scratch:
        base = pathlib.Path(scratch)
        target = base / "geonode_mapstore_client"
        if args.wheel:
            with zipfile.ZipFile(args.wheel) as wheel:
                stage_candidate(
                    lambda path: wheel.read("geonode_mapstore_client/" + path), target
                )
        else:
            stage_candidate(
                lambda path: (args.mapstore_source / path).read_bytes(), target
            )
        sys.path.insert(0, str(base))
        check(target / "apps.py")


def check(apps_source):
    import json
    from django.conf import settings

    settings.configure(
        ROOT_URLCONF="mapstore_v4_fixture_urls",
        SECRET_KEY="fixture",
        API_LOCKDOWN=True,
        REST_FRAMEWORK={
            "DEFAULT_SCHEMA_CLASS": "veogeo_geonode_api.openapi.JSONAPIAutoSchema"
        },
        ALLOWED_HOSTS=["testserver"],
        INSTALLED_APPS=[
            "django.contrib.auth",
            "django.contrib.contenttypes",
            "rest_framework",
            "drf_spectacular",
            "geonode_mapstore_client.fixture_config.MapStoreFixtureConfig",
        ],
        SPECTACULAR_SETTINGS={"OAS_VERSION": "3.1.0"},
        NOXT_GEOSERVER_CLOUD_ENABLED=True,
        NOXT_MAPSTORE_OIDC_CLIENT_ID="fixture",
        NOXT_MAPSTORE_OIDC_DISCOVERY_URI="https://example.test/",
        NOXT_MAPSTORE_OIDC_REDIRECT_URI="",
        GEOSERVER_PUBLIC_LOCATION="https://geo.example.test/",
        NOXT_GEOSERVER_CLOUD_AUDIENCE="fixture",
        NOXT_MAPSTORE_OIDC_RESOURCE=None,
        NOXT_MAPSTORE_OIDC_SCOPES=["openid"],
    )
    import django

    django.setup()
    from django.urls import path, re_path, include, resolve
    from django.contrib.auth.models import AnonymousUser, User
    from rest_framework.test import APIRequestFactory
    from geonode_mapstore_client import views
    from geonode_mapstore_client.registry import (
        RequestConfigurationRulesRegistry,
        BaseRequestConfigurationRuleHandler,
    )

    class TestRule(BaseRequestConfigurationRuleHandler):
        calls = 0

        def get_rules(self, request):
            type(self).calls += 1
            return [{"headers": {"Authorization": "Bearer FIXTURE-ONLY"}}]

    RequestConfigurationRulesRegistry.REGISTRY = [TestRule]
    src = apps_source.read_text(encoding="utf-8")
    legacy = [
        eval(l.strip().rstrip(","))
        for l in src.splitlines()
        if "re_path(" in l and ("oidc/config" in l or "reqrules" in l)
    ]
    assert len(legacy) == 2
    fixture = importlib.util.module_from_spec(
        importlib.machinery.ModuleSpec("mapstore_v4_fixture_urls", None)
    )
    fixture.urlpatterns = [path("api/v4/", include("veogeo_geonode_api.urls")), *legacy]
    sys.modules[fixture.__name__] = fixture
    factory = APIRequestFactory()

    def hit(p, user=None, method="get", accept=None):
        req = getattr(factory, method)(p, **({"HTTP_ACCEPT": accept} if accept else {}))
        req.user = user if user else AnonymousUser()
        r = resolve(p).func(req)
        if hasattr(r, "render"):
            r.render()
        return r

    def body(r):
        return json.loads(r.content)

    u = User(id=1, username="fixture")
    for old, new in (
        ("/api/v2/oidc/config", "/api/v4/oidc/config/"),
        ("/api/v2/reqrules", "/api/v4/reqrules/"),
    ):
        for user in (None, u):
            a = hit(old, user)
            previous_calls = TestRule.calls
            b = hit(new, user)
            if "reqrules" in new:
                assert TestRule.calls == previous_calls + bool(user)
            x, y = body(a), body(b)
            assert a.status_code == b.status_code == 200 and "data" not in x
            assert (
                b["Content-Type"] == "application/vnd.api+json"
                and b["Cache-Control"] == "private, no-store"
            )
            assert y["jsonapi"] == {"version": "1.1"} and y["data"]["id"] == "current"
            assert y["data"]["attributes"] == (
                {"rules": []} if "reqrules" in new and not user else x
            )
            if "oidc" in new:
                assert (
                    y["data"]["attributes"]["has_session"] == bool(user)
                    and "client_secret" not in y["data"]["attributes"]
                )
        for error, m, accept in ((405, "post", None), (406, "get", "text/plain")):
            r = hit(new, u, m, accept)
            assert r.status_code == error and body(r)["errors"][0]["status"] == str(
                error
            )
    for p in ("/api/v4/openapi.json", "/api/v4/"):
        assert hit(p).status_code == 403
    assert {"reqrules", "oidc"} <= body(hit("/api/v4/", u))["collections"].keys()
    full = hit("/api/v4/openapi.json", u)
    assert full.status_code == 200, (full.status_code, full.content[:160])
    public = body(hit("/api/v4/openapi-public.json"))
    for route in ("/oidc/config/", "/reqrules/"):
        assert (
            "application/vnd.api+json"
            in body(full)["paths"][route]["get"]["responses"]["200"]["content"]
        )
        assert route not in public["paths"]
    assert "FIXTURE-ONLY" not in full.content.decode()
    print(
        "PASS Django "
        + django.get_version()
        + ": installed plugin, restricted discovery/full OpenAPI, public exclusions, v2 retention, real OIDC/session and rules registry, errors/no-store"
    )


if __name__ == "__main__":
    main()
