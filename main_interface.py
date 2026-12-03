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

from cad_plugin_client import (
    CADPluginError,
    DEFAULT_CAD_PLUGIN_URL,
    call_cad_plugin,
    fetch_plugin_state,
    is_autocad_process_running,
)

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
CORS(app)  # Allow seamless cross-origin calls during Vite (3000) dev sessions

# =========================================================================
# LOCAL STORAGE
# =========================================================================
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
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


# The library contains only real files placed there by the user; the backend
# never seeds placeholder assets or demonstration duplicates.

# =========================================================================
# STATE MANAGER & PERSISTENCE
# =========================================================================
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

def get_file_tags(filepath):
    tags_index = load_json_file(".kjl_tags.json", {})
    lib_dir = os.path.join(BASE_DIR, "library_source")
    rel_path = os.path.relpath(filepath, lib_dir).replace('\\', '/')
    return tags_index.get(rel_path, [])


CAD_EXTENSIONS = ('.dwg', '.dxf', '.dwf')


def iter_library_files(extensions=CAD_EXTENSIONS):
    """ Yields (full_path, relative_path, extension) for real library files. """
    lib_dir = os.path.join(BASE_DIR, "library_source")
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


def library_asset_records():
    favorites = set(load_json_file(".kjl_favorites.json", []))
    records = []
    for index, (full_path, rel_path, ext) in enumerate(iter_library_files(), start=1):
        try:
            size_str = format_size(os.path.getsize(full_path))
        except OSError:
            size_str = ""
        records.append({
            "id": str(index),
            "name": os.path.splitext(os.path.basename(full_path))[0].upper(),
            "path": rel_path,
            "isFavorite": rel_path in favorites,
            "tags": get_file_tags(full_path),
            "extension": ext,
            "category": "CAD",
            "size": size_str,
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
    "last_healthy_heartbeat": "",
    "error_log": "AutoCAD non encore vérifié.",
    "last_scanned_blocks": [],
    "last_scanned_layers": [],
    "last_fetched_layers": [],
}

STATE_LOCK = threading.Lock()
WATCHDOG_POLL_INTERVAL_SECONDS = 1.0
WATCHDOG_FAILURE_GRACE_SECONDS = 10.0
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


def plugin_monitor_thread():
    """
    Polls the in-process .NET plugin's lock-free memory snapshot.
    Never touches COM or AutoCAD's UI thread: clicks and AUTOSAVE never drop the bridge.
    """
    global WATCHDOG_STATE
    last_healthy_at = None
    while not WATCHDOG_STOP_EVENT.is_set():
        timestamp = datetime.now().strftime("%d/%m/%Y %H:%M:%S")
        try:
            snap = fetch_plugin_state(timeout=2.0)
            last_healthy_at = time.monotonic()
            state = {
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
                "last_healthy_heartbeat": timestamp,
                "error_log": "",
            }
            with STATE_LOCK:
                WATCHDOG_STATE.update(state)
        except Exception as err:
            with STATE_LOCK:
                within_grace = (
                    last_healthy_at is not None
                    and time.monotonic() - last_healthy_at < WATCHDOG_FAILURE_GRACE_SECONDS
                )
                if within_grace:
                    WATCHDOG_STATE.update({
                        "connected": True,
                        "cad_state": "busy",
                    })
                else:
                    acad_running = is_autocad_process_running()
                    cad_state = "plugin_not_loaded" if acad_running else "offline"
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

@app.route('/api/get_library_assets', methods=['GET', 'POST'])
def api_get_library_assets():
    return jsonify(library_asset_records())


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
    return jsonify({"success": saved, "error": None if saved else "Écriture de l'historique impossible."})


@app.route('/api/toggle_favorite', methods=['GET', 'POST'])
def api_toggle_favorite():
    req_data = request.json or {}
    identifier = str(req_data.get("id") or req_data.get("path") or "").strip()
    if not identifier:
        return jsonify({"success": False, "error": "Identifiant manquant."}), 400

    records = library_asset_records()
    match = next((r for r in records if r["id"] == identifier or r["path"] == identifier or r["name"] == identifier), None)
    if not match:
        return jsonify({"success": False, "error": "Asset introuvable."}), 404

    favorites = set(load_json_file(".kjl_favorites.json", []))
    if match["path"] in favorites:
        favorites.remove(match["path"])
    else:
        favorites.add(match["path"])
    saved = save_json_file(".kjl_favorites.json", sorted(favorites))
    return jsonify({"success": saved, "favorite": match["path"] in favorites})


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

    match = next((r for r in library_asset_records()
                  if r["id"] == asset_id or r["path"] == asset_id or r["name"] == asset_id), None)
    if not match:
        return jsonify({"success": False, "error": "Asset introuvable."}), 404

    if match["path"] not in colls[coll_name]:
        colls[coll_name].append(match["path"])
    saved = save_json_file(".kjl_collections.json", colls)
    return jsonify({"success": saved, "collections": colls})

@app.route('/api/get_styles', methods=['GET', 'POST'])
def api_get_styles():
    req_data = request.json or {}
    style_type = str(req_data.get("type", "texts")).lower()
    return jsonify(cad_proxy("cad/get_styles", {"type": style_type}, error_prefix="Lecture des styles AutoCAD impossible"))


@app.route('/api/select_polyline', methods=['GET', 'POST'])
def api_select_polyline():
    return jsonify(cad_proxy("cad/select_polyline", {}, timeout=120.0, error_prefix="Sélection de polyligne impossible"))


@app.route('/api/check_polyline_modified', methods=['GET', 'POST'])
def api_check_polyline_modified():
    return jsonify(cad_proxy("cad/check_polyline_modified", {}, error_prefix="Vérification de polyligne impossible"))


@app.route('/api/check_objects', methods=['GET', 'POST'])
def api_check_objects():
    return jsonify(cad_proxy("cad/check_objects", {}, error_prefix="Comptage des objets AutoCAD impossible"))


@app.route('/api/delete_objects', methods=['POST'])
def api_delete_objects():
    req_data = request.json or {}
    entity_type = str(req_data.get("type") or "").strip().lower()
    if entity_type not in ("blocks", "texts", "mleaders", "dims"):
        return api_error("Type d'entité inconnu.", 400)
    return jsonify(cad_proxy("cad/delete_objects", {"type": entity_type}, error_prefix="Suppression des entités impossible"))


@app.route('/api/get_asset_geometry', methods=['GET', 'POST'])
def api_get_asset_geometry():
    """ Extracts real geometry from the library DWG/DXF via the in-process .NET plugin side-database reader. """
    req_data = request.json or {}
    asset_id = str(req_data.get("assetId", ""))
    record = next((r for r in library_asset_records()
                   if r["id"] == asset_id or r["path"] == asset_id or r["name"] == asset_id), None)
    if not record:
        return api_error("Asset CAO introuvable dans la bibliothèque.", 404)

    full_path = os.path.join(BASE_DIR, "library_source", record["path"])
    return jsonify(cad_proxy(
        "cad/get_asset_geometry",
        {"fullPath": full_path, "source": record["path"]},
        error_prefix="Lecture géométrie AutoCAD impossible",
    ))

def resolve_document_path(filepath):
    """ Resolves a document inside the workspace; never serves arbitrary paths. """
    filepath = str(filepath or "").strip()
    if not filepath:
        raise ValueError("Chemin de document manquant.")

    candidates = [os.path.abspath(filepath)]
    if not os.path.isabs(filepath):
        candidates.append(os.path.abspath(os.path.join(BASE_DIR, "library_source", filepath)))
        candidates.append(os.path.abspath(os.path.join(BASE_DIR, filepath)))

    base = os.path.abspath(BASE_DIR) + os.sep
    for candidate in candidates:
        if candidate.startswith(base) and os.path.isfile(candidate):
            return candidate
    raise FileNotFoundError(f"Document introuvable dans l'espace de travail : {filepath}")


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
        return api_error("Le format .xls nécessite xlrd ; convertissez le fichier en .xlsx.", 400)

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


@app.route('/api/browse_local_folder', methods=['GET', 'POST'])
def api_browse_local_folder():
    req_data = request.json or {}
    requested = str(req_data.get("path") or "").strip()
    default = os.path.join(BASE_DIR, "library_source")
    if requested and os.path.isdir(requested):
        return jsonify(os.path.abspath(requested))
    return jsonify(default)

@app.route('/api/get_local_library_content', methods=['GET', 'POST'])
def api_get_local_library_content():
    req_data = request.json or {}
    root_path = req_data.get("path", "")
    recursive = req_data.get("recursive", True)
    
    if not root_path or not os.path.isdir(root_path):
        root_path = os.path.join(BASE_DIR, "library_source")
    root_path = os.path.abspath(root_path)
    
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
        return api_error(f"Lecture du dossier bibliothèque impossible : {e}")

    items.sort(key=lambda x: (not x.get("isFolder", False), x["name"].lower()))
    return jsonify(items)

@app.route('/api/get_all_duplicates', methods=['GET', 'POST'])
def api_get_all_duplicates():
    req_data = request.json or {}
    root_path = req_data.get("rootPath", "")
    algorithm = req_data.get("algorithm", "sha256").lower() # support both "sha256" and "md5", default is sha256
    if algorithm not in ["sha256", "md5"]:
        algorithm = "sha256"
        
    
    if not root_path or not os.path.isdir(root_path):
        root_path = os.path.join(BASE_DIR, "library_source")
    root_path = os.path.abspath(root_path)
    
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
    lib_dir = os.path.join(BASE_DIR, "library_source")
    for p in paths:
        abs_p = os.path.abspath(p)
        rel = os.path.relpath(abs_p, lib_dir).replace('\\', '/')
        current_tags = tags_index.get(rel, [])
        for t in tags_list:
            if t and t not in current_tags:
                current_tags.append(t)
        tags_index[rel] = current_tags
    saved = save_json_file(".kjl_tags.json", tags_index)
    return jsonify({"success": saved, "error": None if saved else "Écriture des tags impossible."})

@app.route('/api/batch_set_tags', methods=['GET', 'POST'])
def api_batch_set_tags():
    req_data = request.json or {}
    paths = req_data.get("paths", [])
    tags_list = req_data.get("tags", [])
    
    tags_index = load_json_file(".kjl_tags.json", {})
    lib_dir = os.path.join(BASE_DIR, "library_source")
    clean_tags = [t.strip() for t in tags_list if t and t.strip()]
    for p in paths:
        abs_p = os.path.abspath(p)
        rel = os.path.relpath(abs_p, lib_dir).replace('\\', '/')
        tags_index[rel] = list(set(clean_tags))
    saved = save_json_file(".kjl_tags.json", tags_index)
    return jsonify({"success": saved, "error": None if saved else "Écriture des tags impossible."})

@app.route('/api/move_to_trash', methods=['GET', 'POST'])
def api_move_to_trash():
    req_data = request.json or {}
    filepaths = req_data.get("filepaths", [])
    
    trash_dir = os.path.join(BASE_DIR, "library_source", ".kjl_trash")
    os.makedirs(trash_dir, exist_ok=True)
    trash_index = load_json_file(".kjl_trash/trash_index.json", {})
    lib_dir = os.path.join(BASE_DIR, "library_source")
    if not isinstance(filepaths, list):
        filepaths = [filepaths]
        
    success_count = 0
    errors = []
    
    for fp in filepaths:
        abs_fp = os.path.abspath(fp)
        if not os.path.exists(abs_fp):
            errors.append(f"Fichier inexistant: {fp}")
            continue
            
        filename = os.path.basename(abs_fp)
        timestamp = datetime.now().strftime("%Y%m%d%H%M%S")
        trash_filename = f"{timestamp}_{filename}"
        dest_path = os.path.join(trash_dir, trash_filename)
        
        try:
            shutil.move(abs_fp, dest_path)
            rel_fp = os.path.relpath(abs_fp, lib_dir).replace('\\', '/')
            trash_index[trash_filename] = {
                "original_path": abs_fp,
                "rel_path": rel_fp,
                "filename": filename,
                "deleted_at": datetime.now().strftime("%d/%m/%Y %H:%M"),
                "size": f"{os.path.getsize(dest_path) / 1024:.1f} KB" if os.path.getsize(dest_path) < 1024*1024 else f"{os.path.getsize(dest_path) / (1024*1024):.2f} MB",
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
        dest_path = info["original_path"]
        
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
        return api_error("Écriture des collections impossible.")
    return jsonify(colls)

@app.route('/api/add_to_virtual_collection', methods=['GET', 'POST'])
def api_add_to_virtual_collection():
    req_data = request.json or {}
    coll_name = req_data.get("collName", "")
    filepaths = req_data.get("filepaths", [])
    
    colls = load_json_file(".kjl_collections.json", {})
    if coll_name not in colls:
        return api_error("Collection introuvable.", 404)

    lib_dir = os.path.join(BASE_DIR, "library_source")
    added = []
    for fp in filepaths:
        abs_fp = os.path.abspath(fp)
        if not os.path.exists(abs_fp):
            continue
        rel = os.path.relpath(abs_fp, lib_dir).replace('\\', '/')
        if rel not in colls[coll_name]:
            colls[coll_name].append(rel)
            added.append(rel)

    if not save_json_file(".kjl_collections.json", colls):
        return api_error("Écriture des collections impossible.")
    return jsonify(colls)

@app.route('/api/remove_from_virtual_collection', methods=['GET', 'POST'])
def api_remove_from_virtual_collection():
    req_data = request.json or {}
    coll_name = req_data.get("collName", "")
    filepaths = req_data.get("filepaths", [])
    
    colls = load_json_file(".kjl_collections.json", {})
    if coll_name in colls:
        lib_dir = os.path.join(BASE_DIR, "library_source")
        for fp in filepaths:
            abs_fp = os.path.abspath(fp)
            rel = os.path.relpath(abs_fp, lib_dir).replace('\\', '/')
            if rel in colls[coll_name]:
                colls[coll_name].remove(rel)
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

    abs_path = os.path.abspath(filepath)
    if not os.path.exists(abs_path):
        candidate = os.path.join(BASE_DIR, "library_source", filepath)
        if os.path.exists(candidate):
            abs_path = candidate
    if not os.path.exists(abs_path):
        return api_error(f"Fichier introuvable : {filepath}", 404)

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
    payload["path"] = filepath
    cad_logger.success("NET", f"Bloc '{payload.get('blockName', '')}' inséré ({payload.get('strategy', '')}).", insert=True)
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
    return jsonify(cad_proxy("cad/update_entities_live", req_data, error_prefix="Mise à jour AutoCAD impossible"))


@app.route('/api/run_version_audit', methods=['GET', 'POST'])
def api_run_version_audit():
    """Compares the source hash stored on each block definition with the library file."""
    records = library_asset_records()
    by_name = {record["name"].upper(): record for record in records}
    cad_items = cad_proxy("cad/run_version_audit", {}, error_prefix="Audit des blocs impossible")

    result = []
    for item in cad_items:
        name = str(item.get("name") or "").upper()
        record = by_name.get(name)
        library_version = ""
        if record:
            library_path = os.path.join(BASE_DIR, "library_source", record["path"])
            library_version = get_file_sha256(library_path)[:12].upper()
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
            "count": int(item.get("count") or 0),
            "status": status,
        })
    return jsonify(result)


