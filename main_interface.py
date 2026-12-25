"""KJL Pro Tools 2026 - Main Interface (Flask Backend + AutoCAD Bridge).

This file is now a thin entry point that uses the modular backend package.
All route handlers live in backend/routes/ as Flask blueprints.
"""
import os
import sys
import threading
import time
from datetime import datetime

# Ensure the project root is on sys.path
BASE_DIR = os.path.abspath(os.path.dirname(__file__))
if BASE_DIR not in sys.path:
    sys.path.insert(0, BASE_DIR)

from backend import create_app
from backend.state import (
    BASE_DIR,
    STATE_LOCK,
    WATCHDOG_STATE,
    _sync_watchdog_from_snapshot,
    cad_logger,
)
from cad_plugin_client import (
    CADPluginError,
    call_cad_plugin,
    discover_running_cad_instances,
    fetch_plugin_state,
    get_active_plugin_port,
    get_active_plugin_url,
    is_autocad_process_running,
    set_active_plugin_url,
)

# Watchdog tuning constants (same as original)
WATCHDOG_POLL_INTERVAL_SECONDS = 1.0
WATCHDOG_INSTANCES_REFRESH_SECONDS = 3.0
WATCHDOG_FAILURE_GRACE_SECONDS = 10.0
WATCHDOG_STOP_EVENT = threading.Event()


def print_banner():
    print("=" * 70)
    print("  KJL PRO TOOLS 2026 - MAIN INTERFACE & AUTOCAD BRIDGE")
    print("=" * 70)
    print("  * Version      : 2026.1.0 (Refactored OOP Architecture)")
    print("  * Backend      : Flask 3 + Waitress (Production Ready)")
    print("  * CAD Bridge   : In-Process .NET 8/10 Plugin (lock-free)")
    print("  * Frontend     : React 19 + Vite + Tailwind CSS")
    print("=" * 70)


def plugin_monitor_thread():
    """
    Polls the in-process .NET plugin's lock-free memory snapshot.
    Periodically discovers all live AutoCAD instances across ports 5055..5070
    and auto-switches if the active session closes while another session is open.
    """
    global WATCHDOG_STATE
    last_healthy_at = None
    last_instances_scan_at = 0.0
    last_logged_signature = None
    last_logged_at = 0.0
    known_instances: list = []

    while not WATCHDOG_STOP_EVENT.is_set():
        now_mono = time.monotonic()
        discovered_instances = None
        if now_mono - last_instances_scan_at >= WATCHDOG_INSTANCES_REFRESH_SECONDS:
            try:
                discovered_instances = discover_running_cad_instances(timeout=0.35)
                last_instances_scan_at = now_mono
            except Exception:
                discovered_instances = None
        if discovered_instances is not None:
            known_instances = discovered_instances

        # Fast-path: no acad.exe and no known bridge instance -> offline without TCP timeout.
        if not known_instances and not is_autocad_process_running():
            with STATE_LOCK:
                WATCHDOG_STATE.update({
                    "cad_connected": False,
                    "connected": False,
                    "cad_state": "offline",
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
                    "cad_instances": [],
                    "error_log": "",
                })
            WATCHDOG_STOP_EVENT.wait(WATCHDOG_POLL_INTERVAL_SECONDS)
            continue

        try:
            snap = fetch_plugin_state(timeout=2.0)
            last_healthy_at = time.monotonic()
            _sync_watchdog_from_snapshot(snap, instances=discovered_instances)
        except Exception as err:
            signature = f"{type(err).__name__}: {err}"
            now_wall = time.monotonic()
            if signature != last_logged_signature or now_wall - last_logged_at >= 30.0:
                if isinstance(err, CADPluginError):
                    print(f"[WATCHDOG] En attente du bridge AutoCAD : {err}", file=sys.stderr)
                else:
                    print(f"[WATCHDOG] fetch_plugin_state error: {signature}", file=sys.stderr)
                    import traceback
                    traceback.print_exc(file=sys.stderr)
                last_logged_signature = signature
                last_logged_at = now_wall
            within_grace = (
                last_healthy_at is not None
                and time.monotonic() - last_healthy_at < WATCHDOG_FAILURE_GRACE_SECONDS
            )
            if within_grace:
                with STATE_LOCK:
                    WATCHDOG_STATE.update({
                        "cad_connected": True,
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
                known_instances = instances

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
                        "cad_connected": False,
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


class BridgeServer:
    """OOP bootstrap for the local Flask+AutoCAD bridge server (behavior-preserving)."""

    def __init__(self, flask_app, host: str | None = None, port: int | None = None):
        self.app = flask_app
        self.host = host or os.environ.get("KJL_HOST", "127.0.0.1")
        try:
            self.port = int(port if port is not None else os.environ.get("KJL_PORT", "5000"))
        except (TypeError, ValueError):
            self.port = 5000

    def log_startup(self) -> None:
        print_banner()
        print(f" [*] Server listening on: http://{self.host}:{self.port}")
        print(f" [*] CAD Plugin Endpoint : {get_active_plugin_url()}")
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
    app = create_app()
    BridgeServer(app).serve()


if __name__ == '__main__':
    main()
