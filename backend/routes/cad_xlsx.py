"""Native save dialogs and XLSX workbook export routes."""
from __future__ import annotations

from flask import jsonify, request, send_file

from backend.cad_services.errors import ServiceError
from backend.cad_services.xlsx_exports import XlsxExportService
from backend.helpers import api_error
from backend.routes import cad_bp

_service = XlsxExportService()


@cad_bp.route("/api/choose_save_path", methods=["POST"])
def api_choose_save_path():
    """Native Windows 'Save as' dialog. Cancellation is explicit, never a fallback."""
    try:
        return jsonify(_service.choose_save_path(request.json or {}))
    except ServiceError as err:
        return api_error(str(err), err.status_code)


@cad_bp.route("/api/choose_save_path_csv", methods=["POST"])
def api_choose_save_path_csv():
    """Native Windows 'Save as' dialog for CSV files."""
    try:
        return jsonify(_service.choose_save_path_csv(request.json or {}))
    except ServiceError as err:
        return api_error(str(err), err.status_code)


@cad_bp.route("/api/export_blocks_xlsx", methods=["POST"])
def api_export_blocks_xlsx():
    """Writes the real block inventory with X, Y, Z insertion coordinates to an explicitly chosen .xlsx file."""
    try:
        return jsonify(_service.export_blocks_xlsx(request.json or {}))
    except ServiceError as err:
        return api_error(str(err), err.status_code)


@cad_bp.route("/api/export_block_instances_xlsx", methods=["POST"])
def api_export_block_instances_xlsx():
    try:
        return jsonify(_service.export_block_instances_xlsx(request.json or {}))
    except ServiceError as err:
        return api_error(str(err), err.status_code)


@cad_bp.route("/api/export_counter_xlsx", methods=["POST"])
def api_export_counter_xlsx():
    """Builds the Block Counter workbook and returns it as a downloadable file."""
    try:
        artifact = _service.export_counter_xlsx(request.json or {})
    except ServiceError as err:
        return api_error(str(err), err.status_code)
    return send_file(
        artifact.stream,
        mimetype=artifact.mimetype,
        as_attachment=True,
        download_name=artifact.filename,
    )
