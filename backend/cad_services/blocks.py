"""Block inventory, preview cache and block-editing operations."""
from __future__ import annotations

import os

from backend.cad_services.proxy import call_cad_proxy
from backend.helpers import library_asset_records, resolve_document_path
from backend.state import STATE_LOCK, WATCHDOG_STATE, preview_cache
from cad_plugin_client import CADPluginError


class BlockService:
    """Orchestrates block scans, previews and bridge calls for block operations."""

    def __init__(
        self,
        call_cad=call_cad_proxy,
        *,
        state_lock=STATE_LOCK,
        watchdog_state=WATCHDOG_STATE,
        previews=preview_cache,
    ):
        self._call_cad = call_cad
        self._state_lock = state_lock
        self._watchdog_state = watchdog_state
        self._previews = previews

    def _current_document(self) -> tuple[str, str]:
        with self._state_lock:
            return (
                str(self._watchdog_state.get("document_path") or ""),
                str(self._watchdog_state.get("active_document") or ""),
            )

    def _invalidate_current_session(self) -> None:
        doc_path, doc_name = self._current_document()
        _, doc_key, _ = self._previews.resolve_db_and_keys(doc_path, doc_name)
        self._previews.invalidate_session_verification(doc_key)

    def scan_blocks(self, payload: dict) -> list:
        blocks = self._call_cad(
            "cad/scan_blocks",
            payload,
            timeout=120.0,
            error_prefix="Comptage des blocs impossible",
        )
        with self._state_lock:
            self._watchdog_state["last_scanned_blocks"] = list(blocks)
        self._invalidate_current_session()
        return blocks

    def scan_block_definitions(self, payload: dict) -> list:
        blocks = self._call_cad(
            "cad/scan_block_definitions",
            payload,
            timeout=120.0,
            error_prefix="Analyse des définitions de blocs impossible",
        )
        with self._state_lock:
            self._watchdog_state["last_scanned_blocks"] = list(blocks)
        doc_path, doc_name = self._current_document()
        db_path, doc_key, _ = self._previews.resolve_db_and_keys(doc_path, doc_name)
        self._previews.invalidate_session_verification(doc_key)
        live_names = [b.get("name", "") for b in blocks if isinstance(b, dict) and b.get("name")]
        if live_names:
            self._previews.prune_missing_blocks(db_path, doc_key, live_names)
        return blocks

    def scan_block_xray(self) -> dict:
        return self._call_cad(
            "cad/scan_block_xray",
            {},
            timeout=180.0,
            error_prefix="Analyse X-Ray impossible",
        )

    def get_block_heatmap(self) -> dict:
        return self._call_cad(
            "cad/get_block_heatmap",
            {},
            timeout=120.0,
            error_prefix="Analyse de densité des blocs impossible",
        )

    def get_block_previews(self, payload: dict) -> dict:
        raw_names = payload.get("names") or []
        names: list[str] = []
        seen: set[str] = set()
        for raw_name in raw_names:
            clean = str(raw_name or "").strip()
            if clean and clean not in seen:
                seen.add(clean)
                names.append(clean)
            if len(names) >= 24:
                break

        force_refresh = bool(payload.get("forceRefresh"))
        max_primitives = int(payload.get("maxPrimitives") or 360)
        wd_doc_path, wd_doc_name = self._current_document()
        doc_path = str(payload.get("docPath") or wd_doc_path or "").strip()
        doc_name = str(payload.get("docName") or wd_doc_name or "").strip()

        if not names:
            return {"success": True, "previews": {}, "cacheMode": "none"}

        db_path, doc_key, cache_mode = self._previews.resolve_db_and_keys(doc_path, doc_name)
        cached_map = self._previews.get_cached_blocks(db_path, doc_key, names)

        previews_out: dict[str, dict] = {}
        to_check: list[str] = []
        for name in names:
            cached = cached_map.get(name)
            if not force_refresh and cached and self._previews.is_recently_verified(
                db_path, doc_key, name, ttl_sec=25.0
            ):
                previews_out[name] = {
                    "name": name,
                    "svg": cached["svg"],
                    "sig": cached["sig"],
                    "originX": cached["originX"],
                    "originY": cached["originY"],
                    "entityCount": cached["entityCount"],
                    "truncated": cached["truncated"],
                    "source": "cache",
                }
            else:
                to_check.append(name)

        if to_check:
            try:
                cad_items = [
                    {
                        "name": name,
                        "knownSig": "" if force_refresh else str((cached_map.get(name) or {}).get("sig") or ""),
                    }
                    for name in to_check
                ]
                cad_res = self._call_cad(
                    "cad/get_block_previews",
                    {"items": cad_items, "maxPrimitives": max_primitives},
                    timeout=30.0,
                    error_prefix="Génération des miniatures impossible",
                )
                actual_doc_path = str(cad_res.get("documentPath") or doc_path or "").strip()
                actual_doc_name = str(cad_res.get("document") or doc_name or "").strip()
                if actual_doc_path and actual_doc_path != doc_path:
                    db_path, doc_key, cache_mode = self._previews.resolve_db_and_keys(
                        actual_doc_path, actual_doc_name
                    )
                    cached_map = self._previews.get_cached_blocks(db_path, doc_key, to_check)

                upserts = []
                for item in (cad_res.get("previews") or []):
                    bname = str(item.get("name") or "").strip()
                    if not bname:
                        continue
                    sig = str(item.get("sig") or "")
                    if item.get("unchanged") and bname in cached_map:
                        cached = cached_map[bname]
                        self._previews.mark_verified(db_path, doc_key, bname, sig or cached["sig"])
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
                        self._previews.mark_verified(db_path, doc_key, bname, sig)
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
                    self._previews.upsert_blocks(db_path, doc_key, upserts)
            except CADPluginError as err:
                for name in to_check:
                    cached = cached_map.get(name)
                    if cached:
                        previews_out[name] = {
                            "name": name,
                            "svg": cached["svg"],
                            "sig": cached["sig"],
                            "originX": cached["originX"],
                            "originY": cached["originY"],
                            "entityCount": cached["entityCount"],
                            "truncated": cached["truncated"],
                            "source": "cache_offline",
                        }
                    else:
                        previews_out[name] = {
                            "name": name,
                            "svg": "",
                            "sig": "",
                            "originX": 50.0,
                            "originY": 50.0,
                            "entityCount": 0,
                            "truncated": False,
                            "source": "error",
                            "error": str(err),
                        }

        return {
            "success": True,
            "cacheMode": cache_mode,
            "cacheDb": os.path.basename(db_path),
            "previews": previews_out,
        }

    def get_asset_previews(self, payload: dict) -> dict:
        raw_items = payload.get("items") or []
        max_primitives = int(payload.get("maxPrimitives") or 360)
        previews_out: dict[str, dict] = {}

        for item in raw_items[:12]:
            if not isinstance(item, dict):
                continue
            item_key = str(
                item.get("key") or item.get("id") or item.get("filePath") or item.get("path") or ""
            ).strip()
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

            db_path, file_key, cache_mode = self._previews.resolve_asset_db_and_key(full_path)
            cached = self._previews.get_cached_asset(db_path, file_key, file_size, mtime_ns)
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
                cad_res = self._call_cad(
                    "cad/get_asset_preview",
                    {"fullPath": full_path, "maxPrimitives": max_primitives},
                    timeout=45.0,
                    error_prefix="Aperçu DWG impossible",
                )
                svg = str(cad_res.get("svg") or "")
                entity_count = int(cad_res.get("entityCount", 0))
                truncated = bool(cad_res.get("truncated", False))
                self._previews.upsert_asset(
                    db_path, file_key, file_size, mtime_ns, svg, entity_count, truncated
                )
                previews_out[item_key] = {
                    "svg": svg,
                    "entityCount": entity_count,
                    "truncated": truncated,
                    "source": "live",
                    "cacheMode": cache_mode,
                }
            except CADPluginError as err:
                previews_out[item_key] = {"svg": "", "source": "error", "error": str(err)}

        return {"success": True, "previews": previews_out}

    def get_block_details(self, payload: dict) -> dict:
        return self._call_cad(
            "cad/get_block_details", payload, error_prefix="Lecture des détails du bloc impossible"
        )

    def zoom_block_instance(self, payload: dict) -> dict:
        return self._call_cad(
            "cad/zoom_block_instance", payload, error_prefix="Zoom sur l'occurrence impossible"
        )

    def update_block_instance(self, payload: dict) -> dict:
        return self._call_cad(
            "cad/update_block_instance",
            payload,
            timeout=120.0,
            error_prefix="Mise à jour de l'occurrence impossible",
        )

    def update_block_instances(self, payload: dict) -> dict:
        return self._call_cad(
            "cad/update_block_instances",
            payload,
            timeout=180.0,
            error_prefix="Mise à jour groupée des occurrences impossible",
        )

    def renumber_block_attributes(self, payload: dict) -> dict:
        return self._call_cad(
            "cad/renumber_block_attributes",
            payload,
            timeout=120.0,
            error_prefix="Numérotation des attributs impossible",
        )

    def pick_renumber_polyline(self, payload: dict) -> dict:
        return self._call_cad(
            "cad/pick_renumber_polyline",
            payload,
            timeout=120.0,
            error_prefix="Sélection de polyligne impossible",
        )

    def sort_instances_along_polyline(self, payload: dict) -> dict:
        return self._call_cad(
            "cad/sort_instances_along_polyline",
            payload,
            timeout=60.0,
            error_prefix="Tri le long de la polyligne impossible",
        )

    def realign_block_attributes(self, payload: dict) -> dict:
        return self._call_cad(
            "cad/realign_block_attributes",
            payload,
            timeout=120.0,
            error_prefix="Réalignement des attributs impossible",
        )

    def update_dynamic_properties(self, payload: dict) -> dict:
        return self._call_cad(
            "cad/update_dynamic_properties",
            payload,
            timeout=120.0,
            error_prefix="Mise à jour des propriétés dynamiques impossible",
        )

    def batch_import_block_instances(self, payload: dict) -> dict:
        return self._call_cad(
            "cad/batch_import_block_instances",
            payload,
            timeout=180.0,
            error_prefix="Importation Excel vers AutoCAD impossible",
        )

    def color_block_instance(self, payload: dict) -> dict:
        return self._call_cad(
            "cad/color_block_instance",
            payload,
            error_prefix="Coloration de l'occurrence impossible",
        )

    def highlight_blocks(self, payload: dict) -> dict:
        return self._call_cad(
            "cad/highlight_blocks",
            payload,
            timeout=120.0,
            error_prefix="Surlignage des blocs impossible",
        )

    def clear_block_highlights(self, payload: dict) -> dict:
        return self._call_cad(
            "cad/clear_block_highlights",
            payload,
            error_prefix="Effacement des cadres impossible",
        )

    def preview_purge_blocks(self) -> dict:
        return self._call_cad(
            "cad/preview_purge_blocks", {}, error_prefix="Audit des blocs inutilisés impossible"
        )

    def purge_unused_blocks(self, payload: dict) -> dict:
        res = self._call_cad(
            "cad/purge_unused_blocks", payload, error_prefix="Purge des blocs impossible"
        )
        self._previews.invalidate_session_verification()
        return res

    def rename_block(self, payload: dict) -> dict:
        return self._call_cad("cad/rename_block", payload, error_prefix="Renommage du bloc impossible")

    def batch_rename_blocks(self, payload: dict) -> dict:
        return self._call_cad(
            "cad/batch_rename_blocks", payload, error_prefix="Renommage par lot impossible"
        )

    def inspect_external_drawing(self, payload: dict) -> dict:
        return self._call_cad(
            "cad/inspect_external_drawing",
            payload,
            timeout=90.0,
            error_prefix="Lecture des blocs du dessin source impossible",
        )

    def replace_blocks(self, payload: dict) -> dict:
        res = self._call_cad(
            "cad/replace_blocks",
            payload,
            timeout=180.0,
            error_prefix="Remplacement des blocs impossible",
        )
        if isinstance(res, dict) and res.get("success") and not payload.get("dryRun"):
            self._invalidate_current_session()
        return res

    def analyze_duplicates(self, payload: dict) -> list[dict]:
        blocks = payload.get("blocks") or []
        groups: dict[str, list] = {}
        for block in blocks:
            name = str(block.get("name", "")).upper()
            signature = name
            if not signature:
                continue
            groups.setdefault(signature, []).append(block)
        return [
            {"signature": signature, "items": items}
            for signature, items in sorted(groups.items())
            if len(items) > 1
        ]

    def run_deep_purge(self) -> dict:
        return self._call_cad(
            "cad/run_deep_purge", {}, error_prefix="Purge profonde impossible"
        )

    def run_drawing_cleanup(self, payload: dict) -> dict:
        res = self._call_cad(
            "cad/run_drawing_cleanup",
            payload,
            timeout=180.0,
            error_prefix="Nettoyage complet du dessin impossible",
        )
        self._previews.invalidate_session_verification()
        return res
