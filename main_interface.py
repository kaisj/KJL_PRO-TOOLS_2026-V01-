# -*- coding: utf-8 -*-
"""
KJL Pro Tools 2026 - AutoCAD Advanced Flask-based CAD Bridge 
===========================================================
Highly robust Python backend replacement for the legacy Eel system,
offering thread-safe win32com active polling and persistent watchdogs.
No simulated data or fake CAD responses are produced by this bridge.

Author: Senior CAD Automation Developer
"""

import os
import sys
import time
import math
import traceback
import platform
import subprocess
import shutil
import hashlib
import json
import threading
from contextlib import contextmanager
from datetime import datetime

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
    print(" [*] Watchdog Status  : ACTIVATED & SECURED (250ms Active Poll, 20s Grace)")
    print("=" * 70 + "\n")

# =========================================================================
# FLASK BOOTSTRAP (MISSING DEPENDENCIES ARE REPORTED EXPLICITLY)
# =========================================================================
try:
    from flask import Flask, jsonify, request, send_from_directory, send_file
    from flask_cors import CORS
    HAS_FLASK = True
except ImportError:
    HAS_FLASK = False
    print(" [!] CRITICAL: flask and/or flask_cors is missing! Run 'pip install Flask flask-cors'")

app = Flask(__name__, static_folder="dist")
CORS(app)  # Allow seamless cross-origin calls during Vite (3000) dev sessions

# =========================================================================
# LOCAL STORAGE
# =========================================================================
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
os.chdir(BASE_DIR)

# =========================================================================
# ADVANCED THREAD-SAFE CAD COM & SERIALIZATION LOGGER
# =========================================================================
class CADLogger:
    """
    Robust logging subsystem for all AutoCAD COM and bridge API interactions.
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

def retry_on_com_error(max_retries=3, delay=0.3):
    """Decorator to retry AutoCAD COM calls when callee is busy or RPC fails (-2147418111)"""
    def decorator(func):
        def wrapper(*args, **kwargs):
            last_err = None
            for attempt in range(1, max_retries + 1):
                try:
                    return func(*args, **kwargs)
                except Exception as e:
                    last_err = e
                    err_str = str(e)
                    if "-2147418111" in err_str or "RPC" in err_str or "rejected" in err_str.lower():
                        if attempt == max_retries:
                            break
                        retry_delay = min(delay * (2 ** (attempt - 1)), 2.0)
                        cad_logger.warn(
                            "COM",
                            f"AutoCAD busy (attempt {attempt}/{max_retries}): {e}. "
                            f"Retrying in {retry_delay}s..."
                        )
                        time.sleep(retry_delay)
                        continue
                    raise e
            raise last_err
        return wrapper
    return decorator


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


# Serialises COM access between request threads and the watchdog thread.
# AutoCAD rejects overlapping calls from different STA threads.
CAD_COM_LOCK = threading.RLock()
CAD_COM_LOCK_WAIT_SECONDS = 5.0


@contextmanager
def cad_com_access():
    if not CAD_COM_LOCK.acquire(timeout=CAD_COM_LOCK_WAIT_SECONDS):
        raise RuntimeError(
            "AutoCAD est occupé par une autre opération du bridge. "
            "Le délai d'attente est dépassé ; réessayez après la fin du scan."
        )
    try:
        yield
    finally:
        CAD_COM_LOCK.release()


@contextmanager
def autocad_document():
    """ Yields the real active AutoCAD document; raises when unavailable. """
    if platform.system() != "Windows":
        raise RuntimeError("win32com n'est disponible que sous Windows.")

    import gc
    import pythoncom
    import win32com.client

    pythoncom.CoInitialize()
    acad = None
    doc = None
    try:
        with cad_com_access():
            acad = win32com.client.GetActiveObject("AutoCAD.Application")
            try:
                doc = acad.ActiveDocument
            except Exception as err:
                raise RuntimeError(
                    "Aucun dessin AutoCAD actif (ou AutoCAD momentanément occupé). "
                    "Ouvrez un dessin puis réessayez."
                ) from err
            yield doc
    finally:
        doc = None
        acad = None
        gc.collect()
        pythoncom.CoUninitialize()


def com_error_hint(message):
    """ Turns raw COM rejection codes into an actionable, honest message. """
    text = str(message)
    if "-2147418111" in text or "2147418111" in text:
        return (
            text
            + " | AutoCAD est occupé par une commande en cours. "
            + "Terminez-la ou appuyez sur Échap, puis réessayez."
        )
    return text


def api_error(message, status=503):
    return jsonify({"success": False, "error": com_error_hint(message)}), status


@app.errorhandler(Exception)
def api_unexpected_error(err):
    """ Always return JSON so the frontend can show a real error instead of a bare HTTP 500. """
    from werkzeug.exceptions import HTTPException

    if isinstance(err, HTTPException):
        return jsonify({"success": False, "error": err.description}), err.code
    traceback.print_exc()
    return api_error(f"Erreur interne du bridge AutoCAD : {err}", 500)


def as_block_reference(entity):
    """
    Early-bound AutoCAD typelibs return a generic IAcadEntity from selection
    sets; block-specific properties only exist on IAcadBlockReference.
    """
    try:
        import win32com.client
        return win32com.client.CastTo(entity, "IAcadBlockReference")
    except Exception:
        return entity


@contextmanager
def insert_selection(doc, ss_name):
    """ Yields AutoCAD's native INSERT selection set; always deletes it. """
    import pythoncom
    import win32com.client

    try:
        doc.SelectionSets.Item(ss_name).Delete()
    except Exception as err:
        if is_com_call_rejected(err):
            raise
    selection = doc.SelectionSets.Add(ss_name)
    try:
        filter_type = win32com.client.VARIANT(
            pythoncom.VT_ARRAY | pythoncom.VT_I2, [0]
        )
        filter_data = win32com.client.VARIANT(
            pythoncom.VT_ARRAY | pythoncom.VT_VARIANT, ["INSERT"]
        )
        selection.Select(5, None, None, filter_type, filter_data)
        yield selection
    finally:
        try:
            selection.Delete()
        except Exception as err:
            if is_com_call_rejected(err):
                raise


def insert_name(entity):
    """ Effective name for dynamic blocks, raw name otherwise. """
    raw = str(getattr(entity, "Name", "") or "")
    effective = str(getattr(entity, "EffectiveName", "") or "")
    return effective or raw, raw


HIGHLIGHT_LAYER = "KJL_BLOCK_HIGHLIGHT"
HIGHLIGHT_COLORS = [1, 3, 5, 2, 6, 4, 8, 30, 140, 210, 50, 20]
HIGHLIGHT_APP_ID = "KJL_BLOCK_HIGHLIGHT"
HIGHLIGHT_XDATA_MARKER = "KJL_BLOCK_HIGHLIGHT_V1"


# =========================================================================
# SECURED AUTOCAD WATCHDOG (MULTI-THREADED DESPATCHER)
# =========================================================================
WATCHDOG_STATE = {
    "connected": False,
    "active_document": "",
    "document_path": "",
    "active_layer": "",
    "selection_count": 0,
    "open_documents": [],
    "last_healthy_heartbeat": "",
    "error_log": "AutoCAD non encore vérifié.",
    "last_scanned_blocks": [],
    "last_scanned_layers": [],
    "last_fetched_layers": []
}

STATE_LOCK = threading.Lock()
WATCHDOG_POLL_INTERVAL_SECONDS = 0.25
WATCHDOG_FULL_REFRESH_INTERVAL_SECONDS = 2.0
WATCHDOG_FAILURE_GRACE_SECONDS = 20.0
WATCHDOG_STOP_EVENT = threading.Event()

# One scan at a time. With 30k+ block definitions a full COM scan can take
# minutes; without coalescing, overlapping scans saturate the WSGI thread pool
# and the frontend never receives a response.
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
    with STATE_LOCK:
        state = dict(SCAN_STATE)
    state["elapsed_ms"] = (
        int((time.time() - state["started_at"]) * 1000) if state["started_at"] else 0
    )
    state.pop("last_result", None)
    return state


# Definition scans are slower than instance counts (30k+ block table entries)
# and use independent progress state while running in a background worker.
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
    with STATE_LOCK:
        state = dict(DEFS_SCAN_STATE)
    state["elapsed_ms"] = (
        int((time.time() - state["started_at"]) * 1000) if state["started_at"] else 0
    )
    state.pop("last_result", None)
    return state


def read_open_autocad_documents(acad, active_doc):
    """Returns the open drawings from the same AutoCAD instance and flags its active drawing."""
    documents = acad.Documents
    count = int(documents.Count)
    start_index = 0
    if count:
        try:
            documents.Item(0)
        except Exception:
            documents.Item(1)
            start_index = 1

    active_name = str(active_doc.Name)
    active_path = str(getattr(active_doc, "FullName", "") or "")
    active_path_key = os.path.normcase(os.path.normpath(active_path)) if active_path else ""
    open_documents = []
    for index in range(count):
        item = documents.Item(index + start_index)
        name = str(item.Name)
        path = str(getattr(item, "FullName", "") or "")
        path_key = os.path.normcase(os.path.normpath(path)) if path else ""
        is_active = path_key == active_path_key if active_path_key else name == active_name
        open_documents.append({
            "name": name,
            "path": path,
            "is_active": is_active,
        })

    if not any(item["is_active"] for item in open_documents):
        open_documents.append({
            "name": active_name,
            "path": active_path,
            "is_active": True,
        })
    return open_documents


def read_active_autocad_identity():
    """Reads only the current AutoCAD document identity for fast tab synchronization."""
    if platform.system() != "Windows":
        raise RuntimeError("win32com n'est disponible que sous Windows.")

    import gc
    import pythoncom
    import win32com.client

    pythoncom.CoInitialize()
    acad = None
    active_doc = None
    try:
        with cad_com_access():
            acad = win32com.client.GetActiveObject("AutoCAD.Application")
            try:
                active_doc = acad.ActiveDocument
            except Exception as err:
                raise RuntimeError(
                    "Aucun dessin AutoCAD actif (ou AutoCAD momentanément occupé)."
                ) from err
            return {
                "connected": True,
                "active_document": str(active_doc.Name),
                "document_path": str(getattr(active_doc, "FullName", "") or ""),
            }
    finally:
        active_doc = None
        acad = None
        gc.collect()
        pythoncom.CoUninitialize()


