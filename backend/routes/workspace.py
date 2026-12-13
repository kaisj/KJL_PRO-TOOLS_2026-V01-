"""CAD project workspace persistence (.kjlproj on disk, per CAD file)."""
from __future__ import annotations

import hashlib
import json
import os
import threading
from datetime import datetime
from typing import Any

from flask import jsonify, request

from backend.routes import workspace_bp
from backend.helpers import api_error
from backend.state import BASE_DIR

_workspace_lock = threading.Lock()


def _workspace_dir():
    wdir = os.path.join(BASE_DIR, "workspaces")
    os.makedirs(wdir, exist_ok=True)
    return wdir


def _workspace_index_path():
    return os.path.join(_workspace_dir(), "_index.json")


def _normalize_cad_path(path_str):
    if not path_str:
        return ""
    return str(path_str).strip().replace("/", "\\").lower()


def _build_workspace_id(cad_file_path, cad_file_name):
    norm_path = _normalize_cad_path(cad_file_path)
    base_name = os.path.basename(cad_file_path or cad_file_name or "workspace").strip() or "workspace"
    stem = os.path.splitext(base_name)[0]
    slug = "".join(c if c.isalnum() or c in "-_" else "_" for c in stem)[:48] or "projet"
    key_source = norm_path or base_name.lower()
    digest = hashlib.sha1(key_source.encode("utf-8")).hexdigest()[:10]
    return f"{slug}__{digest}"


def _atomic_write_json(file_path, payload):
    parent = os.path.dirname(os.path.abspath(file_path))
    if parent:
        os.makedirs(parent, exist_ok=True)
    tmp_path = f"{file_path}.{os.getpid()}.{threading.get_ident()}.tmp"
    with open(tmp_path, "w", encoding="utf-8") as fh:
        json.dump(payload, fh, ensure_ascii=False, indent=2)
    os.replace(tmp_path, file_path)


def _read_workspace_index():
    idx_path = _workspace_index_path()
    if not os.path.isfile(idx_path):
        return []
    try:
        with open(idx_path, "r", encoding="utf-8") as fh:
            data = json.load(fh)
        return data if isinstance(data, list) else []
    except Exception:
        return []


def _write_workspace_index(entries):
    _atomic_write_json(_workspace_index_path(), entries)


def _compute_snapshot_stats(snapshot):
    data = snapshot.get("data") if isinstance(snapshot, dict) else {}
    if not isinstance(data, dict):
        data = {}
    poly = data.get("polyline") if isinstance(data.get("polyline"), dict) else {}
    coords = poly.get("coords") if isinstance(poly.get("coords"), list) else []
    return {
        "blocks": len(data.get("blockCounter") or []) if isinstance(data.get("blockCounter"), list) else 0,
        "layers": len(data.get("layers") or []) if isinstance(data.get("layers"), list) else 0,
        "blockDefs": len(data.get("blockDefinitions") or []) if isinstance(data.get("blockDefinitions"), list) else 0,
        "polylineVertices": len(coords),
        "takeoffLayers": len(data.get("polylineTakeoff") or []) if isinstance(data.get("polylineTakeoff"), list) else 0,
    }


def _upsert_workspace_index(entry_id, snapshot, vault_path, target_path=""):
    entries = _read_workspace_index()
    norm_cad_path = _normalize_cad_path(snapshot.get("cadFilePath") or "")
    cad_name = str(snapshot.get("cadFileName") or "").strip()
    new_entry = {
        "id": entry_id,
        "projectName": str(snapshot.get("projectName") or cad_name or "Projet CAD"),
        "cadFileName": cad_name,
        "cadFilePath": str(snapshot.get("cadFilePath") or ""),
        "normCadPath": norm_cad_path,
        "vaultPath": vault_path,
        "targetPath": target_path or str(snapshot.get("projectFilePath") or ""),
        "savedAt": str(snapshot.get("savedAt") or datetime.now().isoformat()),
        "stats": _compute_snapshot_stats(snapshot),
    }
    filtered = [e for e in entries if e.get("id") != entry_id]
    filtered.insert(0, new_entry)
    _write_workspace_index(filtered[:100])
    return new_entry


