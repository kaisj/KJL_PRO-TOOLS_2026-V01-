"""Excel/CSV import into AutoCAD and full drawing export services."""
from __future__ import annotations

import json
from typing import Any

from backend.cad_services.artifacts import GeneratedFile
from backend.cad_services.coordinates import (
    _autofit_openpyxl_sheet,
    _extract_xyz,
    _normalize_coordinate_rows,
    _safe_excel_text,
    resolve_block_coordinates_compatible,
)
from backend.cad_services.errors import ServiceError
from backend.cad_services.proxy import call_cad_proxy

XLSX_MIMETYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"


class ExcelImportService:
    """Parses JSON/CSV/XLSX payloads and forwards normalized items to AutoCAD."""

    def __init__(self, call_cad=call_cad_proxy):
        self._call_cad = call_cad

    def _parse_uploaded_rows(self, uploaded_file) -> list[dict[str, Any]]:
        import csv
        import io
        import openpyxl

        filename_lower = uploaded_file.filename.lower()
        parsed_rows: list[dict[str, Any]] = []
        if filename_lower.endswith(".csv"):
            raw_bytes = uploaded_file.read()
            text_stream = io.StringIO(raw_bytes.decode("utf-8-sig", errors="replace"))
            reader = csv.DictReader(text_stream)
            for row in reader:
                parsed_rows.append({
                    str(k).strip().lower(): v for k, v in row.items() if k is not None
                })
        else:
            workbook = openpyxl.load_workbook(uploaded_file, data_only=True)
            sheet = workbook.active
            rows_iter = list(sheet.iter_rows(values_only=True))
            if rows_iter:
                headers = [
                    str(h).strip().lower() if h is not None else f"col_{i}"
                    for i, h in enumerate(rows_iter[0])
                ]
                for row in rows_iter[1:]:
                    if all(v is None or str(v).strip() == "" for v in row):
                        continue
                    parsed_rows.append({
                        headers[i]: row[i] for i in range(min(len(headers), len(row)))
                    })
        return parsed_rows

    @staticmethod
    def _auto_classify(parsed_rows: list[dict[str, Any]], import_data: dict) -> None:
        coords_auto = []
        blocks_auto = []
        texts_auto = []
        layers_auto = []
        for row in parsed_rows:
            def _num(keys, default=0.0):
                for key in keys:
                    value = row.get(key)
                    if value is not None and str(value).strip() != "":
                        try:
                            return float(str(value).replace(",", "."))
                        except ValueError:
                            pass
                return default

            layer_val = str(row.get("layer") or row.get("calque") or "0").strip() or "0"
            color_val = str(row.get("color") or row.get("couleur") or "7").strip() or "7"
            block_name = str(
                row.get("bloc") or row.get("block") or row.get("blockname") or ""
            ).strip()
            text_val = str(row.get("texte") or row.get("text") or "").strip()
            has_xy = any(k in row and row.get(k) not in (None, "") for k in ("x", "y"))

            if block_name and has_xy:
                blocks_auto.append({
                    "name": block_name,
                    "x": _num(("x",)),
                    "y": _num(("y",)),
                    "z": _num(("z",)),
                    "layer": layer_val,
                    "color": color_val,
                    "rotation": _num(("rotation", "rot", "angle")),
                    "scale": _num(("scale", "echelle", "échelle"), 1.0),
                })
            elif text_val and has_xy:
                texts_auto.append({
                    "text": text_val,
                    "x": _num(("x",)),
                    "y": _num(("y",)),
                    "z": _num(("z",)),
                    "layer": layer_val,
                    "height": _num(("height", "hauteur"), 2.5),
                    "color": color_val,
                })
            elif has_xy:
                coords_auto.append({
                    "x": _num(("x",)),
                    "y": _num(("y",)),
                    "z": _num(("z",)),
                    "layer": layer_val,
                    "color": color_val,
                })
            elif row.get("calque") or row.get("layer") or row.get("name"):
                layers_auto.append({
                    "name": str(row.get("calque") or row.get("layer") or row.get("name")).strip(),
                    "color": color_val,
                    "linetype": str(row.get("linetype") or "CONTINUOUS").strip(),
                    "visible": True,
                })

        if coords_auto:
            import_data["coordinates"] = coords_auto
        if blocks_auto:
            import_data["blocks"] = blocks_auto
        if texts_auto:
            import_data["texts"] = texts_auto
        if layers_auto:
            import_data["layers"] = layers_auto

    def import_payload(self, raw_data: Any, uploaded_file=None) -> dict:
        if isinstance(raw_data, str):
            import_data = json.loads(raw_data) if raw_data.strip() else {}
        elif isinstance(raw_data, dict):
            import_data = raw_data
        else:
            import_data = {}

        if not isinstance(import_data, dict):
            raise ServiceError("Format de données JSON invalide.", 400)

        has_manual_items = any(
            bool(import_data.get(k)) for k in ("coordinates", "layers", "blocks", "texts")
        )
        if uploaded_file and uploaded_file.filename and not has_manual_items:
            parsed_rows = self._parse_uploaded_rows(uploaded_file)
            self._auto_classify(parsed_rows, import_data)

        if not any(
            bool(import_data.get(k)) for k in ("coordinates", "layers", "blocks", "texts")
        ):
            raise ServiceError(
                "Aucune donnée valide à importer (coordinates, layers, blocks ou texts).", 400
            )

        results = {"success": True, "imported": 0, "details": {}}

        if import_data.get("layers"):
            layers = import_data["layers"]
            cad_result = self._call_cad(
                "cad/apply_layers",
                {"layers": layers},
                timeout=60.0,
                error_prefix="Application des calques AutoCAD impossible",
            )
            results["details"]["layers"] = cad_result

        if import_data.get("coordinates"):
            coords = import_data["coordinates"]
            cad_result = self._call_cad(
                "cad/create_points",
                {"coordinates": coords},
                timeout=60.0,
                error_prefix="Création des points AutoCAD impossible",
            )
            results["imported"] += int(
                cad_result.get("created", len(coords))
                if isinstance(cad_result, dict)
                else len(coords)
            )
            results["details"]["coordinates"] = cad_result

        if import_data.get("blocks"):
            blocks = import_data["blocks"]
            cad_result = self._call_cad(
                "cad/insert_block_items",
                {"blocks": blocks},
                timeout=60.0,
                error_prefix="Insertion des blocs AutoCAD impossible",
            )
            results["imported"] += int(
                cad_result.get("created", len(blocks))
                if isinstance(cad_result, dict)
                else len(blocks)
            )
            results["details"]["blocks"] = cad_result

        if import_data.get("texts"):
            texts = import_data["texts"]
            cad_result = self._call_cad(
                "cad/create_texts",
                {"texts": texts},
                timeout=60.0,
                error_prefix="Création des textes AutoCAD impossible",
            )
            results["imported"] += int(
                cad_result.get("created", len(texts))
                if isinstance(cad_result, dict)
                else len(texts)
            )
            results["details"]["texts"] = cad_result

        return results

    def sync_excel_entities(self, payload: dict) -> dict:
        return self._call_cad(
            "cad/sync_excel_entities",
            payload,
            timeout=180.0,
            error_prefix="Mise à jour en direct AutoCAD impossible",
        )

    def delete_handles(self, payload: dict) -> dict:
        return self._call_cad(
            "cad/delete_handles",
            payload,
            timeout=60.0,
            error_prefix="Suppression AutoCAD impossible",
        )

    def transform_handles(self, payload: dict) -> dict:
        return self._call_cad(
            "cad/transform_handles",
            payload,
            timeout=120.0,
            error_prefix="Transformation AutoCAD impossible",
        )


