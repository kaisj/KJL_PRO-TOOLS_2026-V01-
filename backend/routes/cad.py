"""CAD plugin proxy endpoints: blocks, layers, documents, previews, exports."""
from __future__ import annotations

import csv
import json
import math
import os
import platform
import subprocess
import sys
from datetime import datetime
from io import BytesIO
from typing import Any

from flask import jsonify, request, send_file

from backend.routes import cad_bp
from backend.helpers import (
    LIBRARY_IMPORT_EXTENSIONS,
    api_error,
    is_hidden_entry,
    is_safe_browse_path,
    library_asset_records,
    load_json_file,
    resolve_document_path,
    save_json_file,
    get_file_sha256,
    _pick_folder_native,
)
from backend.services import cad_proxy
from backend.state import BASE_DIR, STATE_LOCK, WATCHDOG_STATE, cad_logger, preview_cache
from cad_plugin_client import CADPluginError


# =========================================================================
# CAD LOGGING & DIAGNOSTIC ENDPOINTS
# =========================================================================

@cad_bp.route("/api/get_cad_logs", methods=["GET", "POST"])
def api_get_cad_logs():
    req_data = request.json or {} if request.is_json else {}
    limit = int(request.args.get("limit", req_data.get("limit", 150)))
    level_filter = request.args.get("level", req_data.get("level", None))
    logs = cad_logger.get_recent_logs(limit=limit, level_filter=level_filter)
    return jsonify({"success": True, "logs": logs, "total": len(logs)})


@cad_bp.route("/api/clear_cad_logs", methods=["GET", "POST"])
def api_clear_cad_logs():
    cad_logger.clear()
    return jsonify({"success": True, "message": "CAD logs cleared successfully."})


@cad_bp.route("/api/run_connection_test", methods=["GET", "POST"])
def api_run_connection_test():
    try:
        from connection_test import run_all_diagnostics
    except ImportError:
        import importlib.util
        spec = importlib.util.spec_from_file_location("connection_test", os.path.join(BASE_DIR, "connection-test.py"))
        connection_test = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(connection_test)
        run_all_diagnostics = connection_test.run_all_diagnostics

    diag = run_all_diagnostics()
    return jsonify({
        "success": diag.failed == 0,
        "passed": diag.passed,
        "failed": diag.failed,
        "warnings": diag.warnings,
        "skipped": diag.skipped,
        "steps": diag.steps,
    })


# =========================================================================
# BLOCK OPERATIONS
# =========================================================================

@cad_bp.route("/api/scan_blocks", methods=["GET", "POST"])
def api_scan_blocks():
    req_data = request.get_json(silent=True) or {}
    blocks = cad_proxy("cad/scan_blocks", req_data, timeout=120.0, error_prefix="Comptage des blocs impossible")
    with STATE_LOCK:
        WATCHDOG_STATE["last_scanned_blocks"] = list(blocks)
        doc_path = str(WATCHDOG_STATE.get("document_path") or "")
        doc_name = str(WATCHDOG_STATE.get("active_document") or "")
    _, doc_key, _ = preview_cache.resolve_db_and_keys(doc_path, doc_name)
    preview_cache.invalidate_session_verification(doc_key)
    return jsonify(blocks)


@cad_bp.route("/api/scan_block_definitions", methods=["GET", "POST"])
def api_scan_block_definitions():
    """Runs the in-memory .NET block-definition scan directly (completes in milliseconds)."""
    req_data = request.get_json(silent=True) or {}
    blocks = cad_proxy(
        "cad/scan_block_definitions",
        req_data,
        timeout=120.0,
        error_prefix="Analyse des définitions de blocs impossible",
    )
    with STATE_LOCK:
        WATCHDOG_STATE["last_scanned_blocks"] = list(blocks)
        doc_path = str(WATCHDOG_STATE.get("document_path") or "")
        doc_name = str(WATCHDOG_STATE.get("active_document") or "")
    db_path, doc_key, _ = preview_cache.resolve_db_and_keys(doc_path, doc_name)
    preview_cache.invalidate_session_verification(doc_key)
    live_names = [b.get("name", "") for b in blocks if isinstance(b, dict) and b.get("name")]
    if live_names:
        preview_cache.prune_missing_blocks(db_path, doc_key, live_names)
    return jsonify(blocks)


@cad_bp.route("/api/scan_block_xray", methods=["GET", "POST"])
def api_scan_block_xray():
    return jsonify(cad_proxy(
        "cad/scan_block_xray",
        {},
        timeout=180.0,
        error_prefix="Analyse X-Ray impossible",
    ))


@cad_bp.route("/api/get_block_heatmap", methods=["GET", "POST"])
def api_get_block_heatmap():
    return jsonify(cad_proxy(
        "cad/get_block_heatmap",
        {},
        timeout=120.0,
        error_prefix="Analyse de densité des blocs impossible",
    ))


@cad_bp.route("/api/get_block_previews", methods=["POST"])
def api_get_block_previews():
    req_data = request.json if isinstance(request.json, dict) else {}
    raw_names = req_data.get("names") or []
    names = []
    seen = set()
    for n in raw_names:
        clean = str(n or "").strip()
        if clean and clean not in seen:
            seen.add(clean)
            names.append(clean)
        if len(names) >= 24:
            break

    force_refresh = bool(req_data.get("forceRefresh"))
    max_primitives = int(req_data.get("maxPrimitives") or 360)

    with STATE_LOCK:
        wd_doc_path = str(WATCHDOG_STATE.get("document_path") or "")
        wd_doc_name = str(WATCHDOG_STATE.get("active_document") or "")

    doc_path = str(req_data.get("docPath") or wd_doc_path or "").strip()
    doc_name = str(req_data.get("docName") or wd_doc_name or "").strip()

    if not names:
        return jsonify({"success": True, "previews": {}, "cacheMode": "none"})

    db_path, doc_key, cache_mode = preview_cache.resolve_db_and_keys(doc_path, doc_name)
    cached_map = preview_cache.get_cached_blocks(db_path, doc_key, names)

    previews_out = {}
    to_check = []
    for n in names:
        cached = cached_map.get(n)
        if not force_refresh and cached and preview_cache.is_recently_verified(db_path, doc_key, n, ttl_sec=25.0):
            previews_out[n] = {
                "name": n,
                "svg": cached["svg"],
                "sig": cached["sig"],
                "originX": cached["originX"],
                "originY": cached["originY"],
                "entityCount": cached["entityCount"],
                "truncated": cached["truncated"],
                "source": "cache",
            }
        else:
            to_check.append(n)

    if to_check:
        try:
            cad_items = [
                {
                    "name": n,
                    "knownSig": "" if force_refresh else str((cached_map.get(n) or {}).get("sig") or ""),
                }
                for n in to_check
            ]
            cad_res = cad_proxy(
                "cad/get_block_previews",
                {"items": cad_items, "maxPrimitives": max_primitives},
                timeout=30.0,
                error_prefix="Génération des miniatures impossible",
            )
            actual_doc_path = str(cad_res.get("documentPath") or doc_path or "").strip()
            actual_doc_name = str(cad_res.get("document") or doc_name or "").strip()
            if actual_doc_path and actual_doc_path != doc_path:
                db_path, doc_key, cache_mode = preview_cache.resolve_db_and_keys(actual_doc_path, actual_doc_name)
                cached_map = preview_cache.get_cached_blocks(db_path, doc_key, to_check)

            upserts = []
            for item in (cad_res.get("previews") or []):
                bname = str(item.get("name") or "").strip()
                if not bname:
                    continue
                sig = str(item.get("sig") or "")
                if item.get("unchanged") and bname in cached_map:
                    cached = cached_map[bname]
                    preview_cache.mark_verified(db_path, doc_key, bname, sig or cached["sig"])
                    previews_out[bname] = {
                        "name": bname,
                        "svg": cached["svg"],
                        "sig": cached["sig"],
                        "originX": cached["originX"],
                        "originY": cached["originY"],
                        "entityCount": cached["entityCount"],
                        "truncated": cached["truncated"],
                        "source": "cache_verified",
                    }
                elif item.get("found"):
                    entry = {
                        "name": bname,
                        "sig": sig,
                        "svg": str(item.get("svg") or ""),
                        "originX": float(item.get("originX", 50.0)),
                        "originY": float(item.get("originY", 50.0)),
                        "entityCount": int(item.get("entityCount", 0)),
                        "truncated": bool(item.get("truncated", False)),
                    }
                    upserts.append(entry)
                    preview_cache.mark_verified(db_path, doc_key, bname, sig)
                    previews_out[bname] = {**entry, "source": "live"}
                else:
                    previews_out[bname] = {
                        "name": bname,
                        "svg": "",
                        "sig": "",
                        "originX": 50.0,
                        "originY": 50.0,
                        "entityCount": 0,
                        "truncated": False,
                        "source": "missing",
                    }
            if upserts:
                preview_cache.upsert_blocks(db_path, doc_key, upserts)
        except CADPluginError as err:
            for n in to_check:
                cached = cached_map.get(n)
                if cached:
                    previews_out[n] = {
                        "name": n,
                        "svg": cached["svg"],
                        "sig": cached["sig"],
                        "originX": cached["originX"],
                        "originY": cached["originY"],
                        "entityCount": cached["entityCount"],
                        "truncated": cached["truncated"],
                        "source": "cache_offline",
                    }
                else:
                    previews_out[n] = {
                        "name": n,
                        "svg": "",
                        "sig": "",
                        "originX": 50.0,
                        "originY": 50.0,
                        "entityCount": 0,
                        "truncated": False,
                        "source": "error",
                        "error": str(err),
                    }

    return jsonify({
        "success": True,
        "cacheMode": cache_mode,
        "cacheDb": os.path.basename(db_path),
        "previews": previews_out,
    })


@cad_bp.route("/api/get_asset_previews", methods=["POST"])
def api_get_asset_previews():
    req_data = request.json if isinstance(request.json, dict) else {}
    raw_items = req_data.get("items") or []
    max_primitives = int(req_data.get("maxPrimitives") or 360)
    previews_out = {}

    for item in raw_items[:12]:
        if not isinstance(item, dict):
            continue
        item_key = str(item.get("key") or item.get("id") or item.get("filePath") or item.get("path") or "").strip()
        file_path = str(item.get("filePath") or item.get("path") or "").strip()
        asset_id = str(item.get("id") or "").strip()
        if not item_key:
            continue

        full_path = None
        if file_path:
            try:
                full_path = resolve_document_path(file_path)
            except Exception:
                full_path = None
        if not full_path and asset_id:
            record = next(
                (r for r in library_asset_records(all_libraries=True)
                 if r["id"] == asset_id or r["path"] == asset_id or r["relativePath"] == asset_id or r["name"] == asset_id),
                None,
            )
            if record:
                full_path = record["fullPath"]

        if not full_path or not os.path.isfile(full_path):
            previews_out[item_key] = {"svg": "", "source": "missing"}
            continue

        ext = os.path.splitext(full_path)[1].lower()
        if ext not in (".dwg", ".dxf"):
            previews_out[item_key] = {"svg": "", "source": "unsupported"}
            continue

        try:
            st = os.stat(full_path)
            file_size = int(st.st_size)
            mtime_ns = int(st.st_mtime_ns)
        except OSError:
            previews_out[item_key] = {"svg": "", "source": "error"}
            continue

        db_path, file_key, cache_mode = preview_cache.resolve_asset_db_and_key(full_path)
        cached = preview_cache.get_cached_asset(db_path, file_key, file_size, mtime_ns)
        if cached:
            previews_out[item_key] = {
                "svg": cached["svg"],
                "entityCount": cached["entityCount"],
                "truncated": cached["truncated"],
                "source": "cache",
                "cacheMode": cache_mode,
            }
            continue

        try:
            cad_res = cad_proxy(
                "cad/get_asset_preview",
                {"fullPath": full_path, "maxPrimitives": max_primitives},
                timeout=45.0,
                error_prefix="Aperçu DWG impossible",
            )
            svg = str(cad_res.get("svg") or "")
            entity_count = int(cad_res.get("entityCount", 0))
            truncated = bool(cad_res.get("truncated", False))
            preview_cache.upsert_asset(db_path, file_key, file_size, mtime_ns, svg, entity_count, truncated)
            previews_out[item_key] = {
                "svg": svg,
                "entityCount": entity_count,
                "truncated": truncated,
                "source": "live",
                "cacheMode": cache_mode,
            }
        except CADPluginError as err:
            previews_out[item_key] = {"svg": "", "source": "error", "error": str(err)}

    return jsonify({"success": True, "previews": previews_out})


@cad_bp.route("/api/get_block_details", methods=["GET", "POST"])
def api_get_block_details():
    req_data = request.json or {}
    return jsonify(cad_proxy("cad/get_block_details", req_data, error_prefix="Lecture des détails du bloc impossible"))


@cad_bp.route("/api/zoom_block_instance", methods=["POST"])
def api_zoom_block_instance():
    req_data = request.json or {}
    return jsonify(cad_proxy("cad/zoom_block_instance", req_data, error_prefix="Zoom sur l'occurrence impossible"))


@cad_bp.route("/api/update_block_instance", methods=["POST"])
def api_update_block_instance():
    req_data = request.json or {}
    return jsonify(cad_proxy(
        "cad/update_block_instance",
        req_data,
        timeout=120.0,
        error_prefix="Mise à jour de l'occurrence impossible",
    ))


@cad_bp.route("/api/update_block_instances", methods=["POST"])
def api_update_block_instances():
    req_data = request.json or {}
    return jsonify(cad_proxy(
        "cad/update_block_instances",
        req_data,
        timeout=180.0,
        error_prefix="Mise à jour groupée des occurrences impossible",
    ))


@cad_bp.route("/api/renumber_block_attributes", methods=["POST"])
def api_renumber_block_attributes():
    req_data = request.json or {}
    return jsonify(cad_proxy(
        "cad/renumber_block_attributes",
        req_data,
        timeout=120.0,
        error_prefix="Numérotation des attributs impossible",
    ))


