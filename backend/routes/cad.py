"""Compatibility facade for CAD routes split into domain modules."""
from __future__ import annotations

from io import BytesIO
from typing import Any

from flask import jsonify, request, send_file

from backend.routes import cad_bp
from backend.routes.cad_blocks import (
    api_analyze_duplicates,
    api_batch_import_block_instances,
    api_batch_rename_blocks,
    api_clear_block_highlights,
    api_color_block_instance,
    api_get_asset_previews,
    api_get_block_details,
    api_get_block_heatmap,
    api_get_block_previews,
    api_highlight_blocks,
    api_inspect_external_drawing,
    api_pick_renumber_polyline,
    api_preview_purge_blocks,
    api_purge_unused_blocks,
    api_realign_block_attributes,
    api_rename_block,
    api_renumber_block_attributes,
    api_replace_blocks,
    api_run_deep_purge,
    api_run_drawing_cleanup,
    api_scan_block_definitions,
    api_scan_block_xray,
    api_scan_blocks,
    api_sort_instances_along_polyline,
    api_update_block_instance,
    api_update_block_instances,
    api_update_dynamic_properties,
    api_zoom_block_instance,
)
from backend.routes.cad_browsing import (
    _browse_drives,
    _browse_quick_places,
    api_browse_files,
    api_browse_fs,
    api_browse_local_folder,
    api_pick_cad_file,
    api_pick_file,
    api_pick_folder,
    api_pick_local_folder,
    api_pick_save_path,
)
from backend.routes.cad_diagnostics import (
    api_cad_bridge_diagnostics,
    api_clear_cad_logs,
    api_get_cad_logs,
    api_run_connection_test,
)
from backend.routes.cad_documents import (
    api_activate_document,
    api_download_document,
    api_get_block_insertion_points,
    api_get_drawing_stats,
    api_get_open_documents,
    api_read_document,
)
from backend.routes.cad_excel_io import (
    api_delete_handles,
    api_export_excel,
    api_import_excel,
    api_sync_excel_entities,
    api_transform_handles,
)
from backend.routes.cad_exports import (
    api_export_counter_excel,
    api_export_to_excel,
)
from backend.routes.cad_geometry import (
    api_batch_edit_attributes,
    api_batch_process_objects,
    api_check_objects,
    api_check_polyline_modified,
    api_colorize_selected_blocks,
    api_create_cad_table,
    api_create_implantation_table,
    api_delete_objects,
    api_delete_takeoff_mleaders,
    api_distribute_blocks_polyline,
    api_draw_polyline,
    api_execute_cad_command,
    api_get_asset_geometry,
    api_get_layer_takeoff,
    api_get_recent_commands,
    api_get_styles,
    api_get_tracked_polyline,
    api_highlight_selection,
    api_merge_assets,
    api_place_takeoff_mleader,
    api_query_batch_objects,
    api_reverse_polyline,
    api_run_block_count_selection,
    api_run_version_audit,
    api_scan_definitions_result,
    api_scan_definitions_status,
    api_scan_status,
    api_search_drawing,
    api_select_batch_objects,
    api_select_by_criteria,
    api_select_polyline,
    api_sync_takeoff_mleaders,
    api_update_asset,
    api_update_entities_live,
    api_zoom_entity,
    api_zoom_polyline,
)
from backend.routes.cad_labels import (
    api_create_block_labels,
    api_delete_block_label_set,
    api_fetch_mleader_styles,
    api_get_block_label_set,
    api_start_coordinate_labeling,
    api_update_block_labels_live,
    api_update_label_live,
)
from backend.routes.cad_layers import (
    _layer_export_path,
    api_apply_layers,
    api_export_layers_csv,
    api_fetch_layers,
    api_get_linetypes,
    api_import_layers,
)
from backend.routes.cad_wblock import (
    _wblock_export_path,
    api_batch_export_wblocks,
    api_export_wblock,
)
from backend.routes.cad_xlsx import (
    api_choose_save_path,
    api_choose_save_path_csv,
    api_export_block_instances_xlsx,
    api_export_blocks_xlsx,
    api_export_counter_xlsx,
)
from backend.cad_services.coordinates import (
    _autofit_openpyxl_sheet,
    _extract_xyz,
    _handle_lookup_keys,
    _normalize_coordinate_rows,
    _normalize_handle_key,
    _resolve_block_coordinates,
    _safe_excel_text,
    _to_finite_float,
)
from backend.helpers import (
    api_error,
    get_file_sha256,
    is_safe_browse_path,
    library_asset_records,
    load_json_file,
    resolve_document_path,
    save_json_file,
)
from backend.services import cad_proxy
from backend.state import BASE_DIR, STATE_LOCK, WATCHDOG_STATE, preview_cache
from cad_plugin_client import CADPluginError
