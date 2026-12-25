"""Unit and route tests for automated CAD bridge diagnostics and bundle conflict detection."""
from __future__ import annotations

import os
from pathlib import Path
import tempfile
import unittest

from backend import create_app
from backend.cad_services.diagnostics import DiagnosticService, scan_autocad_bundles


def _write_bundle(
    root: Path,
    folder_name: str,
    *,
    app_name: str = "",
    version: str = "1.0.0",
    author: str = "",
    series_min: str = "",
    series_max: str = "",
    module_name: str = "./Contents/Plugin.dll",
    load_on_startup: bool = True,
    create_dll: bool = True,
    raw_xml: str | None = None,
) -> Path:
    bundle_dir = root / folder_name
    contents_dir = bundle_dir / "Contents"
    contents_dir.mkdir(parents=True, exist_ok=True)
    if create_dll:
        (contents_dir / "Plugin.dll").write_bytes(b"MZ")

    if raw_xml is not None:
        (bundle_dir / "PackageContents.xml").write_text(raw_xml, encoding="utf-8")
    else:
        xml = f"""<?xml version="1.0" encoding="utf-8"?>
<ApplicationPackage SchemaVersion="1.0" Name="{app_name or folder_name}" AppVersion="{version}" Author="{author}">
  <Components>
    <RuntimeRequirements OS="Win64" Platform="AutoCAD" SeriesMin="{series_min}" SeriesMax="{series_max}" />
    <ComponentEntry AppName="{app_name or folder_name}" ModuleName="{module_name}" LoadOnAutoCADStartup="{'True' if load_on_startup else 'False'}" />
  </Components>
</ApplicationPackage>
"""
        (bundle_dir / "PackageContents.xml").write_text(xml, encoding="utf-8")
    return bundle_dir