@cad_bp.route("/api/pick_renumber_polyline", methods=["POST"])
def api_pick_renumber_polyline():
    req_data = request.json or {}
    return jsonify(cad_proxy(
        "cad/pick_renumber_polyline",
        req_data,
        timeout=120.0,
        error_prefix="Sélection de polyligne impossible",
    ))


@cad_bp.route("/api/sort_instances_along_polyline", methods=["POST"])
def api_sort_instances_along_polyline():
    req_data = request.json or {}
    return jsonify(cad_proxy(
        "cad/sort_instances_along_polyline",
        req_data,
        timeout=60.0,
        error_prefix="Tri le long de la polyligne impossible",
    ))


@cad_bp.route("/api/realign_block_attributes", methods=["POST"])
def api_realign_block_attributes():
    req_data = request.json or {}
    return jsonify(cad_proxy(
        "cad/realign_block_attributes",
        req_data,
        timeout=120.0,
        error_prefix="Réalignement des attributs impossible",
    ))


@cad_bp.route("/api/update_dynamic_properties", methods=["POST"])
def api_update_dynamic_properties():
    req_data = request.json or {}
    return jsonify(cad_proxy(
        "cad/update_dynamic_properties",
        req_data,
        timeout=120.0,
        error_prefix="Mise à jour des propriétés dynamiques impossible",
    ))


@cad_bp.route("/api/batch_import_block_instances", methods=["POST"])
def api_batch_import_block_instances():
    req_data = request.json or {}
    return jsonify(cad_proxy(
        "cad/batch_import_block_instances",
        req_data,
        timeout=180.0,
        error_prefix="Importation Excel vers AutoCAD impossible",
    ))


@cad_bp.route("/api/color_block_instance", methods=["POST"])
def api_color_block_instance():
    req_data = request.json or {}
    return jsonify(cad_proxy(
        "cad/color_block_instance",
        req_data,
        error_prefix="Coloration de l'occurrence impossible",
    ))


@cad_bp.route("/api/highlight_blocks", methods=["GET", "POST"])
def api_highlight_blocks():
    req_data = request.json or {}
    return jsonify(cad_proxy("cad/highlight_blocks", req_data, timeout=120.0, error_prefix="Surlignage des blocs impossible"))


@cad_bp.route("/api/clear_block_highlights", methods=["GET", "POST"])
def api_clear_block_highlights():
    req_data = request.json or {}
    return jsonify(cad_proxy("cad/clear_block_highlights", req_data, error_prefix="Effacement des cadres impossible"))


@cad_bp.route("/api/preview_purge_blocks", methods=["GET", "POST"])
def api_preview_purge_blocks():
    return jsonify(cad_proxy("cad/preview_purge_blocks", {}, error_prefix="Audit des blocs inutilisés impossible"))


@cad_bp.route("/api/purge_unused_blocks", methods=["POST"])
def api_purge_unused_blocks():
    req_data = request.json or {}
    res = cad_proxy("cad/purge_unused_blocks", req_data, error_prefix="Purge des blocs impossible")
    preview_cache.invalidate_session_verification()
    return jsonify(res)


@cad_bp.route("/api/rename_block", methods=["GET", "POST"])
def api_rename_block():
    req_data = request.json or {}
    return jsonify(cad_proxy("cad/rename_block", req_data, error_prefix="Renommage du bloc impossible"))


@cad_bp.route("/api/batch_rename_blocks", methods=["GET", "POST"])
def api_batch_rename_blocks():
    req_data = request.json or {}
    return jsonify(cad_proxy("cad/batch_rename_blocks", req_data, error_prefix="Renommage par lot impossible"))


@cad_bp.route("/api/inspect_external_drawing", methods=["POST"])
def api_inspect_external_drawing():
    req_data = request.json or {}
    return jsonify(cad_proxy(
        "cad/inspect_external_drawing",
        req_data,
        timeout=90.0,
        error_prefix="Lecture des blocs du dessin source impossible",
    ))


@cad_bp.route("/api/replace_blocks", methods=["POST"])
def api_replace_blocks():
    req_data = request.json or {}
    res = cad_proxy(
        "cad/replace_blocks",
        req_data,
        timeout=180.0,
        error_prefix="Remplacement des blocs impossible",
    )
    if isinstance(res, dict) and res.get("success") and not req_data.get("dryRun"):
        with STATE_LOCK:
            doc_path = str(WATCHDOG_STATE.get("document_path") or "")
            doc_name = str(WATCHDOG_STATE.get("active_document") or "")
        _, doc_key, _ = preview_cache.resolve_db_and_keys(doc_path, doc_name)
        preview_cache.invalidate_session_verification(doc_key)
    return jsonify(res)


@cad_bp.route("/api/analyze_duplicates", methods=["GET", "POST"])
def api_analyze_duplicates():
    req_data = request.json or {}
    blocks = req_data.get("blocks") or []
    groups = {}
    for block in blocks:
        name = str(block.get("name", "")).upper()
        signature = name
        if not signature:
            continue
        groups.setdefault(signature, []).append(block)
    result = [
        {"signature": signature, "items": items}
        for signature, items in sorted(groups.items()) if len(items) > 1
    ]
    return jsonify(result)


@cad_bp.route("/api/run_deep_purge", methods=["POST"])
def api_run_deep_purge():
    return jsonify(cad_proxy("cad/run_deep_purge", {}, error_prefix="Purge profonde impossible"))


@cad_bp.route("/api/run_drawing_cleanup", methods=["POST"])
def api_run_drawing_cleanup():
    payload = request.json if isinstance(request.json, dict) else {}
    res = cad_proxy(
        "cad/run_drawing_cleanup",
        payload,
        timeout=180.0,
        error_prefix="Nettoyage complet du dessin impossible",
    )
    preview_cache.invalidate_session_verification()
    return jsonify(res)


# =========================================================================
# LAYER OPERATIONS
# =========================================================================

@cad_bp.route("/api/fetch_layers", methods=["GET", "POST"])
def api_fetch_layers():
    layers = cad_proxy("cad/fetch_layers", {}, error_prefix="Lecture des calques impossible")
    with STATE_LOCK:
        WATCHDOG_STATE["last_fetched_layers"] = list(layers)
    return jsonify(layers)


@cad_bp.route("/api/get_linetypes", methods=["GET", "POST"])
def api_get_linetypes():
    return jsonify(cad_proxy("cad/get_linetypes", {}, error_prefix="Lecture des types de ligne impossible"))


@cad_bp.route("/api/apply_layers", methods=["GET", "POST"])
def api_apply_layers():
    req_data = request.json or {}
    return jsonify(cad_proxy("cad/apply_layers", req_data, error_prefix="Application des calques impossible"))


def _layer_export_path():
    export_dir = os.path.join(BASE_DIR, "library_source", "exports")
    os.makedirs(export_dir, exist_ok=True)
    return os.path.join(export_dir, f"layers_{datetime.now():%Y%m%d_%H%M%S}.csv")


@cad_bp.route("/api/export_layers_csv", methods=["GET", "POST"])
def api_export_layers_csv():
    req_data = request.json or {}
    rows = req_data.get("layers") or []
    if not rows:
        with STATE_LOCK:
            rows = list(WATCHDOG_STATE.get("last_fetched_layers") or [])
    if not rows:
        return api_error("Aucun calque à exporter.", 404)
    path = _layer_export_path()
    try:
        with open(path, 'w', encoding='utf-8-sig', newline='') as handle:
            writer = csv.writer(handle, delimiter=';')
            writer.writerow(["Nom", "Couleur", "Type de ligne", "Gelé", "Verrouillé", "Visible"])
            for layer in rows:
                writer.writerow([
                    layer.get("name", ""), layer.get("color", ""), layer.get("linetype", ""),
                    layer.get("isFrozen", False), layer.get("isLocked", False), layer.get("visible", True),
                ])
    except Exception as err:
        return api_error(f"Export des calques impossible : {err}")
    return jsonify({"success": True, "path": path})


@cad_bp.route("/api/import_layers", methods=["GET", "POST"])
def api_import_layers():
    return api_error("L'import de calques depuis un fichier n'est pas implémenté dans ce bridge.", 501)


# =========================================================================
# DOCUMENT & DRAWING OPERATIONS
# =========================================================================

@cad_bp.route("/api/read_document", methods=["POST"])
def api_read_document():
    req_data = request.json or {}
    try:
        filepath = resolve_document_path(req_data.get("filepath", ""))
    except Exception as err:
        return api_error(str(err), 404)
    return jsonify(cad_proxy("cad/read_document", {"filepath": filepath}, error_prefix="Lecture du document impossible"))


@cad_bp.route("/api/download_document", methods=["POST"])
def api_download_document():
    req_data = request.json or {}
    try:
        filepath = resolve_document_path(req_data.get("filepath", ""))
    except Exception as err:
        return api_error(str(err), 404)
    return send_file(filepath, as_attachment=True)


@cad_bp.route("/api/browse_files", methods=["GET", "POST"])
def api_browse_files():
    req_data = request.json or {}
    path = str(req_data.get("path") or "").strip()
    if not path:
        path = os.path.expanduser("~")
    try:
        path = os.path.abspath(path)
    except Exception:
        return api_error("Chemin invalide.", 400)
    if not is_safe_browse_path(path):
        return api_error("Accès refusé à ce dossier système.", 403)
    if not os.path.isdir(path):
        return api_error("Dossier introuvable.", 404)

    entries = []
    try:
        for name in sorted(os.listdir(path)):
            if is_hidden_entry(name):
                continue
            full = os.path.join(path, name)
            try:
                st = os.stat(full)
            except OSError:
                continue
            entries.append({
                "name": name,
                "path": full,
                "isDir": os.path.isdir(full),
                "size": int(st.st_size) if os.path.isfile(full) else 0,
                "modified": datetime.fromtimestamp(st.st_mtime).isoformat(),
            })
    except Exception as err:
        return api_error(f"Lecture du dossier impossible : {err}")

    return jsonify({"success": True, "path": path, "entries": entries})


@cad_bp.route("/api/pick_file", methods=["GET", "POST"])
def api_pick_file():
    req_data = request.json or {}
    initial_dir = str(req_data.get("initialDir") or "")
    title = str(req_data.get("title") or "Choisir un fichier")
    file_types = req_data.get("fileTypes") or ["dwg", "dxf", "json", "csv", "txt", "pdf"]

    if sys.platform == "win32":
        try:
            import win32com.client
            shell = win32com.client.Dispatch("Shell.Application")
            file_types_str = ";".join(f"*.{ft}" for ft in file_types)
            folder = shell.BrowseForFolder(0, title, 0x40 | 0x1, initial_dir or "")
            if folder:
                return jsonify({"success": True, "cancelled": False, "path": folder.Self.Path})
        except Exception:
            pass
        try:
            import tkinter as tk
            from tkinter import filedialog
            root = tk.Tk()
            root.withdraw()
            root.attributes("-topmost", True)
            path = filedialog.askopenfilename(
                title=title,
                initialdir=initial_dir or None,
                filetypes=[("Fichiers supportés", " ".join(f"*.{ft}" for ft in file_types)), ("Tous les fichiers", "*.*")],
            )
            root.destroy()
            if path:
                return jsonify({"success": True, "cancelled": False, "path": path})
        except Exception:
            pass
        return jsonify({"success": True, "cancelled": True, "path": None})
    elif sys.platform == "darwin":
        try:
            script = f'osascript -e \'POSIX path of (choose file with prompt "{title}")\''
            result = subprocess.run(["osascript", "-e", script], capture_output=True, text=True, timeout=120)
            if result.returncode == 0 and result.stdout.strip():
                return jsonify({"success": True, "cancelled": False, "path": result.stdout.strip().rstrip("/")})
        except Exception:
            pass
        return jsonify({"success": True, "cancelled": True, "path": None})
    else:
        try:
            result = subprocess.run(["zenity", "--file-selection", f"--title={title}", f"--filename={initial_dir}"], capture_output=True, text=True, timeout=120)
            if result.returncode == 0 and result.stdout.strip():
                return jsonify({"success": True, "cancelled": False, "path": result.stdout.strip()})
        except Exception:
            pass
        return jsonify({"success": True, "cancelled": True, "path": None})


@cad_bp.route("/api/pick_folder", methods=["GET", "POST"])
def api_pick_folder():
    req_data = request.json or {}
    initial_dir = str(req_data.get("initialDir") or "")
    title = str(req_data.get("title") or "Choisir un dossier")
    path = _pick_folder_native(initial_dir=initial_dir, title=title)
    if not path:
        return jsonify({"success": True, "cancelled": True, "path": None})
    return jsonify({"success": True, "cancelled": False, "path": os.path.abspath(path)})


