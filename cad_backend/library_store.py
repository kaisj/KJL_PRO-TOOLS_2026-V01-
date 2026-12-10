"""Library storage/config domain (OOP)."""
from __future__ import annotations

import hashlib
import json
import os
from datetime import datetime


class LibraryStore:
    """Manages local library folders, metadata indexes, and asset scanning."""

    CAD_EXTENSIONS = (".dwg", ".dxf", ".dwf")

    def __init__(self, base_dir: str):
        self.base_dir = base_dir
        self.config_file = os.path.join(base_dir, ".kjl_library_config.json")
        self.default_library_dir = os.path.join(base_dir, "library_source")
        os.makedirs(self.default_library_dir, exist_ok=True)

    @staticmethod
    def is_within_root(root: str, target: str) -> bool:
        try:
            root_norm = os.path.normcase(os.path.abspath(root))
            target_norm = os.path.normcase(os.path.abspath(target))
            return os.path.commonpath([root_norm, target_norm]) == root_norm
        except ValueError:
            return False

    def _default_config(self) -> dict:
        os.makedirs(self.default_library_dir, exist_ok=True)
        return {
            "activeLibraryId": "default_local",
            "libraries": [
                {
                    "id": "default_local",
                    "name": "Bibliothèque KJL (locale)",
                    "path": os.path.abspath(self.default_library_dir),
                    "isDefault": True,
                    "createdAt": datetime.now().isoformat(),
                }
            ],
        }

    def save_config(self, config: dict) -> bool:
        try:
            with open(self.config_file, "w", encoding="utf-8") as f:
                json.dump(config, f, ensure_ascii=False, indent=2)
            return True
        except Exception as e:
            print(f"Error saving library config: {e}")
            return False

    def load_config(self) -> dict:
        os.makedirs(self.default_library_dir, exist_ok=True)
        if not os.path.exists(self.config_file):
            cfg = self._default_config()
            self.save_config(cfg)
            return cfg
        try:
            with open(self.config_file, "r", encoding="utf-8") as f:
                cfg = json.load(f)
        except Exception:
            cfg = self._default_config()
        if not isinstance(cfg, dict):
            cfg = self._default_config()
        libs = cfg.get("libraries")
        if not isinstance(libs, list) or len(libs) == 0:
            cfg = self._default_config()
            self.save_config(cfg)
            return cfg
        cleaned = []
        seen_ids = set()
        for item in libs:
            if not isinstance(item, dict):
                continue
            raw_path = str(item.get("path") or "").strip()
            if not raw_path:
                continue
            lib_id = str(item.get("id") or "").strip() or f"lib_{abs(hash(raw_path))}"
            if lib_id in seen_ids:
                continue
            seen_ids.add(lib_id)
            abs_path = os.path.abspath(raw_path)
            name = str(item.get("name") or "").strip() or os.path.basename(abs_path) or abs_path
            cleaned.append({
                "id": lib_id,
                "name": name,
                "path": abs_path,
                "isDefault": bool(item.get("isDefault", False)),
                "createdAt": str(item.get("createdAt") or datetime.now().isoformat()),
                "updatedAt": str(item.get("updatedAt") or ""),
            })
        if not cleaned:
            cfg = self._default_config()
            self.save_config(cfg)
            return cfg
        active_id = str(cfg.get("activeLibraryId") or "").strip()
        valid_ids = {lib["id"] for lib in cleaned}
        if active_id not in valid_ids:
            active_id = cleaned[0]["id"]
        normalized = {"activeLibraryId": active_id, "libraries": cleaned}
        self.save_config(normalized)
        return normalized

    def enrich_entry(self, entry: dict) -> dict:
        path = os.path.abspath(str(entry.get("path") or ""))
        return {
            "id": str(entry.get("id") or ""),
            "name": str(entry.get("name") or os.path.basename(path) or path),
            "path": path,
            "isDefault": bool(entry.get("isDefault", False)),
            "exists": os.path.isdir(path),
        }

    def payload(self) -> dict:
        cfg = self.load_config()
        entries = [self.enrich_entry(lib) for lib in cfg.get("libraries", [])]
        active_id = str(cfg.get("activeLibraryId") or "")
        active = next((e for e in entries if e["id"] == active_id), (entries[0] if entries else None))
        return {
            "success": True,
            "activeLibraryId": active["id"] if active else "",
            "activePath": active["path"] if active else "",
            "libraries": entries,
        }

    def get_active_entry(self, library_id: str | None = None) -> dict | None:
        cfg = self.load_config()
        libs = cfg.get("libraries", [])
        requested = str(library_id or cfg.get("activeLibraryId") or "").strip()
        for lib in libs:
            if str(lib.get("id")) == requested:
                return self.enrich_entry(lib)
        return self.enrich_entry(libs[0]) if libs else None

    def get_allowed_roots(self) -> list[str]:
        cfg = self.load_config()
        roots = []
        for lib in cfg.get("libraries", []):
            root = os.path.abspath(str(lib.get("path") or ""))
            if root and root not in roots:
                roots.append(root)
        default_root = os.path.abspath(self.default_library_dir)
        if default_root not in roots:
            roots.append(default_root)
        return roots

    @staticmethod
    def read_json(path: str, default):
        if os.path.exists(path):
            try:
                with open(path, "r", encoding="utf-8") as f:
                    return json.load(f)
            except Exception:
                pass
        return default

    @staticmethod
    def write_json(path: str, data) -> bool:
        try:
            with open(path, "w", encoding="utf-8") as f:
                json.dump(data, f, ensure_ascii=False, indent=2)
            return True
        except Exception:
            return False

    @staticmethod
    def asset_storage_key(filepath: str) -> str:
        return os.path.abspath(filepath).replace("\\", "/").lower()

    @staticmethod
    def _rewrite_path_prefix(value, old_dir: str, new_dir: str):
        if isinstance(value, str):
            norm_value = os.path.abspath(value)
            if norm_value == old_dir:
                return new_dir
            old_prefix = old_dir + os.sep
            if norm_value.startswith(old_prefix):
                return new_dir + norm_value[len(old_dir):]
            return value
        if isinstance(value, list):
            return [LibraryStore._rewrite_path_prefix(item, old_dir, new_dir) for item in value]
        if isinstance(value, dict):
            return {k: LibraryStore._rewrite_path_prefix(v, old_dir, new_dir) for k, v in value.items()}
        return value

    def remap_library_metadata(self, old_dir: str, new_dir: str) -> None:
        old_abs = os.path.abspath(old_dir)
        new_abs = os.path.abspath(new_dir)
        if old_abs == new_abs:
            return
        mapping_files = [
            ("usage_counters.json", dict),
            ("tags.json", dict),
            ("favorites.json", list),
            ("insertion_history.json", list),
            ("version_history.json", dict),
        ]
        for filename, expected_type in mapping_files:
            path = os.path.join(self.base_dir, filename)
            data = self.read_json(path, expected_type())
            remapped = self._rewrite_path_prefix(data, old_abs, new_abs)
            if remapped != data:
                self.write_json(path, remapped)
        collections_path = os.path.join(self.default_library_dir, ".kjl_collections.json")
        collections = self.read_json(collections_path, [])
        remapped_collections = self._rewrite_path_prefix(collections, old_abs, new_abs)
        if remapped_collections != collections:
            self.write_json(collections_path, remapped_collections)

    @staticmethod
    def file_md5(filepath: str) -> str | None:
        try:
            hash_md5 = hashlib.md5()
            with open(filepath, "rb") as f:
                for chunk in iter(lambda: f.read(4096), b""):
                    hash_md5.update(chunk)
            return hash_md5.hexdigest()
        except Exception:
            return None

    @staticmethod
    def file_sha256(filepath: str) -> str | None:
        try:
            hasher = hashlib.sha256()
            with open(filepath, "rb") as f:
                for chunk in iter(lambda: f.read(1024 * 1024), b""):
                    hasher.update(chunk)
            return hasher.hexdigest()
        except Exception:
            return None

    def get_file_tags(self, filepath: str, tags_index: dict | None = None) -> list:
        filename = os.path.basename(filepath)
        if tags_index is None:
            tags_path = os.path.join(os.path.dirname(filepath), "tags.json")
            tags_index = self.read_json(tags_path, {})
        if not isinstance(tags_index, dict):
            return []
        raw = tags_index.get(filename, [])
        if not isinstance(raw, list):
            return []
        return [str(tag).strip() for tag in raw if str(tag).strip()]

    def iter_library_files(self, extensions=None, root_dir: str | None = None):
        exts = extensions or self.CAD_EXTENSIONS
        scan_dir = os.path.abspath(root_dir) if root_dir else os.path.abspath(self.default_library_dir)
        if not os.path.exists(scan_dir):
            return
        for root, _, files in os.walk(scan_dir):
            if ".kjl_trash" in root:
                continue
            for name in files:
                if name.lower().endswith(exts):
                    yield os.path.join(root, name)

    @staticmethod
    def format_size(size_bytes: int) -> str:
        if size_bytes < 1024 * 1024:
            return f"{size_bytes / 1024:.1f} Ko"
        return f"{size_bytes / (1024 * 1024):.1f} Mo"

    def library_asset_records(self, library_id: str | None = None, all_libraries: bool = False) -> list[dict]:
        favorites = self.read_json(os.path.join(self.base_dir, "favorites.json"), [])
        favorite_set = {str(item) for item in favorites}
        active = self.get_active_entry(library_id=library_id)
        active_path = active["path"] if active else os.path.abspath(self.default_library_dir)
        libraries = self.load_config().get("libraries", []) if all_libraries else ([active] if active else [])
        out = []
        for lib in libraries:
            if not lib:
                continue
            info = self.enrich_entry(lib)
            root_dir = info["path"]
            if not os.path.isdir(root_dir):
                continue
            for filepath in self.iter_library_files(root_dir=root_dir):
                if not os.path.isfile(filepath):
                    continue
                stat = os.stat(filepath)
                abs_path = os.path.abspath(filepath)
                storage_key = self.asset_storage_key(abs_path)
                md5 = self.file_md5(abs_path) or ""
                out.append({
                    "id": storage_key,
                    "name": os.path.basename(abs_path),
                    "path": abs_path.replace("\\", "/"),
                    "storageKey": storage_key,
                    "folderPath": os.path.dirname(abs_path).replace("\\", "/"),
                    "rootPath": root_dir.replace("\\", "/"),
                    "activeRootPath": active_path.replace("\\", "/"),
                    "libraryId": info["id"],
                    "libraryName": info["name"],
                    "libraryPath": root_dir.replace("\\", "/"),
                    "size": stat.st_size,
                    "sizeLabel": self.format_size(stat.st_size),
                    "date": datetime.fromtimestamp(stat.st_mtime).strftime("%d/%m/%Y"),
                    "type": "dwg" if abs_path.lower().endswith(".dwg") else "dxf",
                    "favorite": storage_key in favorite_set,
                    "md5": md5,
                    "hash": md5,
                })
        out.sort(key=lambda r: (str(r.get("name") or "").lower(), str(r.get("path") or "").lower()))
        for r in out:
            r["isInActiveLibrary"] = self.asset_storage_key(r["rootPath"]) == self.asset_storage_key(active_path)
        return out
