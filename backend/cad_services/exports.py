"""Excel/CSV export services for measurements and block counters."""
from __future__ import annotations

import csv
import os
import sys
from datetime import datetime
from typing import Any

from backend.cad_services.coordinates import (
    _autofit_openpyxl_sheet,
    _extract_xyz,
    _normalize_handle_key,
    _safe_excel_text,
    _to_finite_float,
    resolve_block_coordinates_compatible,
)
from backend.cad_services.errors import ServiceError
from backend.helpers import is_safe_browse_path
from backend.state import BASE_DIR


class ExcelExportService:
    """Writes measurement points and block counts to user-chosen CSV/XLSX paths."""

    def __init__(
        self,
        *,
        base_dir: str = BASE_DIR,
        resolve_coordinates=resolve_block_coordinates_compatible,
        safe_path=is_safe_browse_path,
    ):
        self._base_dir = base_dir
        self._resolve_coordinates = resolve_coordinates
        self._safe_path = safe_path

    def export_to_excel(self, payload: dict) -> dict:
        rows = payload.get("data")
        if rows is None:
            rows = payload.get("rows")
        rows = rows or []
        if not isinstance(rows, list):
            raise ServiceError("Données d'export invalides.", 400)

        custom_path = str(payload.get("filepath") or payload.get("directory") or "").strip()
        active_file = str(payload.get("activeFile") or "").strip()

        def row_has_point_coords(row: Any) -> bool:
            if not isinstance(row, dict):
                return False
            if any(k in row for k in ("point", "vertex", "distance", "segmentType", "bulge", "radius")):
                return True
            rx, ry, _ = _extract_xyz(row)
            has_count = "count" in row or "Quantite" in row or "total" in row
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
            export_dir = os.path.join(self._base_dir, "library_source", "exports")
            prefix = "implantation_polyligne" if is_point_rows else "block_counts"
            filepath = os.path.join(export_dir, f"{prefix}_{datetime.now():%Y%m%d_%H%M%S}.csv")

        if not self._safe_path(export_dir):
            raise ServiceError("Enregistrement refusé : dossier système protégé.", 403)
        os.makedirs(export_dir, exist_ok=True)

        is_xlsx = filepath.lower().endswith(".xlsx")
        try:
            if is_point_rows:
                include_handle = any(isinstance(r, dict) and r.get("handle") for r in rows)
                include_layer = any(
                    isinstance(r, dict) and (r.get("layer") or r.get("Calque")) for r in rows
                )
                headers = []
                if include_handle:
                    headers.append("Handle")
                if include_layer:
                    headers.append("Calque")
                headers.extend([
                    "Point", "X", "Y", "Z", "Distance cumulée", "Type Segment", "Bulge", "Rayon",
                ])

                out_rows: list[list[Any]] = []
                for idx, item in enumerate(rows, start=1):
                    if not isinstance(item, dict):
                        continue
                    px, py, pz = _extract_xyz(item)
                    dist_val = _to_finite_float(
                        item.get("distance") if "distance" in item else item.get("dist")
                    )
                    bulge_val = _to_finite_float(item.get("bulge"))
                    rad_val = _to_finite_float(item.get("radius"))
                    pt_label = (
                        item.get("point")
                        if not isinstance(item.get("point"), (dict, list, tuple))
                        else None
                    )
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
                    isinstance(r, dict)
                    and (r.get("isXRef") or r.get("isXref") or r.get("isXrefContent"))
                    for r in rows
                )
                instances, first_by_name, by_handle = self._resolve_coordinates(
                    rows,
                    include_xrefs=has_xref,
                    active_file=active_file,
                )
                include_handle = any(isinstance(r, dict) and r.get("handle") for r in rows)
                include_layer = any(
                    isinstance(r, dict) and (r.get("layer") or r.get("Calque")) for r in rows
                )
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
                    bname = str(
                        item.get("name") or item.get("blockName") or item.get("Bloc") or ""
                    ).strip()
                    if bname:
                        exported_names.add(bname.lower())
                    handle_key = _normalize_handle_key(item.get("handle") or item.get("Handle"))
                    fallback = (
                        by_handle.get(handle_key) if handle_key else first_by_name.get(bname.lower())
                    )
                    bx, by, bz = _extract_xyz(item, fallback=fallback)
                    row_vals = []
                    if include_handle:
                        row_vals.append(
                            _safe_excel_text(item.get("handle") or item.get("Handle") or "")
                        )
                    row_vals.extend([
                        _safe_excel_text(bname),
                        item.get("count", 0),
                        _safe_excel_text(item.get("type", "Static")),
                    ])
                    if include_layer:
                        row_vals.append(
                            _safe_excel_text(
                                item.get("layer")
                                or item.get("Calque")
                                or (fallback or {}).get("layer")
                                or ""
                            )
                        )
                    row_vals.extend([
                        bx if bx is not None else "",
                        by if by is not None else "",
                        bz if bz is not None else (0.0 if bx is not None and by is not None else ""),
                    ])
                    out_rows.append(row_vals)
                extra_instances = [
                    inst
                    for inst in instances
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
                for row_vals in out_rows:
                    ws.append(row_vals)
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
                with open(filepath, "w", encoding="utf-8-sig", newline="") as handle:
                    writer = csv.writer(handle, delimiter=";")
                    writer.writerow(headers)
                    for row_vals in out_rows:
                        writer.writerow(row_vals)
        except Exception as err:
            raise ServiceError(f"Export {'XLSX' if is_xlsx else 'CSV'} impossible : {err}", 400) from err
        return {"success": True, "path": filepath, "rows": len(out_rows)}

    def export_counter_excel(self, payload: dict) -> dict:
        counts_data = payload.get("data") or payload.get("rows") or []
        settings = payload.get("settings") or {}
        active_file = str(payload.get("activeFile") or "").strip()

        title = str(settings.get("title", "Rapport de Comptage de Blocs"))
        header_name = str(settings.get("headerName", "Nom du Bloc"))
        header_count = str(settings.get("headerCount", "Quantité"))
        header_type = str(settings.get("headerType", "Type"))
        save_path = str(payload.get("savePath") or payload.get("filepath") or "").strip()
        fmt = str(payload.get("format") or settings.get("format") or "").strip().lower()

        has_xref = any(
            isinstance(item, dict)
            and (item.get("isXRef") or item.get("isXref") or item.get("isXrefContent"))
            for item in counts_data
        )
        instances, first_by_name, _ = self._resolve_coordinates(
            counts_data,
            include_xrefs=has_xref,
            active_file=active_file,
        )

        try:
            if save_path:
                filepath = os.path.abspath(save_path)
                if os.path.splitext(filepath)[1].lower() not in {".csv", ".xlsx"}:
                    raise ServiceError(
                        "Extension d'export non autorisée (utilisez .xlsx ou .csv).", 400
                    )
                expo_dir = os.path.dirname(filepath)
            else:
                home_dir = os.path.expanduser("~")
                expo_dir = os.path.join(home_dir, "AutoCAD_KJL_Exports")
                ext = "xlsx" if fmt == "xlsx" else "csv"
                filepath = os.path.join(expo_dir, f"counts_report.{ext}")

            if not self._safe_path(os.path.abspath(expo_dir)):
                raise ServiceError("Enregistrement refusé : dossier système protégé.", 403)
            os.makedirs(expo_dir, exist_ok=True)

            exported_names: set[str] = set()
            resolved_rows: list[list[Any]] = []
            for item in counts_data:
                if not isinstance(item, dict):
                    continue
                bname = str(item.get("name") or item.get("blockName") or "").strip()
                if bname:
                    exported_names.add(bname.lower())
                bx, by, bz = _extract_xyz(item, fallback=first_by_name.get(bname.lower()))
                resolved_rows.append([
                    _safe_excel_text(bname),
                    item.get("count", 0),
                    _safe_excel_text(item.get("type", "Static")),
                    bx if bx is not None else "",
                    by if by is not None else "",
                    bz if bz is not None else (0.0 if bx is not None and by is not None else ""),
                ])

            filtered_instances = [
                inst
                for inst in instances
                if not exported_names or inst.get("name", "").lower() in exported_names
            ]

            if filepath.lower().endswith(".xlsx"):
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
                with open(filepath, "w", encoding="utf-8-sig", newline="") as handle:
                    writer = csv.writer(handle, delimiter=";")
                    writer.writerow([_safe_excel_text(title)])
                    writer.writerow([])
                    writer.writerow([header_name, header_count, header_type, "X", "Y", "Z"])
                    for row_vals in resolved_rows:
                        writer.writerow(row_vals)

            display_path = filepath.replace("/", "\\") if sys.platform == "win32" else filepath
            return {"success": True, "path": display_path, "rows": len(resolved_rows)}
        except ServiceError:
            raise
        except Exception as err:
            raise ServiceError(f"Export du comptage impossible : {err}", 400) from err
