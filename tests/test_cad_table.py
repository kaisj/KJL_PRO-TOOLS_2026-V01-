"""Unit tests for AutoCAD table insertion endpoints (/api/create_cad_table & /api/create_implantation_table)."""
from __future__ import annotations

import os
import sys
import types
import unittest
from unittest.mock import patch

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))

from tests.test_excel_exports import _install_shims_if_needed


class CadTableRoutesTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        _install_shims_if_needed()
        import backend.routes.cad as cad_routes
        cls.cad_routes = cad_routes
        cls.flask = sys.modules['flask']

    def test_create_cad_table_forwards_placement_and_uses_125s_timeout(self) -> None:
        payload = {
            "data": [{"name": "VANNE_DN100", "count": 4, "type": "Dynamic"}],
            "settings": {
                "title": "Métré Vannes",
                "placementMode": "coordinates",
                "insertionPoint": {"x": 125.5, "y": -40.25, "z": 0.0},
                "layer": "KJL_TABLEAUX",
                "textHeight": 3.0,
                "zoomAfterInsert": True,
            },
        }
        receipt = {
            "success": True,
            "cancelled": False,
            "handle": "7F3A",
            "rowCount": 1,
            "layer": "KJL_TABLEAUX",
            "space": "Model",
            "placementMode": "coordinates",
            "insertionPoint": {"x": 125.5, "y": -40.25, "z": 0.0},
        }
        self.flask.request.json = payload
        with patch.object(self.cad_routes, "cad_proxy", return_value=receipt) as mock_proxy:
            resp = self.cad_routes.api_create_cad_table()

        mock_proxy.assert_called_once()
        args, kwargs = mock_proxy.call_args
        self.assertEqual(args[0], "cad/create_cad_table")
        self.assertEqual(args[1], payload)
        self.assertEqual(kwargs.get("timeout"), 125.0)
        self.assertEqual(resp.get_json()["handle"], "7F3A")
        self.assertEqual(resp.get_json()["insertionPoint"]["x"], 125.5)

    def test_create_implantation_table_forwards_coordinates_and_zoom(self) -> None:
        payload = {
            "polylineHandle": "1A2B",
            "title": "IMPLANTATION",
            "placementMode": "coordinates",
            "insertionPoint": {"x": 10.0, "y": 20.0, "z": 0.0},
            "zoomAfterInsert": True,
        }
        receipt = {
            "success": True,
            "cancelled": False,
            "handle": "9C10",
            "rowCount": 5,
            "layer": "KJL_IMPLANTATION",
            "space": "Model",
            "insertionPoint": {"x": 10.0, "y": 20.0, "z": 0.0},
        }
        self.flask.request.json = payload
        with patch.object(self.cad_routes, "cad_proxy", return_value=receipt) as mock_proxy:
            resp = self.cad_routes.api_create_implantation_table()

        mock_proxy.assert_called_once()
        args, kwargs = mock_proxy.call_args
        self.assertEqual(args[0], "cad/create_implantation_table")
        self.assertEqual(args[1], payload)
        self.assertEqual(kwargs.get("timeout"), 125.0)
        self.assertEqual(resp.get_json()["handle"], "9C10")


if __name__ == "__main__":
    unittest.main()
