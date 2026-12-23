"""Tests for the CAD domain services and extracted route modules."""
from __future__ import annotations

import csv
import os
import tempfile
import threading
import unittest

from backend import create_app
from backend.cad_services import (
    DiagnosticService,
    DocumentService,
    FileBrowserService,
    LabelService,
    LayerService,
    ServiceError,
)


class FileBrowserServiceTests(unittest.TestCase):
    def setUp(self):
        self.service = FileBrowserService()

    def test_browse_lists_files_and_blocks_system_paths(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            cad_file = os.path.join(tmpdir, "plan.dwg")
            notes_file = os.path.join(tmpdir, "notes.bin")
            sub_dir = os.path.join(tmpdir, "sous_dossier")
            os.makedirs(sub_dir)
            for path in (cad_file, notes_file):
                with open(path, "w", encoding="utf-8") as handle:
                    handle.write("x")

            standard = self.service.browse(tmpdir)
            self.assertEqual(standard["path"], os.path.abspath(tmpdir))
            entries = {entry["name"]: entry for entry in standard["entries"]}
            self.assertTrue(entries["plan.dwg"]["isDir"] is False)
            self.assertGreater(entries["plan.dwg"]["size"], 0)
            self.assertTrue(entries["sous_dossier"]["isDir"] is True)

            library = self.service.browse_library_folder(tmpdir)
            lib_entries = {entry["name"]: entry for entry in library["entries"]}
            self.assertTrue(lib_entries["plan.dwg"]["isCadFile"])
            self.assertFalse(lib_entries["notes.bin"]["isCadFile"])

            if os.name == "nt":
                blocked = os.environ.get("SystemRoot", "C:\\Windows")
            else:
                blocked = "/usr/bin"
            if os.path.isdir(blocked):
                with self.assertRaises(ServiceError) as ctx:
                    self.service.browse(blocked)
                self.assertEqual(ctx.exception.status_code, 403)

    def test_browse_filesystem_returns_navigation_metadata(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            os.makedirs(os.path.join(tmpdir, "atelier"))
            with open(os.path.join(tmpdir, "plan.dxf"), "w", encoding="utf-8") as handle:
                handle.write("x")

            payload = self.service.browse_filesystem(tmpdir, include_files=True)
            self.assertEqual(payload["currentPath"], os.path.abspath(tmpdir))
            self.assertEqual([item["name"] for item in payload["directories"]], ["atelier"])
            self.assertEqual([item["name"] for item in payload["files"]], ["plan.dxf"])
            self.assertIn("quickPlaces", payload)
            self.assertIn("drives", payload)

            empty = self.service.browse_filesystem("")
            self.assertEqual(empty["path"], "")
            self.assertEqual(empty["entries"], [])


class LayerServiceTests(unittest.TestCase):
    def test_fetch_and_export_csv_from_watchdog_cache(self):
        calls = []
        lock = threading.Lock()
        state = {}

        def fake_cad(route, payload=None, **kwargs):
            calls.append((route, payload, kwargs))
            return [{"name": "VRD", "color": "3", "linetype": "CONTINUOUS"}]

        with tempfile.TemporaryDirectory() as tmpdir:
            service = LayerService(
                call_cad=fake_cad,
                base_dir=tmpdir,
                state_lock=lock,
                watchdog_state=state,
            )
            layers = service.fetch_layers()
            self.assertEqual(layers[0]["name"], "VRD")
            self.assertEqual(state["last_fetched_layers"], layers)
            self.assertEqual(calls[0][0], "cad/fetch_layers")

            path = service.export_csv()
            self.assertTrue(os.path.isfile(path))
            self.assertTrue(path.startswith(os.path.join(tmpdir, "library_source", "exports")))
            with open(path, "r", encoding="utf-8-sig") as handle:
                rows = list(csv.reader(handle, delimiter=";"))
            self.assertEqual(rows[0][0], "Nom")
            self.assertEqual(rows[1][0], "VRD")
            self.assertEqual(rows[1][1], "3")

        empty_service = LayerService(
            call_cad=fake_cad,
            base_dir=tempfile.gettempdir(),
            state_lock=threading.Lock(),
            watchdog_state={},
        )
        with self.assertRaises(ServiceError) as ctx:
            empty_service.export_csv([])
        self.assertEqual(ctx.exception.status_code, 404)


class DocumentAndDiagnosticServiceTests(unittest.TestCase):
    def test_document_service_resolves_path_and_guards_empty_document(self):
        calls = []

        def fake_cad(route, payload=None, **kwargs):
            calls.append((route, payload))
            return {"ok": True}

        def fake_resolve(filepath):
            if not str(filepath).endswith(".dwg"):
                raise FileNotFoundError("Extension refusée")
            return filepath

        service = DocumentService(
            call_cad=fake_cad,
            resolve_path=fake_resolve,
            state_lock=threading.Lock(),
            watchdog_state={"open_documents": ["plan.dwg"]},
        )
        self.assertTrue(service.read_document("plan.dwg")["ok"])
        self.assertEqual(calls[0][0], "cad/read_document")
        self.assertEqual(service.open_documents(), ["plan.dwg"])
        self.assertEqual(service.download_path("plan.dwg"), "plan.dwg")

        with self.assertRaises(ServiceError) as missing_ext:
            service.read_document("plan.exe")
        self.assertEqual(missing_ext.exception.status_code, 404)

        with self.assertRaises(ServiceError) as missing_name:
            service.activate_document("")
        self.assertEqual(missing_name.exception.status_code, 400)

    def test_diagnostic_service_uses_injected_logger(self):
        class FakeLogger:
            def __init__(self):
                self.cleared = False

            def get_recent_logs(self, limit=150, level_filter=None):
                return [{"limit": limit, "level": level_filter}]

            def clear(self):
                self.cleared = True

        logger = FakeLogger()
        service = DiagnosticService(logger=logger, base_dir=tempfile.gettempdir())
        self.assertEqual(
            service.recent_logs(limit=5, level_filter="ERROR"),
            [{"limit": 5, "level": "ERROR"}],
        )
        service.clear_logs()
        self.assertTrue(logger.cleared)


class LabelAndRouteRegistrationTests(unittest.TestCase):
    def test_label_service_forwards_timeouts(self):
        calls = []

        def fake_cad(route, payload=None, **kwargs):
            calls.append((route, payload, kwargs))
            return {"success": True}

        service = LabelService(call_cad=fake_cad)
        service.create_block_labels({"items": []})
        self.assertEqual(calls[0][0], "cad/create_block_labels")
        self.assertEqual(calls[0][2]["timeout"], 120.0)

    def test_extracted_routes_remain_registered_once(self):
        app = create_app()
        rules = {}
        for rule in app.url_map.iter_rules():
            rules.setdefault(rule.rule, []).append(rule)

        for endpoint in (
            "/api/get_cad_logs",
            "/api/run_connection_test",
            "/api/fetch_layers",
            "/api/export_layers_csv",
            "/api/read_document",
            "/api/activate_document",
            "/api/create_block_labels",
            "/api/browse_fs",
            "/api/pick_cad_file",
        ):
            with self.subTest(endpoint=endpoint):
                self.assertEqual(len(rules.get(endpoint, [])), 1)
                self.assertIn("POST", rules[endpoint][0].methods)


if __name__ == "__main__":
    unittest.main()