@cad_bp.route("/api/pick_save_path", methods=["GET", "POST"])
def api_pick_save_path():
    req_data = request.json or {}
    default_name = str(req_data.get("defaultName") or "export.xlsx")
    initial_dir = str(req_data.get("initialDir") or "")
    title = str(req_data.get("title") or "Enregistrer sous...")

    if sys.platform == "win32":
        try:
            import win32con
            import win32gui
            flags = (
                win32con.OFN_EXPLORER
                | win32con.OFN_OVERWRITEPROMPT
                | win32con.OFN_PATHMUSTEXIST
                | win32con.OFN_HIDEREADONLY
                | win32con.OFN_NOCHANGEDIR
            )
            try:
                chosen, _custom_filter, _flags = win32gui.GetSaveFileNameW(
                    InitialDir=initial_dir,
                    Flags=flags,
                    File=default_name,
                    DefExt="xlsx",
                    Title=title,
                    Filter="Classeur Excel (*.xlsx)\0*.xlsx\0",
                    FilterIndex=1,
                )
            except Exception as err:
                args = getattr(err, "args", ())
                if len(args) >= 2 and args[0] == 0 and args[1] == "GetSaveFileNameW":
                    return jsonify({"success": True, "cancelled": True, "path": None})
                raise
        except Exception as err:
            return api_error(f"Boîte d'enregistrement indisponible : {err}")

        if not chosen:
            return jsonify({"success": True, "cancelled": True, "path": None})
        chosen = str(chosen)
        if not chosen.lower().endswith(".xlsx"):
            chosen += ".xlsx"
        return jsonify({"success": True, "cancelled": False, "path": os.path.abspath(chosen)})
    elif sys.platform == "darwin":
        try:
            script = f'osascript -e \'POSIX path of (choose file name with prompt "{title}" default name "{default_name}")\''
            result = subprocess.run(["osascript", "-e", script], capture_output=True, text=True, timeout=120)
            if result.returncode == 0 and result.stdout.strip():
                return jsonify({"success": True, "cancelled": False, "path": result.stdout.strip().rstrip("/")})
        except Exception:
            pass
        return jsonify({"success": True, "cancelled": True, "path": None})
    else:
        try:
            result = subprocess.run(["zenity", "--file-selection", "--save", f"--title={title}", f"--filename={initial_dir}/{default_name}"], capture_output=True, text=True, timeout=120)
            if result.returncode == 0 and result.stdout.strip():
                return jsonify({"success": True, "cancelled": False, "path": result.stdout.strip()})
        except Exception:
            pass
        return jsonify({"success": True, "cancelled": True, "path": None})


# =========================================================================
# CAD GEOMETRY & EXPORT OPERATIONS
# =========================================================================

@cad_bp.route("/api/update_entities_live", methods=["GET", "POST"])
def api_update_entities_live():
    req_data = request.json or {}
    return jsonify(cad_proxy("cad/update_entities_live", req_data, error_prefix="Mise à jour AutoCAD impossible"))


@cad_bp.route("/api/run_version_audit", methods=["GET", "POST"])
def api_run_version_audit():
    """Compares the source hash stored on each block definition with the configured library files."""
    records = library_asset_records(all_libraries=True)
    by_name = {record["name"].upper(): record for record in records}
    cad_items = cad_proxy("cad/run_version_audit", {}, error_prefix="Audit des blocs impossible")

    result = []
    for item in cad_items:
        name = str(item.get("name") or "").upper()
        record = by_name.get(name)
        library_version = ""
        if record:
            library_version = get_file_sha256(record["fullPath"])[:12].upper()
        current_version = str(item.get("current_version") or "").upper()
        status = (
            "unavailable" if not library_version
            else "untracked" if not current_version
            else "current" if current_version == library_version
            else "outdated"
        )
        result.append({
            "id": record["id"] if record else name,
            "name": name,
            "current_version": current_version,
            "library_version": library_version,
            "library_name": record["libraryName"] if record else "",
            "count": int(item.get("count") or 0),
            "status": status,
        })
    return jsonify(result)


@cad_bp.route("/api/update_asset", methods=["GET", "POST"])
def api_update_asset():
    """Replaces real block occurrences in the active drawing with the library DWG."""
    req_data = request.json or {}
    name = str(req_data.get("name") or "").strip()
    record = next(
        (r for r in library_asset_records(all_libraries=True)
         if r["name"].upper() == name.upper() or r["path"] == name or r["relativePath"] == name),
        None,
    )
    if not record:
        return api_error("Asset bibliothèque introuvable.", 404)

    source_path = record["fullPath"]
    return jsonify(cad_proxy(
        "cad/update_asset",
        {"blockName": record["name"], "sourcePath": source_path},
        error_prefix="Mise à jour du bloc impossible",
    ))


@cad_bp.route("/api/merge_assets", methods=["GET", "POST"])
def api_merge_assets():
    return api_error("La fusion d'assets n'est pas implémentée dans ce bridge.", 501)


@cad_bp.route("/api/scan_status", methods=["GET", "POST"])
def api_scan_status():
    from backend.helpers import scan_status_payload
    return jsonify(scan_status_payload())


@cad_bp.route("/api/scan_definitions_status", methods=["GET", "POST"])
def api_scan_definitions_status():
    from backend.helpers import definition_scan_status_payload
    return jsonify(definition_scan_status_payload())


@cad_bp.route("/api/scan_definitions_result", methods=["GET", "POST"])
def api_scan_definitions_result():
    return jsonify(cad_proxy("cad/scan_definitions_result", {}, method="GET", error_prefix="Lecture des résultats impossible"))


def _safe_excel_text(value: Any) -> Any:
    if value is None:
        return ""
    if isinstance(value, bool):
        return value
    if isinstance(value, (int, float)):
        num = float(value)
        return value if math.isfinite(num) else ""
    text = str(value)
    if text.startswith(("=", "+", "-", "@", "\t", "\r")):
        return f"'{text}"
    return text


def _to_finite_float(value: Any) -> float | None:
    if value is None or isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        num = float(value)
        return num if math.isfinite(num) else None
    text = str(value).strip()
    if not text:
        return None
    try:
        num = float(text.replace(",", "."))
        return num if math.isfinite(num) else None
    except ValueError:
        return None


def _extract_xyz(
    row: Any,
    fallback: dict[str, Any] | None = None,
) -> tuple[float | None, float | None, float | None]:
    if not isinstance(row, dict):
        if isinstance(fallback, dict):
            return _extract_xyz(fallback)
        return None, None, None

    nested = None
    for nested_key in ("position", "insertionPoint", "basePoint", "coords", "point"):
        candidate = row.get(nested_key)
        if isinstance(candidate, (dict, list, tuple)):
            nested = candidate
            break

    def pick_axis(flat_keys: tuple[str, ...], nested_idx: int) -> float | None:
        for k in flat_keys:
            if k in row:
                num = _to_finite_float(row.get(k))
                if num is not None:
                    return num
        if isinstance(nested, dict):
            for k in flat_keys:
                if k in nested:
                    num = _to_finite_float(nested.get(k))
                    if num is not None:
                        return num
        elif isinstance(nested, (list, tuple)) and len(nested) > nested_idx:
            num = _to_finite_float(nested[nested_idx])
            if num is not None:
                return num
        if isinstance(fallback, dict):
            for k in flat_keys:
                if k in fallback:
                    num = _to_finite_float(fallback.get(k))
                    if num is not None:
                        return num
        return None

    x = pick_axis(("x", "X", "posX", "positionX", "east", "Easting"), 0)
    y = pick_axis(("y", "Y", "posY", "positionY", "north", "Northing"), 1)
    z = pick_axis(("z", "Z", "posZ", "positionZ", "elevation", "Elevation"), 2)
    return x, y, z


def _handle_lookup_keys(handle: Any) -> list[str]:
    up = str(handle or "").strip().upper()
    if not up:
        return []
    stripped = up[2:] if up.startswith("0X") else up
    stripped = stripped.lstrip("0") or "0"
    keys = [up]
    if stripped != up:
        keys.append(stripped)
    return keys


def _normalize_handle_key(handle: Any) -> str:
    keys = _handle_lookup_keys(handle)
    return keys[-1] if keys else ""


def _resolve_block_coordinates(
    rows: list[Any] | None = None,
    *,
    include_xrefs: bool = False,
    active_file: str = "",
) -> tuple[list[dict[str, Any]], dict[str, dict[str, Any]], dict[str, dict[str, Any]]]:
    """Fetches per-instance and per-definition X, Y, Z insertion points from the CAD plugin."""
    instances: list[dict[str, Any]] = []
    first_by_name: dict[str, dict[str, Any]] = {}
    by_handle: dict[str, dict[str, Any]] = {}
    seen_keys: set[str] = set()

    def register_instance(item: Any, forced_name: str = "", forced_type: str = "") -> None:
        if not isinstance(item, dict):
            return
        name = str(
            forced_name
            or item.get("name")
            or item.get("blockName")
            or item.get("Bloc")
            or item.get("Name")
            or ""
        ).strip()
        handle = str(item.get("handle") or item.get("Handle") or "").strip()
        x, y, z = _extract_xyz(item)
        if x is None and y is None and z is None:
            return
        entry = {
            "handle": handle,
            "name": name,
            "displayName": str(item.get("displayName") or name),
            "layer": str(item.get("layer") or item.get("Layer") or item.get("Calque") or ""),
            "type": str(
                forced_type
                or item.get("type")
                or item.get("Type")
                or ("Dynamic" if item.get("dynamicName") else "Static")
            ),
            "isXRef": bool(item.get("isXRef") or item.get("isXref") or item.get("isXrefContent")),
            "x": x,
            "y": y,
            "z": 0.0 if z is None and x is not None and y is not None else z,
        }
        dedup = f"{_normalize_handle_key(handle)}|{name.lower()}|{entry['x']}|{entry['y']}|{entry['z']}"
        if dedup not in seen_keys:
            seen_keys.add(dedup)
            instances.append(entry)
        if name and name.lower() not in first_by_name:
            first_by_name[name.lower()] = {"x": entry["x"], "y": entry["y"], "z": entry["z"]}
        for hkey in _handle_lookup_keys(handle):
            by_handle[hkey] = entry

    try:
        raw = cad_proxy(
            "cad/get_block_insertion_points",
            {"includeXrefs": bool(include_xrefs), "allInstances": True},
            timeout=60.0,
            error_prefix="Lecture des coordonnées d'insertion impossible",
        )
        raw_items = (
            raw
            if isinstance(raw, list)
            else raw.get("items")
            if isinstance(raw, dict) and isinstance(raw.get("items"), list)
            else None
        )
        if raw_items is not None:
            for item in raw_items:
                register_instance(item)
        elif isinstance(raw, dict):
            for bname, pt in raw.items():
                if isinstance(pt, dict):
                    x, y, z = _extract_xyz(pt)
                    if x is not None or y is not None or z is not None:
                        first_by_name[str(bname).strip().lower()] = {
                            "x": x,
                            "y": y,
                            "z": 0.0 if z is None and x is not None and y is not None else z,
                        }
    except Exception:
        pass

    candidate_names: list[str] = []
    seen_candidates: set[str] = set()
    if isinstance(rows, list):
        for r in rows:
            if not isinstance(r, dict):
                continue
            bname = str(r.get("name") or r.get("blockName") or r.get("Bloc") or "").strip()
            if bname and bname.lower() not in seen_candidates:
                seen_candidates.add(bname.lower())
                candidate_names.append(bname)

    resolved_instance_names = {inst["name"].lower() for inst in instances if inst.get("name")}
    missing_names = [b for b in candidate_names if b.lower() not in resolved_instance_names]
    if missing_names:
        for bname in missing_names[:40]:
            try:
                details = cad_proxy(
                    "cad/get_block_details",
                    {
                        "name": bname,
                        "maxInstances": 5000,
                        **({"expectedDocument": active_file} if active_file else {}),
                    },
                    timeout=30.0,
                    error_prefix=f"Lecture des occurrences de {bname} impossible",
                )
                det_type = str(details.get("type") or "Static") if isinstance(details, dict) else "Static"
                det_instances = details.get("instances") if isinstance(details, dict) else None
                if isinstance(det_instances, list):
                    for inst in det_instances:
                        register_instance(inst, forced_name=bname, forced_type=det_type)
            except Exception:
                pass

    return instances, first_by_name, by_handle


def _normalize_coordinate_rows(raw_items: Any, default_type: str = "PolylineVertex") -> list[dict[str, Any]]:
    rows = raw_items if isinstance(raw_items, list) else ([raw_items] if isinstance(raw_items, dict) else [])
    normalized: list[dict[str, Any]] = []
    for item in rows:
        if not isinstance(item, dict):
            continue
        handle = str(item.get("handle") or item.get("Handle") or "")
        layer = str(item.get("layer") or item.get("Layer") or item.get("Calque") or "")
        ent_type = str(item.get("entityType") or item.get("type") or default_type)
        closed_val = item.get("closed")
        length_val = _to_finite_float(item.get("length"))

        nested_points = item.get("points") if isinstance(item.get("points"), list) else None
        if nested_points is not None:
            for idx, pt in enumerate(nested_points, start=1):
                px, py, pz = _extract_xyz(pt if isinstance(pt, dict) else {"point": pt})
                normalized.append({
                    "Handle": _safe_excel_text(handle),
                    "Type": _safe_excel_text(ent_type),
                    "Calque": _safe_excel_text(layer),
                    "Point": idx,
                    "X": px if px is not None else "",
                    "Y": py if py is not None else "",
                    "Z": pz if pz is not None else (0.0 if px is not None and py is not None else ""),
                    "Fermee": "Oui" if closed_val else ("Non" if closed_val is not None else ""),
                    "Longueur": length_val if length_val is not None else "",
                })
            continue

        x, y, z = _extract_xyz(item)
        pt_label = item.get("point") if not isinstance(item.get("point"), (dict, list, tuple)) else None
        if pt_label in (None, ""):
            pt_label = item.get("vertex") if item.get("vertex") not in (None, "") else item.get("index")
        normalized.append({
            "Handle": _safe_excel_text(handle),
            "Type": _safe_excel_text(ent_type),
            "Calque": _safe_excel_text(layer),
            "Point": _safe_excel_text(pt_label) if pt_label not in (None, "") else (len(normalized) + 1),
            "X": x if x is not None else "",
            "Y": y if y is not None else "",
            "Z": z if z is not None else (0.0 if x is not None and y is not None else ""),
            "Fermee": "Oui" if closed_val else ("Non" if closed_val is not None else ""),
            "Longueur": length_val if length_val is not None else "",
        })
    return normalized


def _autofit_openpyxl_sheet(ws: Any) -> None:
    if ws.max_row >= 1 and ws.max_column >= 1:
        ws.freeze_panes = "A2"
        ws.auto_filter.ref = ws.dimensions
    for column in ws.columns:
        column_letter = column[0].column_letter
        max_len = max((len(str(cell.value or "")) for cell in column), default=10)
        ws.column_dimensions[column_letter].width = min(max(max_len + 2, 12), 44)


