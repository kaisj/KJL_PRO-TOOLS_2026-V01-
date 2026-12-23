"""WBLOCK export routes."""
from __future__ import annotations

from flask import jsonify, request

from backend.cad_services.errors import ServiceError
from backend.cad_services.wblock import WBlockService, wblock_export_path
from backend.helpers import api_error
from backend.routes import cad_bp

_service = WBlockService()


def _wblock_export_path(block_name, export_dir=None):
    return wblock_export_path(block_name, export_dir)


@cad_bp.route("/api/export_wblock", methods=["POST"])
def api_export_wblock():
    try:
        return jsonify(_service.export_wblock(request.json or {}))
    except ServiceError as err:
        return api_error(str(err), err.status_code)


@cad_bp.route("/api/batch_export_wblocks", methods=["POST"])
def api_batch_export_wblocks():
    try:
        return jsonify(_service.batch_export_wblocks(request.json or {}))
    except ServiceError as err:
        return api_error(str(err), err.status_code)
