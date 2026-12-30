"""Keep v4 request rules in the GeoNoXT API rather than the MapStore plugin."""

from pathlib import Path
import unittest


ROOT = Path(__file__).resolve().parents[2]
APP_URLS = (ROOT / "geonode_mapstore_client/apps.py").read_text(encoding="utf-8")
HANDLERS = (ROOT / "geonode_mapstore_client/handlers.py").read_text(encoding="utf-8")
V2_CONSTANTS = (ROOT / "geonode_mapstore_client/client/js/api/geonode/v2/constants.js").read_text(encoding="utf-8")


class RequestRulesOwnershipTests(unittest.TestCase):
    def test_mapstore_plugin_does_not_register_or_wrap_v4_request_rules(self):
        self.assertFalse((ROOT / "geonode_mapstore_client/api/v4").exists())

    def test_v2_request_rules_and_its_frontend_endpoint_remain_legacy(self):
        self.assertIn('re_path(r"^api/v2/reqrules$"', APP_URLS)
        self.assertIn("'rules': '/api/v2/reqrules'", V2_CONSTANTS)

    def test_authenticated_api_rule_covers_v4_as_well_as_v2(self):
        self.assertIn("/api/v(?:2|4)(?:/.*)?", HANDLERS)


if __name__ == "__main__":
    unittest.main()
