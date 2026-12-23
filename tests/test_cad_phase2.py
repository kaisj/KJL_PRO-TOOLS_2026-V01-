"""Regression tests for the phase 2 CAD service extraction."""
from __future__ import annotations

import os
import tempfile
import threading
import unittest
from unittest.mock import patch

from backend import create_app
from backend.cad_services import (
    BlockService,
    CoordinateService,
    ExcelExportService,
    ExcelImportService,
    GeometryService,
    ServiceError,
    WBlockService,
    XlsxExportService,
)
from backend.cad_services.wblock import wblock_export_path
from cad_plugin_client import CADPluginError


class CoordinateServiceTests(unittest.TestCase):
    def test_extract_normalize_and_sanitize(self):
        service = CoordinateService(call_cad=lambda *args, **kwargs: None)
        self.assertEqual(service.safe_excel_text("=1+1"), "'=1+1")
        self.assertEqual(service.safe_excel_text(float("nan")), "")
        self.assertEqual(service.to_finite_float(" 12,5 "), 12.5)
        self.assertIsNone(service.to_finite_float(float("inf")))
        self.assertEqual(
            service.extract_xyz({"insertionPoint": {"x": "1", "y": "2"}}),
            (1.0, 2.0, None),
        )
        self.assertEqual(service.normalize_handle_key("0x00AB"), "AB")

        rows = service.normalize_coordinate_rows(
            {
                "handle": "=BAD",
                "layer": "VRD",
                "points": [{"x": 1, "y": 2}, {"x": 3, "y": 4, "z": 5}],
            }
        )
        self.assertEqual(len(rows), 2)
        self.assertEqual(rows[0]["Handle"], "'=BAD")
        self.assertEqual(rows[0]["Point"], 1)
        self.assertEqual(rows[0]["Z"], 0.0)
        self.assertEqual(rows[1]["Point"], 2)
        self.assertEqual(rows[1]["Z"], 5.0)

    def test_resolve_block_coordinates_dedupes_and_queries_missing_definitions(self):
        calls = []

        def fake_cad(route, payload=None, **kwargs):
            calls.append((route, payload, kwargs))
            if route == "cad/get_block_insertion_points":
                return {
                    "items": [
                        {"handle": "0A1", "name": "Blk", "position": [1, 2, None]},
                        {"handle": "0A1", "name": "Blk", "position": [1, 2, 0]},
                    ]
                }
            if route == "cad/get_block_details":
                return {
                    "type": "Dynamic",
                    "instances": [
                        {"handle": "0B2", "insertionPoint": {"x": 3, "y": 4, "z": 5}}
                    ],
                }
            return {}

        service = CoordinateService(call_cad=fake_cad)
        rows = [{"name": "Blk"}, {"name": "Missing"}]
        instances, first_by_name, by_handle = service.resolve_block_coordinates(
            rows, include_xrefs=True, active_file="plan.dwg"
        )
        self.assertEqual(len(instances), 2)
        self.assertEqual(instances[0]["z"], 0.0)
        self.assertEqual(first_by_name["blk"], {"x": 1.0, "y": 2.0, "z": 0.0})
        self.assertIn("A1", by_handle)
        self.assertEqual(by_handle["B2"]["type"], "Dynamic")
        self.assertEqual(calls[0][0], "cad/get_block_insertion_points")
        self.assertEqual(calls[0][1], {"includeXrefs": True, "allInstances": True})
        self.assertEqual(calls[0][2]["timeout"], 60.0)
        self.assertEqual(calls[1][1]["name"], "Missing")
        self.assertEqual(calls[1][1]["expectedDocument"], "plan.dwg")
        self.assertEqual(calls[1][2]["timeout"], 30.0)


class FakePreviewCache:
    def __init__(self):
        self.invalidated = []
        self.pruned = []
        self.verified = []
        self.upserts = []

    def resolve_db_and_keys(self, doc_path, doc_name):
        return ("preview.db", "doc-key", "session")

    def invalidate_session_verification(self, doc_key=None):
        self.invalidated.append(doc_key)

    def prune_missing_blocks(self, db_path, doc_key, live_names):
        self.pruned.append((db_path, doc_key, list(live_names)))

    def get_cached_blocks(self, db_path, doc_key, names):
        return {}

    def is_recently_verified(self, *args, **kwargs):
        return False

    def mark_verified(self, *args, **kwargs):
        self.verified.append(args)

    def upsert_blocks(self, *args, **kwargs):
        self.upserts.append(args)


