# -*- coding: utf-8 -*-
"""
Client HTTP pour le plugin AutoCAD .NET in-process (KJLProToolsBridge).

Supporte plusieurs instances / versions d'AutoCAD ouvertes simultanément :
- Chaque instance AutoCAD lie dynamiquement un port libre (5055..5070)
- L'interface découvre les instances actives et bascule d'une session à l'autre à chaud
- Zéro appel COM out-of-process / zéro CoInitialize / zéro RPC_E_CALL_REJECTED
"""

from concurrent.futures import ThreadPoolExecutor, as_completed
import json
import os
import platform
import threading
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

DEFAULT_CAD_PLUGIN_PORT = int(os.environ.get("KJL_CAD_PLUGIN_PORT", "5055") or "5055")
DEFAULT_CAD_PLUGIN_URL = os.environ.get("KJL_CAD_PLUGIN_URL") or f"http://127.0.0.1:{DEFAULT_CAD_PLUGIN_PORT}"
CAD_PLUGIN_PORT_RANGE = range(5055, 5071)

_ACTIVE_URL_LOCK = threading.Lock()
_ACTIVE_CAD_PLUGIN_PORT = DEFAULT_CAD_PLUGIN_PORT
_ACTIVE_CAD_PLUGIN_URL = DEFAULT_CAD_PLUGIN_URL
# AutoCAD binds this API to loopback. Do not let urllib route local bridge calls
# through HTTP_PROXY/HTTPS_PROXY from the user's Windows environment.
_LOCAL_HTTP_OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))

_VERSION_YEAR_FALLBACK = {
    "26.0": "2027",
    "25.1": "2026",
    "25.0": "2025",
    "24.3": "2024",
    "24.2": "2023",
    "24.1": "2022",
    "24.0": "2021",
    "23.1": "2020",
    "23.0": "2019",
    "22.0": "2018",
    "21.0": "2017",
    "20.1": "2016",
    "20.0": "2015",
}


class CADPluginError(RuntimeError):
    """Erreur remontée par le plugin AutoCAD .NET ou lors du transport HTTP local."""

    def __init__(self, message: str, status_code: int = 503):
        super().__init__(message)
        self.status_code = status_code


def _bridge_token_dir() -> Path:
    """Répertoire local où le plugin AutoCAD dépose ses tokens d'authentification."""
    if platform.system() == "Windows":
        base = os.environ.get("LOCALAPPDATA") or str(Path.home() / "AppData" / "Local")
    else:
        base = str(Path.home() / ".local" / "share")
    return Path(base) / "KJLProTools"


def _get_bridge_token(port: int) -> str | None:
    """Lit le token d'authentification pour un port de bridge AutoCAD donné."""
    try:
        token_file = _bridge_token_dir() / f"bridge_token_{port}.txt"
        if token_file.is_file():
            token = token_file.read_text(encoding="utf-8").strip()
            return token or None
    except Exception:
        pass
    return None


def _auth_headers(port: int | None = None) -> dict:
    """Construit les headers HTTP avec le token d'authentification si disponible."""
    headers = {"Accept": "application/json"}
    if port is not None:
        token = _get_bridge_token(port)
        if token:
            headers["X-KJL-Token"] = token
    return headers


def _discover_token_ports() -> list[int]:
    """Retourne les ports pour lesquels un fichier de token existe (instances AutoCAD actives)."""
    ports: list[int] = []
    try:
        token_dir = _bridge_token_dir()
        if token_dir.is_dir():
            for f in token_dir.glob("bridge_token_*.txt"):
                try:
                    port = int(f.stem.split("_")[-1])
                    if port > 0:
                        ports.append(port)
                except (ValueError, IndexError):
                    continue
    except Exception:
        pass
    return sorted(set(ports))


def _extract_port_from_url(url: str, fallback: int = DEFAULT_CAD_PLUGIN_PORT) -> int:
    try:
        parsed = urllib.parse.urlparse(url)
        if parsed.port:
            return int(parsed.port)
    except Exception:
        pass
    return fallback


def get_active_plugin_url() -> str:
    with _ACTIVE_URL_LOCK:
        return _ACTIVE_CAD_PLUGIN_URL