@app.route('/api/update_asset', methods=['GET', 'POST'])
def api_update_asset():
    """ Replaces real block occurrences in the active drawing with the library DWG. """
    req_data = request.json or {}
    name = str(req_data.get("name") or "").strip()
    record = next((r for r in library_asset_records()
                   if r["name"].upper() == name.upper() or r["path"] == name), None)
    if not record:
        return api_error("Asset bibliothèque introuvable.", 404)

    source_path = os.path.join(BASE_DIR, "library_source", record["path"])
    return jsonify(cad_proxy(
        "cad/update_asset",
        {"blockName": record["name"], "sourcePath": source_path},
        error_prefix="Mise à jour du bloc impossible",
    ))


@app.route('/api/merge_assets', methods=['GET', 'POST'])
def api_merge_assets():
    return api_error("La fusion d'assets n'est pas implémentée dans ce bridge.", 501)


@app.route('/api/scan_status', methods=['GET', 'POST'])
def api_scan_status():
    return jsonify(scan_status_payload())


@app.route('/api/scan_blocks', methods=['GET', 'POST'])
def api_scan_blocks():
    blocks = cad_proxy("cad/scan_blocks", {}, timeout=120.0, error_prefix="Comptage des blocs impossible")
    with STATE_LOCK:
        WATCHDOG_STATE["last_scanned_blocks"] = list(blocks)
    return jsonify(blocks)

