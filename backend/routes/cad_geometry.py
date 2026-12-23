"""Geometry, selection, takeoff and generic CAD command routes."""
from __future__ import annotations

from flask import jsonify, request

from backend.cad_services.errors import ServiceError
from backend.cad_services.geometry import GeometryService
from backend.helpers import api_error
from backend.routes import cad_bp

_service = GeometryService()


@cad_bp.route("/api/update_entities_live", methods=["POST"])
def api_update_entities_live():
    return jsonify(_service.update_entities_live(request.json or {}))


@cad_bp.route("/api/run_version_audit", methods=["POST"])
def api_run_version_audit():
    return jsonify(_service.run_version_audit())


@cad_bp.route("/api/update_asset", methods=["POST"])
def api_update_asset():
    try:
        return jsonify(_service.update_asset(request.json or {}))
    except ServiceError as err:
        return api_error(str(err), err.status_code)


@cad_bp.route("/api/merge_assets", methods=["POST"])
def api_merge_assets():
    return api_error("La fusion d'assets n'est pas implémentée dans ce bridge.", 501)


@cad_bp.route("/api/scan_status", methods=["POST"])
def api_scan_status():
    return jsonify(_service.scan_status())


@cad_bp.route("/api/scan_definitions_status", methods=["POST"])
def api_scan_definitions_status():
    return jsonify(_service.scan_definitions_status())


@cad_bp.route("/api/scan_definitions_result", methods=["POST"])
def api_scan_definitions_result():
    return jsonify(_service.scan_definitions_result())


@cad_bp.route("/api/run_block_count_selection", methods=["POST"])
def api_run_block_count_selection():
    return jsonify(_service.run_block_count_selection())


@cad_bp.route("/api/colorize_selected_blocks", methods=["POST"])
def api_colorize_selected_blocks():
    return jsonify(_service.colorize_selected_blocks(request.json or {}))


@cad_bp.route("/api/search_drawing", methods=["POST"])
def api_search_drawing():
    return jsonify(_service.search_drawing(request.json or {}))


@cad_bp.route("/api/zoom_entity", methods=["POST"])
def api_zoom_entity():
    return jsonify(_service.zoom_entity(request.json or {}))


@cad_bp.route("/api/create_cad_table", methods=["POST"])
def api_create_cad_table():
    return jsonify(_service.create_cad_table(request.json or {}))


@cad_bp.route("/api/create_implantation_table", methods=["POST"])
def api_create_implantation_table():
    return jsonify(_service.create_implantation_table(request.json or {}))


@cad_bp.route("/api/distribute_blocks_polyline", methods=["POST"])
def api_distribute_blocks_polyline():
    return jsonify(_service.distribute_blocks_polyline(request.json or {}))


@cad_bp.route("/api/get_layer_takeoff", methods=["POST"])
def api_get_layer_takeoff():
    return jsonify(_service.get_layer_takeoff(request.json or {}))


@cad_bp.route("/api/place_takeoff_mleader", methods=["POST"])
def api_place_takeoff_mleader():
    return jsonify(_service.place_takeoff_mleader(request.json or {}))


@cad_bp.route("/api/sync_takeoff_mleaders", methods=["POST"])
def api_sync_takeoff_mleaders():
    return jsonify(_service.sync_takeoff_mleaders(request.json or {}))


@cad_bp.route("/api/delete_takeoff_mleaders", methods=["POST"])
def api_delete_takeoff_mleaders():
    return jsonify(_service.delete_takeoff_mleaders(request.json or {}))


@cad_bp.route("/api/get_styles", methods=["POST"])
def api_get_styles():
    return jsonify(_service.get_styles(request.json or {}))


@cad_bp.route("/api/select_polyline", methods=["POST"])
def api_select_polyline():
    return jsonify(_service.select_polyline())


@cad_bp.route("/api/check_polyline_modified", methods=["POST"])
def api_check_polyline_modified():
    return jsonify(_service.check_polyline_modified())


@cad_bp.route("/api/get_tracked_polyline", methods=["POST"])
def api_get_tracked_polyline():
    return jsonify(_service.get_tracked_polyline(request.json or {}))


@cad_bp.route("/api/zoom_polyline", methods=["POST"])
def api_zoom_polyline():
    return jsonify(_service.zoom_polyline(request.json or {}))


@cad_bp.route("/api/reverse_polyline", methods=["POST"])
def api_reverse_polyline():
    return jsonify(_service.reverse_polyline(request.json or {}))


@cad_bp.route("/api/draw_polyline", methods=["POST"])
def api_draw_polyline():
    return jsonify(_service.draw_polyline(request.json or {}))


@cad_bp.route("/api/batch_process_objects", methods=["POST"])
def api_batch_process_objects():
    return jsonify(_service.batch_process_objects(request.json or {}))


@cad_bp.route("/api/select_batch_objects", methods=["POST"])
def api_select_batch_objects():
    return jsonify(_service.select_batch_objects())


@cad_bp.route("/api/query_batch_objects", methods=["POST"])
def api_query_batch_objects():
    return jsonify(_service.query_batch_objects(request.json or {}))


@cad_bp.route("/api/select_by_criteria", methods=["POST"])
def api_select_by_criteria():
    return jsonify(_service.select_by_criteria(request.json or {}))


@cad_bp.route("/api/highlight_selection", methods=["POST"])
def api_highlight_selection():
    return jsonify(_service.highlight_selection(request.json or {}))


@cad_bp.route("/api/execute_cad_command", methods=["POST"])
def api_execute_cad_command():
    return jsonify(_service.execute_cad_command(request.json or {}))


@cad_bp.route("/api/get_recent_commands", methods=["POST"])
def api_get_recent_commands():
    return jsonify(_service.get_recent_commands())


@cad_bp.route("/api/batch_edit_attributes", methods=["POST"])
def api_batch_edit_attributes():
    return jsonify(_service.batch_edit_attributes(request.json or {}))


@cad_bp.route("/api/check_objects", methods=["POST"])
def api_check_objects():
    return jsonify(_service.check_objects())


@cad_bp.route("/api/delete_objects", methods=["POST"])
def api_delete_objects():
    try:
        return jsonify(_service.delete_objects(request.json or {}))
    except ServiceError as err:
        return api_error(str(err), err.status_code)


@cad_bp.route("/api/get_asset_geometry", methods=["POST"])
def api_get_asset_geometry():
    try:
        return jsonify(_service.get_asset_geometry(request.json or {}))
    except ServiceError as err:
        return api_error(str(err), err.status_code)