@workspace_bp.route("/api/workspace_list", methods=["GET", "POST"])
def api_workspace_list():
    with _workspace_lock:
        entries = _read_workspace_index()
        valid = []
        changed = False
        for item in entries:
            vpath = item.get("vaultPath") or ""
            if vpath and os.path.isfile(vpath):
                valid.append(item)
            else:
                changed = True
        if changed:
            _write_workspace_index(valid)
    return jsonify({"success": True, "workspaces": valid})


@workspace_bp.route("/api/workspace_save", methods=["POST"])
def api_workspace_save():
    req_data = request.json or {}
    snapshot = req_data.get("snapshot")
    if not isinstance(snapshot, dict):
        return api_error("InstantanÃ© de projet invalide.", 400)

    cad_name = str(req_data.get("cadFileName") or snapshot.get("cadFileName") or "").strip()
    cad_path = str(req_data.get("cadFilePath") or snapshot.get("cadFilePath") or "").strip()
    target_path = str(req_data.get("targetPath") or snapshot.get("projectFilePath") or "").strip()
    explicit_id = str(req_data.get("id") or snapshot.get("workspaceId") or "").strip()
    entry_id = explicit_id or _build_workspace_id(cad_path, cad_name or str(snapshot.get("projectName") or "workspace"))

    saved_at = datetime.now().isoformat()
    snapshot = dict(snapshot)
    snapshot["version"] = 1
    snapshot["workspaceId"] = entry_id
    snapshot["cadFileName"] = cad_name
    snapshot["cadFilePath"] = cad_path
    snapshot["savedAt"] = saved_at
    if target_path:
        snapshot["projectFilePath"] = target_path
        if not snapshot.get("projectName") or snapshot.get("projectName") == "Projet sans titre":
            snapshot["projectName"] = os.path.basename(target_path)

    vault_path = os.path.join(_workspace_dir(), f"{entry_id}.kjlproj")

    with _workspace_lock:
        try:
            _atomic_write_json(vault_path, snapshot)
            if target_path:
                _atomic_write_json(target_path, snapshot)
            entry = _upsert_workspace_index(entry_id, snapshot, vault_path, target_path)
        except Exception as err:
            return api_error(f"Ã‰chec de sauvegarde du projet CAD : {err}")

    return jsonify({
        "success": True,
        "id": entry_id,
        "savedAt": saved_at,
        "vaultPath": vault_path,
        "targetPath": target_path,
        "projectName": entry["projectName"],
        "stats": entry["stats"],
    })


@workspace_bp.route("/api/workspace_load", methods=["POST"])
def api_workspace_load():
    req_data = request.json or {}
    file_path = str(req_data.get("filePath") or "").strip()
    req_id = str(req_data.get("id") or "").strip()
    cad_path = str(req_data.get("cadFilePath") or "").strip()
    cad_name = str(req_data.get("cadFileName") or "").strip()
    norm_cad_path = _normalize_cad_path(cad_path)

    with _workspace_lock:
        if file_path:
            if not os.path.isfile(file_path):
                return api_error(f"Fichier projet introuvable : {file_path}", 404)
            try:
                with open(file_path, "r", encoding="utf-8") as fh:
                    snapshot = json.load(fh)
                if not isinstance(snapshot, dict) or not isinstance(snapshot.get("data"), dict):
                    return api_error("Ce fichier n'est pas un projet KJL Pro Tools valide.", 400)
                entry_id = str(snapshot.get("workspaceId") or _build_workspace_id(
                    snapshot.get("cadFilePath") or "",
                    snapshot.get("cadFileName") or os.path.basename(file_path),
                ))
                snapshot["workspaceId"] = entry_id
                snapshot["projectFilePath"] = os.path.abspath(file_path)
                if not snapshot.get("projectName"):
                    snapshot["projectName"] = os.path.basename(file_path)
                vault_path = os.path.join(_workspace_dir(), f"{entry_id}.kjlproj")
                _atomic_write_json(vault_path, snapshot)
                entry = _upsert_workspace_index(entry_id, snapshot, vault_path, os.path.abspath(file_path))
                return jsonify({"success": True, "exists": True, "id": entry_id, "snapshot": snapshot, "entry": entry})
            except Exception as err:
                return api_error(f"Lecture du projet impossible : {err}")

        entries = _read_workspace_index()
        matched = None
        if req_id:
            matched = next((e for e in entries if e.get("id") == req_id), None)
        if not matched and norm_cad_path:
            matched = next((e for e in entries if e.get("normCadPath") == norm_cad_path), None)
        if not matched and cad_name:
            matched = next(
                (e for e in entries if str(e.get("cadFileName") or "").lower() == cad_name.lower()),
                None,
            )

        if not matched:
            return jsonify({"success": True, "exists": False})

        vpath = matched.get("vaultPath") or ""
        tpath = matched.get("targetPath") or ""
        read_path = tpath if (tpath and os.path.isfile(tpath)) else vpath
        if not read_path or not os.path.isfile(read_path):
            return jsonify({"success": True, "exists": False})

        try:
            with open(read_path, "r", encoding="utf-8") as fh:
                snapshot = json.load(fh)
            return jsonify({
                "success": True,
                "exists": True,
                "id": matched.get("id"),
                "snapshot": snapshot,
                "entry": matched,
            })
        except Exception as err:
            return api_error(f"Chargement du cache projet impossible : {err}")


