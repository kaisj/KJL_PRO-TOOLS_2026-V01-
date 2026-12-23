"""Helper functions for path validation, file I/O, and library management."""
from __future__ import annotations

import hashlib
import json
import os
import platform
import subprocess
import sys
import threading
import time
from datetime import datetime
from typing import Any

from flask import jsonify

from backend.state import BASE_DIR, STATE_LOCK, WATCHDOG_STATE, cad_logger, library_store, preview_cache

ALLOWED_READ_EXTENSIONS = {
    ".dwg", ".dxf", ".bak", ".dwl", ".dwl2", ".txt", ".csv",
    ".pdf", ".png", ".jpg", ".jpeg", ".gif", ".bmp", ".webp", ".tif", ".tiff", ".svg",
}
BLOCKED_BROWSE_PATHS = {
    "c:\\windows", "c:\\windows\\system32", "c:\\windows\\syswow64",
    "c:\\program files", "c:\\program files (x86)", "c:\\programdata",
    "/windows", "/system", "/usr", "/etc", "/bin", "/sbin", "/lib", "/lib64",
}

LIBRARY_IMPORT_EXTENSIONS = {".dwg", ".dxf", ".jpeg", ".jpg", ".png", ".pdf", ".txt", ".csv"}


def is_within_root(path: str, root: str) -> bool:
    try:
        target = os.path.normcase(os.path.abspath(path))
        base = os.path.normcase(os.path.abspath(root))
        return os.path.commonpath([target, base]) == base
    except Exception:
        return False


def validate_file_extension(filepath: str, allowed_extensions: set | None = None) -> bool:
    ext = os.path.splitext(filepath)[1].lower()
    allowed = allowed_extensions or ALLOWED_READ_EXTENSIONS
    return ext in allowed


def api_error(message: str, status_code: int = 400):
    return jsonify({"success": False, "error": message}), status_code


def load_json_file(path: str, default: Any = None):
    full_path = os.path.join(BASE_DIR, path)
    if os.path.exists(full_path):
        with open(full_path, "r", encoding="utf-8") as f:
            try:
                return json.load(f)
            except json.JSONDecodeError:
                return default if default is not None else {}
    return default if default is not None else {}


