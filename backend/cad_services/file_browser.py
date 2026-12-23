"""Safe local filesystem browsing used by CAD file and library pickers."""
from __future__ import annotations

import os
import sys
from datetime import datetime

from backend.helpers import (
    LIBRARY_IMPORT_EXTENSIONS,
    is_hidden_entry,
    is_safe_browse_path,
)
from backend.cad_services.errors import ServiceError


class FileBrowserService:
    """Lists local directories after enforcing the shared browse-safety policy."""

    CAD_EXTENSIONS = {".dwg", ".dxf"}

    def __init__(
        self,
        safe_path=is_safe_browse_path,
        hidden_entry=is_hidden_entry,
        library_extensions=None,
    ):
        self._safe_path = safe_path
        self._hidden_entry = hidden_entry
        self._library_extensions = set(library_extensions or LIBRARY_IMPORT_EXTENSIONS)

    def _validated_directory(
        self,
        raw_path,
        *,
        default_home: bool,
        expand_user: bool,
    ) -> str:
        path = str(raw_path or "").strip()
        if not path and default_home:
            path = os.path.expanduser("~")
        try:
            if expand_user:
                path = os.path.expanduser(path)
            path = os.path.abspath(path)
        except Exception as exc:
            raise ServiceError("Chemin invalide.", 400) from exc
        if not self._safe_path(path):
            raise ServiceError("Accès refusé à ce dossier système.", 403)
        if not os.path.isdir(path):
            raise ServiceError("Dossier introuvable.", 404)
        return path

    def _scan_entries(
        self,
        path: str,
        *,
        case_insensitive_sort: bool = False,
        include_navigation: bool = False,
        include_cad_files: bool = False,
        cad_extensions: set[str] | None = None,
        flag_cad_files: bool = False,
    ) -> tuple[list[dict], list[dict], list[dict]]:
        entries: list[dict] = []
        directories: list[dict] = []
        files: list[dict] = []
        cad_exts = cad_extensions or self.CAD_EXTENSIONS
        try:
            names = os.listdir(path)
            names = sorted(names, key=str.lower if case_insensitive_sort else None)
            for name in names:
                if self._hidden_entry(name):
                    continue
                full = os.path.join(path, name)
                try:
                    st = os.stat(full)
                except OSError:
                    continue
                is_dir = os.path.isdir(full)
                is_file = os.path.isfile(full)
                extension = os.path.splitext(name)[1].lower()
                entry = {
                    "name": name,
                    "path": full,
                    "isDir": is_dir,
                    "size": int(st.st_size) if is_file else 0,
                    "modified": datetime.fromtimestamp(st.st_mtime).isoformat(),
                }
                if flag_cad_files:
                    entry["isCadFile"] = extension in self._library_extensions and is_file
                entries.append(entry)
                if include_navigation:
                    if is_dir:
                        directories.append({"name": name, "path": full})
                    elif include_cad_files and extension in cad_exts:
                        files.append({"name": name, "path": full})
        except Exception as exc:
            raise ServiceError(f"Lecture du dossier impossible : {exc}", 400) from exc
        return entries, directories, files

    def quick_places(self) -> list[dict[str, str]]:
        home = os.path.expanduser("~")
        candidates = [
            ("Bureau", os.path.join(home, "Desktop")),
            ("Documents", os.path.join(home, "Documents")),
            ("Téléchargements", os.path.join(home, "Downloads")),
        ]
        places = [
            {"name": name, "path": folder}
            for name, folder in candidates
            if os.path.isdir(folder) and self._safe_path(folder)
        ]
        if not places and os.path.isdir(home) and self._safe_path(home):
            places.append({"name": "Dossier personnel", "path": home})
        return places

    def drives(self) -> list[dict[str, str]]:
        if sys.platform == "win32":
            drives = []
            for code in range(ord("A"), ord("Z") + 1):
                letter = chr(code)
                root = f"{letter}:\\"
                if os.path.exists(root):
                    drives.append({"name": f"{letter}:", "path": root})
            return drives
        return [{"name": "/", "path": "/"}] if self._safe_path("/") else []

    def browse(self, raw_path) -> dict:
        """Lists one directory with the standard entry shape."""
        path = self._validated_directory(raw_path, default_home=True, expand_user=False)
        entries, _, _ = self._scan_entries(path)
        return {"path": path, "entries": entries}

    def browse_filesystem(self, raw_path, include_files: bool = False) -> dict:
        """Lists a directory plus navigation metadata for the filesystem browser."""
        quick_places = self.quick_places()
        drives = self.drives()
        raw_path = str(raw_path or "").strip()
        if not raw_path:
            return {
                "path": "",
                "currentPath": "",
                "parentPath": "",
                "quickPlaces": quick_places,
                "drives": drives,
                "directories": [],
                "files": [],
                "entries": [],
            }
        path = self._validated_directory(raw_path, default_home=False, expand_user=True)
        entries, directories, files = self._scan_entries(
            path,
            case_insensitive_sort=True,
            include_navigation=True,
            include_cad_files=include_files,
        )
        parent_path = os.path.dirname(path)
        if parent_path == path:
            parent_path = ""
        return {
            "path": path,
            "currentPath": path,
            "parentPath": parent_path,
            "quickPlaces": quick_places,
            "drives": drives,
            "directories": directories,
            "files": files,
            "entries": entries,
        }

    def browse_library_folder(self, raw_path) -> dict:
        """Lists library candidates with the CAD/import flag per entry."""
        path = self._validated_directory(raw_path, default_home=True, expand_user=False)
        entries, _, _ = self._scan_entries(path, flag_cad_files=True)
        return {"path": path, "entries": entries}
