"""Health check and watchdog status endpoints."""
from __future__ import annotations

from flask import current_app, jsonify

from backend.routes import health_bp
from backend.state import STATE_LOCK, WATCHDOG_STATE


@health_bp.route("/api/health", methods=["GET"])
def api_health():
    with STATE_LOCK:
        watchdog = dict(WATCHDOG_STATE)
    return jsonify({
        "success": True,
        "status": "ok",
        "watchdog": watchdog,
    })


@health_bp.route("/api/watchdog", methods=["GET", "POST"])
def api_watchdog():
    with STATE_LOCK:
        watchdog = dict(WATCHDOG_STATE)

    # Frontend (CadHeartbeatClient) expects top-level fields.
    connected = bool(watchdog.get("cad_connected") or watchdog.get("connected"))
    payload = {
        "success": True,
        "connected": connected,
        "cad_state": watchdog.get("cad_state", "disconnected"),
        "active_document": watchdog.get("active_document", ""),
        "document_path": watchdog.get("document_path", ""),
        "active_layer": watchdog.get("active_layer", ""),
        "selection_count": int(watchdog.get("selection_count") or 0),
        "open_documents": list(watchdog.get("open_documents") or []),
        "cad_instances": list(watchdog.get("cad_instances") or []),
        "active_plugin_port": int(watchdog.get("active_plugin_port") or 5055),
        "active_pid": int(watchdog.get("active_pid") or 0),
        "active_exe_path": watchdog.get("active_exe_path", ""),
        "autocad_version": watchdog.get("autocad_version", ""),
        "error_log": watchdog.get("error_log") or watchdog.get("last_error") or "",
        "watchdog": watchdog,  # backward compat
    }
    return jsonify(payload)


@health_bp.route("/api/client_token", methods=["GET"])
def api_client_token():
    response = jsonify({
        "success": True,
        "token": current_app.config.get("KJL_API_TOKEN", ""),
    })
    response.headers["Cache-Control"] = "no-store"
    return response