def read_autocad_state():
    """ Reads the real active AutoCAD document and open drawings through COM. """
    if platform.system() != "Windows":
        raise RuntimeError("win32com n'est disponible que sous Windows.")

    import gc
    import pythoncom
    import win32com.client

    pythoncom.CoInitialize()
    acad = None
    active_doc = None
    try:
        with cad_com_access():
            acad = win32com.client.GetActiveObject("AutoCAD.Application")
            try:
                active_doc = acad.ActiveDocument
            except Exception as err:
                raise RuntimeError(
                    "Aucun dessin AutoCAD actif (ou AutoCAD momentanément occupé)."
                ) from err
            try:
                active_layer = active_doc.ActiveLayer.Name
            except Exception:
                active_layer = ""
            try:
                selection_count = int(active_doc.ActiveSelectionSet.Count)
            except Exception:
                selection_count = 0
            active_name = str(active_doc.Name)
            active_path = str(getattr(active_doc, "FullName", "") or "")
            open_documents = read_open_autocad_documents(acad, active_doc)
            return {
                "connected": True,
                "active_document": active_name,
                "document_path": active_path,
                "active_layer": str(active_layer),
                "selection_count": selection_count,
                "open_documents": open_documents,
            }
    finally:
        active_doc = None
        acad = None
        gc.collect()
        pythoncom.CoUninitialize()


def win32_autocad_monitor_thread():
    """ Polls real AutoCAD state; never emulates a connected CAD session. """
    global WATCHDOG_STATE
    last_healthy_at = None
    last_full_refresh_at = 0.0
    while not WATCHDOG_STOP_EVENT.is_set():
        with STATE_LOCK:
            scan_in_progress = (
                SCAN_STATE["running"] or DEFS_SCAN_STATE["running"]
            )
        if scan_in_progress:
            WATCHDOG_STOP_EVENT.wait(WATCHDOG_POLL_INTERVAL_SECONDS)
            continue

        timestamp = datetime.now().strftime("%d/%m/%Y %H:%M:%S")
        try:
            identity = read_active_autocad_identity()
            now = time.monotonic()
            with STATE_LOCK:
                active_document_changed = (
                    not WATCHDOG_STATE.get("connected")
                    or identity["active_document"] != WATCHDOG_STATE.get("active_document")
                    or identity["document_path"] != WATCHDOG_STATE.get("document_path")
                )
            if (
                active_document_changed
                or now - last_full_refresh_at >= WATCHDOG_FULL_REFRESH_INTERVAL_SECONDS
            ):
                state = read_autocad_state()
                last_full_refresh_at = time.monotonic()
            else:
                state = identity

            last_healthy_at = time.monotonic()
            state.update({
                "last_healthy_heartbeat": timestamp,
                "error_log": "",
            })
        except Exception as err:
            error_message = com_error_hint(f"AutoCAD injoignable : {err}")
            with STATE_LOCK:
                grace_elapsed = (
                    last_healthy_at is None
                    or time.monotonic() - last_healthy_at >= WATCHDOG_FAILURE_GRACE_SECONDS
                )
                if grace_elapsed:
                    was_connected = WATCHDOG_STATE.get("connected") is True
                    previous_error = WATCHDOG_STATE.get("error_log", "")
                    keep_previous_error = (
                        not was_connected
                        and previous_error
                        and previous_error != "AutoCAD non encore vérifié."
                    )
                    WATCHDOG_STATE.update({
                        "connected": False,
                        "active_document": "",
                        "document_path": "",
                        "active_layer": "",
                        "selection_count": 0,
                        "open_documents": [],
                        "error_log": previous_error if keep_previous_error else error_message,
                    })
        else:
            with STATE_LOCK:
                WATCHDOG_STATE.update(state)
        WATCHDOG_STOP_EVENT.wait(WATCHDOG_POLL_INTERVAL_SECONDS)

# Spawn watchdog thread immediately as a daemon
watchdog_daemon = threading.Thread(target=win32_autocad_monitor_thread, daemon=True)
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
    res_list = []

    try:
        with autocad_document() as doc:
            if style_type in ("blocks", "block"):
                res_list = [b.Name for b in doc.Blocks if not str(b.Name).startswith('*')]
            elif style_type in ("mleaders", "mleader", "mleader_styles", "mleaderstyles"):
                dictionary = doc.Dictionaries.Item("ACAD_MLEADERSTYLE")
                res_list = [dictionary.Item(i).Name for i in range(dictionary.Count)]
            elif style_type in ("dims", "dim", "dim_styles", "dimstyles"):
                res_list = [ds.Name for ds in doc.DimStyles if not str(ds.Name).startswith('*')]
            elif style_type in ("layers", "layer"):
                res_list = [lyr.Name for lyr in doc.Layers]
            else:
                res_list = [ts.Name for ts in doc.TextStyles if not str(ts.Name).startswith('*')]
    except Exception as err:
        return api_error(f"Lecture des styles AutoCAD impossible : {err}")

    return jsonify(sorted(set(str(name) for name in res_list)))

# Real-time AutoCAD Polyline Tracking State
LAST_SELECTED_POLYLINE_HANDLE = None
LAST_SELECTED_POLYLINE_COORDINATES = []

@app.route('/api/select_polyline', methods=['GET', 'POST'])
def api_select_polyline():
    global LAST_SELECTED_POLYLINE_HANDLE, LAST_SELECTED_POLYLINE_COORDINATES
    coords = []
    is_closed = False

    try:
        with autocad_document() as doc:
            entity, _picked = doc.Utility.GetEntity(None, "\n[KJL Pro] Selectionnez une Polyline: ")
            obj_name = str(getattr(entity, "ObjectName", ""))

            if "Polyline" not in obj_name:
                return jsonify({
                    "coords": [], "isClosed": False,
                    "error": "L'entité sélectionnée n'est pas une polyligne."
                })

            is_closed = bool(entity.Closed)
            raw_coords = entity.Coordinates
            LAST_SELECTED_POLYLINE_HANDLE = str(entity.Handle)
            LAST_SELECTED_POLYLINE_COORDINATES = list(raw_coords)

            is_3d = "3d" in obj_name.lower()
            step = 3 if is_3d else 2
            points = []
            for i in range(0, len(raw_coords), step):
                points.append((
                    float(raw_coords[i]),
                    float(raw_coords[i + 1]),
                    float(raw_coords[i + 2]) if is_3d else 0.0,
                ))

            total = 0.0
            for j, point in enumerate(points):
                if j > 0:
                    dx = point[0] - points[j - 1][0]
                    dy = point[1] - points[j - 1][1]
                    dz = point[2] - points[j - 1][2]
                    total += math.sqrt(dx * dx + dy * dy + dz * dz)
                coords.append({
                    "id": j + 1, "x": point[0], "y": point[1], "z": point[2], "dist": total
                })
    except Exception as err:
        return api_error(f"Sélection de polyligne impossible : {err}")

    if not coords:
        return jsonify({
            "coords": [], "isClosed": False,
            "error": "Aucune polyligne valide n'a été sélectionnée."
        })
    return jsonify({"coords": coords, "isClosed": is_closed})

@app.route('/api/check_polyline_modified', methods=['GET', 'POST'])
def api_check_polyline_modified():
    global LAST_SELECTED_POLYLINE_HANDLE, LAST_SELECTED_POLYLINE_COORDINATES
    if not LAST_SELECTED_POLYLINE_HANDLE:
        return api_error("Aucune polyligne suivie par le bridge.", 400)

    try:
        with autocad_document() as doc:
            entity = doc.HandleToObject(LAST_SELECTED_POLYLINE_HANDLE)
            current = list(entity.Coordinates)
    except Exception as err:
        return api_error(f"Vérification de polyligne impossible : {err}")

    if len(current) != len(LAST_SELECTED_POLYLINE_COORDINATES):
        return jsonify(True)
    for actual, previous in zip(current, LAST_SELECTED_POLYLINE_COORDINATES):
        if abs(float(actual) - float(previous)) > 0.0001:
            return jsonify(True)
    return jsonify(False)


def _matches_entity_type(object_name, entity_type):
    name = str(object_name).lower()
    if entity_type == "blocks":
        return "blockreference" in name
    if entity_type == "texts":
        return "acdbtext" in name or "mtext" in name
    if entity_type == "mleaders":
        return "mleader" in name
    if entity_type == "dims":
        return "dimension" in name
    return False


@app.route('/api/check_objects', methods=['GET', 'POST'])
def api_check_objects():
    counts = {"blocks": 0, "texts": 0, "mleaders": 0, "dims": 0}
    try:
        with autocad_document() as doc:
            for entity in doc.ModelSpace:
                name = str(getattr(entity, "ObjectName", ""))
                for key in counts:
                    if _matches_entity_type(name, key):
                        counts[key] += 1
    except Exception as err:
        return api_error(f"Comptage des objets AutoCAD impossible : {err}")
    return jsonify(counts)


@app.route('/api/delete_objects', methods=['GET', 'POST'])
def api_delete_objects():
    req_data = request.json or {}
    entity_type = str(req_data.get("type") or "").strip().lower()
    if entity_type not in ("blocks", "texts", "mleaders", "dims"):
        return api_error("Type d'entité inconnu.", 400)

    handles = []
    try:
        with autocad_document() as doc:
            for space in (doc.ModelSpace, doc.PaperSpace):
                for entity in space:
                    if _matches_entity_type(getattr(entity, "ObjectName", ""), entity_type):
                        handles.append(str(entity.Handle))
            for handle in handles:
                doc.HandleToObject(handle).Delete()
    except Exception as err:
        return api_error(f"Suppression des entités impossible : {err}")

    return jsonify({"success": True, "deleted": len(handles)})