class BlockServiceTests(unittest.TestCase):
    def _service(self, fake_cad, previews=None):
        self.state = {"document_path": "plan.dwg", "active_document": "plan.dwg"}
        self.previews = previews or FakePreviewCache()
        return BlockService(
            call_cad=fake_cad,
            state_lock=threading.Lock(),
            watchdog_state=self.state,
            previews=self.previews,
        )

    def test_scan_blocks_updates_watchdog_and_invalidates_session(self):
        calls = []

        def fake_cad(route, payload=None, **kwargs):
            calls.append((route, payload, kwargs))
            return [{"name": "A"}]

        service = self._service(fake_cad)
        blocks = service.scan_blocks({"includeXrefs": False})
        self.assertEqual(blocks, [{"name": "A"}])
        self.assertEqual(self.state["last_scanned_blocks"], [{"name": "A"}])
        self.assertEqual(self.previews.invalidated, ["doc-key"])
        self.assertEqual(calls[0][2]["timeout"], 120.0)

    def test_scan_block_definitions_prunes_missing_live_blocks(self):
        service = self._service(
            lambda route, payload=None, **kwargs: [{"name": "A"}, {"name": "B"}]
        )
        service.scan_block_definitions({})
        self.assertEqual(self.previews.invalidated, ["doc-key"])
        self.assertEqual(self.previews.pruned, [("preview.db", "doc-key", ["A", "B"])])

    def test_replace_blocks_invalidates_only_on_real_success(self):
        responses = [
            {"success": True},
            {"success": True},
            {"success": False},
        ]

        def fake_cad(route, payload=None, **kwargs):
            return responses.pop(0)

        service = self._service(fake_cad)
        service.replace_blocks({"dryRun": True})
        self.assertEqual(self.previews.invalidated, [])
        service.replace_blocks({"dryRun": False})
        self.assertEqual(self.previews.invalidated, ["doc-key"])
        service.replace_blocks({})
        self.assertEqual(self.previews.invalidated, ["doc-key"])

    def test_analyze_duplicates_groups_by_uppercase_name(self):
        service = self._service(lambda *args, **kwargs: {})
        result = service.analyze_duplicates({
            "blocks": [
                {"name": "poteau", "count": 1},
                {"name": "POTEAU", "count": 2},
                {"name": "seul", "count": 1},
            ]
        })
        self.assertEqual(len(result), 1)
        self.assertEqual(result[0]["signature"], "POTEAU")
        self.assertEqual(len(result[0]["items"]), 2)

    def test_previews_fall_back_to_cache_when_plugin_errors(self):
        class CachedPreviewCache(FakePreviewCache):
            def get_cached_blocks(self, db_path, doc_key, names):
                return {
                    "BLK": {
                        "svg": "<svg/>",
                        "sig": "abc",
                        "originX": 50.0,
                        "originY": 50.0,
                        "entityCount": 2,
                        "truncated": False,
                    }
                }

        def failing_cad(route, payload=None, **kwargs):
            raise CADPluginError("bridge offline", 503)

        service = self._service(failing_cad, previews=CachedPreviewCache())
        result = service.get_block_previews({"names": ["BLK", "UNKNOWN"]})
        self.assertEqual(result["previews"]["BLK"]["source"], "cache_offline")
        self.assertEqual(result["previews"]["UNKNOWN"]["source"], "error")
        self.assertIn("bridge offline", result["previews"]["UNKNOWN"]["error"])


