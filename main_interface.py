# -*- coding: utf-8 -*-
"""
KJL Pro Tools 2026 - AutoCAD Advanced Flask-based CAD Bridge 
===========================================================
Highly robust Python backend replacement for the legacy Eel system,
using an in-process .NET AutoCAD plugin and a local HTTP bridge.
No simulated data or fake CAD responses are produced by this bridge.

Author: Senior CAD Automation Developer
"""

import os
import sys
import time
import traceback
import platform
import subprocess
import shutil
import hashlib
import json
import threading
from datetime import datetime

BASE_DIR = os.path.dirname(os.path.abspath(__file__))

if platform.system() == "Linux":
    local_pydeps = os.path.join(BASE_DIR, ".pydeps_linux")
    if os.path.isdir(local_pydeps) and local_pydeps not in sys.path:
        sys.path.insert(0, local_pydeps)

from cad_plugin_client import (
    CADPluginError,
    DEFAULT_CAD_PLUGIN_URL,
    call_cad_plugin,
    discover_running_cad_instances,
    fetch_plugin_state,
    get_active_plugin_port,
    get_active_plugin_url,
    is_autocad_process_running,
    set_active_plugin_url,
)
from preview_cache import PreviewCacheManager
from cad_backend import LibraryStore, BridgeService

PREVIEW_CACHE = PreviewCacheManager(BASE_DIR)
library_store = LibraryStore(BASE_DIR)
# bridge_service instantiated after cad_logger is created (see below)

# =========================================================================
# GORGEOUS CONSOLE BANNER DESIGN
# =========================================================================
def print_banner():
    banner = r"""
  _  _    _ _      ___              _                     _ 
 | |/ /  | | |    | _ \_ _ ___   _ | |___  __ _ _ _  __ _| |
 | ' <_  | | |__  |  _/ '_/ _ \ | || / _ \/ _` | ' \/ _` |_|
 |_|\_(_)|_|____| |_| |_| \___/  \__/\___/\__,_|_||_\__,_(_)
                                                            
      ---KJL_ HIGH-END AUTOMATION CORE FOR AUTOCAD 2026_KJL ---
      --- POWERED BY FLASK + ACTIVE VEHICLE WATCHDOG ---
    """
    print(banner)
    print(f" [*] Operating System : {platform.system()} ({platform.release()})")
    print(f" [*] Python Executable: {sys.executable}")
    print(f" [*] Workspace Root  : {os.getcwd()}")
    print(" [*] Watchdog Status  : IN-PROCESS .NET BRIDGE (500ms Lock-Free Snapshot, Zero COM)")
    print("=" * 70 + "\n")

# =========================================================================
# FLASK BOOTSTRAP (MISSING DEPENDENCIES ARE REPORTED EXPLICITLY)
# =========================================================================
try:
    from flask import Flask, jsonify, request, send_from_directory, send_file
    from flask_cors import CORS
except ImportError as err:
    raise SystemExit(
        "Flask and Flask-Cors are required. Activate the intended Python "
        "environment, then run 'python -m pip install -r requirements.txt'."
    ) from err

app = Flask(__name__, static_folder="dist")

# Restrict CORS to local development origins only
CORS(app, resources={
    r"/api/*": {
        "origins": [
            "http://localhost:3000",
            "http://127.0.0.1:3000",
            "http://localhost:5173",
            "http://127.0.0.1:5173",
        ],
        "methods": ["GET", "POST", "OPTIONS"],
        "allow_headers": ["Content-Type", "Authorization"],
        "supports_credentials": True,
    }
})

# =========================================================================
# LOCAL STORAGE
# =========================================================================
os.chdir(BASE_DIR)

# =========================================================================
# THREAD-SAFE CAD BRIDGE & SERIALIZATION LOGGER
# =========================================================================
class CADLogger:
    """
    Robust logging subsystem for all AutoCAD bridge API interactions.
    Maintains persistent logs in autocad_com.log and cad_insertion.log,
    with an in-memory circular buffer exposed to frontend devtools.
    """
    def __init__(self, log_dir=BASE_DIR, max_history=300):
        self.log_dir = log_dir
        self.com_log_file = os.path.join(log_dir, "autocad_com.log")
        self.insert_log_file = os.path.join(log_dir, "cad_insertion.log")
        self.max_history = max_history
        self.history = []
        self.lock = threading.Lock()

    def log(self, level, layer, message, metadata=None, to_insertion_log=False):
        timestamp = datetime.now().strftime("%Y-%m-%d %H:%M:%S.%f")[:-3]
        thread_id = threading.get_ident()
        meta_str = ""
        if metadata:
            try:
                meta_str = " | " + json.dumps(metadata, default=str)
            except Exception:
                meta_str = f" | {str(metadata)}"
                
        line = f"[{timestamp}] [Thread-{thread_id}] [{level.upper()}] [{layer}] {message}{meta_str}\n"

        # Console print with clear tagging
        print(f"[{layer}][{level.upper()}] {message}")

        # In-memory history for /api/get_cad_logs
        with self.lock:
            self.history.append({
                "timestamp": timestamp,
                "level": level.lower(),
                "layer": layer,
                "message": message,
                "metadata": metadata or {}
            })
            if len(self.history) > self.max_history:
                self.history.pop(0)

        # File write
        try:
            with open(self.com_log_file, "a", encoding="utf-8") as f:
                f.write(line)
            if to_insertion_log:
                with open(self.insert_log_file, "a", encoding="utf-8") as f:
                    f.write(line)
        except Exception:
            pass

    def info(self, layer, msg, meta=None): self.log("INFO", layer, msg, meta)
    def call(self, layer, msg, meta=None): self.log("CALL", layer, msg, meta)
    def success(self, layer, msg, meta=None, insert=False): self.log("SUCCESS", layer, msg, meta, to_insertion_log=insert)
    def warn(self, layer, msg, meta=None): self.log("WARN", layer, msg, meta)
    def error(self, layer, msg, meta=None, insert=False): self.log("ERROR", layer, msg, meta, to_insertion_log=insert)
    def serialize(self, msg, meta=None): self.log("SERIALIZATION", "BRIDGE", msg, meta)

    def get_recent_logs(self, limit=100, level_filter=None):
        with self.lock:
            logs = list(self.history)
        if level_filter:
            logs = [l for l in logs if l.get("level") == level_filter.lower()]
        return logs[-limit:]

    def clear(self):
        with self.lock:
            self.history.clear()
        for fpath in [self.com_log_file, self.insert_log_file]:
            try:
                with open(fpath, "w", encoding="utf-8") as f:
                    f.write(f"--- LOG CLEARED AT {datetime.now().isoformat()} ---\n")
            except Exception:
                pass

cad_logger = CADLogger()

# OOP bridge/watchdog service (behavior-preserving)
bridge_service = BridgeService(cad_logger)



# The library contains only real files placed there by the user; the backend
# never seeds placeholder assets or demonstration duplicates.

# =========================================================================
# STATE MANAGER & PERSISTENCE
# =========================================================================
LIBRARY_CONFIG_FILE = os.path.join(BASE_DIR, ".kjl_library_config.json")
DEFAULT_LIBRARY_DIR = os.path.join(BASE_DIR, "library_source")

# OOP domain service instance (behavior-preserving; module-level helpers delegate to it).
# library_store = LibraryStore(BASE_DIR)  # instantiated after PREVIEW_CACHE



def is_within_root(root, target):
    """Vérifie qu'un chemin cible est bien contenu dans un répertoire racine autorisé.

    Utilise pathlib pour résoudre les liens symboliques et normaliser les chemins,
    ce qui prévient les contournements par path traversal ou symlinks.
    """
    try:
        from pathlib import Path
        root_path = Path(root).resolve()
        target_path = Path(target).resolve()
        return target_path.is_relative_to(root_path)
    except (ValueError, OSError, RuntimeError):
        # Fallback pour les versions de Python < 3.9 sans is_relative_to
        try:
            root_norm = os.path.normcase(os.path.abspath(root))
            target_norm = os.path.normcase(os.path.abspath(target))
            return os.path.commonpath([root_norm, target_norm]) == root_norm
        except (ValueError, OSError):
            return False


# Extensions de fichiers autorisées pour la lecture via l'API
ALLOWED_READ_EXTENSIONS = {
    '.dwg', '.dxf', '.csv', '.xlsx', '.xlsm', '.pdf', '.png', '.jpg', '.jpeg',
    '.bmp', '.tif', '.tiff', '.txt', '.json', '.xml', '.md'
}


def validate_file_extension(filepath, allowed_extensions=None):
    """Valide que l'extension du fichier est dans la liste autorisée."""
    ext = os.path.splitext(str(filepath or ""))[1].lower()
    allowed = allowed_extensions or ALLOWED_READ_EXTENSIONS
    if ext not in allowed:
        raise ValueError(f"Type de fichier non autorisé : {ext or 'inconnu'}")
    return ext


# Dossiers système critiques à ne jamais exposer via l'API de navigation
BLOCKED_BROWSE_PATHS = {
    os.path.normcase(os.path.abspath(r"C:\Windows")),
    os.path.normcase(os.path.abspath(r"C:\Program Files")),
    os.path.normcase(os.path.abspath(r"C:\Program Files (x86)")),
    os.path.normcase(os.path.abspath(r"C:\ProgramData")),
    os.path.normcase(os.path.abspath(r"C:\Users\Default")),
}


def is_safe_browse_path(path):
    """Vérifie qu'un chemin peut être navigué sans exposer de zones système sensibles."""
    try:
        resolved = os.path.normcase(os.path.abspath(path))
        for blocked in BLOCKED_BROWSE_PATHS:
            if resolved == blocked or resolved.startswith(blocked + os.sep):
                return False
        return True
    except Exception:
        return False


def _default_library_config():
    os.makedirs(DEFAULT_LIBRARY_DIR, exist_ok=True)
    return {
        "activeLibraryId": "default_local",
        "libraries": [
            {
                "id": "default_local",
                "name": "BibliothÃ¨que KJL (locale)",
                "path": os.path.abspath(DEFAULT_LIBRARY_DIR),
                "isDefault": True,
                "createdAt": datetime.now().isoformat(),
            }
        ],
    }


def save_library_config(config):
    try:
        with open(LIBRARY_CONFIG_FILE, "w", encoding="utf-8") as f:
            json.dump(config, f, ensure_ascii=False, indent=2)
        return True
    except Exception as e:
        print(f"Error saving library config: {e}")
        return False


def load_library_config():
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


def enrich_library_entry(entry):
    path = os.path.abspath(entry["path"])
    exists = os.path.isdir(path)
    return {
        **entry,
        "path": path,
        "exists": exists,
        "status": "ok" if exists else "missing",
    }


def library_config_payload():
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


def get_active_library_entry(library_id=None):
    cfg = load_library_config()
    target_id = str(library_id or "").strip() or cfg["activeLibraryId"]
    entry = next((item for item in cfg["libraries"] if item["id"] == target_id), None)
    if entry is None and cfg["libraries"]:
        entry = cfg["libraries"][0]
    return enrich_library_entry(entry) if entry else None


def get_allowed_library_roots():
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


def load_json_file(filename, default_val):
    path = os.path.join(BASE_DIR, "library_source", filename)
    if not os.path.exists(path):
        os.makedirs(os.path.dirname(path), exist_ok=True)
        try:
            with open(path, 'w', encoding='utf-8') as f:
                json.dump(default_val, f, ensure_ascii=False, indent=2)
        except Exception:
            pass
        return default_val
    try:
        with open(path, 'r', encoding='utf-8') as f:
            return json.load(f)
    except Exception:
        return default_val


def save_json_file(filename, data):
    path = os.path.join(BASE_DIR, "library_source", filename)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    try:
        with open(path, 'w', encoding='utf-8') as f:
            json.dump(data, f, ensure_ascii=False, indent=2)
        return True
    except Exception as e:
        print(f"Error saving {filename}: {e}")
        return False


def asset_storage_key(filepath):
    abs_fp = os.path.abspath(str(filepath))
    if is_within_root(DEFAULT_LIBRARY_DIR, abs_fp):
        return os.path.relpath(abs_fp, DEFAULT_LIBRARY_DIR).replace('\\', '/')
    return abs_fp.replace('\\', '/')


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


def remap_library_metadata(old_dir, new_dir):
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

    colls = load_json_file(".kjl_collections.json", {})
    if isinstance(colls, dict):
        changed = False
        for cname, paths in colls.items():
            if not isinstance(paths, list):
                continue
            updated_list = []
            for p in paths:
                np, hit = _rewrite_path_prefix(p, old_abs, new_abs)
                if hit:
                    changed = True
                    remapped += 1
                if np not in updated_list:
                    updated_list.append(np)
            colls[cname] = updated_list
        if changed:
            save_json_file(".kjl_collections.json", colls)

    trash_idx = load_json_file(".kjl_trash/trash_index.json", {})
    if isinstance(trash_idx, dict):
        changed = False
        for tf, info in trash_idx.items():
            if not isinstance(info, dict):
                continue
            orig = info.get("original_path") or ""
            if orig and is_within_root(old_abs, orig):
                rel = os.path.relpath(orig, old_abs)
                new_orig = os.path.abspath(os.path.join(new_abs, rel))
                info["original_path"] = new_orig
                info["rel_path"] = asset_storage_key(new_orig)
                changed = True
                remapped += 1
        if changed:
            save_json_file(".kjl_trash/trash_index.json", trash_idx)

    return remapped


def get_file_md5(filepath):
    if not os.path.exists(filepath) or os.path.isdir(filepath):
        return ""
    try:
        hasher = hashlib.md5()
        with open(filepath, 'rb') as f:
            for chunk in iter(lambda: f.read(65536), b''):
                hasher.update(chunk)
        return hasher.hexdigest()
    except Exception:
        return ""


def get_file_sha256(filepath):
    if not os.path.exists(filepath) or os.path.isdir(filepath):
        return ""
    try:
        hasher = hashlib.sha256()
        with open(filepath, 'rb') as f:
            for chunk in iter(lambda: f.read(65536), b''):
                hasher.update(chunk)
        return hasher.hexdigest()
    except Exception:
        return ""


def get_file_tags(filepath, tags_index=None):
    if tags_index is None:
        tags_index = load_json_file(".kjl_tags.json", {})
    if not isinstance(tags_index, dict):
        return []
    key = asset_storage_key(filepath)
    if key in tags_index:
        return tags_index.get(key, [])
    abs_norm = os.path.abspath(filepath).replace('\\', '/').lower()
    for k, v in tags_index.items():
        if str(k).replace('\\', '/').lower() in (key.lower(), abs_norm):
            return v
    return []


CAD_EXTENSIONS = ('.dwg', '.dxf', '.dwf')


def iter_library_files(extensions=CAD_EXTENSIONS, root_dir=None):
    """ Yields (full_path, relative_path, extension) for real library files inside root_dir. """
    if root_dir is None:
        active = get_active_library_entry()
        if not active or not active["exists"]:
            return
        lib_dir = active["path"]
    else:
        lib_dir = os.path.abspath(root_dir)
        if not os.path.isdir(lib_dir):
            return

    for dirpath, dirnames, filenames in os.walk(lib_dir):
        dirnames[:] = [d for d in dirnames if not d.startswith('.') and d != 'node_modules']
        if ".kjl_" in dirpath:
            continue
        for filename in filenames:
            ext = os.path.splitext(filename)[1].lower()
            if ext not in extensions:
                continue
            full_path = os.path.join(dirpath, filename)
            rel_path = os.path.relpath(full_path, lib_dir).replace('\\', '/')
            yield full_path, rel_path, ext


def format_size(size_bytes):
    if size_bytes < 1024 * 1024:
        return f"{size_bytes / 1024:.1f} KB"
    return f"{size_bytes / (1024 * 1024):.2f} MB"


def library_asset_records(library_id=None, all_libraries=False):
    favorites = set(load_json_file(".kjl_favorites.json", []))
    fav_norm = {str(f).replace('\\', '/').lower() for f in favorites}
    tags_index = load_json_file(".kjl_tags.json", {})

    if all_libraries:
        cfg = load_library_config()
        targets = [enrich_library_entry(item) for item in cfg["libraries"] if os.path.isdir(item["path"])]
    else:
        active = get_active_library_entry(library_id)
        targets = [active] if active and active["exists"] else []

    records = []
    seen_paths = set()
    index = 0
    for lib in targets:
        for full_path, rel_path, ext in iter_library_files(root_dir=lib["path"]):
            norm_full = os.path.normcase(os.path.abspath(full_path))
            if norm_full in seen_paths:
                continue
            seen_paths.add(norm_full)
            index += 1
            key = asset_storage_key(full_path)
            try:
                stat = os.stat(full_path)
                size_str = format_size(stat.st_size)
                modified_str = datetime.fromtimestamp(stat.st_mtime).strftime('%d/%m/%Y %H:%M')
            except OSError:
                size_str = ""
                modified_str = ""
            records.append({
                "id": str(index),
                "name": os.path.splitext(os.path.basename(full_path))[0].upper(),
                "path": os.path.abspath(full_path),
                "fullPath": os.path.abspath(full_path),
                "relativePath": rel_path,
                "storageKey": key,
                "libraryId": lib["id"],
                "libraryName": lib["name"],
                "isFavorite": key.lower() in fav_norm or os.path.abspath(full_path).replace('\\', '/').lower() in fav_norm,
                "tags": get_file_tags(full_path, tags_index=tags_index),
                "extension": ext,
                "category": "CAD",
                "size": size_str,
                "modified": modified_str,
                "attributes": {},
            })
    return records


# =========================================================================
# IN-PROCESS AUTOCAD PLUGIN BRIDGE HELPERS (ZERO COM)
# =========================================================================
def api_error(message, status=503):
    return jsonify({"success": False, "error": str(message)}), status


def cad_proxy(route, payload=None, method="POST", timeout=120.0, error_prefix=""):
    """Forwards a CAD request to the in-process .NET AutoCAD plugin."""
    try:
        return call_cad_plugin(route, payload=payload, method=method, timeout=timeout)
    except CADPluginError as err:
        msg = f"{error_prefix} : {err}" if error_prefix else str(err)
        raise CADPluginError(msg, status_code=err.status_code) from err


@app.errorhandler(CADPluginError)
def handle_cad_plugin_error(err):
    return api_error(str(err), err.status_code)


@app.errorhandler(Exception)
def api_unexpected_error(err):
    """ Always return JSON so the frontend can show a real error instead of a bare HTTP 500. """
    from werkzeug.exceptions import HTTPException

    if isinstance(err, HTTPException):
        return jsonify({"success": False, "error": err.description}), err.code
    traceback.print_exc()
    return api_error(f"Erreur interne du bridge AutoCAD : {err}", 500)


HIGHLIGHT_LAYER = "KJL_BLOCK_HIGHLIGHT"
HIGHLIGHT_COLORS = [1, 3, 5, 2, 6, 4, 8, 30, 140, 210, 50, 20]


# =========================================================================
# IN-PROCESS AUTOCAD WATCHDOG (LOCK-FREE SNAPSHOT, NO COM POLLING)
# =========================================================================
WATCHDOG_STATE = {
    "connected": False,
    "cad_state": "offline",
    "is_saving": False,
    "active_commands": [],
    "plugin_loaded": False,
    "bridge_mode": "inprocess_dotnet",
    "active_document": "",
    "document_path": "",
    "active_layer": "",
    "selection_count": 0,
    "open_documents": [],
    "active_plugin_port": get_active_plugin_port(),
    "active_pid": 0,
    "active_exe_path": "",
    "autocad_version": "",
    "cad_instances": [],
    "last_healthy_heartbeat": "",
    "error_log": "AutoCAD non encore vÃ©rifiÃ©.",
    "last_scanned_blocks": [],
    "last_scanned_layers": [],
    "last_fetched_layers": [],
}

STATE_LOCK = threading.Lock()
WATCHDOG_POLL_INTERVAL_SECONDS = 1.0
WATCHDOG_FAILURE_GRACE_SECONDS = 10.0
WATCHDOG_INSTANCES_REFRESH_SECONDS = 3.0
WATCHDOG_STOP_EVENT = threading.Event()

SCAN_LOCK = threading.Lock()
SCAN_STATE = {
    "running": False,
    "processed": 0,
    "total": 0,
    "started_at": 0.0,
    "last_result": None,
    "last_error": None,
}


def scan_status_payload():
    try:
        return call_cad_plugin("cad/scan_status", method="GET", timeout=3.0)
    except Exception:
        with STATE_LOCK:
            state = dict(SCAN_STATE)
        state["elapsed_ms"] = (
            int((time.time() - state["started_at"]) * 1000) if state["started_at"] else 0
        )
        state.pop("last_result", None)
        return state


DEFS_SCAN_LOCK = threading.Lock()
DEFS_SCAN_STATE = {
    "running": False,
    "phase": "",
    "processed": 0,
    "total": 0,
    "started_at": 0.0,
    "last_error": None,
    "last_result": None,
}


def definition_scan_status_payload():
    try:
        return call_cad_plugin("cad/scan_definitions_status", method="GET", timeout=3.0)
    except Exception:
        with STATE_LOCK:
            state = dict(DEFS_SCAN_STATE)
        state["elapsed_ms"] = (
            int((time.time() - state["started_at"]) * 1000) if state["started_at"] else 0
        )
        state.pop("last_result", None)
        return state