@app.route('/api/get_asset_geometry', methods=['GET', 'POST'])
def api_get_asset_geometry():
    """ Extracts real geometry from the library DWG/DXF via AutoCAD COM. """
    req_data = request.json or {}
    asset_id = str(req_data.get("assetId", ""))
    record = next((r for r in library_asset_records()
                   if r["id"] == asset_id or r["path"] == asset_id or r["name"] == asset_id), None)
    if not record:
        return api_error("Asset CAO introuvable dans la bibliothèque.", 404)

    full_path = os.path.join(BASE_DIR, "library_source", record["path"])
    points = []
    edges = []
    states = set()

    def add_point(x, y, z):
        if len(points) >= 400:
            return None
        points.append({"x": float(x), "y": float(y), "z": float(z)})
        return len(points) - 1

    try:
        with autocad_document() as active_doc:
            opened = active_doc.Application.Documents.Open(full_path, True)
            try:
                for entity in opened.ModelSpace:
                    object_name = str(getattr(entity, "ObjectName", ""))
                    if "Polyline" in object_name:
                        raw = list(entity.Coordinates)
                        step = 3 if "3d" in object_name.lower() else 2
                        indices = []
                        for i in range(0, len(raw), step):
                            idx = add_point(raw[i], raw[i + 1], raw[i + 2] if step == 3 else 0.0)
                            if idx is not None:
                                indices.append(idx)
                        edges.extend([indices[i], indices[i + 1]] for i in range(len(indices) - 1))
                        if bool(getattr(entity, "Closed", False)) and len(indices) > 2:
                            edges.append([indices[-1], indices[0]])
                    elif "Line" in object_name:
                        start = entity.StartPoint
                        end = entity.EndPoint
                        a = add_point(start[0], start[1], start[2])
                        b = add_point(end[0], end[1], end[2])
                        if a is not None and b is not None:
                            edges.append([a, b])
                    elif "Circle" in object_name or "Arc" in object_name:
                        center = entity.Center
                        radius = float(entity.Radius)
                        idx = add_point(center[0], center[1], center[2])
                        for angle in range(0, 360, 45):
                            rad = math.radians(angle)
                            other = add_point(
                                center[0] + radius * math.cos(rad),
                                center[1] + radius * math.sin(rad),
                                center[2],
                            )
                            if idx is not None and other is not None:
                                edges.append([idx, other])
                    elif "BlockReference" in object_name:
                        entity = as_block_reference(entity)
                        insertion = entity.InsertionPoint
                        add_point(insertion[0], insertion[1], insertion[2])
                        states.add(str(entity.Name))
            finally:
                opened.Close(False)
                active_doc.Activate()
    except Exception as err:
        return api_error(f"Lecture géométrie AutoCAD impossible : {err}")

    if not points:
        return api_error("Aucune géométrie exploitable dans ce dessin.", 404)

    return jsonify({
        "points": points,
        "edges": edges,
        "states": sorted(states),
        "source": record["path"],
    })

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

@app.route('/api/open_file_default', methods=['GET', 'POST'])
def api_open_file_default():
    req_data = request.json or {}
    filepath = os.path.abspath(req_data.get("filepath", ""))
    if not os.path.exists(filepath):
        return jsonify({"success": False, "error": f"Fichier introuvable: {filepath}"})
        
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

    interactive = bool(req_data.get("interactive", False))
    target_coords = req_data.get("coords") or {}
    block_scale = float(req_data.get("scale", 1.0))
    block_rot = float(req_data.get("rotation", 0.0))
    filename = os.path.basename(filepath)
    block_name = os.path.splitext(filename)[0].upper()

    abs_path = os.path.abspath(filepath)
    if not os.path.exists(abs_path):
        candidate = os.path.join(BASE_DIR, "library_source", filepath)
        if os.path.exists(candidate):
            abs_path = candidate
    if not os.path.exists(abs_path):
        return api_error(f"Fichier introuvable : {filepath}", 404)

    tx = float(target_coords.get("x", 0.0))
    ty = float(target_coords.get("y", 0.0))
    tz = float(target_coords.get("z", 0.0))
    handle = ""
    strategy = ""

    try:
        with autocad_document() as doc:
            import pythoncom
            import win32com.client

            def v_pt(x, y, z=0.0):
                return win32com.client.VARIANT(
                    pythoncom.VT_ARRAY | pythoncom.VT_R8, [float(x), float(y), float(z)]
                )

            if not interactive:
                try:
                    b_test = doc.Blocks.Item(block_name)
                    _ = b_test.Name
                    insert_target = block_name
                except Exception:
                    insert_target = abs_path

                rot_rad = block_rot * math.pi / 180.0
                block_ref = doc.ModelSpace.InsertBlock(
                    v_pt(tx, ty, tz), insert_target, block_scale, block_scale, block_scale, rot_rad
                )
                handle = str(getattr(block_ref, "Handle", ""))
                strategy = "COM_ModelSpace_InsertBlock"
                cad_logger.success("COM", f"Block '{block_name}' inséré. Handle: {handle}", insert=True)
            else:
                doc.Activate()
                time.sleep(0.1)
                doc.SendCommand(f'_-INSERT "{abs_path}" ')
                strategy = "SendCommand_Interactive"
                cad_logger.info("COMMAND", f"Commande d'insertion interactive envoyée pour '{block_name}'.")

            try:
                doc.Utility.Prompt(f"\n[KJL Pro] Bloc '{block_name}' inséré via {strategy}.\n")
            except Exception:
                pass
    except Exception as err:
        cad_logger.error("COM", f"Insertion failed for '{block_name}': {err}",
                         {"filepath": filepath, "traceback": traceback.format_exc()}, insert=True)
        return api_error(f"Insertion AutoCAD impossible : {err}")

    payload = {
        "success": True,
        "error": None,
        "blockName": block_name,
        "path": filepath,
        "handle": handle,
        "strategy": strategy,
        "message": f"Bloc '{block_name}' inséré via {strategy}."
                   + ("" if handle else " Handle non disponible (commande native)."),
    }
    cad_logger.serialize("api_insert_cad_block returning response", payload)
    return jsonify(payload)

# =========================================================================
# ADDITIONAL ADVANCED CAD ENDPOINTS TO MIRROR EVERY SERVICE METHOD
# =========================================================================

