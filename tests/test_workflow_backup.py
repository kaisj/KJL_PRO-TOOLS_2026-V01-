"""Unit tests for Workflow Studio DWG restore points (/api/workflow_backup_*)."""
from __future__ import annotations

import json
import os
import sys
import tempfile
import shutil
import unittest
from unittest.mock import patch

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))

from flask import Flask
from backend.routes import backup_bp
import backend.routes.backup as backup_routes


class WorkflowBackupRoutesTest(unittest.TestCase):
    def setUp(self) -> None:
        self.temp_dir = tempfile.mkdtemp(prefix='kjl_backup_test_')
        self.backup_dir = os.path.join(self.temp_dir, 'backups')
        self.drawing_dir = os.path.join(self.temp_dir, 'drawings')
        os.makedirs(self.drawing_dir, exist_ok=True)
        self.drawing_path = os.path.join(self.drawing_dir, 'plan_test.dwg')
        with open(self.drawing_path, 'wb') as fh:
            fh.write(b'ORIGINAL-DWG-CONTENT')

        self.app = Flask(__name__)
        self.app.register_blueprint(backup_bp)
        self.client = self.app.test_client()

        self._patch = patch.object(backup_routes, 'BACKUP_DIR', self.backup_dir)
        self._patch.start()
        self._patch_watchdog = patch.object(backup_routes, 'WATCHDOG_STATE', {'document_path': ''})
        self._patch_watchdog.start()

    def tearDown(self) -> None:
        self._patch_watchdog.stop()
        self._patch.stop()
        shutil.rmtree(self.temp_dir, ignore_errors=True)

    def _create(self, payload: dict):
        return self.client.post('/api/workflow_backup_create', json=payload)

    def _restore(self, payload: dict):
        return self.client.post('/api/workflow_backup_restore', json=payload)

    def test_create_backup_copies_drawing_and_records_index(self) -> None:
        resp = self._create({'documentPath': self.drawing_path, 'workflowName': 'Test WF'})
        self.assertEqual(resp.status_code, 200)
        body = resp.get_json()
        self.assertTrue(body['success'])
        backup = body['backup']
        self.assertEqual(backup['originalPath'], self.drawing_path)
        self.assertEqual(backup['originalName'], 'plan_test.dwg')
        self.assertEqual(backup['workflowName'], 'Test WF')
        self.assertGreater(backup['sizeBytes'], 0)

        backup_file = os.path.join(self.backup_dir, backup['backupFile'])
        self.assertTrue(os.path.isfile(backup_file))
        with open(backup_file, 'rb') as fh:
            self.assertEqual(fh.read(), b'ORIGINAL-DWG-CONTENT')

        with open(os.path.join(self.backup_dir, '_index.json'), 'r', encoding='utf-8') as fh:
            index = json.load(fh)
        self.assertEqual(len(index), 1)
        self.assertEqual(index[0]['id'], backup['id'])

    def test_create_uses_watchdog_document_path_when_not_provided(self) -> None:
        backup_routes.WATCHDOG_STATE['document_path'] = self.drawing_path
        resp = self._create({})
        self.assertEqual(resp.status_code, 200)
        self.assertTrue(resp.get_json()['success'])

    def test_create_fails_when_no_active_drawing(self) -> None:
        resp = self._create({})
        self.assertEqual(resp.status_code, 400)
        self.assertFalse(resp.get_json()['success'])

    def test_create_rejects_non_drawing_extension(self) -> None:
        txt_path = os.path.join(self.drawing_dir, 'notes.txt')
        with open(txt_path, 'w', encoding='utf-8') as fh:
            fh.write('hello')
        resp = self._create({'documentPath': txt_path})
        self.assertEqual(resp.status_code, 400)

    def test_create_fails_when_drawing_missing_on_disk(self) -> None:
        resp = self._create({'documentPath': os.path.join(self.drawing_dir, 'absent.dwg')})
        self.assertEqual(resp.status_code, 404)

    def test_restore_overwrites_drawing_with_backup_content(self) -> None:
        created = self._create({'documentPath': self.drawing_path}).get_json()
        backup_id = created['backup']['id']

        with open(self.drawing_path, 'wb') as fh:
            fh.write(b'MODIFIED-BY-WORKFLOW')

        resp = self._restore({'backupId': backup_id})
        self.assertEqual(resp.status_code, 200)
        body = resp.get_json()
        self.assertTrue(body['success'])
        self.assertEqual(body['restoredPath'], self.drawing_path)

        with open(self.drawing_path, 'rb') as fh:
            self.assertEqual(fh.read(), b'ORIGINAL-DWG-CONTENT')

    def test_restore_unknown_id_returns_404(self) -> None:
        resp = self._restore({'backupId': 'does-not-exist'})
        self.assertEqual(resp.status_code, 404)

    def test_restore_missing_backup_id_returns_400(self) -> None:
        resp = self._restore({})
        self.assertEqual(resp.status_code, 400)

    def test_prune_keeps_only_max_backups(self) -> None:
        with patch.object(backup_routes, 'MAX_BACKUPS', 2):
            ids = []
            for _ in range(3):
                body = self._create({'documentPath': self.drawing_path}).get_json()
                ids.append(body['backup']['id'])

        with open(os.path.join(self.backup_dir, '_index.json'), 'r', encoding='utf-8') as fh:
            index = json.load(fh)
        self.assertEqual(len(index), 2)
        self.assertIn(index[0]['id'], ids)
        self.assertIn(index[1]['id'], ids)
        backup_files = [f for f in os.listdir(self.backup_dir) if f != '_index.json']
        self.assertEqual(len(backup_files), 2)


if __name__ == '__main__':
    unittest.main()