@app.route('/api/export_to_excel', methods=['GET', 'POST'])
def api_export_to_excel():
    import csv
    req_data = request.json or {}
    rows = req_data.get("data") or []
    export_dir = os.path.join(BASE_DIR, "library_source", "exports")
    os.makedirs(export_dir, exist_ok=True)
    filepath = os.path.join(export_dir, f"block_counts_{datetime.now():%Y%m%d_%H%M%S}.csv")
    try:
        with open(filepath, 'w', encoding='utf-8-sig', newline='') as handle:
            writer = csv.writer(handle, delimiter=';')
            writer.writerow(["Nom du bloc", "Quantité", "Type"])
            for item in rows:
                writer.writerow([
                    item.get("name", ""), item.get("count", 0), item.get("type", "Static")
                ])
    except Exception as err:
        return api_error(f"Export CSV impossible : {err}")
    return jsonify({"success": True, "path": filepath})

@app.route('/api/run_block_count_selection', methods=['GET', 'POST'])
def api_run_block_count_selection():
    return jsonify(cad_proxy("cad/run_block_count_selection", {}, error_prefix="Comptage de la sélection impossible"))


@app.route('/api/colorize_selected_blocks', methods=['GET', 'POST'])
def api_colorize_selected_blocks():
    req_data = request.json or {}
    return jsonify(cad_proxy(
        "cad/colorize_selected_blocks",
        req_data,
        timeout=180.0,
        error_prefix="Coloration des blocs sélectionnés impossible",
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
        error_prefix="Analyse de densité des blocs impossible",
    ))


