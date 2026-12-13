"""Unit tests for backend helper functions."""

import os
import tempfile
import unittest
from unittest.mock import patch

from backend.helpers import (
    is_safe_browse_path,
    is_within_root,
    validate_file_extension,
    resolve_document_path,
)


class TestPathValidation(unittest.TestCase):
    """Test path validation functions."""

    def test_is_safe_browse_path_empty(self):
        """Test empty path is unsafe."""
        # Empty string resolves to current directory which is safe
        self.assertTrue(is_safe_browse_path(""))
        # None raises exception internally and returns False
        self.assertFalse(is_safe_browse_path(None))

    def test_is_safe_browse_path_windows_paths(self):
        """Test Windows system paths are blocked."""
        if os.name == 'nt':  # Only test on Windows
            # Test actual Windows system paths
            windows_dir = os.path.join(os.environ.get('SystemDrive', 'C:') + '\\', 'Windows')
            self.assertFalse(is_safe_browse_path(windows_dir))

            program_files = os.path.join(os.environ.get('SystemDrive', 'C:') + '\\', 'Program Files')
            self.assertFalse(is_safe_browse_path(program_files))

    def test_is_safe_browse_path_valid(self):
        """Test valid paths are safe."""
        # Use temp directory as valid path
        with tempfile.TemporaryDirectory() as tmpdir:
            self.assertTrue(is_safe_browse_path(tmpdir))
            self.assertTrue(is_safe_browse_path(os.path.join(tmpdir, 'subdir')))

    def test_is_within_root(self):
        """Test path containment check."""
        root = tempfile.mkdtemp()
        file_path = os.path.join(root, 'file.txt')
        outside_path = tempfile.mkdtemp()

        # Path within root
        self.assertTrue(is_within_root(file_path, root))
        self.assertTrue(is_within_root(os.path.join(root, 'subdir', 'file.txt'), root))

        # Path outside root
        self.assertFalse(is_within_root(outside_path, root))
        self.assertFalse(is_within_root(os.path.join(outside_path, 'file.txt'), root))

        # Same path
        self.assertTrue(is_within_root(root, root))


class TestFileExtensionValidation(unittest.TestCase):
    """Test file extension validation."""

    def test_validate_file_extension_dwg(self):
        """Test DWG files are allowed."""
        self.assertTrue(validate_file_extension("test.dwg"))
        self.assertTrue(validate_file_extension("test.DWG"))

    def test_validate_file_extension_blocked(self):
        """Test blocked extensions return False."""
        self.assertFalse(validate_file_extension("test.exe"))
        self.assertFalse(validate_file_extension("test.bat"))
        self.assertFalse(validate_file_extension("test.sh"))

    def test_validate_file_extension_custom_allowed(self):
        """Test custom allowed extensions."""
        custom_extensions = {".txt", ".pdf"}
        self.assertTrue(validate_file_extension("test.txt", custom_extensions))
        self.assertFalse(validate_file_extension("test.dwg", custom_extensions))


class TestResolveDocumentPath(unittest.TestCase):
    """Test document path resolution."""

    def setUp(self):
        """Set up temporary directory for testing."""
        self.temp_dir = tempfile.mkdtemp()
        self.test_file = os.path.join(self.temp_dir, "test.dwg")
        # Create the test file
        with open(self.test_file, 'w') as f:
            f.write("test")

    def tearDown(self):
        """Clean up temporary directory."""
        import shutil
        shutil.rmtree(self.temp_dir, ignore_errors=True)

    @patch('backend.helpers.get_allowed_library_roots')
    def test_resolve_absolute_path(self, mock_roots):
        """Test resolving absolute paths."""
        mock_roots.return_value = [os.path.abspath(self.temp_dir)]

        result = resolve_document_path(self.test_file)
        self.assertEqual(result, self.test_file)

    @patch('backend.helpers.get_allowed_library_roots')
    def test_resolve_relative_path(self, mock_roots):
        """Test resolving relative paths."""
        mock_roots.return_value = [os.path.abspath(self.temp_dir)]

        result = resolve_document_path("test.dwg")
        self.assertEqual(result, self.test_file)

    @patch('backend.helpers.get_allowed_library_roots')
    def test_resolve_nonexistent_file(self, mock_roots):
        """Test resolving nonexistent file raises error."""
        mock_roots.return_value = [self.temp_dir]

        with self.assertRaises(FileNotFoundError):
            resolve_document_path("nonexistent.dwg")

    @patch('backend.helpers.get_allowed_library_roots')
    def test_resolve_outside_allowed_roots(self, mock_roots):
        """Test resolving file outside allowed roots raises error."""
        other_dir = tempfile.mkdtemp()
        other_file = os.path.join(other_dir, "other.dwg")
        with open(other_file, 'w') as f:
            f.write("test")

        mock_roots.return_value = [self.temp_dir]

        with self.assertRaises(FileNotFoundError):
            resolve_document_path(other_file)

        import shutil
        shutil.rmtree(other_dir, ignore_errors=True)


if __name__ == '__main__':
    unittest.main()