def get_active_plugin_port() -> int:
    with _ACTIVE_URL_LOCK:
        return _ACTIVE_CAD_PLUGIN_PORT


def set_active_plugin_url(port_or_url: int | str) -> str:
    global _ACTIVE_CAD_PLUGIN_URL, _ACTIVE_CAD_PLUGIN_PORT
    with _ACTIVE_URL_LOCK:
        if isinstance(port_or_url, int) or (isinstance(port_or_url, str) and port_or_url.strip().isdigit()):
            port = int(port_or_url)
            url = f"http://127.0.0.1:{port}"
        else:
            raw = str(port_or_url or "").strip().rstrip("/")
            if not raw:
                return _ACTIVE_CAD_PLUGIN_URL
            if not raw.startswith(("http://", "https://")):
                raw = f"http://{raw}"
            port = _extract_port_from_url(raw, _ACTIVE_CAD_PLUGIN_PORT)
            url = raw
        _ACTIVE_CAD_PLUGIN_PORT = port
        _ACTIVE_CAD_PLUGIN_URL = url
        return _ACTIVE_CAD_PLUGIN_URL


def is_autocad_process_running() -> bool:
    """Vérifie sans COM si acad.exe ou acadlt.exe est actif sous Windows."""
    if platform.system() != "Windows":
        return False
    try:
        import psutil  # type: ignore

        for proc in psutil.process_iter(["name"]):
            name = (proc.info.get("name") or "").lower()
            if name in ("acad.exe", "acadlt.exe"):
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


def _derive_instance_label(exe_path: str, acad_version: str) -> str:
    norm = (exe_path or "").replace("\\", "/").strip("/")
    parts = [p for p in norm.split("/") if p]
    if len(parts) >= 2:
        folder = parts[-2]
        lower_folder = folder.lower()
        if any(tok in lower_folder for tok in ("autocad", "civil", "autodesk", "map", "architecture")):
            return folder

    ver = (acad_version or "").strip()
    major_minor = ".".join(ver.split(".")[:2]) if ver else ""
    year = _VERSION_YEAR_FALLBACK.get(major_minor)
    is_lt = norm.lower().endswith("/acadlt.exe")
    if year:
        return f"AutoCAD {'LT ' if is_lt else ''}{year}"
    if ver:
        return f"AutoCAD {'LT ' if is_lt else ''}({ver})"
    return "AutoCAD"


def _probe_port_state(port: int, timeout: float = 0.35) -> dict | None:
    url = f"http://127.0.0.1:{port}/cad/state"
    req = urllib.request.Request(url, headers=_auth_headers(port), method="GET")
    try:
        with _LOCAL_HTTP_OPENER.open(req, timeout=timeout) as resp:
            raw = resp.read().decode("utf-8")
            snap = json.loads(raw) if raw else None
            if not isinstance(snap, dict):
                return None
            resolved_port = int(snap.get("port") or port)
            exe_path = str(snap.get("exe_path") or "")
            acad_ver = str(snap.get("autocad_version") or "")
            return {
                "port": resolved_port,
                "url": f"http://127.0.0.1:{resolved_port}",
                "pid": int(snap.get("process_id") or 0),
                "exe_path": exe_path,
                "autocad_version": acad_ver,
                "label": _derive_instance_label(exe_path, acad_ver),
                "cad_state": str(snap.get("cad_state") or "ready"),
                "active_document": str(snap.get("active_document") or ""),
                "document_path": str(snap.get("document_path") or ""),
                "active_layer": str(snap.get("active_layer") or ""),
                "selection_count": int(snap.get("selection_count") or 0),
                "is_saving": bool(snap.get("is_saving", False)),
                "active_commands": list(snap.get("active_commands") or []),
                "open_documents": list(snap.get("open_documents") or []),
                "is_selected": False,
            }
    except Exception:
        return None


