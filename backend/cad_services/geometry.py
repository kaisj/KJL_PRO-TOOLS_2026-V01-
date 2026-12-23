"""Geometry, selection, takeoff and generic CAD command operations."""
from __future__ import annotations

import os

from backend.cad_services.errors import ServiceError
from backend.cad_services.proxy import call_cad_proxy
from backend.helpers import (
    get_file_sha256,
    library_asset_records,
    resolve_document_path,
)


class GeometryService:
    """Bridge operations for geometry edits, tables, takeoffs and object commands."""

    def __init__(self, call_cad=call_cad_proxy):
        self._call_cad = call_cad

    def update_entities_live(self, payload: dict) -> dict:
        return self._call_cad(
            "cad/update_entities_live",
            payload,
            error_prefix="Mise à jour AutoCAD impossible",
        )

    def run_version_audit(self) -> list[dict]:
        records = library_asset_records(all_libraries=True)
        by_name = {record["name"].upper(): record for record in records}
        cad_items = self._call_cad(
            "cad/run_version_audit", {}, error_prefix="Audit des blocs impossible"
        )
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
        return result

    def update_asset(self, payload: dict) -> dict:
        name = str(payload.get("name") or "").strip()
        record = next(
            (
                r
                for r in library_asset_records(all_libraries=True)
                if r["name"].upper() == name.upper()
                or r["path"] == name
                or r["relativePath"] == name
            ),
            None,
        )
        if not record:
            raise ServiceError("Asset bibliothèque introuvable.", 404)
        return self._call_cad(
            "cad/update_asset",
            {"blockName": record["name"], "sourcePath": record["fullPath"]},
            error_prefix="Mise à jour du bloc impossible",
        )

    def scan_status(self) -> dict:
        from backend.helpers import scan_status_payload
        return scan_status_payload()

    def scan_definitions_status(self) -> dict:
        from backend.helpers import definition_scan_status_payload
        return definition_scan_status_payload()

    def scan_definitions_result(self) -> dict:
        return self._call_cad(
            "cad/scan_definitions_result",
            {},
            method="GET",
            error_prefix="Lecture des résultats impossible",
        )

    def run_block_count_selection(self) -> dict:
        return self._call_cad(
            "cad/run_block_count_selection",
            {},
            timeout=180.0,
            error_prefix="Comptage de la sélection impossible",
        )

    def colorize_selected_blocks(self, payload: dict) -> dict:
        return self._call_cad(
            "cad/colorize_selected_blocks",
            payload,
            timeout=180.0,
            error_prefix="Coloration des blocs sélectionnés impossible",
        )

    def search_drawing(self, payload: dict) -> dict:
        return self._call_cad(
            "cad/search_drawing",
            payload,
            timeout=120.0,
            error_prefix="Recherche dans le dessin impossible",
        )

    def zoom_entity(self, payload: dict) -> dict:
        return self._call_cad(
            "cad/zoom_entity",
            payload,
            timeout=30.0,
            error_prefix="Zoom automatique sur l'élément impossible",
        )

    def create_cad_table(self, payload: dict) -> dict:
        return self._call_cad(
            "cad/create_cad_table",
            payload,
            timeout=125.0,
            error_prefix="Création de table AutoCAD impossible",
        )

    def create_implantation_table(self, payload: dict) -> dict:
        return self._call_cad(
            "cad/create_implantation_table",
            payload,
            timeout=125.0,
            error_prefix="Création du tableau d'implantation impossible",
        )

    def distribute_blocks_polyline(self, payload: dict) -> dict:
        return self._call_cad(
            "cad/distribute_blocks_polyline",
            payload,
            timeout=120.0,
            error_prefix="Calepinage sur polyligne impossible",
        )

    def get_layer_takeoff(self, payload: dict) -> dict:
        return self._call_cad(
            "cad/get_layer_takeoff",
            payload,
            timeout=60.0,
            error_prefix="Calcul du métré par calque impossible",
        )

    def place_takeoff_mleader(self, payload: dict) -> dict:
        return self._call_cad(
            "cad/place_takeoff_mleader",
            payload,
            timeout=125.0,
            error_prefix="Placement du MLeader métré impossible",
        )

    def sync_takeoff_mleaders(self, payload: dict) -> dict:
        return self._call_cad(
            "cad/sync_takeoff_mleaders",
            payload,
            timeout=60.0,
            error_prefix="Synchronisation des MLeaders métré impossible",
        )

    def delete_takeoff_mleaders(self, payload: dict) -> dict:
        return self._call_cad(
            "cad/delete_takeoff_mleaders",
            payload,
            timeout=60.0,
            error_prefix="Suppression des MLeaders métré impossible",
        )

    def get_styles(self, payload: dict) -> dict:
        style_type = str(payload.get("type", "texts")).lower()
        return self._call_cad(
            "cad/get_styles",
            {"type": style_type},
            error_prefix="Lecture des styles AutoCAD impossible",
        )

    def select_polyline(self) -> dict:
        return self._call_cad(
            "cad/select_polyline",
            {},
            timeout=120.0,
            error_prefix="Sélection de polyligne impossible",
        )

    def check_polyline_modified(self) -> dict:
        return self._call_cad(
            "cad/check_polyline_modified",
            {},
            error_prefix="Vérification de polyligne impossible",
        )

    def get_tracked_polyline(self, payload: dict) -> dict:
        return self._call_cad(
            "cad/get_tracked_polyline",
            payload,
            timeout=15.0,
            error_prefix="Lecture live de la polyligne impossible",
        )

    def zoom_polyline(self, payload: dict) -> dict:
        return self._call_cad(
            "cad/zoom_polyline",
            payload,
            timeout=30.0,
            error_prefix="Cadrage AutoCAD de la polyligne impossible",
        )

    def reverse_polyline(self, payload: dict) -> dict:
        return self._call_cad(
            "cad/reverse_polyline",
            payload,
            timeout=30.0,
            error_prefix="Inversion de la polyligne impossible",
        )

    def draw_polyline(self, payload: dict) -> dict:
        return self._call_cad(
            "cad/draw_polyline",
            payload,
            timeout=45.0,
            error_prefix="Création de la polyligne dans AutoCAD impossible",
        )

    def batch_process_objects(self, payload: dict) -> dict:
        return self._call_cad(
            "cad/batch_process_objects",
            payload,
            timeout=120.0,
            error_prefix="Traitement batch AutoCAD impossible",
        )

    def select_batch_objects(self) -> dict:
        return self._call_cad(
            "cad/select_batch_objects",
            {},
            timeout=185.0,
            error_prefix="Sélection AutoCAD impossible",
        )

    def query_batch_objects(self, payload: dict) -> dict:
        return self._call_cad(
            "cad/query_batch_objects",
            payload,
            timeout=60.0,
            error_prefix="Lecture des entités AutoCAD impossible",
        )

    def select_by_criteria(self, payload: dict) -> dict:
        return self._call_cad(
            "cad/select_by_criteria",
            payload,
            timeout=120.0,
            error_prefix="Sélection par critères impossible",
        )

    def highlight_selection(self, payload: dict) -> dict:
        return self._call_cad(
            "cad/highlight_selection",
            payload,
            timeout=30.0,
            error_prefix="Highlight sélection impossible",
        )

    def execute_cad_command(self, payload: dict) -> dict:
        return self._call_cad(
            "cad/execute_cad_command",
            payload,
            timeout=185.0,
            error_prefix="Exécution de la commande AutoCAD impossible",
        )

    def get_recent_commands(self) -> dict:
        return self._call_cad(
            "cad/get_recent_commands",
            {},
            timeout=15.0,
            error_prefix="Lecture de l'historique des commandes AutoCAD impossible",
        )

    def batch_edit_attributes(self, payload: dict) -> dict:
        return self._call_cad(
            "cad/batch_edit_attributes",
            payload,
            timeout=120.0,
            error_prefix="Édition des attributs AutoCAD impossible",
        )

    def check_objects(self) -> dict:
        return self._call_cad(
            "cad/check_objects",
            {},
            error_prefix="Comptage des objets AutoCAD impossible",
        )

    def delete_objects(self, payload: dict) -> dict:
        entity_type = str(payload.get("type") or "").strip().lower()
        if entity_type not in ("blocks", "texts", "mleaders", "dims"):
            raise ServiceError("Type d'entité inconnu.", 400)
        return self._call_cad(
            "cad/delete_objects",
            {"type": entity_type},
            error_prefix="Suppression des entités impossible",
        )

    def get_asset_geometry(self, payload: dict) -> dict:
        asset_id = str(payload.get("assetId") or "").strip()
        file_path = str(payload.get("filePath") or payload.get("path") or "").strip()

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
                (
                    r
                    for r in library_asset_records(all_libraries=True)
                    if r["id"] == asset_id
                    or r["path"] == asset_id
                    or r["relativePath"] == asset_id
                    or r["name"] == asset_id
                ),
                None,
            )
            if record:
                full_path = record["fullPath"]
                rel_source = record["relativePath"]

        if not full_path or not os.path.isfile(full_path):
            raise ServiceError("Asset CAO introuvable dans les bibliothèques configurées.", 404)

        ext = os.path.splitext(full_path)[1].lower()
        if ext not in (".dwg", ".dxf"):
            raise ServiceError(
                f"L'aperçu 3D supporte les fichiers .dwg et .dxf (reçu : {ext or 'inconnu'}).",
                400,
            )

        return self._call_cad(
            "cad/get_asset_geometry",
            {"fullPath": full_path, "source": rel_source},
            error_prefix="Lecture géométrie AutoCAD impossible",
        )
