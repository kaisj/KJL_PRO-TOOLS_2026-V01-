"""Layer operations and CSV layer export."""
from __future__ import annotations

import csv
import os
from datetime import datetime

from backend.cad_services.errors import ServiceError
from backend.services import cad_proxy
from backend.state import BASE_DIR, STATE_LOCK, WATCHDOG_STATE


class LayerService:
    """Owns layer bridge calls, watchdog caching and CSV export."""

    CSV_HEADERS = ["Nom", "Couleur", "Type de ligne", "Gelé", "Verrouillé", "Visible"]

    def __init__(
        self,
        call_cad=cad_proxy,
        base_dir: str = BASE_DIR,
        state_lock=STATE_LOCK,
        watchdog_state=WATCHDOG_STATE,
    ):
        self._call_cad = call_cad
        self._base_dir = base_dir
        self._state_lock = state_lock
        self._watchdog_state = watchdog_state

    def fetch_layers(self) -> list:
        layers = self._call_cad(
            "cad/fetch_layers",
            {},
            error_prefix="Lecture des calques impossible",
        )
        with self._state_lock:
            self._watchdog_state["last_fetched_layers"] = list(layers)
        return layers

    def get_linetypes(self):
        return self._call_cad(
            "cad/get_linetypes",
            {},
            error_prefix="Lecture des types de ligne impossible",
        )

    def apply_layers(self, payload):
        return self._call_cad(
            "cad/apply_layers",
            payload,
            error_prefix="Application des calques impossible",
        )

    def export_path(self) -> str:
        export_dir = os.path.join(self._base_dir, "library_source", "exports")
        os.makedirs(export_dir, exist_ok=True)
        return os.path.join(
            export_dir,
            f"layers_{datetime.now():%Y%m%d_%H%M%S}.csv",
        )

    def export_csv(self, rows=None) -> str:
        rows = list(rows or [])
        if not rows:
            with self._state_lock:
                rows = list(self._watchdog_state.get("last_fetched_layers") or [])
        if not rows:
            raise ServiceError("Aucun calque à exporter.", 404)
        path = self.export_path()
        with open(path, "w", encoding="utf-8-sig", newline="") as handle:
            writer = csv.writer(handle, delimiter=";")
            writer.writerow(self.CSV_HEADERS)
            for layer in rows:
                writer.writerow([
                    layer.get("name", ""),
                    layer.get("color", ""),
                    layer.get("linetype", ""),
                    layer.get("isFrozen", False),
                    layer.get("isLocked", False),
                    layer.get("visible", True),
                ])
        return path
