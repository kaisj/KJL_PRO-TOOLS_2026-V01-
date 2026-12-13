"""Unit tests for cad_backend modules."""
import os
import sys
import tempfile
import unittest
from unittest.mock import patch, MagicMock

# Add project root to path
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))

from cad_backend.logger import CADLogger
from cad_backend.library_store import LibraryStore
from cad_backend.bridge_service import BridgeService


class TestCADLogger(unittest.TestCase):
    """Tests for CADLogger."""

    def setUp(self):
        self.temp_dir = tempfile.mkdtemp()
        self.logger = CADLogger(log_dir=self.temp_dir)

    def tearDown(self):
        import shutil
        shutil.rmtree(self.temp_dir, ignore_errors=True)

    def test_log_files_created_on_first_log(self):
        """Test that log files are created on first log call."""
        self.logger.log("INFO", "TEST", "Test message")
        self.assertTrue(os.path.exists(self.logger.com_log_file))
        # insert_log_file is only created when insert=True
        self.logger.log("INFO", "TEST", "Test insert", to_insertion_log=True)
        self.assertTrue(os.path.exists(self.logger.insert_log_file))

    def test_log_adds_to_history(self):
        """Test that log() adds entries to history."""
        self.logger.log("INFO", "TEST", "Test message")
        self.assertEqual(len(self.logger.history), 1)
        self.assertEqual(self.logger.history[0]["level"], "info")
        self.assertEqual(self.logger.history[0]["layer"], "TEST")
        self.assertEqual(self.logger.history[0]["message"], "Test message")

    def test_log_respects_max_history(self):
        """Test that history is capped at max_history."""
        for i in range(350):
            self.logger.log("INFO", "TEST", f"Message {i}")
        self.assertEqual(len(self.logger.history), 300)

    def test_get_recent_logs(self):
        """Test get_recent_logs returns recent entries."""
        for i in range(10):
            self.logger.log("INFO", "TEST", f"Message {i}")
        logs = self.logger.get_recent_logs(limit=5)
        self.assertEqual(len(logs), 5)
        self.assertEqual(logs[-1]["message"], "Message 9")

    def test_clear(self):
        """Test clear() empties history."""
        self.logger.log("INFO", "TEST", "Test message")
        self.logger.clear()
        self.assertEqual(len(self.logger.history), 0)

    def test_serialize(self):
        """Test serialize() logs JSON data."""
        data = {"key": "value", "number": 42}
        self.logger.serialize("Test", data)
        self.assertEqual(len(self.logger.history), 1)
        self.assertIn("Test", self.logger.history[0]["message"])

    def test_success(self):
        """Test success() logs success message."""
        self.logger.success("TEST", "Success message")
        self.assertEqual(len(self.logger.history), 1)
        self.assertEqual(self.logger.history[0]["level"], "success")

    def test_error(self):
        """Test error() logs error message."""
        self.logger.error("TEST", "Error message")
        self.assertEqual(len(self.logger.history), 1)
        self.assertEqual(self.logger.history[0]["level"], "error")

    def test_info(self):
        """Test info() logs info message."""
        self.logger.info("TEST", "Info message")
        self.assertEqual(len(self.logger.history), 1)
        self.assertEqual(self.logger.history[0]["level"], "info")


class TestLibraryStore(unittest.TestCase):
    """Tests for LibraryStore."""

    def setUp(self):
        self.temp_dir = tempfile.mkdtemp()
        self.store = LibraryStore(base_dir=self.temp_dir)

    def tearDown(self):
        import shutil
        shutil.rmtree(self.temp_dir, ignore_errors=True)

    def test_init_creates_default_library(self):
        """Test that default library is created."""
        config = self.store.load_config()
        self.assertIn("libraries", config)
        self.assertTrue(len(config["libraries"]) > 0)

    def test_load_config(self):
        """Test load_config returns dict."""
        config = self.store.load_config()
        self.assertIsInstance(config, dict)
        self.assertIn("activeLibraryId", config)
        self.assertIn("libraries", config)

    def test_save_config(self):
        """Test save_config persists config."""
        config = self.store.load_config()
        config["libraries"].append({
            "id": "test_lib",
            "name": "Test Library",
            "path": self.temp_dir,
            "isDefault": False,
            "createdAt": "2024-01-01T00:00:00",
            "updatedAt": "",
        })
        self.store.save_config(config)
        loaded = self.store.load_config()
        self.assertTrue(any(lib["id"] == "test_lib" for lib in loaded["libraries"]))

    def test_is_within_root(self):
        """Test is_within_root static method."""
        self.assertTrue(LibraryStore.is_within_root("/tmp/test", "/tmp/test/file.txt"))
        self.assertFalse(LibraryStore.is_within_root("/tmp/test", "/tmp/other/file.txt"))


class TestBridgeService(unittest.TestCase):
    """Tests for BridgeService."""

    def setUp(self):
        self.temp_dir = tempfile.mkdtemp()
        self.logger = CADLogger(log_dir=self.temp_dir)
        self.service = BridgeService(logger=self.logger, poll_interval=0.1)

    def tearDown(self):
        import shutil
        shutil.rmtree(self.temp_dir, ignore_errors=True)

    def test_init(self):
        """Test BridgeService initialization."""
        self.assertIsNotNone(self.service)
        self.assertEqual(self.service.poll_interval, 0.1)

    def test_get_watchdog_state(self):
        """Test get_watchdog_state returns dict."""
        state = self.service.get_watchdog_state()
        self.assertIsInstance(state, dict)
        self.assertIn("connected", state)
        self.assertIn("cad_state", state)

    def test_proxy_success(self):
        """Test proxy() calls CAD plugin successfully."""
        with patch('cad_backend.bridge_service.call_cad_plugin') as mock_call:
            mock_call.return_value = {"success": True, "result": "ok"}
            result = self.service.proxy("cad/test", {"key": "value"})
            self.assertEqual(result["success"], True)
            mock_call.assert_called_once()

    def test_proxy_error(self):
        """Test proxy() handles CADPluginError."""
        from cad_plugin_client import CADPluginError
        with patch('cad_backend.bridge_service.call_cad_plugin') as mock_call:
            mock_call.side_effect = CADPluginError("Test error", status_code=500)
            with self.assertRaises(CADPluginError):
                self.service.proxy("cad/test", {})

    def test_start_stop(self):
        """Test start() and stop() manage thread lifecycle."""
        self.service.start()
        self.assertIsNotNone(self.service._thread)
        # Give thread a moment to start
        import time
        time.sleep(0.2)
        self.assertTrue(self.service._thread.is_alive())
        self.service.stop()
        # Wait for thread to finish (poll_interval is 0.1s, give it extra time)
        self.service._thread.join(timeout=3.0)
        self.assertFalse(self.service._thread.is_alive())


if __name__ == '__main__':
    unittest.main()
