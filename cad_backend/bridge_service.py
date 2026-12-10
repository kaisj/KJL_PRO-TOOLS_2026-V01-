"""CAD bridge / watchdog domain (OOP)."""
from __future__ import annotations

import threading
import time
from datetime import datetime

from cad_plugin_client import (
    CADPluginError,
    call_cad_plugin,
    discover_running_cad_instances,
    fetch_plugin_state,
    get_active_plugin_port,
    get_active_plugin_url,
    set_active_plugin_url,
)


class BridgeService:
    def __init__(self, logger, poll_interval: float = 1.0, grace_seconds: float = 10.0, instances_refresh: float = 3.0):
        self.logger = logger
        self.poll_interval = poll_interval
        self.grace_seconds = grace_seconds
        self.instances_refresh = instances_refresh
        self._lock = threading.Lock()
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None
        self.state: dict = {
            "connected": False,
            "cad_state": "unknown",
            "is_saving": False,
            "active_commands": [],
            "plugin_loaded": False,
            "bridge_mode": "inprocess_dotnet",
            "active_document": "",
            "document_path": "",
            "active_layer": "",
            "selection_count": 0,
            "open_documents": [],
            "cad_instances": [],
            "active_plugin_port": get_active_plugin_port(),
            "active_pid": 0,
            "active_exe_path": "",
            "autocad_version": "",
            "last_healthy_heartbeat": None,
            "error_log": "",
        }
        self.scan_state = {"running": False, "progress": 0, "last_error": None}
        self.scan_lock = threading.Lock()
        self.defs_scan_state = {"running": False, "progress": 0, "last_error": None}
        self.defs_scan_lock = threading.Lock()

    # ---- proxy ----
    def proxy(self, route: str, payload=None, method: str = "POST", timeout: float = 120.0, error_prefix: str = ""):
        try:
            return call_cad_plugin(route, payload=payload, method=method, timeout=timeout)
        except CADPluginError as err:
            msg = f"{error_prefix} : {err}" if error_prefix else str(err)
            raise CADPluginError(msg, status_code=err.status_code) from err

    # ---- watchdog state ----
    def get_watchdog_state(self) -> dict:
        with self._lock:
            return dict(self.state)

    def _sync_from_snapshot(self, snap: dict, instances: list[dict] | None = None) -> dict:
        timestamp = datetime.now().strftime("%d/%m/%Y %H:%M:%S")
        active_port = int(snap.get("port") or get_active_plugin_port())
        update = {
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
            update["cad_instances"] = instances
        with self._lock:
            self.state.update(update)
            return dict(self.state)

    # ---- monitor thread ----
    def start(self) -> None:
        if self._thread and self._thread.is_alive():
            return
        self._thread = threading.Thread(target=self._monitor_loop, daemon=True, name="kjl-watchdog")
        self._thread.start()

    def stop(self) -> None:
        self._stop.set()

    def _monitor_loop(self) -> None:
        last_healthy_at = None
        last_instances_scan_at = 0.0
        while not self._stop.is_set():
            now_mono = time.monotonic()
            discovered_instances = None
            if now_mono - last_instances_scan_at >= self.instances_refresh:
                try:
                    discovered_instances = discover_running_cad_instances(timeout=0.35)
                    last_instances_scan_at = now_mono
                except Exception:
                    discovered_instances = None
            try:
                snap = fetch_plugin_state(timeout=2.0)
                last_healthy_at = time.monotonic()
                self._sync_from_snapshot(snap, instances=discovered_instances)
            except Exception as err:
                within_grace = last_healthy_at is not None and (time.monotonic() - last_healthy_at < self.grace_seconds)
                if within_grace:
                    with self._lock:
                        self.state.update({
                            "connected": True,
                            "cad_state": "waiting",
                            "error_log": f"Pont KJL temporairement indisponible (dernier OK rǸcent) : {err}",
                        })
                else:
                    switched = False
                    try:
                        candidates = discovered_instances if discovered_instances is not None else discover_running_cad_instances(timeout=0.35)
                    except Exception:
                        candidates = []
                    for cand in candidates:
                        url = cand.get("url")
                        if not url or url == get_active_plugin_url():
                            continue
                        try:
                            snap = fetch_plugin_state(base_url=url, timeout=0.6)
                            set_active_plugin_url(url)
                            last_healthy_at = time.monotonic()
                            candidates = discover_running_cad_instances(timeout=0.35)
                            self._sync_from_snapshot(snap, instances=candidates)
                            switched = True
                            break
                        except Exception:
                            continue
                    if not switched:
                        err_text = str(err)
                        if "Aucune instance AutoCAD" in err_text or "HTTP 503" in err_text:
                            friendly = "Le pont KJL est pr��t, mais aucun dessin AutoCAD n'est ouvert pour le moment."
                        elif "WinError 10061" in err_text or "Connexion refus" in err_text:
                            friendly = "Le plugin KJL Pro Tools n'est pas chargǸ dans AutoCAD. Tapez NETLOAD puis sǸlectionnez KJLProToolsBridge.dll."
                        else:
                            friendly = f"Pont KJL injoignable : {err}"
                        with self._lock:
                            self.state.update({
                                "connected": False,
                                "cad_state": "disconnected",
                                "plugin_loaded": False,
                                "active_commands": [],
                                "active_document": "",
                                "document_path": "",
                                "active_layer": "",
                                "selection_count": 0,
                                "open_documents": [],
                                "cad_instances": candidates if candidates else [],
                                "error_log": friendly,
                            })
            self._stop.wait(self.poll_interval)