@workspace_bp.route("/api/workspace_delete", methods=["POST"])
def api_workspace_delete():
    req_data = request.json or {}
    entry_id = str(req_data.get("id") or "").strip()
    if not entry_id:
        return api_error("Identifiant du projet requis.", 400)

    with _workspace_lock:
        entries = _read_workspace_index()
        kept = [e for e in entries if e.get("id") != entry_id]
        _write_workspace_index(kept)
        vpath = os.path.join(_workspace_dir(), f"{entry_id}.kjlproj")
        if os.path.isfile(vpath):
            try:
                os.remove(vpath)
            except Exception:
                pass
    return jsonify({"success": True, "workspaces": kept})


@workspace_bp.route("/api/workspace_choose_open", methods=["POST"])
def api_workspace_choose_open():
    req_data = request.json or {}
    initial_dir = str(req_data.get("initialDir") or "").strip()
    if not initial_dir or not os.path.isdir(initial_dir):
        initial_dir = _workspace_dir()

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
                DefExt="kjlproj",
                Title="Ouvrir un projet KJL Pro Tools (.kjlproj)",
                Filter="Projet KJL Pro Tools (*.kjlproj;*.json)\0*.kjlproj;*.json\0",
                FilterIndex=1,
            )
        except Exception as err:
            args = getattr(err, "args", ())
            if len(args) >= 2 and args[0] == 0 and args[1] == "GetOpenFileNameW":
                return jsonify({"success": True, "cancelled": True})
            raise
    except Exception as err:
        return api_error(f"BoÃ®te d'ouverture indisponible : {err}")

    if not chosen:
        return jsonify({"success": True, "cancelled": True})

    chosen = os.path.abspath(str(chosen))
    with workspace_bp.app.test_request_context(json={"filePath": chosen}):
        return api_workspace_load()


@workspace_bp.route("/api/workspace_choose_save_as", methods=["POST"])
def api_workspace_choose_save_as():
    req_data = request.json or {}
    default_name = str(req_data.get("defaultName") or "projet.kjlproj").strip()
    if not default_name.lower().endswith(".kjlproj"):
        default_name = f"{os.path.splitext(default_name)[0]}.kjlproj"
    initial_dir = str(req_data.get("initialDir") or "").strip()
    if not initial_dir or not os.path.isdir(initial_dir):
        initial_dir = _workspace_dir()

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
                DefExt="kjlproj",
                Title="Enregistrer le projet sous...",
                Filter="Projet KJL Pro Tools (*.kjlproj)\0*.kjlproj\0JSON (*.json)\0*.json\0",
                FilterIndex=1,
            )
        except Exception as err:
            args = getattr(err, "args", ())
            if len(args) >= 2 and args[0] == 0 and args[1] == "GetSaveFileNameW":
                return jsonify({"success": True, "cancelled": True, "path": None})
            raise
    except Exception as err:
        return api_error(f"BoÃ®te d'enregistrement indisponible : {err}")

    if not chosen:
        return jsonify({"success": True, "cancelled": True, "path": None})
    chosen = str(chosen)
    if not (chosen.lower().endswith(".kjlproj") or chosen.lower().endswith(".json")):
        chosen += ".kjlproj"
    return jsonify({"success": True, "cancelled": False, "path": os.path.abspath(chosen)})