@cad_bp.route("/api/export_to_excel", methods=["GET", "POST"])
def api_export_to_excel():
    req_data = request.json or {}
    rows = req_data.get("data")
    if rows is None:
        rows = req_data.get("rows")
    rows = rows or []
    if not isinstance(rows, list):
        return api_error("Données d'export invalides.", 400)

    custom_path = str(req_data.get("filepath") or req_data.get("directory") or "").strip()
    active_file = str(req_data.get("activeFile") or "").strip()

    def row_has_point_coords(r: Any) -> bool:
        if not isinstance(r, dict):
            return False
        if any(k in r for k in ("point", "vertex", "distance", "segmentType", "bulge", "radius")):
            return True
        rx, ry, _ = _extract_xyz(r)
        has_count = "count" in r or "Quantite" in r or "total" in r
        return (rx is not None or ry is not None) and not has_count

    is_point_rows = bool(rows) and any(row_has_point_coords(r) for r in rows)

    if custom_path:
        if custom_path.lower().endswith((".csv", ".xlsx")):
            filepath = os.path.abspath(custom_path)
            export_dir = os.path.dirname(filepath)
        else:
            export_dir = os.path.abspath(custom_path)
            prefix = "implantation_polyligne" if is_point_rows else "block_counts"
            filepath = os.path.join(export_dir, f"{prefix}_{datetime.now():%Y%m%d_%H%M%S}.csv")
    else:
        export_dir = os.path.join(BASE_DIR, "library_source", "exports")
        prefix = "implantation_polyligne" if is_point_rows else "block_counts"
        filepath = os.path.join(export_dir, f"{prefix}_{datetime.now():%Y%m%d_%H%M%S}.csv")

    if not is_safe_browse_path(export_dir):
        return api_error("Enregistrement refusé : dossier système protégé.", 403)
    os.makedirs(export_dir, exist_ok=True)

    is_xlsx = filepath.lower().endswith(".xlsx")
    try:
        if is_point_rows:
            include_handle = any(isinstance(r, dict) and r.get("handle") for r in rows)
            include_layer = any(isinstance(r, dict) and (r.get("layer") or r.get("Calque")) for r in rows)
            headers = []
            if include_handle:
                headers.append("Handle")
            if include_layer:
                headers.append("Calque")
            headers.extend(["Point", "X", "Y", "Z", "Distance cumulée", "Type Segment", "Bulge", "Rayon"])

            out_rows: list[list[Any]] = []
            for idx, item in enumerate(rows, start=1):
                if not isinstance(item, dict):
                    continue
                px, py, pz = _extract_xyz(item)
                dist_val = _to_finite_float(item.get("distance") if "distance" in item else item.get("dist"))
                bulge_val = _to_finite_float(item.get("bulge"))
                rad_val = _to_finite_float(item.get("radius"))
                pt_label = item.get("point") if not isinstance(item.get("point"), (dict, list, tuple)) else None
                if pt_label in (None, ""):
                    pt_label = item.get("label") or item.get("name") or item.get("vertex") or f"P{idx}"
                row_vals: list[Any] = []
                if include_handle:
                    row_vals.append(_safe_excel_text(item.get("handle", "")))
                if include_layer:
                    row_vals.append(_safe_excel_text(item.get("layer") or item.get("Calque") or ""))
                row_vals.extend([
                    _safe_excel_text(pt_label),
                    px if px is not None else "",
                    py if py is not None else "",
                    pz if pz is not None else (0.0 if px is not None and py is not None else ""),
                    dist_val if dist_val is not None else 0.0,
                    _safe_excel_text(item.get("segmentType", "Line")),
                    bulge_val if bulge_val is not None else 0.0,
                    rad_val if rad_val is not None else "",
                ])
                out_rows.append(row_vals)
            extra_instances: list[dict[str, Any]] = []
            sheet_title = "Points_Mesures"
        else:
            has_xref = any(
                isinstance(r, dict) and (r.get("isXRef") or r.get("isXref") or r.get("isXrefContent"))
                for r in rows
            )
            instances, first_by_name, by_handle = _resolve_block_coordinates(
                rows,
                include_xrefs=has_xref,
                active_file=active_file,
            )
            include_handle = any(isinstance(r, dict) and r.get("handle") for r in rows)
            include_layer = any(isinstance(r, dict) and (r.get("layer") or r.get("Calque")) for r in rows)
            headers = []
            if include_handle:
                headers.append("Handle")
            headers.extend(["Nom du bloc", "Quantité", "Type"])
            if include_layer:
                headers.append("Calque")
            headers.extend(["X", "Y", "Z"])

            exported_names: set[str] = set()
            out_rows = []
            for item in rows:
                if not isinstance(item, dict):
                    continue
                bname = str(item.get("name") or item.get("blockName") or item.get("Bloc") or "").strip()
                if bname:
                    exported_names.add(bname.lower())
                handle_key = _normalize_handle_key(item.get("handle") or item.get("Handle"))
                fb = by_handle.get(handle_key) if handle_key else first_by_name.get(bname.lower())
                bx, by, bz = _extract_xyz(item, fallback=fb)
                row_vals = []
                if include_handle:
                    row_vals.append(_safe_excel_text(item.get("handle") or item.get("Handle") or ""))
                row_vals.extend([
                    _safe_excel_text(bname),
                    item.get("count", 0),
                    _safe_excel_text(item.get("type", "Static")),
                ])
                if include_layer:
                    row_vals.append(_safe_excel_text(item.get("layer") or item.get("Calque") or (fb or {}).get("layer") or ""))
                row_vals.extend([
                    bx if bx is not None else "",
                    by if by is not None else "",
                    bz if bz is not None else (0.0 if bx is not None and by is not None else ""),
                ])
                out_rows.append(row_vals)
            extra_instances = [
                inst for inst in instances
                if not exported_names or inst.get("name", "").lower() in exported_names
            ]
            sheet_title = "Blocs"

        if is_xlsx:
            from openpyxl import Workbook
            from openpyxl.styles import Font

            wb = Workbook()
            ws = wb.active
            ws.title = sheet_title
            ws.append(headers)
            for cell in ws[1]:
                cell.font = Font(bold=True)
            for r in out_rows:
                ws.append(r)
            _autofit_openpyxl_sheet(ws)

            if extra_instances:
                occ_ws = wb.create_sheet("Occurrences_XYZ")
                occ_ws.append(["Handle", "Nom du bloc", "Calque", "Type", "X", "Y", "Z", "XRef"])
                for cell in occ_ws[1]:
                    cell.font = Font(bold=True)
                for inst in extra_instances:
                    occ_ws.append([
                        _safe_excel_text(inst.get("handle")),
                        _safe_excel_text(inst.get("name")),
                        _safe_excel_text(inst.get("layer")),
                        _safe_excel_text(inst.get("type")),
                        inst.get("x"),
                        inst.get("y"),
                        inst.get("z"),
                        "Oui" if inst.get("isXRef") else "Non",
                    ])
                _autofit_openpyxl_sheet(occ_ws)

            wb.save(filepath)
        else:
            with open(filepath, 'w', encoding='utf-8-sig', newline='') as handle:
                writer = csv.writer(handle, delimiter=';')
                writer.writerow(headers)
                for r in out_rows:
                    writer.writerow(r)
    except Exception as err:
        return api_error(f"Export {'XLSX' if is_xlsx else 'CSV'} impossible : {err}")
    return jsonify({"success": True, "path": filepath, "rows": len(out_rows)})


@cad_bp.route("/api/run_block_count_selection", methods=["GET", "POST"])
def api_run_block_count_selection():
    return jsonify(cad_proxy("cad/run_block_count_selection", {}, timeout=180.0, error_prefix="Comptage de la sélection impossible"))


@cad_bp.route("/api/colorize_selected_blocks", methods=["GET", "POST"])
def api_colorize_selected_blocks():
    req_data = request.json or {}
    return jsonify(cad_proxy(
        "cad/colorize_selected_blocks",
        req_data,
        timeout=180.0,
        error_prefix="Coloration des blocs sélectionnés impossible",
    ))


@cad_bp.route("/api/search_drawing", methods=["POST"])
def api_search_drawing():
    req_data = request.json or {}
    return jsonify(cad_proxy(
        "cad/search_drawing",
        req_data,
        timeout=120.0,
        error_prefix="Recherche dans le dessin impossible",
    ))


@cad_bp.route("/api/zoom_entity", methods=["POST"])
def api_zoom_entity():
    req_data = request.json or {}
    return jsonify(cad_proxy(
        "cad/zoom_entity",
        req_data,
        timeout=30.0,
        error_prefix="Zoom automatique sur l'élément impossible",
    ))


@cad_bp.route("/api/create_cad_table", methods=["GET", "POST"])
def api_create_cad_table():
    req_data = request.json or {}
    return jsonify(cad_proxy(
        "cad/create_cad_table",
        req_data,
        timeout=125.0,
        error_prefix="Création de table AutoCAD impossible",
    ))


@cad_bp.route("/api/create_implantation_table", methods=["POST"])
def api_create_implantation_table():
    req_data = request.json or {}
    return jsonify(cad_proxy(
        "cad/create_implantation_table",
        req_data,
        timeout=125.0,
        error_prefix="Création du tableau d'implantation impossible",
    ))


@cad_bp.route("/api/distribute_blocks_polyline", methods=["POST"])
def api_distribute_blocks_polyline():
    req_data = request.json or {}
    return jsonify(cad_proxy(
        "cad/distribute_blocks_polyline",
        req_data,
        timeout=120.0,
        error_prefix="Calepinage sur polyligne impossible",
    ))


@cad_bp.route("/api/get_layer_takeoff", methods=["GET", "POST"])
def api_get_layer_takeoff():
    req_data = request.json or {}
    return jsonify(cad_proxy(
        "cad/get_layer_takeoff",
        req_data,
        timeout=60.0,
        error_prefix="Calcul du métré par calque impossible",
    ))


@cad_bp.route("/api/place_takeoff_mleader", methods=["POST"])
def api_place_takeoff_mleader():
    req_data = request.json or {}
    return jsonify(cad_proxy(
        "cad/place_takeoff_mleader",
        req_data,
        timeout=125.0,
        error_prefix="Placement du MLeader métré impossible",
    ))


@cad_bp.route("/api/sync_takeoff_mleaders", methods=["POST"])
def api_sync_takeoff_mleaders():
    req_data = request.json or {}
    return jsonify(cad_proxy(
        "cad/sync_takeoff_mleaders",
        req_data,
        timeout=60.0,
        error_prefix="Synchronisation des MLeaders métré impossible",
    ))


@cad_bp.route("/api/delete_takeoff_mleaders", methods=["POST"])
def api_delete_takeoff_mleaders():
    req_data = request.json or {}
    return jsonify(cad_proxy(
        "cad/delete_takeoff_mleaders",
        req_data,
        timeout=60.0,
        error_prefix="Suppression des MLeaders métré impossible",
    ))


@cad_bp.route("/api/export_counter_excel", methods=["GET", "POST"])
def api_export_counter_excel():
    req_data = request.json or {}
    counts_data = req_data.get("data") or req_data.get("rows") or []
    settings = req_data.get("settings") or {}
    active_file = str(req_data.get("activeFile") or "").strip()

    title = str(settings.get("title", "Rapport de Comptage de Blocs"))
    header_name = str(settings.get("headerName", "Nom du Bloc"))
    header_count = str(settings.get("headerCount", "Quantité"))
    header_type = str(settings.get("headerType", "Type"))
    save_path = str(req_data.get("savePath") or req_data.get("filepath") or "").strip()
    fmt = str(req_data.get("format") or settings.get("format") or "").strip().lower()

    has_xref = any(
        isinstance(item, dict) and (item.get("isXRef") or item.get("isXref") or item.get("isXrefContent"))
        for item in counts_data
    )
    instances, first_by_name, _ = _resolve_block_coordinates(
        counts_data,
        include_xrefs=has_xref,
        active_file=active_file,
    )

    try:
        if save_path:
            filepath = os.path.abspath(save_path)
            expo_dir = os.path.dirname(filepath)
        else:
            home_dir = os.path.expanduser('~')
            expo_dir = os.path.join(home_dir, 'AutoCAD_KJL_Exports')
            ext = 'xlsx' if fmt == 'xlsx' else 'csv'
            filepath = os.path.join(expo_dir, f'counts_report.{ext}')

        if not is_safe_browse_path(os.path.abspath(expo_dir)):
            return api_error("Enregistrement refusé : dossier système protégé.", 403)
        os.makedirs(expo_dir, exist_ok=True)

        exported_names: set[str] = set()
        resolved_rows: list[list[Any]] = []
        for item in counts_data:
            if not isinstance(item, dict):
                continue
            bname = str(item.get('name') or item.get('blockName') or '').strip()
            if bname:
                exported_names.add(bname.lower())
            bx, by, bz = _extract_xyz(item, fallback=first_by_name.get(bname.lower()))
            resolved_rows.append([
                _safe_excel_text(bname),
                item.get('count', 0),
                _safe_excel_text(item.get('type', 'Static')),
                bx if bx is not None else "",
                by if by is not None else "",
                bz if bz is not None else (0.0 if bx is not None and by is not None else ""),
            ])

        filtered_instances = [
            inst for inst in instances
            if not exported_names or inst.get("name", "").lower() in exported_names
        ]

        if filepath.lower().endswith('.xlsx'):
            from openpyxl import Workbook
            from openpyxl.styles import Font

            wb = Workbook()
            ws = wb.active
            ws.title = "Comptage"
            ws.append([header_name, header_count, header_type, "X", "Y", "Z"])
            for cell in ws[1]:
                cell.font = Font(bold=True)
            for row_vals in resolved_rows:
                ws.append(row_vals)
            _autofit_openpyxl_sheet(ws)

            if filtered_instances:
                occ = wb.create_sheet("Occurrences_XYZ")
                occ.append(["Handle", header_name, "Calque", header_type, "X", "Y", "Z", "XRef"])
                for cell in occ[1]:
                    cell.font = Font(bold=True)
                for inst in filtered_instances:
                    occ.append([
                        _safe_excel_text(inst.get("handle")),
                        _safe_excel_text(inst.get("name")),
                        _safe_excel_text(inst.get("layer")),
                        _safe_excel_text(inst.get("type")),
                        inst.get("x"),
                        inst.get("y"),
                        inst.get("z"),
                        "Oui" if inst.get("isXRef") else "Non",
                    ])
                _autofit_openpyxl_sheet(occ)

            wb.save(filepath)
        else:
            with open(filepath, 'w', encoding='utf-8-sig', newline='') as f:
                writer = csv.writer(f, delimiter=';')
                writer.writerow([_safe_excel_text(title)])
                writer.writerow([])
                writer.writerow([header_name, header_count, header_type, "X", "Y", "Z"])
                for row_vals in resolved_rows:
                    writer.writerow(row_vals)

        display_path = filepath.replace('/', '\\') if sys.platform == "win32" else filepath
        return jsonify({"success": True, "path": display_path, "rows": len(resolved_rows)})
    except Exception as e:
        return api_error(f"Export du comptage impossible : {e}")