@app.route('/api/create_cad_table', methods=['GET', 'POST'])
def api_create_cad_table():
    req_data = request.json or {}
    return jsonify(cad_proxy("cad/create_cad_table", req_data, error_prefix="Création de table AutoCAD impossible"))

@app.route('/api/export_counter_excel', methods=['GET', 'POST'])
def api_export_counter_excel():
    req_data = request.json or {}
    counts_data = req_data.get("data", [])
    settings = req_data.get("settings", {})
    
    title = settings.get("title", "Rapport de Comptage de Blocs")
    header_name = settings.get("headerName", "Nom du Bloc")
    header_count = settings.get("headerCount", "Quantité")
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
        return api_error("Aucun calque à exporter.", 404)
    path = _layer_export_path()
    try:
        with open(path, 'w', encoding='utf-8-sig', newline='') as handle:
            writer = csv.writer(handle, delimiter=';')
            writer.writerow(["Nom", "Couleur", "Type de ligne", "Gelé", "Verrouillé", "Visible"])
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
    return api_error("L'import de calques depuis un fichier n'est pas implémenté dans ce bridge.", 501)


@app.route('/api/scan_definitions_status', methods=['GET', 'POST'])
def api_scan_definitions_status():
    return jsonify(definition_scan_status_payload())


@app.route('/api/scan_definitions_result', methods=['GET', 'POST'])
def api_scan_definitions_result():
    return jsonify(cad_proxy("cad/scan_definitions_result", {}, method="GET", error_prefix="Lecture des résultats impossible"))


