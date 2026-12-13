"""Library management endpoints: folders, assets, collections, trash, favorites."""
from __future__ import annotations

import os
import shutil
import subprocess
import sys
import time
from datetime import datetime
from typing import Any

from flask import jsonify, request, send_file

from backend.routes import library_bp
from backend.helpers import (
    api_error,
    asset_storage_key,
    build_asset_id,
    build_library_index,
    ensure_library_index,
    find_library_by_folder_path,
    format_size,
    get_file_sha256,
    get_active_library_entry,
    get_allowed_library_roots,
    is_hidden_entry,
    is_safe_browse_path,
    is_within_root,
    library_asset_records,
    library_config_payload,
    load_json_file,
    load_library_config,
    load_user_library_prefs,
    path_inside_any_library_root,
    probe_cad_library_state,
    remap_library_metadata,
    resolve_asset_storage_path,
    resolve_collection_asset_path,
    resolve_document_path,
    resolve_folder_asset_key,
    save_json_file,
    save_library_config,
    save_user_library_prefs,
    _copy_imported_asset,
    _copy_imported_polyline_group,
    _pick_folder_native,
    _sort_imported_assets,
)
from backend.services import cad_proxy
from backend.state import BASE_DIR, STATE_LOCK, WATCHDOG_STATE, cad_logger, library_store, preview_cache


@library_bp.route("/api/get_library_status", methods=["GET", "POST"])
def api_get_library_status():
    libs = library_store.get_libraries()
    personal_path = libs.get("personal", {}).get("local_path") or ""
    company_path = libs.get("company", {}).get("local_path") or ""
    prefs = load_user_library_prefs()
    cad_state = probe_cad_library_state()

    index = ensure_library_index()
    personal_count = len(index.get("personal") or [])
    company_count = len(index.get("company") or [])

    return jsonify({
        "success": True,
        "libraries": libs,
        "prefs": prefs,
        "cad": cad_state,
        "index": {
            "personal": personal_count,
            "company": company_count,
        },
    })


@library_bp.route("/api/reload_library_status", methods=["GET", "POST"])
def api_reload_library_status():
    cad_state = probe_cad_library_state()
    index = ensure_library_index(force=True)
    return jsonify({
        "success": True,
        "cad": cad_state,
        "index": {
            "personal": len(index.get("personal") or []),
            "company": len(index.get("company") or []),
        },
    })


@library_bp.route("/api/get_library_config", methods=["GET", "POST"])
def api_get_library_config():
    return jsonify({
        "success": True,
        "libraries": library_store.get_libraries(),
        "prefs": load_user_library_prefs(),
    })


@library_bp.route("/api/save_library_config", methods=["GET", "POST"])
def api_save_library_config():
    req_data = request.json or {}
    libraries = req_data.get("libraries")
    prefs = req_data.get("prefs")
    if isinstance(libraries, dict):
        library_store.save_libraries(libraries)
    if isinstance(prefs, dict):
        save_user_library_prefs(prefs)
    return jsonify({"success": True, "libraries": library_store.get_libraries(), "prefs": load_user_library_prefs()})


@library_bp.route("/api/pick_library_folder", methods=["GET", "POST"])
def api_pick_library_folder():
    req_data = request.json or {}
    initial_dir = str(req_data.get("initialDir") or "")
    title = str(req_data.get("title") or "Choisir le dossier de la bibliothÃ¨que")
    path = _pick_folder_native(initial_dir=initial_dir, title=title)
    if not path:
        return jsonify({"success": True, "cancelled": True, "path": None})
    return jsonify({"success": True, "cancelled": False, "path": os.path.abspath(path)})


@library_bp.route("/api/add_library_folder", methods=["GET", "POST"])
def api_add_library_folder():
    req_data = request.json or {}
    lib_id = str(req_data.get("libraryId") or "personal")
    folder_path = str(req_data.get("path") or "").strip()
    if not folder_path or not os.path.isdir(folder_path):
        return api_error("Dossier de bibliothÃ¨que invalide.", 400)

    libs = library_store.get_libraries()
    if lib_id not in libs:
        libs[lib_id] = {"id": lib_id, "name": lib_id, "enabled": True, "local_path": ""}
    libs[lib_id]["local_path"] = os.path.abspath(folder_path)
    libs[lib_id]["enabled"] = True
    library_store.save_libraries(libs)
    ensure_library_index(force=True)
    return jsonify({"success": True, "libraries": library_store.get_libraries()})


@library_bp.route("/api/remove_library_folder", methods=["GET", "POST"])
def api_remove_library_folder():
    req_data = request.json or {}
    lib_id = str(req_data.get("libraryId") or "personal")
    libs = library_store.get_libraries()
    if lib_id in libs:
        libs[lib_id]["local_path"] = ""
        libs[lib_id]["enabled"] = False
        library_store.save_libraries(libs)
        ensure_library_index(force=True)
    return jsonify({"success": True, "libraries": library_store.get_libraries()})