def _sync_watchdog_from_snapshot(snap: dict, instances: list[dict] | None = None):
    timestamp = datetime.now().strftime("%d/%m/%Y %H:%M:%S")
    active_port = int(snap.get("port") or get_active_plugin_port())
    state_update = {
        "connected": bool(snap.get("connected", True)),
        "cad_state": str(snap.get("cad_state") or "ready"),
        "is_saving": bool(snap.get("is_saving", False)),
        "active_commands": list(snap.get("active_commands") or []),
        "plugin_loaded": True,
        "bridge_mode": "inprocess_dotnet",
        "active_document": str(snap.get("active_document") or ""),
        "document_path": str(snap.get("document_path") or ""),
        "active_layer": str(snap.get("active_layer") or ""),
        "selection_count": int(snap.get("selection_count") or 0),
        "open_documents": list(snap.get("open_documents") or []),
        "active_plugin_port": active_port,
        "active_pid": int(snap.get("process_id") or 0),
        "active_exe_path": str(snap.get("exe_path") or ""),
        "autocad_version": str(snap.get("autocad_version") or ""),
        "last_healthy_heartbeat": timestamp,
        "error_log": "",
    }
    if instances is not None:
        for item in instances:
            item["is_selected"] = (int(item.get("port") or 0) == active_port)
        state_update["cad_instances"] = instances
    with STATE_LOCK:
        WATCHDOG_STATE.update(state_update)


def plugin_monitor_thread():
    """
    Polls the in-process .NET plugin's lock-free memory snapshot.
    Periodically discovers all live AutoCAD instances across ports 5055..5070
    and auto-switches if the active session closes while another session is open.
    """
    global WATCHDOG_STATE
    last_healthy_at = None
    last_instances_scan_at = 0.0

    while not WATCHDOG_STOP_EVENT.is_set():
        now_mono = time.monotonic()
        discovered_instances = None
        if now_mono - last_instances_scan_at >= WATCHDOG_INSTANCES_REFRESH_SECONDS:
            try:
                discovered_instances = discover_running_cad_instances(timeout=0.35)
                last_instances_scan_at = now_mono
            except Exception:
                discovered_instances = None

        try:
            snap = fetch_plugin_state(timeout=2.0)
            last_healthy_at = time.monotonic()
            _sync_watchdog_from_snapshot(snap, instances=discovered_instances)
        except Exception as err:
            within_grace = (
                last_healthy_at is not None
                and time.monotonic() - last_healthy_at < WATCHDOG_FAILURE_GRACE_SECONDS
            )
            if within_grace:
                with STATE_LOCK:
                    WATCHDOG_STATE.update({
                        "connected": True,
                        "cad_state": "busy",
                    })
                    if discovered_instances is not None:
                        WATCHDOG_STATE["cad_instances"] = discovered_instances
            else:
                # Active port unreachable: scan for another running AutoCAD bridge to fail over seamlessly
                try:
                    instances = discover_running_cad_instances(timeout=0.4)
                    last_instances_scan_at = time.monotonic()
                except Exception:
                    instances = []

                if instances:
                    fallback = instances[0]
                    set_active_plugin_url(fallback["port"])
                    try:
                        snap = fetch_plugin_state(timeout=2.0, base_url=fallback["url"])
                        last_healthy_at = time.monotonic()
                        _sync_watchdog_from_snapshot(snap, instances=instances)
                        WATCHDOG_STOP_EVENT.wait(WATCHDOG_POLL_INTERVAL_SECONDS)
                        continue
                    except Exception:
                        pass

                acad_running = is_autocad_process_running()
                cad_state = "plugin_not_loaded" if acad_running else "offline"
                with STATE_LOCK:
                    WATCHDOG_STATE.update({
                        "connected": False,
                        "cad_state": cad_state,
                        "is_saving": False,
                        "active_commands": [],
                        "plugin_loaded": False,
                        "active_document": "",
                        "document_path": "",
                        "active_layer": "",
                        "selection_count": 0,
                        "open_documents": [],
                        "active_plugin_port": get_active_plugin_port(),
                        "active_pid": 0,
                        "active_exe_path": "",
                        "autocad_version": "",
                        "cad_instances": instances,
                        "error_log": str(err),
                    })
        WATCHDOG_STOP_EVENT.wait(WATCHDOG_POLL_INTERVAL_SECONDS)


# Spawn watchdog thread immediately as a daemon
watchdog_daemon = threading.Thread(target=plugin_monitor_thread, daemon=True)
watchdog_daemon.start()

# =========================================================================
# WEB ROUTES - STYLISH, ROBUST & ERROR-SAFE CORE ENDPOINTS
# =========================================================================

@app.route('/api/health', methods=['GET', 'POST'])
def health_endpoint():
    """ Reports the real bridge/AutoCAD state (503 when AutoCAD is unreachable). """
    with STATE_LOCK:
        watchdog = dict(WATCHDOG_STATE)
    connected = watchdog.get("connected") is True
    payload = {
        "status": "healthy" if connected else "unavailable",
        "time": datetime.now().isoformat(),
        "watchdog": watchdog,
    }
    return jsonify(payload), (200 if connected else 503)

@app.route('/api/watchdog', methods=['GET', 'POST'])
def watchdog_endpoint():
    """ Watchdog live stats endpoint """
    with STATE_LOCK:
        return jsonify(dict(WATCHDOG_STATE))

@app.route('/api/library_folders', methods=['GET', 'POST'])
def api_library_folders():
    return jsonify(library_config_payload())


@app.route('/api/library_folders/add', methods=['POST'])
def api_library_folders_add():
    req_data = request.json or {}
    raw_path = str(req_data.get("path") or "").strip()
    custom_name = str(req_data.get("name") or "").strip()
    activate = bool(req_data.get("activate", True))
    if not raw_path:
        return api_error("Chemin de dossier manquant.", 400)

    abs_path = os.path.abspath(raw_path)
    if not os.path.isdir(abs_path):
        return api_error(f"Le dossier spÃ©cifiÃ© est introuvable sur ce PC : {abs_path}", 404)
    if not is_safe_browse_path(abs_path):
        return api_error("Impossible d'ajouter un dossier système protégé comme bibliothèque.", 403)

    cfg = load_library_config()
    norm_target = os.path.normcase(abs_path)
    existing = next((item for item in cfg["libraries"] if os.path.normcase(os.path.abspath(item["path"])) == norm_target), None)
    if existing:
        if custom_name:
            existing["name"] = custom_name
            existing["updatedAt"] = datetime.now().isoformat()
        if activate:
            cfg["activeLibraryId"] = existing["id"]
        save_library_config(cfg)
        return jsonify({**library_config_payload(), "addedId": existing["id"], "alreadyExists": True})

    import uuid
    lib_id = f"lib_{uuid.uuid4().hex[:10]}"
    display_name = custom_name or os.path.basename(abs_path) or abs_path
    cfg["libraries"].append({
        "id": lib_id,
        "name": display_name,
        "path": abs_path,
        "isDefault": False,
        "createdAt": datetime.now().isoformat(),
        "updatedAt": "",
    })
    if activate:
        cfg["activeLibraryId"] = lib_id
    if not save_library_config(cfg):
        return api_error("Impossible de sauvegarder la configuration des bibliothÃ¨ques.", 500)
    return jsonify({**library_config_payload(), "addedId": lib_id, "alreadyExists": False})


@app.route('/api/library_folders/activate', methods=['POST'])
def api_library_folders_activate():
    req_data = request.json or {}
    lib_id = str(req_data.get("id") or "").strip()
    if not lib_id:
        return api_error("Identifiant de bibliothÃ¨que manquant.", 400)
    cfg = load_library_config()
    if not any(item["id"] == lib_id for item in cfg["libraries"]):
        return api_error("BibliothÃ¨que introuvable dans la configuration.", 404)
    cfg["activeLibraryId"] = lib_id
    save_library_config(cfg)
    return jsonify(library_config_payload())


@app.route('/api/library_folders/update', methods=['POST'])
def api_library_folders_update():
    req_data = request.json or {}
    lib_id = str(req_data.get("id") or "").strip()
    new_path_raw = req_data.get("path")
    new_name = req_data.get("name")
    if not lib_id:
        return api_error("Identifiant de bibliothÃ¨que manquant.", 400)

    cfg = load_library_config()
    target = next((item for item in cfg["libraries"] if item["id"] == lib_id), None)
    if not target:
        return api_error("BibliothÃ¨que introuvable dans la configuration.", 404)

    remapped_count = 0
    if new_path_raw is not None:
        new_path_str = str(new_path_raw).strip()
        if not new_path_str:
            return api_error("Le nouveau chemin ne peut pas Ãªtre vide.", 400)
        new_abs = os.path.abspath(new_path_str)
        if not os.path.isdir(new_abs):
            return api_error(f"Le nouveau dossier est introuvable : {new_abs}", 404)
        if not is_safe_browse_path(new_abs):
            return api_error("Impossible de définir un dossier système protégé comme bibliothèque.", 403)
        old_abs = os.path.abspath(target["path"])
        if os.path.normcase(old_abs) != os.path.normcase(new_abs):
            remapped_count = remap_library_metadata(old_abs, new_abs)
            target["path"] = new_abs
            if not new_name and (not target.get("name") or target["name"] == os.path.basename(old_abs)):
                target["name"] = os.path.basename(new_abs) or new_abs

    if new_name is not None and str(new_name).strip():
        target["name"] = str(new_name).strip()

    target["updatedAt"] = datetime.now().isoformat()
    if not save_library_config(cfg):
        return api_error("Impossible de sauvegarder la configuration mise Ã  jour.", 500)
    return jsonify({**library_config_payload(), "remappedCount": remapped_count})


@app.route('/api/library_folders/remove', methods=['POST'])
def api_library_folders_remove():
    req_data = request.json or {}
    lib_id = str(req_data.get("id") or "").strip()
    if not lib_id:
        return api_error("Identifiant de bibliothÃ¨que manquant.", 400)

    cfg = load_library_config()
    if len(cfg["libraries"]) <= 1:
        return api_error("Au moins un dossier bibliothÃ¨que doit rester configurÃ©.", 400)

    remaining = [item for item in cfg["libraries"] if item["id"] != lib_id]
    if len(remaining) == len(cfg["libraries"]):
        return api_error("BibliothÃ¨que introuvable.", 404)

    cfg["libraries"] = remaining
    if cfg["activeLibraryId"] == lib_id:
        cfg["activeLibraryId"] = remaining[0]["id"]
    save_library_config(cfg)
    return jsonify(library_config_payload())


@app.route('/api/get_library_assets', methods=['GET', 'POST'])
def api_get_library_assets():
    req_data = (request.json or {}) if request.is_json else {}
    library_id = req_data.get("libraryId")
    return jsonify(library_asset_records(library_id=library_id))


@app.route('/api/get_frequent_assets', methods=['GET', 'POST'])
def api_get_frequent_assets():
    """ Returns assets ranked by real recorded insertions. """
    history = load_json_file(".kjl_insertion_history.json", [])
    counts = {}
    for entry in history if isinstance(history, list) else []:
        name = entry.get("name") if isinstance(entry, dict) else None
        if name:
            counts[name] = counts.get(name, 0) + 1
    ranked = sorted(counts.items(), key=lambda item: item[1], reverse=True)[:10]
    return jsonify([{"name": name, "count": count} for name, count in ranked])


@app.route('/api/get_contextual_suggestions', methods=['GET', 'POST'])
def api_get_contextual_suggestions():
    # No usage model is trained locally; never invent suggestions.
    return jsonify([])


@app.route('/api/get_collections', methods=['GET', 'POST'])
def api_get_collections():
    return jsonify(load_json_file(".kjl_collections.json", {}))


@app.route('/api/get_insertion_history', methods=['GET', 'POST'])
def api_get_insertion_history():
    return jsonify(load_json_file(".kjl_insertion_history.json", []))


@app.route('/api/log_insertion', methods=['GET', 'POST'])
def api_log_insertion():
    req_data = request.json or {}
    name = req_data.get("name")
    if not name:
        return jsonify({"success": False, "error": "Nom de bloc manquant."}), 400
    history = load_json_file(".kjl_insertion_history.json", [])
    if not isinstance(history, list):
        history = []
    history.append({"name": str(name), "at": datetime.now().isoformat()})
    saved = save_json_file(".kjl_insertion_history.json", history)
    return jsonify({"success": saved, "error": None if saved else "Ã‰criture de l'historique impossible."})


@app.route('/api/toggle_favorite', methods=['GET', 'POST'])
def api_toggle_favorite():
    req_data = request.json or {}
    identifier = str(req_data.get("id") or req_data.get("path") or "").strip()
    if not identifier:
        return jsonify({"success": False, "error": "Identifiant manquant."}), 400

    records = library_asset_records(all_libraries=True)
    match = next(
        (r for r in records if r["id"] == identifier or r["path"] == identifier or r["relativePath"] == identifier or r["name"] == identifier),
        None,
    )
    key = match["storageKey"] if match else asset_storage_key(identifier)

    favorites = set(load_json_file(".kjl_favorites.json", []))
    if key in favorites:
        favorites.remove(key)
        is_fav = False
    else:
        favorites.add(key)
        is_fav = True
    saved = save_json_file(".kjl_favorites.json", sorted(favorites))
    return jsonify({"success": saved, "favorite": is_fav})


@app.route('/api/create_collection', methods=['GET', 'POST'])
def api_create_collection():
    req_data = request.json or {}
    name = str(req_data.get("name") or "").strip()
    if not name:
        return jsonify({"success": False, "error": "Nom de collection manquant."}), 400
    colls = load_json_file(".kjl_collections.json", {})
    if not isinstance(colls, dict):
        colls = {}
    colls.setdefault(name, [])
    saved = save_json_file(".kjl_collections.json", colls)
    return jsonify({"success": saved, "collections": colls})


@app.route('/api/add_to_collection', methods=['GET', 'POST'])
def api_add_to_collection():
    req_data = request.json or {}
    coll_name = str(req_data.get("collName") or req_data.get("collection") or "").strip()
    asset_id = str(req_data.get("assetId") or req_data.get("path") or "").strip()
    if not coll_name or not asset_id:
        return jsonify({"success": False, "error": "Collection ou asset manquant."}), 400

    colls = load_json_file(".kjl_collections.json", {})
    if coll_name not in colls:
        return jsonify({"success": False, "error": "Collection introuvable."}), 404

    match = next(
        (r for r in library_asset_records(all_libraries=True)
         if r["id"] == asset_id or r["path"] == asset_id or r["relativePath"] == asset_id or r["name"] == asset_id),
        None,
    )
    if not match:
        return jsonify({"success": False, "error": "Asset introuvable."}), 404

    key = match["storageKey"]
    if key not in colls[coll_name]:
        colls[coll_name].append(key)
    saved = save_json_file(".kjl_collections.json", colls)
    return jsonify({"success": saved, "collections": colls})

@app.route('/api/get_styles', methods=['GET', 'POST'])
def api_get_styles():
    req_data = request.json or {}
    style_type = str(req_data.get("type", "texts")).lower()
    return jsonify(cad_proxy("cad/get_styles", {"type": style_type}, error_prefix="Lecture des styles AutoCAD impossible"))


@app.route('/api/select_polyline', methods=['GET', 'POST'])
def api_select_polyline():
    return jsonify(cad_proxy("cad/select_polyline", {}, timeout=120.0, error_prefix="SÃ©lection de polyligne impossible"))


@app.route('/api/check_polyline_modified', methods=['GET', 'POST'])
def api_check_polyline_modified():
    return jsonify(cad_proxy("cad/check_polyline_modified", {}, error_prefix="VÃ©rification de polyligne impossible"))


@app.route('/api/get_tracked_polyline', methods=['GET', 'POST'])
def api_get_tracked_polyline():
    req_data = request.json or {}
    return jsonify(cad_proxy(
        "cad/get_tracked_polyline",
        req_data,
        timeout=15.0,
        error_prefix="Lecture live de la polyligne impossible",
    ))


@app.route('/api/zoom_polyline', methods=['POST'])
def api_zoom_polyline():
    req_data = request.json or {}
    return jsonify(cad_proxy(
        "cad/zoom_polyline",
        req_data,
        timeout=30.0,
        error_prefix="Cadrage AutoCAD de la polyligne impossible",
    ))


@app.route('/api/reverse_polyline', methods=['POST'])
def api_reverse_polyline():
    req_data = request.json or {}
    return jsonify(cad_proxy(
        "cad/reverse_polyline",
        req_data,
        timeout=30.0,
        error_prefix="Inversion de la polyligne impossible",
    ))


@app.route('/api/draw_polyline', methods=['POST'])
def api_draw_polyline():
    req_data = request.json or {}
    return jsonify(cad_proxy(
        "cad/draw_polyline",
        req_data,
        timeout=45.0,
        error_prefix="CrÃ©ation de la polyligne dans AutoCAD impossible",
    ))


@app.route('/api/batch_process_objects', methods=['POST'])
def api_batch_process_objects():
    """Applique des modifications à plusieurs objets AutoCAD simultanément."""
    req_data = request.json or {}
    return jsonify(cad_proxy(
        "cad/batch_process_objects",
        req_data,
        timeout=120.0,
        error_prefix="Traitement batch AutoCAD impossible",
    ))


@app.route('/api/select_batch_objects', methods=['POST'])
def api_select_batch_objects():
    """Récupère les objets sélectionnés dans le viewport AutoCAD pour le Batch Processing."""
    return jsonify(cad_proxy(
        "cad/select_batch_objects",
        {},
        timeout=185.0,
        error_prefix="Sélection AutoCAD impossible",
    ))


@app.route('/api/query_batch_objects', methods=['POST'])
def api_query_batch_objects():
    """Filtre les entités du dessin actif (calque, type, bloc) pour le Batch Processing."""
    req_data = request.json or {}
    return jsonify(cad_proxy(
        "cad/query_batch_objects",
        req_data,
        timeout=60.0,
        error_prefix="Lecture des entités AutoCAD impossible",
    ))


@app.route('/api/execute_cad_command', methods=['POST'])
def api_execute_cad_command():
    """Exécute une commande ou macro AutoCAD avec injection PickFirst et capture différentielle."""
    req_data = request.json or {}
    return jsonify(cad_proxy(
        "cad/execute_cad_command",
        req_data,
        timeout=185.0,
        error_prefix="Exécution de la commande AutoCAD impossible",
    ))


@app.route('/api/get_recent_commands', methods=['GET', 'POST'])
def api_get_recent_commands():
    """Récupère les dernières commandes AutoCAD exécutées par l'utilisateur."""
    return jsonify(cad_proxy(
        "cad/get_recent_commands",
        {},
        timeout=15.0,
        error_prefix="Lecture de l'historique des commandes AutoCAD impossible",
    ))


@app.route('/api/batch_edit_attributes', methods=['POST'])
def api_batch_edit_attributes():
    """Modifie ou renumérote en lot les attributs de blocs AutoCAD."""
    req_data = request.json or {}
    return jsonify(cad_proxy(
        "cad/batch_edit_attributes",
        req_data,
        timeout=120.0,
        error_prefix="Édition des attributs AutoCAD impossible",
    ))