@app.route('/api/scan_block_definitions', methods=['GET', 'POST'])
def api_scan_block_definitions():
    """Runs the in-memory .NET block-definition scan directly (completes in milliseconds)."""
    blocks = cad_proxy(
        "cad/scan_block_definitions",
        {},
        timeout=120.0,
        error_prefix="Analyse des définitions de blocs impossible",
    )
    with STATE_LOCK:
        WATCHDOG_STATE["last_scanned_blocks"] = list(blocks)
    return jsonify(blocks)


@app.route('/api/preview_purge_blocks', methods=['GET', 'POST'])
def api_preview_purge_blocks():
    return jsonify(cad_proxy("cad/preview_purge_blocks", {}, error_prefix="Audit des blocs inutilisés impossible"))


@app.route('/api/purge_unused_blocks', methods=['POST'])
def api_purge_unused_blocks():
    req_data = request.json or {}
    return jsonify(cad_proxy("cad/purge_unused_blocks", req_data, error_prefix="Purge des blocs impossible"))


@app.route('/api/rename_block', methods=['GET', 'POST'])
def api_rename_block():
    req_data = request.json or {}
    return jsonify(cad_proxy("cad/rename_block", req_data, error_prefix="Renommage du bloc impossible"))


@app.route('/api/batch_rename_blocks', methods=['GET', 'POST'])
def api_batch_rename_blocks():
    req_data = request.json or {}
    return jsonify(cad_proxy("cad/batch_rename_blocks", req_data, error_prefix="Renommage par lot impossible"))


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
        return api_error("Aucun bloc à exporter.", 400)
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