@library_bp.route("/api/get_favorites", methods=["GET", "POST"])
def api_get_favorites():
    return jsonify(load_json_file(".kjl_favorites.json", {}))


@library_bp.route("/api/add_favorite", methods=["GET", "POST"])
def api_add_favorite():
    req_data = request.json or {}
    filepath = str(req_data.get("filepath") or "").strip()
    if not filepath:
        return api_error("Chemin de favori manquant.", 400)
    favs = load_json_file(".kjl_favorites.json", {})
    if not isinstance(favs, dict):
        favs = {}
    favs[filepath] = {
        "path": filepath,
        "name": os.path.basename(filepath),
        "addedAt": datetime.now().isoformat(),
    }
    save_json_file(".kjl_favorites.json", favs)
    return jsonify(favs)


@library_bp.route("/api/remove_favorite", methods=["GET", "POST"])
def api_remove_favorite():
    req_data = request.json or {}
    filepath = str(req_data.get("filepath") or "").strip()
    favs = load_json_file(".kjl_favorites.json", {})
    if isinstance(favs, dict) and filepath in favs:
        del favs[filepath]
        save_json_file(".kjl_favorites.json", favs)
    return jsonify(favs if isinstance(favs, dict) else {})


@library_bp.route("/api/get_recent_items", methods=["GET", "POST"])
def api_get_recent_items():
    return jsonify(load_json_file(".kjl_recent.json", []))


@library_bp.route("/api/add_recent_item", methods=["GET", "POST"])
def api_add_recent_item():
    req_data = request.json or {}
    filepath = str(req_data.get("filepath") or "").strip()
    if not filepath:
        return api_error("Chemin rÃ©cent manquant.", 400)
    recent = load_json_file(".kjl_recent.json", [])
    if not isinstance(recent, list):
        recent = []
    entry = {
        "path": filepath,
        "name": os.path.basename(filepath),
        "addedAt": datetime.now().isoformat(),
    }
    recent = [r for r in recent if r.get("path") != filepath]
    recent.insert(0, entry)
    recent = recent[:50]
    save_json_file(".kjl_recent.json", recent)
    return jsonify(recent)


@library_bp.route("/api/get_collections", methods=["GET", "POST"])
def api_get_collections():
    return jsonify(load_json_file(".kjl_collections.json", {}))


@library_bp.route("/api/create_collection", methods=["GET", "POST"])
def api_create_collection():
    req_data = request.json or {}
    name = str(req_data.get("name") or "").strip()
    if not name:
        return api_error("Nom de collection manquant.", 400)
    colls = load_json_file(".kjl_collections.json", {})
    if not isinstance(colls, dict):
        colls = {}
    colls.setdefault(name, [])
    save_json_file(".kjl_collections.json", colls)
    return jsonify(colls)


@library_bp.route("/api/delete_collection", methods=["GET", "POST"])
def api_delete_collection():
    req_data = request.json or {}
    name = str(req_data.get("name") or "").strip()
    colls = load_json_file(".kjl_collections.json", {})
    if isinstance(colls, dict) and name in colls:
        del colls[name]
        save_json_file(".kjl_collections.json", colls)
    return jsonify(colls if isinstance(colls, dict) else {})


@library_bp.route("/api/add_to_collection", methods=["GET", "POST"])
def api_add_to_collection():
    req_data = request.json or {}
    coll_name = str(req_data.get("collName") or "").strip()
    filepaths = req_data.get("filepaths") or []
    if not coll_name or not isinstance(filepaths, list):
        return api_error("Collection ou fichiers manquants.", 400)
    colls = load_json_file(".kjl_collections.json", {})
    if not isinstance(colls, dict):
        colls = {}
    colls.setdefault(coll_name, [])
    for fp in filepaths:
        key = asset_storage_key(fp)
        if key and key not in colls[coll_name]:
            colls[coll_name].append(key)
    save_json_file(".kjl_collections.json", colls)
    return jsonify(colls)


@library_bp.route("/api/remove_from_collection", methods=["GET", "POST"])
def api_remove_from_collection():
    req_data = request.json or {}
    coll_name = str(req_data.get("collName") or "").strip()
    filepaths = req_data.get("filepaths") or []
    if not coll_name or not isinstance(filepaths, list):
        return api_error("Collection ou fichiers manquants.", 400)
    colls = load_json_file(".kjl_collections.json", {})
    if isinstance(colls, dict) and coll_name in colls:
        for fp in filepaths:
            key = asset_storage_key(fp)
            if key in colls[coll_name]:
                colls[coll_name].remove(key)
            elif fp in colls[coll_name]:
                colls[coll_name].remove(fp)
        save_json_file(".kjl_collections.json", colls)
    return jsonify(colls if isinstance(colls, dict) else {})


@library_bp.route("/api/get_tags", methods=["GET", "POST"])
def api_get_tags():
    return jsonify(load_json_file(".kjl_tags.json", {}))


