"""Service layer for CAD plugin communication and error handling."""
from __future__ import annotations

import os
from typing import Any

from cad_plugin_client import CADPluginError, call_cad_plugin
from backend.helpers import api_error
from backend.state import cad_logger


def cad_proxy(route: str, payload: dict[str, Any] | None = None, *, timeout: float | None = None, method: str = "POST", error_prefix: str = "Erreur AutoCAD") -> dict[str, Any]:
    """Thin wrapper around call_cad_plugin with consistent error handling."""
    try:
        kwargs: dict[str, Any] = {"timeout": timeout or 60.0, "method": method.upper()}
        if kwargs["method"] == "GET":
            # Plugin routes are mostly POST; GET routes don't take a JSON body.
            return call_cad_plugin(route, payload=None, **kwargs)
        return call_cad_plugin(route, payload or {}, **kwargs)
    except CADPluginError as err:
        if err.status_code == 503:
            cad_logger.warn("CAD_PROXY", f"{error_prefix} : {err}")
        else:
            cad_logger.error("CAD_PROXY", f"{error_prefix} : {err}")
        raise
    except Exception as err:
        cad_logger.error("CAD_PROXY", f"{error_prefix} : {err}")
        raise CADPluginError(str(err), status_code=500) from err
