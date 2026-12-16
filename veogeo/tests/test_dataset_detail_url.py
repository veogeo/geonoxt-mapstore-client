"""Exercise the materialized URL helpers without requiring a GeoNode installation."""
import ast
from pathlib import Path
from types import SimpleNamespace
import unittest

source = Path(__file__).resolve().parents[2] / "geonode_mapstore_client" / "hooksets.py"
tree = ast.parse(source.read_text())
helper = next(node for node in tree.body if isinstance(node, ast.FunctionDef) and node.name == "resource_detail_url")
hook_class = next(node for node in tree.body if isinstance(node, ast.ClassDef) and node.name == "MapStoreHookSet")
hook = next(node for node in hook_class.body if isinstance(node, ast.FunctionDef) and node.name == "dataset_detail_url")
namespace = {}
exec(compile(ast.Module(body=[helper, hook], type_ignores=[]), str(source), "exec"), namespace)


class DatasetDetailUrlTests(unittest.TestCase):
    def test_specialized_viewers_keep_subtype(self):
        for subtype in ("3dtiles", "cog"):
            with self.subTest(subtype=subtype):
                resource = SimpleNamespace(id=43, subtype=subtype)
                self.assertEqual(namespace["dataset_detail_url"](None, resource), f"/catalogue/#/dataset/{subtype}/43")

    def test_standard_datasets_keep_existing_url(self):
        for subtype in ("vector", "raster", "remote", "vector_time", None):
            with self.subTest(subtype=subtype):
                resource = SimpleNamespace(id=25, subtype=subtype)
                self.assertEqual(namespace["dataset_detail_url"](None, resource), "/catalogue/#/dataset/25")


if __name__ == "__main__":
    unittest.main()
