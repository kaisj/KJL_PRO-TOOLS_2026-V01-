"""Shared application state for the KJL Pro Tools backend.

This module holds the singletons and locks used across all Flask blueprints.
"""
from __future__ import annotations

import os
import threading
from datetime import datetime
from typing import Any

BASE_DIR = os.path.abspath(os.path.dirname(os.path.dirname(__file__)))

STATE_LOCK = threading.Lock()
WATCHDOG_STATE: dict[str, Any] = {
    "running": False,
    "cad_connected": False,
    "last_error": "",
    "active_document": "",
    "document_path": "",
    "poll_interval_sec": 1.0,
    "last_health_check": "",
    "last_scanned_blocks": [],
    "last_fetched_layers": [],
    "open_documents": [],
    "open_documents_error": "",
    "cad_instances": [],
}

SCAN_STATE: dict[str, Any] = {
    "running": False,
    "percent": 0,
    "phase": "idle",
    "current": 0,
    "total": 0,
    "last_scan": "",
    "last_scan_blocks_count": 0,
    "last_scan_defs_count": 0,
}

DEFS_SCAN_STATE: dict[str, Any] = {
    "running": False,
    "percent": 0,
    "phase": "idle",
    "current": 0,
    "total": 0,
    "last_scan": "",
    "last_scan_defs_count": 0,
}


def _sync_watchdog_from_snapshot(snap: dict, instances: list | None = None) -> None:
    """Updates WATCHDOG_STATE from a plugin snapshot."""
    now_str = datetime.now().strftime("%H:%M:%S")
    doc_name = str(snap.get("active_document") or snap.get("document") or "")
    doc_path = str(snap.get("document_path") or "")
    # Plugin returns "connected" not "cad_connected"
    cad_connected = bool(snap.get("cad_connected") or snap.get("connected") or False)
    cad_state = str(snap.get("cad_state") or "ready")
    open_documents = list(snap.get("open_documents") or [])
    active_layer = str(snap.get("active_layer") or "")
    selection_count = int(snap.get("selection_count") or 0)
    active_port = int(snap.get("port") or snap.get("active_plugin_port") or 0)
    active_pid = int(snap.get("process_id") or snap.get("active_pid") or 0)
    active_exe_path = str(snap.get("exe_path") or snap.get("active_exe_path") or "")
    autocad_version = str(snap.get("autocad_version") or "")

    with STATE_LOCK:
        WATCHDOG_STATE["running"] = True
        WATCHDOG_STATE["last_error"] = ""
        WATCHDOG_STATE["error_log"] = ""
        WATCHDOG_STATE["active_document"] = doc_name
        WATCHDOG_STATE["document_path"] = doc_path
        WATCHDOG_STATE["last_health_check"] = now_str
        WATCHDOG_STATE["cad_connected"] = cad_connected
        WATCHDOG_STATE["connected"] = cad_connected
        WATCHDOG_STATE["cad_state"] = cad_state
        WATCHDOG_STATE["plugin_loaded"] = True
        WATCHDOG_STATE["poll_interval_sec"] = float(snap.get("poll_interval_sec") or 1.0)
        WATCHDOG_STATE["open_documents"] = open_documents
        WATCHDOG_STATE["active_layer"] = active_layer
        WATCHDOG_STATE["selection_count"] = selection_count
        if active_port:
            WATCHDOG_STATE["active_plugin_port"] = active_port
        WATCHDOG_STATE["active_pid"] = active_pid
        WATCHDOG_STATE["active_exe_path"] = active_exe_path
        WATCHDOG_STATE["autocad_version"] = autocad_version
        if instances is not None:
            WATCHDOG_STATE["cad_instances"] = list(instances)


# Initialize singletons eagerly (same as original main_interface.py)
from cad_backend.logger import CADLogger
from cad_backend.library_store import LibraryStore
from cad_backend.bridge_service import BridgeService
from preview_cache import PreviewCacheManager

cad_logger = CADLogger(log_dir=BASE_DIR)
library_store = LibraryStore(BASE_DIR)
preview_cache = PreviewCacheManager(os.path.join(BASE_DIR, "preview_cache"))
bridge_service = BridgeService(cad_logger)
