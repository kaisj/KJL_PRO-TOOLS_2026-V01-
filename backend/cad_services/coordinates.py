"""Coordinate extraction, Excel cell sanitizing and CAD point resolution."""
from __future__ import annotations

import math
from typing import Any

from backend.cad_services.proxy import call_cad_proxy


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


def _autofit_openpyxl_sheet(ws: Any) -> None:
    if ws.max_row >= 1 and ws.max_column >= 1:
        ws.freeze_panes = "A2"
        ws.auto_filter.ref = ws.dimensions
    for column in ws.columns:
        column_letter = column[0].column_letter
        max_len = max((len(str(cell.value or "")) for cell in column), default=10)
        ws.column_dimensions[column_letter].width = min(max(max_len + 2, 12), 44)


class CoordinateService:
    """Resolves block insertion coordinates and normalizes coordinate rows."""

    def __init__(self, call_cad=call_cad_proxy):
        self._call_cad = call_cad

    safe_excel_text = staticmethod(_safe_excel_text)
    to_finite_float = staticmethod(_to_finite_float)
    extract_xyz = staticmethod(_extract_xyz)
    normalize_handle_key = staticmethod(_normalize_handle_key)
    autofit_openpyxl_sheet = staticmethod(_autofit_openpyxl_sheet)

    def resolve_block_coordinates(
        self,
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
            raw = self._call_cad(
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
                    details = self._call_cad(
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

    def normalize_coordinate_rows(
        self,
        raw_items: Any,
        default_type: str = "PolylineVertex",
    ) -> list[dict[str, Any]]:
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


_default_coordinate_service = CoordinateService()


def _resolve_block_coordinates(
    rows: list[Any] | None = None,
    *,
    include_xrefs: bool = False,
    active_file: str = "",
):
    return _default_coordinate_service.resolve_block_coordinates(
        rows,
        include_xrefs=include_xrefs,
        active_file=active_file,
    )


def _normalize_coordinate_rows(raw_items: Any, default_type: str = "PolylineVertex"):
    return _default_coordinate_service.normalize_coordinate_rows(raw_items, default_type)


def resolve_block_coordinates_compatible(
    rows: list[Any] | None = None,
    *,
    include_xrefs: bool = False,
    active_file: str = "",
):
    """Honors legacy patches of the facade coordinate resolver during migration."""
    try:
        from backend.routes import cad as cad_routes
        resolver = getattr(cad_routes, "_resolve_block_coordinates", None)
    except Exception:
        resolver = None
    if resolver is not None and resolver is not _resolve_block_coordinates:
        return resolver(rows, include_xrefs=include_xrefs, active_file=active_file)
    return _resolve_block_coordinates(
        rows,
        include_xrefs=include_xrefs,
        active_file=active_file,
    )
