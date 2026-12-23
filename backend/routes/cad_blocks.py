"""Block operation routes."""
from __future__ import annotations

from flask import jsonify, request

from backend.cad_services.blocks import BlockService
from backend.routes import cad_bp

_service = BlockService()


@cad_bp.route("/api/scan_blocks", methods=["POST"])
def api_scan_blocks():
    return jsonify(_service.scan_blocks(request.get_json(silent=True) or {}))


@cad_bp.route("/api/scan_block_definitions", methods=["POST"])
def api_scan_block_definitions():
    return jsonify(_service.scan_block_definitions(request.get_json(silent=True) or {}))


@cad_bp.route("/api/scan_block_xray", methods=["POST"])
def api_scan_block_xray():
    return jsonify(_service.scan_block_xray())


@cad_bp.route("/api/get_block_heatmap", methods=["POST"])
def api_get_block_heatmap():
    return jsonify(_service.get_block_heatmap())


@cad_bp.route("/api/get_block_previews", methods=["POST"])
def api_get_block_previews():
    req_data = request.json if isinstance(request.json, dict) else {}
    return jsonify(_service.get_block_previews(req_data))


@cad_bp.route("/api/get_asset_previews", methods=["POST"])
def api_get_asset_previews():
    req_data = request.json if isinstance(request.json, dict) else {}
    return jsonify(_service.get_asset_previews(req_data))


@cad_bp.route("/api/get_block_details", methods=["POST"])
def api_get_block_details():
    return jsonify(_service.get_block_details(request.json or {}))


@cad_bp.route("/api/zoom_block_instance", methods=["POST"])
def api_zoom_block_instance():
    return jsonify(_service.zoom_block_instance(request.json or {}))


@cad_bp.route("/api/update_block_instance", methods=["POST"])
def api_update_block_instance():
    return jsonify(_service.update_block_instance(request.json or {}))


@cad_bp.route("/api/update_block_instances", methods=["POST"])
def api_update_block_instances():
    return jsonify(_service.update_block_instances(request.json or {}))


@cad_bp.route("/api/renumber_block_attributes", methods=["POST"])
def api_renumber_block_attributes():
    return jsonify(_service.renumber_block_attributes(request.json or {}))


@cad_bp.route("/api/pick_renumber_polyline", methods=["POST"])
def api_pick_renumber_polyline():
    return jsonify(_service.pick_renumber_polyline(request.json or {}))


@cad_bp.route("/api/sort_instances_along_polyline", methods=["POST"])
def api_sort_instances_along_polyline():
    return jsonify(_service.sort_instances_along_polyline(request.json or {}))


@cad_bp.route("/api/realign_block_attributes", methods=["POST"])
def api_realign_block_attributes():
    return jsonify(_service.realign_block_attributes(request.json or {}))


@cad_bp.route("/api/update_dynamic_properties", methods=["POST"])
def api_update_dynamic_properties():
    return jsonify(_service.update_dynamic_properties(request.json or {}))


@cad_bp.route("/api/batch_import_block_instances", methods=["POST"])
def api_batch_import_block_instances():
    return jsonify(_service.batch_import_block_instances(request.json or {}))


@cad_bp.route("/api/color_block_instance", methods=["POST"])
def api_color_block_instance():
    return jsonify(_service.color_block_instance(request.json or {}))


@cad_bp.route("/api/highlight_blocks", methods=["POST"])
def api_highlight_blocks():
    return jsonify(_service.highlight_blocks(request.json or {}))


@cad_bp.route("/api/clear_block_highlights", methods=["POST"])
def api_clear_block_highlights():
    return jsonify(_service.clear_block_highlights(request.json or {}))


@cad_bp.route("/api/preview_purge_blocks", methods=["POST"])
def api_preview_purge_blocks():
    return jsonify(_service.preview_purge_blocks())


@cad_bp.route("/api/purge_unused_blocks", methods=["POST"])
def api_purge_unused_blocks():
    return jsonify(_service.purge_unused_blocks(request.json or {}))


@cad_bp.route("/api/rename_block", methods=["POST"])
def api_rename_block():
    return jsonify(_service.rename_block(request.json or {}))


@cad_bp.route("/api/batch_rename_blocks", methods=["POST"])
def api_batch_rename_blocks():
    return jsonify(_service.batch_rename_blocks(request.json or {}))


@cad_bp.route("/api/inspect_external_drawing", methods=["POST"])
def api_inspect_external_drawing():
    return jsonify(_service.inspect_external_drawing(request.json or {}))


@cad_bp.route("/api/replace_blocks", methods=["POST"])
def api_replace_blocks():
    return jsonify(_service.replace_blocks(request.json or {}))


@cad_bp.route("/api/analyze_duplicates", methods=["POST"])
def api_analyze_duplicates():
    return jsonify(_service.analyze_duplicates(request.json or {}))


@cad_bp.route("/api/run_deep_purge", methods=["POST"])
def api_run_deep_purge():
    return jsonify(_service.run_deep_purge())


@cad_bp.route("/api/run_drawing_cleanup", methods=["POST"])
def api_run_drawing_cleanup():
    payload = request.json if isinstance(request.json, dict) else {}
    return jsonify(_service.run_drawing_cleanup(payload))