@library_bp.route("/api/add_tag", methods=["GET", "POST"])
def api_add_tag():
    req_data = request.json or {}
    filepath = str(req_data.get("filepath") or "").strip()
    tag = str(req_data.get("tag") or "").strip()
    if not filepath or not tag:
        return api_error("Chemin ou tag manquant.", 400)
    tags = load_json_file(".kjl_tags.json", {})
    if not isinstance(tags, dict):
        tags = {}
    tags.setdefault(filepath, [])
    if tag not in tags[filepath]:
        tags[filepath].append(tag)
    save_json_file(".kjl_tags.json", tags)
    return jsonify(tags)


@library_bp.route("/api/remove_tag", methods=["GET", "POST"])
def api_remove_tag():
    req_data = request.json or {}
    filepath = str(req_data.get("filepath") or "").strip()
    tag = str(req_data.get("tag") or "").strip()
    if not filepath or not tag:
        return api_error("Chemin ou tag manquant.", 400)
    tags = load_json_file(".kjl_tags.json", {})
    if isinstance(tags, dict) and filepath in tags and tag in tags[filepath]:
        tags[filepath].remove(tag)
        if not tags[filepath]:
            del tags[filepath]
        save_json_file(".kjl_tags.json", tags)
    return jsonify(tags if isinstance(tags, dict) else {})


@library_bp.route("/api/get_library_index", methods=["GET", "POST"])
def api_get_library_index():
    index = ensure_library_index()
    return jsonify({"success": True, "libraries": index})


@library_bp.route("/api/refresh_library_index", methods=["GET", "POST"])
def api_refresh_library_index():
    index = ensure_library_index(force=True)
    return jsonify({"success": True, "libraries": index})


@library_bp.route("/api/get_library_asset", methods=["GET", "POST"])
def api_get_library_asset():
    req_data = request.json or {}
    asset_id = str(req_data.get("id") or "").strip()
    if not asset_id:
        return api_error("Identifiant d'asset manquant.", 400)
    for record in library_asset_records(all_libraries=True):
        if record["id"] == asset_id:
            return jsonify({"success": True, "asset": record})
    return api_error("Asset introuvable.", 404)


@library_bp.route("/api/delete_library_asset", methods=["GET", "POST"])
def api_delete_library_asset():
    req_data = request.json or {}
    asset_id = str(req_data.get("id") or "").strip()
    if not asset_id:
        return api_error("Identifiant d'asset manquant.", 400)
    for record in library_asset_records(all_libraries=True):
        if record["id"] == asset_id:
            try:
                os.remove(record["fullPath"])
                ensure_library_index(force=True)
                return jsonify({"success": True})
            except Exception as err:
                return api_error(f"Suppression impossible : {err}")
    return api_error("Asset introuvable.", 404)


@library_bp.route("/api/import_library_assets", methods=["GET", "POST"])
def api_import_library_assets():
    req_data = request.json or {}
    paths = req_data.get("paths") or []
    lib_id = str(req_data.get("libraryId") or "personal")
    if not isinstance(paths, list) or not paths:
        return api_error("Aucun fichier Ã  importer.", 400)

    libs = library_store.get_libraries()
    lib_cfg = libs.get(lib_id) or libs.get("personal")
    dest_root = lib_cfg.get("local_path") or ""
    if not dest_root or not os.path.isdir(dest_root):
        return api_error("BibliothÃ¨que cible non configurÃ©e.", 400)

    imported = []
    errors = []
    for src in paths:
        src = str(src).strip()
        if not src or not os.path.isfile(src):
            errors.append(f"Fichier introuvable : {src}")
            continue
        ext = os.path.splitext(src)[1].lower()
        if ext in {".json", ".kjlpoly"}:
            ok, dest, err = _copy_imported_polyline_group(src, dest_root)
        else:
            ok, dest, err = _copy_imported_asset(src, dest_root)
        if ok:
            imported.append({"source": src, "destination": dest})
        else:
            errors.append(err)

    ensure_library_index(force=True)
    return jsonify({"success": len(imported) > 0, "imported": imported, "errors": errors})


@library_bp.route("/api/export_library_assets", methods=["GET", "POST"])
def api_export_library_assets():
    req_data = request.json or {}
    paths = req_data.get("paths") or []
    dest_dir = str(req_data.get("destDir") or "").strip()
    if not isinstance(paths, list) or not paths:
        return api_error("Aucun fichier Ã  exporter.", 400)
    if not dest_dir or not os.path.isdir(dest_dir):
        return api_error("Dossier de destination invalide.", 400)

    exported = []
    errors = []
    for src in paths:
        src = str(src).strip()
        if not src or not os.path.isfile(src):
            errors.append(f"Fichier introuvable : {src}")
            continue
        try:
            dest = os.path.join(dest_dir, os.path.basename(src))
            shutil.copy2(src, dest)
            exported.append({"source": src, "destination": dest})
        except Exception as err:
            errors.append(str(err))

    return jsonify({"success": len(exported) > 0, "exported": exported, "errors": errors})