@app.route('/api/insert_entities_with_handles', methods=['GET', 'POST'])
def api_insert_entities_with_handles():
    """ Creates real AutoCAD entities from submitted coordinates; no synthetic geometry. """
    req_data = request.json or {}
    cad_logger.serialize("api_insert_entities_with_handles payload", req_data)

    ent_type = str(req_data.get("type") or "").strip().lower()
    config = req_data.get("config") or {}
    coords = config.get("coords") or []
    if not coords:
        return api_error("Aucune coordonnée fournie.", 400)

    handles = []
    errors = []

    try:
        with autocad_document() as doc:
            import pythoncom
            import win32com.client

            model_space = doc.ModelSpace

            def v_pt(x, y, z=0.0):
                return win32com.client.VARIANT(
                    pythoncom.VT_ARRAY | pythoncom.VT_R8, [float(x), float(y), float(z)]
                )

            def point_of(item):
                return (float(item.get("x", 0.0)), float(item.get("y", 0.0)), float(item.get("z", 0.0)))

            if ent_type in ("blocks", "block"):
                block_name = str(config.get("blockName") or "").strip().upper()
                if not block_name:
                    return api_error("Nom de bloc manquant.", 400)
                try:
                    existing = doc.Blocks.Item(block_name)
                    _ = existing.Name
                except Exception:
                    return api_error(
                        f"Définition de bloc '{block_name}' introuvable dans le dessin actif.", 404
                    )

                scale = float(config.get("blockScale", 1.0))
                rotation = float(config.get("blockRotation", 0.0)) * math.pi / 180.0
                attr_tag = str(config.get("attrTag") or "NUM").upper()
                auto_number = bool(config.get("autoNumber", False))

                for index, item in enumerate(coords):
                    try:
                        reference = model_space.InsertBlock(
                            v_pt(*point_of(item)), block_name, scale, scale, scale, rotation
                        )
                        handles.append(str(reference.Handle))
                        if auto_number and getattr(reference, "HasAttributes", False):
                            for attribute in reference.GetAttributes():
                                if str(attribute.TagString).upper() == attr_tag:
                                    attribute.TextString = str(index + 1)
                                    attribute.Update()
                                    break
                    except Exception as err:
                        errors.append(f"bloc #{index + 1}: {err}")

            elif ent_type in ("texts", "text"):
                height = float(config.get("textHeight", 2.5))
                layer_name = str(config.get("textLayer") or "0")
                rotation = float(config.get("textRotation", 0.0)) * math.pi / 180.0
                offset_x = float(config.get("offsetX", 0.0))
                offset_y = float(config.get("offsetY", 0.0))
                template = str(config.get("textContent") or config.get("textTemplate") or "PT-{n}")

                for index, item in enumerate(coords):
                    try:
                        x, y, z = point_of(item)
                        text_obj = model_space.AddMText(
                            v_pt(x + offset_x, y + offset_y, z), 0.0,
                            template.replace("{n}", str(index + 1)),
                        )
                        try:
                            text_obj.Height = height
                        except Exception:
                            pass
                        try:
                            text_obj.Layer = layer_name
                        except Exception:
                            pass
                        try:
                            text_obj.Rotation = rotation
                        except Exception:
                            pass
                        handles.append(str(text_obj.Handle))
                    except Exception as err:
                        errors.append(f"texte #{index + 1}: {err}")

            elif ent_type in ("mleaders", "mleader"):
                scale = float(config.get("mleaderScale", 2.5))
                layer_name = str(config.get("mleaderLayer") or "0")
                style_name = str(config.get("selectedMLeaderStyle") or config.get("mleaderStyle") or "")
                template = str(config.get("textContent") or config.get("textTemplate") or "PT-{n}")
                supplied_ends = config.get("leaderEnds") or []

                for index, item in enumerate(coords):
                    try:
                        start = point_of(item)
                        if index < len(supplied_ends):
                            end = point_of(supplied_ends[index])
                        elif index + 1 < len(coords):
                            end = point_of(coords[index + 1])
                        elif index > 0:
                            end = point_of(coords[index - 1])
                        else:
                            raise ValueError("Point d'ancrage du leader non défini.")

                        leader = model_space.AddMLeader(
                            win32com.client.VARIANT(
                                pythoncom.VT_ARRAY | pythoncom.VT_R8,
                                [start[0], start[1], start[2], end[0], end[1], end[2]],
                            ),
                            0,
                        )
                        leader.TextString = template.replace("{n}", str(index + 1))
                        if style_name and style_name.lower() != "standard":
                            leader.StyleName = style_name
                        try:
                            leader.Layer = layer_name
                        except Exception:
                            pass
                        try:
                            leader.ScaleFactor = scale
                        except Exception:
                            pass
                        handles.append(str(leader.Handle))
                    except Exception as err:
                        errors.append(f"leader #{index + 1}: {err}")

            elif ent_type in ("dims", "dim"):
                offset = float(config.get("dimOffset", 2.0))
                style_name = str(config.get("selectedDimStyle") or "Standard")

                for index in range(len(coords) - 1):
                    try:
                        first = point_of(coords[index])
                        second = point_of(coords[index + 1])
                        dx = second[0] - first[0]
                        dy = second[1] - first[1]
                        length = math.sqrt(dx * dx + dy * dy)
                        if length <= 0.001:
                            raise ValueError("Segments de cotation de longueur nulle.")
                        text_x = (first[0] + second[0]) / 2.0 - (dy / length) * offset
                        text_y = (first[1] + second[1]) / 2.0 + (dx / length) * offset
                        dimension = model_space.AddDimAligned(
                            v_pt(*first), v_pt(*second), v_pt(text_x, text_y, first[2])
                        )
                        try:
                            dimension.StyleName = style_name
                        except Exception:
                            pass
                        handles.append(str(dimension.Handle))
                    except Exception as err:
                        errors.append(f"cotation #{index + 1}: {err}")
            else:
                return api_error(f"Type d'entité non pris en charge : {ent_type}", 400)

    except Exception as err:
        cad_logger.error("COM", f"Fatal error during '{ent_type}' insertion: {err}",
                         {"traceback": traceback.format_exc()}, insert=True)
        return api_error(f"Insertion AutoCAD impossible : {err}")

    if errors:
        payload = {
            "success": False,
            "error": "; ".join(errors),
            "handles": handles,
            "count": len(handles),
            "strategy": "COM",
        }
    else:
        payload = {
            "success": len(handles) > 0,
            "error": None if handles else "Aucune entité créée.",
            "handles": handles,
            "count": len(handles),
            "strategy": "COM",
        }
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
    handles = req_data.get("handles") or []
    params = req_data.get("params") or {}
    if not handles:
        return api_error("Aucun handle à mettre à jour.", 400)

    updated = []
    failed = []
    try:
        with autocad_document() as doc:
            for handle in handles:
                try:
                    obj = doc.HandleToObject(str(handle))
                    obj_name = str(getattr(obj, "ObjectName", ""))

                    if "BlockReference" in obj_name:
                        obj = as_block_reference(obj)
                        scale = float(params.get("blockScale", 1.0))
                        obj.XScaleFactor = scale
                        obj.YScaleFactor = scale
                        obj.ZScaleFactor = scale
                        obj.Rotation = float(params.get("blockRotation", 0.0)) * math.pi / 180.0
                    elif "MText" in obj_name:
                        obj.Height = float(params.get("textHeight", 2.5))
                        obj.Rotation = float(params.get("textRotation", 0.0)) * math.pi / 180.0
                    elif "MLeader" in obj_name:
                        obj.ScaleFactor = float(params.get("mleaderScale", 2.5))

                    obj.Update()
                    updated.append(str(handle))
                except Exception as err:
                    failed.append({"handle": str(handle), "error": str(err)})
            doc.Regen(1)
    except Exception as err:
        return api_error(f"Mise à jour AutoCAD impossible : {err}")

    return jsonify({
        "success": len(failed) == 0,
        "error": None if not failed else f"{len(failed)} entité(s) non mise(s) à jour.",
        "updated": updated,
        "failed": failed,
    })