@app.route('/api/get_block_insertion_points', methods=['GET', 'POST'])
def api_get_block_insertion_points():
    return jsonify(cad_proxy("cad/get_block_insertion_points", {}, error_prefix="Lecture des points d'insertion impossible"))


@app.route('/api/get_open_documents', methods=['GET', 'POST'])
def api_get_open_documents():
    with STATE_LOCK:
        return jsonify(list(WATCHDOG_STATE.get("open_documents") or []))


@app.route('/api/activate_document', methods=['GET', 'POST'])
def api_activate_document():
    target = str(request.json.get("file", "") if request.json else "").strip()
    if not target:
        return api_error("Nom de dessin manquant.", 400)
    res = cad_proxy("cad/activate_document", {"file": target}, error_prefix="Activation du dessin impossible")
    try:
        snap = fetch_plugin_state(timeout=2.0)
        with STATE_LOCK:
            WATCHDOG_STATE.update({
                "connected": bool(snap.get("connected", True)),
                "cad_state": str(snap.get("cad_state") or "ready"),
                "active_document": str(snap.get("active_document") or res.get("active_document") or ""),
                "document_path": str(snap.get("document_path") or res.get("document_path") or ""),
                "active_layer": str(snap.get("active_layer") or ""),
                "selection_count": int(snap.get("selection_count") or 0),
                "open_documents": list(snap.get("open_documents") or []),
                "last_healthy_heartbeat": datetime.now().strftime("%d/%m/%Y %H:%M:%S"),
                "error_log": "",
            })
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
    return jsonify(cad_proxy("cad/start_coordinate_labeling", req_data, error_prefix="Étiquetage des coordonnées impossible"))


@app.route('/api/update_label_live', methods=['GET', 'POST'])
def api_update_label_live():
    req_data = request.json or {}
    return jsonify(cad_proxy("cad/update_label_live", req_data, error_prefix="Mise à jour de l'étiquette impossible"))


@app.route('/api/get_block_label_set', methods=['POST'])
def api_get_block_label_set():
    req_data = request.json or {}
    return jsonify(cad_proxy("cad/get_block_label_set", req_data, error_prefix="Lecture des libellés de blocs impossible"))


@app.route('/api/create_block_labels', methods=['POST'])
def api_create_block_labels():
    req_data = request.json or {}
    return jsonify(cad_proxy("cad/create_block_labels", req_data, timeout=120.0, error_prefix="Création des libellés impossible"))


@app.route('/api/update_block_labels_live', methods=['POST'])
def api_update_block_labels_live():
    req_data = request.json or {}
    return jsonify(cad_proxy("cad/update_block_labels_live", req_data, timeout=120.0, error_prefix="Mise à jour des libellés impossible"))


