"""Compatibility gateway for the CAD bridge proxy."""
from __future__ import annotations

from typing import Any


def call_cad_proxy(
    route: str,
    payload: dict[str, Any] | None = None,
    **kwargs,
):
    """Calls the CAD proxy while honoring a patch on the historical cad facade."""
    try:
        from backend.routes import cad as cad_routes
        proxy = getattr(cad_routes, "cad_proxy", None)
    except Exception:
        proxy = None
    if proxy is None:
        from backend.services import cad_proxy
        proxy = cad_proxy
    return proxy(route, payload, **kwargs)
