"""Native save dialogs and multi-sheet XLSX workbook exports."""
from __future__ import annotations

import os
from io import BytesIO
from typing import Any

from backend.cad_services.artifacts import GeneratedFile
from backend.cad_services.coordinates import (
    _autofit_openpyxl_sheet,
    _extract_xyz,
    _normalize_handle_key,
    _safe_excel_text,
    resolve_block_coordinates_compatible,
)
from backend.cad_services.errors import ServiceError
from backend.helpers import is_safe_browse_path

XLSX_MIMETYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"


class XlsxExportService:
    """Builds Excel workbooks for block inventories, occurrence details and counters."""

    def __init__(
        self,
        *,
        resolve_coordinates=resolve_block_coordinates_compatible,
        safe_path=is_safe_browse_path,
    ):
        self._resolve_coordinates = resolve_coordinates
        self._safe_path = safe_path

    def choose_save_path(self, payload: dict) -> dict:
        return self._choose_save_path(
            payload,
            default_name="export.xlsx",
            extension="xlsx",
            default_title="Enregistrer le classeur",
            dialog_filter="Classeur Excel (*.xlsx)\0*.xlsx\0",
        )

    def choose_save_path_csv(self, payload: dict) -> dict:
        return self._choose_save_path(
            payload,
            default_name="export.csv",
            extension="csv",
            default_title="Enregistrer le fichier CSV",
            dialog_filter="Fichiers CSV (*.csv)\0*.csv\0Tous les fichiers (*.*)\0*.*\0",
        )

    def _choose_save_path(
        self,
        payload: dict,
        *,
        default_name: str,
        extension: str,
        default_title: str,
        dialog_filter: str,
    ) -> dict:
        name = str(payload.get("defaultName") or default_name)
        suffix = f".{extension}"
        if not name.lower().endswith(suffix):
            name += suffix
        initial_dir = str(payload.get("initialDir") or "").strip()
        if initial_dir and not os.path.isdir(initial_dir):
            raise ServiceError(f"Dossier initial introuvable : {initial_dir}", 400)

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
                    File=name,
                    DefExt=extension,
                    Title=str(payload.get("title") or default_title),
                    Filter=dialog_filter,
                    FilterIndex=1,
                )
            except Exception as err:
                args = getattr(err, "args", ())
                if len(args) >= 2 and args[0] == 0 and args[1] == "GetSaveFileNameW":
                    return {"success": True, "cancelled": True, "path": None}
                raise
        except Exception as err:
            raise ServiceError(f"Boîte d'enregistrement indisponible : {err}", 400) from err

        if not chosen:
            return {"success": True, "cancelled": True, "path": None}
        chosen = str(chosen)
        if not chosen.lower().endswith(suffix):
            chosen += suffix
        return {"success": True, "cancelled": False, "path": os.path.abspath(chosen)}

    def export_blocks_xlsx(self, payload: dict) -> dict:
        rows = payload.get("rows") or []
        save_path = str(payload.get("savePath") or "").strip()
        active_file = str(payload.get("activeFile") or "").strip()
        if not isinstance(rows, list):
            raise ServiceError("Données d'export invalides.", 400)
        if not save_path:
            raise ServiceError("Aucun emplacement d'enregistrement fourni.", 400)
        if not save_path.lower().endswith(".xlsx"):
            raise ServiceError("Le fichier doit porter l'extension .xlsx.", 400)
        parent = os.path.dirname(os.path.abspath(save_path))
        if not os.path.isdir(parent):
            raise ServiceError(f"Dossier d'enregistrement introuvable : {parent}", 400)
        if not self._safe_path(parent):
            raise ServiceError("Enregistrement refusé : dossier système protégé.", 403)

        has_xref = any(
            isinstance(r, dict) and (r.get("isXRef") or r.get("isXref") or r.get("isXrefContent"))
            for r in rows
        )
        instances, first_by_name, _ = self._resolve_coordinates(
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
                inst
                for inst in instances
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
            summary.append([
                "Instances",
                sum(int(r.get("count") or 0) for r in rows if isinstance(r, dict)),
            ])
            summary.append([
                "Dynamiques",
                sum(1 for r in rows if isinstance(r, dict) and r.get("type") == "Dynamic"),
            ])
            summary.append([
                "XRef",
                sum(
                    1
                    for r in rows
                    if isinstance(r, dict) and (r.get("isXRef") or r.get("isXref"))
                ),
            ])
            for cell in summary["A"]:
                cell.font = Font(bold=True)

            workbook.save(save_path)
            return {
                "success": True,
                "path": save_path,
                "rows": len(rows),
                "instancesExported": len(filtered_instances),
            }
        except Exception as err:
            raise ServiceError(f"Export XLSX impossible : {err}", 400) from err

    @staticmethod
    def _extract_attr_map(row: dict) -> dict[str, str]:
        raw_attrs = row.get("attributes")
        mapping: dict[str, str] = {}
        if isinstance(raw_attrs, dict):
            for key, value in raw_attrs.items():
                clean = str(key or "").strip()
                if clean:
                    mapping[clean] = "" if value is None else str(value)
        elif isinstance(raw_attrs, list):
            for item in raw_attrs:
                if isinstance(item, dict):
                    key = str(item.get("tag") or "").strip()
                    if key:
                        mapping[key] = "" if item.get("text") is None else str(item.get("text"))
        return mapping

    @staticmethod
    def _extract_dyn_map(row: dict) -> dict[str, str]:
        raw_dyn = row.get("dynamicProperties")
        mapping: dict[str, str] = {}
        if isinstance(raw_dyn, dict):
            for key, value in raw_dyn.items():
                clean = str(key or "").strip()
                if clean:
                    mapping[clean] = "" if value is None else str(value)
        elif isinstance(raw_dyn, list):
            for item in raw_dyn:
                if isinstance(item, dict):
                    key = str(item.get("name") or "").strip()
                    if key and item.get("show", True) and not item.get("readOnly", False):
                        mapping[key] = "" if item.get("value") is None else str(item.get("value"))
        return mapping

    def export_block_instances_xlsx(self, payload: dict) -> dict:
        rows = payload.get("rows") or []
        block_name = str(payload.get("blockName") or "").strip()
        save_path = str(payload.get("savePath") or "").strip()
        if not isinstance(rows, list) or not block_name:
            raise ServiceError("Type de bloc ou données d'export invalides.", 400)
        if not save_path or not save_path.lower().endswith(".xlsx"):
            raise ServiceError("Choisissez un emplacement de fichier .xlsx.", 400)
        parent = os.path.dirname(os.path.abspath(save_path))
        if not os.path.isdir(parent):
            raise ServiceError(f"Dossier d'enregistrement introuvable : {parent}", 400)
        if not self._safe_path(parent):
            raise ServiceError("Enregistrement refusé : dossier système protégé.", 403)

        try:
            from openpyxl import Workbook
            from openpyxl.styles import Font, PatternFill

            attr_tags: list[str] = []
            seen_attr_tags: set[str] = set()
            dyn_names: list[str] = []
            seen_dyn_names: set[str] = set()
            parsed_rows = []
            for row in rows:
                if not isinstance(row, dict):
                    continue
                attr_map = self._extract_attr_map(row)
                dyn_map = self._extract_dyn_map(row)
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

            active_file = str(payload.get("activeFile") or "").strip()
            needs_cad_lookup = any(
                _extract_xyz(r)[0] is None or _extract_xyz(r)[1] is None
                for r, _, _ in parsed_rows
            )
            by_handle: dict[str, dict[str, Any]] = {}
            if needs_cad_lookup:
                _, _, by_handle = self._resolve_coordinates(
                    [{"name": block_name}],
                    include_xrefs=bool(payload.get("includeXrefs")),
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
                    row.get("rotationDegrees")
                    if row.get("rotationDegrees") is not None
                    else float(row.get("rotation") or 0) * 180 / 3.141592653589793,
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
            return {"success": True, "path": save_path, "rows": len(parsed_rows)}
        except Exception as err:
            raise ServiceError(f"Export des occurrences impossible : {err}", 400) from err

    def export_counter_xlsx(self, payload: dict) -> GeneratedFile:
        rows = payload.get("rows") or []
        active_file = str(payload.get("activeFile") or "").strip()
        if not isinstance(rows, list):
            raise ServiceError("Données de comptage invalides.", 400)

        has_xref = any(
            isinstance(r, dict) and (r.get("isXRef") or r.get("isXref") or r.get("isXrefContent"))
            for r in rows
        )
        instances, first_by_name, _ = self._resolve_coordinates(
            rows,
            include_xrefs=bool(payload.get("includeXrefs") or has_xref),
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
                inst
                for inst in instances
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
            safe_name = "".join(
                char if char.isalnum() or char in "-_" else "_" for char in safe_name
            )[:60]
            return GeneratedFile(
                stream=output,
                mimetype=XLSX_MIMETYPE,
                filename=f"{safe_name or 'blocs'}_comptage_blocs.xlsx",
            )
        except Exception as err:
            raise ServiceError(f"Export XLSX du comptage impossible : {err}", 400) from err