@library_bp.route("/api/get_trash_items", methods=["GET", "POST"])
def api_get_trash_items():
    trash_index = load_json_file(".kjl_trash/trash_index.json", {})
    result = []
    trash_dir = os.path.join(BASE_DIR, "library_source", ".kjl_trash")

    updated_index = {}
    changed = False

    for trash_filename, info in trash_index.items():
        full_trash_path = os.path.join(trash_dir, trash_filename)
        if os.path.exists(full_trash_path):
            updated_index[trash_filename] = info
            result.append({
                "id": trash_filename,
                "name": info["filename"],
                "path": info["original_path"],
                "trash_path": full_trash_path,
                "deleted_at": info["deleted_at"],
                "size": info["size"],
                "extension": info["extension"],
            })
        else:
            changed = True

    if changed:
        save_json_file(".kjl_trash/trash_index.json", updated_index)

    return jsonify(result)


@library_bp.route("/api/restore_from_trash", methods=["GET", "POST"])
def api_restore_from_trash():
    req_data = request.json or {}
    trash_filenames = req_data.get("trashFilenames", [])
    if not isinstance(trash_filenames, list):
        trash_filenames = [trash_filenames]

    trash_index = load_json_file(".kjl_trash/trash_index.json", {})
    trash_dir = os.path.join(BASE_DIR, "library_source", ".kjl_trash")

    success_count = 0
    errors = []

    for tf in trash_filenames:
        if tf not in trash_index:
            errors.append(f"Introuvable: {tf}")
            continue

        info = trash_index[tf]
        src_path = os.path.join(trash_dir, tf)
        dest_path = os.path.abspath(info["original_path"])

        if not is_safe_browse_path(dest_path):
            errors.append(f"Restauration refusÃ©e : destination systÃ¨me protÃ©gÃ©e pour {info['filename']}")
            continue

        os.makedirs(os.path.dirname(dest_path), exist_ok=True)

        try:
            shutil.move(src_path, dest_path)
            del trash_index[tf]
            success_count += 1
        except Exception as e:
            errors.append(f"Erreur de restauration de {info['filename']}: {str(e)}")

    save_json_file(".kjl_trash/trash_index.json", trash_index)
    return jsonify({"success": success_count > 0, "count": success_count, "errors": errors})


@library_bp.route("/api/empty_trash", methods=["GET", "POST"])
def api_empty_trash():
    trash_dir = os.path.join(BASE_DIR, "library_source", ".kjl_trash")
    try:
        if os.path.exists(trash_dir):
            shutil.rmtree(trash_dir)
        os.makedirs(trash_dir, exist_ok=True)
        saved = save_json_file(".kjl_trash/trash_index.json", {})
    except Exception as e:
        return api_error(f"Vidage de la corbeille impossible : {e}")
    return jsonify({"success": saved})


@library_bp.route("/api/smart_trash", methods=["GET", "POST"])
def api_smart_trash():
    req_data = request.json or {}
    filepaths = req_data.get("filepaths") or []
    if not isinstance(filepaths, list):
        filepaths = [filepaths]

    trash_dir = os.path.join(BASE_DIR, "library_source", ".kjl_trash")
    os.makedirs(trash_dir, exist_ok=True)
    trash_index = load_json_file(".kjl_trash/trash_index.json", {})

    success_count = 0
    errors = []

    for fp in filepaths:
        fp = str(fp).strip()
        if not fp or not os.path.isfile(fp):
            errors.append(f"Fichier introuvable : {fp}")
            continue

        filename = os.path.basename(fp)
        trash_filename = f"{int(time.time())}_{filename}"
        trash_path = os.path.join(trash_dir, trash_filename)

        try:
            shutil.move(fp, trash_path)
            trash_index[trash_filename] = {
                "filename": filename,
                "original_path": os.path.abspath(fp),
                "deleted_at": datetime.now().isoformat(),
                "size": os.path.getsize(trash_path),
                "extension": os.path.splitext(filename)[1].lower(),
            }
            success_count += 1
        except Exception as e:
            errors.append(f"Erreur smart-trash : {str(e)}")

    save_json_file(".kjl_trash/trash_index.json", trash_index)
    return jsonify({"success": success_count > 0, "count": success_count, "errors": errors})


@library_bp.route("/api/get_virtual_collections", methods=["GET", "POST"])
def api_get_virtual_collections():
    return jsonify(load_json_file(".kjl_collections.json", {}))


@library_bp.route("/api/create_virtual_collection", methods=["GET", "POST"])
def api_create_virtual_collection():
    req_data = request.json or {}
    name = str(req_data.get("name") or "").strip()
    if not name:
        return api_error("Nom de collection manquant.", 400)
    colls = load_json_file(".kjl_collections.json", {})
    if not isinstance(colls, dict):
        colls = {}
    colls.setdefault(name, [])
    if not save_json_file(".kjl_collections.json", colls):
        return api_error("Ã‰criture des collections impossible.")
    return jsonify(colls)


