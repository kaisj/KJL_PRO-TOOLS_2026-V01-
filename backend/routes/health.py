"""Health check and watchdog status endpoints."""
from __future__ import annotations

from flask import jsonify, request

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
    return jsonify({"success": True, "watchdog": watchdog})
