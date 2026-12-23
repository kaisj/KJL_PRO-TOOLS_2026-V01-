"""Document access, activation and drawing metadata."""
from __future__ import annotations

from backend.cad_services.errors import ServiceError
from backend.helpers import resolve_document_path
from backend.services import cad_proxy
from backend.state import STATE_LOCK, WATCHDOG_STATE


class DocumentService:
    """Handles drawing file resolution, bridge forwarding and active-document sync."""

    def __init__(
        self,
        call_cad=cad_proxy,
        resolve_path=resolve_document_path,
        state_lock=STATE_LOCK,
        watchdog_state=WATCHDOG_STATE,
    ):
        self._call_cad = call_cad
        self._resolve_path = resolve_path
        self._state_lock = state_lock
        self._watchdog_state = watchdog_state

    def _resolve_document(self, filepath) -> str:
        try:
            return self._resolve_path(filepath)
        except Exception as exc:
            raise ServiceError(str(exc), 404) from exc

    def read_document(self, filepath):
        resolved = self._resolve_document(filepath)
        return self._call_cad(
            "cad/read_document",
            {"filepath": resolved},
            error_prefix="Lecture du document impossible",
        )

    def download_path(self, filepath) -> str:
        return self._resolve_document(filepath)

    def block_insertion_points(self, payload):
        return self._call_cad(
            "cad/get_block_insertion_points",
            payload,
            error_prefix="Lecture des points d'insertion impossible",
        )

    def open_documents(self) -> list:
        with self._state_lock:
            return list(self._watchdog_state.get("open_documents") or [])

    def drawing_stats(self):
        return self._call_cad(
            "cad/get_drawing_stats",
            {},
            error_prefix="Statistiques du dessin impossibles",
        )

    def activate_document(self, file, port=None):
        target = str(file or "").strip()
        if not target:
            raise ServiceError("Nom de dessin manquant.", 400)
        if port is not None:
            try:
                from cad_plugin_client import set_active_plugin_url
                set_active_plugin_url(int(port))
            except Exception:
                pass

        result = self._call_cad(
            "cad/activate_document",
            {"file": target},
            error_prefix="Activation du dessin impossible",
        )
        self._sync_active_document(result)
        return result

    def _sync_active_document(self, result: dict) -> None:
        try:
            from cad_plugin_client import discover_running_cad_instances, fetch_plugin_state
            from backend.state import _sync_watchdog_from_snapshot
            instances = discover_running_cad_instances(timeout=0.35)
            snapshot = fetch_plugin_state(timeout=2.0)
            if not snapshot.get("active_document") and result.get("active_document"):
                snapshot["active_document"] = result.get("active_document")
                snapshot["document_path"] = result.get("document_path")
            _sync_watchdog_from_snapshot(snapshot, instances=instances)
        except Exception:
            pass