@library_bp.route("/api/add_to_virtual_collection", methods=["GET", "POST"])
def api_add_to_virtual_collection():
    req_data = request.json or {}
    coll_name = req_data.get("collName", "")
    filepaths = req_data.get("filepaths", [])

    colls = load_json_file(".kjl_collections.json", {})
    if coll_name not in colls:
        return api_error("Collection introuvable.", 404)

    for fp in filepaths:
        abs_fp = os.path.abspath(fp)
        if not os.path.exists(abs_fp):
            continue
        key = asset_storage_key(abs_fp)
        if key not in colls[coll_name]:
            colls[coll_name].append(key)

    if not save_json_file(".kjl_collections.json", colls):
        return api_error("Ã‰criture des collections impossible.")
    return jsonify(colls)


@library_bp.route("/api/remove_from_virtual_collection", methods=["GET", "POST"])
def api_remove_from_virtual_collection():
    req_data = request.json or {}
    coll_name = req_data.get("collName", "")
    filepaths = req_data.get("filepaths", [])

    colls = load_json_file(".kjl_collections.json", {})
    if coll_name in colls:
        for fp in filepaths:
            key = asset_storage_key(fp)
            if key in colls[coll_name]:
                colls[coll_name].remove(key)
            elif fp in colls[coll_name]:
                colls[coll_name].remove(fp)
        save_json_file(".kjl_collections.json", colls)
    return jsonify(colls)


@library_bp.route("/api/delete_virtual_collection", methods=["GET", "POST"])
def api_delete_virtual_collection():
    req_data = request.json or {}
    name = req_data.get("name", "")
    colls = load_json_file(".kjl_collections.json", {})
    if name in colls:
        del colls[name]
        save_json_file(".kjl_collections.json", colls)
    return jsonify(colls)


@library_bp.route("/api/open_file_default", methods=["POST"])
def api_open_file_default():
    req_data = request.json or {}
    try:
        filepath = resolve_document_path(req_data.get("filepath", ""))
    except Exception as err:
        return jsonify({"success": False, "error": str(err)}), 400

    try:
        sys_platform = sys.platform
        if sys_platform == "win32":
            os.startfile(filepath)
        elif sys_platform == "darwin":
            subprocess.run(["open", filepath])
        else:
            subprocess.run(["xdg-open", filepath])
        return jsonify({"success": True})
    except Exception as e:
        return jsonify({"success": False, "error": str(e)})


@library_bp.route("/api/insert_cad_block", methods=["GET", "POST"])
def api_insert_cad_block():
    req_data = request.json or {}
    cad_logger.serialize("api_insert_cad_block received payload", req_data)

    filepath = str(req_data.get("filepath") or "").strip()
    if not filepath:
        return api_error("Chemin de bloc manquant.", 400)

    try:
        abs_path = resolve_document_path(filepath)
    except Exception as err:
        return api_error(str(err), 404)

    payload = cad_proxy(
        "cad/insert_cad_block",
        {
            "filepath": abs_path,
            "interactive": bool(req_data.get("interactive", False)),
            "coords": req_data.get("coords") or {},
            "scale": float(req_data.get("scale", 1.0)),
            "rotation": float(req_data.get("rotation", 0.0)),
        },
        error_prefix="Insertion AutoCAD impossible",
    )
    payload["path"] = abs_path
    cad_logger.success("NET", f"Bloc '{payload.get('blockName', '')}' insÃ©rÃ© ({payload.get('strategy', '')}).", insert=True)
    return jsonify(payload)


@library_bp.route("/api/insert_entities_with_handles", methods=["GET", "POST"])
def api_insert_entities_with_handles():
    """Creates real AutoCAD entities via the in-process .NET plugin."""
    req_data = request.json or {}
    cad_logger.serialize("api_insert_entities_with_handles payload", req_data)
    payload = cad_proxy("cad/insert_entities_with_handles", req_data, error_prefix="Insertion AutoCAD impossible")
    cad_logger.serialize("api_insert_entities_with_handles returning response", payload)
    return jsonify(payload)


# =========================================================================
# LIBRARY FOLDERS (multi-folder library system)
# =========================================================================

@library_bp.route("/api/library_folders", methods=["GET", "POST"])
def api_library_folders():
    return jsonify(library_config_payload())