class GeometryServiceTests(unittest.TestCase):
    def test_version_audit_statuses_and_timeout_forwarding(self):
        calls = []

        def fake_cad(route, payload=None, **kwargs):
            calls.append((route, payload, kwargs))
            if route == "cad/run_version_audit":
                return [
                    {"name": "CURRENT", "current_version": "abcdef123456", "count": "2"},
                    {"name": "OLD", "current_version": "000000000000", "count": 1},
                    {"name": "NEW", "current_version": ""},
                    {"name": "LOST", "current_version": "x"},
                ]
            return {"success": True}

        records = [
            {
                "id": "id-current",
                "name": "CURRENT",
                "fullPath": "c:/current.dwg",
                "libraryName": "Lib",
            },
            {
                "id": "id-old",
                "name": "OLD",
                "fullPath": "c:/old.dwg",
                "libraryName": "Lib",
            },
            {
                "id": "id-new",
                "name": "NEW",
                "fullPath": "c:/new.dwg",
                "libraryName": "Lib",
            },
        ]
        service = GeometryService(call_cad=fake_cad)
        with patch(
            "backend.cad_services.geometry.library_asset_records", return_value=records
        ), patch("backend.cad_services.geometry.get_file_sha256", return_value="abcdef1234567890"):
            audit = service.run_version_audit()
            self.assertEqual([item["status"] for item in audit], ["current", "outdated", "untracked", "unavailable"])
            self.assertEqual(audit[0]["count"], 2)
            service.create_cad_table({"rows": []})
        self.assertEqual(calls[-1][0], "cad/create_cad_table")
        self.assertEqual(calls[-1][2]["timeout"], 125.0)

    def test_update_asset_errors_and_forwards_record(self):
        calls = []

        def fake_cad(route, payload=None, **kwargs):
            calls.append((route, payload))
            return {"success": True}

        service = GeometryService(call_cad=fake_cad)
        with patch("backend.cad_services.geometry.library_asset_records", return_value=[]):
            with self.assertRaises(ServiceError) as missing:
                service.update_asset({"name": "ABSENT"})
            self.assertEqual(missing.exception.status_code, 404)
        records = [
            {
                "id": "1",
                "name": "POTEAU",
                "path": "blocks/poteau.dwg",
                "relativePath": "poteau.dwg",
                "fullPath": "C:/lib/poteau.dwg",
                "libraryName": "Lib",
            }
        ]
        with patch("backend.cad_services.geometry.library_asset_records", return_value=records):
            self.assertEqual(service.update_asset({"name": "poteau"}), {"success": True})
        self.assertEqual(calls[0][0], "cad/update_asset")
        self.assertEqual(
            calls[0][1], {"blockName": "POTEAU", "sourcePath": "C:/lib/poteau.dwg"}
        )

    def test_delete_objects_rejects_unknown_type(self):
        service = GeometryService(call_cad=lambda *args, **kwargs: {})
        with self.assertRaises(ServiceError) as ctx:
            service.delete_objects({"type": "unknown"})
        self.assertEqual(ctx.exception.status_code, 400)


class ExportServiceTests(unittest.TestCase):
    def test_export_to_excel_honors_facade_resolver_patch(self):
        import backend.routes.cad as cad_routes

        with tempfile.TemporaryDirectory() as tmpdir:
            out_path = os.path.join(tmpdir, "blocs.csv")
            with patch.object(
                cad_routes, "_resolve_block_coordinates", return_value=([], {}, {})
            ) as resolver:
                result = ExcelExportService().export_to_excel({
                    "rows": [{"name": "=POTEAU", "count": 2, "handle": "0A1"}],
                    "filepath": out_path,
                })
            self.assertTrue(result["success"])
            self.assertEqual(result["rows"], 1)
            resolver.assert_called_once()
            with open(out_path, "r", encoding="utf-8-sig") as handle:
                content = handle.read()
            self.assertIn("'=POTEAU", content)

    def test_xlsx_validation_errors(self):
        service = XlsxExportService()
        with self.assertRaises(ServiceError) as missing_path:
            service.export_blocks_xlsx({"rows": [], "savePath": ""})
        self.assertEqual(missing_path.exception.status_code, 400)

        with self.assertRaises(ServiceError) as invalid_rows:
            service.export_block_instances_xlsx({"rows": [], "blockName": ""})
        self.assertEqual(invalid_rows.exception.status_code, 400)

        with self.assertRaises(ServiceError) as missing_dir:
            service.choose_save_path({"initialDir": os.path.join(tempfile.gettempdir(), "kjl_missing_dir_xyz")})
        self.assertEqual(missing_dir.exception.status_code, 400)

    def test_counter_export_reports_unsafe_extension(self):
        service = ExcelExportService(
            resolve_coordinates=lambda *args, **kwargs: ([], {}, {})
        )
        with tempfile.TemporaryDirectory() as tmpdir:
            with self.assertRaises(ServiceError) as ctx:
                service.export_counter_excel({
                    "data": [{"name": "A", "count": 1}],
                    "savePath": os.path.join(tmpdir, "out.txt"),
                })
        self.assertEqual(ctx.exception.status_code, 400)


