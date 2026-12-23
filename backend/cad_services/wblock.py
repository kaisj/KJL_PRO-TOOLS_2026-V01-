"""WBLOCK export path resolution and batch bridge calls."""
from __future__ import annotations

import os

from backend.cad_services.errors import ServiceError
from backend.cad_services.proxy import call_cad_proxy
from backend.state import BASE_DIR


def wblock_export_path(block_name: str, export_dir: str | None = None) -> str:
    """Resolves a real user-selected export directory without silent fallback."""
    if export_dir is None:
        export_dir = os.path.join(BASE_DIR, "library_source", "exports")
    export_dir = os.path.abspath(str(export_dir))
    if not os.path.isdir(export_dir):
        raise ValueError(f"Dossier d'export introuvable : {export_dir}")
    safe_name = "".join(c if c.isalnum() or c in "-_" else "_" for c in block_name)
    return os.path.join(export_dir, f"{safe_name}.dwg")


class WBlockService:
    """Exports one or many blocks as DWG files through the CAD bridge."""

    def __init__(self, call_cad=call_cad_proxy, *, base_dir: str = BASE_DIR):
        self._call_cad = call_cad
        self._base_dir = base_dir

    def export_wblock(self, payload: dict) -> dict:
        block_name = str(payload.get("blockName") or payload.get("name") or "").strip()
        if not block_name:
            raise ServiceError("Nom de bloc manquant.", 400)
        try:
            output = wblock_export_path(
                block_name, payload.get("path") or payload.get("exportPath")
            )
        except Exception as err:
            raise ServiceError(f"Chemin d'export invalide : {err}", 400) from err
        return self._call_cad(
            "cad/export_wblock",
            {"blockName": block_name, "outputPath": output},
            error_prefix="Export WBlock impossible",
        )

    def batch_export_wblocks(self, payload: dict) -> dict:
        block_names = payload.get("blockNames") or payload.get("names") or []
        if not block_names:
            raise ServiceError("Aucun bloc à exporter.", 400)
        export_dir = payload.get("path") or payload.get("exportPath")
        try:
            if export_dir:
                export_dir = os.path.abspath(str(export_dir))
                if not os.path.isdir(export_dir):
                    raise ServiceError(f"Dossier d'export introuvable : {export_dir}", 400)
            else:
                export_dir = os.path.join(self._base_dir, "library_source", "exports")
                os.makedirs(export_dir, exist_ok=True)
        except ServiceError:
            raise
        except Exception as err:
            raise ServiceError(f"Chemin d'export invalide : {err}", 400) from err

        items = [
            {"name": str(name), "outputPath": wblock_export_path(str(name), export_dir)}
            for name in block_names
        ]
        return self._call_cad(
            "cad/batch_export_wblocks",
            {"items": items, "exportDir": export_dir},
            timeout=300.0,
            error_prefix="Export WBlock impossible",
        )