@app.route('/api/import_excel', methods=['POST'])
def api_import_excel():
    """Importe des données depuis Excel/CSV ou JSON vers AutoCAD."""
    import csv
    import io
    import openpyxl

    try:
        json_body = request.get_json(silent=True)
        uploaded_file = request.files.get('file') if request.files else None
        raw_data = None
        if isinstance(json_body, dict):
            raw_data = json_body.get('data', json_body)
        else:
            raw_data = request.form.get('data')

        if isinstance(raw_data, str):
            import_data = json.loads(raw_data) if raw_data.strip() else {}
        elif isinstance(raw_data, dict):
            import_data = raw_data
        else:
            import_data = {}

        if not isinstance(import_data, dict):
            return api_error("Format de données JSON invalide.", 400)

        has_manual_items = any(
            bool(import_data.get(k))
            for k in ('coordinates', 'layers', 'blocks', 'texts')
        )

        # Si un fichier Excel/CSV est fourni sans payload pré-parsé, parser automatiquement
        if uploaded_file and uploaded_file.filename and not has_manual_items:
            filename_lower = uploaded_file.filename.lower()
            parsed_rows = []
            if filename_lower.endswith('.csv'):
                raw_bytes = uploaded_file.read()
                text_stream = io.StringIO(raw_bytes.decode('utf-8-sig', errors='replace'))
                reader = csv.DictReader(text_stream)
                for row in reader:
                    parsed_rows.append({str(k).strip().lower(): v for k, v in row.items() if k is not None})
            else:
                wb = openpyxl.load_workbook(uploaded_file, data_only=True)
                ws = wb.active
                rows_iter = list(ws.iter_rows(values_only=True))
                if rows_iter:
                    headers = [str(h).strip().lower() if h is not None else f"col_{i}" for i, h in enumerate(rows_iter[0])]
                    for r in rows_iter[1:]:
                        if all(v is None or str(v).strip() == '' for v in r):
                            continue
                        parsed_rows.append({headers[i]: r[i] for i in range(min(len(headers), len(r)))})

            coords_auto = []
            blocks_auto = []
            texts_auto = []
            layers_auto = []
            for r in parsed_rows:
                def _num(keys, default=0.0):
                    for k in keys:
                        val = r.get(k)
                        if val is not None and str(val).strip() != '':
                            try:
                                return float(str(val).replace(',', '.'))
                            except ValueError:
                                pass
                    return default

                layer_val = str(r.get('layer') or r.get('calque') or '0').strip() or '0'
                color_val = str(r.get('color') or r.get('couleur') or '7').strip() or '7'
                block_name = str(r.get('bloc') or r.get('block') or r.get('blockname') or '').strip()
                text_val = str(r.get('texte') or r.get('text') or '').strip()
                has_xy = any(k in r and r.get(k) not in (None, '') for k in ('x', 'y'))

                if block_name and has_xy:
                    blocks_auto.append({
                        'name': block_name,
                        'x': _num(('x',)),
                        'y': _num(('y',)),
                        'z': _num(('z',)),
                        'layer': layer_val,
                        'color': color_val,
                        'rotation': _num(('rotation', 'rot', 'angle')),
                        'scale': _num(('scale', 'echelle', 'échelle'), 1.0),
                    })
                elif text_val and has_xy:
                    texts_auto.append({
                        'text': text_val,
                        'x': _num(('x',)),
                        'y': _num(('y',)),
                        'z': _num(('z',)),
                        'layer': layer_val,
                        'height': _num(('height', 'hauteur'), 2.5),
                        'color': color_val,
                    })
                elif has_xy:
                    coords_auto.append({
                        'x': _num(('x',)),
                        'y': _num(('y',)),
                        'z': _num(('z',)),
                        'layer': layer_val,
                        'color': color_val,
                    })
                elif r.get('calque') or r.get('layer') or r.get('name'):
                    layers_auto.append({
                        'name': str(r.get('calque') or r.get('layer') or r.get('name')).strip(),
                        'color': color_val,
                        'linetype': str(r.get('linetype') or 'CONTINUOUS').strip(),
                        'visible': True,
                    })

            if coords_auto:
                import_data['coordinates'] = coords_auto
            if blocks_auto:
                import_data['blocks'] = blocks_auto
            if texts_auto:
                import_data['texts'] = texts_auto
            if layers_auto:
                import_data['layers'] = layers_auto

        if not any(bool(import_data.get(k)) for k in ('coordinates', 'layers', 'blocks', 'texts')):
            return api_error("Aucune donnée valide à importer (coordinates, layers, blocks ou texts).", 400)

        results = {
            'success': True,
            'imported': 0,
            'details': {},
        }

        if import_data.get('layers'):
            layers = import_data['layers']
            cad_result = cad_proxy(
                "cad/apply_layers",
                {"layers": layers},
                timeout=60.0,
                error_prefix="Application des calques AutoCAD impossible",
            )
            results['details']['layers'] = cad_result

        if import_data.get('coordinates'):
            coords = import_data['coordinates']
            cad_result = cad_proxy(
                "cad/create_points",
                {"coordinates": coords},
                timeout=60.0,
                error_prefix="Création des points AutoCAD impossible",
            )
            results['imported'] += int(cad_result.get('created', len(coords)) if isinstance(cad_result, dict) else len(coords))
            results['details']['coordinates'] = cad_result

        if import_data.get('blocks'):
            blocks = import_data['blocks']
            cad_result = cad_proxy(
                "cad/insert_block_items",
                {"blocks": blocks},
                timeout=60.0,
                error_prefix="Insertion des blocs AutoCAD impossible",
            )
            results['imported'] += int(cad_result.get('created', len(blocks)) if isinstance(cad_result, dict) else len(blocks))
            results['details']['blocks'] = cad_result

        if import_data.get('texts'):
            texts = import_data['texts']
            cad_result = cad_proxy(
                "cad/create_texts",
                {"texts": texts},
                timeout=60.0,
                error_prefix="Création des textes AutoCAD impossible",
            )
            results['imported'] += int(cad_result.get('created', len(texts)) if isinstance(cad_result, dict) else len(texts))
            results['details']['texts'] = cad_result

        return jsonify(results)
    except CADPluginError as e:
        return api_error(str(e), e.status_code)
    except Exception as e:
        return api_error(f"Erreur d'import Excel : {str(e)}", 500)


@app.route('/api/sync_excel_entities', methods=['POST'])
def api_sync_excel_entities():
    """Met à jour en direct (Live Update) les blocs, textes et points implantés depuis Excel/CSV."""
    req_data = request.json or {}
    return jsonify(cad_proxy(
        "cad/sync_excel_entities",
        req_data,
        timeout=180.0,
        error_prefix="Mise à jour en direct AutoCAD impossible",
    ))


@app.route('/api/delete_handles', methods=['POST'])
def api_delete_handles():
    """Supprime uniquement les entités AutoCAD ciblées par leurs handles (Excel/CSV)."""
    req_data = request.json or {}
    return jsonify(cad_proxy(
        "cad/delete_handles",
        req_data,
        timeout=60.0,
        error_prefix="Suppression AutoCAD impossible",
    ))



@app.route('/api/transform_handles', methods=['POST'])
def api_transform_handles():
    """Transforme des entit?s AutoCAD (copy/move/mirror/erase/rotate/scale) via handles."""
    req_data = request.json or {}
    return jsonify(cad_proxy(
        "cad/transform_handles",
        req_data,
        timeout=120.0,
        error_prefix="Transformation AutoCAD impossible",
    ))


@app.route('/api/export_excel', methods=['POST'])
def api_export_excel():
    """Exporte des données AutoCAD vers Excel (.xlsx) ou CSV."""
    import csv
    import io
    import openpyxl

    try:
        req_data = request.get_json(silent=True) or {}
        export_type = str(req_data.get('type', 'all') or 'all').strip().lower()
        format_type = str(req_data.get('format', 'xlsx') or 'xlsx').strip().lower()
        if format_type not in ('xlsx', 'csv'):
            format_type = 'xlsx'

        cad_data = {}

        if export_type in ('all', 'layers'):
            cad_data['layers'] = cad_proxy(
                "cad/fetch_layers",
                {},
                timeout=30.0,
                error_prefix="Lecture des calques impossible",
            )

        if export_type in ('all', 'blocks'):
            cad_data['blocks'] = cad_proxy(
                "cad/scan_blocks",
                {},
                timeout=60.0,
                error_prefix="Scan des blocs impossible",
            )

        if export_type in ('all', 'coordinates'):
            cad_data['coordinates'] = cad_proxy(
                "cad/get_polylines",
                {},
                timeout=60.0,
                error_prefix="Lecture des polylignes impossible",
            )

        output = io.BytesIO()

        if format_type == 'xlsx':
            wb = openpyxl.Workbook()
            first_sheet = True
            for key, raw_items in cad_data.items():
                rows = raw_items if isinstance(raw_items, list) else ([raw_items] if isinstance(raw_items, dict) else [])
                ws = wb.active if first_sheet else wb.create_sheet(title=key[:31])
                if first_sheet:
                    ws.title = key[:31]
                    first_sheet = False

                dict_rows = [r for r in rows if isinstance(r, dict)]
                if dict_rows:
                    headers = list(dict_rows[0].keys())
                    for row_obj in dict_rows[1:]:
                        for h in row_obj.keys():
                            if h not in headers:
                                headers.append(h)
                    ws.append(headers)
                    for row_obj in dict_rows:
                        ws.append([
                            json.dumps(row_obj.get(h), ensure_ascii=False)
                            if isinstance(row_obj.get(h), (list, dict))
                            else row_obj.get(h, '')
                            for h in headers
                        ])
                else:
                    ws.append(['value'])
                    for item in rows:
                        ws.append([str(item)])

            wb.save(output)
            mimetype = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        else:
            all_rows = []
            headers = ['type']
            for key, raw_items in cad_data.items():
                rows = raw_items if isinstance(raw_items, list) else ([raw_items] if isinstance(raw_items, dict) else [])
                for item in rows:
                    if isinstance(item, dict):
                        row_copy = dict(item)
                        row_copy['type'] = key
                        for h in row_copy.keys():
                            if h not in headers:
                                headers.append(h)
                        all_rows.append(row_copy)

            text_out = io.StringIO()
            writer = csv.DictWriter(text_out, fieldnames=headers, extrasaction='ignore')
            writer.writeheader()
            for r in all_rows:
                writer.writerow({
                    k: (json.dumps(v, ensure_ascii=False) if isinstance(v, (list, dict)) else v)
                    for k, v in r.items()
                })
            output.write(text_out.getvalue().encode('utf-8-sig'))
            mimetype = 'text/csv; charset=utf-8'

        output.seek(0)
        return send_file(
            output,
            mimetype=mimetype,
            as_attachment=True,
            download_name=f'autocad_export_{export_type}.{format_type}',
        )
    except CADPluginError as e:
        return api_error(str(e), e.status_code)
    except Exception as e:
        return api_error(f"Erreur d'export Excel : {str(e)}", 500)


@app.route('/api/check_objects', methods=['GET', 'POST'])
def api_check_objects():
    return jsonify(cad_proxy("cad/check_objects", {}, error_prefix="Comptage des objets AutoCAD impossible"))


@app.route('/api/delete_objects', methods=['POST'])
def api_delete_objects():
    req_data = request.json or {}
    entity_type = str(req_data.get("type") or "").strip().lower()
    if entity_type not in ("blocks", "texts", "mleaders", "dims"):
        return api_error("Type d'entitÃ© inconnu.", 400)
    return jsonify(cad_proxy("cad/delete_objects", {"type": entity_type}, error_prefix="Suppression des entitÃ©s impossible"))


@app.route('/api/get_asset_geometry', methods=['GET', 'POST'])
def api_get_asset_geometry():
    """ Extracts real geometry from a library DWG/DXF via the in-process .NET plugin side-database reader. """
    req_data = request.json or {}
    asset_id = str(req_data.get("assetId") or "").strip()
    file_path = str(req_data.get("filePath") or req_data.get("path") or "").strip()

    full_path = None
    rel_source = ""
    if file_path:
        try:
            full_path = resolve_document_path(file_path)
            rel_source = os.path.basename(full_path)
        except Exception:
            full_path = None

    if not full_path and asset_id:
        record = next(
            (r for r in library_asset_records(all_libraries=True)
             if r["id"] == asset_id or r["path"] == asset_id or r["relativePath"] == asset_id or r["name"] == asset_id),
            None,
        )
        if record:
            full_path = record["fullPath"]
            rel_source = record["relativePath"]

    if not full_path or not os.path.isfile(full_path):
        return api_error("Asset CAO introuvable dans les bibliothÃ¨ques configurÃ©es.", 404)

    ext = os.path.splitext(full_path)[1].lower()
    if ext not in ('.dwg', '.dxf'):
        return api_error(f"L'aperÃ§u 3D supporte les fichiers .dwg et .dxf (reÃ§u : {ext or 'inconnu'}).", 400)

    return jsonify(cad_proxy(
        "cad/get_asset_geometry",
        {"fullPath": full_path, "source": rel_source},
        error_prefix="Lecture gÃ©omÃ©trie AutoCAD impossible",
    ))


def resolve_document_path(filepath, allowed_extensions=None):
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
        if not any(is_within_root(root, candidate) for root in allowed_roots):
            continue
        try:
            validate_file_extension(candidate, allowed_extensions)
        except ValueError:
            continue
        return candidate

    raise FileNotFoundError(f"Document introuvable dans les dossiers autorisés : {filepath}")

@app.route('/api/read_document', methods=['GET', 'POST'])
def api_read_document():
    """ Reads a real local document (no fabricated records). """
    req_data = request.json or {}
    try:
        candidate = resolve_document_path(req_data.get("filePath"))
        created_at = datetime.fromtimestamp(os.path.getmtime(candidate)).strftime("%d/%m/%Y %H:%M")
    except Exception as err:
        return api_error(str(err), 400)

    ext = os.path.splitext(candidate)[1].lower()
    meta = {"fileName": os.path.basename(candidate), "createdAt": created_at}

    if ext == '.csv':
        import csv
        try:
            with open(candidate, 'r', encoding='utf-8-sig', newline='') as handle:
                rows = list(csv.reader(handle))
        except Exception as err:
            return api_error(f"Lecture du CSV impossible : {err}")
        if not rows:
            return jsonify({**meta, "sheets": [{"name": "CSV", "columns": [], "rows": []}]})
        return jsonify({**meta, "sheets": [{
            "name": "CSV",
            "columns": [str(cell) for cell in rows[0]],
            "rows": [dict(zip(rows[0], row)) for row in rows[1:]],
        }]})

    if ext in ('.xlsx', '.xlsm'):
        try:
            import openpyxl
        except ImportError:
            return api_error("openpyxl est requis pour lire les classeurs Excel.", 503)
        try:
            workbook = openpyxl.load_workbook(candidate, data_only=True, read_only=True)
            sheets = []
            for sheet_name in workbook.sheetnames:
                sheet = workbook[sheet_name]
                iterator = sheet.iter_rows(values_only=True)
                header = next(iterator, None)
                columns = [str(value) if value is not None else f"Colonne {index + 1}"
                           for index, value in enumerate(header or [])]
                rows = []
                for values in iterator:
                    if all(value is None for value in values):
                        continue
                    rows.append({columns[i] if i < len(columns) else f"Colonne {i + 1}": value
                                 for i, value in enumerate(values)})
                sheets.append({"name": sheet_name, "columns": columns, "rows": rows})
            workbook.close()
        except Exception as err:
            return api_error(f"Lecture du classeur impossible : {err}")
        return jsonify({**meta, "sheets": sheets})

    if ext == '.xls':
        return api_error("Le format .xls nÃ©cessite xlrd ; convertissez le fichier en .xlsx.", 400)

    if ext in ('.txt', '.md', '.json', '.xml', '.log'):
        try:
            with open(candidate, 'r', encoding='utf-8', errors='replace') as handle:
                text = handle.read()
        except Exception as err:
            return api_error(f"Lecture du texte impossible : {err}")
        return jsonify({**meta, "text": text, "wordCount": len(text.split())})

    if ext == '.docx':
        try:
            from docx import Document
        except ImportError:
            return api_error("python-docx est requis pour lire les documents Word.", 503)
        try:
            document = Document(candidate)
            paragraphs = [paragraph.text for paragraph in document.paragraphs if paragraph.text.strip()]
        except Exception as err:
            return api_error(f"Lecture du document Word impossible : {err}")
        text = "\n".join(paragraphs)
        return jsonify({**meta, "text": text, "wordCount": len(text.split())})

    if ext == '.pdf':
        try:
            from pypdf import PdfReader
        except ImportError:
            return api_error("pypdf est requis pour lire les documents PDF.", 503)
        try:
            reader = PdfReader(candidate)
            pages = []
            for index, page in enumerate(reader.pages, start=1):
                pages.append({
                    "page": index,
                    "text": page.extract_text() or "",
                })
        except Exception as err:
            return api_error(f"Lecture du PDF impossible : {err}")
        return jsonify({**meta, "pages": pages})

    if ext in ('.png', '.jpg', '.jpeg', '.bmp', '.gif', '.webp'):
        import base64
        try:
            with open(candidate, 'rb') as handle:
                data_url = "data:image/{0};base64,{1}".format(
                    ext.lstrip('.'), base64.b64encode(handle.read()).decode('ascii')
                )
            from PIL import Image
            with Image.open(candidate) as image:
                width, height = image.size
        except Exception as err:
            return api_error(f"Lecture de l'image impossible : {err}")
        return jsonify({**meta, "image": data_url, "width": width, "height": height})

    return api_error(f"Type de document non pris en charge par le bridge : {ext}", 400)


@app.route('/api/download_document', methods=['GET'])
def api_download_document():
    """ Streams the real local file for download. """
    try:
        candidate = resolve_document_path(request.args.get("path", ""))
    except Exception as err:
        return api_error(str(err), 400)
    return send_file(candidate, as_attachment=True, download_name=os.path.basename(candidate))


def _pick_folder_native(initial_path="", title="SÃ©lectionner un dossier de bibliothÃ¨que"):
    """Opens a native OS folder picker when a desktop session is available."""
    sys_name = platform.system()
    init_dir = os.path.abspath(initial_path) if initial_path and os.path.isdir(initial_path) else ""

    if sys_name == "Windows":
        ps_script = (
            "Add-Type -AssemblyName System.Windows.Forms;"
            "$owner = New-Object System.Windows.Forms.Form;"
            "$owner.TopMost = $true;"
            "$owner.StartPosition = 'Manual';"
            "$owner.Location = New-Object System.Drawing.Point(-32000, -32000);"
            "$dialog = New-Object System.Windows.Forms.FolderBrowserDialog;"
            "$dialog.Description = $env:KJL_PICK_TITLE;"
            "$dialog.UseDescriptionForTitle = $true;"
            "$dialog.ShowNewFolderButton = $true;"
            "if ($env:KJL_PICK_INIT -and (Test-Path $env:KJL_PICK_INIT)) { $dialog.SelectedPath = $env:KJL_PICK_INIT };"
            "$res = $dialog.ShowDialog($owner);"
            "$owner.Dispose();"
            "if ($res -eq [System.Windows.Forms.DialogResult]::OK) {"
            "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8;"
            "Write-Output $dialog.SelectedPath"
            "}"
        )
        env = dict(os.environ)
        env["KJL_PICK_TITLE"] = title
        env["KJL_PICK_INIT"] = init_dir
        try:
            proc = subprocess.run(
                ["powershell", "-NoProfile", "-STA", "-Command", ps_script],
                capture_output=True,
                text=True,
                encoding="utf-8",
                env=env,
                timeout=180,
            )
            if proc.returncode == 0:
                chosen = (proc.stdout or "").strip()
                if chosen:
                    return {"success": True, "cancelled": False, "headless": False, "path": os.path.abspath(chosen)}
                return {"success": True, "cancelled": True, "headless": False, "path": None}
        except Exception:
            pass

    if sys_name == "Darwin":
        try:
            prompt_esc = title.replace('"', '\\"')
            proc = subprocess.run(
                ["osascript", "-e", f'POSIX path of (choose folder with prompt "{prompt_esc}")'],
                capture_output=True,
                text=True,
                timeout=180,
            )
            if proc.returncode == 0 and proc.stdout.strip():
                return {"success": True, "cancelled": False, "headless": False, "path": os.path.abspath(proc.stdout.strip())}
            return {"success": True, "cancelled": True, "headless": False, "path": None}
        except Exception:
            pass

    has_display = sys_name == "Windows" or bool(os.environ.get("DISPLAY") or os.environ.get("WAYLAND_DISPLAY"))
    if has_display:
        try:
            import tkinter as tk
            from tkinter import filedialog
            root = tk.Tk()
            root.withdraw()
            root.attributes("-topmost", True)
            chosen = filedialog.askdirectory(title=title, initialdir=init_dir or None)
            root.destroy()
            if chosen:
                return {"success": True, "cancelled": False, "headless": False, "path": os.path.abspath(chosen)}
            return {"success": True, "cancelled": True, "headless": False, "path": None}
        except Exception as err:
            return {"success": False, "cancelled": False, "headless": True, "path": None, "error": str(err)}

    return {
        "success": False,
        "cancelled": False,
        "headless": True,
        "path": None,
        "error": "Aucun environnement graphique local disponible pour ouvrir la fenÃªtre systÃ¨me. Utilisez l'explorateur intÃ©grÃ© ou saisissez le chemin.",
    }


def _pick_cad_file_native(initial_path="", title="SÃ©lectionner un fichier AutoCAD (.dwg / .dxf)"):
    """Opens a native OS file picker for .dwg / .dxf files when a desktop session is available."""
    sys_name = platform.system()
    init_dir = ""
    if initial_path:
        cand = initial_path if os.path.isdir(initial_path) else os.path.dirname(initial_path)
        if cand and os.path.isdir(cand):
            init_dir = os.path.abspath(cand)
    if not init_dir:
        active = get_active_library_entry()
        if active and active["exists"]:
            init_dir = active["path"]

    if sys_name == "Windows":
        ps_script = (
            "Add-Type -AssemblyName System.Windows.Forms;"
            "$owner = New-Object System.Windows.Forms.Form;"
            "$owner.TopMost = $true;"
            "$owner.StartPosition = 'Manual';"
            "$owner.Location = New-Object System.Drawing.Point(-32000, -32000);"
            "$dialog = New-Object System.Windows.Forms.OpenFileDialog;"
            "$dialog.Title = $env:KJL_PICK_TITLE;"
            "$dialog.Filter = 'Dessins / Blocs AutoCAD (*.dwg;*.dxf)|*.dwg;*.dxf|Fichiers DWG (*.dwg)|*.dwg|Fichiers DXF (*.dxf)|*.dxf';"
            "$dialog.FilterIndex = 1;"
            "$dialog.Multiselect = $false;"
            "if ($env:KJL_PICK_INIT -and (Test-Path $env:KJL_PICK_INIT)) { $dialog.InitialDirectory = $env:KJL_PICK_INIT };"
            "$res = $dialog.ShowDialog($owner);"
            "$owner.Dispose();"
            "if ($res -eq [System.Windows.Forms.DialogResult]::OK) {"
            "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8;"
            "Write-Output $dialog.FileName"
            "}"
        )
        env = dict(os.environ)
        env["KJL_PICK_TITLE"] = title
        env["KJL_PICK_INIT"] = init_dir
        try:
            proc = subprocess.run(
                ["powershell", "-NoProfile", "-STA", "-Command", ps_script],
                capture_output=True,
                text=True,
                encoding="utf-8",
                env=env,
                timeout=180,
            )
            if proc.returncode == 0:
                chosen = (proc.stdout or "").strip()
                if chosen:
                    return {"success": True, "cancelled": False, "headless": False, "path": os.path.abspath(chosen)}
                return {"success": True, "cancelled": True, "headless": False, "path": None}
        except Exception:
            pass

    if sys_name == "Darwin":
        try:
            prompt_esc = title.replace('"', '\\"')
            proc = subprocess.run(
                ["osascript", "-e", f'POSIX path of (choose file with prompt "{prompt_esc}" of type {{"dwg", "dxf"}})'],
                capture_output=True,
                text=True,
                timeout=180,
            )
            if proc.returncode == 0 and proc.stdout.strip():
                return {"success": True, "cancelled": False, "headless": False, "path": os.path.abspath(proc.stdout.strip())}
            return {"success": True, "cancelled": True, "headless": False, "path": None}
        except Exception:
            pass

    has_display = sys_name == "Windows" or bool(os.environ.get("DISPLAY") or os.environ.get("WAYLAND_DISPLAY"))
    if has_display:
        try:
            import tkinter as tk
            from tkinter import filedialog
            root = tk.Tk()
            root.withdraw()
            root.attributes("-topmost", True)
            chosen = filedialog.askopenfilename(
                title=title,
                initialdir=init_dir or None,
                filetypes=[("Dessins / Blocs AutoCAD", "*.dwg *.dxf"), ("DWG", "*.dwg"), ("DXF", "*.dxf")],
            )
            root.destroy()
            if chosen:
                return {"success": True, "cancelled": False, "headless": False, "path": os.path.abspath(chosen)}
            return {"success": True, "cancelled": True, "headless": False, "path": None}
        except Exception as err:
            return {"success": False, "cancelled": False, "headless": True, "path": None, "error": str(err)}

    return {
        "success": False,
        "cancelled": False,
        "headless": True,
        "path": None,
        "error": "Aucun environnement graphique local disponible. Saisissez le chemin du fichier ou utilisez l'explorateur intÃ©grÃ©.",
    }