# =========================================================================
# LABEL & ANNOTATION OPERATIONS
# =========================================================================

@cad_bp.route("/api/fetch_mleader_styles", methods=["GET", "POST"])
def api_fetch_mleader_styles():
    return jsonify(cad_proxy("cad/fetch_mleader_styles", {}, error_prefix="Lecture des styles MLeader impossible"))


@cad_bp.route("/api/start_coordinate_labeling", methods=["GET", "POST"])
def api_start_coordinate_labeling():
    req_data = request.json or {}
    return jsonify(cad_proxy("cad/start_coordinate_labeling", req_data, error_prefix="Étiquetage des coordonnées impossible"))


@cad_bp.route("/api/update_label_live", methods=["GET", "POST"])
def api_update_label_live():
    req_data = request.json or {}
    return jsonify(cad_proxy("cad/update_label_live", req_data, error_prefix="Mise à jour de l'étiquette impossible"))


@cad_bp.route("/api/get_block_label_set", methods=["POST"])
def api_get_block_label_set():
    req_data = request.json or {}
    return jsonify(cad_proxy("cad/get_block_label_set", req_data, error_prefix="Lecture des libellés de blocs impossible"))


@cad_bp.route("/api/create_block_labels", methods=["POST"])
def api_create_block_labels():
    req_data = request.json or {}
    return jsonify(cad_proxy("cad/create_block_labels", req_data, timeout=120.0, error_prefix="Création des libellés impossible"))


@cad_bp.route("/api/update_block_labels_live", methods=["POST"])
def api_update_block_labels_live():
    req_data = request.json or {}
    return jsonify(cad_proxy("cad/update_block_labels_live", req_data, timeout=120.0, error_prefix="Mise à jour des libellés impossible"))


@cad_bp.route("/api/delete_block_label_set", methods=["POST"])
def api_delete_block_label_set():
    req_data = request.json or {}
    return jsonify(cad_proxy("cad/delete_block_label_set", req_data, timeout=120.0, error_prefix="Suppression des libellés impossible"))


# =========================================================================
# DOCUMENT MANAGEMENT
# =========================================================================

@cad_bp.route("/api/get_block_insertion_points", methods=["GET", "POST"])
def api_get_block_insertion_points():
    req_data = request.get_json(silent=True) or {}
    return jsonify(cad_proxy("cad/get_block_insertion_points", req_data, error_prefix="Lecture des points d'insertion impossible"))


@cad_bp.route("/api/get_open_documents", methods=["GET", "POST"])
def api_get_open_documents():
    with STATE_LOCK:
        return jsonify(list(WATCHDOG_STATE.get("open_documents") or []))


@cad_bp.route("/api/activate_document", methods=["GET", "POST"])
def api_activate_document():
    req_data = request.json or {}
    target = str(req_data.get("file", "")).strip()
    if not target:
        return api_error("Nom de dessin manquant.", 400)

    target_port = req_data.get("port")
    if target_port is not None:
        try:
            from cad_plugin_client import set_active_plugin_url
            set_active_plugin_url(int(target_port))
        except Exception:
            pass

    res = cad_proxy("cad/activate_document", {"file": target}, error_prefix="Activation du dessin impossible")
    try:
        from cad_plugin_client import discover_running_cad_instances, fetch_plugin_state
        from backend.state import _sync_watchdog_from_snapshot
        instances = discover_running_cad_instances(timeout=0.35)
        snap = fetch_plugin_state(timeout=2.0)
        if not snap.get("active_document") and res.get("active_document"):
            snap["active_document"] = res.get("active_document")
            snap["document_path"] = res.get("document_path")
        _sync_watchdog_from_snapshot(snap, instances=instances)
    except Exception:
        pass
    return jsonify(res)


@cad_bp.route("/api/get_drawing_stats", methods=["GET", "POST"])
def api_get_drawing_stats():
    return jsonify(cad_proxy("cad/get_drawing_stats", {}, error_prefix="Statistiques du dessin impossibles"))


# =========================================================================
# XLSX EXPORT OPERATIONS
# =========================================================================

@cad_bp.route("/api/choose_save_path", methods=["GET", "POST"])
def api_choose_save_path():
    """Native Windows 'Save as' dialog. Cancellation is explicit, never a fallback."""
    req_data = request.json or {}
    default_name = str(req_data.get("defaultName") or "export.xlsx")
    if not default_name.lower().endswith(".xlsx"):
        default_name += ".xlsx"
    initial_dir = str(req_data.get("initialDir") or "").strip()
    if initial_dir and not os.path.isdir(initial_dir):
        return api_error(f"Dossier initial introuvable : {initial_dir}", 400)

    try:
        import win32con
        import win32gui

        flags = (
            win32con.OFN_EXPLORER
            | win32con.OFN_OVERWRITEPROMPT
            | win32con.OFN_PATHMUSTEXIST
            | win32con.OFN_HIDEREADONLY
            | win32con.OFN_NOCHANGEDIR
        )
        try:
            chosen, _custom_filter, _flags = win32gui.GetSaveFileNameW(
                InitialDir=initial_dir,
                Flags=flags,
                File=default_name,
                DefExt="xlsx",
                Title=str(req_data.get("title") or "Enregistrer le classeur"),
                Filter="Classeur Excel (*.xlsx)\0*.xlsx\0",
                FilterIndex=1,
            )
        except Exception as err:
            args = getattr(err, "args", ())
            if len(args) >= 2 and args[0] == 0 and args[1] == "GetSaveFileNameW":
                return jsonify({"success": True, "cancelled": True, "path": None})
            raise
    except Exception as err:
        return api_error(f"Boîte d'enregistrement indisponible : {err}")

    if not chosen:
        return jsonify({"success": True, "cancelled": True, "path": None})
    chosen = str(chosen)
    if not chosen.lower().endswith(".xlsx"):
        chosen += ".xlsx"
    return jsonify({"success": True, "cancelled": False, "path": os.path.abspath(chosen)})


@cad_bp.route("/api/choose_save_path_csv", methods=["GET", "POST"])
def api_choose_save_path_csv():
    """Native Windows 'Save as' dialog for CSV files."""
    req_data = request.json or {}
    default_name = str(req_data.get("defaultName") or "export.csv")
    if not default_name.lower().endswith(".csv"):
        default_name += ".csv"
    initial_dir = str(req_data.get("initialDir") or "").strip()
    if initial_dir and not os.path.isdir(initial_dir):
        return api_error(f"Dossier initial introuvable : {initial_dir}", 400)

    try:
        import win32con
        import win32gui

        flags = (
            win32con.OFN_EXPLORER
            | win32con.OFN_OVERWRITEPROMPT
            | win32con.OFN_PATHMUSTEXIST
            | win32con.OFN_HIDEREADONLY
            | win32con.OFN_NOCHANGEDIR
        )
        try:
            chosen, _custom_filter, _flags = win32gui.GetSaveFileNameW(
                InitialDir=initial_dir,
                Flags=flags,
                File=default_name,
                DefExt="csv",
                Title=str(req_data.get("title") or "Enregistrer le fichier CSV"),
                Filter="Fichiers CSV (*.csv)\0*.csv\0Tous les fichiers (*.*)\0*.*\0",
                FilterIndex=1,
            )
        except Exception as err:
            args = getattr(err, "args", ())
            if len(args) >= 2 and args[0] == 0 and args[1] == "GetSaveFileNameW":
                return jsonify({"success": True, "cancelled": True, "path": None})
            raise
    except Exception as err:
        return api_error(f"Boîte d'enregistrement indisponible : {err}")

    if not chosen:
        return jsonify({"success": True, "cancelled": True, "path": None})
    chosen = str(chosen)
    if not chosen.lower().endswith(".csv"):
        chosen += ".csv"
    return jsonify({"success": True, "cancelled": False, "path": os.path.abspath(chosen)})


@cad_bp.route("/api/export_blocks_xlsx", methods=["GET", "POST"])
def api_export_blocks_xlsx():
    """Writes the real block inventory with X, Y, Z insertion coordinates to an explicitly chosen .xlsx file."""
    req_data = request.json or {}
    rows = req_data.get("rows") or []
    save_path = str(req_data.get("savePath") or "").strip()
    active_file = str(req_data.get("activeFile") or "").strip()
    if not isinstance(rows, list):
        return api_error("Données d'export invalides.", 400)
    if not save_path:
        return api_error("Aucun emplacement d'enregistrement fourni.", 400)
    if not save_path.lower().endswith(".xlsx"):
        return api_error("Le fichier doit porter l'extension .xlsx.", 400)
    parent = os.path.dirname(os.path.abspath(save_path))
    if not os.path.isdir(parent):
        return api_error(f"Dossier d'enregistrement introuvable : {parent}", 400)
    if not is_safe_browse_path(parent):
        return api_error("Enregistrement refusé : dossier système protégé.", 403)

    has_xref = any(
        isinstance(r, dict) and (r.get("isXRef") or r.get("isXref") or r.get("isXrefContent"))
        for r in rows
    )
    instances, first_by_name, _ = _resolve_block_coordinates(
        rows,
        include_xrefs=has_xref,
        active_file=active_file,
    )

    try:
        from openpyxl import Workbook
        from openpyxl.styles import Font

        workbook = Workbook()
        sheet = workbook.active
        sheet.title = "Blocs"
        headers = ["Nom du bloc", "Type", "Instances", "Utilisé", "XRef", "X", "Y", "Z", "Chemin"]
        sheet.append(headers)
        for cell in sheet[1]:
            cell.font = Font(bold=True)

        exported_names: set[str] = set()
        for row in rows:
            if not isinstance(row, dict):
                continue
            bname = str(row.get("name") or "").strip()
            if bname:
                exported_names.add(bname.lower())
            bx, by, bz = _extract_xyz(row, fallback=first_by_name.get(bname.lower()))
            sheet.append([
                _safe_excel_text(bname),
                _safe_excel_text(row.get("type") or ""),
                row.get("count", 0),
                "Oui" if row.get("isUsed") else "Non",
                "Oui" if (row.get("isXRef") or row.get("isXref") or row.get("isXrefContent")) else "Non",
                bx if bx is not None else "",
                by if by is not None else "",
                bz if bz is not None else (0.0 if bx is not None and by is not None else ""),
                _safe_excel_text(row.get("path") or ""),
            ])
        _autofit_openpyxl_sheet(sheet)

        filtered_instances = [
            inst for inst in instances
            if not exported_names or inst.get("name", "").lower() in exported_names
        ]
        if filtered_instances:
            occ_sheet = workbook.create_sheet("Occurrences_XYZ")
            occ_sheet.append(["Handle", "Nom du bloc", "Calque", "Type", "X", "Y", "Z", "XRef"])
            for cell in occ_sheet[1]:
                cell.font = Font(bold=True)
            for inst in filtered_instances:
                occ_sheet.append([
                    _safe_excel_text(inst.get("handle")),
                    _safe_excel_text(inst.get("name")),
                    _safe_excel_text(inst.get("layer")),
                    _safe_excel_text(inst.get("type")),
                    inst.get("x"),
                    inst.get("y"),
                    inst.get("z"),
                    "Oui" if inst.get("isXRef") else "Non",
                ])
            _autofit_openpyxl_sheet(occ_sheet)

        summary = workbook.create_sheet("Résumé")
        summary.append(["Dessin", _safe_excel_text(active_file)])
        summary.append(["Blocs exportés", len(rows)])
        summary.append(["Occurrences X/Y/Z", len(filtered_instances)])
        summary.append(["Instances", sum(int(r.get("count") or 0) for r in rows if isinstance(r, dict))])
        summary.append(["Dynamiques", sum(1 for r in rows if isinstance(r, dict) and r.get("type") == "Dynamic")])
        summary.append(["XRef", sum(1 for r in rows if isinstance(r, dict) and (r.get("isXRef") or r.get("isXref")))])
        for cell in summary["A"]:
            cell.font = Font(bold=True)

        workbook.save(save_path)
        return jsonify({
            "success": True,
            "path": save_path,
            "rows": len(rows),
            "instancesExported": len(filtered_instances),
        })
    except Exception as err:
        return api_error(f"Export XLSX impossible : {err}")