def discover_running_cad_instances(timeout: float = 0.35) -> list[dict]:
    """Scanne les ports locaux 5055..5070 pour lister toutes les sessions AutoCAD connectées au bridge."""
    active_port = get_active_plugin_port()
    # Include ports discovered via token files (active plugin instances) plus the static range.
    token_ports = _discover_token_ports()
    ports = sorted({DEFAULT_CAD_PLUGIN_PORT, active_port, *CAD_PLUGIN_PORT_RANGE, *token_ports})
    found: list[dict] = []

    with ThreadPoolExecutor(max_workers=min(8, len(ports))) as executor:
        futures = {executor.submit(_probe_port_state, port, timeout): port for port in ports}
        for fut in as_completed(futures):
            try:
                item = fut.result()
                if item:
                    item["is_selected"] = (item["port"] == active_port)
                    found.append(item)
            except Exception:
                continue

    found.sort(key=lambda item: item["port"])
    return found


def call_cad_plugin(
    route: str,
    payload: dict | None = None,
    method: str = "POST",
    timeout: float = 120.0,
    base_url: str | None = None,
):
    """Envoie une requête JSON au plugin AutoCAD in-process actif (ou ciblé via base_url)."""
    target_base = (base_url or get_active_plugin_url()).rstrip("/")
    url = f"{target_base}/{route.lstrip('/')}"
    data = None
    target_port = _extract_port_from_url(target_base, get_active_plugin_port())
    headers = _auth_headers(target_port)
    if method.upper() == "POST":
        body = json.dumps(payload or {}, ensure_ascii=False).encode("utf-8")
        data = body
        headers["Content-Type"] = "application/json; charset=utf-8"

    req = urllib.request.Request(url, data=data, headers=headers, method=method.upper())
    try:
        with _LOCAL_HTTP_OPENER.open(req, timeout=timeout) as resp:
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
        if err.code == 401:
            if _get_bridge_token(target_port) is None:
                msg = (
                    f"Le bridge AutoCAD répond sur le port {target_port}, mais aucun token lisible "
                    f"n'est disponible dans {_bridge_token_dir()}. Dans AutoCAD, lancez KJLBRIDGE "
                    "pour resynchroniser le token, puis vérifiez le message affiché dans AutoCAD."
                )
            else:
                msg = (
                    f"Le bridge AutoCAD répond sur le port {target_port}, mais rejette le token local. "
                    "Dans AutoCAD, lancez KJLBRIDGE pour resynchroniser le token, puis vérifiez le message affiché."
                )
        raise CADPluginError(str(msg), status_code=err.code) from err
    except urllib.error.URLError as err:
        reason = getattr(err, "reason", err)
        if is_autocad_process_running():
            raise CADPluginError(
                "AutoCAD est ouvert mais le bridge ne répond pas en connexion locale "
                f"({reason}). Vérifiez le chargement de KJLProToolsBridge.",
                status_code=503,
            ) from err
        raise CADPluginError(
            f"AutoCAD n'est pas détecté et le bridge local est injoignable ({reason}).",
            status_code=503,
        ) from err
    except Exception as err:
        raise CADPluginError(f"Erreur de communication avec le plugin AutoCAD : {err}", status_code=503) from err


def fetch_plugin_state(timeout: float = 2.0, base_url: str | None = None) -> dict:
    """Lit le snapshot temps réel (sans blocage) exposé par le plugin AutoCAD."""
    return call_cad_plugin("cad/state", method="GET", timeout=timeout, base_url=base_url)


def batch_process_objects(
    handles: list[str],
    layer: str | None = None,
    color: str | None = None,
    linetype: str | None = None,
    lineweight: str | None = None,
    timeout: float = 120.0,
    base_url: str | None = None,
) -> dict:
    """
    Applique des modifications à plusieurs objets AutoCAD simultanément (Batch Processing).

    Args:
        handles: Liste des handles d'objets à modifier
        layer: Nom du calque à appliquer (optionnel)
        color: Couleur ACI à appliquer (optionnel)
        linetype: Nom du type de ligne à appliquer (optionnel)
        lineweight: Épaisseur de ligne à appliquer (optionnel)
        timeout: Timeout de la requête en secondes
        base_url: URL de base du plugin (optionnel)

    Returns:
        dict: Résultat de l'opération batch avec détails des modifications
    """
    payload = {"handles": handles}
    if layer:
        payload["layer"] = layer
    if color:
        payload["color"] = color
    if linetype:
        payload["linetype"] = linetype
    if lineweight:
        payload["lineweight"] = lineweight

    return call_cad_plugin("cad/batch_process_objects", payload=payload, timeout=timeout, base_url=base_url)