@app.route('/api/pick_cad_file', methods=['GET', 'POST'])
def api_pick_cad_file():
    req_data = (request.json or {}) if request.is_json else {}
    initial = str(req_data.get("initialPath") or "").strip()
    title = str(req_data.get("title") or "SÃ©lectionner un fichier DWG / DXF").strip()
    return jsonify(_pick_cad_file_native(initial_path=initial, title=title))


@app.route('/api/pick_local_folder', methods=['GET', 'POST'])
def api_pick_local_folder():
    req_data = (request.json or {}) if request.is_json else {}
    initial = str(req_data.get("initialPath") or "").strip()
    title = str(req_data.get("title") or "SÃ©lectionner un dossier de bibliothÃ¨que KJL").strip()
    result = _pick_folder_native(initial_path=initial, title=title)
    return jsonify(result)


@app.route('/api/browse_fs', methods=['POST'])
def api_browse_fs():
    """Lists real drives, quick folders, or subdirectories on this machine so users can pick any PC path."""
    req_data = request.json or {}
    raw_path = str(req_data.get("path") or "").strip()
    include_files = bool(req_data.get("includeFiles", False))

    quick_places = []
    active = get_active_library_entry()
    if active and active["exists"]:
        quick_places.append({"name": f"Active : {active['name']}", "path": active["path"]})
    if os.path.isdir(DEFAULT_LIBRARY_DIR):
        quick_places.append({"name": "BibliothÃ¨que KJL (dÃ©faut)", "path": os.path.abspath(DEFAULT_LIBRARY_DIR)})
    home = os.path.expanduser("~")
    for label, sub in [("Bureau", "Desktop"), ("Documents", "Documents"), ("TÃ©lÃ©chargements", "Downloads"), ("Dossier Utilisateur", "")]:
        candidate = os.path.join(home, sub) if sub else home
        if os.path.isdir(candidate):
            quick_places.append({"name": label, "path": os.path.abspath(candidate)})

    drives = []
    if platform.system() == "Windows":
        try:
            import ctypes
            mask = ctypes.windll.kernel32.GetLogicalDrives()
            for idx in range(26):
                if mask & (1 << idx):
                    drv = f"{chr(65 + idx)}:\\"
                    if os.path.isdir(drv):
                        drives.append({"name": drv, "path": drv})
        except Exception:
            for letter in "CDEFGHIJKLMNOPQRSTUVWXYZ":
                drv = f"{letter}:\\"
                if os.path.isdir(drv):
                    drives.append({"name": drv, "path": drv})
    else:
        drives.append({"name": "/", "path": "/"})

    if not raw_path:
        return jsonify({
            "success": True,
            "currentPath": "",
            "parentPath": "",
            "quickPlaces": quick_places,
            "drives": drives,
            "directories": drives,
            "files": [],
        })

    target = os.path.abspath(raw_path)
    if not os.path.isdir(target):
        return api_error(f"Dossier introuvable : {target}", 404)
    if not is_safe_browse_path(target):
        return api_error("Accès refusé : ce dossier système n'est pas accessible via l'API.", 403)

    parent = os.path.dirname(target)
    if parent == target:
        parent = ""

    dirs = []
    files = []
    try:
        with os.scandir(target) as it:
            for entry in it:
                if entry.name.startswith(".") or entry.name in ("$RECYCLE.BIN", "System Volume Information", "node_modules"):
                    continue
                try:
                    if entry.is_dir():
                        dirs.append({"name": entry.name, "path": os.path.abspath(entry.path)})
                    elif include_files and entry.is_file() and entry.name.lower().endswith((".dwg", ".dxf")):
                        files.append({"name": entry.name, "path": os.path.abspath(entry.path)})
                except OSError:
                    continue
    except OSError as err:
        return api_error(f"AccÃ¨s refusÃ© au dossier {target} : {err}", 403)

    dirs.sort(key=lambda item: item["name"].lower())
    files.sort(key=lambda item: item["name"].lower())
    return jsonify({
        "success": True,
        "currentPath": target,
        "parentPath": parent,
        "quickPlaces": quick_places,
        "drives": drives,
        "directories": dirs,
        "files": files,
    })


@app.route('/api/browse_local_folder', methods=['GET', 'POST'])
def api_browse_local_folder():
    req_data = (request.json or {}) if request.is_json else {}
    requested = str(req_data.get("path") or "").strip()
    if requested and os.path.isdir(requested):
        return jsonify(os.path.abspath(requested))
    active = get_active_library_entry()
    initial = active["path"] if active and active["exists"] else DEFAULT_LIBRARY_DIR
    picked = _pick_folder_native(initial_path=initial, title="SÃ©lectionner un dossier sur ce PC")
    if not picked.get("headless"):
        return jsonify(picked.get("path") or "")
    return jsonify(initial)


@app.route('/api/get_local_library_content', methods=['GET', 'POST'])
def api_get_local_library_content():
    req_data = request.json or {}
    requested_path = str(req_data.get("path") or "").strip()
    recursive = req_data.get("recursive", True)

    if requested_path:
        root_path = os.path.abspath(requested_path)
        if not os.path.isdir(root_path):
            return api_error(f"Dossier introuvable : {root_path}", 404)
        # Allow scanning of user-chosen directories but block system-sensitive paths
        if not is_safe_browse_path(root_path):
            return api_error("Accès refusé : ce dossier système n'est pas accessible via l'API.", 403)
    else:
        active = get_active_library_entry()
        root_path = active["path"] if active else os.path.abspath(DEFAULT_LIBRARY_DIR)
        if not os.path.isdir(root_path):
            return api_error(f"Dossier bibliothÃ¨que configurÃ© introuvable : {root_path}", 404)

    items = []
    extensions_cat = {
        ".dwg": ("CAD", "CAO"),
        ".dxf": ("CAD", "CAO"),
        ".dwf": ("CAD", "CAO"),
        ".pdf": ("PDF", "Documents"),
        ".docx": ("Word", "Documents"),
        ".doc": ("Word", "Documents"),
        ".txt": ("Text", "Documents"),
        ".xlsx": ("Excel", "Tableurs"),
        ".xls": ("Excel", "Tableurs"),
        ".csv": ("CSV", "Tableurs"),
        ".zip": ("Zip", "Archives"),
        ".rar": ("Rar", "Archives"),
        ".7z": ("7Z", "Archives"),
        ".png": ("Image", "Images"),
        ".jpg": ("Image", "Images"),
        ".jpeg": ("Image", "Images"),
        ".bmp": ("Image", "Images"),
    }
    
    try:
        if recursive:
            for dirpath, dirnames, filenames in os.walk(root_path):
                dirnames[:] = [d for d in dirnames if not d.startswith('.') and d != 'node_modules']
                if ".kjl_trash" in dirpath or ".kjl_" in dirpath:
                    continue
                    
                for filename in filenames:
                    ext = os.path.splitext(filename)[1].lower()
                    if ext in extensions_cat:
                        full_path = os.path.join(dirpath, filename)
                        
                        try:
                            size_str = format_size(os.path.getsize(full_path))
                            date_str = datetime.fromtimestamp(os.path.getmtime(full_path)).strftime('%d/%m/%Y %H:%M')
                        except OSError:
                            size_str = ""
                            date_str = ""
                            
                        category, main_cat = extensions_cat[ext]
                        hash_val = get_file_md5(full_path)
                        tags = get_file_tags(full_path)
                        
                        items.append({
                            "id": f"rec_{abs(hash(full_path))}",
                            "name": filename,
                            "isFolder": False,
                            "extension": ext,
                            "category": category,
                            "mainCategory": main_cat,
                            "path": full_path,
                            "size": size_str,
                            "modified": date_str,
                            "relativeDir": os.path.relpath(dirpath, root_path).replace('\\', '/'),
                            "hash": hash_val,
                            "tags": tags
                        })
        else:
            for entry in os.scandir(root_path):
                if entry.name.startswith('.') or entry.name == 'node_modules' or ".kjl_" in entry.name:
                    continue
                
                mtime_str = ""
                try:
                    mtime_str = datetime.fromtimestamp(entry.stat().st_mtime).strftime('%d/%m/%Y %H:%M')
                except OSError:
                    pass
                    
                if entry.is_dir():
                    items.append({
                        "name": entry.name,
                        "isFolder": True,
                        "path": entry.path,
                        "size": "--",
                        "modified": mtime_str,
                        "category": "Folder",
                        "mainCategory": "Folders"
                    })
                elif entry.is_file():
                    ext = os.path.splitext(entry.name)[1].lower()
                    if ext in extensions_cat:
                        try:
                            size_str = format_size(entry.stat().st_size)
                        except OSError:
                            size_str = ""
                            
                        category, main_cat = extensions_cat[ext]
                        hash_val = get_file_md5(entry.path)
                        tags = get_file_tags(entry.path)
                        
                        items.append({
                            "id": f"rec_{abs(hash(entry.path))}",
                            "name": entry.name,
                            "isFolder": False,
                            "extension": ext,
                            "category": category,
                            "mainCategory": main_cat,
                            "path": entry.path,
                            "size": size_str,
                            "modified": mtime_str,
                            "hash": hash_val,
                            "tags": tags
                        })
    except Exception as e:
        return api_error(f"Lecture du dossier bibliothÃ¨que impossible : {e}")

    items.sort(key=lambda x: (not x.get("isFolder", False), x["name"].lower()))
    return jsonify(items)

@app.route('/api/get_all_duplicates', methods=['GET', 'POST'])
def api_get_all_duplicates():
    req_data = request.json or {}
    requested_path = str(req_data.get("rootPath") or "").strip()
    algorithm = req_data.get("algorithm", "sha256").lower() # support both "sha256" and "md5", default is sha256
    if algorithm not in ["sha256", "md5"]:
        algorithm = "sha256"

    if requested_path:
        root_path = os.path.abspath(requested_path)
    else:
        active = get_active_library_entry()
        root_path = active["path"] if active else os.path.abspath(DEFAULT_LIBRARY_DIR)

    if not os.path.isdir(root_path):
        return api_error(f"Dossier introuvable pour l'analyse des doublons : {root_path}", 404)
    if not is_safe_browse_path(root_path):
        return api_error("Accès refusé : ce dossier système n'est pas accessible via l'API.", 403)

    import collections
    duplicates = collections.defaultdict(list)
    extensions_cat = ['.dwg', '.dxf', '.dwf', '.pdf', '.docx', '.doc', '.txt', '.xlsx', '.xls', '.csv', '.zip', '.rar', '.7z', '.png', '.jpg', '.jpeg', '.bmp']

    for dirpath, dirnames, filenames in os.walk(root_path):
        dirnames[:] = [d for d in dirnames if not d.startswith('.') and d != 'node_modules']
        if ".kjl_trash" in dirpath or ".kjl_" in dirpath:
            continue

        for filename in filenames:
            ext = os.path.splitext(filename)[1].lower()
            if ext in extensions_cat:
                full_path = os.path.join(dirpath, filename)
                hash_val = get_file_sha256(full_path) if algorithm == "sha256" else get_file_md5(full_path)
                if hash_val:
                    relative_dir = os.path.relpath(dirpath, root_path).replace('\\', '/')
                    try:
                        sz = format_size(os.path.getsize(full_path))
                    except OSError:
                        sz = ""
                    duplicates[hash_val].append({
                        "id": f"rec_{abs(hash(full_path))}",
                        "name": filename,
                        "path": full_path,
                        "size": sz,
                        "relativeDir": relative_dir,
                        "extension": ext,
                        "hash": hash_val
                    })

    result = []
    for h_val, files in duplicates.items():
        if len(files) > 1:
            result.append({
                "hash": h_val,
                "items": files
            })
    return jsonify(result)


@app.route('/api/batch_add_tags', methods=['GET', 'POST'])
def api_batch_add_tags():
    req_data = request.json or {}
    paths = req_data.get("paths", [])
    tags_list = req_data.get("tags", [])

    tags_index = load_json_file(".kjl_tags.json", {})
    if not isinstance(tags_index, dict):
        tags_index = {}
    for p in paths:
        key = asset_storage_key(p)
        current_tags = list(tags_index.get(key, []))
        for t in tags_list:
            if t and t not in current_tags:
                current_tags.append(t)
        tags_index[key] = current_tags
    saved = save_json_file(".kjl_tags.json", tags_index)
    return jsonify({"success": saved, "error": None if saved else "Ã‰criture des tags impossible."})


@app.route('/api/batch_set_tags', methods=['GET', 'POST'])
def api_batch_set_tags():
    req_data = request.json or {}
    paths = req_data.get("paths", [])
    tags_list = req_data.get("tags", [])

    tags_index = load_json_file(".kjl_tags.json", {})
    if not isinstance(tags_index, dict):
        tags_index = {}
    clean_tags = [t.strip() for t in tags_list if t and t.strip()]
    for p in paths:
        key = asset_storage_key(p)
        tags_index[key] = list(set(clean_tags))
    saved = save_json_file(".kjl_tags.json", tags_index)
    return jsonify({"success": saved, "error": None if saved else "Ã‰criture des tags impossible."})


@app.route('/api/move_to_trash', methods=['GET', 'POST'])
def api_move_to_trash():
    req_data = request.json or {}
    filepaths = req_data.get("filepaths", [])

    trash_dir = os.path.join(BASE_DIR, "library_source", ".kjl_trash")
    os.makedirs(trash_dir, exist_ok=True)
    trash_index = load_json_file(".kjl_trash/trash_index.json", {})
    if not isinstance(trash_index, dict):
        trash_index = {}
    if not isinstance(filepaths, list):
        filepaths = [filepaths]

    success_count = 0
    errors = []

    for fp in filepaths:
        abs_fp = os.path.abspath(fp)
        if not os.path.exists(abs_fp):
            errors.append(f"Fichier inexistant: {fp}")
            continue
        # Prevent moving system-critical files
        if not is_safe_browse_path(abs_fp):
            errors.append(f"Accès refusé : fichier système protégé : {fp}")
            continue

        filename = os.path.basename(abs_fp)
        timestamp = datetime.now().strftime("%Y%m%d%H%M%S_%f")
        trash_filename = f"{timestamp}_{filename}"
        dest_path = os.path.join(trash_dir, trash_filename)

        try:
            shutil.move(abs_fp, dest_path)
            sz = os.path.getsize(dest_path)
            trash_index[trash_filename] = {
                "original_path": abs_fp,
                "rel_path": asset_storage_key(abs_fp),
                "filename": filename,
                "deleted_at": datetime.now().strftime("%d/%m/%Y %H:%M"),
                "size": format_size(sz),
                "extension": os.path.splitext(filename)[1].lower()
            }
            success_count += 1
        except Exception as e:
            errors.append(f"Erreur smart-trash : {str(e)}")

    save_json_file(".kjl_trash/trash_index.json", trash_index)
    return jsonify({"success": success_count > 0, "count": success_count, "errors": errors})

@app.route('/api/get_trash_items', methods=['GET', 'POST'])
def api_get_trash_items():
    trash_index = load_json_file(".kjl_trash/trash_index.json", {})
    result = []
    trash_dir = os.path.join(BASE_DIR, "library_source", ".kjl_trash")
    
    updated_index = {}
    changed = False
    
    for trash_filename, info in trash_index.items():
        full_trash_path = os.path.join(trash_dir, trash_filename)
        if os.path.exists(full_trash_path):
            updated_index[trash_filename] = info
            result.append({
                "id": trash_filename,
                "name": info["filename"],
                "path": info["original_path"],
                "trash_path": full_trash_path,
                "deleted_at": info["deleted_at"],
                "size": info["size"],
                "extension": info["extension"]
            })
        else:
            changed = True
            
    if changed:
        save_json_file(".kjl_trash/trash_index.json", updated_index)
        
    return jsonify(result)

@app.route('/api/restore_from_trash', methods=['GET', 'POST'])
def api_restore_from_trash():
    req_data = request.json or {}
    trash_filenames = req_data.get("trashFilenames", [])
    if not isinstance(trash_filenames, list):
        trash_filenames = [trash_filenames]
        
    trash_index = load_json_file(".kjl_trash/trash_index.json", {})
    trash_dir = os.path.join(BASE_DIR, "library_source", ".kjl_trash")
    
    success_count = 0
    errors = []
    
    for tf in trash_filenames:
        if tf not in trash_index:
            errors.append(f"Introuvable: {tf}")
            continue
            
        info = trash_index[tf]
        src_path = os.path.join(trash_dir, tf)
        dest_path = os.path.abspath(info["original_path"])

        # Re-validate destination before restoring (protect against tampered trash_index.json)
        if not is_safe_browse_path(dest_path):
            errors.append(f"Restauration refusée : destination système protégée pour {info['filename']}")
            continue

        os.makedirs(os.path.dirname(dest_path), exist_ok=True)
        
        try:
            shutil.move(src_path, dest_path)
            del trash_index[tf]
            success_count += 1
        except Exception as e:
            errors.append(f"Erreur de restauration de {info['filename']}: {str(e)}")
            
    save_json_file(".kjl_trash/trash_index.json", trash_index)
    return jsonify({"success": success_count > 0, "count": success_count, "errors": errors})

@app.route('/api/empty_trash', methods=['GET', 'POST'])
def api_empty_trash():
    trash_dir = os.path.join(BASE_DIR, "library_source", ".kjl_trash")
    try:
        if os.path.exists(trash_dir):
            shutil.rmtree(trash_dir)
        os.makedirs(trash_dir, exist_ok=True)
        saved = save_json_file(".kjl_trash/trash_index.json", {})
    except Exception as e:
        return api_error(f"Vidage de la corbeille impossible : {e}")
    return jsonify({"success": saved})

@app.route('/api/get_virtual_collections', methods=['GET', 'POST'])
def api_get_virtual_collections():
    return jsonify(load_json_file(".kjl_collections.json", {}))

@app.route('/api/create_virtual_collection', methods=['GET', 'POST'])
def api_create_virtual_collection():
    req_data = request.json or {}
    name = str(req_data.get("name") or "").strip()
    if not name:
        return api_error("Nom de collection manquant.", 400)
    colls = load_json_file(".kjl_collections.json", {})
    if not isinstance(colls, dict):
        colls = {}
    colls.setdefault(name, [])
    if not save_json_file(".kjl_collections.json", colls):
        return api_error("Ã‰criture des collections impossible.")
    return jsonify(colls)

@app.route('/api/add_to_virtual_collection', methods=['GET', 'POST'])
def api_add_to_virtual_collection():
    req_data = request.json or {}
    coll_name = req_data.get("collName", "")
    filepaths = req_data.get("filepaths", [])

    colls = load_json_file(".kjl_collections.json", {})
    if coll_name not in colls:
        return api_error("Collection introuvable.", 404)

    for fp in filepaths:
        abs_fp = os.path.abspath(fp)
        if not os.path.exists(abs_fp):
            continue
        key = asset_storage_key(abs_fp)
        if key not in colls[coll_name]:
            colls[coll_name].append(key)

    if not save_json_file(".kjl_collections.json", colls):
        return api_error("Ã‰criture des collections impossible.")
    return jsonify(colls)

@app.route('/api/remove_from_virtual_collection', methods=['GET', 'POST'])
def api_remove_from_virtual_collection():
    req_data = request.json or {}
    coll_name = req_data.get("collName", "")
    filepaths = req_data.get("filepaths", [])

    colls = load_json_file(".kjl_collections.json", {})
    if coll_name in colls:
        for fp in filepaths:
            key = asset_storage_key(fp)
            if key in colls[coll_name]:
                colls[coll_name].remove(key)
            elif fp in colls[coll_name]:
                colls[coll_name].remove(fp)
        save_json_file(".kjl_collections.json", colls)
    return jsonify(colls)

@app.route('/api/delete_virtual_collection', methods=['GET', 'POST'])
def api_delete_virtual_collection():
    req_data = request.json or {}
    name = req_data.get("name", "")
    colls = load_json_file(".kjl_collections.json", {})
    if name in colls:
        del colls[name]
        save_json_file(".kjl_collections.json", colls)
    return jsonify(colls)

@app.route('/api/open_file_default', methods=['POST'])
def api_open_file_default():
    req_data = request.json or {}
    try:
        filepath = resolve_document_path(req_data.get("filepath", ""))
    except Exception as err:
        return jsonify({"success": False, "error": str(err)}), 400

    try:
        sys_platform = platform.system()
        if sys_platform == 'Windows':
            os.startfile(filepath)
        elif sys_platform == 'Darwin':
            subprocess.run(["open", filepath])
        else:
            subprocess.run(["xdg-open", filepath])
        return jsonify({"success": True})
    except Exception as e:
        return jsonify({"success": False, "error": str(e)})


