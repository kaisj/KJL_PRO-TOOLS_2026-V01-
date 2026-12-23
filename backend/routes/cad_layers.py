"""Layer operation routes."""
from __future__ import annotations

from flask import jsonify, request

from backend.cad_services import LayerService, ServiceError
from backend.helpers import api_error
from backend.routes import cad_bp

_service = LayerService()


@cad_bp.route("/api/fetch_layers", methods=["POST"])
def api_fetch_layers():
    return jsonify(_service.fetch_layers())


@cad_bp.route("/api/get_linetypes", methods=["POST"])
def api_get_linetypes():
    return jsonify(_service.get_linetypes())


@cad_bp.route("/api/apply_layers", methods=["POST"])
def api_apply_layers():
    return jsonify(_service.apply_layers(request.json or {}))


def _layer_export_path():
    return _service.export_path()


@cad_bp.route("/api/export_layers_csv", methods=["POST"])
def api_export_layers_csv():
    req_data = request.json or {}
    try:
        path = _service.export_csv(req_data.get("layers") or [])
    except ServiceError as err:
        return api_error(str(err), err.status_code)
    except Exception as err:
        return api_error(f"Export des calques impossible : {err}")
    return jsonify({"success": True, "path": path})


@cad_bp.route("/api/import_layers", methods=["POST"])
def api_import_layers():
    return api_error("L'import de calques depuis un fichier n'est pas implémenté dans ce bridge.", 501)
