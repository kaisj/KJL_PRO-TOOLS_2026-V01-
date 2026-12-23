"""Measurement and block-counter export routes."""
from __future__ import annotations

from flask import jsonify, request

from backend.cad_services.errors import ServiceError
from backend.cad_services.exports import ExcelExportService
from backend.helpers import api_error
from backend.routes import cad_bp

_service = ExcelExportService()


@cad_bp.route("/api/export_to_excel", methods=["POST"])
def api_export_to_excel():
    try:
        return jsonify(_service.export_to_excel(request.json or {}))
    except ServiceError as err:
        return api_error(str(err), err.status_code)


@cad_bp.route("/api/export_counter_excel", methods=["POST"])
def api_export_counter_excel():
    try:
        return jsonify(_service.export_counter_excel(request.json or {}))
    except ServiceError as err:
        return api_error(str(err), err.status_code)
