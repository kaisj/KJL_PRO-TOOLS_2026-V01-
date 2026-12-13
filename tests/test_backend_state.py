"""Unit tests for backend state module."""
import os
import sys
import unittest
from unittest.mock import patch, MagicMock

# Add project root to path
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))

from backend.state import (
    BASE_DIR,
    STATE_LOCK,
    WATCHDOG_STATE,
    SCAN_STATE,
    DEFS_SCAN_STATE,
    _sync_watchdog_from_snapshot,
    cad_logger,
    library_store,
    preview_cache,
    bridge_service,
)


class TestStateModule(unittest.TestCase):
    """Tests for backend state module."""

    def test_base_dir_exists(self):
        """Test BASE_DIR is defined and exists."""
        self.assertIsNotNone(BASE_DIR)
        self.assertTrue(os.path.isdir(BASE_DIR))

    def test_state_lock_is_lock(self):
        """Test STATE_LOCK is a threading.Lock."""
        self.assertIsNotNone(STATE_LOCK)
        # Try to acquire and release
        acquired = STATE_LOCK.acquire(blocking=False)
        self.assertTrue(acquired)
        STATE_LOCK.release()

    def test_watchdog_state_structure(self):
        """Test WATCHDOG_STATE has expected keys."""
        expected_keys = [
            "running", "cad_connected", "last_error", "active_document",
            "document_path", "poll_interval_sec", "last_health_check",
            "last_scanned_blocks", "last_fetched_layers", "open_documents",
            "open_documents_error", "cad_instances"
        ]
        for key in expected_keys:
            self.assertIn(key, WATCHDOG_STATE)

    def test_scan_state_structure(self):
        """Test SCAN_STATE has expected keys."""
        expected_keys = [
            "running", "percent", "phase", "current", "total",
            "last_scan", "last_scan_blocks_count", "last_scan_defs_count"
        ]
        for key in expected_keys:
            self.assertIn(key, SCAN_STATE)

    def test_defs_scan_state_structure(self):
        """Test DEFS_SCAN_STATE has expected keys."""
        expected_keys = [
            "running", "percent", "phase", "current", "total",
            "last_scan", "last_scan_defs_count"
        ]
        for key in expected_keys:
            self.assertIn(key, DEFS_SCAN_STATE)

    def test_sync_watchdog_from_snapshot(self):
        """Test _sync_watchdog_from_snapshot updates state."""
        snapshot = {
            "active_document": "test.dwg",
            "document_path": "/path/to/test.dwg",
            "cad_connected": True,
            "poll_interval_sec": 2.0,
        }
        instances = [{"port": 5055, "pid": 1234}]

        with STATE_LOCK:
            original_state = dict(WATCHDOG_STATE)

        _sync_watchdog_from_snapshot(snapshot, instances=instances)

        with STATE_LOCK:
            self.assertEqual(WATCHDOG_STATE["active_document"], "test.dwg")
            self.assertEqual(WATCHDOG_STATE["document_path"], "/path/to/test.dwg")
            self.assertTrue(WATCHDOG_STATE["cad_connected"])
            self.assertEqual(WATCHDOG_STATE["poll_interval_sec"], 2.0)
            self.assertEqual(len(WATCHDOG_STATE["cad_instances"]), 1)

        # Restore original state
        with STATE_LOCK:
            WATCHDOG_STATE.clear()
            WATCHDOG_STATE.update(original_state)

    def test_sync_watchdog_from_snapshot_no_instances(self):
        """Test _sync_watchdog_from_snapshot without instances."""
        snapshot = {
            "active_document": "test2.dwg",
            "document_path": "/path/to/test2.dwg",
            "cad_connected": False,
        }

        with STATE_LOCK:
            original_state = dict(WATCHDOG_STATE)

        _sync_watchdog_from_snapshot(snapshot, instances=None)

        with STATE_LOCK:
            self.assertEqual(WATCHDOG_STATE["active_document"], "test2.dwg")
            self.assertFalse(WATCHDOG_STATE["cad_connected"])
            # cad_instances should not be updated
            self.assertEqual(WATCHDOG_STATE.get("cad_instances"), original_state.get("cad_instances"))

        # Restore original state
        with STATE_LOCK:
            WATCHDOG_STATE.clear()
            WATCHDOG_STATE.update(original_state)


class TestSingletons(unittest.TestCase):
    """Tests for singleton instances."""

    def test_cad_logger_exists(self):
        """Test cad_logger singleton exists."""
        self.assertIsNotNone(cad_logger)
        self.assertTrue(hasattr(cad_logger, 'log'))
        self.assertTrue(hasattr(cad_logger, 'get_recent_logs'))

    def test_library_store_exists(self):
        """Test library_store singleton exists."""
        self.assertIsNotNone(library_store)
        self.assertTrue(hasattr(library_store, 'load_config'))
        self.assertTrue(hasattr(library_store, 'save_config'))
        self.assertTrue(hasattr(library_store, 'get_allowed_roots'))

    def test_preview_cache_exists(self):
        """Test preview_cache singleton exists."""
        self.assertIsNotNone(preview_cache)
        # Check for common methods
        self.assertTrue(hasattr(preview_cache, 'resolve_db_and_keys') or hasattr(preview_cache, 'get_cached_blocks'))

    def test_bridge_service_exists(self):
        """Test bridge_service singleton exists."""
        self.assertIsNotNone(bridge_service)
        self.assertTrue(hasattr(bridge_service, 'proxy'))
        self.assertTrue(hasattr(bridge_service, 'get_watchdog_state'))


if __name__ == '__main__':
    unittest.main()