@app.route('/api/insert_cad_block', methods=['GET', 'POST'])
def api_insert_cad_block():
    req_data = request.json or {}
    cad_logger.serialize("api_insert_cad_block received payload", req_data)

    filepath = str(req_data.get("filepath") or "").strip()
    if not filepath:
        return api_error("Chemin de bloc manquant.", 400)

    try:
        abs_path = resolve_document_path(filepath)
    except Exception as err:
        return api_error(str(err), 404)

    payload = cad_proxy(
        "cad/insert_cad_block",
        {
            "filepath": abs_path,
            "interactive": bool(req_data.get("interactive", False)),
            "coords": req_data.get("coords") or {},
            "scale": float(req_data.get("scale", 1.0)),
            "rotation": float(req_data.get("rotation", 0.0)),
        },
        error_prefix="Insertion AutoCAD impossible",
    )
    payload["path"] = abs_path
    cad_logger.success("NET", f"Bloc '{payload.get('blockName', '')}' insÃ©rÃ© ({payload.get('strategy', '')}).", insert=True)
    return jsonify(payload)


@app.route('/api/insert_entities_with_handles', methods=['GET', 'POST'])
def api_insert_entities_with_handles():
    """ Creates real AutoCAD entities via the in-process .NET plugin. """
    req_data = request.json or {}
    cad_logger.serialize("api_insert_entities_with_handles payload", req_data)
    payload = cad_proxy("cad/insert_entities_with_handles", req_data, error_prefix="Insertion AutoCAD impossible")
    cad_logger.serialize("api_insert_entities_with_handles returning response", payload)
    return jsonify(payload)

# =========================================================================
# CAD LOGGING & DIAGNOSTIC ENDPOINTS
# =========================================================================

@app.route('/api/get_cad_logs', methods=['GET', 'POST'])
def api_get_cad_logs():
    req_data = request.json or {} if request.is_json else {}
    limit = int(request.args.get("limit", req_data.get("limit", 150)))
    level_filter = request.args.get("level", req_data.get("level", None))
    logs = cad_logger.get_recent_logs(limit=limit, level_filter=level_filter)
    return jsonify({"success": True, "logs": logs, "total": len(logs)})

@app.route('/api/clear_cad_logs', methods=['GET', 'POST'])
def api_clear_cad_logs():
    cad_logger.clear()
    return jsonify({"success": True, "message": "CAD logs cleared successfully."})

@app.route('/api/run_connection_test', methods=['GET', 'POST'])
def api_run_connection_test():
    try:
        from connection_test import run_all_diagnostics
    except ImportError:
        # Dynamically import connection-test.py
        import importlib.util
        spec = importlib.util.spec_from_file_location("connection_test", os.path.join(BASE_DIR, "connection-test.py"))
        connection_test = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(connection_test)
        run_all_diagnostics = connection_test.run_all_diagnostics

    diag = run_all_diagnostics()
    return jsonify({
        "success": diag.failed == 0,
        "passed": diag.passed,
        "failed": diag.failed,
        "warnings": diag.warnings,
        "skipped": diag.skipped,
        "steps": diag.steps
    })


@app.route('/api/update_entities_live', methods=['GET', 'POST'])
def api_update_entities_live():
    req_data = request.json or {}
    return jsonify(cad_proxy("cad/update_entities_live", req_data, error_prefix="Mise Ã  jour AutoCAD impossible"))


@app.route('/api/run_version_audit', methods=['GET', 'POST'])
def api_run_version_audit():
    """Compares the source hash stored on each block definition with the configured library files."""
    records = library_asset_records(all_libraries=True)
    by_name = {record["name"].upper(): record for record in records}
    cad_items = cad_proxy("cad/run_version_audit", {}, error_prefix="Audit des blocs impossible")

    result = []
    for item in cad_items:
        name = str(item.get("name") or "").upper()
        record = by_name.get(name)
        library_version = ""
        if record:
            library_version = get_file_sha256(record["fullPath"])[:12].upper()
        current_version = str(item.get("current_version") or "").upper()
        status = (
            "unavailable" if not library_version
            else "untracked" if not current_version
            else "current" if current_version == library_version
            else "outdated"
        )
        result.append({
            "id": record["id"] if record else name,
            "name": name,
            "current_version": current_version,
            "library_version": library_version,
            "library_name": record["libraryName"] if record else "",
            "count": int(item.get("count") or 0),
            "status": status,
        })
    return jsonify(result)


@app.route('/api/update_asset', methods=['GET', 'POST'])
def api_update_asset():
    """ Replaces real block occurrences in the active drawing with the library DWG. """
    req_data = request.json or {}
    name = str(req_data.get("name") or "").strip()
    record = next(
        (r for r in library_asset_records(all_libraries=True)
         if r["name"].upper() == name.upper() or r["path"] == name or r["relativePath"] == name),
        None,
    )
    if not record:
        return api_error("Asset bibliothÃ¨que introuvable.", 404)

    source_path = record["fullPath"]
    return jsonify(cad_proxy(
        "cad/update_asset",
        {"blockName": record["name"], "sourcePath": source_path},
        error_prefix="Mise Ã  jour du bloc impossible",
    ))


@app.route('/api/merge_assets', methods=['GET', 'POST'])
def api_merge_assets():
    return api_error("La fusion d'assets n'est pas implÃ©mentÃ©e dans ce bridge.", 501)


@app.route('/api/scan_status', methods=['GET', 'POST'])
def api_scan_status():
    return jsonify(scan_status_payload())


@app.route('/api/scan_blocks', methods=['GET', 'POST'])
def api_scan_blocks():
    req_data = request.get_json(silent=True) or {}
    blocks = cad_proxy("cad/scan_blocks", req_data, timeout=120.0, error_prefix="Comptage des blocs impossible")
    with STATE_LOCK:
        WATCHDOG_STATE["last_scanned_blocks"] = list(blocks)
        doc_path = str(WATCHDOG_STATE.get("document_path") or "")
        doc_name = str(WATCHDOG_STATE.get("active_document") or "")
    _, doc_key, _ = PREVIEW_CACHE.resolve_db_and_keys(doc_path, doc_name)
    PREVIEW_CACHE.invalidate_session_verification(doc_key)
    return jsonify(blocks)

@app.route('/api/export_to_excel', methods=['GET', 'POST'])
def api_export_to_excel():
    import csv
    req_data = request.json or {}
    rows = req_data.get("data") or []
    custom_path = req_data.get("filepath") or req_data.get("directory")
    
    if custom_path:
        # Utiliser le chemin personnalisé fourni par l'utilisateur
        if custom_path.endswith('.csv') or custom_path.endswith('.xlsx'):
            filepath = custom_path
            export_dir = os.path.dirname(filepath)
        else:
            # C'est un dossier, créer le nom de fichier automatiquement
            export_dir = custom_path
            is_polyline = bool(rows) and isinstance(rows[0], dict) and ("x" in rows[0] and "point" in rows[0])
            prefix = "implantation_polyligne" if is_polyline else "block_counts"
            filepath = os.path.join(export_dir, f"{prefix}_{datetime.now():%Y%m%d_%H%M%S}.csv")
    else:
        # Comportement par défaut : dossier exports
        export_dir = os.path.join(BASE_DIR, "library_source", "exports")
        is_polyline = bool(rows) and isinstance(rows[0], dict) and ("x" in rows[0] and "point" in rows[0])
        prefix = "implantation_polyligne" if is_polyline else "block_counts"
        filepath = os.path.join(export_dir, f"{prefix}_{datetime.now():%Y%m%d_%H%M%S}.csv")
    
    os.makedirs(export_dir, exist_ok=True)
    
    try:
        with open(filepath, 'w', encoding='utf-8-sig', newline='') as handle:
            writer = csv.writer(handle, delimiter=';')
            is_polyline = bool(rows) and isinstance(rows[0], dict) and ("x" in rows[0] and "point" in rows[0])
            if is_polyline:
                writer.writerow(["Point", "X", "Y", "Z", "Distance cumulÃ©e", "Type Segment", "Bulge", "Rayon"])
                for item in rows:
                    writer.writerow([
                        item.get("point", ""),
                        item.get("x", ""),
                        item.get("y", ""),
                        item.get("z", "0"),
                        item.get("distance", "0"),
                        item.get("segmentType", "Line"),
                        item.get("bulge", "0"),
                        item.get("radius", ""),
                    ])
            else:
                writer.writerow(["Nom du bloc", "QuantitÃ©", "Type"])
                for item in rows:
                    writer.writerow([
                        item.get("name", ""), item.get("count", 0), item.get("type", "Static")
                    ])
    except Exception as err:
        return api_error(f"Export CSV impossible : {err}")
    return jsonify({"success": True, "path": filepath})

@app.route('/api/run_block_count_selection', methods=['GET', 'POST'])
def api_run_block_count_selection():
    return jsonify(cad_proxy("cad/run_block_count_selection", {}, timeout=180.0, error_prefix="Comptage de la sÃ©lection impossible"))


@app.route('/api/colorize_selected_blocks', methods=['GET', 'POST'])
def api_colorize_selected_blocks():
    req_data = request.json or {}
    return jsonify(cad_proxy(
        "cad/colorize_selected_blocks",
        req_data,
        timeout=180.0,
        error_prefix="Coloration des blocs sÃ©lectionnÃ©s impossible",
    ))


@app.route('/api/scan_block_xray', methods=['GET', 'POST'])
def api_scan_block_xray():
    return jsonify(cad_proxy(
        "cad/scan_block_xray",
        {},
        timeout=180.0,
        error_prefix="Analyse X-Ray impossible",
    ))


@app.route('/api/get_block_heatmap', methods=['GET', 'POST'])
def api_get_block_heatmap():
    return jsonify(cad_proxy(
        "cad/get_block_heatmap",
        {},
        timeout=120.0,
        error_prefix="Analyse de densitÃ© des blocs impossible",
    ))


@app.route('/api/search_drawing', methods=['POST'])
def api_search_drawing():
    req_data = request.json or {}
    return jsonify(cad_proxy(
        "cad/search_drawing",
        req_data,
        timeout=120.0,
        error_prefix="Recherche dans le dessin impossible",
    ))


@app.route('/api/zoom_entity', methods=['POST'])
def api_zoom_entity():
    req_data = request.json or {}
    return jsonify(cad_proxy(
        "cad/zoom_entity",
        req_data,
        timeout=30.0,
        error_prefix="Zoom automatique sur l'Ã©lÃ©ment impossible",
    ))


@app.route('/api/create_cad_table', methods=['GET', 'POST'])
def api_create_cad_table():
    req_data = request.json or {}
    return jsonify(cad_proxy("cad/create_cad_table", req_data, error_prefix="CrÃ©ation de table AutoCAD impossible"))


@app.route('/api/create_implantation_table', methods=['POST'])
def api_create_implantation_table():
    req_data = request.json or {}
    return jsonify(cad_proxy(
        "cad/create_implantation_table",
        req_data,
        timeout=125.0,
        error_prefix="CrÃ©ation du tableau d'implantation impossible",
    ))


@app.route('/api/distribute_blocks_polyline', methods=['POST'])
def api_distribute_blocks_polyline():
    req_data = request.json or {}
    return jsonify(cad_proxy(
        "cad/distribute_blocks_polyline",
        req_data,
        timeout=120.0,
        error_prefix="Calepinage sur polyligne impossible",
    ))


@app.route('/api/get_layer_takeoff', methods=['GET', 'POST'])
def api_get_layer_takeoff():
    req_data = request.json or {}
    return jsonify(cad_proxy(
        "cad/get_layer_takeoff",
        req_data,
        timeout=60.0,
        error_prefix="Calcul du mÃ©trÃ© par calque impossible",
    ))


@app.route('/api/place_takeoff_mleader', methods=['POST'])
def api_place_takeoff_mleader():
    req_data = request.json or {}
    return jsonify(cad_proxy(
        "cad/place_takeoff_mleader",
        req_data,
        timeout=125.0,
        error_prefix="Placement du MLeader mÃ©trÃ© impossible",
    ))


@app.route('/api/sync_takeoff_mleaders', methods=['POST'])
def api_sync_takeoff_mleaders():
    req_data = request.json or {}
    return jsonify(cad_proxy(
        "cad/sync_takeoff_mleaders",
        req_data,
        timeout=60.0,
        error_prefix="Synchronisation des MLeaders mÃ©trÃ© impossible",
    ))


@app.route('/api/delete_takeoff_mleaders', methods=['POST'])
def api_delete_takeoff_mleaders():
    req_data = request.json or {}
    return jsonify(cad_proxy(
        "cad/delete_takeoff_mleaders",
        req_data,
        timeout=60.0,
        error_prefix="Suppression des MLeaders mÃ©trÃ© impossible",
    ))

@app.route('/api/export_counter_excel', methods=['GET', 'POST'])
def api_export_counter_excel():
    req_data = request.json or {}
    counts_data = req_data.get("data", [])
    settings = req_data.get("settings", {})
    
    title = settings.get("title", "Rapport de Comptage de Blocs")
    header_name = settings.get("headerName", "Nom du Bloc")
    header_count = settings.get("headerCount", "QuantitÃ©")
    header_type = settings.get("headerType", "Type")
    
    import os
    import csv
    
    try:
        home_dir = os.path.expanduser('~')
        expo_dir = os.path.join(home_dir, 'AutoCAD_KJL_Exports')
        if not os.path.exists(expo_dir):
            os.makedirs(expo_dir)
        filepath = os.path.join(expo_dir, 'counts_report.csv')
        
        with open(filepath, 'w', encoding='utf-8-sig', newline='') as f:
            writer = csv.writer(f, delimiter=';')
            writer.writerow([title])
            writer.writerow([])
            writer.writerow([header_name, header_count, header_type])
            for item in counts_data:
                writer.writerow([
                    item.get('name', ''),
                    item.get('count', '0'),
                    item.get('type', 'Static')
                ])
                
        display_path = filepath.replace('/', '\\')
        return jsonify({"success": True, "path": display_path})
    except Exception as e:
        return api_error(f"Export du comptage impossible : {e}")

@app.route('/api/fetch_layers', methods=['GET', 'POST'])
def api_fetch_layers():
    layers = cad_proxy("cad/fetch_layers", {}, error_prefix="Lecture des calques impossible")
    with STATE_LOCK:
        WATCHDOG_STATE["last_fetched_layers"] = list(layers)
    return jsonify(layers)


@app.route('/api/get_linetypes', methods=['GET', 'POST'])
def api_get_linetypes():
    return jsonify(cad_proxy("cad/get_linetypes", {}, error_prefix="Lecture des types de ligne impossible"))


@app.route('/api/apply_layers', methods=['GET', 'POST'])
def api_apply_layers():
    req_data = request.json or {}
    return jsonify(cad_proxy("cad/apply_layers", req_data, error_prefix="Application des calques impossible"))


def _layer_export_path():
    export_dir = os.path.join(BASE_DIR, "library_source", "exports")
    os.makedirs(export_dir, exist_ok=True)
    return os.path.join(export_dir, f"layers_{datetime.now():%Y%m%d_%H%M%S}.csv")


@app.route('/api/export_layers_csv', methods=['GET', 'POST'])
def api_export_layers_csv():
    import csv
    req_data = request.json or {}
    rows = req_data.get("layers") or []
    if not rows:
        with STATE_LOCK:
            rows = list(WATCHDOG_STATE.get("last_fetched_layers") or [])
    if not rows:
        return api_error("Aucun calque Ã  exporter.", 404)
    path = _layer_export_path()
    try:
        with open(path, 'w', encoding='utf-8-sig', newline='') as handle:
            writer = csv.writer(handle, delimiter=';')
            writer.writerow(["Nom", "Couleur", "Type de ligne", "GelÃ©", "VerrouillÃ©", "Visible"])
            for layer in rows:
                writer.writerow([
                    layer.get("name", ""), layer.get("color", ""), layer.get("linetype", ""),
                    layer.get("isFrozen", False), layer.get("isLocked", False), layer.get("visible", True),
                ])
    except Exception as err:
        return api_error(f"Export des calques impossible : {err}")
    return jsonify({"success": True, "path": path})


@app.route('/api/import_layers', methods=['GET', 'POST'])
def api_import_layers():
    return api_error("L'import de calques depuis un fichier n'est pas implÃ©mentÃ© dans ce bridge.", 501)


@app.route('/api/scan_definitions_status', methods=['GET', 'POST'])
def api_scan_definitions_status():
    return jsonify(definition_scan_status_payload())


@app.route('/api/scan_definitions_result', methods=['GET', 'POST'])
def api_scan_definitions_result():
    return jsonify(cad_proxy("cad/scan_definitions_result", {}, method="GET", error_prefix="Lecture des rÃ©sultats impossible"))


@app.route('/api/scan_block_definitions', methods=['GET', 'POST'])
def api_scan_block_definitions():
    """Runs the in-memory .NET block-definition scan directly (completes in milliseconds)."""
    req_data = request.get_json(silent=True) or {}
    blocks = cad_proxy(
        "cad/scan_block_definitions",
        req_data,
        timeout=120.0,
        error_prefix="Analyse des dÃ©finitions de blocs impossible",
    )
    with STATE_LOCK:
        WATCHDOG_STATE["last_scanned_blocks"] = list(blocks)
        doc_path = str(WATCHDOG_STATE.get("document_path") or "")
        doc_name = str(WATCHDOG_STATE.get("active_document") or "")
    db_path, doc_key, _ = PREVIEW_CACHE.resolve_db_and_keys(doc_path, doc_name)
    PREVIEW_CACHE.invalidate_session_verification(doc_key)
    live_names = [b.get("name", "") for b in blocks if isinstance(b, dict) and b.get("name")]
    if live_names:
        PREVIEW_CACHE.prune_missing_blocks(db_path, doc_key, live_names)
    return jsonify(blocks)


@app.route('/api/preview_purge_blocks', methods=['GET', 'POST'])
def api_preview_purge_blocks():
    return jsonify(cad_proxy("cad/preview_purge_blocks", {}, error_prefix="Audit des blocs inutilisÃ©s impossible"))


@app.route('/api/purge_unused_blocks', methods=['POST'])
def api_purge_unused_blocks():
    req_data = request.json or {}
    res = cad_proxy("cad/purge_unused_blocks", req_data, error_prefix="Purge des blocs impossible")
    PREVIEW_CACHE.invalidate_session_verification()
    return jsonify(res)


@app.route('/api/rename_block', methods=['GET', 'POST'])
def api_rename_block():
    req_data = request.json or {}
    return jsonify(cad_proxy("cad/rename_block", req_data, error_prefix="Renommage du bloc impossible"))


@app.route('/api/batch_rename_blocks', methods=['GET', 'POST'])
def api_batch_rename_blocks():
    req_data = request.json or {}
    return jsonify(cad_proxy("cad/batch_rename_blocks", req_data, error_prefix="Renommage par lot impossible"))


@app.route('/api/inspect_external_drawing', methods=['POST'])
def api_inspect_external_drawing():
    req_data = request.json or {}
    return jsonify(cad_proxy(
        "cad/inspect_external_drawing",
        req_data,
        timeout=90.0,
        error_prefix="Lecture des blocs du dessin source impossible",
    ))


@app.route('/api/replace_blocks', methods=['POST'])
def api_replace_blocks():
    req_data = request.json or {}
    res = cad_proxy(
        "cad/replace_blocks",
        req_data,
        timeout=180.0,
        error_prefix="Remplacement des blocs impossible",
    )
    if isinstance(res, dict) and res.get("success") and not req_data.get("dryRun"):
        with STATE_LOCK:
            doc_path = str(WATCHDOG_STATE.get("document_path") or "")
            doc_name = str(WATCHDOG_STATE.get("active_document") or "")
        _, doc_key, _ = PREVIEW_CACHE.resolve_db_and_keys(doc_path, doc_name)
        PREVIEW_CACHE.invalidate_session_verification(doc_key)
    return jsonify(res)


def _wblock_export_path(block_name, export_dir=None):
    """
    Resolves a real user-selected export directory.

    No silent fallback: when a path is supplied it must already exist and be a
    directory. Only the no-path legacy call uses the project exports folder.
    """
    if export_dir is None:
        export_dir = os.path.join(BASE_DIR, "library_source", "exports")
    export_dir = os.path.abspath(str(export_dir))
    if not os.path.isdir(export_dir):
        raise ValueError(f"Dossier d'export introuvable : {export_dir}")
    safe_name = "".join(c if c.isalnum() or c in "-_" else "_" for c in block_name)
    return os.path.join(export_dir, f"{safe_name}.dwg")


@app.route('/api/export_wblock', methods=['GET', 'POST'])
def api_export_wblock():
    req_data = request.json or {}
    block_name = str(req_data.get("blockName") or req_data.get("name") or "").strip()
    if not block_name:
        return api_error("Nom de bloc manquant.", 400)
    try:
        output = _wblock_export_path(block_name, req_data.get("path") or req_data.get("exportPath"))
    except Exception as err:
        return api_error(f"Chemin d'export invalide : {err}", 400)
    return jsonify(cad_proxy(
        "cad/export_wblock",
        {"blockName": block_name, "outputPath": output},
        error_prefix="Export WBlock impossible",
    ))