@library_bp.route("/api/library_folders/add", methods=["POST"])
def api_library_folders_add():
    req_data = request.json or {}
    raw_path = str(req_data.get("path") or "").strip()
    custom_name = str(req_data.get("name") or "").strip()
    activate = bool(req_data.get("activate", True))
    if not raw_path:
        return api_error("Chemin de dossier manquant.", 400)

    abs_path = os.path.abspath(raw_path)
    if not os.path.isdir(abs_path):
        return api_error(f"Le dossier spÃ©cifiÃ© est introuvable sur ce PC : {abs_path}", 404)
    if not is_safe_browse_path(abs_path):
        return api_error("Impossible d'ajouter un dossier système protégé comme bibliothèque.", 403)

    cfg = load_library_config()
    norm_target = os.path.normcase(abs_path)
    existing = next((item for item in cfg["libraries"] if os.path.normcase(os.path.abspath(item["path"])) == norm_target), None)
    if existing:
        if custom_name:
            existing["name"] = custom_name
            existing["updatedAt"] = datetime.now().isoformat()
        if activate:
            cfg["activeLibraryId"] = existing["id"]
        save_library_config(cfg)
        return jsonify({**library_config_payload(), "addedId": existing["id"], "alreadyExists": True})

    import uuid
    lib_id = f"lib_{uuid.uuid4().hex[:10]}"
    display_name = custom_name or os.path.basename(abs_path) or abs_path
    cfg["libraries"].append({
        "id": lib_id,
        "name": display_name,
        "path": abs_path,
        "isDefault": False,
        "createdAt": datetime.now().isoformat(),
        "updatedAt": "",
    })
    if activate:
        cfg["activeLibraryId"] = lib_id
    if not save_library_config(cfg):
        return api_error("Impossible de sauvegarder la configuration des bibliothÃ¨ques.", 500)
    return jsonify({**library_config_payload(), "addedId": lib_id, "alreadyExists": False})


@library_bp.route("/api/library_folders/activate", methods=["POST"])
def api_library_folders_activate():
    req_data = request.json or {}
    lib_id = str(req_data.get("id") or "").strip()
    if not lib_id:
        return api_error("Identifiant de bibliothÃ¨que manquant.", 400)
    cfg = load_library_config()
    if not any(item["id"] == lib_id for item in cfg["libraries"]):
        return api_error("BibliothÃ¨que introuvable dans la configuration.", 404)
    cfg["activeLibraryId"] = lib_id
    save_library_config(cfg)
    return jsonify(library_config_payload())


@library_bp.route("/api/library_folders/update", methods=["POST"])
def api_library_folders_update():
    req_data = request.json or {}
    lib_id = str(req_data.get("id") or "").strip()
    new_path_raw = req_data.get("path")
    new_name = req_data.get("name")
    if not lib_id:
        return api_error("Identifiant de bibliothÃ¨que manquant.", 400)

    cfg = load_library_config()
    target = next((item for item in cfg["libraries"] if item["id"] == lib_id), None)
    if not target:
        return api_error("BibliothÃ¨que introuvable dans la configuration.", 404)

    remapped_count = 0
    if new_path_raw is not None:
        new_path_str = str(new_path_raw).strip()
        if not new_path_str:
            return api_error("Le nouveau chemin ne peut pas Ãªtre vide.", 400)
        new_abs = os.path.abspath(new_path_str)
        if not os.path.isdir(new_abs):
            return api_error(f"Le nouveau dossier est introuvable : {new_abs}", 404)
        if not is_safe_browse_path(new_abs):
            return api_error("Impossible de définir un dossier système protégé comme bibliothèque.", 403)
        old_abs = os.path.abspath(target["path"])
        if os.path.normcase(old_abs) != os.path.normcase(new_abs):
            remapped_count = remap_library_metadata(old_abs, new_abs)
            target["path"] = new_abs
            if not new_name and (not target.get("name") or target["name"] == os.path.basename(old_abs)):
                target["name"] = os.path.basename(new_abs) or new_abs

    if new_name is not None and str(new_name).strip():
        target["name"] = str(new_name).strip()

    target["updatedAt"] = datetime.now().isoformat()
    if not save_library_config(cfg):
        return api_error("Impossible de sauvegarder la configuration mise Ã  jour.", 500)
    return jsonify({**library_config_payload(), "remappedCount": remapped_count})


@library_bp.route("/api/library_folders/remove", methods=["POST"])
def api_library_folders_remove():
    req_data = request.json or {}
    lib_id = str(req_data.get("id") or "").strip()
    if not lib_id:
        return api_error("Identifiant de bibliothÃ¨que manquant.", 400)

    cfg = load_library_config()
    if len(cfg["libraries"]) <= 1:
        return api_error("Au moins un dossier bibliothÃ¨que doit rester configurÃ©.", 400)

    remaining = [item for item in cfg["libraries"] if item["id"] != lib_id]
    if len(remaining) == len(cfg["libraries"]):
        return api_error("BibliothÃ¨que introuvable.", 404)

    cfg["libraries"] = remaining
    if cfg["activeLibraryId"] == lib_id:
        cfg["activeLibraryId"] = remaining[0]["id"]
    save_library_config(cfg)
    return jsonify(library_config_payload())


# =========================================================================
# LIBRARY ASSETS & METADATA
# =========================================================================