@app.route('/api/run_version_audit', methods=['GET', 'POST'])
def api_run_version_audit():
    """ Compares real drawing block attributes with the library file hash. """
    records = library_asset_records()
    by_name = {record["name"].upper(): record for record in records}

    try:
        with autocad_document() as doc:
            counts = {}
            versions = {}
            for entity in doc.ModelSpace:
                entity = as_block_reference(entity)
                if "BlockReference" not in str(getattr(entity, "ObjectName", "")):
                    continue
                name = str(getattr(entity, "EffectiveName", getattr(entity, "Name", ""))).upper()
                if not name:
                    continue
                counts[name] = counts.get(name, 0) + 1
                if name not in versions and getattr(entity, "HasAttributes", False):
                    for attribute in entity.GetAttributes():
                        if str(attribute.TagString).upper() == "VERSION":
                            versions[name] = str(attribute.TextString)
                            break
    except Exception as err:
        return api_error(f"Audit des blocs impossible : {err}")

    result = []
    for name, count in sorted(counts.items()):
        record = by_name.get(name)
        library_version = ""
        if record:
            library_path = os.path.join(BASE_DIR, "library_source", record["path"])
            library_version = get_file_md5(library_path)[:12]
        result.append({
            "id": record["id"] if record else name,
            "name": name,
            "current_version": versions.get(name, ""),
            "library_version": library_version,
            "count": count,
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
    replaced = 0

    try:
        with autocad_document() as doc:
            import pythoncom
            import win32com.client

            def v_pt(x, y, z=0.0):
                return win32com.client.VARIANT(
                    pythoncom.VT_ARRAY | pythoncom.VT_R8, [float(x), float(y), float(z)]
                )

            old_handles = []
            placements = []
            for entity in doc.ModelSpace:
                entity = as_block_reference(entity)
                if "BlockReference" not in str(getattr(entity, "ObjectName", "")):
                    continue
                entity_name = str(getattr(entity, "EffectiveName", getattr(entity, "Name", ""))).upper()
                if entity_name != record["name"].upper():
                    continue
                insertion = entity.InsertionPoint
                old_handles.append(str(entity.Handle))
                placements.append((
                    float(insertion[0]), float(insertion[1]), float(insertion[2]),
                    float(entity.XScaleFactor), float(entity.YScaleFactor),
                    float(entity.ZScaleFactor), float(entity.Rotation),
                ))

            if not old_handles:
                return api_error("Aucune occurrence de ce bloc dans le dessin actif.", 404)

            for x, y, z, sx, sy, sz, rotation in placements:
                doc.ModelSpace.InsertBlock(v_pt(x, y, z), source_path, sx, sy, sz, rotation)
            for handle in old_handles:
                doc.HandleToObject(handle).Delete()
            doc.Regen(1)
            replaced = len(old_handles)
    except Exception as err:
        return api_error(f"Mise à jour du bloc impossible : {err}")

    return jsonify({"success": True, "replaced": replaced})


@app.route('/api/merge_assets', methods=['GET', 'POST'])
def api_merge_assets():
    return api_error("La fusion d'assets n'est pas implémentée dans ce bridge.", 501)

@app.route('/api/scan_status', methods=['GET', 'POST'])
def api_scan_status():
    """ Progress of the running block scan (no COM access, always responsive). """
    return jsonify(scan_status_payload())


@app.route('/api/scan_blocks', methods=['GET', 'POST'])
def api_scan_blocks():
    """
    Counts real INSERT references using AutoCAD's native selection filter.

    Concurrent scans are rejected explicitly (409) instead of starting another
    very slow COM traversal or returning stale data as if it were fresh.
    Progress is published on /api/scan_status while the scan runs.
    """
    if not SCAN_LOCK.acquire(blocking=False):
        return api_error(
            "Un scan de blocs est déjà en cours dans AutoCAD. Réessayez dans quelques instants.",
            409,
        )

    try:
        import pythoncom
        import win32com.client

        with STATE_LOCK:
            SCAN_STATE.update({
                "running": True,
                "processed": 0,
                "total": 0,
                "started_at": time.time(),
                "last_error": None,
            })

        with autocad_document() as doc:
            ref_counts = {}
            block_types = {}
            ss_name = "KJL_BlockScan"
            try:
                doc.SelectionSets.Item(ss_name).Delete()
            except Exception:
                pass
            selection = doc.SelectionSets.Add(ss_name)
            try:
                filter_type = win32com.client.VARIANT(
                    pythoncom.VT_ARRAY | pythoncom.VT_I2, [0]
                )
                filter_data = win32com.client.VARIANT(
                    pythoncom.VT_ARRAY | pythoncom.VT_VARIANT, ["INSERT"]
                )
                selection.Select(5, None, None, filter_type, filter_data)
                total = int(selection.Count)
                with STATE_LOCK:
                    SCAN_STATE["total"] = total

                for i in range(total):
                    entity = as_block_reference(selection.Item(i))
                    raw_name = str(getattr(entity, "Name", "") or "")
                    name = str(
                        getattr(entity, "EffectiveName", "") or raw_name
                    )
                    if name and not name.startswith('*'):
                        ref_counts[name] = ref_counts.get(name, 0) + 1
                        # Anonymous *Uxxxxx references are dynamic blocks.
                        dynamic = raw_name.startswith("*U")
                        if dynamic or name not in block_types:
                            block_types[name] = dynamic
                    if (i + 1) % 100 == 0 or i + 1 == total:
                        with STATE_LOCK:
                            SCAN_STATE["processed"] = i + 1
            finally:
                try:
                    selection.Delete()
                except Exception:
                    pass

        blocks = [
            {
                "name": name,
                "count": count,
                "type": "Dynamic" if block_types.get(name, False) else "Static",
            }
            for name, count in sorted(ref_counts.items())
        ]
        with STATE_LOCK:
            SCAN_STATE["last_result"] = blocks
            WATCHDOG_STATE["last_scanned_blocks"] = list(blocks)
        return jsonify(blocks)
    except Exception as err:
        message = f"Comptage des blocs impossible : {err}"
        with STATE_LOCK:
            SCAN_STATE["last_error"] = message
        return api_error(message)
    finally:
        with STATE_LOCK:
            SCAN_STATE["running"] = False
        SCAN_LOCK.release()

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
    blocks = []
    try:
        with autocad_document() as doc:
            ref_counts = {}
            selection_sets = []
            for getter in (lambda: doc.ActiveSelectionSet, lambda: doc.PickfirstSelectionSet):
                try:
                    selection = getter()
                    if selection and selection.Count > 0:
                        selection_sets.append(selection)
                except Exception:
                    continue

            for selection in selection_sets:
                for index in range(selection.Count):
                    entity = as_block_reference(selection.Item(index))
                    if "BlockReference" not in str(getattr(entity, "ObjectName", "")):
                        continue
                    name = str(getattr(entity, "EffectiveName", getattr(entity, "Name", "")))
                    if name:
                        ref_counts[name] = ref_counts.get(name, 0) + 1

            if not ref_counts:
                return api_error("Aucun bloc sélectionné dans AutoCAD.", 404)

            for name, count in sorted(ref_counts.items()):
                block_type = "Static"
                try:
                    block_def = doc.Blocks.Item(name)
                    if getattr(block_def, "IsDynamicBlock", False):
                        block_type = "Dynamic"
                except Exception:
                    pass
                blocks.append({"name": name, "count": count, "type": block_type})
    except Exception as err:
        return api_error(f"Comptage de la sélection impossible : {err}")
    return jsonify(blocks)

@app.route('/api/create_cad_table', methods=['GET', 'POST'])
def api_create_cad_table():
    req_data = request.json or {}
    counts_data = req_data.get("data", [])
    settings = req_data.get("settings", {})
    
    title = settings.get("title", "Rapport de Comptage de Blocs")
    header_name = settings.get("headerName", "Nom du Bloc")
    header_count = settings.get("headerCount", "Quantité")
    header_type = settings.get("headerType", "Type")
    
    try:
        with autocad_document() as doc:
            import array
            model_space = doc.ModelSpace
            num_rows = 2 + len(counts_data)

            try:
                center = doc.ActiveViewport.Center
                insertion = array.array('d', [float(center[0]), float(center[1]), 0.0])
            except Exception:
                insertion = array.array('d', [0.0, 0.0, 0.0])

            table = model_space.AddTable(insertion, num_rows, 3, 10.0, 40.0)
            table.SetText(0, 0, str(title))
            table.SetText(1, 0, str(header_name))
            table.SetText(1, 1, str(header_count))
            table.SetText(1, 2, str(header_type))
            for index, item in enumerate(counts_data):
                row = index + 2
                table.SetText(row, 0, str(item.get('name', '')))
                table.SetText(row, 1, str(item.get('count', '0')))
                table.SetText(row, 2, str(item.get('type', 'Static')))
            table.Update()
    except Exception as err:
        return api_error(f"Création de table AutoCAD impossible : {err}")

    return jsonify({"success": True, "error": None})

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
    layers = []
    try:
        with autocad_document() as doc:
            for layer in doc.Layers:
                layers.append({
                    'name': str(layer.Name),
                    'color': str(layer.Color),
                    'linetype': str(getattr(layer, 'Linetype', 'Continuous')),
                    'lineweight': "Default",
                    'isPlottable': bool(getattr(layer, 'Plottable', True)),
                    'isFrozen': bool(layer.Freeze),
                    'isLocked': bool(layer.Lock),
                    'visible': bool(layer.LayerOn),
                })
        with STATE_LOCK:
            WATCHDOG_STATE["last_fetched_layers"] = list(layers)
    except Exception as err:
        return api_error(f"Lecture des calques impossible : {err}")
    return jsonify(layers)


@app.route('/api/get_linetypes', methods=['GET', 'POST'])
def api_get_linetypes():
    try:
        with autocad_document() as doc:
            linetypes = [str(lt.Name) for lt in doc.Linetypes]
    except Exception as err:
        return api_error(f"Lecture des types de ligne impossible : {err}")
    return jsonify(linetypes)


@app.route('/api/apply_layers', methods=['GET', 'POST'])
def api_apply_layers():
    req_data = request.json or {}
    layers_data = req_data.get("layers") or []
    if not layers_data:
        return api_error("Aucun calque fourni.", 400)

    applied = []
    try:
        with autocad_document() as doc:
            for lay_def in layers_data:
                name = lay_def.get("name")
                if not name:
                    continue
                layer = doc.Layers.Add(str(name))
                if "color" in lay_def:
                    layer.Color = int(lay_def["color"])
                if "linetype" in lay_def:
                    layer.Linetype = str(lay_def["linetype"])
                if "isFrozen" in lay_def:
                    layer.Freeze = bool(lay_def["isFrozen"])
                if "isLocked" in lay_def:
                    layer.Lock = bool(lay_def["isLocked"])
                if "visible" in lay_def:
                    layer.LayerOn = bool(lay_def["visible"])
                applied.append(str(name))
    except Exception as err:
        return api_error(f"Application des calques impossible : {err}")
    return jsonify({"success": True, "applied": applied})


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
    """ Progress of the block-definition scan (no COM access). """
    return jsonify(definition_scan_status_payload())


def run_block_definition_scan():
    try:
        with autocad_document() as doc:
            ref_counts = {}
            with insert_selection(doc, "KJL_DefinitionScan") as selection:
                total_refs = int(selection.Count)
                with STATE_LOCK:
                    DEFS_SCAN_STATE["total"] = total_refs
                for i in range(total_refs):
                    entity = as_block_reference(selection.Item(i))
                    name, _ = insert_name(entity)
                    if name and not name.startswith('*'):
                        ref_counts[name] = ref_counts.get(name, 0) + 1
                    if (i + 1) % 100 == 0 or i + 1 == total_refs:
                        with STATE_LOCK:
                            DEFS_SCAN_STATE["processed"] = i + 1

            blocks = []
            total_defs = int(doc.Blocks.Count)
            with STATE_LOCK:
                DEFS_SCAN_STATE.update({
                    "phase": "définitions",
                    "processed": 0,
                    "total": total_defs,
                })
            for i, block_def in enumerate(doc.Blocks):
                name = str(block_def.Name)
                if not name.startswith('*'):
                    is_xref = bool(getattr(block_def, "IsXRef", False))
                    blocks.append({
                        'name': name,
                        'type': 'Dynamic' if getattr(block_def, "IsDynamicBlock", False) else 'Static',
                        'count': ref_counts.get(name, 0),
                        'isUsed': ref_counts.get(name, 0) > 0,
                        'isXRef': is_xref,
                        'path': str(getattr(block_def, "PathName", "")) if is_xref else 'Internal',
                    })
                if (i + 1) % 500 == 0 or i + 1 == total_defs:
                    with STATE_LOCK:
                        DEFS_SCAN_STATE["processed"] = i + 1

        with STATE_LOCK:
            WATCHDOG_STATE["last_scanned_blocks"] = list(blocks)
            DEFS_SCAN_STATE["last_result"] = blocks
            DEFS_SCAN_STATE["last_error"] = None
    except Exception as err:
        message = f"Analyse des définitions de blocs impossible : {err}"
        with STATE_LOCK:
            DEFS_SCAN_STATE["last_error"] = message
    finally:
        with STATE_LOCK:
            DEFS_SCAN_STATE["running"] = False
            DEFS_SCAN_STATE["phase"] = ""
        DEFS_SCAN_LOCK.release()


@app.route('/api/scan_definitions_result', methods=['GET', 'POST'])
def api_scan_definitions_result():
    with STATE_LOCK:
        running = DEFS_SCAN_STATE["running"]
        result = DEFS_SCAN_STATE["last_result"]
        error = DEFS_SCAN_STATE["last_error"]
    if running:
        return api_error("Le scan des définitions est toujours en cours.", 409)
    if error:
        return api_error(error, 500)
    if result is None:
        return api_error("Aucun résultat de scan n'est disponible.", 404)
    return jsonify({"blocks": result})


@app.route('/api/scan_block_definitions', methods=['GET', 'POST'])
def api_scan_block_definitions():
    """Starts a single background scan; concurrent callers join its status."""
    if not DEFS_SCAN_LOCK.acquire(blocking=False):
        return jsonify({"success": True, "running": True, "joined": True}), 202

    with STATE_LOCK:
        DEFS_SCAN_STATE.update({
            "running": True,
            "phase": "connexion",
            "processed": 0,
            "total": 0,
            "started_at": time.time(),
            "last_error": None,
            "last_result": None,
        })

    worker = threading.Thread(
        target=run_block_definition_scan,
        name="autocad-block-definition-scan",
        daemon=True,
    )
    try:
        worker.start()
    except Exception as err:
        message = f"Démarrage du scan des définitions impossible : {err}"
        with STATE_LOCK:
            DEFS_SCAN_STATE.update({
                "running": False,
                "phase": "",
                "last_error": message,
            })
        DEFS_SCAN_LOCK.release()
        return api_error(message, 500)
    return jsonify({"success": True, "running": True, "started": True}), 202


def unused_block_names(doc):
    """ Real unused, non-anonymous, non-XRef block definitions in the active drawing. """
    used = set()
    with insert_selection(doc, "KJL_UnusedScan") as selection:
        for i in range(int(selection.Count)):
            name, _ = insert_name(as_block_reference(selection.Item(i)))
            if name and not name.startswith('*'):
                used.add(name)

    unused = []
    for block_def in doc.Blocks:
        name = str(block_def.Name)
        if name.startswith('*') or bool(getattr(block_def, "IsXRef", False)):
            continue
        if name not in used:
            unused.append(name)
    return unused


@app.route('/api/preview_purge_blocks', methods=['GET', 'POST'])
def api_preview_purge_blocks():
    """ Read-only audit: exactly which definitions AutoCAD could purge. """
    try:
        with autocad_document() as doc:
            names = unused_block_names(doc)
        return jsonify({"success": True, "names": names, "count": len(names)})
    except Exception as err:
        return api_error(f"Audit des blocs inutilisés impossible : {err}")


@app.route('/api/purge_unused_blocks', methods=['GET', 'POST'])
def api_purge_unused_blocks():
    """
    Purges either an explicit selection or all unused definitions.

    Never purges anonymous/dynamic tables or XRefs, and verifies each target
    afterwards instead of trusting the -PURGE command output.
    """
    req_data = request.json or {}
    requested = req_data.get("names")
    if requested is not None and not isinstance(requested, list):
        return api_error("La liste des blocs à purger doit être un tableau.", 400)

    try:
        with autocad_document() as doc:
            unused = set(unused_block_names(doc))
            if requested is None:
                targets = sorted(unused)
            else:
                targets = [str(name).strip() for name in requested if str(name).strip()]
                invalid = [name for name in targets if name not in unused]
                if invalid:
                    return api_error(
                        "Blocs non purgeables (utilisés, anonymes ou absents) : "
                        + ", ".join(invalid[:20]),
                        400,
                    )

            if not targets:
                return jsonify({
                    "success": True, "purgedCount": 0, "purged": [], "error": None
                })

            for name in targets:
                doc.SendCommand(f'-PURGE B "{name}" N\n')
            time.sleep(0.3)
            doc.Regen(1)

            remaining = {str(block.Name) for block in doc.Blocks}
            purged = [name for name in targets if name not in remaining]
            failed = [name for name in targets if name in remaining]
        return jsonify({
            "success": not failed,
            "purgedCount": len(purged),
            "purged": purged,
            "error": ("Purge non effectuée : " + ", ".join(failed)) if failed else None,
        })
    except Exception as err:
        return api_error(f"Purge des blocs impossible : {err}")


@app.route('/api/rename_block', methods=['GET', 'POST'])
def api_rename_block():
    req_data = request.json or {}
    old_name = str(req_data.get("oldName") or "").strip()
    new_name = str(req_data.get("newName") or "").strip()
    if not old_name or not new_name:
        return api_error("Noms de bloc manquants.", 400)
    try:
        with autocad_document() as doc:
            block = doc.Blocks.Item(old_name)
            block.Name = new_name
    except Exception as err:
        return api_error(f"Renommage du bloc impossible : {err}")
    return jsonify({"success": True})


@app.route('/api/batch_rename_blocks', methods=['GET', 'POST'])
def api_batch_rename_blocks():
    """
    Transactional batch rename with dry-run, collision checks and rollback.

    Chained renames (A->B while B->C) are rejected rather than executed in an
    ambiguous order; the UI must show a clean, predictable preview.
    """
    req_data = request.json or {}
    items = req_data.get("items") or []
    dry_run = bool(req_data.get("dryRun", False))
    if not isinstance(items, list) or not items:
        return api_error("Aucun renommage à appliquer.", 400)

    pairs = []
    for item in items:
        try:
            old_name = str(item.get("oldName") or "").strip()
            new_name = str(item.get("newName") or "").strip()
        except AttributeError:
            return api_error("Format d'élément de renommage invalide.", 400)
        if not old_name or not new_name:
            return api_error("Noms de bloc manquants.", 400)
        pairs.append((old_name, new_name))

    try:
        with autocad_document() as doc:
            existing = {str(block.Name) for block in doc.Blocks}
            sources = {old for old, new in pairs if old != new}
            missing = [old for old, _ in pairs if old not in existing]
            if missing:
                return api_error(
                    "Définitions introuvables : " + ", ".join(missing[:20]), 404
                )

            planned = []
            seen_targets = set()
            for old, new in pairs:
                if old == new:
                    continue
                if new in seen_targets:
                    return api_error(f"Nom cible dupliqué : {new}", 400)
                if new in existing and new not in sources:
                    return api_error(f"Nom de bloc déjà utilisé : {new}", 409)
                if new in sources:
                    return api_error(
                        f"Renommage en chaîne non pris en charge ({old} -> {new}).", 400
                    )
                seen_targets.add(new)
                planned.append({"oldName": old, "newName": new})

            if dry_run:
                return jsonify({
                    "success": True, "dryRun": True, "planned": planned,
                    "count": len(planned), "applied": 0,
                })

            applied = []
            doc.StartUndoMark()
            try:
                for old, new in planned:
                    doc.Blocks.Item(old).Name = new
                    applied.append((old, new))
            except Exception:
                for old, new in reversed(applied):
                    try:
                        doc.Blocks.Item(new).Name = old
                    except Exception:
                        pass
                doc.EndUndoMark()
                raise
            doc.EndUndoMark()

        return jsonify({
            "success": True, "dryRun": False, "planned": planned,
            "count": len(planned), "applied": len(applied),
        })
    except Exception as err:
        return api_error(f"Renommage par lot impossible : {err}")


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
    try:
        with autocad_document() as doc:
            doc.WBlock(output, block_name)
    except Exception as err:
        return api_error(f"Export WBlock impossible : {err}")
    return jsonify({"success": True, "path": output})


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

    exported = []
    errors = []
    try:
        with autocad_document() as doc:
            for name in block_names:
                name = str(name)
                output = _wblock_export_path(name, export_dir)
                try:
                    doc.WBlock(output, name)
                    exported.append(output)
                except Exception as err:
                    errors.append(f"{name}: {err}")
    except Exception as err:
        return api_error(f"Export WBlock impossible : {err}")
    return jsonify({
        "success": not errors, "exported": exported,
        "exportDir": export_dir,
        "error": "; ".join(errors) if errors else None,
    })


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


@app.route('/api/run_deep_purge', methods=['GET', 'POST'])
def api_run_deep_purge():
    try:
        with autocad_document() as doc:
            doc.SendCommand("-PURGE ALL * N\n")
    except Exception as err:
        return api_error(f"Purge profonde impossible : {err}")
    return jsonify({"success": True})


@app.route('/api/get_block_insertion_points', methods=['GET', 'POST'])
def api_get_block_insertion_points():
    """ Reads the real insertion point of the first reference of each block. """
    try:
        import pythoncom
        import win32com.client

        with autocad_document() as doc:
            points = {}
            ss_name = "KJL_InsertScan"
            try:
                doc.SelectionSets.Item(ss_name).Delete()
            except Exception:
                pass
            selection = doc.SelectionSets.Add(ss_name)
            try:
                # Let AutoCAD filter INSERT entities natively instead of walking
                # every model/paper-space entity through COM one by one.
                filter_type = win32com.client.VARIANT(
                    pythoncom.VT_ARRAY | pythoncom.VT_I2, [0]
                )
                filter_data = win32com.client.VARIANT(
                    pythoncom.VT_ARRAY | pythoncom.VT_VARIANT, ["INSERT"]
                )
                selection.Select(5, None, None, filter_type, filter_data)
                for i in range(int(selection.Count)):
                    entity = as_block_reference(selection.Item(i))
                    try:
                        effective, raw = insert_name(entity)
                        # Key by the same name as the definition list/inspector.
                        # Anonymous dynamic blocks (*U...) still resolve via
                        # their effective name when AutoCAD exposes one.
                        name = effective or raw
                        if name in points:
                            continue
                        insertion = entity.InsertionPoint
                        points[name] = {
                            "x": float(insertion[0]),
                            "y": float(insertion[1]),
                            "z": float(insertion[2])
                        }
                    except Exception:
                        continue
            finally:
                try:
                    selection.Delete()
                except Exception:
                    pass
            return jsonify(points)
    except Exception as err:
        return api_error(f"Lecture des points d'insertion impossible : {err}")


@app.route('/api/get_open_documents', methods=['GET', 'POST'])
def api_get_open_documents():
    """ Returns the document list captured with the watchdog's active-document state. """
    with STATE_LOCK:
        return jsonify(list(WATCHDOG_STATE.get("open_documents") or []))


@app.route('/api/activate_document', methods=['GET', 'POST'])
def api_activate_document():
    """ Activates an already-open AutoCAD document; never creates a fake one. """
    target = str(request.json.get("file", "") if request.json else "").strip()
    if not target:
        return api_error("Nom de dessin manquant.", 400)
    try:
        with autocad_document() as doc:
            acad = doc.Application
            documents = acad.Documents
            count = int(documents.Count)
            start_index = 0
            if count:
                try:
                    documents.Item(0)
                except Exception:
                    documents.Item(1)
                    start_index = 1
            for i in range(count):
                item = documents.Item(i + start_index)
                item_name = str(item.Name)
                item_path = str(getattr(item, "FullName", "") or "")
                target_matches = target == item_name or (
                    bool(item_path)
                    and os.path.normcase(os.path.normpath(target))
                    == os.path.normcase(os.path.normpath(item_path))
                )
                if not target_matches:
                    continue

                item.Activate()
                active_doc = acad.ActiveDocument
                target_is_active = False
                for _ in range(10):
                    active_name = str(active_doc.Name)
                    active_path = str(getattr(active_doc, "FullName", "") or "")
                    target_is_active = (
                        os.path.normcase(os.path.normpath(active_path))
                        == os.path.normcase(os.path.normpath(item_path))
                        if item_path
                        else active_name.casefold() == item_name.casefold()
                    )
                    if target_is_active:
                        break
                    time.sleep(0.1)
                    active_doc = acad.ActiveDocument
                if not target_is_active:
                    return api_error(
                        f"AutoCAD n'a pas confirmé l'activation de « {item_name} ».",
                        409,
                    )

                try:
                    active_layer = str(active_doc.ActiveLayer.Name)
                except Exception:
                    active_layer = ""
                try:
                    selection_count = int(active_doc.ActiveSelectionSet.Count)
                except Exception:
                    selection_count = 0
                open_documents = read_open_autocad_documents(acad, active_doc)
                with STATE_LOCK:
                    WATCHDOG_STATE.update({
                        "connected": True,
                        "active_document": active_name,
                        "document_path": active_path,
                        "active_layer": active_layer,
                        "selection_count": selection_count,
                        "open_documents": open_documents,
                        "last_healthy_heartbeat": datetime.now().strftime("%d/%m/%Y %H:%M:%S"),
                        "error_log": "",
                    })
                return jsonify({
                    "success": True,
                    "active_document": active_name,
                    "document_path": active_path,
                })
    except Exception as err:
        return api_error(f"Activation du dessin impossible : {err}")
    return api_error(f"Dessin ouvert introuvable : {target}", 404)


@app.route('/api/get_drawing_stats', methods=['GET', 'POST'])
def api_get_drawing_stats():
    """ Reads entity/block/XRef counts from the real active AutoCAD document. """
    try:
        with autocad_document() as doc:
            entities = int(doc.ModelSpace.Count)
            try:
                for i in range(int(doc.Layouts.Count)):
                    layout = doc.Layouts.Item(i)
                    if str(layout.Name).strip().lower() != 'model':
                        entities += int(layout.Block.Count)
            except Exception:
                pass

            block_count = int(doc.Blocks.Count)
            xrefs = []
            for i in range(block_count):
                block = doc.Blocks.Item(i)
                try:
                    if bool(block.IsXRef):
                        xrefs.append({
                            "name": str(block.Name),
                            "path": str(getattr(block, "XRefPath", "") or "")
                        })
                except Exception:
                    continue

            return jsonify({
                "success": True,
                "drawing": str(getattr(doc, "Name", "") or ""),
                "entities": entities,
                "blocks": block_count,
                "xrefs": xrefs
            })
    except Exception as err:
        return api_error(f"Statistiques du dessin impossibles : {err}")


@app.route('/api/fetch_mleader_styles', methods=['GET', 'POST'])
def api_fetch_mleader_styles():
    try:
        with autocad_document() as doc:
            dictionary = doc.Dictionaries.Item("ACAD_MLEADERSTYLE")
            styles = [str(dictionary.Item(i).Name) for i in range(dictionary.Count)]
    except Exception as err:
        return api_error(f"Lecture des styles MLeader impossible : {err}")
    return jsonify(sorted(set(styles)))


COORDINATE_LABELS = {}


@app.route('/api/start_coordinate_labeling', methods=['GET', 'POST'])
def api_start_coordinate_labeling():
    req_data = request.json or {}
    coords = req_data.get("coords") or []
    if not coords:
        return api_error("Aucune coordonnée pour l'étiquetage.", 400)
    COORDINATE_LABELS.clear()
    handles = []
    try:
        with autocad_document() as doc:
            import pythoncom
            import win32com.client

            def v_pt(x, y, z=0.0):
                return win32com.client.VARIANT(
                    pythoncom.VT_ARRAY | pythoncom.VT_R8, [float(x), float(y), float(z)]
                )

            for item in coords:
                x, y, z = float(item.get("x", 0.0)), float(item.get("y", 0.0)), float(item.get("z", 0.0))
                label = f"{x:.2f} / {y:.2f}"
                text = doc.ModelSpace.AddMText(v_pt(x, y, z), 0.0, label)
                handle = str(text.Handle)
                handles.append(handle)
                COORDINATE_LABELS[handle] = {"x": x, "y": y, "z": z}
    except Exception as err:
        return api_error(f"Étiquetage des coordonnées impossible : {err}")
    return jsonify({"success": True, "handles": handles})


@app.route('/api/update_label_live', methods=['GET', 'POST'])
def api_update_label_live():
    req_data = request.json or {}
    handle = str(req_data.get("handle") or "").strip()
    if not handle or handle not in COORDINATE_LABELS:
        return api_error("Étiquette suivie introuvable.", 404)
    try:
        with autocad_document() as doc:
            obj = doc.HandleToObject(handle)
            point = COORDINATE_LABELS[handle]
            obj.TextString = f"{float(point['x']):.2f} / {float(point['y']):.2f}"
            obj.Update()
    except Exception as err:
        return api_error(f"Mise à jour de l'étiquette impossible : {err}")
    return jsonify({"success": True})


# =========================================================================
# BLOCK MANAGER — REAL INSPECTOR, HIGHLIGHT, XLSX EXPORT
# =========================================================================
def json_safe(value):
    """ Converts COM variants into values Flask can serialise, without inventing data. """
    if value is None or isinstance(value, (str, int, float, bool)):
        return value
    try:
        return str(value)
    except Exception:
        return None


@app.route('/api/get_block_details', methods=['GET', 'POST'])
def api_get_block_details():
    """ Real attributes, dynamic properties and every INSERT of one definition. """
    req_data = request.json or {}
    name = str(req_data.get("name") or "").strip()
    if not name:
        return api_error("Nom de bloc manquant.", 400)
    try:
        max_instances = min(max(int(req_data.get("maxInstances") or 5000), 1), 20000)
    except Exception:
        return api_error("Limite d'instances invalide.", 400)

    try:
        with autocad_document() as doc:
            definition = None
            try:
                definition = doc.Blocks.Item(name)
            except Exception:
                # Anonymous *U references may not be addressable by Item().
                for block_def in doc.Blocks:
                    if str(block_def.Name) == name:
                        definition = block_def
                        break

            attributes = []
            properties = []
            instances = []
            matched = 0
            first_reference = None
            first_raw = ""

            with insert_selection(doc, "KJL_BlockDetails") as selection:
                for i in range(int(selection.Count)):
                    entity = as_block_reference(selection.Item(i))
                    effective, raw = insert_name(entity)
                    if name not in (effective, raw):
                        continue
                    matched += 1
                    if first_reference is None:
                        first_reference = entity
                        first_raw = raw
                    if len(instances) >= max_instances:
                        continue
                    try:
                        point = entity.InsertionPoint
                        instances.append({
                            "handle": str(getattr(entity, "Handle", "") or ""),
                            "x": float(point[0]),
                            "y": float(point[1]),
                            "z": float(point[2]),
                            "layer": str(getattr(entity, "Layer", "") or ""),
                            "scaleX": float(getattr(entity, "XScaleFactor", 1.0)),
                            "scaleY": float(getattr(entity, "YScaleFactor", 1.0)),
                            "rotation": float(getattr(entity, "Rotation", 0.0)),
                            "dynamicName": raw if raw.startswith("*U") else "",
                        })
                    except Exception:
                        continue

            if first_reference is not None:
                try:
                    for attribute in first_reference.GetAttributes():
                        attributes.append({
                            "tag": str(getattr(attribute, "TagString", "") or ""),
                            "text": str(getattr(attribute, "TextString", "") or ""),
                        })
                except Exception:
                    pass
                try:
                    for prop in first_reference.GetDynamicBlockProperties():
                        properties.append({
                            "name": str(getattr(prop, "PropertyName", "") or ""),
                            "value": json_safe(getattr(prop, "Value", None)),
                        })
                except Exception:
                    pass

            if definition is not None:
                is_dynamic = bool(getattr(definition, "IsDynamicBlock", False))
                is_xref = bool(getattr(definition, "IsXRef", False))
                path = str(getattr(definition, "PathName", "")) if is_xref else "Internal"
            else:
                # Real reference data is still authoritative when the table
                # record is anonymous and cannot be resolved by COM Item().
                if matched == 0:
                    return api_error(f"Définition de bloc introuvable : {name}", 404)
                is_dynamic = bool(properties) or first_raw.startswith("*U")
                is_xref = False
                path = "Internal"

            payload = {
                "success": True,
                "name": name,
                "type": "Dynamic" if is_dynamic else "Static",
                "isXRef": is_xref,
                "path": path,
                "instanceCount": matched,
                "attributes": attributes,
                "properties": properties,
                "instances": instances,
                "truncated": matched > len(instances),
            }

        return jsonify(payload)
    except Exception as err:
        return api_error(f"Lecture des détails du bloc impossible : {err}")


def clear_highlight_frames(doc):
    """
    Removes only highlight entities tagged as created by this tool.

    Uses AutoCAD's native layer filter instead of walking every ModelSpace
    entity: large MEP drawings can contain hundreds of thousands of entities
    and a full COM enumeration would stall the request for minutes.
    """
    import pythoncom
    import win32com.client

    ss_name = "KJL_ClearHighlights"
    try:
        doc.SelectionSets.Item(ss_name).Delete()
    except Exception as err:
        if is_com_call_rejected(err):
            raise
    selection = doc.SelectionSets.Add(ss_name)
    removed = 0
    unmanaged = 0
    errors = []
    try:
        filter_type = win32com.client.VARIANT(
            pythoncom.VT_ARRAY | pythoncom.VT_I2, [8]
        )
        filter_data = win32com.client.VARIANT(
            pythoncom.VT_ARRAY | pythoncom.VT_VARIANT, [HIGHLIGHT_LAYER]
        )
        selection.Select(5, None, None, filter_type, filter_data)
        managed_entities = []
        for i in range(int(selection.Count)):
            entity = selection.Item(i)
            try:
                xdata = entity.GetXData(HIGHLIGHT_APP_ID)
                if not xdata or len(xdata) != 2:
                    unmanaged += 1
                    continue
                type_codes, values = xdata
                is_managed = any(
                    int(code) == 1000 and str(value) == HIGHLIGHT_XDATA_MARKER
                    for code, value in zip(type_codes, values)
                )
                if is_managed:
                    managed_entities.append(entity)
                else:
                    unmanaged += 1
            except Exception as err:
                if is_com_call_rejected(err):
                    raise
                unmanaged += 1

        managed_entities.sort(
            key=lambda entity: "HATCH" not in str(getattr(entity, "ObjectName", "")).upper()
        )
        for entity in managed_entities:
            try:
                entity.Delete()
                removed += 1
            except Exception as err:
                if is_com_call_rejected(err):
                    raise
                errors.append(str(err))
    finally:
        try:
            selection.Delete()
        except Exception as err:
            if is_com_call_rejected(err):
                raise
    return {
        "removed": removed,
        "unmanaged": unmanaged,
        "errors": errors[:10],
    }


def register_highlight_xdata(doc):
    try:
        doc.RegisteredApplications.Item(HIGHLIGHT_APP_ID)
    except Exception:
        doc.RegisteredApplications.Add(HIGHLIGHT_APP_ID)


def tag_highlight_entity(entity, pythoncom, win32com):
    entity.SetXData(
        win32com.VARIANT(pythoncom.VT_ARRAY | pythoncom.VT_I2, [1001, 1000]),
        win32com.VARIANT(
            pythoncom.VT_ARRAY | pythoncom.VT_VARIANT,
            [HIGHLIGHT_APP_ID, HIGHLIGHT_XDATA_MARKER],
        ),
    )


def is_com_call_rejected(error):
    code = getattr(error, "hresult", None)
    if code in (-2147418111, 2147549185):
        return True
    try:
        if error.args and error.args[0] in (-2147418111, 2147549185):
            return True
    except (AttributeError, TypeError):
        pass
    text = str(error).casefold()
    return "rpc_e_call_rejected" in text or "-2147418111" in text or "2147549185" in text


@retry_on_com_error(max_retries=5, delay=0.5)
def create_block_highlights(
    wanted,
    max_frames,
    padding_percent,
    transparency,
    fill_hatch,
    expected_document,
):
    import pythoncom
    import win32com.client

    colors = {
        name: HIGHLIGHT_COLORS[i % len(HIGHLIGHT_COLORS)]
        for i, name in enumerate(sorted(wanted, key=str.casefold))
    }
    framed = 0
    skipped = 0
    hatch_created = 0
    hatch_skipped = 0
    truncated = False
    errors = []

    with autocad_document() as doc:
        if expected_document and str(doc.Name).casefold() != expected_document.casefold():
            return api_error(
                "Le dessin actif a changé depuis le scan. Relancez le scan avant le surlignage.",
                409,
            )

        register_highlight_xdata(doc)
        try:
            layer = doc.Layers.Item(HIGHLIGHT_LAYER)
        except Exception:
            layer = doc.Layers.Add(HIGHLIGHT_LAYER)
        layer.Plottable = False

        with insert_selection(doc, "KJL_HighlightScan") as selection:
            matching_entities = []
            for i in range(int(selection.Count)):
                entity = as_block_reference(selection.Item(i))
                name, _ = insert_name(entity)
                if name in colors:
                    matching_entities.append((entity, name))
            if not matching_entities:
                return api_error(
                    "Aucune occurrence correspondant aux types choisis n'a été trouvée dans le dessin actif.",
                    404,
                )

            previous_cleanup = clear_highlight_frames(doc)
            if previous_cleanup["errors"]:
                return api_error(
                    "Les anciennes mises en évidence n'ont pas toutes pu être effacées. "
                    "Aucune nouvelle mise en évidence n'a été créée.",
                    500,
                )

            for entity, name in matching_entities:
                if framed >= max_frames:
                    truncated = True
                    continue
                frame = None
                try:
                    bounds = entity.GetBoundingBox()
                    min_pt, max_pt = bounds[0], bounds[1]
                    min_x, min_y = float(min_pt[0]), float(min_pt[1])
                    max_x, max_y = float(max_pt[0]), float(max_pt[1])
                    if max_x <= min_x or max_y <= min_y:
                        skipped += 1
                        continue
                    pad = max(max_x - min_x, max_y - min_y) * (padding_percent / 100)
                    vertices = win32com.client.VARIANT(
                        pythoncom.VT_ARRAY | pythoncom.VT_R8,
                        [
                            min_x - pad, min_y - pad,
                            max_x + pad, min_y - pad,
                            max_x + pad, max_y + pad,
                            min_x - pad, max_y + pad,
                        ],
                    )
                    frame = doc.ModelSpace.AddLightWeightPolyline(vertices)
                    frame.Closed = True
                    frame.Layer = HIGHLIGHT_LAYER
                    frame.color = colors[name]
                    tag_highlight_entity(frame, pythoncom, win32com.client)
                except Exception as frame_error:
                    cleanup_errors = []
                    if frame is not None:
                        try:
                            frame.Delete()
                        except Exception as cleanup_error:
                            cleanup_errors.append(str(cleanup_error))
                    if cleanup_errors:
                        raise RuntimeError(
                            f"{frame_error}; nettoyage partiel impossible : "
                            + "; ".join(cleanup_errors)
                        ) from frame_error
                    if is_com_call_rejected(frame_error):
                        raise
                    skipped += 1
                    if len(errors) < 10:
                        errors.append(str(frame_error))
                    continue

                if fill_hatch:
                    hatch = None
                    try:
                        hatch = doc.ModelSpace.AddHatch(0, "SOLID", True)
                        hatch.Layer = HIGHLIGHT_LAYER
                        hatch.color = colors[name]
                        hatch.EntityTransparency = str(transparency)
                        tag_highlight_entity(hatch, pythoncom, win32com.client)
                        hatch.AppendOuterLoop(
                            win32com.client.VARIANT(
                                pythoncom.VT_ARRAY | pythoncom.VT_DISPATCH,
                                [frame],
                            )
                        )
                        hatch.Evaluate()
                        hatch_created += 1
                    except Exception as hatch_error:
                        cleanup_errors = []
                        if hatch is not None:
                            try:
                                hatch.Delete()
                            except Exception as cleanup_error:
                                cleanup_errors.append(str(cleanup_error))
                        if cleanup_errors:
                            raise RuntimeError(
                                f"{hatch_error}; hachure temporaire non supprimée : "
                                + "; ".join(cleanup_errors)
                            ) from hatch_error
                        if is_com_call_rejected(hatch_error):
                            raise
                        hatch_skipped += 1
                        if len(errors) < 10:
                            errors.append(str(hatch_error))
                framed += 1
        doc.Regen(1)

    return jsonify({
        "success": True,
        "layer": HIGHLIGHT_LAYER,
        "framed": framed,
        "colors": colors,
        "skipped": skipped,
        "hatchCreated": hatch_created,
        "hatchSkipped": hatch_skipped,
        "truncated": truncated,
        "unmanagedExisting": previous_cleanup["unmanaged"],
        "cleanupErrors": previous_cleanup["errors"],
        "errors": errors,
    })


@app.route('/api/highlight_blocks', methods=['GET', 'POST'])
def api_highlight_blocks():
    """
    Draws temporary coloured frames around instances of the selected blocks.

    No zoom, no selection change, and no other block is framed. Frames live on
    a dedicated non-plottable layer and can be removed explicitly.
    """
    req_data = request.json or {}
    names = req_data.get("names") or []
    if not isinstance(names, list) or not names:
        return api_error("Sélectionnez au moins un bloc à surligner.", 400)
    wanted = list(dict.fromkeys(
        str(name).strip() for name in names if isinstance(name, str) and name.strip()
    ))
    if not wanted:
        return api_error("Sélectionnez au moins un bloc à surligner.", 400)

    try:
        max_frames = min(max(int(req_data.get("maxFrames") or 2000), 1), 10000)
    except Exception:
        return api_error("Limite de cadres invalide.", 400)
    try:
        padding_percent = float(req_data.get("paddingPercent", 5))
        transparency = int(req_data.get("transparency", 65))
    except (TypeError, ValueError):
        return api_error("Marge ou transparence invalide.", 400)
    if not 0 <= padding_percent <= 25:
        return api_error("La marge doit être comprise entre 0 et 25 %.", 400)
    if not 0 <= transparency <= 90:
        return api_error("La transparence doit être comprise entre 0 et 90 %.", 400)

    fill_hatch = req_data.get("fillHatch", False) is True
    expected_document = str(req_data.get("expectedDocument") or "").strip()

    try:
        return create_block_highlights(
            wanted,
            max_frames,
            padding_percent,
            transparency,
            fill_hatch,
            expected_document,
        )
    except Exception as err:
        return api_error(f"Surlignage des blocs impossible : {err}")


@app.route('/api/clear_block_highlights', methods=['GET', 'POST'])
def api_clear_block_highlights():
    req_data = request.json or {}
    expected_document = str(req_data.get("expectedDocument") or "").strip()
    try:
        with autocad_document() as doc:
            if expected_document and str(doc.Name).casefold() != expected_document.casefold():
                return api_error(
                    "Le dessin actif a changé. Aucun élément de surlignage n'a été effacé.",
                    409,
                )
            result = clear_highlight_frames(doc)
            doc.Regen(1)
        return jsonify({"success": True, **result})
    except Exception as err:
        return api_error(f"Effacement des cadres impossible : {err}")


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
    if not HAS_FLASK:
        print(" [!] Execution stopped: Flask framework was not found. Please install dependencies.")
        print("     COMMAND: pip install Flask flask-cors")
        sys.exit(1)
        
    print(" [*] Server listening on: http://127.0.0.1:5000")
    print(" [*] Connection test URL: http://127.0.0.1:5000/api/health")
    print(" [*] Watchdog Status URL : http://127.0.0.1:5000/api/watchdog")
    print("     ---------------------------------------------------------")
    print("     Vite frontend proxies /api to this server during development.")
    print("     Ready for direct Windows CAD COM execution.")
    print("     ---------------------------------------------------------")
    
    # Attempt to host using Waitress WSGI server for rock-solid stability on Windows
    try:
        from waitress import serve
        has_waitress = True
    except ImportError:
        has_waitress = False
        
    if has_waitress:
        print(" [*] Launching via production-ready Waitress WSGI Server (reloader-free)...")
        # Extra threads keep /api/watchdog and /api/scan_status responsive
        # while a long COM scan occupies one worker.
        serve(app, host="0.0.0.0", port=5000, threads=16)
    else:
        print(" [!] Waitress package is missing. Falling back to default Flask dev runner.")
        # Run server locally on standard port 5000
        app.run(host="0.0.0.0", port=5000, debug=False)

if __name__ == '__main__':
    main()