class ExcelFullExportService:
    """Exports layers, blocks and coordinate entities to XLSX or CSV."""

    def __init__(
        self,
        call_cad=call_cad_proxy,
        *,
        resolve_coordinates=resolve_block_coordinates_compatible,
    ):
        self._call_cad = call_cad
        self._resolve_coordinates = resolve_coordinates

    @staticmethod
    def _coordinate_rows(instances: list[dict[str, Any]]) -> list[dict[str, Any]]:
        return [
            {
                "Handle": _safe_excel_text(inst.get("handle")),
                "Bloc": _safe_excel_text(inst.get("name")),
                "Calque": _safe_excel_text(inst.get("layer")),
                "Type": _safe_excel_text(inst.get("type")),
                "X": inst.get("x") if inst.get("x") is not None else "",
                "Y": inst.get("y") if inst.get("y") is not None else "",
                "Z": inst.get("z") if inst.get("z") is not None else "",
                "XRef": "Oui" if inst.get("isXRef") else "Non",
            }
            for inst in instances
        ]

    def export_excel(self, payload: dict) -> GeneratedFile:
        import csv
        import io
        import openpyxl
        from openpyxl.styles import Font

        export_type = str(payload.get("type", "all") or "all").strip().lower()
        format_type = str(payload.get("format", "xlsx") or "xlsx").strip().lower()
        include_xrefs = bool(payload.get("includeXrefs", False))
        if format_type not in ("xlsx", "csv"):
            format_type = "xlsx"

        cad_data: dict[str, Any] = {}

        if export_type in ("all", "layers"):
            cad_data["layers"] = self._call_cad(
                "cad/fetch_layers",
                {},
                timeout=30.0,
                error_prefix="Lecture des calques impossible",
            )

        resolved_block_instances: list[dict[str, Any]] | None = None
        resolved_first_by_name: dict[str, dict[str, Any]] = {}

        if export_type in ("all", "blocks"):
            raw_blocks = self._call_cad(
                "cad/scan_blocks",
                {"includeXrefs": include_xrefs},
                timeout=60.0,
                error_prefix="Scan des blocs impossible",
            )
            block_list = (
                raw_blocks
                if isinstance(raw_blocks, list)
                else ([raw_blocks] if isinstance(raw_blocks, dict) else [])
            )
            has_xref_rows = include_xrefs or any(
                isinstance(b, dict)
                and (b.get("isXref") or b.get("isXRef") or b.get("isXrefContent"))
                for b in block_list
            )
            resolved_block_instances, resolved_first_by_name, _ = self._resolve_coordinates(
                block_list,
                include_xrefs=has_xref_rows,
            )
            enriched_blocks = []
            for item in block_list:
                if not isinstance(item, dict):
                    continue
                row_copy = dict(item)
                bname = str(row_copy.get("name") or row_copy.get("blockName") or "").strip()
                bx, by, bz = _extract_xyz(
                    row_copy, fallback=resolved_first_by_name.get(bname.lower())
                )
                row_copy["X"] = bx if bx is not None else ""
                row_copy["Y"] = by if by is not None else ""
                row_copy["Z"] = (
                    bz if bz is not None else (0.0 if bx is not None and by is not None else "")
                )
                enriched_blocks.append(row_copy)
            cad_data["blocks"] = enriched_blocks
            if resolved_block_instances:
                cad_data["blocks_coordinates"] = self._coordinate_rows(resolved_block_instances)

        if export_type in ("all", "coordinates"):
            polylines_raw = self._call_cad(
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
            coord_rows = _normalize_coordinate_rows(
                polylines_payload, default_type="PolylineVertex"
            )

            try:
                pts_res = self._call_cad(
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
                    coord_rows.extend(
                        _normalize_coordinate_rows(pts_items, default_type="DBPoint")
                    )
            except Exception:
                pass

            cad_data["coordinates"] = coord_rows

            if (
                export_type == "coordinates"
                and payload.get("includeBlocks", True) is not False
            ):
                if resolved_block_instances is None:
                    resolved_block_instances, _, _ = self._resolve_coordinates(
                        include_xrefs=include_xrefs,
                    )
                if resolved_block_instances:
                    cad_data["blocks_coordinates"] = self._coordinate_rows(
                        resolved_block_instances
                    )

        output = io.BytesIO()

        if format_type == "xlsx":
            workbook = openpyxl.Workbook()
            first_sheet = True
            for key, raw_items in cad_data.items():
                rows = (
                    raw_items
                    if isinstance(raw_items, list)
                    else ([raw_items] if isinstance(raw_items, dict) else [])
                )
                ws = workbook.active if first_sheet else workbook.create_sheet(title=key[:31])
                if first_sheet:
                    ws.title = key[:31]
                    first_sheet = False

                dict_rows = [r for r in rows if isinstance(r, dict)]
                if dict_rows:
                    headers = list(dict_rows[0].keys())
                    for row_obj in dict_rows[1:]:
                        for header in row_obj.keys():
                            if header not in headers:
                                headers.append(header)
                    ws.append(headers)
                    for cell in ws[1]:
                        cell.font = Font(bold=True)
                    for row_obj in dict_rows:
                        ws.append([
                            _safe_excel_text(json.dumps(row_obj.get(h), ensure_ascii=False))
                            if isinstance(row_obj.get(h), (list, dict))
                            else _safe_excel_text(row_obj.get(h, ""))
                            for h in headers
                        ])
                    _autofit_openpyxl_sheet(ws)
                else:
                    ws.append(["value"])
                    for item in rows:
                        ws.append([_safe_excel_text(str(item))])

            workbook.save(output)
            mimetype = XLSX_MIMETYPE
        else:
            all_rows = []
            headers = ["type"]
            for key, raw_items in cad_data.items():
                rows = (
                    raw_items
                    if isinstance(raw_items, list)
                    else ([raw_items] if isinstance(raw_items, dict) else [])
                )
                for item in rows:
                    if isinstance(item, dict):
                        row_copy = dict(item)
                        row_copy["type"] = key
                        for header in row_copy.keys():
                            if header not in headers:
                                headers.append(header)
                        all_rows.append(row_copy)

            text_out = io.StringIO()
            writer = csv.DictWriter(text_out, fieldnames=headers, extrasaction="ignore")
            writer.writeheader()
            for row in all_rows:
                writer.writerow({
                    key: (
                        _safe_excel_text(json.dumps(value, ensure_ascii=False))
                        if isinstance(value, (list, dict))
                        else _safe_excel_text(value)
                    )
                    for key, value in row.items()
                })
            output.write(text_out.getvalue().encode("utf-8-sig"))
            mimetype = "text/csv; charset=utf-8"

        output.seek(0)
        return GeneratedFile(
            stream=output,
            mimetype=mimetype,
            filename=f"autocad_export_{export_type}.{format_type}",
        )