@app.route('/api/batch_export_wblocks', methods=['GET', 'POST'])
def api_batch_export_wblocks():
    req_data = request.json or {}
    block_names = req_data.get("blockNames") or req_data.get("names") or []
    if not block_names:
        return api_error("Aucun bloc Ã  exporter.", 400)
    export_dir = req_data.get("path") or req_data.get("exportPath")
    try:
        if export_dir:
            export_dir = os.path.abspath(str(export_dir))
            if not os.path.isdir(export_dir):
                return api_error(f"Dossier d'export introuvable : {export_dir}", 400)
        else:
            export_dir = os.path.join(BASE_DIR, "library_source", "exports")
            os.makedirs(export_dir, exist_ok=True)
    except Exception as err:
        return api_error(f"Chemin d'export invalide : {err}", 400)

    items = [
        {"name": str(name), "outputPath": _wblock_export_path(str(name), export_dir)}
        for name in block_names
    ]
    return jsonify(cad_proxy(
        "cad/batch_export_wblocks",
        {"items": items, "exportDir": export_dir},
        timeout=300.0,
        error_prefix="Export WBlock impossible",
    ))


@app.route('/api/analyze_duplicates', methods=['GET', 'POST'])
def api_analyze_duplicates():
    req_data = request.json or {}
    blocks = req_data.get("blocks") or []
    groups = {}
    for block in blocks:
        name = str(block.get("name", "")).upper()
        signature = name
        if not signature:
            continue
        groups.setdefault(signature, []).append(block)
    result = [
        {"signature": signature, "items": items}
        for signature, items in sorted(groups.items()) if len(items) > 1
    ]
    return jsonify(result)


@app.route('/api/run_deep_purge', methods=['POST'])
def api_run_deep_purge():
    return jsonify(cad_proxy("cad/run_deep_purge", {}, error_prefix="Purge profonde impossible"))


@app.route('/api/run_drawing_cleanup', methods=['POST'])
def api_run_drawing_cleanup():
    payload = request.json if isinstance(request.json, dict) else {}
    res = cad_proxy(
        "cad/run_drawing_cleanup",
        payload,
        timeout=180.0,
        error_prefix="Nettoyage complet du dessin impossible",
    )
    PREVIEW_CACHE.invalidate_session_verification()
    return jsonify(res)


@app.route('/api/get_block_previews', methods=['POST'])
def api_get_block_previews():
    req_data = request.json if isinstance(request.json, dict) else {}
    raw_names = req_data.get("names") or []
    names = []
    seen = set()
    for n in raw_names:
        clean = str(n or "").strip()
        if clean and clean not in seen:
            seen.add(clean)
            names.append(clean)
        if len(names) >= 24:
            break

    force_refresh = bool(req_data.get("forceRefresh"))
    max_primitives = int(req_data.get("maxPrimitives") or 360)

    with STATE_LOCK:
        wd_doc_path = str(WATCHDOG_STATE.get("document_path") or "")
        wd_doc_name = str(WATCHDOG_STATE.get("active_document") or "")

    doc_path = str(req_data.get("docPath") or wd_doc_path or "").strip()
    doc_name = str(req_data.get("docName") or wd_doc_name or "").strip()

    if not names:
        return jsonify({"success": True, "previews": {}, "cacheMode": "none"})

    db_path, doc_key, cache_mode = PREVIEW_CACHE.resolve_db_and_keys(doc_path, doc_name)
    cached_map = PREVIEW_CACHE.get_cached_blocks(db_path, doc_key, names)

    previews_out = {}
    to_check = []
    for n in names:
        cached = cached_map.get(n)
        if not force_refresh and cached and PREVIEW_CACHE.is_recently_verified(db_path, doc_key, n, ttl_sec=25.0):
            previews_out[n] = {
                "name": n,
                "svg": cached["svg"],
                "sig": cached["sig"],
                "originX": cached["originX"],
                "originY": cached["originY"],
                "entityCount": cached["entityCount"],
                "truncated": cached["truncated"],
                "source": "cache",
            }
        else:
            to_check.append(n)

    if to_check:
        try:
            cad_items = [
                {
                    "name": n,
                    "knownSig": "" if force_refresh else str((cached_map.get(n) or {}).get("sig") or ""),
                }
                for n in to_check
            ]
            cad_res = cad_proxy(
                "cad/get_block_previews",
                {"items": cad_items, "maxPrimitives": max_primitives},
                timeout=30.0,
                error_prefix="GÃ©nÃ©ration des miniatures impossible",
            )
            actual_doc_path = str(cad_res.get("documentPath") or doc_path or "").strip()
            actual_doc_name = str(cad_res.get("document") or doc_name or "").strip()
            if actual_doc_path and actual_doc_path != doc_path:
                db_path, doc_key, cache_mode = PREVIEW_CACHE.resolve_db_and_keys(actual_doc_path, actual_doc_name)
                cached_map = PREVIEW_CACHE.get_cached_blocks(db_path, doc_key, to_check)

            upserts = []
            for item in (cad_res.get("previews") or []):
                bname = str(item.get("name") or "").strip()
                if not bname:
                    continue
                sig = str(item.get("sig") or "")
                if item.get("unchanged") and bname in cached_map:
                    cached = cached_map[bname]
                    PREVIEW_CACHE.mark_verified(db_path, doc_key, bname, sig or cached["sig"])
                    previews_out[bname] = {
                        "name": bname,
                        "svg": cached["svg"],
                        "sig": cached["sig"],
                        "originX": cached["originX"],
                        "originY": cached["originY"],
                        "entityCount": cached["entityCount"],
                        "truncated": cached["truncated"],
                        "source": "cache_verified",
                    }
                elif item.get("found"):
                    entry = {
                        "name": bname,
                        "sig": sig,
                        "svg": str(item.get("svg") or ""),
                        "originX": float(item.get("originX", 50.0)),
                        "originY": float(item.get("originY", 50.0)),
                        "entityCount": int(item.get("entityCount", 0)),
                        "truncated": bool(item.get("truncated", False)),
                    }
                    upserts.append(entry)
                    PREVIEW_CACHE.mark_verified(db_path, doc_key, bname, sig)
                    previews_out[bname] = {**entry, "source": "live"}
                else:
                    previews_out[bname] = {
                        "name": bname,
                        "svg": "",
                        "sig": "",
                        "originX": 50.0,
                        "originY": 50.0,
                        "entityCount": 0,
                        "truncated": False,
                        "source": "missing",
                    }
            if upserts:
                PREVIEW_CACHE.upsert_blocks(db_path, doc_key, upserts)
        except CADPluginError as err:
            # Serve cached previews gracefully if AutoCAD is transiently busy or disconnected
            for n in to_check:
                cached = cached_map.get(n)
                if cached:
                    previews_out[n] = {
                        "name": n,
                        "svg": cached["svg"],
                        "sig": cached["sig"],
                        "originX": cached["originX"],
                        "originY": cached["originY"],
                        "entityCount": cached["entityCount"],
                        "truncated": cached["truncated"],
                        "source": "cache_offline",
                    }
                else:
                    previews_out[n] = {
                        "name": n,
                        "svg": "",
                        "sig": "",
                        "originX": 50.0,
                        "originY": 50.0,
                        "entityCount": 0,
                        "truncated": False,
                        "source": "error",
                        "error": str(err),
                    }

    return jsonify({
        "success": True,
        "cacheMode": cache_mode,
        "cacheDb": os.path.basename(db_path),
        "previews": previews_out,
    })


@app.route('/api/get_asset_previews', methods=['POST'])
def api_get_asset_previews():
    req_data = request.json if isinstance(request.json, dict) else {}
    raw_items = req_data.get("items") or []
    max_primitives = int(req_data.get("maxPrimitives") or 360)
    previews_out = {}

    for item in raw_items[:12]:
        if not isinstance(item, dict):
            continue
        item_key = str(item.get("key") or item.get("id") or item.get("filePath") or item.get("path") or "").strip()
        file_path = str(item.get("filePath") or item.get("path") or "").strip()
        asset_id = str(item.get("id") or "").strip()
        if not item_key:
            continue

        full_path = None
        if file_path:
            try:
                full_path = resolve_document_path(file_path)
            except Exception:
                full_path = None
        if not full_path and asset_id:
            record = next(
                (r for r in library_asset_records(all_libraries=True)
                 if r["id"] == asset_id or r["path"] == asset_id or r["relativePath"] == asset_id or r["name"] == asset_id),
                None,
            )
            if record:
                full_path = record["fullPath"]

        if not full_path or not os.path.isfile(full_path):
            previews_out[item_key] = {"svg": "", "source": "missing"}
            continue

        ext = os.path.splitext(full_path)[1].lower()
        if ext not in (".dwg", ".dxf"):
            previews_out[item_key] = {"svg": "", "source": "unsupported"}
            continue

        try:
            st = os.stat(full_path)
            file_size = int(st.st_size)
            mtime_ns = int(st.st_mtime_ns)
        except OSError:
            previews_out[item_key] = {"svg": "", "source": "error"}
            continue

        db_path, file_key, cache_mode = PREVIEW_CACHE.resolve_asset_db_and_key(full_path)
        cached = PREVIEW_CACHE.get_cached_asset(db_path, file_key, file_size, mtime_ns)
        if cached:
            previews_out[item_key] = {
                "svg": cached["svg"],
                "entityCount": cached["entityCount"],
                "truncated": cached["truncated"],
                "source": "cache",
                "cacheMode": cache_mode,
            }
            continue

        try:
            cad_res = cad_proxy(
                "cad/get_asset_preview",
                {"fullPath": full_path, "maxPrimitives": max_primitives},
                timeout=45.0,
                error_prefix="AperÃ§u DWG impossible",
            )
            svg = str(cad_res.get("svg") or "")
            entity_count = int(cad_res.get("entityCount", 0))
            truncated = bool(cad_res.get("truncated", False))
            PREVIEW_CACHE.upsert_asset(db_path, file_key, file_size, mtime_ns, svg, entity_count, truncated)
            previews_out[item_key] = {
                "svg": svg,
                "entityCount": entity_count,
                "truncated": truncated,
                "source": "live",
                "cacheMode": cache_mode,
            }
        except CADPluginError as err:
            previews_out[item_key] = {"svg": "", "source": "error", "error": str(err)}

    return jsonify({"success": True, "previews": previews_out})


@app.route('/api/get_block_insertion_points', methods=['GET', 'POST'])
def api_get_block_insertion_points():
    req_data = request.get_json(silent=True) or {}
    return jsonify(cad_proxy("cad/get_block_insertion_points", req_data, error_prefix="Lecture des points d'insertion impossible"))


@app.route('/api/get_open_documents', methods=['GET', 'POST'])
def api_get_open_documents():
    with STATE_LOCK:
        return jsonify(list(WATCHDOG_STATE.get("open_documents") or []))


@app.route('/api/activate_document', methods=['GET', 'POST'])
def api_activate_document():
    req_data = request.json or {}
    target = str(req_data.get("file", "")).strip()
    if not target:
        return api_error("Nom de dessin manquant.", 400)

    target_port = req_data.get("port")
    if target_port is not None:
        try:
            set_active_plugin_url(int(target_port))
        except Exception:
            pass

    res = cad_proxy("cad/activate_document", {"file": target}, error_prefix="Activation du dessin impossible")
    try:
        instances = discover_running_cad_instances(timeout=0.35)
        snap = fetch_plugin_state(timeout=2.0)
        if not snap.get("active_document") and res.get("active_document"):
            snap["active_document"] = res.get("active_document")
            snap["document_path"] = res.get("document_path")
        _sync_watchdog_from_snapshot(snap, instances=instances)
    except Exception:
        pass
    return jsonify(res)


@app.route('/api/get_drawing_stats', methods=['GET', 'POST'])
def api_get_drawing_stats():
    return jsonify(cad_proxy("cad/get_drawing_stats", {}, error_prefix="Statistiques du dessin impossibles"))


@app.route('/api/fetch_mleader_styles', methods=['GET', 'POST'])
def api_fetch_mleader_styles():
    return jsonify(cad_proxy("cad/fetch_mleader_styles", {}, error_prefix="Lecture des styles MLeader impossible"))


@app.route('/api/start_coordinate_labeling', methods=['GET', 'POST'])
def api_start_coordinate_labeling():
    req_data = request.json or {}
    return jsonify(cad_proxy("cad/start_coordinate_labeling", req_data, error_prefix="Ã‰tiquetage des coordonnÃ©es impossible"))


@app.route('/api/update_label_live', methods=['GET', 'POST'])
def api_update_label_live():
    req_data = request.json or {}
    return jsonify(cad_proxy("cad/update_label_live", req_data, error_prefix="Mise Ã  jour de l'Ã©tiquette impossible"))


@app.route('/api/get_block_label_set', methods=['POST'])
def api_get_block_label_set():
    req_data = request.json or {}
    return jsonify(cad_proxy("cad/get_block_label_set", req_data, error_prefix="Lecture des libellÃ©s de blocs impossible"))


@app.route('/api/create_block_labels', methods=['POST'])
def api_create_block_labels():
    req_data = request.json or {}
    return jsonify(cad_proxy("cad/create_block_labels", req_data, timeout=120.0, error_prefix="CrÃ©ation des libellÃ©s impossible"))


@app.route('/api/update_block_labels_live', methods=['POST'])
def api_update_block_labels_live():
    req_data = request.json or {}
    return jsonify(cad_proxy("cad/update_block_labels_live", req_data, timeout=120.0, error_prefix="Mise Ã  jour des libellÃ©s impossible"))


@app.route('/api/delete_block_label_set', methods=['POST'])
def api_delete_block_label_set():
    req_data = request.json or {}
    return jsonify(cad_proxy("cad/delete_block_label_set", req_data, timeout=120.0, error_prefix="Suppression des libellÃ©s impossible"))


# =========================================================================
# BLOCK MANAGER â€” REAL INSPECTOR, HIGHLIGHT, XLSX EXPORT
# =========================================================================
@app.route('/api/get_block_details', methods=['GET', 'POST'])
def api_get_block_details():
    req_data = request.json or {}
    return jsonify(cad_proxy("cad/get_block_details", req_data, error_prefix="Lecture des dÃ©tails du bloc impossible"))


@app.route('/api/zoom_block_instance', methods=['POST'])
def api_zoom_block_instance():
    req_data = request.json or {}
    return jsonify(cad_proxy("cad/zoom_block_instance", req_data, error_prefix="Zoom sur l'occurrence impossible"))


@app.route('/api/update_block_instance', methods=['POST'])
def api_update_block_instance():
    req_data = request.json or {}
    return jsonify(cad_proxy(
        "cad/update_block_instance",
        req_data,
        timeout=120.0,
        error_prefix="Mise Ã  jour de l'occurrence impossible"
    ))


@app.route('/api/update_block_instances', methods=['POST'])
def api_update_block_instances():
    req_data = request.json or {}
    return jsonify(cad_proxy(
        "cad/update_block_instances",
        req_data,
        timeout=180.0,
        error_prefix="Mise Ã  jour groupÃ©e des occurrences impossible"
    ))


@app.route('/api/renumber_block_attributes', methods=['POST'])
def api_renumber_block_attributes():
    req_data = request.json or {}
    return jsonify(cad_proxy(
        "cad/renumber_block_attributes",
        req_data,
        timeout=120.0,
        error_prefix="NumÃ©rotation des attributs impossible"
    ))


@app.route('/api/pick_renumber_polyline', methods=['POST'])
def api_pick_renumber_polyline():
    req_data = request.json or {}
    return jsonify(cad_proxy(
        "cad/pick_renumber_polyline",
        req_data,
        timeout=120.0,
        error_prefix="SÃ©lection de polyligne impossible"
    ))


@app.route('/api/sort_instances_along_polyline', methods=['POST'])
def api_sort_instances_along_polyline():
    req_data = request.json or {}
    return jsonify(cad_proxy(
        "cad/sort_instances_along_polyline",
        req_data,
        timeout=60.0,
        error_prefix="Tri le long de la polyligne impossible"
    ))


@app.route('/api/realign_block_attributes', methods=['POST'])
def api_realign_block_attributes():
    req_data = request.json or {}
    return jsonify(cad_proxy(
        "cad/realign_block_attributes",
        req_data,
        timeout=120.0,
        error_prefix="RÃ©alignement des attributs impossible"
    ))


@app.route('/api/update_dynamic_properties', methods=['POST'])
def api_update_dynamic_properties():
    req_data = request.json or {}
    return jsonify(cad_proxy(
        "cad/update_dynamic_properties",
        req_data,
        timeout=120.0,
        error_prefix="Mise Ã  jour des propriÃ©tÃ©s dynamiques impossible"
    ))


@app.route('/api/batch_import_block_instances', methods=['POST'])
def api_batch_import_block_instances():
    req_data = request.json or {}
    return jsonify(cad_proxy(
        "cad/batch_import_block_instances",
        req_data,
        timeout=180.0,
        error_prefix="Importation Excel vers AutoCAD impossible"
    ))


@app.route('/api/color_block_instance', methods=['POST'])
def api_color_block_instance():
    req_data = request.json or {}
    return jsonify(cad_proxy(
        "cad/color_block_instance",
        req_data,
        error_prefix="Coloration de l'occurrence impossible"
    ))


@app.route('/api/highlight_blocks', methods=['GET', 'POST'])
def api_highlight_blocks():
    req_data = request.json or {}
    return jsonify(cad_proxy("cad/highlight_blocks", req_data, timeout=120.0, error_prefix="Surlignage des blocs impossible"))


@app.route('/api/clear_block_highlights', methods=['GET', 'POST'])
def api_clear_block_highlights():
    req_data = request.json or {}
    return jsonify(cad_proxy("cad/clear_block_highlights", req_data, error_prefix="Effacement des cadres impossible"))


@app.route('/api/choose_save_path', methods=['GET', 'POST'])
def api_choose_save_path():
    """ Native Windows 'Save as' dialog. Cancellation is explicit, never a fallback. """
    req_data = request.json or {}
    default_name = str(req_data.get("defaultName") or "export.xlsx")
    if not default_name.lower().endswith(".xlsx"):
        default_name += ".xlsx"
    initial_dir = str(req_data.get("initialDir") or "").strip()
    if initial_dir and not os.path.isdir(initial_dir):
        return api_error(f"Dossier initial introuvable : {initial_dir}", 400)

    try:
        import win32con
        import win32gui

        flags = (
            win32con.OFN_EXPLORER
            | win32con.OFN_OVERWRITEPROMPT
            | win32con.OFN_PATHMUSTEXIST
            | win32con.OFN_HIDEREADONLY
            | win32con.OFN_NOCHANGEDIR
        )
        try:
            chosen, _custom_filter, _flags = win32gui.GetSaveFileNameW(
                InitialDir=initial_dir,
                Flags=flags,
                File=default_name,
                DefExt="xlsx",
                Title=str(req_data.get("title") or "Enregistrer le classeur"),
                Filter="Classeur Excel (*.xlsx)\0*.xlsx\0",
                FilterIndex=1,
            )
        except Exception as err:
            # pywin32 reports a cancelled common dialog as error(0, ...).
            args = getattr(err, "args", ())
            if len(args) >= 2 and args[0] == 0 and args[1] == "GetSaveFileNameW":
                return jsonify({"success": True, "cancelled": True, "path": None})
            raise
    except Exception as err:
        return api_error(f"BoÃ®te d'enregistrement indisponible : {err}")

    if not chosen:
        return jsonify({"success": True, "cancelled": True, "path": None})
    chosen = str(chosen)
    if not chosen.lower().endswith(".xlsx"):
        chosen += ".xlsx"
    return jsonify({"success": True, "cancelled": False, "path": os.path.abspath(chosen)})


@app.route('/api/choose_save_path_csv', methods=['GET', 'POST'])
def api_choose_save_path_csv():
    """ Native Windows 'Save as' dialog for CSV files. """
    req_data = request.json or {}
    default_name = str(req_data.get("defaultName") or "export.csv")
    if not default_name.lower().endswith(".csv"):
        default_name += ".csv"
    initial_dir = str(req_data.get("initialDir") or "").strip()
    if initial_dir and not os.path.isdir(initial_dir):
        return api_error(f"Dossier initial introuvable : {initial_dir}", 400)

    try:
        import win32con
        import win32gui

        flags = (
            win32con.OFN_EXPLORER
            | win32con.OFN_OVERWRITEPROMPT
            | win32con.OFN_PATHMUSTEXIST
            | win32con.OFN_HIDEREADONLY
            | win32con.OFN_NOCHANGEDIR
        )
        try:
            chosen, _custom_filter, _flags = win32gui.GetSaveFileNameW(
                InitialDir=initial_dir,
                Flags=flags,
                File=default_name,
                DefExt="csv",
                Title=str(req_data.get("title") or "Enregistrer le fichier CSV"),
                Filter="Fichiers CSV (*.csv)\0*.csv\0Tous les fichiers (*.*)\0*.*\0",
                FilterIndex=1,
            )
        except Exception as err:
            args = getattr(err, "args", ())
            if len(args) >= 2 and args[0] == 0 and args[1] == "GetSaveFileNameW":
                return jsonify({"success": True, "cancelled": True, "path": None})
            raise
    except Exception as err:
        return api_error(f"BoÃ®te d'enregistrement indisponible : {err}")

    if not chosen:
        return jsonify({"success": True, "cancelled": True, "path": None})
    chosen = str(chosen)
    if not chosen.lower().endswith(".csv"):
        chosen += ".csv"
    return jsonify({"success": True, "cancelled": False, "path": os.path.abspath(chosen)})