@cad_bp.route("/api/export_block_instances_xlsx", methods=["POST"])
def api_export_block_instances_xlsx():
    req_data = request.json or {}
    rows = req_data.get("rows") or []
    block_name = str(req_data.get("blockName") or "").strip()
    save_path = str(req_data.get("savePath") or "").strip()
    if not isinstance(rows, list) or not block_name:
        return api_error("Type de bloc ou données d'export invalides.", 400)
    if not save_path or not save_path.lower().endswith(".xlsx"):
        return api_error("Choisissez un emplacement de fichier .xlsx.", 400)
    parent = os.path.dirname(os.path.abspath(save_path))
    if not os.path.isdir(parent):
        return api_error(f"Dossier d'enregistrement introuvable : {parent}", 400)
    if not is_safe_browse_path(parent):
        return api_error("Enregistrement refusé : dossier système protégé.", 403)

    def safe_excel_text(value):
        text = str(value or "")
        return f"'{text}" if text.startswith(("=", "+", "-", "@")) else text

    def extract_attr_map(row):
        raw_attrs = row.get("attributes")
        mapping = {}
        if isinstance(raw_attrs, dict):
            for k, v in raw_attrs.items():
                key = str(k or "").strip()
                if key:
                    mapping[key] = "" if v is None else str(v)
        elif isinstance(raw_attrs, list):
            for item in raw_attrs:
                if isinstance(item, dict):
                    key = str(item.get("tag") or "").strip()
                    if key:
                        mapping[key] = "" if item.get("text") is None else str(item.get("text"))
        return mapping

    def extract_dyn_map(row):
        raw_dyn = row.get("dynamicProperties")
        mapping = {}
        if isinstance(raw_dyn, dict):
            for k, v in raw_dyn.items():
                key = str(k or "").strip()
                if key:
                    mapping[key] = "" if v is None else str(v)
        elif isinstance(raw_dyn, list):
            for item in raw_dyn:
                if isinstance(item, dict):
                    key = str(item.get("name") or "").strip()
                    if key and item.get("show", True) and not item.get("readOnly", False):
                        mapping[key] = "" if item.get("value") is None else str(item.get("value"))
        return mapping

    try:
        from openpyxl import Workbook
        from openpyxl.styles import Font, PatternFill

        attr_tags = []
        seen_attr_tags = set()
        dyn_names = []
        seen_dyn_names = set()
        parsed_rows = []
        for row in rows:
            if not isinstance(row, dict):
                continue
            attr_map = extract_attr_map(row)
            dyn_map = extract_dyn_map(row)
            for tag in attr_map:
                if tag not in seen_attr_tags:
                    seen_attr_tags.add(tag)
                    attr_tags.append(tag)
            for dname in dyn_map:
                if dname not in seen_dyn_names:
                    seen_dyn_names.add(dname)
                    dyn_names.append(dname)
            parsed_rows.append((row, attr_map, dyn_map))

        headers = [
            "Handle", "Bloc", "Calque", "X", "Y", "Z", "Rotation (degrés)",
            "Échelle X", "Échelle Y", "Échelle Z",
            *[f"ATTR:{tag}" for tag in attr_tags],
            *[f"DYN:{dname}" for dname in dyn_names],
        ]
        workbook = Workbook()
        sheet = workbook.active
        sheet.title = "Occurrences"
        sheet.append(headers)
        for cell in sheet[1]:
            cell.font = Font(bold=True, color="FFFFFF")
            cell.fill = PatternFill("solid", fgColor="0F766E")

        active_file = str(req_data.get("activeFile") or "").strip()
        needs_cad_lookup = any(
            _extract_xyz(r)[0] is None or _extract_xyz(r)[1] is None
            for r, _, _ in parsed_rows
        )
        by_handle: dict[str, dict[str, Any]] = {}
        if needs_cad_lookup:
            _, _, by_handle = _resolve_block_coordinates(
                [{"name": block_name}],
                include_xrefs=bool(req_data.get("includeXrefs")),
                active_file=active_file,
            )

        for row, attr_map, dyn_map in parsed_rows:
            handle_key = _normalize_handle_key(row.get("handle") or row.get("Handle"))
            rx, ry, rz = _extract_xyz(row, fallback=by_handle.get(handle_key))
            sheet.append([
                _safe_excel_text(row.get("handle")),
                _safe_excel_text(block_name),
                _safe_excel_text(row.get("layer")),
                rx if rx is not None else 0,
                ry if ry is not None else 0,
                rz if rz is not None else 0,
                row.get("rotationDegrees") if row.get("rotationDegrees") is not None else float(row.get("rotation") or 0) * 180 / 3.141592653589793,
                row.get("scaleX", 1),
                row.get("scaleY", 1),
                row.get("scaleZ", 1),
                *[_safe_excel_text(attr_map.get(tag, "")) for tag in attr_tags],
                *[_safe_excel_text(dyn_map.get(dname, "")) for dname in dyn_names],
            ])

        _autofit_openpyxl_sheet(sheet)

        summary = workbook.create_sheet("Résumé")
        summary.append(["Dessin", _safe_excel_text(active_file)])
        summary.append(["Bloc", _safe_excel_text(block_name)])
        summary.append(["Occurrences exportées", len(parsed_rows)])
        summary.append(["Colonnes d'attributs", len(attr_tags)])
        summary.append(["Paramètres dynamiques", len(dyn_names)])
        for cell in summary["A"]:
            cell.font = Font(bold=True)

        workbook.save(save_path)
        return jsonify({"success": True, "path": save_path, "rows": len(parsed_rows)})
    except Exception as err:
        return api_error(f"Export des occurrences impossible : {err}")


@cad_bp.route("/api/export_counter_xlsx", methods=["GET", "POST"])
def api_export_counter_xlsx():
    """Builds the Block Counter workbook with X, Y, Z insertion coordinates and returns it as a downloadable file."""
    req_data = request.json or {}
    rows = req_data.get("rows") or []
    active_file = str(req_data.get("activeFile") or "").strip()
    if not isinstance(rows, list):
        return api_error("Données de comptage invalides.", 400)

    has_xref = any(
        isinstance(r, dict) and (r.get("isXRef") or r.get("isXref") or r.get("isXrefContent"))
        for r in rows
    )
    instances, first_by_name, _ = _resolve_block_coordinates(
        rows,
        include_xrefs=bool(req_data.get("includeXrefs") or has_xref),
        active_file=active_file,
    )

    try:
        from openpyxl import Workbook
        from openpyxl.styles import Font

        workbook = Workbook()
        sheet = workbook.active
        sheet.title = "Comptage"
        sheet.append(["Nom du bloc", "Quantité", "Type", "X", "Y", "Z"])
        for cell in sheet[1]:
            cell.font = Font(bold=True)

        total = 0
        dynamic_count = 0
        exported_names: set[str] = set()
        for row in rows:
            if not isinstance(row, dict):
                continue
            name = str(row.get("name") or row.get("blockName") or "").strip()
            if not name:
                continue
            exported_names.add(name.lower())
            try:
                count = int(row.get("count") or 0)
            except (TypeError, ValueError):
                count = 0
            block_type = "Dynamic" if row.get("type") == "Dynamic" else "Static"
            bx, by, bz = _extract_xyz(row, fallback=first_by_name.get(name.lower()))
            sheet.append([
                _safe_excel_text(name),
                count,
                block_type,
                bx if bx is not None else "",
                by if by is not None else "",
                bz if bz is not None else (0.0 if bx is not None and by is not None else ""),
            ])
            total += count
            if block_type == "Dynamic":
                dynamic_count += 1

        _autofit_openpyxl_sheet(sheet)
        sheet.column_dimensions["A"].width = 48

        filtered_instances = [
            inst for inst in instances
            if not exported_names or inst.get("name", "").lower() in exported_names
        ]
        if filtered_instances:
            occ_sheet = workbook.create_sheet("Occurrences_XYZ")
            occ_sheet.append(["Handle", "Nom du bloc", "Calque", "Type", "X", "Y", "Z", "XRef"])
            for cell in occ_sheet[1]:
                cell.font = Font(bold=True)
            for inst in filtered_instances:
                occ_sheet.append([
                    _safe_excel_text(inst.get("handle")),
                    _safe_excel_text(inst.get("name")),
                    _safe_excel_text(inst.get("layer")),
                    _safe_excel_text(inst.get("type")),
                    inst.get("x"),
                    inst.get("y"),
                    inst.get("z"),
                    "Oui" if inst.get("isXRef") else "Non",
                ])
            _autofit_openpyxl_sheet(occ_sheet)

        summary = workbook.create_sheet("Résumé")
        summary.append(["Dessin", _safe_excel_text(active_file)])
        summary.append(["Blocs exportés", sheet.max_row - 1])
        summary.append(["Occurrences X/Y/Z", len(filtered_instances)])
        summary.append(["Instances", total])
        summary.append(["Dynamiques", dynamic_count])
        summary.append(["Statiques", sheet.max_row - 1 - dynamic_count])
        for cell in summary["A"]:
            cell.font = Font(bold=True)

        output = BytesIO()
        workbook.save(output)
        output.seek(0)
        safe_name = os.path.splitext(os.path.basename(active_file or "blocs"))[0]
        safe_name = "".join(char if char.isalnum() or char in "-_" else "_" for char in safe_name)[:60]
        return send_file(
            output,
            mimetype="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            as_attachment=True,
            download_name=f"{safe_name or 'blocs'}_comptage_blocs.xlsx",
        )
    except Exception as err:
        return api_error(f"Export XLSX du comptage impossible : {err}")


# =========================================================================
# WBLOCK EXPORT
# =========================================================================

def _wblock_export_path(block_name, export_dir=None):
    """
    Resolves a real user-selected export directory.

    No silent fallback: when a path is supplied it must already exist and be a
    directory. Only the no-path legacy call uses the project exports folder.
    """
    if export_dir is None:
        export_dir = os.path.join(BASE_DIR, "library_source", "exports")
    export_dir = os.path.abspath(str(export_dir))
    if not os.path.isdir(export_dir):
        raise ValueError(f"Dossier d'export introuvable : {export_dir}")
    safe_name = "".join(c if c.isalnum() or c in "-_" else "_" for c in block_name)
    return os.path.join(export_dir, f"{safe_name}.dwg")


@cad_bp.route("/api/export_wblock", methods=["GET", "POST"])
def api_export_wblock():
    req_data = request.json or {}
    block_name = str(req_data.get("blockName") or req_data.get("name") or "").strip()
    if not block_name:
        return api_error("Nom de bloc manquant.", 400)
    try:
        output = _wblock_export_path(block_name, req_data.get("path") or req_data.get("exportPath"))
    except Exception as err:
        return api_error(f"Chemin d'export invalide : {err}", 400)
    return jsonify(cad_proxy(
        "cad/export_wblock",
        {"blockName": block_name, "outputPath": output},
        error_prefix="Export WBlock impossible",
    ))


@cad_bp.route("/api/batch_export_wblocks", methods=["GET", "POST"])
def api_batch_export_wblocks():
    req_data = request.json or {}
    block_names = req_data.get("blockNames") or req_data.get("names") or []
    if not block_names:
        return api_error("Aucun bloc à exporter.", 400)
    export_dir = req_data.get("path") or req_data.get("exportPath")
    try:
        if export_dir:
            export_dir = os.path.abspath(str(export_dir))
            if not os.path.isdir(export_dir):
                return api_error(f"Dossier d'export introuvable : {export_dir}", 400)
        else:
            export_dir = os.path.join(BASE_DIR, "library_source", "exports")
            os.makedirs(export_dir, exist_ok=True)
    except Exception as err:
        return api_error(f"Chemin d'export invalide : {err}", 400)

    items = [
        {"name": str(name), "outputPath": _wblock_export_path(str(name), export_dir)}
        for name in block_names
    ]
    return jsonify(cad_proxy(
        "cad/batch_export_wblocks",
        {"items": items, "exportDir": export_dir},
        timeout=300.0,
        error_prefix="Export WBlock impossible",
    ))


# =========================================================================
# POLYLINE & OBJECT OPERATIONS
# =========================================================================

@cad_bp.route("/api/get_styles", methods=["GET", "POST"])
def api_get_styles():
    req_data = request.json or {}
    style_type = str(req_data.get("type", "texts")).lower()
    return jsonify(cad_proxy("cad/get_styles", {"type": style_type}, error_prefix="Lecture des styles AutoCAD impossible"))


@cad_bp.route("/api/select_polyline", methods=["GET", "POST"])
def api_select_polyline():
    return jsonify(cad_proxy("cad/select_polyline", {}, timeout=120.0, error_prefix="Sélection de polyligne impossible"))


@cad_bp.route("/api/check_polyline_modified", methods=["GET", "POST"])
def api_check_polyline_modified():
    return jsonify(cad_proxy("cad/check_polyline_modified", {}, error_prefix="Vérification de polyligne impossible"))


@cad_bp.route("/api/get_tracked_polyline", methods=["GET", "POST"])
def api_get_tracked_polyline():
    req_data = request.json or {}
    return jsonify(cad_proxy(
        "cad/get_tracked_polyline",
        req_data,
        timeout=15.0,
        error_prefix="Lecture live de la polyligne impossible",
    ))


@cad_bp.route("/api/zoom_polyline", methods=["POST"])
def api_zoom_polyline():
    req_data = request.json or {}
    return jsonify(cad_proxy(
        "cad/zoom_polyline",
        req_data,
        timeout=30.0,
        error_prefix="Cadrage AutoCAD de la polyligne impossible",
    ))


@cad_bp.route("/api/reverse_polyline", methods=["POST"])
def api_reverse_polyline():
    req_data = request.json or {}
    return jsonify(cad_proxy(
        "cad/reverse_polyline",
        req_data,
        timeout=30.0,
        error_prefix="Inversion de la polyligne impossible",
    ))


@cad_bp.route("/api/draw_polyline", methods=["POST"])
def api_draw_polyline():
    req_data = request.json or {}
    return jsonify(cad_proxy(
        "cad/draw_polyline",
        req_data,
        timeout=45.0,
        error_prefix="Création de la polyligne dans AutoCAD impossible",
    ))


@cad_bp.route("/api/batch_process_objects", methods=["POST"])
def api_batch_process_objects():
    """Applique des modifications à plusieurs objets AutoCAD simultanément."""
    req_data = request.json or {}
    return jsonify(cad_proxy(
        "cad/batch_process_objects",
        req_data,
        timeout=120.0,
        error_prefix="Traitement batch AutoCAD impossible",
    ))


