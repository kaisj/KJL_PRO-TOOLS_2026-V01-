"""CAD logging and connection diagnostics."""
from __future__ import annotations

import importlib.util
import os

from backend.cad_services.errors import ServiceError
from backend.state import BASE_DIR, cad_logger


class DiagnosticService:
    """Exposes CAD logs and runs the connection self-test."""

    def __init__(self, logger=cad_logger, base_dir: str = BASE_DIR):
        self._logger = logger
        self._base_dir = base_dir

    def recent_logs(self, limit: int = 150, level_filter=None) -> list:
        return self._logger.get_recent_logs(limit=limit, level_filter=level_filter)

    def clear_logs(self) -> None:
        self._logger.clear()

    def _load_diagnostics_runner(self):
        try:
            from connection_test import run_all_diagnostics
            return run_all_diagnostics
        except ImportError:
            script_path = os.path.join(self._base_dir, "connection-test.py")
            spec = importlib.util.spec_from_file_location("connection_test", script_path)
            if spec is None or spec.loader is None:
                raise ServiceError("Script de diagnostic introuvable.", 500)
            module = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(module)
            return module.run_all_diagnostics

    def run_connection_test(self) -> dict:
        diag = self._load_diagnostics_runner()()
        return {
            "success": diag.failed == 0,
            "passed": diag.passed,
            "failed": diag.failed,
            "warnings": diag.warnings,
            "skipped": diag.skipped,
            "steps": diag.steps,
        }
