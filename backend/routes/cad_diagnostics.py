"""CAD logging and diagnostic routes."""
from __future__ import annotations

from flask import jsonify, request

from backend.cad_services import DiagnosticService, ServiceError
from backend.helpers import api_error
from backend.routes import cad_bp

_service = DiagnosticService()


@cad_bp.route("/api/get_cad_logs", methods=["POST"])
def api_get_cad_logs():
    req_data = request.json or {} if request.is_json else {}
    limit = int(request.args.get("limit", req_data.get("limit", 150)))
    level_filter = request.args.get("level", req_data.get("level", None))
    logs = _service.recent_logs(limit=limit, level_filter=level_filter)
    return jsonify({"success": True, "logs": logs, "total": len(logs)})


@cad_bp.route("/api/clear_cad_logs", methods=["POST"])
def api_clear_cad_logs():
    _service.clear_logs()
    return jsonify({"success": True, "message": "CAD logs cleared successfully."})


@cad_bp.route("/api/run_connection_test", methods=["POST"])
def api_run_connection_test():
    try:
        return jsonify(_service.run_connection_test())
    except ServiceError as err:
        return api_error(str(err), err.status_code)


@cad_bp.route("/api/cad_bridge_diagnostics", methods=["POST"])
def api_cad_bridge_diagnostics():
    try:
        return jsonify(_service.run_bridge_diagnostics())
    except ServiceError as err:
        return api_error(str(err), err.status_code)