@app.route('/api/delete_block_label_set', methods=['POST'])
def api_delete_block_label_set():
    req_data = request.json or {}
    return jsonify(cad_proxy("cad/delete_block_label_set", req_data, timeout=120.0, error_prefix="Suppression des libellés impossible"))


# =========================================================================
# BLOCK MANAGER — REAL INSPECTOR, HIGHLIGHT, XLSX EXPORT
# =========================================================================
@app.route('/api/get_block_details', methods=['GET', 'POST'])
def api_get_block_details():
    req_data = request.json or {}
    return jsonify(cad_proxy("cad/get_block_details", req_data, error_prefix="Lecture des détails du bloc impossible"))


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
        error_prefix="Mise à jour de l'occurrence impossible"
    ))


@app.route('/api/update_block_instances', methods=['POST'])
def api_update_block_instances():
    req_data = request.json or {}
    return jsonify(cad_proxy(
        "cad/update_block_instances",
        req_data,
        timeout=180.0,
        error_prefix="Mise à jour groupée des occurrences impossible"
    ))


@app.route('/api/renumber_block_attributes', methods=['POST'])
def api_renumber_block_attributes():
    req_data = request.json or {}
    return jsonify(cad_proxy(
        "cad/renumber_block_attributes",
        req_data,
        timeout=120.0,
        error_prefix="Numérotation des attributs impossible"
    ))