class BundleScanTests(unittest.TestCase):
    def test_detects_kjl_plan_dashboard_conflict_and_primary_bundle(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            _write_bundle(
                root,
                "KJLProTools2025.bundle",
                app_name="KJL Pro Tools 2025",
                version="2026.1.0",
                series_min="R25.0",
                series_max="R25.1",
            )
            _write_bundle(
                root,
                "KJL_plan_dashboard.bundle",
                app_name="KJL Plan Dashboard",
                version="0.9.0",
                series_min="R24.0",
                series_max="R26.0",
            )
            _write_bundle(
                root,
                "OtherTool.bundle",
                app_name="Other Utility",
                version="2.0.0",
            )

            scan = scan_autocad_bundles(
                plugin_dirs=[{"source": "APPDATA", "path": str(root)}],
                is_windows=True,
            )

            self.assertTrue(scan["platformSupported"])
            self.assertEqual(scan["totalCount"], 3)
            self.assertEqual(scan["primaryCount"], 1)
            self.assertEqual(scan["conflictCount"], 1)
            self.assertEqual(scan["warningCount"], 0)
            # Conflicts sorted first
            self.assertEqual(scan["bundles"][0]["folderName"], "KJL_plan_dashboard.bundle")
            self.assertEqual(scan["bundles"][0]["status"], "conflict")
            self.assertIn("*Annuler*", scan["bundles"][0]["reason"])
            by_name = {b["folderName"]: b for b in scan["bundles"]}
            self.assertEqual(by_name["KJLProTools2025.bundle"]["status"], "primary")
            self.assertEqual(by_name["KJLProTools2025.bundle"]["seriesRanges"], ["R25.0–R25.1"])
            self.assertEqual(by_name["OtherTool.bundle"]["status"], "ok")

    def test_detects_overlapping_kjlprotools_series_and_other_kjl_bundle(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            _write_bundle(
                root,
                "KJLProTools2024.bundle",
                app_name="KJL Pro Tools 2024",
                series_min="R24.0",
                series_max="R25.0",
            )
            _write_bundle(
                root,
                "KJLProTools2025.bundle",
                app_name="KJL Pro Tools 2025",
                series_min="R24.3",
                series_max="R25.1",
            )
            _write_bundle(
                root,
                "KJL_helper.bundle",
                app_name="KJL Helper",
                author="KJL",
            )

            scan = scan_autocad_bundles(
                plugin_dirs=[{"source": "APPDATA", "path": str(root)}],
                is_windows=True,
            )
            by_name = {b["folderName"]: b for b in scan["bundles"]}
            self.assertEqual(by_name["KJLProTools2024.bundle"]["status"], "primary")
            self.assertEqual(by_name["KJLProTools2025.bundle"]["status"], "warning")
            self.assertIn("Chevauchement", by_name["KJLProTools2025.bundle"]["reason"])
            self.assertEqual(by_name["KJL_helper.bundle"]["status"], "warning")

    def test_ignores_dtd_entity_xml_and_blocks_symlink_escape(self):
        with tempfile.TemporaryDirectory() as tmp, tempfile.TemporaryDirectory() as outside:
            root = Path(tmp)
            _write_bundle(
                root,
                "Suspicious.bundle",
                raw_xml='<!DOCTYPE foo [<!ENTITY xxe "bar">]><ApplicationPackage Name="&xxe;" />',
            )
            outside_bundle = _write_bundle(Path(outside), "Escaped.bundle", app_name="Escaped")
            symlink_path = root / "EscapedLink.bundle"
            try:
                os.symlink(str(outside_bundle), str(symlink_path))
            except OSError:
                pass

            scan = scan_autocad_bundles(
                plugin_dirs=[{"source": "APPDATA", "path": str(root)}],
                is_windows=True,
            )
            names = [b["folderName"] for b in scan["bundles"]]
            self.assertEqual(names, ["Suspicious.bundle"])
            self.assertIsNotNone(scan["bundles"][0]["parseError"])

    def test_non_windows_returns_graceful_notice(self):
        scan = scan_autocad_bundles(plugin_dirs=[], is_windows=False)
        self.assertFalse(scan["platformSupported"])
        self.assertEqual(scan["bundles"], [])
        self.assertTrue(bool(scan["message"]))


class DiagnosticServiceTests(unittest.TestCase):
    def setUp(self):
        self.service = DiagnosticService()

    def test_healthy_bridge_report(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            _write_bundle(
                root,
                "KJLProTools2025.bundle",
                app_name="KJL Pro Tools 2025",
                series_min="R25.0",
                series_max="R25.1",
            )
            report = self.service.run_bridge_diagnostics(
                plugin_dirs=[{"source": "APPDATA", "path": str(root)}],
                is_windows=True,
                active_port=5055,
                process_checker=lambda: True,
                instance_scanner=lambda: [{"port": 5055, "pid": 1234, "is_selected": True}],
                port_probe=lambda port: {
                    "port": port,
                    "url": f"http://127.0.0.1:{port}",
                    "reachable": True,
                    "httpStatus": 200,
                    "latencyMs": 12.4,
                    "tokenPresent": True,
                    "tokenDir": "C:/Users/Test/AppData/Local/KJLProTools",
                    "authRejected": False,
                    "error": None,
                    "snapshot": {
                        "port": 5055,
                        "cad_state": "ready",
                        "active_document": "TEST.dwg",
                        "active_layer": "0",
                        "process_id": 1234,
                        "autocad_version": "25.0",
                        "active_commands": [],
                        "open_documents": [{"name": "TEST.dwg"}],
                    },
                },
            )
            self.assertEqual(report["overallStatus"], "healthy")
            self.assertTrue(report["plugin"]["loaded"])
            self.assertEqual(report["plugin"]["activeDocument"], "TEST.dwg")
            self.assertNotIn("snapshot", report["portProbe"])
            self.assertEqual(report["recommendations"], [])

    def test_conflict_bundle_forces_error_status_and_top_recommendation(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            _write_bundle(root, "KJLProTools2025.bundle", app_name="KJL Pro Tools 2025")
            _write_bundle(root, "KJL_plan_dashboard.bundle", app_name="KJL Plan Dashboard")
            report = self.service.run_bridge_diagnostics(
                plugin_dirs=[{"source": "APPDATA", "path": str(root)}],
                is_windows=True,
                active_port=5055,
                process_checker=lambda: True,
                instance_scanner=lambda: [],
                port_probe=lambda port: {
                    "port": port,
                    "url": f"http://127.0.0.1:{port}",
                    "reachable": False,
                    "httpStatus": None,
                    "latencyMs": 1200.0,
                    "tokenPresent": False,
                    "tokenDir": "C:/Local",
                    "authRejected": False,
                    "error": "timed out",
                    "snapshot": None,
                },
            )
            self.assertEqual(report["overallStatus"], "error")
            self.assertEqual(report["bundleScan"]["conflictCount"], 1)
            self.assertIn("KJL_plan_dashboard.bundle", report["recommendations"][0]["title"])

    def test_auth_rejected_recommends_kjlbridge(self):
        report = self.service.run_bridge_diagnostics(
            plugin_dirs=[],
            is_windows=False,
            active_port=5055,
            process_checker=lambda: True,
            instance_scanner=lambda: [],
            port_probe=lambda port: {
                "port": port,
                "url": f"http://127.0.0.1:{port}",
                "reachable": True,
                "httpStatus": 401,
                "latencyMs": 4.2,
                "tokenPresent": False,
                "tokenDir": "/tmp",
                "authRejected": True,
                "error": "Unauthorized",
                "snapshot": None,
            },
        )
        self.assertEqual(report["overallStatus"], "error")
        self.assertTrue(report["portProbe"]["authRejected"])
        self.assertTrue(any("KJLBRIDGE" in r["action"] for r in report["recommendations"]))


class DiagnosticsRouteAuthTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.app = create_app()
        cls.app.config.update(TESTING=True)
        cls.token = cls.app.config["KJL_API_TOKEN"]
        cls.client = cls.app.test_client()

    def test_diagnostics_route_requires_token_and_returns_structured_payload(self):
        unauth = self.client.post("/api/cad_bridge_diagnostics", json={})
        self.assertEqual(unauth.status_code, 401)

        ok = self.client.post(
            "/api/cad_bridge_diagnostics",
            json={},
            headers={"X-KJL-Token": self.token},
        )
        self.assertEqual(ok.status_code, 200)
        payload = ok.get_json()
        self.assertTrue(payload["success"])
        self.assertIn("checks", payload)
        self.assertIn("portProbe", payload)
        self.assertIn("plugin", payload)
        self.assertIn("bundleScan", payload)
        self.assertIn("recommendations", payload)
        self.assertNotIn("token", payload["portProbe"])


if __name__ == "__main__":
    unittest.main()