class WBlockServiceTests(unittest.TestCase):
    def test_export_path_sanitizes_and_requires_existing_directory(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            path = wblock_export_path("A/B C", tmpdir)
            self.assertEqual(path, os.path.join(os.path.abspath(tmpdir), "A_B_C.dwg"))
            with self.assertRaises(ValueError):
                wblock_export_path("A", os.path.join(tmpdir, "missing"))

    def test_batch_export_builds_items_and_forwards_timeout(self):
        calls = []

        def fake_cad(route, payload=None, **kwargs):
            calls.append((route, payload, kwargs))
            return {"success": True}

        with tempfile.TemporaryDirectory() as tmpdir:
            service = WBlockService(call_cad=fake_cad, base_dir=tmpdir)
            service.batch_export_wblocks({"names": ["BLOC 1", "BLOC/2"], "path": tmpdir})
            route, payload, kwargs = calls[0]
            self.assertEqual(route, "cad/batch_export_wblocks")
            self.assertEqual(kwargs["timeout"], 300.0)
            self.assertEqual(
                payload,
                {
                    "items": [
                        {"name": "BLOC 1", "outputPath": os.path.join(os.path.abspath(tmpdir), "BLOC_1.dwg")},
                        {"name": "BLOC/2", "outputPath": os.path.join(os.path.abspath(tmpdir), "BLOC_2.dwg")},
                    ],
                    "exportDir": os.path.abspath(tmpdir),
                },
            )
        with self.assertRaises(ServiceError) as missing:
            WBlockService(call_cad=fake_cad, base_dir=tmpdir).batch_export_wblocks({})
        self.assertEqual(missing.exception.status_code, 400)


class FakeUpload:
    def __init__(self, filename, content):
        self.filename = filename
        self._content = content

    def read(self):
        return self._content


class ExcelImportServiceTests(unittest.TestCase):
    def test_json_import_forwards_all_sections(self):
        calls = []

        def fake_cad(route, payload=None, **kwargs):
            calls.append((route, payload, kwargs))
            if route == "cad/create_points":
                return {"created": 2}
            return {"created": 1}

        service = ExcelImportService(call_cad=fake_cad)
        result = service.import_payload({
            "layers": [{"name": "VRD"}],
            "coordinates": [{"x": 1, "y": 2}],
            "blocks": [{"name": "A", "x": 1, "y": 2}],
            "texts": [{"text": "T", "x": 1, "y": 2}],
        })
        self.assertTrue(result["success"])
        self.assertEqual(result["imported"], 4)
        self.assertEqual(
            [route for route, _, _ in calls],
            [
                "cad/apply_layers",
                "cad/create_points",
                "cad/insert_block_items",
                "cad/create_texts",
            ],
        )
        self.assertTrue(all(kwargs["timeout"] == 60.0 for _, _, kwargs in calls))

    def test_csv_upload_auto_classifies_rows(self):
        blocks_seen = []

        def fake_cad(route, payload=None, **kwargs):
            if route == "cad/insert_block_items":
                blocks_seen.extend(payload["blocks"])
            return {"created": 1}

        service = ExcelImportService(call_cad=fake_cad)
        upload = FakeUpload("plan.csv", b"bloc,x,y,calque\nPOTEAU,10,20,VRD\n")
        result = service.import_payload(None, upload)
        self.assertEqual(result["imported"], 1)
        self.assertEqual(
            blocks_seen,
            [
                {
                    "name": "POTEAU",
                    "x": 10.0,
                    "y": 20.0,
                    "z": 0.0,
                    "layer": "VRD",
                    "color": "7",
                    "rotation": 0.0,
                    "scale": 1.0,
                }
            ],
        )

    def test_empty_payload_is_rejected(self):
        service = ExcelImportService(call_cad=lambda *args, **kwargs: {})
        with self.assertRaises(ServiceError) as ctx:
            service.import_payload({})
        self.assertEqual(ctx.exception.status_code, 400)


class Phase2RouteRegistrationTests(unittest.TestCase):
    PHASE2_ENDPOINTS = (
        "/api/scan_blocks",
        "/api/scan_block_definitions",
        "/api/scan_block_xray",
        "/api/get_block_heatmap",
        "/api/get_block_previews",
        "/api/get_asset_previews",
        "/api/get_block_details",
        "/api/zoom_block_instance",
        "/api/update_block_instance",
        "/api/update_block_instances",
        "/api/renumber_block_attributes",
        "/api/pick_renumber_polyline",
        "/api/sort_instances_along_polyline",
        "/api/realign_block_attributes",
        "/api/update_dynamic_properties",
        "/api/batch_import_block_instances",
        "/api/color_block_instance",
        "/api/highlight_blocks",
        "/api/clear_block_highlights",
        "/api/preview_purge_blocks",
        "/api/purge_unused_blocks",
        "/api/rename_block",
        "/api/batch_rename_blocks",
        "/api/inspect_external_drawing",
        "/api/replace_blocks",
        "/api/analyze_duplicates",
        "/api/run_deep_purge",
        "/api/run_drawing_cleanup",
        "/api/update_entities_live",
        "/api/run_version_audit",
        "/api/update_asset",
        "/api/merge_assets",
        "/api/scan_status",
        "/api/scan_definitions_status",
        "/api/scan_definitions_result",
        "/api/run_block_count_selection",
        "/api/colorize_selected_blocks",
        "/api/search_drawing",
        "/api/zoom_entity",
        "/api/create_cad_table",
        "/api/create_implantation_table",
        "/api/distribute_blocks_polyline",
        "/api/get_layer_takeoff",
        "/api/place_takeoff_mleader",
        "/api/sync_takeoff_mleaders",
        "/api/delete_takeoff_mleaders",
        "/api/get_styles",
        "/api/select_polyline",
        "/api/check_polyline_modified",
        "/api/get_tracked_polyline",
        "/api/zoom_polyline",
        "/api/reverse_polyline",
        "/api/draw_polyline",
        "/api/batch_process_objects",
        "/api/select_batch_objects",
        "/api/query_batch_objects",
        "/api/select_by_criteria",
        "/api/highlight_selection",
        "/api/execute_cad_command",
        "/api/get_recent_commands",
        "/api/batch_edit_attributes",
        "/api/check_objects",
        "/api/delete_objects",
        "/api/get_asset_geometry",
        "/api/export_to_excel",
        "/api/export_counter_excel",
        "/api/choose_save_path",
        "/api/choose_save_path_csv",
        "/api/export_blocks_xlsx",
        "/api/export_block_instances_xlsx",
        "/api/export_counter_xlsx",
        "/api/export_wblock",
        "/api/batch_export_wblocks",
        "/api/import_excel",
        "/api/sync_excel_entities",
        "/api/delete_handles",
        "/api/transform_handles",
        "/api/export_excel",
    )

    def test_phase2_routes_are_registered_once_as_post(self):
        app = create_app()
        rules = {}
        for rule in app.url_map.iter_rules():
            rules.setdefault(rule.rule, []).append(rule)
        for endpoint in self.PHASE2_ENDPOINTS:
            with self.subTest(endpoint=endpoint):
                endpoint_rules = rules.get(endpoint, [])
                if endpoint == "/api/get_styles":
                    self.assertEqual(len(endpoint_rules), 2)
                    self.assertIn("cad.api_get_styles", {r.endpoint for r in endpoint_rules})
                else:
                    self.assertEqual(len(endpoint_rules), 1)
                self.assertTrue(endpoint_rules)
                self.assertTrue(all("POST" in r.methods for r in endpoint_rules))

    def test_facade_reexports_split_handlers(self):
        import backend.routes.cad as cad_routes
        import backend.routes.cad_blocks as cad_blocks
        import backend.routes.cad_excel_io as cad_excel_io
        import backend.routes.cad_exports as cad_exports
        import backend.routes.cad_geometry as cad_geometry
        import backend.routes.cad_wblock as cad_wblock
        import backend.routes.cad_xlsx as cad_xlsx
        import backend.cad_services.coordinates as coordinates

        self.assertIs(cad_routes.api_scan_blocks, cad_blocks.api_scan_blocks)
        self.assertIs(cad_routes.api_create_cad_table, cad_geometry.api_create_cad_table)
        self.assertIs(cad_routes.api_export_to_excel, cad_exports.api_export_to_excel)
        self.assertIs(cad_routes.api_export_blocks_xlsx, cad_xlsx.api_export_blocks_xlsx)
        self.assertIs(cad_routes.api_export_wblock, cad_wblock.api_export_wblock)
        self.assertIs(cad_routes.api_import_excel, cad_excel_io.api_import_excel)
        self.assertIs(
            cad_routes._resolve_block_coordinates,
            coordinates._resolve_block_coordinates,
        )


if __name__ == "__main__":
    unittest.main()
