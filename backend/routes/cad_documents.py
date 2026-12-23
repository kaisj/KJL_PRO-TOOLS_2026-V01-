"""Drawing document routing and active-document endpoints."""
from __future__ import annotations

from flask import jsonify, request, send_file

from backend.cad_services import DocumentService, ServiceError
from backend.helpers import api_error
from backend.routes import cad_bp

_service = DocumentService()


@cad_bp.route("/api/read_document", methods=["POST"])
def api_read_document():
    req_data = request.json or {}
    try:
        result = _service.read_document(req_data.get("filepath", ""))
    except ServiceError as err:
        return api_error(str(err), err.status_code)
    return jsonify(result)


@cad_bp.route("/api/download_document", methods=["POST"])
def api_download_document():
    req_data = request.json or {}
    try:
        filepath = _service.download_path(req_data.get("filepath", ""))
    except ServiceError as err:
        return api_error(str(err), err.status_code)
    return send_file(filepath, as_attachment=True)


@cad_bp.route("/api/get_block_insertion_points", methods=["POST"])
def api_get_block_insertion_points():
    req_data = request.get_json(silent=True) or {}
    return jsonify(_service.block_insertion_points(req_data))


@cad_bp.route("/api/get_open_documents", methods=["POST"])
def api_get_open_documents():
    return jsonify(_service.open_documents())


@cad_bp.route("/api/activate_document", methods=["POST"])
def api_activate_document():
    req_data = request.json or {}
    try:
        result = _service.activate_document(req_data.get("file", ""), req_data.get("port"))
    except ServiceError as err:
        return api_error(str(err), err.status_code)
    return jsonify(result)


@cad_bp.route("/api/get_drawing_stats", methods=["POST"])
def api_get_drawing_stats():
    return jsonify(_service.drawing_stats())
