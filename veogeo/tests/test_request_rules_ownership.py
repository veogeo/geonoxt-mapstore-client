"""Keep v4 request rules in the GeoNoXT API rather than the MapStore plugin."""

from pathlib import Path
import unittest


PATCH = Path(__file__).resolve().parents[1] / "patches" / "geonode-oidc-integration.patch"
SOURCE = PATCH.read_text(encoding="utf-8")


class RequestRulesOwnershipTests(unittest.TestCase):
    def test_mapstore_plugin_does_not_register_or_wrap_v4_request_rules(self):
        urls = SOURCE.split(
            "diff --git a/geonode_mapstore_client/api/v4/urls.py",
            1,
        )[1].split(
            "diff --git a/geonode_mapstore_client/api/v4/views.py",
            1,
        )[0]

        self.assertIn('path("oidc/config/"', urls)
        self.assertNotIn('path("reqrules/"', urls)
        self.assertNotIn("MapStoreRequestRulesView", SOURCE)
        self.assertNotIn("RequestRulesDocumentSerializer", SOURCE)

    def test_v2_request_rules_and_its_frontend_endpoint_remain_legacy(self):
        self.assertIn('re_path(r"^api/v2/reqrules$"', SOURCE)
        self.assertIn("'rules': '/api/v2/reqrules'", SOURCE)


if __name__ == "__main__":
    unittest.main()
