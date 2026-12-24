#!/usr/bin/env python3
"""Exercise the MapStore OIDC plugin and GeoNoXT request-rules API host.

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
        APPEND_SLASH=True,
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
        NOXT_GEOSERVER_BEARER_ENABLED=True,
        SITEURL="https://geonode.example.test/",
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
    from django.http import HttpResponseNotFound
    from django.middleware.common import CommonMiddleware
    from rest_framework.test import APIRequestFactory
    from rest_framework.test import force_authenticate
    from veogeo_geonode_api.request_rules import RequestRulesView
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
        force_authenticate(req, user=user if user else AnonymousUser())
        r = resolve(p).func(req)
        if hasattr(r, "render"):
            r.render()
        return r

    def body(r):
        return json.loads(r.content)

    u = User(id=1, username="fixture")
    old, new = "/api/v2/oidc/config", "/api/v4/oidc/config/"
    for user in (None, u):
        a = hit(old, user)
        b = hit(new, user)
        x, y = body(a), body(b)
        assert a.status_code == b.status_code == 200 and "data" not in x
        assert (
            b["Content-Type"] == "application/vnd.api+json"
            and b["Cache-Control"] == "private, no-store"
        )
        assert y["jsonapi"] == {"version": "1.1"} and y["data"]["id"] == "current"
        assert y["data"]["attributes"] == x
        assert (
            y["data"]["attributes"]["has_session"] == bool(user)
            and "client_secret" not in y["data"]["attributes"]
        )
    old_rules = resolve("/api/v2/reqrules").func
    assert old_rules.view_class is views.RequestConfigurationView
    before = TestRule.calls
    for user in (None, u):
        legacy = hit("/api/v2/reqrules", user)
        assert legacy.status_code == 200 and body(legacy).keys() == {"rules"}
    assert TestRule.calls == before + 2

    native = resolve("/api/v4/reqrules/").func
    assert native.view_class is RequestRulesView
    before = TestRule.calls
    for user in (None, u):
        response = hit("/api/v4/reqrules/", user)
        rules = body(response)
        assert response.status_code == 200
        assert response["Content-Type"] == "application/json"
        assert set(rules) == {"rules"}
        if user:
            patterns = [rule["urlPattern"] for rule in rules["rules"]]
            assert any("/api/v4" in pattern for pattern in patterns)
            assert not any("/api/v2" in pattern for pattern in patterns)
            assert all(
                rule.get("headers", {}).get("Authorization") == "Bearer ${securityToken}"
                for rule in rules["rules"]
            )
            assert "FIXTURE-ONLY" not in response.content.decode()
        else:
            assert rules == {"rules": []}
    assert TestRule.calls == before
    redirect_request = factory.get("/api/v4/reqrules")
    redirect = CommonMiddleware(lambda _request: HttpResponseNotFound()).process_response(
        redirect_request,
        HttpResponseNotFound(),
    )
    assert redirect.status_code in (301, 308)
    assert redirect["Location"] == "/api/v4/reqrules/"

    for error, m, accept in ((405, "post", None), (406, "get", "text/plain")):
        r = hit(new, u, m, accept)
        assert r.status_code == error and body(r)["errors"][0]["status"] == str(
            error
        )
    for p in ("/api/v4/openapi.json", "/api/v4/"):
        assert hit(p).status_code == 403
    collections = body(hit("/api/v4/", u))["collections"]
    assert "oidc" in collections and "reqrules" not in collections
    full = hit("/api/v4/openapi.json", u)
    assert full.status_code == 200, (full.status_code, full.content[:160])
    public = body(hit("/api/v4/openapi-public.json"))
    oidc = body(full)["paths"]["/oidc/config/"]["get"]["responses"]["200"]["content"]
    assert "application/vnd.api+json" in oidc
    assert "/oidc/config/" not in public["paths"]
    rules_content = body(full)["paths"]["/reqrules/"]["get"]["responses"]["200"]["content"]
    assert "application/json" in rules_content
    assert "application/vnd.api+json" not in rules_content
    assert "FIXTURE-ONLY" not in full.content.decode()
    print(
        "PASS Django "
        + django.get_version()
        + ": installed OIDC plugin, native v4 request rules, slash redirect, restricted discovery/full OpenAPI, public exclusions, v2 retention, OIDC/session and legacy rules registry"
    )


if __name__ == "__main__":
    main()
