"""Label, MLeader and coordinate annotation routes."""
from __future__ import annotations

from flask import jsonify, request

from backend.cad_services import LabelService
from backend.routes import cad_bp

_service = LabelService()


@cad_bp.route("/api/fetch_mleader_styles", methods=["POST"])
def api_fetch_mleader_styles():
    return jsonify(_service.fetch_mleader_styles())


@cad_bp.route("/api/start_coordinate_labeling", methods=["POST"])
def api_start_coordinate_labeling():
    return jsonify(_service.start_coordinate_labeling(request.json or {}))


@cad_bp.route("/api/update_label_live", methods=["POST"])
def api_update_label_live():
    return jsonify(_service.update_label_live(request.json or {}))


@cad_bp.route("/api/get_block_label_set", methods=["POST"])
def api_get_block_label_set():
    return jsonify(_service.get_block_label_set(request.json or {}))


@cad_bp.route("/api/create_block_labels", methods=["POST"])
def api_create_block_labels():
    return jsonify(_service.create_block_labels(request.json or {}))


@cad_bp.route("/api/update_block_labels_live", methods=["POST"])
def api_update_block_labels_live():
    return jsonify(_service.update_block_labels_live(request.json or {}))


@cad_bp.route("/api/delete_block_label_set", methods=["POST"])
def api_delete_block_label_set():
    return jsonify(_service.delete_block_label_set(request.json or {}))
