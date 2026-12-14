"""Unit tests for backend services module."""
import os
import sys
import unittest
from unittest.mock import patch, MagicMock

# Add project root to path
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))

from backend.services import cad_proxy
from cad_plugin_client import CADPluginError


class TestCADProxy(unittest.TestCase):
    """Tests for cad_proxy function."""

    def test_cad_proxy_success(self):
        """Test cad_proxy calls CAD plugin successfully."""
        with patch('backend.services.call_cad_plugin') as mock_call:
            mock_call.return_value = {"success": True, "result": "ok"}
            result = cad_proxy("cad/test", {"key": "value"})
            self.assertEqual(result["success"], True)
            mock_call.assert_called_once_with("cad/test", {"key": "value"}, timeout=60.0, method="POST")

    def test_cad_proxy_get_method(self):
        """Test cad_proxy with GET method."""
        with patch('backend.services.call_cad_plugin') as mock_call:
            mock_call.return_value = {"success": True}
            result = cad_proxy("cad/test", {"key": "value"}, method="GET")
            self.assertEqual(result["success"], True)
            # GET routes do not send a JSON body; call_cad_plugin takes (route, payload, ...)
            mock_call.assert_called_once_with("cad/test", payload=None, timeout=60.0, method="GET")

    def test_cad_proxy_custom_timeout(self):
        """Test cad_proxy with custom timeout."""
        with patch('backend.services.call_cad_plugin') as mock_call:
            mock_call.return_value = {"success": True}
            result = cad_proxy("cad/test", {}, timeout=30.0)
            mock_call.assert_called_once_with("cad/test", {}, timeout=30.0, method="POST")

    def test_cad_proxy_error_handling(self):
        """Test cad_proxy handles CADPluginError."""
        with patch('backend.services.call_cad_plugin') as mock_call:
            mock_call.side_effect = CADPluginError("Test error", status_code=500)
            with self.assertRaises(CADPluginError) as context:
                cad_proxy("cad/test", {})
            self.assertEqual(context.exception.status_code, 500)
            self.assertIn("Test error", str(context.exception))

    def test_cad_proxy_generic_error(self):
        """Test cad_proxy handles generic exceptions."""
        with patch('backend.services.call_cad_plugin') as mock_call:
            mock_call.side_effect = Exception("Generic error")
            with self.assertRaises(CADPluginError) as context:
                cad_proxy("cad/test", {})
            self.assertEqual(context.exception.status_code, 500)
            self.assertIn("Generic error", str(context.exception))

    def test_cad_proxy_error_prefix(self):
        """Test cad_proxy logs error with prefix."""
        with patch('backend.services.call_cad_plugin') as mock_call:
            with patch('backend.services.cad_logger') as mock_logger:
                mock_call.side_effect = CADPluginError("Test error", status_code=500)
                with self.assertRaises(CADPluginError):
                    cad_proxy("cad/test", {}, error_prefix="Custom prefix")
                mock_logger.error.assert_called_once()
                call_args = mock_logger.error.call_args
                self.assertIn("Custom prefix", call_args[0][1])


if __name__ == '__main__':
    unittest.main()