@app.route('/api/export_blocks_xlsx', methods=['GET', 'POST'])
def api_export_blocks_xlsx():
    """ Writes the real block inventory to an explicitly chosen .xlsx file. """
    req_data = request.json or {}
    rows = req_data.get("rows") or []
    save_path = str(req_data.get("savePath") or "").strip()
    if not isinstance(rows, list):
        return api_error("DonnÃ©es d'export invalides.", 400)
    if not save_path:
        return api_error("Aucun emplacement d'enregistrement fourni.", 400)
    if not save_path.lower().endswith(".xlsx"):
        return api_error("Le fichier doit porter l'extension .xlsx.", 400)
    parent = os.path.dirname(os.path.abspath(save_path))
    if not os.path.isdir(parent):
        return api_error(f"Dossier d'enregistrement introuvable : {parent}", 400)
    if not is_safe_browse_path(parent):
        return api_error("Enregistrement refusé : dossier système protégé.", 403)

    try:
        from openpyxl import Workbook
        from openpyxl.styles import Font

        workbook = Workbook()
        sheet = workbook.active
        sheet.title = "Blocs"
        headers = ["Nom du bloc", "Type", "Instances", "UtilisÃ©", "XRef", "Chemin"]
        sheet.append(headers)
        for cell in sheet[1]:
            cell.font = Font(bold=True)

        for row in rows:
            if not isinstance(row, dict):
                continue
            sheet.append([
                str(row.get("name") or ""),
                str(row.get("type") or ""),
                row.get("count", 0),
                "Oui" if row.get("isUsed") else "Non",
                "Oui" if row.get("isXRef") else "Non",
                str(row.get("path") or ""),
            ])

        summary = workbook.create_sheet("RÃ©sumÃ©")
        summary.append(["Dessin", str(req_data.get("activeFile") or "")])
        summary.append(["Blocs exportÃ©s", len(rows)])
        summary.append(["Instances", sum(int(r.get("count") or 0) for r in rows if isinstance(r, dict))])
        summary.append(["Dynamiques", sum(1 for r in rows if isinstance(r, dict) and r.get("type") == "Dynamic")])
        summary.append(["XRef", sum(1 for r in rows if isinstance(r, dict) and r.get("isXRef"))])
        for cell in summary["A"]:
            cell.font = Font(bold=True)

        workbook.save(save_path)
        return jsonify({"success": True, "path": save_path, "rows": len(rows)})
    except Exception as err:
        return api_error(f"Export XLSX impossible : {err}")


@app.route('/api/export_block_instances_xlsx', methods=['POST'])
def api_export_block_instances_xlsx():
    req_data = request.json or {}
    rows = req_data.get("rows") or []
    block_name = str(req_data.get("blockName") or "").strip()
    save_path = str(req_data.get("savePath") or "").strip()
    if not isinstance(rows, list) or not block_name:
        return api_error("Type de bloc ou donnÃ©es d'export invalides.", 400)
    if not save_path or not save_path.lower().endswith(".xlsx"):
        return api_error("Choisissez un emplacement de fichier .xlsx.", 400)
    parent = os.path.dirname(os.path.abspath(save_path))
    if not os.path.isdir(parent):
        return api_error(f"Dossier d'enregistrement introuvable : {parent}", 400)
    if not is_safe_browse_path(parent):
        return api_error("Enregistrement refusé : dossier système protégé.", 403)

    def safe_excel_text(value):
        text = str(value or "")
        return f"'{text}" if text.startswith(("=", "+", "-", "@")) else text

    def extract_attr_map(row):
        raw_attrs = row.get("attributes")
        mapping = {}
        if isinstance(raw_attrs, dict):
            for k, v in raw_attrs.items():
                key = str(k or "").strip()
                if key:
                    mapping[key] = "" if v is None else str(v)
        elif isinstance(raw_attrs, list):
            for item in raw_attrs:
                if isinstance(item, dict):
                    key = str(item.get("tag") or "").strip()
                    if key:
                        mapping[key] = "" if item.get("text") is None else str(item.get("text"))
        return mapping

    def extract_dyn_map(row):
        raw_dyn = row.get("dynamicProperties")
        mapping = {}
        if isinstance(raw_dyn, dict):
            for k, v in raw_dyn.items():
                key = str(k or "").strip()
                if key:
                    mapping[key] = "" if v is None else str(v)
        elif isinstance(raw_dyn, list):
            for item in raw_dyn:
                if isinstance(item, dict):
                    key = str(item.get("name") or "").strip()
                    if key and item.get("show", True) and not item.get("readOnly", False):
                        mapping[key] = "" if item.get("value") is None else str(item.get("value"))
        return mapping

    try:
        from openpyxl import Workbook
        from openpyxl.styles import Font, PatternFill

        attr_tags = []
        seen_attr_tags = set()
        dyn_names = []
        seen_dyn_names = set()
        parsed_rows = []
        for row in rows:
            if not isinstance(row, dict):
                continue
            attr_map = extract_attr_map(row)
            dyn_map = extract_dyn_map(row)
            for tag in attr_map:
                if tag not in seen_attr_tags:
                    seen_attr_tags.add(tag)
                    attr_tags.append(tag)
            for dname in dyn_map:
                if dname not in seen_dyn_names:
                    seen_dyn_names.add(dname)
                    dyn_names.append(dname)
            parsed_rows.append((row, attr_map, dyn_map))

        headers = [
            "Handle", "Bloc", "Calque", "X", "Y", "Z", "Rotation (degrÃ©s)",
            "Ã‰chelle X", "Ã‰chelle Y", "Ã‰chelle Z",
            *[f"ATTR:{tag}" for tag in attr_tags],
            *[f"DYN:{dname}" for dname in dyn_names],
        ]
        workbook = Workbook()
        sheet = workbook.active
        sheet.title = "Occurrences"
        sheet.append(headers)
        for cell in sheet[1]:
            cell.font = Font(bold=True, color="FFFFFF")
            cell.fill = PatternFill("solid", fgColor="0F766E")

        for row, attr_map, dyn_map in parsed_rows:
            sheet.append([
                safe_excel_text(row.get("handle")),
                safe_excel_text(block_name),
                safe_excel_text(row.get("layer")),
                row.get("x", 0),
                row.get("y", 0),
                row.get("z", 0),
                row.get("rotationDegrees") if row.get("rotationDegrees") is not None else float(row.get("rotation") or 0) * 180 / 3.141592653589793,
                row.get("scaleX", 1),
                row.get("scaleY", 1),
                row.get("scaleZ", 1),
                *[safe_excel_text(attr_map.get(tag, "")) for tag in attr_tags],
                *[safe_excel_text(dyn_map.get(dname, "")) for dname in dyn_names],
            ])

        sheet.freeze_panes = "A2"
        sheet.auto_filter.ref = sheet.dimensions
        for column in sheet.columns:
            column_letter = column[0].column_letter
            sheet.column_dimensions[column_letter].width = min(
                max(max(len(str(cell.value or "")) for cell in column) + 2, 12),
                40,
            )

        summary = workbook.create_sheet("RÃ©sumÃ©")
        summary.append(["Dessin", safe_excel_text(req_data.get("activeFile"))])
        summary.append(["Bloc", safe_excel_text(block_name)])
        summary.append(["Occurrences exportÃ©es", len(parsed_rows)])
        summary.append(["Colonnes d'attributs", len(attr_tags)])
        summary.append(["ParamÃ¨tres dynamiques", len(dyn_names)])
        for cell in summary["A"]:
            cell.font = Font(bold=True)

        workbook.save(save_path)
        return jsonify({"success": True, "path": save_path, "rows": len(parsed_rows)})
    except Exception as err:
        return api_error(f"Export des occurrences impossible : {err}")


@app.route('/api/export_counter_xlsx', methods=['GET', 'POST'])
def api_export_counter_xlsx():
    """ Builds the Block Counter workbook and returns it as a downloadable file. """
    req_data = request.json or {}
    rows = req_data.get("rows") or []
    if not isinstance(rows, list):
        return api_error("DonnÃ©es de comptage invalides.", 400)

    try:
        from io import BytesIO
        from openpyxl import Workbook
        from openpyxl.styles import Font
        from openpyxl.utils import get_column_letter

        workbook = Workbook()
        sheet = workbook.active
        sheet.title = "Comptage"
        sheet.append(["Nom du bloc", "QuantitÃ©", "Type"])
        for cell in sheet[1]:
            cell.font = Font(bold=True)

        total = 0
        dynamic_count = 0
        for row in rows:
            if not isinstance(row, dict):
                continue
            name = str(row.get("name") or "").strip()
            if not name:
                continue
            try:
                count = int(row.get("count") or 0)
            except (TypeError, ValueError):
                count = 0
            block_type = "Dynamic" if row.get("type") == "Dynamic" else "Static"
            sheet.append([name, count, block_type])
            total += count
            if block_type == "Dynamic":
                dynamic_count += 1

        sheet.freeze_panes = "A2"
        sheet.auto_filter.ref = f"A1:C{sheet.max_row}"
        for index, width in enumerate([60, 14, 16], start=1):
            sheet.column_dimensions[get_column_letter(index)].width = width

        summary = workbook.create_sheet("RÃ©sumÃ©")
        summary.append(["Dessin", str(req_data.get("activeFile") or "")])
        summary.append(["Blocs exportÃ©s", sheet.max_row - 1])
        summary.append(["Instances", total])
        summary.append(["Dynamiques", dynamic_count])
        summary.append(["Statiques", sheet.max_row - 1 - dynamic_count])
        for cell in summary["A"]:
            cell.font = Font(bold=True)

        output = BytesIO()
        workbook.save(output)
        output.seek(0)
        safe_name = os.path.splitext(os.path.basename(
            str(req_data.get("activeFile") or "blocs")
        ))[0]
        safe_name = "".join(char if char.isalnum() or char in "-_" else "_" for char in safe_name)[:60]
        return send_file(
            output,
            mimetype="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            as_attachment=True,
            download_name=f"{safe_name or 'blocs'}_comptage_blocs.xlsx",
        )
    except Exception as err:
        return api_error(f"Export XLSX du comptage impossible : {err}")


# =========================================================================
# CAD PROJECT WORKSPACE PERSISTENCE (.kjlproj ON DISK, PER CAD FILE)
# =========================================================================

_workspace_lock = threading.Lock()


def _workspace_dir():
    wdir = os.path.join(BASE_DIR, "workspaces")
    os.makedirs(wdir, exist_ok=True)
    return wdir


def _workspace_index_path():
    return os.path.join(_workspace_dir(), "_index.json")


def _normalize_cad_path(path_str):
    if not path_str:
        return ""
    return str(path_str).strip().replace("/", "\\").lower()


def _build_workspace_id(cad_file_path, cad_file_name):
    norm_path = _normalize_cad_path(cad_file_path)
    base_name = os.path.basename(cad_file_path or cad_file_name or "workspace").strip() or "workspace"
    stem = os.path.splitext(base_name)[0]
    slug = "".join(c if c.isalnum() or c in "-_" else "_" for c in stem)[:48] or "projet"
    key_source = norm_path or base_name.lower()
    digest = hashlib.sha1(key_source.encode("utf-8")).hexdigest()[:10]
    return f"{slug}__{digest}"


def _atomic_write_json(file_path, payload):
    parent = os.path.dirname(os.path.abspath(file_path))
    if parent:
        os.makedirs(parent, exist_ok=True)
    tmp_path = f"{file_path}.{os.getpid()}.{threading.get_ident()}.tmp"
    with open(tmp_path, "w", encoding="utf-8") as fh:
        json.dump(payload, fh, ensure_ascii=False, indent=2)
    os.replace(tmp_path, file_path)


def _read_workspace_index():
    idx_path = _workspace_index_path()
    if not os.path.isfile(idx_path):
        return []
    try:
        with open(idx_path, "r", encoding="utf-8") as fh:
            data = json.load(fh)
        return data if isinstance(data, list) else []
    except Exception:
        return []


def _write_workspace_index(entries):
    _atomic_write_json(_workspace_index_path(), entries)


def _compute_snapshot_stats(snapshot):
    data = snapshot.get("data") if isinstance(snapshot, dict) else {}
    if not isinstance(data, dict):
        data = {}
    poly = data.get("polyline") if isinstance(data.get("polyline"), dict) else {}
    coords = poly.get("coords") if isinstance(poly.get("coords"), list) else []
    return {
        "blocks": len(data.get("blockCounter") or []) if isinstance(data.get("blockCounter"), list) else 0,
        "layers": len(data.get("layers") or []) if isinstance(data.get("layers"), list) else 0,
        "blockDefs": len(data.get("blockDefinitions") or []) if isinstance(data.get("blockDefinitions"), list) else 0,
        "polylineVertices": len(coords),
        "takeoffLayers": len(data.get("polylineTakeoff") or []) if isinstance(data.get("polylineTakeoff"), list) else 0,
    }


def _upsert_workspace_index(entry_id, snapshot, vault_path, target_path=""):
    entries = _read_workspace_index()
    norm_cad_path = _normalize_cad_path(snapshot.get("cadFilePath") or "")
    cad_name = str(snapshot.get("cadFileName") or "").strip()
    new_entry = {
        "id": entry_id,
        "projectName": str(snapshot.get("projectName") or cad_name or "Projet CAD"),
        "cadFileName": cad_name,
        "cadFilePath": str(snapshot.get("cadFilePath") or ""),
        "normCadPath": norm_cad_path,
        "vaultPath": vault_path,
        "targetPath": target_path or str(snapshot.get("projectFilePath") or ""),
        "savedAt": str(snapshot.get("savedAt") or datetime.now().isoformat()),
        "stats": _compute_snapshot_stats(snapshot),
    }
    filtered = [e for e in entries if e.get("id") != entry_id]
    filtered.insert(0, new_entry)
    _write_workspace_index(filtered[:100])
    return new_entry


@app.route('/api/workspace_list', methods=['GET', 'POST'])
def api_workspace_list():
    with _workspace_lock:
        entries = _read_workspace_index()
        valid = []
        changed = False
        for item in entries:
            vpath = item.get("vaultPath") or ""
            if vpath and os.path.isfile(vpath):
                valid.append(item)
            else:
                changed = True
        if changed:
            _write_workspace_index(valid)
    return jsonify({"success": True, "workspaces": valid})


@app.route('/api/workspace_save', methods=['POST'])
def api_workspace_save():
    req_data = request.json or {}
    snapshot = req_data.get("snapshot")
    if not isinstance(snapshot, dict):
        return api_error("InstantanÃ© de projet invalide.", 400)

    cad_name = str(req_data.get("cadFileName") or snapshot.get("cadFileName") or "").strip()
    cad_path = str(req_data.get("cadFilePath") or snapshot.get("cadFilePath") or "").strip()
    target_path = str(req_data.get("targetPath") or snapshot.get("projectFilePath") or "").strip()
    explicit_id = str(req_data.get("id") or snapshot.get("workspaceId") or "").strip()
    entry_id = explicit_id or _build_workspace_id(cad_path, cad_name or str(snapshot.get("projectName") or "workspace"))

    saved_at = datetime.now().isoformat()
    snapshot = dict(snapshot)
    snapshot["version"] = 1
    snapshot["workspaceId"] = entry_id
    snapshot["cadFileName"] = cad_name
    snapshot["cadFilePath"] = cad_path
    snapshot["savedAt"] = saved_at
    if target_path:
        snapshot["projectFilePath"] = target_path
        if not snapshot.get("projectName") or snapshot.get("projectName") == "Projet sans titre":
            snapshot["projectName"] = os.path.basename(target_path)

    vault_path = os.path.join(_workspace_dir(), f"{entry_id}.kjlproj")

    with _workspace_lock:
        try:
            _atomic_write_json(vault_path, snapshot)
            if target_path:
                _atomic_write_json(target_path, snapshot)
            entry = _upsert_workspace_index(entry_id, snapshot, vault_path, target_path)
        except Exception as err:
            return api_error(f"Ã‰chec de sauvegarde du projet CAD : {err}")

    return jsonify({
        "success": True,
        "id": entry_id,
        "savedAt": saved_at,
        "vaultPath": vault_path,
        "targetPath": target_path,
        "projectName": entry["projectName"],
        "stats": entry["stats"],
    })


@app.route('/api/workspace_load', methods=['POST'])
def api_workspace_load():
    req_data = request.json or {}
    file_path = str(req_data.get("filePath") or "").strip()
    req_id = str(req_data.get("id") or "").strip()
    cad_path = str(req_data.get("cadFilePath") or "").strip()
    cad_name = str(req_data.get("cadFileName") or "").strip()
    norm_cad_path = _normalize_cad_path(cad_path)

    with _workspace_lock:
        if file_path:
            if not os.path.isfile(file_path):
                return api_error(f"Fichier projet introuvable : {file_path}", 404)
            try:
                with open(file_path, "r", encoding="utf-8") as fh:
                    snapshot = json.load(fh)
                if not isinstance(snapshot, dict) or not isinstance(snapshot.get("data"), dict):
                    return api_error("Ce fichier n'est pas un projet KJL Pro Tools valide.", 400)
                entry_id = str(snapshot.get("workspaceId") or _build_workspace_id(
                    snapshot.get("cadFilePath") or "",
                    snapshot.get("cadFileName") or os.path.basename(file_path),
                ))
                snapshot["workspaceId"] = entry_id
                snapshot["projectFilePath"] = os.path.abspath(file_path)
                if not snapshot.get("projectName"):
                    snapshot["projectName"] = os.path.basename(file_path)
                vault_path = os.path.join(_workspace_dir(), f"{entry_id}.kjlproj")
                _atomic_write_json(vault_path, snapshot)
                entry = _upsert_workspace_index(entry_id, snapshot, vault_path, os.path.abspath(file_path))
                return jsonify({"success": True, "exists": True, "id": entry_id, "snapshot": snapshot, "entry": entry})
            except Exception as err:
                return api_error(f"Lecture du projet impossible : {err}")

        entries = _read_workspace_index()
        matched = None
        if req_id:
            matched = next((e for e in entries if e.get("id") == req_id), None)
        if not matched and norm_cad_path:
            matched = next((e for e in entries if e.get("normCadPath") == norm_cad_path), None)
        if not matched and cad_name:
            matched = next(
                (e for e in entries if str(e.get("cadFileName") or "").lower() == cad_name.lower()),
                None,
            )

        if not matched:
            return jsonify({"success": True, "exists": False})

        vpath = matched.get("vaultPath") or ""
        tpath = matched.get("targetPath") or ""
        read_path = tpath if (tpath and os.path.isfile(tpath)) else vpath
        if not read_path or not os.path.isfile(read_path):
            return jsonify({"success": True, "exists": False})

        try:
            with open(read_path, "r", encoding="utf-8") as fh:
                snapshot = json.load(fh)
            return jsonify({
                "success": True,
                "exists": True,
                "id": matched.get("id"),
                "snapshot": snapshot,
                "entry": matched,
            })
        except Exception as err:
            return api_error(f"Chargement du cache projet impossible : {err}")


@app.route('/api/workspace_delete', methods=['POST'])
def api_workspace_delete():
    req_data = request.json or {}
    entry_id = str(req_data.get("id") or "").strip()
    if not entry_id:
        return api_error("Identifiant du projet requis.", 400)

    with _workspace_lock:
        entries = _read_workspace_index()
        kept = [e for e in entries if e.get("id") != entry_id]
        _write_workspace_index(kept)
        vpath = os.path.join(_workspace_dir(), f"{entry_id}.kjlproj")
        if os.path.isfile(vpath):
            try:
                os.remove(vpath)
            except Exception:
                pass
    return jsonify({"success": True, "workspaces": kept})


@app.route('/api/workspace_choose_open', methods=['POST'])
def api_workspace_choose_open():
    req_data = request.json or {}
    initial_dir = str(req_data.get("initialDir") or "").strip()
    if not initial_dir or not os.path.isdir(initial_dir):
        initial_dir = _workspace_dir()

    try:
        import win32con
        import win32gui

        flags = (
            win32con.OFN_EXPLORER
            | win32con.OFN_FILEMUSTEXIST
            | win32con.OFN_PATHMUSTEXIST
            | win32con.OFN_NOCHANGEDIR
        )
        try:
            chosen, _custom_filter, _flags = win32gui.GetOpenFileNameW(
                InitialDir=initial_dir,
                Flags=flags,
                DefExt="kjlproj",
                Title="Ouvrir un projet KJL Pro Tools (.kjlproj)",
                Filter="Projet KJL Pro Tools (*.kjlproj;*.json)\0*.kjlproj;*.json\0",
                FilterIndex=1,
            )
        except Exception as err:
            args = getattr(err, "args", ())
            if len(args) >= 2 and args[0] == 0 and args[1] == "GetOpenFileNameW":
                return jsonify({"success": True, "cancelled": True})
            raise
    except Exception as err:
        return api_error(f"BoÃ®te d'ouverture indisponible : {err}")

    if not chosen:
        return jsonify({"success": True, "cancelled": True})

    chosen = os.path.abspath(str(chosen))
    with app.test_request_context(json={"filePath": chosen}):
        return api_workspace_load()


@app.route('/api/workspace_choose_save_as', methods=['POST'])
def api_workspace_choose_save_as():
    req_data = request.json or {}
    default_name = str(req_data.get("defaultName") or "projet.kjlproj").strip()
    if not default_name.lower().endswith(".kjlproj"):
        default_name = f"{os.path.splitext(default_name)[0]}.kjlproj"
    initial_dir = str(req_data.get("initialDir") or "").strip()
    if not initial_dir or not os.path.isdir(initial_dir):
        initial_dir = _workspace_dir()

    try:
        import win32con
        import win32gui

        flags = (
            win32con.OFN_EXPLORER
            | win32con.OFN_OVERWRITEPROMPT
            | win32con.OFN_PATHMUSTEXIST
            | win32con.OFN_HIDEREADONLY
            | win32con.OFN_NOCHANGEDIR
        )
        try:
            chosen, _custom_filter, _flags = win32gui.GetSaveFileNameW(
                InitialDir=initial_dir,
                Flags=flags,
                File=default_name,
                DefExt="kjlproj",
                Title="Enregistrer le projet sous...",
                Filter="Projet KJL Pro Tools (*.kjlproj)\0*.kjlproj\0JSON (*.json)\0*.json\0",
                FilterIndex=1,
            )
        except Exception as err:
            args = getattr(err, "args", ())
            if len(args) >= 2 and args[0] == 0 and args[1] == "GetSaveFileNameW":
                return jsonify({"success": True, "cancelled": True, "path": None})
            raise
    except Exception as err:
        return api_error(f"BoÃ®te d'enregistrement indisponible : {err}")

    if not chosen:
        return jsonify({"success": True, "cancelled": True, "path": None})
    chosen = str(chosen)
    if not (chosen.lower().endswith(".kjlproj") or chosen.lower().endswith(".json")):
        chosen += ".kjlproj"
    return jsonify({"success": True, "cancelled": False, "path": os.path.abspath(chosen)})


