"""Automatic DWG restore points created before Workflow Studio executions."""
from __future__ import annotations

import json
import os
import re
import shutil
import threading
import uuid
from datetime import datetime
from typing import Any

from flask import jsonify, request

from backend.routes import backup_bp
from backend.helpers import api_error, is_safe_browse_path
from backend.state import BASE_DIR, STATE_LOCK, WATCHDOG_STATE

BACKUP_DIR = os.path.join(BASE_DIR, ".kjl_cache", "workflow_backups")
MAX_BACKUPS = 20
DRAWING_EXTENSIONS = {".dwg", ".dxf"}

_backup_lock = threading.Lock()


def _index_path() -> str:
    return os.path.join(BACKUP_DIR, "_index.json")


def _read_index() -> list[dict[str, Any]]:
    path = _index_path()
    if not os.path.isfile(path):
        return []
    try:
        with open(path, "r", encoding="utf-8") as fh:
            data = json.load(fh)
        return data if isinstance(data, list) else []
    except Exception:
        return []


def _write_index(entries: list[dict[str, Any]]) -> None:
    os.makedirs(BACKUP_DIR, exist_ok=True)
    tmp_path = f"{_index_path()}.{os.getpid()}.{threading.get_ident()}.tmp"
    with open(tmp_path, "w", encoding="utf-8") as fh:
        json.dump(entries, fh, ensure_ascii=False, indent=2)
    os.replace(tmp_path, _index_path())


def _prune(entries: list[dict[str, Any]], keep: int | None = None) -> list[dict[str, Any]]:
    limit = MAX_BACKUPS if keep is None else keep
    entries.sort(key=lambda entry: str(entry.get("createdAt") or ""), reverse=True)
    kept, dropped = entries[:limit], entries[limit:]
    for entry in dropped:
        try:
            os.remove(os.path.join(BACKUP_DIR, str(entry.get("backupFile") or "")))
        except OSError:
            pass
    return kept


def _safe_stem(name: str) -> str:
    stem = os.path.splitext(os.path.basename(name))[0]
    cleaned = re.sub(r"[^A-Za-z0-9_-]+", "_", stem).strip("_")[:40]
    return cleaned or "dessin"


def _resolve_active_drawing(requested_path: str) -> str:
    path = (requested_path or "").strip()
    if path:
        return path
    with STATE_LOCK:
        return str(WATCHDOG_STATE.get("document_path") or "").strip()


@backup_bp.route("/api/workflow_backup_create", methods=["POST"])
def api_workflow_backup_create():
    req_data = request.json or {}
    source_path = _resolve_active_drawing(str(req_data.get("documentPath") or ""))
    if not source_path:
        return api_error(
            "Aucun dessin DWG enregistré n'est actif dans AutoCAD : point de restauration non créé.",
            400,
        )
    ext = os.path.splitext(source_path)[1].lower()
    if ext not in DRAWING_EXTENSIONS:
        return api_error("Seuls les dessins .dwg et .dxf peuvent être sauvegardés.", 400)
    if not is_safe_browse_path(source_path):
        return api_error("Point de restauration refusé : dossier système protégé.", 403)
    if not os.path.isfile(source_path):
        return api_error(f"Dessin introuvable sur le disque : {source_path}", 404)

    now = datetime.now()
    backup_id = uuid.uuid4().hex[:12]
    backup_filename = f"{now.strftime('%Y%m%d-%H%M%S')}_{backup_id}_{_safe_stem(source_path)}{ext}"
    backup_path = os.path.join(BACKUP_DIR, backup_filename)
    try:
        os.makedirs(BACKUP_DIR, exist_ok=True)
        shutil.copy2(source_path, backup_path)
    except OSError as err:
        return api_error(f"Copie du dessin impossible (fichier verrouillé par AutoCAD ?) : {err}", 409)

    entry = {
        "id": backup_id,
        "originalPath": source_path,
        "originalName": os.path.basename(source_path),
        "backupFile": backup_filename,
        "workflowName": str(req_data.get("workflowName") or ""),
        "createdAt": now.isoformat(timespec="milliseconds"),
        "sizeBytes": os.path.getsize(backup_path),
    }
    with _backup_lock:
        entries = _prune(_read_index() + [entry])
        _write_index(entries)
    return jsonify({"success": True, "backup": entry})


@backup_bp.route("/api/workflow_backup_restore", methods=["POST"])
def api_workflow_backup_restore():
    req_data = request.json or {}
    backup_id = str(req_data.get("backupId") or "").strip()
    if not backup_id:
        return api_error("Identifiant de point de restauration manquant.", 400)

    with _backup_lock:
        entries = _read_index()
    entry = next((item for item in entries if item.get("id") == backup_id), None)
    if entry is None:
        return api_error("Point de restauration introuvable.", 404)

    backup_path = os.path.join(BACKUP_DIR, str(entry.get("backupFile") or ""))
    original_path = str(entry.get("originalPath") or "")
    if not os.path.isfile(backup_path):
        return api_error("Fichier de sauvegarde manquant sur le disque.", 404)
    if not original_path or not is_safe_browse_path(original_path):
        return api_error("Chemin d'origine invalide.", 400)
    parent = os.path.dirname(os.path.abspath(original_path))
    if not os.path.isdir(parent):
        return api_error(f"Dossier d'origine introuvable : {parent}", 400)

    tmp_path = f"{original_path}.{os.getpid()}.restore.tmp"
    try:
        shutil.copy2(backup_path, tmp_path)
        os.replace(tmp_path, original_path)
    except OSError as err:
        try:
            os.remove(tmp_path)
        except OSError:
            pass
        return api_error(
            "Restauration impossible : le dessin est probablement ouvert dans AutoCAD. "
            f"Fermez-le sans enregistrer puis réessayez. ({err})",
            409,
        )

    return jsonify({
        "success": True,
        "backupId": backup_id,
        "restoredPath": original_path,
        "restoredAt": datetime.now().isoformat(timespec="seconds"),
    })
