"""Regression tests for security lot 1 (local API, route methods, path validation)."""
from __future__ import annotations

import os
import shutil
import tempfile
import unittest
from unittest.mock import patch

from flask import Flask

import backend.helpers as helpers_module
import backend.routes.cad as cad_routes
import backend.routes.library as library_routes
import backend.routes.workspace as workspace_routes
from backend import create_app
from backend.helpers import is_safe_browse_path, resolve_document_path
from backend.routes import library_bp


class ApiAuthAndRouteMethodTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.app = create_app()
        cls.app.config.update(TESTING=True)
        cls.token = cls.app.config["KJL_API_TOKEN"]
        cls.client = cls.app.test_client()

    def test_client_token_endpoint_is_not_cached(self):
        response = self.client.get("/api/client_token")
        self.assertEqual(response.status_code, 200)
        payload = response.get_json()
        self.assertTrue(payload["success"])
        self.assertEqual(payload["token"], self.token)
        self.assertIn("no-store", response.headers.get("Cache-Control", ""))

    def test_post_requires_valid_local_token(self):
        self.assertEqual(self.client.post("/api/watchdog", json={}).status_code, 401)
        self.assertEqual(
            self.client.post("/api/watchdog", json={}, headers={"X-KJL-Token": "wrong"}).status_code,
            401,
        )
        ok = self.client.post("/api/watchdog", json={}, headers={"X-KJL-Token": self.token})
        self.assertEqual(ok.status_code, 200)

    def test_safe_get_routes_still_work(self):
        self.assertEqual(self.client.get("/api/health").status_code, 200)
        self.assertEqual(self.client.get("/api/watchdog").status_code, 200)
        self.assertEqual(self.client.get("/api/workspace_list").status_code, 200)

    def test_mutating_routes_reject_get(self):
        mutating_endpoints = [
            "/api/empty_trash",
            "/api/clear_cad_logs",
            "/api/smart_trash",
            "/api/move_to_trash",
            "/api/workspace_save",
            "/api/workspace_delete",
            "/api/export_library_assets",
            "/api/export_counter_excel",
            "/api/run_connection_test",
        ]
        for endpoint in mutating_endpoints:
            with self.subTest(endpoint=endpoint):
                self.assertIn(self.client.get(endpoint).status_code, (404, 405))