# =========================================================================
# AUTOCAD INSTALLED VERSIONS DETECTION & LAUNCHER
# =========================================================================

_ACAD_RELEASE_TO_YEAR = {
    "R20.0": 2015,
    "R20.1": 2016,
    "R21.0": 2017,
    "R22.0": 2018,
    "R23.0": 2019,
    "R23.1": 2020,
    "R24.0": 2021,
    "R24.1": 2022,
    "R24.2": 2023,
    "R24.3": 2024,
    "R25.0": 2025,
    "R25.1": 2026,
    "R26.0": 2027,
    "R26.1": 2028,
}


def _extract_year_from_text(*texts):
    import re
    for txt in texts:
        if not txt:
            continue
        m = re.search(r"\b(20[1-3]\d)\b", str(txt))
        if m:
            try:
                return int(m.group(1))
            except ValueError:
                pass
    return 0


def _read_pe_product_info(exe_path):
    """Best-effort PE version lookup via win32api without invoking external binaries."""
    info = {"fileVersion": "", "productName": ""}
    if platform.system() != "Windows":
        return info
    try:
        import win32api  # type: ignore

        fixed = win32api.GetFileVersionInfo(exe_path, "\\")
        if isinstance(fixed, dict):
            ms = fixed.get("FileVersionMS", 0)
            ls = fixed.get("FileVersionLS", 0)
            info["fileVersion"] = f"{(ms >> 16) & 0xFFFF}.{ms & 0xFFFF}.{(ls >> 16) & 0xFFFF}.{ls & 0xFFFF}"

        trans = win32api.GetFileVersionInfo(exe_path, "\\VarFileInfo\\Translation")
        if trans:
            lang, codepage = trans[0]
            sub = f"\\StringFileInfo\\{lang:04X}{codepage:04X}\\ProductName"
            pname = win32api.GetFileVersionInfo(exe_path, sub)
            if pname:
                info["productName"] = str(pname).strip()
    except Exception:
        pass
    return info


def _running_autocad_exes():
    """Returns a set of normalized lowercase paths of currently running acad.exe / acadlt.exe."""
    running = set()
    if platform.system() != "Windows":
        return running
    try:
        import psutil  # type: ignore

        for proc in psutil.process_iter(["name", "exe"]):
            pname = (proc.info.get("name") or "").lower()
            if pname in ("acad.exe", "acadlt.exe"):
                pexe = proc.info.get("exe") or ""
                if pexe:
                    running.add(os.path.normcase(os.path.abspath(pexe)))
    except Exception:
        pass
    return running


def discover_autocad_installations():
    """Detects real AutoCAD installations via Windows Registry and standard Autodesk folders."""
    if platform.system() != "Windows":
        return []

    found = {}  # norm_exe -> metadata dict
    running_exes = _running_autocad_exes()

    def register_candidate(install_dir, product_name="", release_key="", source="filesystem", exe_override=""):
        if not install_dir and not exe_override:
            return
        candidates = []
        if exe_override:
            candidates.append(exe_override)
        elif install_dir:
            for bin_name in ("acad.exe", "acadlt.exe"):
                candidates.append(os.path.join(install_dir, bin_name))

        for exe_path in candidates:
            if not exe_path or not os.path.isfile(exe_path):
                continue
            base_lower = os.path.basename(exe_path).lower()
            if base_lower not in ("acad.exe", "acadlt.exe"):
                continue

            abs_exe = os.path.abspath(exe_path)
            norm_exe = os.path.normcase(abs_exe)
            dir_path = os.path.dirname(abs_exe)
            folder_name = os.path.basename(dir_path)
            is_lt = base_lower == "acadlt.exe" or "lt" in folder_name.lower().split()

            rel_clean = str(release_key or "").strip()
            year = _extract_year_from_text(product_name, folder_name)
            if not year and rel_clean:
                for prefix, mapped_year in _ACAD_RELEASE_TO_YEAR.items():
                    if rel_clean.upper().startswith(prefix):
                        year = mapped_year
                        break

            pe_info = _read_pe_product_info(abs_exe)
            if not year:
                year = _extract_year_from_text(pe_info.get("productName"))

            display_name = str(product_name or "").strip()
            if not display_name or display_name.lower() in ("autocad", "autocad application"):
                if "autocad" in folder_name.lower() or "civil" in folder_name.lower():
                    display_name = folder_name
                elif year:
                    display_name = f"AutoCAD {'LT ' if is_lt else ''}{year}"
                else:
                    display_name = pe_info.get("productName") or "AutoCAD"

            entry_id = hashlib.sha256(norm_exe.encode("utf-8")).hexdigest()[:16]
            existing = found.get(norm_exe)
            if existing:
                if source == "registry" and existing["source"] != "registry":
                    existing["source"] = "registry"
                if display_name and len(display_name) > len(existing["name"]) and ("autocad" in display_name.lower() or "civil" in display_name.lower()):
                    existing["name"] = display_name
                if rel_clean and not existing["release"]:
                    existing["release"] = rel_clean
                if year and not existing["year"]:
                    existing["year"] = year
                continue

            found[norm_exe] = {
                "id": entry_id,
                "name": display_name,
                "version": pe_info.get("fileVersion") or rel_clean or (str(year) if year else ""),
                "release": rel_clean,
                "year": year,
                "exePath": abs_exe,
                "installDir": dir_path,
                "isLT": is_lt,
                "isRunning": norm_exe in running_exes,
                "source": source,
            }

    # 1. Windows Registry scan (HKLM Autodesk\AutoCAD & AutoCAD LT)
    try:
        import winreg  # type: ignore

        reg_roots = [
            r"SOFTWARE\Autodesk\AutoCAD",
            r"SOFTWARE\Autodesk\AutoCAD LT",
            r"SOFTWARE\Autodesk\AutoCAD Structural Detailing",
        ]
        wow_flags = [
            winreg.KEY_READ | getattr(winreg, "KEY_WOW64_64KEY", 0),
            winreg.KEY_READ | getattr(winreg, "KEY_WOW64_32KEY", 0),
        ]

        for reg_path in reg_roots:
            for access_flag in wow_flags:
                try:
                    base_key = winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, reg_path, 0, access_flag)
                except OSError:
                    continue
                try:
                    rel_count = winreg.QueryInfoKey(base_key)[0]
                    for i in range(rel_count):
                        rel_name = winreg.EnumKey(base_key, i)
                        try:
                            rel_key = winreg.OpenKey(base_key, rel_name, 0, access_flag)
                        except OSError:
                            continue
                        try:
                            # Direct AcadLocation on release key (sometimes present)
                            try:
                                loc, _ = winreg.QueryValueEx(rel_key, "AcadLocation")
                                register_candidate(str(loc), "", rel_name, source="registry")
                            except OSError:
                                pass

                            prod_count = winreg.QueryInfoKey(rel_key)[0]
                            for j in range(prod_count):
                                prod_sub = winreg.EnumKey(rel_key, j)
                                try:
                                    prod_key = winreg.OpenKey(rel_key, prod_sub, 0, access_flag)
                                except OSError:
                                    continue
                                try:
                                    acad_loc = ""
                                    prod_name = ""
                                    rel_val = rel_name
                                    try:
                                        acad_loc = str(winreg.QueryValueEx(prod_key, "AcadLocation")[0] or "").strip()
                                    except OSError:
                                        pass
                                    try:
                                        prod_name = str(winreg.QueryValueEx(prod_key, "ProductName")[0] or "").strip()
                                    except OSError:
                                        pass
                                    try:
                                        rel_prop = str(winreg.QueryValueEx(prod_key, "Release")[0] or "").strip()
                                        if rel_prop:
                                            rel_val = rel_prop
                                    except OSError:
                                        pass
                                    if acad_loc:
                                        register_candidate(acad_loc, prod_name, rel_val, source="registry")
                                finally:
                                    winreg.CloseKey(prod_key)
                        finally:
                            winreg.CloseKey(rel_key)
                finally:
                    winreg.CloseKey(base_key)

        # App Paths fallback
        for exe_key_name in ("acad.exe", "acadlt.exe"):
            for access_flag in wow_flags:
                try:
                    ak = winreg.OpenKey(
                        winreg.HKEY_LOCAL_MACHINE,
                        rf"SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\{exe_key_name}",
                        0,
                        access_flag,
                    )
                except OSError:
                    continue
                try:
                    try:
                        val, _ = winreg.QueryValueEx(ak, "")
                        if val:
                            val = str(val).strip().strip('"')
                            register_candidate(os.path.dirname(val), "", "", source="registry", exe_override=val)
                    except OSError:
                        pass
                    try:
                        pval, _ = winreg.QueryValueEx(ak, "Path")
                        if pval:
                            for seg in str(pval).split(";"):
                                seg = seg.strip().strip('"')
                                if seg:
                                    register_candidate(seg, "", "", source="registry")
                    except OSError:
                        pass
                finally:
                    winreg.CloseKey(ak)
    except Exception:
        pass

    # 2. Standard Autodesk installation folders
    base_roots = []
    for env_var in ("ProgramFiles", "ProgramW6432", "ProgramFiles(x86)", "SystemDrive"):
        val = os.environ.get(env_var)
        if not val:
            continue
        if env_var == "SystemDrive" and not val.endswith("\\"):
            val = val + "\\"
        candidate_autodesk = os.path.join(val, "Autodesk")
        if os.path.isdir(candidate_autodesk) and candidate_autodesk not in base_roots:
            base_roots.append(candidate_autodesk)

    for root_dir in base_roots:
        try:
            for entry_name in os.listdir(root_dir):
                full_sub = os.path.join(root_dir, entry_name)
                if os.path.isdir(full_sub) and ("autocad" in entry_name.lower() or "civil" in entry_name.lower()):
                    register_candidate(full_sub, entry_name, "", source="filesystem")
        except OSError:
            continue

    items = list(found.values())
    items.sort(key=lambda x: (-int(x.get("year") or 0), bool(x.get("isLT")), str(x.get("name") or "").lower()))
    return items


def _focus_running_autocad_exe(target_exe_norm):
    """If an AutoCAD window belonging to target_exe_norm already exists, bring it to front maximized."""
    if platform.system() != "Windows":
        return False
    try:
        import psutil  # type: ignore
        import win32con  # type: ignore
        import win32gui  # type: ignore
        import win32process  # type: ignore

        target_pids = set()
        for proc in psutil.process_iter(["pid", "name", "exe"]):
            pname = (proc.info.get("name") or "").lower()
            pexe = proc.info.get("exe") or ""
            if pname in ("acad.exe", "acadlt.exe") and pexe:
                if os.path.normcase(os.path.abspath(pexe)) == target_exe_norm:
                    target_pids.add(proc.info["pid"])

        if not target_pids:
            return False

        matched_hwnds = []

        def _enum_cb(hwnd, _):
            if not win32gui.IsWindowVisible(hwnd):
                return True
            if win32gui.GetWindowTextLength(hwnd) == 0:
                return True
            _, pid = win32process.GetWindowThreadProcessId(hwnd)
            if pid in target_pids:
                title = win32gui.GetWindowText(hwnd) or ""
                lower_title = title.lower()
                if "autocad" in lower_title or "civil 3d" in lower_title or "civil" in lower_title:
                    matched_hwnds.append(hwnd)
            return True

        win32gui.EnumWindows(_enum_cb, None)
        if not matched_hwnds:
            return False

        hwnd = matched_hwnds[0]
        win32gui.ShowWindow(hwnd, win32con.SW_MAXIMIZE)
        try:
            win32gui.SetForegroundWindow(hwnd)
        except Exception:
            pass
        return True
    except Exception:
        return False


@app.route('/api/autocad_versions', methods=['GET', 'POST'])
def api_autocad_versions():
    """Lists real AutoCAD installations detected on this Windows machine."""
    versions = discover_autocad_installations()
    return jsonify({
        "success": True,
        "platform": platform.system(),
        "versions": versions,
    })


@app.route('/api/cad_instances', methods=['GET', 'POST'])
def api_cad_instances():
    """Discovers all running AutoCAD sessions whose KJLProToolsBridge HTTP server is responding."""
    instances = discover_running_cad_instances(timeout=0.4)
    active_port = get_active_plugin_port()
    with STATE_LOCK:
        WATCHDOG_STATE["cad_instances"] = instances
    return jsonify({
        "success": True,
        "active_plugin_port": active_port,
        "instances": instances,
    })


@app.route('/api/switch_cad_instance', methods=['POST'])
def api_switch_cad_instance():
    """Switches the active backend AutoCAD target by port, PID, or exePath, optionally opening a drawing and focusing AutoCAD."""
    req_data = request.json or {}
    raw_port = req_data.get("port")
    raw_pid = req_data.get("pid")
    raw_exe = str(req_data.get("exePath") or "").strip()
    target_file = str(req_data.get("file") or "").strip()
    should_focus = bool(req_data.get("focus", True))

    instances = discover_running_cad_instances(timeout=0.45)
    target = None

    if raw_port is not None:
        try:
            want_port = int(raw_port)
            target = next((inst for inst in instances if int(inst.get("port") or 0) == want_port), None)
        except Exception:
            target = None

    if target is None and raw_pid is not None:
        try:
            want_pid = int(raw_pid)
            target = next((inst for inst in instances if int(inst.get("pid") or 0) == want_pid), None)
        except Exception:
            target = None

    if target is None and raw_exe:
        norm_want = os.path.normcase(os.path.abspath(raw_exe))
        target = next(
            (
                inst
                for inst in instances
                if inst.get("exe_path") and os.path.normcase(os.path.abspath(inst["exe_path"])) == norm_want
            ),
            None,
        )

    if target is None:
        return api_error(
            "Session AutoCAD cible introuvable sur le bridge local. VÃ©rifiez que le plugin est chargÃ© sur cette instance.",
            404,
        )

    set_active_plugin_url(target["port"])

    activation_result = None
    if target_file:
        try:
            activation_result = call_cad_plugin(
                "cad/activate_document",
                {"file": target_file},
                base_url=target["url"],
            )
        except CADPluginError as err:
            return api_error(f"Activation du dessin impossible : {err}", err.status_code)

    if should_focus:
        focused = False
        try:
            call_cad_plugin("cad/focus_window", {"maximize": False}, timeout=3.0, base_url=target["url"])
            focused = True
        except Exception:
            focused = False
        if not focused and target.get("exe_path"):
            _focus_running_autocad_exe(os.path.normcase(os.path.abspath(target["exe_path"])))

    try:
        instances = discover_running_cad_instances(timeout=0.4)
        snap = fetch_plugin_state(timeout=2.0, base_url=target["url"])
        _sync_watchdog_from_snapshot(snap, instances=instances)
        updated_target = next((inst for inst in instances if inst["port"] == target["port"]), target)
    except Exception:
        updated_target = target

    with STATE_LOCK:
        watchdog_copy = dict(WATCHDOG_STATE)

    cad_logger.info(
        "BRIDGE",
        f"Basculement vers {updated_target.get('label', 'AutoCAD')} (port {updated_target.get('port')}, PID {updated_target.get('pid')})",
    )
    return jsonify({
        "success": True,
        "instance": updated_target,
        "activation": activation_result,
        "watchdog": watchdog_copy,
    })


@app.route('/api/launch_autocad', methods=['POST'])
def api_launch_autocad():
    """Launches (or switches/activates) an allowlisted AutoCAD version installed on this workstation."""
    if platform.system() != "Windows":
        return api_error("Le lancement d'AutoCAD n'est disponible que sous Windows.", 400)

    req_data = request.json or {}
    version_id = str(req_data.get("versionId") or req_data.get("id") or "").strip()
    if not version_id:
        return api_error("Identifiant de version AutoCAD manquant.", 400)

    installed = discover_autocad_installations()
    target = next((item for item in installed if item["id"] == version_id), None)
    if not target:
        return api_error("Version AutoCAD sÃ©lectionnÃ©e introuvable ou non autorisÃ©e.", 404)

    exe_path = target["exePath"]
    norm_exe = os.path.normcase(os.path.abspath(exe_path))

    # Validate that the executable is a legitimate AutoCAD binary
    base_name = os.path.basename(exe_path).lower()
    if base_name not in ("acad.exe", "acadlt.exe"):
        return api_error("Chemin exécutable AutoCAD non autorisé.", 403)
    if not os.path.isfile(exe_path):
        return api_error("Exécutable AutoCAD introuvable.", 404)

    instances = discover_running_cad_instances(timeout=0.4)
    matched_bridge = next(
        (
            inst
            for inst in instances
            if inst.get("exe_path") and os.path.normcase(os.path.abspath(inst["exe_path"])) == norm_exe
        ),
        None,
    )

    if matched_bridge:
        set_active_plugin_url(matched_bridge["port"])
        try:
            call_cad_plugin("cad/focus_window", {"maximize": False}, timeout=3.0, base_url=matched_bridge["url"])
        except Exception:
            _focus_running_autocad_exe(norm_exe)
        try:
            snap = fetch_plugin_state(timeout=2.0, base_url=matched_bridge["url"])
            instances = discover_running_cad_instances(timeout=0.4)
            _sync_watchdog_from_snapshot(snap, instances=instances)
        except Exception:
            pass
        cad_logger.info("LAUNCHER", f"Basculement vers session active : {target['name']} (port {matched_bridge['port']})")
        return jsonify({
            "success": True,
            "action": "focused",
            "bridgeConnected": True,
            "switchedInstance": matched_bridge,
            "version": target,
        })

    if _focus_running_autocad_exe(norm_exe):
        cad_logger.info("LAUNCHER", f"AutoCAD dÃ©jÃ  ouvert mis au premier plan (bridge non dÃ©tectÃ©) : {target['name']}")
        return jsonify({
            "success": True,
            "action": "focused",
            "bridgeConnected": False,
            "version": target,
        })

    try:
        creation_flags = getattr(subprocess, "DETACHED_PROCESS", 0) | getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0)
        proc = subprocess.Popen(
            [exe_path],
            cwd=target["installDir"],
            close_fds=True,
            creationflags=creation_flags,
        )
        cad_logger.success("LAUNCHER", f"Lancement de {target['name']} (PID {proc.pid}) : {exe_path}")
        return jsonify({
            "success": True,
            "action": "launched",
            "pid": proc.pid,
            "version": target,
        })
    except Exception as err:
        cad_logger.error("LAUNCHER", f"Impossible de lancer {target['name']} : {err}")
        return api_error(f"Impossible de dÃ©marrer {target['name']} : {err}", 500)


# =========================================================================
# STATIC FILE SERVERS FOR FULL-STACK CONTEXT (SPA RUNNER)
# =========================================================================

@app.route('/', defaults={'path': ''})
@app.route('/<path:path>', methods=['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'])
def serve_react_app(path):
    """ Serve compiled React SPA static assets or index.html for router deep paths """
    if path == 'api' or path.startswith('api/'):
        return api_error(f"Endpoint API inconnu : /{path}", 404)
    dist_dir = os.path.join(BASE_DIR, "dist")
    if os.path.exists(dist_dir):
        if path != "" and os.path.exists(os.path.join(dist_dir, path)):
            return send_from_directory(dist_dir, path)
        else:
            return send_from_directory(dist_dir, 'index.html')
    else:
        return jsonify({
            "error": "React SPA build is empty or absent. Run 'npm run build' first.",
            "mode": "API-Only Dev Server on Port 5000 is running perfectly!"
        }), 404

class BridgeServer:
    """OOP bootstrap for the local Flask+AutoCAD bridge server (behavior-preserving)."""

    def __init__(self, flask_app, host: str | None = None, port: int = 5000):
        self.app = flask_app
        self.host = host or os.environ.get("KJL_HOST", "127.0.0.1")
        self.port = port

    def log_startup(self) -> None:
        print_banner()
        print(f" [*] Server listening on: http://{self.host}:{self.port}")
        print(f" [*] CAD Plugin Endpoint : {DEFAULT_CAD_PLUGIN_URL}")
        print(f" [*] Connection test URL : http://{self.host}:{self.port}/api/health")
        print(f" [*] Watchdog Status URL : http://{self.host}:{self.port}/api/watchdog")
        print("     ---------------------------------------------------------")
        print("     Vite frontend proxies /api to this server during development.")
        print("     CAD execution is delegated to the in-process .NET plugin.")
        print("     ---------------------------------------------------------")

    def serve(self) -> None:
        self.log_startup()
        try:
            from waitress import serve as waitress_serve
            has_waitress = True
        except ImportError:
            has_waitress = False

        if has_waitress:
            print(" [*] Launching via production-ready Waitress WSGI Server (reloader-free)...")
            waitress_serve(self.app, host=self.host, port=self.port, threads=16)
        else:
            print(" [!] Waitress package is missing. Falling back to default Flask dev runner.")
            self.app.run(host=self.host, port=self.port, debug=False)


def main():
    BridgeServer(app).serve()


if __name__ == '__main__':
    main()

