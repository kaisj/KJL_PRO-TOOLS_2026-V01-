"""Coordinate and block label bridge operations."""
from __future__ import annotations

from backend.services import cad_proxy


class LabelService:
    """Forwards label, MLeader and coordinate annotation requests to the CAD bridge."""

    def __init__(self, call_cad=cad_proxy):
        self._call_cad = call_cad

    def fetch_mleader_styles(self):
        return self._call_cad(
            "cad/fetch_mleader_styles",
            {},
            error_prefix="Lecture des styles MLeader impossible",
        )

    def start_coordinate_labeling(self, payload):
        return self._call_cad(
            "cad/start_coordinate_labeling",
            payload,
            error_prefix="Étiquetage des coordonnées impossible",
        )

    def update_label_live(self, payload):
        return self._call_cad(
            "cad/update_label_live",
            payload,
            error_prefix="Mise à jour de l'étiquette impossible",
        )

    def get_block_label_set(self, payload):
        return self._call_cad(
            "cad/get_block_label_set",
            payload,
            error_prefix="Lecture des libellés de blocs impossible",
        )

    def create_block_labels(self, payload):
        return self._call_cad(
            "cad/create_block_labels",
            payload,
            timeout=120.0,
            error_prefix="Création des libellés impossible",
        )

    def update_block_labels_live(self, payload):
        return self._call_cad(
            "cad/update_block_labels_live",
            payload,
            timeout=120.0,
            error_prefix="Mise à jour des libellés impossible",
        )

    def delete_block_label_set(self, payload):
        return self._call_cad(
            "cad/delete_block_label_set",
            payload,
            timeout=120.0,
            error_prefix="Suppression des libellés impossible",
        )