@library_bp.route("/api/get_library_assets", methods=["GET", "POST"])
def api_get_library_assets():
    req_data = request.json or {}
    lib_id = str(req_data.get("libraryId") or "").strip()
    entry = get_active_library_entry(lib_id)
    if not entry or not entry.get("exists"):
        return jsonify({"success": True, "assets": [], "library": entry})

    root = entry["path"]
    assets = []
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = [d for d in dirnames if not is_hidden_entry(d)]
        for filename in filenames:
            if is_hidden_entry(filename):
                continue
            ext = os.path.splitext(filename)[1].lower()
            if ext not in LIBRARY_IMPORT_EXTENSIONS:
                continue
            full_path = os.path.join(dirpath, filename)
            try:
                st = os.stat(full_path)
            except OSError:
                continue
            rel_path = os.path.relpath(full_path, root).replace("\\", "/")
            assets.append({
                "id": build_asset_id(full_path),
                "path": full_path,
                "relativePath": rel_path,
                "name": os.path.splitext(filename)[0],
                "filename": filename,
                "extension": ext.lstrip("."),
                "size": int(st.st_size),
                "sizeFormatted": format_size(int(st.st_size)),
                "modified": datetime.fromtimestamp(st.st_mtime).isoformat(),
                "libraryId": entry["id"],
                "libraryName": entry["name"],
            })
    assets.sort(key=lambda r: str(r.get("relativePath") or "").lower())
    return jsonify({"success": True, "assets": assets, "library": entry})


@library_bp.route("/api/get_frequent_assets", methods=["GET", "POST"])
def api_get_frequent_assets():
    """Returns frequently used assets based on insertion history."""
    history = load_json_file(".kjl_insertion_history.json", [])
    if not isinstance(history, list):
        history = []
    # Count occurrences
    counts = {}
    for item in history:
        path = item.get("path") or item.get("filepath") or ""
        if path:
            counts[path] = counts.get(path, 0) + 1
    # Sort by count and return top 20
    sorted_items = sorted(counts.items(), key=lambda x: x[1], reverse=True)[:20]
    result = []
    for path, count in sorted_items:
        if os.path.isfile(path):
            result.append({
                "path": path,
                "name": os.path.basename(path),
                "count": count,
            })
    return jsonify({"success": True, "assets": result})


@library_bp.route("/api/get_contextual_suggestions", methods=["GET", "POST"])
def api_get_contextual_suggestions():
    """Returns contextual suggestions based on current selection/context."""
    req_data = request.json or {}
    context = req_data.get("context") or {}
    # For now, return empty suggestions - this can be enhanced later
    return jsonify({"success": True, "suggestions": []})


@library_bp.route("/api/get_insertion_history", methods=["GET", "POST"])
def api_get_insertion_history():
    """Returns the insertion history."""
    history = load_json_file(".kjl_insertion_history.json", [])
    if not isinstance(history, list):
        history = []
    return jsonify({"success": True, "history": history[-100:]})


@library_bp.route("/api/log_insertion", methods=["GET", "POST"])
def api_log_insertion():
    """Logs an insertion event."""
    req_data = request.json or {}
    filepath = str(req_data.get("filepath") or req_data.get("path") or "").strip()
    if not filepath:
        return api_error("Chemin manquant.", 400)

    history = load_json_file(".kjl_insertion_history.json", [])
    if not isinstance(history, list):
        history = []

    entry = {
        "path": filepath,
        "name": os.path.basename(filepath),
        "timestamp": datetime.now().isoformat(),
        "blockName": req_data.get("blockName") or "",
        "coords": req_data.get("coords") or {},
    }
    history.append(entry)
    # Keep only last 500 entries
    history = history[-500:]
    save_json_file(".kjl_insertion_history.json", history)
    return jsonify({"success": True})


@library_bp.route("/api/toggle_favorite", methods=["GET", "POST"])
def api_toggle_favorite():
    """Toggles a file's favorite status."""
    req_data = request.json or {}
    filepath = str(req_data.get("filepath") or "").strip()
    if not filepath:
        return api_error("Chemin manquant.", 400)

    favs = load_json_file(".kjl_favorites.json", [])
    if not isinstance(favs, list):
        favs = []

    if filepath in favs:
        favs.remove(filepath)
        is_fav = False
    else:
        favs.append(filepath)
        is_fav = True

    save_json_file(".kjl_favorites.json", favs)
    return jsonify({"success": True, "isFavorite": is_fav, "favorites": favs})


@library_bp.route("/api/get_styles", methods=["GET", "POST"])
def api_get_styles():
    """Returns available styles."""
    return jsonify({"success": True, "styles": []})