class PathHelperSecurityTests(unittest.TestCase):
    def test_resolve_document_path_rejects_disallowed_extension(self):
        with tempfile.TemporaryDirectory() as root:
            allowed = os.path.join(root, "plan.dwg")
            blocked = os.path.join(root, "payload.exe")
            for path in (allowed, blocked):
                with open(path, "w", encoding="utf-8") as fh:
                    fh.write("x")
            with patch("backend.helpers.get_allowed_library_roots", return_value=[root]):
                self.assertEqual(resolve_document_path(allowed), allowed)
                with self.assertRaises(FileNotFoundError):
                    resolve_document_path(blocked)
                with self.assertRaises(FileNotFoundError):
                    resolve_document_path("payload.exe")

    def test_browse_safety_blocks_system_and_allows_temp(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            self.assertTrue(is_safe_browse_path(tmpdir))
            if os.name == "nt":
                system_drive = os.environ.get("SystemDrive", "C:")
                system_root = os.environ.get("SystemRoot", os.path.join(system_drive + os.sep, "Windows"))
                self.assertFalse(is_safe_browse_path(system_root))
                self.assertFalse(is_safe_browse_path(os.path.join(system_root, "System32")))
                self.assertFalse(is_safe_browse_path(os.path.join(system_drive + os.sep, "Program Files")))
                self.assertFalse(is_safe_browse_path("D:\\Windows\\System32"))
                self.assertTrue(is_safe_browse_path(os.path.join(system_drive + os.sep, "WindowsOld")))
            else:
                self.assertFalse(is_safe_browse_path("/usr/bin"))
            self.assertFalse(is_safe_browse_path(None))


class WorkspaceSecurityTests(unittest.TestCase):
    def setUp(self):
        self.temp_dir = tempfile.mkdtemp()
        self.patcher = patch.object(workspace_routes, "BASE_DIR", self.temp_dir)
        self.patcher.start()
        self.app = create_app()
        self.app.config.update(TESTING=True)
        self.client = self.app.test_client()
        self.headers = {"X-KJL-Token": self.app.config["KJL_API_TOKEN"]}

    def tearDown(self):
        self.patcher.stop()
        shutil.rmtree(self.temp_dir, ignore_errors=True)

    def _save(self, payload):
        return self.client.post("/api/workspace_save", json=payload, headers=self.headers)

    def test_workspace_save_load_delete_round_trip(self):
        target = os.path.join(self.temp_dir, "projet.kjlproj")
        snapshot = {
            "data": {"blockCounter": [], "layers": [], "polylineTakeoff": []},
            "projectName": "Projet Test",
        }
        response = self._save({
            "snapshot": snapshot,
            "cadFileName": "plan.dwg",
            "cadFilePath": os.path.join(self.temp_dir, "plan.dwg"),
            "targetPath": target,
        })
        self.assertEqual(response.status_code, 200)
        body = response.get_json()
        self.assertTrue(body["success"])
        workspace_id = body["id"]
        self.assertRegex(workspace_id, r"^[\w-]{1,80}$")
        vault_path = os.path.join(self.temp_dir, "workspaces", f"{workspace_id}.kjlproj")
        self.assertTrue(os.path.isfile(vault_path))
        self.assertTrue(os.path.isfile(target))

        loaded = self.client.post("/api/workspace_load", json={"filePath": target}, headers=self.headers)
        self.assertEqual(loaded.status_code, 200)
        self.assertEqual(loaded.get_json()["id"], workspace_id)

        deleted = self.client.post("/api/workspace_delete", json={"id": workspace_id}, headers=self.headers)
        self.assertEqual(deleted.status_code, 200)
        self.assertFalse(os.path.exists(vault_path))

    def test_workspace_save_rejects_traversal_id_and_bad_target(self):
        snapshot = {"data": {"blockCounter": [], "layers": []}, "projectName": "Test"}
        traversal = self._save({
            "snapshot": {**snapshot, "workspaceId": "../../escape"},
            "cadFileName": "plan.dwg",
        })
        self.assertEqual(traversal.status_code, 400)
        self.assertFalse(os.path.exists(os.path.join(self.temp_dir, "..", "escape.kjlproj")))

        bad_target = os.path.join(self.temp_dir, "notes.txt")
        bad_ext = self._save({
            "snapshot": snapshot,
            "cadFileName": "plan.dwg",
            "targetPath": bad_target,
        })
        self.assertEqual(bad_ext.status_code, 400)
        self.assertFalse(os.path.exists(bad_target))

        if os.name == "nt":
            system_target = os.path.join(os.environ.get("SystemRoot", "C:\\Windows"), "kjl_evil.kjlproj")
            blocked = self._save({
                "snapshot": snapshot,
                "cadFileName": "plan.dwg",
                "targetPath": system_target,
            })
            self.assertEqual(blocked.status_code, 400)
            self.assertFalse(os.path.exists(system_target))

    def test_workspace_delete_rejects_traversal_id(self):
        response = self.client.post(
            "/api/workspace_delete",
            json={"id": "../../outside"},
            headers=self.headers,
        )
        self.assertEqual(response.status_code, 400)

    def test_workspace_load_sanitizes_snapshot_id_and_extension(self):
        unsafe_project = os.path.join(self.temp_dir, "untrusted.kjlproj")
        with open(unsafe_project, "w", encoding="utf-8") as fh:
            import json
            json.dump({
                "data": {"blockCounter": [], "layers": []},
                "workspaceId": "../../escape",
                "cadFileName": "secret.dwg",
                "cadFilePath": os.path.join(self.temp_dir, "secret.dwg"),
            }, fh)

        response = self.client.post(
            "/api/workspace_load",
            json={"filePath": unsafe_project},
            headers=self.headers,
        )
        self.assertEqual(response.status_code, 200)
        body = response.get_json()
        self.assertEqual(body["id"], body["snapshot"]["workspaceId"])
        self.assertRegex(body["id"], r"^[\w-]{1,80}$")
        vault_path = body["entry"]["vaultPath"]
        self.assertTrue(os.path.isfile(vault_path))
        self.assertTrue(os.path.abspath(vault_path).startswith(os.path.join(self.temp_dir, "workspaces")))

        bad_ext = os.path.join(self.temp_dir, "project.txt")
        with open(bad_ext, "w", encoding="utf-8") as fh:
            fh.write('{"data": {}}')
        rejected = self.client.post(
            "/api/workspace_load",
            json={"filePath": bad_ext},
            headers=self.headers,
        )
        self.assertEqual(rejected.status_code, 400)


class LibrarySecurityTests(unittest.TestCase):
    def setUp(self):
        self.temp_dir = tempfile.mkdtemp()
        self.library_root = os.path.join(self.temp_dir, "library_root")
        os.makedirs(self.library_root, exist_ok=True)
        self.patchers = [
            patch.object(library_routes, "BASE_DIR", self.temp_dir),
            patch.object(helpers_module, "BASE_DIR", self.temp_dir),
            patch.object(
                library_routes,
                "load_library_config",
                return_value={
                    "activeLibraryId": "personal",
                    "libraries": [{"id": "personal", "name": "Test", "path": self.library_root}],
                },
            ),
        ]
        for patcher in self.patchers:
            patcher.start()
        self.app = Flask(__name__)
        self.app.config.update(TESTING=True)
        self.app.register_blueprint(library_bp)
        self.client = self.app.test_client()

    def tearDown(self):
        for patcher in self.patchers:
            patcher.stop()
        shutil.rmtree(self.temp_dir, ignore_errors=True)

    def test_smart_trash_rejects_file_outside_library_root(self):
        inside = os.path.join(self.library_root, "inside.dwg")
        outside = os.path.join(self.temp_dir, "outside.dwg")
        for path in (inside, outside):
            with open(path, "w", encoding="utf-8") as fh:
                fh.write("x")

        response = self.client.post("/api/smart_trash", json={"filepaths": [inside, outside]})
        self.assertEqual(response.status_code, 200)
        body = response.get_json()
        self.assertEqual(body["count"], 1)
        self.assertTrue(body["errors"])
        self.assertFalse(os.path.exists(inside))
        self.assertTrue(os.path.exists(outside))
        trash_dir = os.path.join(self.temp_dir, "library_source", ".kjl_trash")
        self.assertTrue(any(name.endswith("inside.dwg") for name in os.listdir(trash_dir)))

    def test_export_library_assets_rejects_outside_source(self):
        inside = os.path.join(self.library_root, "asset.dwg")
        outside = os.path.join(self.temp_dir, "outside.dwg")
        dest_dir = os.path.join(self.temp_dir, "export_dest")
        os.makedirs(dest_dir, exist_ok=True)
        for path in (inside, outside):
            with open(path, "w", encoding="utf-8") as fh:
                fh.write("x")

        response = self.client.post(
            "/api/export_library_assets",
            json={"paths": [inside, outside], "destDir": dest_dir},
        )
        self.assertEqual(response.status_code, 200)
        body = response.get_json()
        self.assertEqual(len(body["exported"]), 1)
        self.assertTrue(body["errors"])
        self.assertTrue(os.path.isfile(os.path.join(dest_dir, "asset.dwg")))
        self.assertFalse(os.path.exists(os.path.join(dest_dir, "outside.dwg")))

    def test_export_library_assets_rejects_system_destination(self):
        inside = os.path.join(self.library_root, "asset.dwg")
        with open(inside, "w", encoding="utf-8") as fh:
            fh.write("x")
        if os.name == "nt":
            dest_dir = os.environ.get("SystemRoot", "C:\\Windows")
        else:
            dest_dir = "/usr/bin"
        if not os.path.isdir(dest_dir) or is_safe_browse_path(dest_dir):
            self.skipTest("System destination unavailable")
        response = self.client.post(
            "/api/export_library_assets",
            json={"paths": [inside], "destDir": dest_dir},
        )
        self.assertEqual(response.status_code, 403)


class CounterExportSecurityTests(unittest.TestCase):
    def setUp(self):
        self.temp_dir = tempfile.mkdtemp()
        self.app = Flask(__name__)
        self.app.config.update(TESTING=True)

    def tearDown(self):
        shutil.rmtree(self.temp_dir, ignore_errors=True)

    def _call(self, payload):
        with patch.object(cad_routes, "_resolve_block_coordinates", return_value=([], {}, [])):
            with self.app.test_request_context(json=payload):
                result = cad_routes.api_export_counter_excel()
        if isinstance(result, tuple):
            return result
        return result, 200

    def test_counter_export_rejects_disallowed_extension(self):
        target = os.path.join(self.temp_dir, "notes.txt")
        response, status = self._call({"data": [], "savePath": target})
        self.assertEqual(status, 400)
        self.assertFalse(response.get_json()["success"])
        self.assertFalse(os.path.exists(target))

    def test_counter_export_accepts_csv_extension(self):
        target = os.path.join(self.temp_dir, "counts.csv")
        response, status = self._call({
            "data": [{"name": "LAMPE", "count": 1, "type": "Static"}],
            "savePath": target,
        })
        self.assertEqual(status, 200)
        self.assertTrue(response.get_json()["success"])
        self.assertTrue(os.path.isfile(target))


if __name__ == "__main__":
    unittest.main()