def save_json_file(path: str, data: Any) -> bool:
    full_path = os.path.join(BASE_DIR, path)
    directory = os.path.dirname(full_path)
    os.makedirs(directory, exist_ok=True)
    temp_path = full_path + ".tmp"
    try:
        with open(temp_path, "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, indent=2)
        os.replace(temp_path, full_path)
        return True
    except Exception as err:
        try:
            os.remove(temp_path)
        except OSError:
            pass
        cad_logger.error("LIBRARY", f"Failed to save {path}: {err}")
        return False


def format_size(size_bytes: int) -> str:
    if size_bytes < 1024:
        return f"{size_bytes} B"
    elif size_bytes < 1024 * 1024:
        return f"{size_bytes / 1024:.1f} KB"
    elif size_bytes < 1024 * 1024 * 1024:
        return f"{size_bytes / (1024 * 1024):.1f} MB"
    else:
        return f"{size_bytes / (1024 * 1024 * 1024):.2f} GB"


def build_asset_id(file_path: str) -> str:
    abs_path = os.path.abspath(file_path)
    h = hashlib.sha256(abs_path.encode("utf-8")).hexdigest()[:16]
    stem = os.path.splitext(os.path.basename(abs_path))[0]
    safe_stem = "".join(c if c.isalnum() or c in "-_" else "_" for c in stem)[:32]
    return f"asset_{h}_{safe_stem}"


def resolve_document_path(filepath: str, allowed_extensions: set | None = None) -> str:
    """Resolves a document inside the workspace or any configured library folder.

    Validates that the resolved path stays within allowed roots
    and that the file extension is permitted.
    """
    filepath = str(filepath or "").strip()
    if not filepath:
        raise ValueError("Chemin de document manquant.")

    allowed_roots = get_allowed_library_roots()
    candidates = []

    if os.path.isabs(filepath):
        candidates.append(os.path.abspath(filepath))
    else:
        for root in allowed_roots:
            candidates.append(os.path.abspath(os.path.join(root, filepath)))
        candidates.append(os.path.abspath(os.path.join(DEFAULT_LIBRARY_DIR, filepath)))

    for candidate in candidates:
        if not os.path.isfile(candidate):
            continue
        if not any(is_within_root(candidate, root) for root in allowed_roots):
            continue
        if not validate_file_extension(candidate, allowed_extensions):
            continue
        try:
            real_candidate = os.path.realpath(candidate)
            if not any(is_within_root(real_candidate, os.path.realpath(root)) for root in allowed_roots):
                continue
        except Exception:
            continue
        return candidate

    raise FileNotFoundError(f"Document introuvable dans les dossiers autorisés : {filepath}")


def resolve_folder_asset_key(raw_value: str) -> str:
    candidate = str(raw_value or "").strip()
    if not candidate:
        return ""

    normalized = candidate.replace("\\", "/")
    if normalized.lower().startswith("folder:"):
        return normalized[7:]

    try:
        abs_path = os.path.abspath(candidate)
        for cfg in library_store.get_libraries().values():
            root = str(cfg.get("local_path") or "")
            if root and is_within_root(abs_path, root):
                return "folder:" + abs_path.replace("\\", "/")
    except Exception:
        pass
    return candidate


def find_library_by_folder_path(folder_path: str) -> tuple[str, dict] | tuple[None, None]:
    try:
        abs_folder = os.path.abspath(folder_path)
    except Exception:
        return None, None
    for lib_id, cfg in library_store.get_libraries().items():
        root = str(cfg.get("local_path") or "")
        if root and is_within_root(abs_folder, root):
            return lib_id, cfg
    return None, None


def resolve_collection_asset_path(key_or_path: str) -> tuple[str | None, str]:
    candidate = str(key_or_path or "").strip()
    if not candidate:
        return None, ""

    if candidate.startswith("folder:"):
        raw_folder = candidate[7:]
        try:
            abs_folder = os.path.abspath(raw_folder)
        except Exception:
            return None, ""
        if os.path.isdir(abs_folder) and is_safe_browse_path(abs_folder):
            return abs_folder, "folder"
        return None, "folder"

    abs_path = os.path.abspath(candidate)
    if os.path.exists(abs_path):
        try:
            resolved = resolve_document_path(abs_path)
            return resolved, "file"
        except Exception:
            pass
    return abs_path, "file"


def resolve_asset_storage_path(raw_path: str) -> str:
    candidate = str(raw_path or "").strip()
    if not candidate:
        return ""
    if candidate.startswith("folder:"):
        return candidate
    try:
        return os.path.abspath(candidate)
    except Exception:
        return candidate


def asset_storage_key(raw_path: str) -> str:
    candidate = str(raw_path or "").strip()
    if not candidate:
        return ""
    if candidate.startswith("folder:"):
        return candidate
    return resolve_asset_storage_path(candidate)


def is_safe_browse_path(path: str) -> bool:
    if path is None:
        return False
    try:
        raw = os.path.abspath(str(path))
    except Exception:
        return False
    if not raw:
        return False

    if sys.platform == "win32":
        blocked_paths = set(BLOCKED_BROWSE_PATHS)
        system_drive = (os.environ.get("SystemDrive") or "").strip()
        if system_drive:
            for folder in ("Windows", "Program Files", "Program Files (x86)", "ProgramData"):
                blocked_paths.add(os.path.join(system_drive + os.sep, folder))
        for env_name in ("SystemRoot", "windir", "ProgramFiles", "ProgramFiles(x86)", "ProgramData"):
            env_val = (os.environ.get(env_name) or "").strip()
            if env_val:
                blocked_paths.add(env_val)
        for blocked in blocked_paths:
            if blocked and is_within_root(raw, blocked):
                return False
        _, tail = os.path.splitdrive(raw)
        parts = [seg for seg in tail.strip("\\/").split("\\") if seg]
        if parts and parts[0].lower() in {
            "windows", "program files", "program files (x86)", "programdata",
            "$recycle.bin", "system volume information",
        }:
            return False
        return True

    parts = [seg for seg in raw.replace("\\", "/").strip("/").split("/") if seg]
    if parts and parts[0].lower() in {
        "windows", "system", "usr", "etc", "bin", "sbin", "lib", "lib64", "proc", "sys", "dev",
    }:
        return False
    return True


def is_hidden_entry(name: str) -> bool:
    if not name:
        return True
    lower = name.lower()
    return lower in {".kjl_trash", ".kjlcol", ".git", ".vscode", "node_modules", "__pycache__", ".idea"} or lower.startswith(".kjl_")


def get_file_sha256(file_path: str) -> str:
    h = hashlib.sha256()
    try:
        with open(file_path, "rb") as f:
            while True:
                chunk = f.read(65536)
                if not chunk:
                    break
                h.update(chunk)
        return h.hexdigest()
    except Exception:
        return ""


def library_asset_records(all_libraries: bool = False) -> list[dict[str, Any]]:
    records: list[dict[str, Any]] = []
    libraries = library_store.get_libraries()
    for lib_id, cfg in libraries.items():
        if not cfg.get("enabled", True):
            continue
        lib_name = cfg.get("name") or lib_id
        root = cfg.get("local_path") or ""
        if not root or not os.path.isdir(root):
            continue
        if not all_libraries and lib_id != "personal":
            continue
        for dirpath, dirnames, filenames in os.walk(root):
            dirnames[:] = [d for d in dirnames if not is_hidden_entry(d)]
            for filename in filenames:
                if is_hidden_entry(filename):
                    continue
                ext = os.path.splitext(filename)[1].lower()
                if ext not in LIBRARY_IMPORT_EXTENSIONS:
                    continue
                full_path = os.path.join(dirpath, filename)
                try:
                    st = os.stat(full_path)
                except OSError:
                    continue
                rel_path = os.path.relpath(full_path, root).replace("\\", "/")
                records.append({
                    "id": build_asset_id(full_path),
                    "path": full_path,
                    "relativePath": rel_path,
                    "name": os.path.splitext(filename)[0],
                    "filename": filename,
                    "extension": ext.lstrip("."),
                    "size": int(st.st_size),
                    "sizeFormatted": format_size(int(st.st_size)),
                    "modified": datetime.fromtimestamp(st.st_mtime).isoformat(),
                    "libraryId": lib_id,
                    "libraryName": lib_name,
                    "fullPath": full_path,
                })
    records.sort(key=lambda r: (str(r.get("libraryName") or "").lower(), str(r.get("relativePath") or "").lower()))
    return records


def path_inside_any_library_root(path: str) -> bool:
    try:
        abs_path = os.path.abspath(path)
    except Exception:
        return False
    for cfg in library_store.get_libraries().values():
        root = str(cfg.get("local_path") or "")
        if root and is_within_root(abs_path, root):
            return True
    return False


def build_library_index() -> dict[str, Any]:
    libraries = library_store.get_libraries()
    index = {"personal": [], "company": []}
    for lib_id, cfg in libraries.items():
        if lib_id not in index:
            continue
        root = cfg.get("local_path") or ""
        if not root or not os.path.isdir(root):
            index[lib_id] = []
            continue
        items = []
        for dirpath, dirnames, filenames in os.walk(root):
            dirnames[:] = [d for d in dirnames if not is_hidden_entry(d)]
            for filename in filenames:
                if is_hidden_entry(filename):
                    continue
                ext = os.path.splitext(filename)[1].lower()
                if ext not in LIBRARY_IMPORT_EXTENSIONS:
                    continue
                full_path = os.path.join(dirpath, filename)
                try:
                    st = os.stat(full_path)
                except OSError:
                    continue
                rel_path = os.path.relpath(full_path, root).replace("\\", "/")
                items.append({
                    "id": build_asset_id(full_path),
                    "path": full_path,
                    "relativePath": rel_path,
                    "name": os.path.splitext(filename)[0],
                    "filename": filename,
                    "extension": ext.lstrip("."),
                    "size": int(st.st_size),
                    "sizeFormatted": format_size(int(st.st_size)),
                    "modified": datetime.fromtimestamp(st.st_mtime).isoformat(),
                })
        items.sort(key=lambda r: str(r.get("relativePath") or "").lower())
        index[lib_id] = items
    return index


def scan_status_payload() -> dict[str, Any]:
    from backend.state import SCAN_STATE, DEFS_SCAN_STATE
    with STATE_LOCK:
        scan_copy = dict(SCAN_STATE)
        defs_copy = dict(DEFS_SCAN_STATE)
    return {
        "success": True,
        "scan": scan_copy,
        "definitionsScan": defs_copy,
    }


def definition_scan_status_payload() -> dict[str, Any]:
    from backend.state import DEFS_SCAN_STATE
    with STATE_LOCK:
        return dict(DEFS_SCAN_STATE)


def ensure_library_index(force: bool = False) -> dict[str, Any]:
    current = load_json_file(".kjl_library_index.json", {})
    index = current.get("libraries") or {}
    personal_count = len(index.get("personal") or [])
    company_count = len(index.get("company") or [])
    if not force and personal_count + company_count > 0:
        return index
    fresh = build_library_index()
    save_json_file(".kjl_library_index.json", {"libraries": fresh})
    return fresh


def probe_cad_library_state() -> dict[str, Any]:
    """Fetches live block/layer/definition data from the CAD plugin for library status."""
    try:
        from cad_plugin_client import CADPluginError, call_cad_plugin
    except Exception:
        return {"connected": False, "error": "cad_plugin_client unavailable"}

    result = {"connected": False}
    try:
        state = call_cad_plugin("cad/state", {}, timeout=3.0, method="GET")
        result["connected"] = bool(state.get("connected", True))
        result["cad_connected"] = bool(state.get("cad_connected"))
        result["active_document"] = str(state.get("active_document") or state.get("document") or "")
        result["document_path"] = str(state.get("document_path") or "")
    except Exception as err:
        result["error"] = str(err)
        return result

    for key, plugin_route, timeout in (
        ("blocks", "cad/scan_blocks", 30.0),
        ("layers", "cad/fetch_layers", 15.0),
        ("definitions", "cad/scan_block_definitions", 45.0),
    ):
        try:
            data = call_cad_plugin(plugin_route, {}, timeout=timeout, method="POST")
            if isinstance(data, list):
                result[key] = data
            elif isinstance(data, dict):
                result[key] = data.get("blocks") or data.get("layers") or data.get("definitions") or []
            else:
                result[key] = []
        except Exception:
            result[key] = []
    return result


def load_user_library_prefs() -> dict[str, Any]:
    prefs = load_json_file(".kjl_library_prefs.json", {})
    if not isinstance(prefs, dict):
        prefs = {}
    prefs.setdefault("cadLibraryRoot", "")
    prefs.setdefault("autoIncludeSubfolders", True)
    prefs.setdefault("filePatterns", ["*.dwg", "*.dxf"])
    prefs.setdefault("customFolders", [])
    return prefs


def save_user_library_prefs(prefs: dict[str, Any]) -> bool:
    return save_json_file(".kjl_library_prefs.json", prefs)


def _bring_own_dialogs_to_front(stop_event: threading.Event, title_hint: str = "") -> None:
    if sys.platform != "win32":
        return
    try:
        import win32con
        import win32gui
        import win32process
    except Exception:
        return

    pid = os.getpid()
    title_hint = (title_hint or "").lower()

    while not stop_event.is_set():
        handles: list[int] = []

        def _collect(hwnd: int, _extra: Any) -> bool:
            try:
                if not win32gui.IsWindowVisible(hwnd):
                    return True
                _, win_pid = win32process.GetWindowThreadProcessId(hwnd)
                if win_pid != pid:
                    return True
                window_title = win32gui.GetWindowText(hwnd) or ""
                is_standard_dialog = win32gui.GetClassName(hwnd) == "#32770"
                if is_standard_dialog or (title_hint and title_hint in window_title.lower()):
                    handles.append(hwnd)
            except Exception:
                pass
            return True

        try:
            win32gui.EnumWindows(_collect, None)
        except Exception:
            handles = []

        for hwnd in handles:
            try:
                iconic = bool(win32gui.IsIconic(hwnd))
                foreground = win32gui.GetForegroundWindow()
                if iconic:
                    win32gui.ShowWindow(hwnd, win32con.SW_RESTORE)
                elif foreground != hwnd:
                    win32gui.ShowWindow(hwnd, win32con.SW_SHOWNORMAL)
                if iconic or foreground != hwnd:
                    flags = win32con.SWP_NOMOVE | win32con.SWP_NOSIZE | win32con.SWP_SHOWWINDOW
                    win32gui.SetWindowPos(hwnd, win32con.HWND_TOPMOST, 0, 0, 0, 0, flags)
                    win32gui.SetWindowPos(hwnd, win32con.HWND_NOTOPMOST, 0, 0, 0, 0, flags)
                    win32gui.SetForegroundWindow(hwnd)
                    win32gui.BringWindowToTop(hwnd)
            except Exception:
                pass

        stop_event.wait(0.12)


def _pick_folder_windows(initial_dir: str, title: str) -> str | None:
    try:
        import tkinter as tk
        from tkinter import filedialog
        root = tk.Tk()
        root.withdraw()
        root.attributes("-topmost", True)
        root.update_idletasks()
        try:
            path = filedialog.askdirectory(
                title=title,
                initialdir=initial_dir or None,
                mustexist=True,
            )
        finally:
            try:
                root.destroy()
            except Exception:
                pass
        return path if path else None
    except Exception:
        return None


def _pick_folder_native(initial_dir: str = "", title: str = "Choisir un dossier") -> str | None:
    """Opens a native OS folder picker dialog and returns the selected path or None."""
    system = platform.system()
    if system == "Windows":
        stop_event = threading.Event()
        watcher = threading.Thread(
            target=_bring_own_dialogs_to_front,
            args=(stop_event, title),
            daemon=True,
        )
        watcher.start()
        try:
            return _pick_folder_windows(initial_dir, title)
        finally:
            stop_event.set()
    elif system == "Darwin":
        try:
            script = f'defaults write NSGlobalDomain NSNavLastRootDirectory "{initial_dir}" 2>/dev/null; osascript -e \'tell application "System Events" to activate\' -e \'POSIX path of (choose folder with prompt "{title}")\''
            result = subprocess.run(["osascript", "-e", script], capture_output=True, text=True, timeout=120)
            if result.returncode == 0 and result.stdout.strip():
                return result.stdout.strip().rstrip("/")
        except Exception:
            pass
        return None
    else:
        try:
            result = subprocess.run(["zenity", "--file-selection", "--directory", f"--title={title}", f"--filename={initial_dir}"], capture_output=True, text=True, timeout=120)
            if result.returncode == 0 and result.stdout.strip():
                return result.stdout.strip()
        except Exception:
            pass
        return None


def _sort_imported_assets(paths: list[str], source: str) -> tuple[list[str], list[str]]:
    supported = []
    unsupported = []
    for p in paths:
        ext = os.path.splitext(p)[1].lower()
        if ext in LIBRARY_IMPORT_EXTENSIONS:
            supported.append(p)
        else:
            unsupported.append(p)
    return supported, unsupported


def _copy_imported_asset(src_path: str, dest_root: str, asset_id: str | None = None) -> tuple[bool, str, str]:
    try:
        if not os.path.isfile(src_path):
            return False, "", f"Fichier introuvable : {src_path}"
        ext = os.path.splitext(src_path)[1].lower()
        if ext not in LIBRARY_IMPORT_EXTENSIONS:
            return False, "", f"Extension non prise en charge : {ext}"

        asset_id = asset_id or build_asset_id(src_path)
        filename = os.path.basename(src_path)
        dest_dir = os.path.join(dest_root, asset_id[:2])
        os.makedirs(dest_dir, exist_ok=True)
        dest_path = os.path.join(dest_dir, f"{asset_id}{ext}")

        import shutil
        shutil.copy2(src_path, dest_path)
        return True, dest_path, ""
    except Exception as err:
        return False, "", str(err)


def _copy_imported_polyline_group(src_path: str, dest_root: str) -> tuple[bool, str, str]:
    try:
        if not os.path.isfile(src_path):
            return False, "", f"Fichier introuvable : {src_path}"
        ext = os.path.splitext(src_path)[1].lower()
        if ext not in {".json", ".kjlpoly"}:
            return False, "", f"Extension non prise en charge : {ext}"

        group_id = hashlib.sha256(os.path.abspath(src_path).encode("utf-8")).hexdigest()[:16]
        dest_dir = os.path.join(dest_root, "polylines", group_id[:2])
        os.makedirs(dest_dir, exist_ok=True)
        dest_path = os.path.join(dest_dir, f"{group_id}{ext}")

        import shutil
        shutil.copy2(src_path, dest_path)
        return True, dest_path, ""
    except Exception as err:
        return False, "", str(err)


# =========================================================================
# LIBRARY CONFIGURATION (multi-folder library system)
# =========================================================================

LIBRARY_CONFIG_FILE = os.path.join(BASE_DIR, ".kjl_library_config.json")
DEFAULT_LIBRARY_DIR = os.path.join(BASE_DIR, "library_source")


def _default_library_config() -> dict:
    os.makedirs(DEFAULT_LIBRARY_DIR, exist_ok=True)
    return {
        "activeLibraryId": "default_local",
        "libraries": [
            {
                "id": "default_local",
                "name": "Bibliothèque KJL (locale)",
                "path": os.path.abspath(DEFAULT_LIBRARY_DIR),
                "isDefault": True,
                "createdAt": datetime.now().isoformat(),
                "updatedAt": "",
            }
        ],
    }


def save_library_config(config: dict) -> bool:
    try:
        with open(LIBRARY_CONFIG_FILE, "w", encoding="utf-8") as f:
            json.dump(config, f, ensure_ascii=False, indent=2)
        return True
    except Exception as e:
        cad_logger.error("LIBRARY", f"Error saving library config: {e}")
        return False


def load_library_config() -> dict:
    os.makedirs(DEFAULT_LIBRARY_DIR, exist_ok=True)
    if not os.path.exists(LIBRARY_CONFIG_FILE):
        cfg = _default_library_config()
        save_library_config(cfg)
        return cfg
    try:
        with open(LIBRARY_CONFIG_FILE, "r", encoding="utf-8") as f:
            cfg = json.load(f)
    except Exception:
        cfg = _default_library_config()

    if not isinstance(cfg, dict):
        cfg = _default_library_config()

    libs = cfg.get("libraries")
    if not isinstance(libs, list) or len(libs) == 0:
        cfg = _default_library_config()
        save_library_config(cfg)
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
        cfg = _default_library_config()
        save_library_config(cfg)
        return cfg

    active_id = str(cfg.get("activeLibraryId") or "").strip()
    if not any(item["id"] == active_id for item in cleaned):
        active_id = cleaned[0]["id"]

    return {"activeLibraryId": active_id, "libraries": cleaned}


def enrich_library_entry(entry: dict) -> dict:
    path = os.path.abspath(entry["path"])
    exists = os.path.isdir(path)
    return {
        **entry,
        "path": path,
        "exists": exists,
        "status": "ok" if exists else "missing",
    }


def library_config_payload() -> dict:
    cfg = load_library_config()
    enriched = [enrich_library_entry(item) for item in cfg["libraries"]]
    active = next((item for item in enriched if item["id"] == cfg["activeLibraryId"]), enriched[0] if enriched else None)
    return {
        "success": True,
        "activeLibraryId": cfg["activeLibraryId"],
        "activeLibrary": active,
        "libraries": enriched,
        "platform": platform.system(),
    }


def get_active_library_entry(library_id: str | None = None) -> dict | None:
    cfg = load_library_config()
    target_id = str(library_id or "").strip() or cfg["activeLibraryId"]
    entry = next((item for item in cfg["libraries"] if item["id"] == target_id), None)
    if entry is None and cfg["libraries"]:
        entry = cfg["libraries"][0]
    return enrich_library_entry(entry) if entry else None


def get_allowed_library_roots() -> list[str]:
    roots = [os.path.abspath(BASE_DIR)]
    seen = {os.path.normcase(roots[0])}
    cfg = load_library_config()
    for item in cfg["libraries"]:
        p = os.path.abspath(item["path"])
        norm = os.path.normcase(p)
        if norm not in seen and os.path.isdir(p):
            seen.add(norm)
            roots.append(p)
    return roots


def _rewrite_path_prefix(value, old_dir, new_dir):
    if not isinstance(value, str) or not value:
        return value, False
    val_abs = value
    if not os.path.isabs(val_abs):
        val_abs = os.path.abspath(os.path.join(DEFAULT_LIBRARY_DIR, value))
    if is_within_root(old_dir, val_abs):
        rel = os.path.relpath(val_abs, old_dir)
        updated_abs = os.path.join(new_dir, rel) if rel != "." else new_dir
        return asset_storage_key(updated_abs), True
    return value, False


def remap_library_metadata(old_dir, new_dir) -> int:
    old_abs = os.path.abspath(old_dir)
    new_abs = os.path.abspath(new_dir)
    if os.path.normcase(old_abs) == os.path.normcase(new_abs):
        return 0

    remapped = 0

    tags = load_json_file(".kjl_tags.json", {})
    if isinstance(tags, dict):
        new_tags = {}
        changed = False
        for k, v in tags.items():
            nk, hit = _rewrite_path_prefix(k, old_abs, new_abs)
            if hit:
                changed = True
                remapped += 1
            new_tags[nk] = v
        if changed:
            save_json_file(".kjl_tags.json", new_tags)

    favs = load_json_file(".kjl_favorites.json", [])
    if isinstance(favs, list):
        new_favs = []
        changed = False
        for item in favs:
            ni, hit = _rewrite_path_prefix(item, old_abs, new_abs)
            if hit:
                changed = True
                remapped += 1
            if ni not in new_favs:
                new_favs.append(ni)
        if changed:
            save_json_file(".kjl_favorites.json", new_favs)

    collections = load_json_file(".kjl_collections.json", {})
    if isinstance(collections, dict):
        changed = False
        for coll_name, items in collections.items():
            if not isinstance(items, list):
                continue
            new_items = []
            for item in items:
                ni, hit = _rewrite_path_prefix(item, old_abs, new_abs)
                if hit:
                    changed = True
                    remapped += 1
                if ni not in new_items:
                    new_items.append(ni)
            collections[coll_name] = new_items
        if changed:
            save_json_file(".kjl_collections.json", collections)

    return remapped