@library_bp.route("/api/get_local_library_content", methods=["GET", "POST"])
def api_get_local_library_content():
    """Returns content of the local library."""
    req_data = request.json or {}
    lib_id = str(req_data.get("libraryId") or "").strip()
    entry = get_active_library_entry(lib_id)
    if not entry or not entry.get("exists"):
        return jsonify({"success": True, "content": [], "library": entry})

    root = entry["path"]
    content = []
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = [d for d in dirnames if not is_hidden_entry(d)]
        for filename in filenames:
            if is_hidden_entry(filename):
                continue
            ext = os.path.splitext(filename)[1].lower()
            if ext not in LIBRARY_IMPORT_EXTENSIONS:
                continue
            full_path = os.path.join(dirpath, filename)
            try:
                st = os.stat(full_path)
            except OSError:
                continue
            rel_path = os.path.relpath(full_path, root).replace("\\", "/")
            content.append({
                "id": build_asset_id(full_path),
                "path": full_path,
                "relativePath": rel_path,
                "name": os.path.splitext(filename)[0],
                "filename": filename,
                "extension": ext.lstrip("."),
                "size": int(st.st_size),
                "sizeFormatted": format_size(int(st.st_size)),
                "modified": datetime.fromtimestamp(st.st_mtime).isoformat(),
            })
    content.sort(key=lambda r: str(r.get("relativePath") or "").lower())
    return jsonify({"success": True, "content": content, "library": entry})


@library_bp.route("/api/get_all_duplicates", methods=["GET", "POST"])
def api_get_all_duplicates():
    """Returns all duplicate assets in the library."""
    records = library_asset_records(all_libraries=True)
    by_name = {}
    for record in records:
        name = record["name"].upper()
        by_name.setdefault(name, []).append(record)

    duplicates = []
    for name, items in by_name.items():
        if len(items) > 1:
            duplicates.append({
                "name": name,
                "items": items,
                "count": len(items),
            })
    return jsonify({"success": True, "duplicates": duplicates})


@library_bp.route("/api/batch_add_tags", methods=["GET", "POST"])
def api_batch_add_tags():
    """Adds tags to multiple files."""
    req_data = request.json or {}
    filepaths = req_data.get("filepaths") or []
    tags = req_data.get("tags") or []
    if not isinstance(filepaths, list) or not filepaths:
        return api_error("Aucun fichier spÃ©cifiÃ©.", 400)
    if not isinstance(tags, list) or not tags:
        return api_error("Aucun tag spÃ©cifiÃ©.", 400)

    tag_data = load_json_file(".kjl_tags.json", {})
    if not isinstance(tag_data, dict):
        tag_data = {}

    for fp in filepaths:
        key = asset_storage_key(fp)
        tag_data.setdefault(key, [])
        for tag in tags:
            if tag not in tag_data[key]:
                tag_data[key].append(tag)

    save_json_file(".kjl_tags.json", tag_data)
    return jsonify({"success": True, "tags": tag_data})


@library_bp.route("/api/batch_set_tags", methods=["GET", "POST"])
def api_batch_set_tags():
    """Sets tags for multiple files (replaces existing)."""
    req_data = request.json or {}
    filepaths = req_data.get("filepaths") or []
    tags = req_data.get("tags") or []
    if not isinstance(filepaths, list) or not filepaths:
        return api_error("Aucun fichier spÃ©cifiÃ©.", 400)

    tag_data = load_json_file(".kjl_tags.json", {})
    if not isinstance(tag_data, dict):
        tag_data = {}

    for fp in filepaths:
        key = asset_storage_key(fp)
        tag_data[key] = list(tags) if isinstance(tags, list) else []

    save_json_file(".kjl_tags.json", tag_data)
    return jsonify({"success": True, "tags": tag_data})


@library_bp.route("/api/move_to_trash", methods=["GET", "POST"])
def api_move_to_trash():
    """Moves files to trash."""
    req_data = request.json or {}
    filepaths = req_data.get("filepaths") or []
    if not isinstance(filepaths, list):
        filepaths = [filepaths]

    trash_dir = os.path.join(BASE_DIR, "library_source", ".kjl_trash")
    os.makedirs(trash_dir, exist_ok=True)
    trash_index = load_json_file(".kjl_trash/trash_index.json", {})

    success_count = 0
    errors = []

    for fp in filepaths:
        fp = str(fp).strip()
        if not fp or not os.path.isfile(fp):
            errors.append(f"Fichier introuvable : {fp}")
            continue

        filename = os.path.basename(fp)
        trash_filename = f"{int(time.time())}_{filename}"
        trash_path = os.path.join(trash_dir, trash_filename)

        try:
            shutil.move(fp, trash_path)
            trash_index[trash_filename] = {
                "filename": filename,
                "original_path": os.path.abspath(fp),
                "deleted_at": datetime.now().isoformat(),
                "size": os.path.getsize(trash_path),
                "extension": os.path.splitext(filename)[1].lower(),
            }
            success_count += 1
        except Exception as e:
            errors.append(f"Erreur : {str(e)}")

    save_json_file(".kjl_trash/trash_index.json", trash_index)
    return jsonify({"success": success_count > 0, "count": success_count, "errors": errors})