@cad_bp.route("/api/select_batch_objects", methods=["POST"])
def api_select_batch_objects():
    """Récupère les objets sélectionnés dans le viewport AutoCAD pour le Batch Processing."""
    return jsonify(cad_proxy(
        "cad/select_batch_objects",
        {},
        timeout=185.0,
        error_prefix="Sélection AutoCAD impossible",
    ))


@cad_bp.route("/api/query_batch_objects", methods=["POST"])
def api_query_batch_objects():
    """Filtre les entités du dessin actif (calque, type, bloc) pour le Batch Processing."""
    req_data = request.json or {}
    return jsonify(cad_proxy(
        "cad/query_batch_objects",
        req_data,
        timeout=60.0,
        error_prefix="Lecture des entités AutoCAD impossible",
    ))


@cad_bp.route("/api/select_by_criteria", methods=["POST"])
def api_select_by_criteria():
    """Sélection avancée par critères (source, filtres, opérations)."""
    req_data = request.json or {}
    return jsonify(cad_proxy(
        "cad/select_by_criteria",
        req_data,
        timeout=120.0,
        error_prefix="Sélection par critères impossible",
    ))


@cad_bp.route("/api/highlight_selection", methods=["POST"])
def api_highlight_selection():
    """Highlight non destructif des entités sélectionnées."""
    req_data = request.json or {}
    return jsonify(cad_proxy(
        "cad/highlight_selection",
        req_data,
        timeout=30.0,
        error_prefix="Highlight sélection impossible",
    ))


@cad_bp.route("/api/execute_cad_command", methods=["POST"])
def api_execute_cad_command():
    """Exécute une commande ou macro AutoCAD avec injection PickFirst et capture différentielle."""
    req_data = request.json or {}
    return jsonify(cad_proxy(
        "cad/execute_cad_command",
        req_data,
        timeout=185.0,
        error_prefix="Exécution de la commande AutoCAD impossible",
    ))


@cad_bp.route("/api/get_recent_commands", methods=["GET", "POST"])
def api_get_recent_commands():
    """Récupère les dernières commandes AutoCAD exécutées par l'utilisateur."""
    return jsonify(cad_proxy(
        "cad/get_recent_commands",
        {},
        timeout=15.0,
        error_prefix="Lecture de l'historique des commandes AutoCAD impossible",
    ))


@cad_bp.route("/api/batch_edit_attributes", methods=["POST"])
def api_batch_edit_attributes():
    """Modifie ou renumérote en lot les attributs de blocs AutoCAD."""
    req_data = request.json or {}
    return jsonify(cad_proxy(
        "cad/batch_edit_attributes",
        req_data,
        timeout=120.0,
        error_prefix="Édition des attributs AutoCAD impossible",
    ))


# =========================================================================
# EXCEL IMPORT/EXPORT
# =========================================================================

@cad_bp.route("/api/import_excel", methods=["POST"])
def api_import_excel():
    """Importe des données depuis Excel/CSV ou JSON vers AutoCAD."""
    import csv
    import io
    import openpyxl

    try:
        json_body = request.get_json(silent=True)
        uploaded_file = request.files.get('file') if request.files else None
        raw_data = None
        if isinstance(json_body, dict):
            raw_data = json_body.get('data', json_body)
        else:
            raw_data = request.form.get('data')

        if isinstance(raw_data, str):
            import_data = json.loads(raw_data) if raw_data.strip() else {}
        elif isinstance(raw_data, dict):
            import_data = raw_data
        else:
            import_data = {}

        if not isinstance(import_data, dict):
            return api_error("Format de données JSON invalide.", 400)

        has_manual_items = any(
            bool(import_data.get(k))
            for k in ('coordinates', 'layers', 'blocks', 'texts')
        )

        # Si un fichier Excel/CSV est fourni sans payload pré-parsé, parser automatiquement
        if uploaded_file and uploaded_file.filename and not has_manual_items:
            filename_lower = uploaded_file.filename.lower()
            parsed_rows = []
            if filename_lower.endswith('.csv'):
                raw_bytes = uploaded_file.read()
                text_stream = io.StringIO(raw_bytes.decode('utf-8-sig', errors='replace'))
                reader = csv.DictReader(text_stream)
                for row in reader:
                    parsed_rows.append({str(k).strip().lower(): v for k, v in row.items() if k is not None})
            else:
                wb = openpyxl.load_workbook(uploaded_file, data_only=True)
                ws = wb.active
                rows_iter = list(ws.iter_rows(values_only=True))
                if rows_iter:
                    headers = [str(h).strip().lower() if h is not None else f"col_{i}" for i, h in enumerate(rows_iter[0])]
                    for r in rows_iter[1:]:
                        if all(v is None or str(v).strip() == '' for v in r):
                            continue
                        parsed_rows.append({headers[i]: r[i] for i in range(min(len(headers), len(r)))})

            coords_auto = []
            blocks_auto = []
            texts_auto = []
            layers_auto = []
            for r in parsed_rows:
                def _num(keys, default=0.0):
                    for k in keys:
                        val = r.get(k)
                        if val is not None and str(val).strip() != '':
                            try:
                                return float(str(val).replace(',', '.'))
                            except ValueError:
                                pass
                    return default

                layer_val = str(r.get('layer') or r.get('calque') or '0').strip() or '0'
                color_val = str(r.get('color') or r.get('couleur') or '7').strip() or '7'
                block_name = str(r.get('bloc') or r.get('block') or r.get('blockname') or '').strip()
                text_val = str(r.get('texte') or r.get('text') or '').strip()
                has_xy = any(k in r and r.get(k) not in (None, '') for k in ('x', 'y'))

                if block_name and has_xy:
                    blocks_auto.append({
                        'name': block_name,
                        'x': _num(('x',)),
                        'y': _num(('y',)),
                        'z': _num(('z',)),
                        'layer': layer_val,
                        'color': color_val,
                        'rotation': _num(('rotation', 'rot', 'angle')),
                        'scale': _num(('scale', 'echelle', 'échelle'), 1.0),
                    })
                elif text_val and has_xy:
                    texts_auto.append({
                        'text': text_val,
                        'x': _num(('x',)),
                        'y': _num(('y',)),
                        'z': _num(('z',)),
                        'layer': layer_val,
                        'height': _num(('height', 'hauteur'), 2.5),
                        'color': color_val,
                    })
                elif has_xy:
                    coords_auto.append({
                        'x': _num(('x',)),
                        'y': _num(('y',)),
                        'z': _num(('z',)),
                        'layer': layer_val,
                        'color': color_val,
                    })
                elif r.get('calque') or r.get('layer') or r.get('name'):
                    layers_auto.append({
                        'name': str(r.get('calque') or r.get('layer') or r.get('name')).strip(),
                        'color': color_val,
                        'linetype': str(r.get('linetype') or 'CONTINUOUS').strip(),
                        'visible': True,
                    })

            if coords_auto:
                import_data['coordinates'] = coords_auto
            if blocks_auto:
                import_data['blocks'] = blocks_auto
            if texts_auto:
                import_data['texts'] = texts_auto
            if layers_auto:
                import_data['layers'] = layers_auto

        if not any(bool(import_data.get(k)) for k in ('coordinates', 'layers', 'blocks', 'texts')):
            return api_error("Aucune donnée valide à importer (coordinates, layers, blocks ou texts).", 400)

        results = {
            'success': True,
            'imported': 0,
            'details': {},
        }

        if import_data.get('layers'):
            layers = import_data['layers']
            cad_result = cad_proxy(
                "cad/apply_layers",
                {"layers": layers},
                timeout=60.0,
                error_prefix="Application des calques AutoCAD impossible",
            )
            results['details']['layers'] = cad_result

        if import_data.get('coordinates'):
            coords = import_data['coordinates']
            cad_result = cad_proxy(
                "cad/create_points",
                {"coordinates": coords},
                timeout=60.0,
                error_prefix="Création des points AutoCAD impossible",
            )
            results['imported'] += int(cad_result.get('created', len(coords)) if isinstance(cad_result, dict) else len(coords))
            results['details']['coordinates'] = cad_result

        if import_data.get('blocks'):
            blocks = import_data['blocks']
            cad_result = cad_proxy(
                "cad/insert_block_items",
                {"blocks": blocks},
                timeout=60.0,
                error_prefix="Insertion des blocs AutoCAD impossible",
            )
            results['imported'] += int(cad_result.get('created', len(blocks)) if isinstance(cad_result, dict) else len(blocks))
            results['details']['blocks'] = cad_result

        if import_data.get('texts'):
            texts = import_data['texts']
            cad_result = cad_proxy(
                "cad/create_texts",
                {"texts": texts},
                timeout=60.0,
                error_prefix="Création des textes AutoCAD impossible",
            )
            results['imported'] += int(cad_result.get('created', len(texts)) if isinstance(cad_result, dict) else len(texts))
            results['details']['texts'] = cad_result

        return jsonify(results)
    except CADPluginError as e:
        return api_error(str(e), e.status_code)
    except Exception as e:
        return api_error(f"Erreur d'import Excel : {str(e)}", 500)


@cad_bp.route("/api/sync_excel_entities", methods=["POST"])
def api_sync_excel_entities():
    """Met à jour en direct (Live Update) les blocs, textes et points implantés depuis Excel/CSV."""
    req_data = request.json or {}
    return jsonify(cad_proxy(
        "cad/sync_excel_entities",
        req_data,
        timeout=180.0,
        error_prefix="Mise à jour en direct AutoCAD impossible",
    ))


@cad_bp.route("/api/delete_handles", methods=["POST"])
def api_delete_handles():
    """Supprime uniquement les entités AutoCAD ciblées par leurs handles (Excel/CSV)."""
    req_data = request.json or {}
    return jsonify(cad_proxy(
        "cad/delete_handles",
        req_data,
        timeout=60.0,
        error_prefix="Suppression AutoCAD impossible",
    ))


@cad_bp.route("/api/transform_handles", methods=["POST"])
def api_transform_handles():
    """Transforme des entités AutoCAD (copy/move/mirror/erase/rotate/scale) via handles."""
    req_data = request.json or {}
    return jsonify(cad_proxy(
        "cad/transform_handles",
        req_data,
        timeout=120.0,
        error_prefix="Transformation AutoCAD impossible",
    ))