@app.route('/api/realign_block_attributes', methods=['POST'])
def api_realign_block_attributes():
    req_data = request.json or {}
    return jsonify(cad_proxy(
        "cad/realign_block_attributes",
        req_data,
        timeout=120.0,
        error_prefix="Réalignement des attributs impossible"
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
        return api_error(f"Boîte d'enregistrement indisponible : {err}")

    if not chosen:
        return jsonify({"success": True, "cancelled": True, "path": None})
    chosen = str(chosen)
    if not chosen.lower().endswith(".xlsx"):
        chosen += ".xlsx"
    return jsonify({"success": True, "cancelled": False, "path": os.path.abspath(chosen)})


@app.route('/api/export_blocks_xlsx', methods=['GET', 'POST'])
def api_export_blocks_xlsx():
    """ Writes the real block inventory to an explicitly chosen .xlsx file. """
    req_data = request.json or {}
    rows = req_data.get("rows") or []
    save_path = str(req_data.get("savePath") or "").strip()
    if not isinstance(rows, list):
        return api_error("Données d'export invalides.", 400)
    if not save_path:
        return api_error("Aucun emplacement d'enregistrement fourni.", 400)
    if not save_path.lower().endswith(".xlsx"):
        return api_error("Le fichier doit porter l'extension .xlsx.", 400)
    parent = os.path.dirname(os.path.abspath(save_path))
    if not os.path.isdir(parent):
        return api_error(f"Dossier d'enregistrement introuvable : {parent}", 400)

    try:
        from openpyxl import Workbook
        from openpyxl.styles import Font

        workbook = Workbook()
        sheet = workbook.active
        sheet.title = "Blocs"
        headers = ["Nom du bloc", "Type", "Instances", "Utilisé", "XRef", "Chemin"]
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

        summary = workbook.create_sheet("Résumé")
        summary.append(["Dessin", str(req_data.get("activeFile") or "")])
        summary.append(["Blocs exportés", len(rows)])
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
        return api_error("Type de bloc ou données d'export invalides.", 400)
    if not save_path or not save_path.lower().endswith(".xlsx"):
        return api_error("Choisissez un emplacement de fichier .xlsx.", 400)
    parent = os.path.dirname(os.path.abspath(save_path))
    if not os.path.isdir(parent):
        return api_error(f"Dossier d'enregistrement introuvable : {parent}", 400)

    def safe_excel_text(value):
        text = str(value or "")
        return f"'{text}" if text.startswith(("=", "+", "-", "@")) else text

    try:
        from openpyxl import Workbook
        from openpyxl.styles import Font, PatternFill

        headers = [
            "Handle", "Calque", "X", "Y", "Z", "Rotation (degrés)",
            "Échelle X", "Échelle Y", "Échelle Z",
        ]
        workbook = Workbook()
        sheet = workbook.active
        sheet.title = "Occurrences"
        sheet.append(headers)
        for cell in sheet[1]:
            cell.font = Font(bold=True, color="FFFFFF")
            cell.fill = PatternFill("solid", fgColor="0F766E")

        for row in rows:
            if not isinstance(row, dict):
                continue
            sheet.append([
                safe_excel_text(row.get("handle")),
                safe_excel_text(row.get("layer")),
                row.get("x", 0),
                row.get("y", 0),
                row.get("z", 0),
                float(row.get("rotation") or 0) * 180 / 3.141592653589793,
                row.get("scaleX", 1),
                row.get("scaleY", 1),
                row.get("scaleZ", 1),
            ])

        sheet.freeze_panes = "A2"
        sheet.auto_filter.ref = sheet.dimensions
        for column in sheet.columns:
            column_letter = column[0].column_letter
            sheet.column_dimensions[column_letter].width = min(
                max(max(len(str(cell.value or "")) for cell in column) + 2, 12),
                40,
            )

        summary = workbook.create_sheet("Résumé")
        summary.append(["Dessin", safe_excel_text(req_data.get("activeFile"))])
        summary.append(["Bloc", safe_excel_text(block_name)])
        summary.append(["Occurrences exportées", sum(1 for row in rows if isinstance(row, dict))])
        for cell in summary["A"]:
            cell.font = Font(bold=True)

        workbook.save(save_path)
        return jsonify({"success": True, "path": save_path, "rows": len(rows)})
    except Exception as err:
        return api_error(f"Export des occurrences impossible : {err}")


@app.route('/api/export_counter_xlsx', methods=['GET', 'POST'])
def api_export_counter_xlsx():
    """ Builds the Block Counter workbook and returns it as a downloadable file. """
    req_data = request.json or {}
    rows = req_data.get("rows") or []
    if not isinstance(rows, list):
        return api_error("Données de comptage invalides.", 400)

    try:
        from io import BytesIO
        from openpyxl import Workbook
        from openpyxl.styles import Font
        from openpyxl.utils import get_column_letter

        workbook = Workbook()
        sheet = workbook.active
        sheet.title = "Comptage"
        sheet.append(["Nom du bloc", "Quantité", "Type"])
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

        summary = workbook.create_sheet("Résumé")
        summary.append(["Dessin", str(req_data.get("activeFile") or "")])
        summary.append(["Blocs exportés", sheet.max_row - 1])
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
# STATIC FILE SERVERS FOR FULL-STACK CONTEXT (SPA RUNNER)
# =========================================================================

@app.route('/', defaults={'path': ''})
@app.route('/<path:path>')
def serve_react_app(path):
    """ Serve compiled React SPA static assets or index.html for router deep paths """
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

# =========================================================================
# SYSTEM BOOTSTRAP EXECUTOR
# =========================================================================
def main():
    print_banner()
        
    print(" [*] Server listening on: http://127.0.0.1:5000")
    print(f" [*] CAD Plugin Endpoint : {DEFAULT_CAD_PLUGIN_URL}")
    print(" [*] Connection test URL : http://127.0.0.1:5000/api/health")
    print(" [*] Watchdog Status URL : http://127.0.0.1:5000/api/watchdog")
    print("     ---------------------------------------------------------")
    print("     Vite frontend proxies /api to this server during development.")
    print("     CAD execution is delegated to the in-process .NET plugin.")
    print("     ---------------------------------------------------------")

    host = os.environ.get("KJL_HOST", "127.0.0.1")

    try:
        from waitress import serve
        has_waitress = True
    except ImportError:
        has_waitress = False

    if has_waitress:
        print(" [*] Launching via production-ready Waitress WSGI Server (reloader-free)...")
        serve(app, host=host, port=5000, threads=16)
    else:
        print(" [!] Waitress package is missing. Falling back to default Flask dev runner.")
        app.run(host=host, port=5000, debug=False)

if __name__ == '__main__':
    main()
