# -*- coding: utf-8 -*-
"""
Client HTTP pour le plugin AutoCAD .NET in-process (KJLProToolsBridge).

Remplace l'accès AutoCAD via win32com/pywin32 :
- Zero appel COM out-of-process
- Zero GetActiveObject / CoInitialize / RPC_E_CALL_REJECTED (-2147418111)
- Le watchdog interroge uniquement le snapshot memoire du plugin (.NET)
"""

import json
import os
import platform
import urllib.error
import urllib.request

DEFAULT_CAD_PLUGIN_URL = os.environ.get("KJL_CAD_PLUGIN_URL") or (
    f"http://127.0.0.1:{os.environ.get('KJL_CAD_PLUGIN_PORT', '5055')}"
)


class CADPluginError(RuntimeError):
    """Erreur remontée par le plugin AutoCAD .NET ou lors du transport HTTP local."""

    def __init__(self, message: str, status_code: int = 503):
        super().__init__(message)
        self.status_code = status_code


def is_autocad_process_running() -> bool:
    """Vérifie sans COM si acad.exe est actif sous Windows."""
    if platform.system() != "Windows":
        return False
    try:
        import psutil  # type: ignore

        for proc in psutil.process_iter(["name"]):
            name = (proc.info.get("name") or "").lower()
            if name == "acad.exe":
                return True
        return False
    except Exception:
        pass

    # Fallback stdlib via tasklist (no extra dependency)
    try:
        import subprocess

        out = subprocess.check_output(
            ["tasklist", "/FI", "IMAGENAME eq acad.exe", "/NH"],
            stderr=subprocess.DEVNULL,
            text=True,
            timeout=2.0,
        )
        return "acad.exe" in out.lower()
    except Exception:
        return False


def call_cad_plugin(
    route: str,
    payload: dict | None = None,
    method: str = "POST",
    timeout: float = 120.0,
    base_url: str = DEFAULT_CAD_PLUGIN_URL,
):
    """Envoie une requête JSON au plugin AutoCAD in-process."""
    url = f"{base_url.rstrip('/')}/{route.lstrip('/')}"
    data = None
    headers = {"Accept": "application/json"}
    if method.upper() == "POST":
        body = json.dumps(payload or {}, ensure_ascii=False).encode("utf-8")
        data = body
        headers["Content-Type"] = "application/json; charset=utf-8"

    req = urllib.request.Request(url, data=data, headers=headers, method=method.upper())
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read().decode("utf-8")
            return json.loads(raw) if raw else {}
    except urllib.error.HTTPError as err:
        raw_err = ""
        try:
            raw_err = err.read().decode("utf-8", errors="replace")
            parsed = json.loads(raw_err)
            msg = parsed.get("error") or parsed.get("message") or raw_err
        except Exception:
            msg = raw_err or str(err)
        raise CADPluginError(str(msg), status_code=err.code) from err
    except urllib.error.URLError as err:
        if is_autocad_process_running():
            raise CADPluginError(
                "AutoCAD est ouvert mais le plugin in-process KJLProToolsBridge "
                "n'est pas chargé (installez le .bundle ou exécutez NETLOAD sur "
                "KJLProToolsBridge.dll).",
                status_code=503,
            ) from err
        raise CADPluginError(
            "AutoCAD n'est pas lancé ou le plugin KJLProToolsBridge est arrêté.",
            status_code=503,
        ) from err
    except Exception as err:
        raise CADPluginError(f"Erreur de communication avec le plugin AutoCAD : {err}", status_code=503) from err


def fetch_plugin_state(timeout: float = 2.0, base_url: str = DEFAULT_CAD_PLUGIN_URL) -> dict:
    """Lit le snapshot temps réel (sans blocage) exposé par le plugin AutoCAD."""
    return call_cad_plugin("cad/state", method="GET", timeout=timeout, base_url=base_url)