@cad_bp.route("/api/export_excel", methods=["POST"])
def api_export_excel():
    """Exporte des données AutoCAD vers Excel (.xlsx) ou CSV avec coordonnées X, Y, Z complètes."""
    import io
    import openpyxl
    from openpyxl.styles import Font

    try:
        req_data = request.get_json(silent=True) or {}
        export_type = str(req_data.get('type', 'all') or 'all').strip().lower()
        format_type = str(req_data.get('format', 'xlsx') or 'xlsx').strip().lower()
        include_xrefs = bool(req_data.get('includeXrefs', False))
        if format_type not in ('xlsx', 'csv'):
            format_type = 'xlsx'

        cad_data: dict[str, Any] = {}

        if export_type in ('all', 'layers'):
            cad_data['layers'] = cad_proxy(
                "cad/fetch_layers",
                {},
                timeout=30.0,
                error_prefix="Lecture des calques impossible",
            )

        resolved_block_instances: list[dict[str, Any]] | None = None
        resolved_first_by_name: dict[str, dict[str, Any]] = {}

        if export_type in ('all', 'blocks'):
            raw_blocks = cad_proxy(
                "cad/scan_blocks",
                {"includeXrefs": include_xrefs},
                timeout=60.0,
                error_prefix="Scan des blocs impossible",
            )
            block_list = raw_blocks if isinstance(raw_blocks, list) else ([raw_blocks] if isinstance(raw_blocks, dict) else [])
            has_xref_rows = include_xrefs or any(
                isinstance(b, dict) and (b.get('isXref') or b.get('isXRef') or b.get('isXrefContent'))
                for b in block_list
            )
            resolved_block_instances, resolved_first_by_name, _ = _resolve_block_coordinates(
                block_list,
                include_xrefs=has_xref_rows,
            )
            enriched_blocks = []
            for item in block_list:
                if not isinstance(item, dict):
                    continue
                row_copy = dict(item)
                bname = str(row_copy.get('name') or row_copy.get('blockName') or '').strip()
                bx, by, bz = _extract_xyz(row_copy, fallback=resolved_first_by_name.get(bname.lower()))
                row_copy['X'] = bx if bx is not None else ''
                row_copy['Y'] = by if by is not None else ''
                row_copy['Z'] = bz if bz is not None else (0.0 if bx is not None and by is not None else '')
                enriched_blocks.append(row_copy)
            cad_data['blocks'] = enriched_blocks
            if resolved_block_instances:
                cad_data['blocks_coordinates'] = [
                    {
                        'Handle': _safe_excel_text(inst.get('handle')),
                        'Bloc': _safe_excel_text(inst.get('name')),
                        'Calque': _safe_excel_text(inst.get('layer')),
                        'Type': _safe_excel_text(inst.get('type')),
                        'X': inst.get('x') if inst.get('x') is not None else '',
                        'Y': inst.get('y') if inst.get('y') is not None else '',
                        'Z': inst.get('z') if inst.get('z') is not None else '',
                        'XRef': 'Oui' if inst.get('isXRef') else 'Non',
                    }
                    for inst in resolved_block_instances
                ]

        if export_type in ('all', 'coordinates'):
            polylines_raw = cad_proxy(
                "cad/get_polylines",
                {},
                timeout=60.0,
                error_prefix="Lecture des polylignes impossible",
            )
            if isinstance(polylines_raw, dict):
                polylines_payload = (
                    polylines_raw.get("polylines")
                    if isinstance(polylines_raw.get("polylines"), list)
                    else polylines_raw.get("items")
                    if isinstance(polylines_raw.get("items"), list)
                    else polylines_raw
                )
            else:
                polylines_payload = polylines_raw
            coord_rows = _normalize_coordinate_rows(polylines_payload, default_type="PolylineVertex")

            # Enrich with CAD DBPoint point measurements when available
            try:
                pts_res = cad_proxy(
                    "cad/query_batch_objects",
                    {"entityType": "DBPoint", "maxResults": 2000},
                    timeout=30.0,
                    error_prefix="Lecture des points CAD impossible",
                )
                pts_items = (
                    pts_res.get("items")
                    if isinstance(pts_res, dict) and isinstance(pts_res.get("items"), list)
                    else (pts_res if isinstance(pts_res, list) else [])
                )
                if pts_items:
                    coord_rows.extend(_normalize_coordinate_rows(pts_items, default_type="DBPoint"))
            except Exception:
                pass

            cad_data['coordinates'] = coord_rows

            if export_type == 'coordinates' and req_data.get('includeBlocks', True) is not False:
                if resolved_block_instances is None:
                    resolved_block_instances, _, _ = _resolve_block_coordinates(
                        include_xrefs=include_xrefs,
                    )
                if resolved_block_instances:
                    cad_data['blocks_coordinates'] = [
                        {
                            'Handle': _safe_excel_text(inst.get('handle')),
                            'Bloc': _safe_excel_text(inst.get('name')),
                            'Calque': _safe_excel_text(inst.get('layer')),
                            'Type': _safe_excel_text(inst.get('type')),
                            'X': inst.get('x') if inst.get('x') is not None else '',
                            'Y': inst.get('y') if inst.get('y') is not None else '',
                            'Z': inst.get('z') if inst.get('z') is not None else '',
                            'XRef': 'Oui' if inst.get('isXRef') else 'Non',
                        }
                        for inst in resolved_block_instances
                    ]

        output = io.BytesIO()

        if format_type == 'xlsx':
            wb = openpyxl.Workbook()
            first_sheet = True
            for key, raw_items in cad_data.items():
                rows = raw_items if isinstance(raw_items, list) else ([raw_items] if isinstance(raw_items, dict) else [])
                ws = wb.active if first_sheet else wb.create_sheet(title=key[:31])
                if first_sheet:
                    ws.title = key[:31]
                    first_sheet = False

                dict_rows = [r for r in rows if isinstance(r, dict)]
                if dict_rows:
                    headers = list(dict_rows[0].keys())
                    for row_obj in dict_rows[1:]:
                        for h in row_obj.keys():
                            if h not in headers:
                                headers.append(h)
                    ws.append(headers)
                    for cell in ws[1]:
                        cell.font = Font(bold=True)
                    for row_obj in dict_rows:
                        ws.append([
                            _safe_excel_text(json.dumps(row_obj.get(h), ensure_ascii=False))
                            if isinstance(row_obj.get(h), (list, dict))
                            else _safe_excel_text(row_obj.get(h, ''))
                            for h in headers
                        ])
                    _autofit_openpyxl_sheet(ws)
                else:
                    ws.append(['value'])
                    for item in rows:
                        ws.append([_safe_excel_text(str(item))])

            wb.save(output)
            mimetype = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        else:
            all_rows = []
            headers = ['type']
            for key, raw_items in cad_data.items():
                rows = raw_items if isinstance(raw_items, list) else ([raw_items] if isinstance(raw_items, dict) else [])
                for item in rows:
                    if isinstance(item, dict):
                        row_copy = dict(item)
                        row_copy['type'] = key
                        for h in row_copy.keys():
                            if h not in headers:
                                headers.append(h)
                        all_rows.append(row_copy)

            text_out = io.StringIO()
            writer = csv.DictWriter(text_out, fieldnames=headers, extrasaction='ignore')
            writer.writeheader()
            for r in all_rows:
                writer.writerow({
                    k: (
                        _safe_excel_text(json.dumps(v, ensure_ascii=False))
                        if isinstance(v, (list, dict))
                        else _safe_excel_text(v)
                    )
                    for k, v in r.items()
                })
            output.write(text_out.getvalue().encode('utf-8-sig'))
            mimetype = 'text/csv; charset=utf-8'

        output.seek(0)
        return send_file(
            output,
            mimetype=mimetype,
            as_attachment=True,
            download_name=f'autocad_export_{export_type}.{format_type}',
        )
    except CADPluginError as e:
        return api_error(str(e), e.status_code)
    except Exception as e:
        return api_error(f"Erreur d'export Excel : {str(e)}", 500)


# =========================================================================
# OBJECT MANAGEMENT
# =========================================================================

@cad_bp.route("/api/check_objects", methods=["GET", "POST"])
def api_check_objects():
    return jsonify(cad_proxy("cad/check_objects", {}, error_prefix="Comptage des objets AutoCAD impossible"))


@cad_bp.route("/api/delete_objects", methods=["POST"])
def api_delete_objects():
    req_data = request.json or {}
    entity_type = str(req_data.get("type") or "").strip().lower()
    if entity_type not in ("blocks", "texts", "mleaders", "dims"):
        return api_error("Type d'entité inconnu.", 400)
    return jsonify(cad_proxy("cad/delete_objects", {"type": entity_type}, error_prefix="Suppression des entités impossible"))


@cad_bp.route("/api/get_asset_geometry", methods=["GET", "POST"])
def api_get_asset_geometry():
    """Extracts real geometry from a library DWG/DXF via the in-process .NET plugin side-database reader."""
    req_data = request.json or {}
    asset_id = str(req_data.get("assetId") or "").strip()
    file_path = str(req_data.get("filePath") or req_data.get("path") or "").strip()

    full_path = None
    rel_source = ""
    if file_path:
        try:
            full_path = resolve_document_path(file_path)
            rel_source = os.path.basename(full_path)
        except Exception:
            full_path = None

    if not full_path and asset_id:
        record = next(
            (r for r in library_asset_records(all_libraries=True)
             if r["id"] == asset_id or r["path"] == asset_id or r["relativePath"] == asset_id or r["name"] == asset_id),
            None,
        )
        if record:
            full_path = record["fullPath"]
            rel_source = record["relativePath"]

    if not full_path or not os.path.isfile(full_path):
        return api_error("Asset CAO introuvable dans les bibliothèques configurées.", 404)

    ext = os.path.splitext(full_path)[1].lower()
    if ext not in ('.dwg', '.dxf'):
        return api_error(f"L'aperçu 3D supporte les fichiers .dwg et .dxf (reçu : {ext or 'inconnu'}).", 400)

    return jsonify(cad_proxy(
        "cad/get_asset_geometry",
        {"fullPath": full_path, "source": rel_source},
        error_prefix="Lecture géométrie AutoCAD impossible",
    ))


# =========================================================================
# FILE PICKERS & BROWSING
# =========================================================================

@cad_bp.route("/api/pick_cad_file", methods=["GET", "POST"])
def api_pick_cad_file():
    """Opens a native file picker for CAD files."""
    req_data = request.get_json(silent=True) or {}
    initial_dir = str(req_data.get("initialDir") or req_data.get("initialPath") or "")
    title = str(req_data.get("title") or "Choisir un fichier CAD")

    if sys.platform == "win32":
        try:
            import win32con
            import win32gui
            flags = (
                win32con.OFN_EXPLORER
                | win32con.OFN_FILEMUSTEXIST
                | win32con.OFN_PATHMUSTEXIST
                | win32con.OFN_NOCHANGEDIR
            )
            try:
                chosen, _custom_filter, _flags = win32gui.GetOpenFileNameW(
                    InitialDir=initial_dir,
                    Flags=flags,
                    DefExt="dwg",
                    Title=title,
                    Filter="Fichiers CAD (*.dwg;*.dxf)\0*.dwg;*.dxf\0",
                    FilterIndex=1,
                )
            except Exception as err:
                args = getattr(err, "args", ())
                if len(args) >= 2 and args[0] == 0 and args[1] == "GetOpenFileNameW":
                    return jsonify({"success": True, "cancelled": True, "path": None})
                raise
        except Exception as err:
            return api_error(f"Boîte de sélection indisponible : {err}")

        if not chosen:
            return jsonify({"success": True, "cancelled": True, "path": None})
        return jsonify({"success": True, "cancelled": False, "path": os.path.abspath(str(chosen))})
    else:
        # Fallback to tkinter for non-Windows
        try:
            import tkinter as tk
            from tkinter import filedialog
            root = tk.Tk()
            root.withdraw()
            root.attributes("-topmost", True)
            path = filedialog.askopenfilename(
                title=title,
                initialdir=initial_dir or None,
                filetypes=[("Fichiers CAD", "*.dwg *.dxf"), ("Tous les fichiers", "*.*")],
            )
            root.destroy()
            if path:
                return jsonify({"success": True, "cancelled": False, "path": path})
        except Exception:
            pass
        return jsonify({"success": True, "cancelled": True, "path": None})


@cad_bp.route("/api/pick_local_folder", methods=["GET", "POST"])
def api_pick_local_folder():
    """Opens a native folder picker."""
    req_data = request.get_json(silent=True) or {}
    initial_dir = str(req_data.get("initialDir") or req_data.get("initialPath") or "")
    title = str(req_data.get("title") or "Choisir un dossier")
    path = _pick_folder_native(initial_dir=initial_dir, title=title)
    if not path:
        return jsonify({"success": True, "cancelled": True, "path": None})
    return jsonify({"success": True, "cancelled": False, "path": os.path.abspath(path)})


def _browse_quick_places() -> list[dict[str, str]]:
    home = os.path.expanduser("~")
    candidates = [
        ("Bureau", os.path.join(home, "Desktop")),
        ("Documents", os.path.join(home, "Documents")),
        ("Téléchargements", os.path.join(home, "Downloads")),
    ]
    places = [
        {"name": name, "path": folder}
        for name, folder in candidates
        if os.path.isdir(folder) and is_safe_browse_path(folder)
    ]
    if not places and os.path.isdir(home) and is_safe_browse_path(home):
        places.append({"name": "Dossier personnel", "path": home})
    return places


def _browse_drives() -> list[dict[str, str]]:
    if sys.platform == "win32":
        drives = []
        for code in range(ord("A"), ord("Z") + 1):
            letter = chr(code)
            root = f"{letter}:\\"
            if os.path.exists(root):
                drives.append({"name": f"{letter}:", "path": root})
        return drives
    return [{"name": "/", "path": "/"}] if is_safe_browse_path("/") else []


@cad_bp.route("/api/browse_fs", methods=["GET", "POST"])
def api_browse_fs():
    """Browses the filesystem."""
    req_data = request.get_json(silent=True) or {}
    path = str(req_data.get("path") or request.args.get("path") or "").strip()
    include_files = bool(
        req_data.get("includeFiles")
        or req_data.get("include_files")
        or request.args.get("includeFiles")
    )
    quick_places = _browse_quick_places()
    drives = _browse_drives()

    if not path:
        return jsonify({
            "success": True,
            "path": "",
            "currentPath": "",
            "parentPath": "",
            "quickPlaces": quick_places,
            "drives": drives,
            "directories": [],
            "files": [],
            "entries": [],
        })

    try:
        path = os.path.abspath(os.path.expanduser(path))
    except Exception:
        return api_error("Chemin invalide.", 400)
    if not is_safe_browse_path(path):
        return api_error("Accès refusé à ce dossier système.", 403)
    if not os.path.isdir(path):
        return api_error("Dossier introuvable.", 404)

    entries = []
    directories = []
    files = []
    try:
        for name in sorted(os.listdir(path), key=str.lower):
            if is_hidden_entry(name):
                continue
            full = os.path.join(path, name)
            try:
                st = os.stat(full)
            except OSError:
                continue
            is_dir = os.path.isdir(full)
            modified = datetime.fromtimestamp(st.st_mtime).isoformat()
            entries.append({
                "name": name,
                "path": full,
                "isDir": is_dir,
                "size": int(st.st_size) if os.path.isfile(full) else 0,
                "modified": modified,
            })
            if is_dir:
                directories.append({"name": name, "path": full})
            elif include_files and os.path.splitext(name)[1].lower() in {".dwg", ".dxf"}:
                files.append({"name": name, "path": full})
    except Exception as err:
        return api_error(f"Lecture du dossier impossible : {err}")

    parent_path = os.path.dirname(path)
    if parent_path == path:
        parent_path = ""

    return jsonify({
        "success": True,
        "path": path,
        "currentPath": path,
        "parentPath": parent_path,
        "quickPlaces": quick_places,
        "drives": drives,
        "directories": directories,
        "files": files,
        "entries": entries,
    })


@cad_bp.route("/api/browse_local_folder", methods=["GET", "POST"])
def api_browse_local_folder():
    """Browses a local folder for library content."""
    req_data = request.json or {}
    path = str(req_data.get("path") or "").strip()
    if not path:
        path = os.path.expanduser("~")
    try:
        path = os.path.abspath(path)
    except Exception:
        return api_error("Chemin invalide.", 400)
    if not is_safe_browse_path(path):
        return api_error("Accès refusé à ce dossier système.", 403)
    if not os.path.isdir(path):
        return api_error("Dossier introuvable.", 404)

    entries = []
    try:
        for name in sorted(os.listdir(path)):
            if is_hidden_entry(name):
                continue
            full = os.path.join(path, name)
            try:
                st = os.stat(full)
            except OSError:
                continue
            ext = os.path.splitext(name)[1].lower()
            is_cad = ext in LIBRARY_IMPORT_EXTENSIONS
            entries.append({
                "name": name,
                "path": full,
                "isDir": os.path.isdir(full),
                "isCadFile": is_cad and os.path.isfile(full),
                "size": int(st.st_size) if os.path.isfile(full) else 0,
                "modified": datetime.fromtimestamp(st.st_mtime).isoformat(),
            })
    except Exception as err:
        return api_error(f"Lecture du dossier impossible : {err}")

    return jsonify({"success": True, "path": path, "entries": entries})
