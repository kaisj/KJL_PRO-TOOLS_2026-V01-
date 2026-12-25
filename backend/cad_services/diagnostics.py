"""CAD logging, connection self-tests, and automated bridge diagnostics."""
from __future__ import annotations

from datetime import datetime, timezone
import importlib.util
import json
import os
from pathlib import Path
import platform
import time
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET
from typing import Any, Callable

from backend.cad_services.errors import ServiceError
from backend.state import BASE_DIR, STATE_LOCK, WATCHDOG_STATE, cad_logger
from cad_plugin_client import (
    DEFAULT_CAD_PLUGIN_PORT,
    _LOCAL_HTTP_OPENER,
    _bridge_token_dir,
    _get_bridge_token,
    discover_running_cad_instances,
    get_active_plugin_port,
    is_autocad_process_running,
)

MAX_PACKAGE_XML_BYTES = 512 * 1024

KNOWN_CONFLICT_PATTERNS = (
    "kjl_plan_dashboard",
    "kjlplandashboard",
    "plan_dashboard",
    "plandashboard",
)

PRIMARY_BUNDLE_PREFIX = "kjlprotools"


def _strip_ns(tag: str) -> str:
    return tag.split("}", 1)[-1] if "}" in tag else tag


def _default_plugin_dirs() -> list[dict[str, str]]:
    """Return fixed read-only Autodesk ApplicationPlugins directories for this OS."""
    if platform.system() != "Windows":
        return []

    dirs: list[dict[str, str]] = []
    seen: set[str] = set()
    candidates = [
        ("APPDATA", os.environ.get("APPDATA", "")),
        ("PROGRAMDATA", os.environ.get("PROGRAMDATA", "")),
    ]
    for source, base in candidates:
        if not base:
            continue
        full = os.path.normpath(os.path.join(base, "Autodesk", "ApplicationPlugins"))
        key = full.lower()
        if key in seen:
            continue
        seen.add(key)
        dirs.append({"source": source, "path": full})
    return dirs


def _is_within_dir(target: Path, root: Path) -> bool:
    """Verify resolved target stays strictly within resolved root."""
    try:
        resolved_target = target.resolve(strict=False)
        resolved_root = root.resolve(strict=False)
        return os.path.commonpath([str(resolved_target), str(resolved_root)]) == str(resolved_root) and resolved_target != resolved_root
    except (OSError, ValueError):
        return False


def _parse_package_contents(xml_path: Path) -> dict[str, Any]:
    """Safely parse AutoCAD PackageContents.xml metadata without executing external entities."""
    meta: dict[str, Any] = {
        "present": False,
        "name": "",
        "appVersion": "",
        "author": "",
        "description": "",
        "productCode": "",
        "loadOnStartup": False,
        "components": [],
        "seriesRanges": [],
        "parseError": None,
    }
    if not xml_path.is_file():
        return meta

    meta["present"] = True
    try:
        if xml_path.stat().st_size > MAX_PACKAGE_XML_BYTES:
            meta["parseError"] = "PackageContents.xml dépasse la taille maximale autorisée."
            return meta
        raw_bytes = xml_path.read_bytes()
        lower_head = raw_bytes[:4096].lower()
        if b"<!entity" in lower_head or b"<!doctype" in lower_head:
            meta["parseError"] = "Déclarations DTD/ENTITY ignorées par sécurité."
            return meta
        root = ET.fromstring(raw_bytes)
    except Exception as err:
        meta["parseError"] = str(err)
        return meta

    meta["name"] = str(root.attrib.get("Name") or "").strip()
    meta["appVersion"] = str(root.attrib.get("AppVersion") or "").strip()
    meta["author"] = str(root.attrib.get("Author") or "").strip()
    meta["description"] = str(root.attrib.get("Description") or "").strip()
    meta["productCode"] = str(root.attrib.get("ProductCode") or "").strip()

    components: list[dict[str, Any]] = []
    series_ranges: list[str] = []
    load_on_startup = False

    def _record_req(req_elem: ET.Element) -> tuple[str, str, str]:
        s_min = str(req_elem.attrib.get("SeriesMin") or "").strip()
        s_max = str(req_elem.attrib.get("SeriesMax") or "").strip()
        plat = str(req_elem.attrib.get("Platform") or "").strip()
        if s_min or s_max:
            r_label = f"{s_min or '?'}–{s_max or '?'}"
            if r_label not in series_ranges:
                series_ranges.append(r_label)
        return s_min, s_max, plat

    # 1. Root-level <RuntimeRequirements>
    root_req = ("", "", "")
    for child in list(root):
        if _strip_ns(child.tag) == "RuntimeRequirements":
            root_req = _record_req(child)

    # 2. <Components> blocks (standard Autodesk layout: sibling <RuntimeRequirements> + <ComponentEntry>)
    components_blocks = [el for el in list(root) if _strip_ns(el.tag) == "Components"]
    if components_blocks:
        for block in components_blocks:
            block_req = root_req
            for child in list(block):
                if _strip_ns(child.tag) == "RuntimeRequirements":
                    block_req = _record_req(child)

            for elem in block.iter():
                if _strip_ns(elem.tag) != "ComponentEntry":
                    continue
                module_name = str(elem.attrib.get("ModuleName") or "").strip()
                comp_name = str(elem.attrib.get("AppName") or "").strip()
                startup_raw = str(elem.attrib.get("LoadOnAutoCADStartup") or "").strip().lower()
                comp_startup = startup_raw in ("true", "1", "yes")
                if comp_startup:
                    load_on_startup = True

                series_min, series_max, target_platform = block_req
                for sub in elem.iter():
                    if _strip_ns(sub.tag) == "RuntimeRequirements":
                        sub_min, sub_max, sub_plat = _record_req(sub)
                        series_min = sub_min or series_min
                        series_max = sub_max or series_max
                        target_platform = sub_plat or target_platform

                components.append({
                    "appName": comp_name,
                    "moduleName": module_name,
                    "loadOnStartup": comp_startup,
                    "seriesMin": series_min,
                    "seriesMax": series_max,
                    "platform": target_platform,
                })
    else:
        for elem in root.iter():
            if _strip_ns(elem.tag) == "RuntimeRequirements":
                _record_req(elem)

    meta["loadOnStartup"] = load_on_startup
    meta["components"] = components
    meta["seriesRanges"] = series_ranges
    return meta


def _find_bundle_dlls(bundle_path: Path, root_path: Path) -> list[str]:
    """List DLL filenames inside Contents/ (shallow, read-only, confined to root)."""
    dlls: list[str] = []
    contents_dir = bundle_path / "Contents"
    if not contents_dir.is_dir() or not _is_within_dir(contents_dir, root_path):
        return dlls
    try:
        for entry in sorted(contents_dir.iterdir(), key=lambda p: p.name.lower()):
            if entry.is_symlink() or not _is_within_dir(entry, root_path):
                continue
            if entry.is_file() and entry.suffix.lower() == ".dll":
                dlls.append(entry.name)
            elif entry.is_dir():
                for sub in sorted(entry.iterdir(), key=lambda p: p.name.lower()):
                    if sub.is_symlink() or not _is_within_dir(sub, root_path):
                        continue
                    if sub.is_file() and sub.suffix.lower() == ".dll":
                        dlls.append(f"{entry.name}/{sub.name}")
    except OSError:
        return dlls
    return dlls[:25]


def _parse_series_num(value: str) -> float | None:
    cleaned = str(value or "").strip().upper()
    if cleaned.startswith("R"):
        cleaned = cleaned[1:]
    try:
        return float(cleaned)
    except ValueError:
        return None


def _series_overlap(range_a: str, range_b: str) -> bool:
    if not range_a or not range_b:
        return False
    if range_a == range_b:
        return True
    if "–" not in range_a or "–" not in range_b:
        return False
    a_min_s, a_max_s = range_a.split("–", 1)
    b_min_s, b_max_s = range_b.split("–", 1)
    a_min, a_max = _parse_series_num(a_min_s), _parse_series_num(a_max_s)
    b_min, b_max = _parse_series_num(b_min_s), _parse_series_num(b_max_s)
    if a_min is None or b_min is None:
        return False
    eff_a_max = a_max if a_max is not None else float("inf")
    eff_b_max = b_max if b_max is not None else float("inf")
    return a_min <= eff_b_max and b_min <= eff_a_max


def _classify_bundle(
    folder_name: str,
    meta: dict[str, Any],
    dlls: list[str],
    seen_primary_series: dict[str, str],
) -> tuple[str, str]:
    """Classify an installed AutoCAD bundle and explain any detected conflict."""
    folder_lower = folder_name.lower()
    name_lower = str(meta.get("name") or "").lower()
    combined = f"{folder_lower} {name_lower} {str(meta.get('description') or '').lower()}"
    modules_lower = " ".join(str(c.get("moduleName") or "").lower() for c in meta.get("components", []))

    for pattern in KNOWN_CONFLICT_PATTERNS:
        if pattern in folder_lower or pattern in name_lower or pattern in modules_lower:
            return (
                "conflict",
                "Conflit connu détecté : ce bundle entre en collision avec KJLProToolsBridge "
                "(boucle infinie « Commande: *Annuler* » dans AutoCAD).",
            )

    is_primary = folder_lower.startswith(PRIMARY_BUNDLE_PREFIX) or name_lower.startswith("kjl pro tools")
    if is_primary:
        if not dlls:
            return (
                "warning",
                "Bundle KJLProTools détecté sans DLL trouvée dans Contents/. Exécutez npm run deploy:plugin.",
            )
        series_ranges = meta.get("seriesRanges") or []
        overlap_msg: str | None = None
        for s_range in series_ranges:
            for existing_range, existing_folder in seen_primary_series.items():
                if existing_folder != folder_name and _series_overlap(existing_range, s_range):
                    overlap_msg = (
                        f"Chevauchement potentiel de série AutoCAD ({s_range}) avec {existing_folder} ({existing_range})."
                    )
                    break
            seen_primary_series[s_range] = folder_name
        if overlap_msg:
            return ("warning", overlap_msg)
        return ("primary", "Plugin KJLProToolsBridge principal.")

    if "kjl" in folder_lower or "kjl" in name_lower or "kjl" in str(meta.get("author") or "").lower():
        return (
            "warning",
            "Autre bundle KJL détecté : vérifiez qu'il n'envoie pas de commandes ou hooks concurrents au bridge.",
        )

    if meta.get("loadOnStartup") and ("dashboard" in combined or "bridge" in combined or "dashboard" in modules_lower):
        return (
            "warning",
            "Bundle tiers chargé au démarrage contenant « dashboard » ou « bridge » : surveillez les conflits de commandes.",
        )

    return ("ok", "Bundle tiers sans conflit connu.")


def scan_autocad_bundles(
    plugin_dirs: list[dict[str, str]] | None = None,
    is_windows: bool | None = None,
) -> dict[str, Any]:
    """Scan fixed Autodesk ApplicationPlugins folders (read-only) for installed bundles and conflicts."""
    effective_windows = (platform.system() == "Windows") if is_windows is None else bool(is_windows)
    target_dirs = _default_plugin_dirs() if plugin_dirs is None else plugin_dirs

    scanned_dirs: list[dict[str, Any]] = []
    bundles: list[dict[str, Any]] = []
    seen_primary_series: dict[str, str] = {}

    if not target_dirs:
        return {
            "platformSupported": effective_windows,
            "scannedDirs": [],
            "bundles": [],
            "totalCount": 0,
            "primaryCount": 0,
            "conflictCount": 0,
            "warningCount": 0,
            "message": (
                "Analyse des dossiers ApplicationPlugins disponible sous Windows."
                if not effective_windows
                else "Aucun dossier ApplicationPlugins configuré."
            ),
        }

    for entry in target_dirs:
        source = str(entry.get("source") or "CUSTOM")
        raw_path = str(entry.get("path") or "")
        root_path = Path(raw_path)
        exists = root_path.is_dir()
        dir_info: dict[str, Any] = {
            "source": source,
            "path": raw_path,
            "exists": exists,
            "bundleCount": 0,
            "error": None,
        }
        scanned_dirs.append(dir_info)
        if not exists:
            continue

        try:
            children = sorted(root_path.iterdir(), key=lambda p: p.name.lower())
        except OSError as err:
            dir_info["error"] = str(err)
            continue

        for child in children:
            if not child.name.lower().endswith(".bundle"):
                continue
            if child.is_symlink() or not _is_within_dir(child, root_path):
                continue
            if not child.is_dir():
                continue

            dir_info["bundleCount"] += 1
            xml_path = child / "PackageContents.xml"
            if xml_path.is_symlink() or (xml_path.exists() and not _is_within_dir(xml_path, root_path)):
                meta = {
                    "present": False,
                    "name": "",
                    "appVersion": "",
                    "author": "",
                    "description": "",
                    "productCode": "",
                    "loadOnStartup": False,
                    "components": [],
                    "seriesRanges": [],
                    "parseError": "PackageContents.xml ignoré (hors du dossier autorisé).",
                }
            else:
                meta = _parse_package_contents(xml_path)

            dlls = _find_bundle_dlls(child, root_path)
            status, reason = _classify_bundle(child.name, meta, dlls, seen_primary_series)

            bundles.append({
                "folderName": child.name,
                "source": source,
                "path": str(child),
                "status": status,
                "reason": reason,
                "hasPackageXml": bool(meta.get("present")),
                "appName": str(meta.get("name") or child.stem),
                "appVersion": str(meta.get("appVersion") or ""),
                "author": str(meta.get("author") or ""),
                "loadOnStartup": bool(meta.get("loadOnStartup")),
                "seriesRanges": list(meta.get("seriesRanges") or []),
                "modules": [str(c.get("moduleName") or "") for c in meta.get("components", []) if c.get("moduleName")],
                "dlls": dlls,
                "hasDll": len(dlls) > 0,
                "parseError": meta.get("parseError"),
            })

    # Sort conflicts first, then warnings, then primary, then ok.
    order = {"conflict": 0, "warning": 1, "primary": 2, "ok": 3}
    bundles.sort(key=lambda b: (order.get(b["status"], 9), b["folderName"].lower()))

    primary_count = sum(1 for b in bundles if b["status"] == "primary")
    conflict_count = sum(1 for b in bundles if b["status"] == "conflict")
    warning_count = sum(1 for b in bundles if b["status"] == "warning")

    return {
        "platformSupported": effective_windows,
        "scannedDirs": scanned_dirs,
        "bundles": bundles,
        "totalCount": len(bundles),
        "primaryCount": primary_count,
        "conflictCount": conflict_count,
        "warningCount": warning_count,
        "message": None,
    }


def _probe_bridge_port(port: int, timeout: float = 1.2, token_checker: Callable[[int], bool] | None = None) -> dict[str, Any]:
    """Probe a local loopback bridge port and measure HTTP latency without exposing tokens."""
    url = f"http://127.0.0.1:{port}/cad/state"
    token_dir = str(_bridge_token_dir())
    if token_checker is not None:
        token_present = bool(token_checker(port))
        token_value = None
    else:
        token_value = _get_bridge_token(port)
        token_present = bool(token_value)

    headers = {"Accept": "application/json"}
    if token_value:
        headers["X-KJL-Token"] = token_value

    req = urllib.request.Request(url, headers=headers, method="GET")
    started = time.perf_counter()
    try:
        with _LOCAL_HTTP_OPENER.open(req, timeout=timeout) as resp:
            latency_ms = round((time.perf_counter() - started) * 1000.0, 1)
            raw = resp.read().decode("utf-8", errors="replace")
            snap = json.loads(raw) if raw else {}
            if not isinstance(snap, dict):
                snap = {}
            return {
                "port": int(port),
                "url": f"http://127.0.0.1:{port}",
                "reachable": True,
                "httpStatus": int(getattr(resp, "status", 200)),
                "latencyMs": latency_ms,
                "tokenPresent": token_present,
                "tokenDir": token_dir,
                "authRejected": False,
                "error": None,
                "snapshot": snap,
            }
    except urllib.error.HTTPError as err:
        latency_ms = round((time.perf_counter() - started) * 1000.0, 1)
        auth_rejected = err.code == 401
        return {
            "port": int(port),
            "url": f"http://127.0.0.1:{port}",
            "reachable": True,
            "httpStatus": int(err.code),
            "latencyMs": latency_ms,
            "tokenPresent": token_present,
            "tokenDir": token_dir,
            "authRejected": auth_rejected,
            "error": (
                "Jeton d'authentification local refusé (401). Lancez KJLBRIDGE dans AutoCAD."
                if auth_rejected
                else f"Réponse HTTP inattendue ({err.code})."
            ),
            "snapshot": None,
        }
    except Exception as err:
        latency_ms = round((time.perf_counter() - started) * 1000.0, 1)
        reason = getattr(err, "reason", err)
        return {
            "port": int(port),
            "url": f"http://127.0.0.1:{port}",
            "reachable": False,
            "httpStatus": None,
            "latencyMs": latency_ms,
            "tokenPresent": token_present,
            "tokenDir": token_dir,
            "authRejected": False,
            "error": str(reason),
            "snapshot": None,
        }


class DiagnosticService:
    """Exposes CAD logs, runs the connection self-test, and produces automated bridge diagnostics."""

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

    def run_bridge_diagnostics(
        self,
        *,
        plugin_dirs: list[dict[str, str]] | None = None,
        is_windows: bool | None = None,
        port_probe: Callable[[int], dict[str, Any]] | None = None,
        instance_scanner: Callable[[], list[dict[str, Any]]] | None = None,
        process_checker: Callable[[], bool] | None = None,
        active_port: int | None = None,
    ) -> dict[str, Any]:
        """Run fast, read-only diagnostics covering port 5055, .NET plugin status, and bundle conflicts."""
        primary_port = int(DEFAULT_CAD_PLUGIN_PORT)
        selected_port = int(get_active_plugin_port() if active_port is None else active_port)
        probe_fn = port_probe or (lambda port: _probe_bridge_port(port, timeout=1.2))
        scan_instances_fn = instance_scanner or (lambda: discover_running_cad_instances(timeout=0.35))
        process_fn = process_checker or is_autocad_process_running

        effective_windows = (platform.system() == "Windows") if is_windows is None else bool(is_windows)
        primary_probe = probe_fn(primary_port)
        active_port_probe = primary_probe if selected_port == primary_port else probe_fn(selected_port)
        instances = scan_instances_fn()
        cad_running = bool(process_fn())
        bundle_scan = scan_autocad_bundles(plugin_dirs=plugin_dirs, is_windows=effective_windows)

        with STATE_LOCK:
            watchdog_error = str(WATCHDOG_STATE.get("last_error") or "")
            last_health_check = str(WATCHDOG_STATE.get("last_health_check") or "")

        snap = active_port_probe.get("snapshot") or primary_probe.get("snapshot") or {}
        if not isinstance(snap, dict):
            snap = {}
        plugin_loaded = bool(
            (active_port_probe.get("reachable") and not active_port_probe.get("authRejected") and snap)
            or (primary_probe.get("reachable") and not primary_probe.get("authRejected") and snap)
            or len(instances) > 0
        )

        # Fallback snapshot from discovered instances when port 5055 isn't the active one
        if not snap and instances:
            first_inst = next((i for i in instances if i.get("is_selected")), instances[0])
            snap = {
                "cad_state": first_inst.get("cad_state", "ready"),
                "active_document": first_inst.get("active_document", ""),
                "document_path": first_inst.get("document_path", ""),
                "active_layer": first_inst.get("active_layer", ""),
                "process_id": first_inst.get("pid", 0),
                "port": first_inst.get("port", selected_port),
                "exe_path": first_inst.get("exe_path", ""),
                "autocad_version": first_inst.get("autocad_version", ""),
                "is_saving": first_inst.get("is_saving", False),
                "active_commands": first_inst.get("active_commands", []),
                "selection_count": first_inst.get("selection_count", 0),
                "open_documents": first_inst.get("open_documents", []),
            }

        plugin_status: dict[str, Any] = {
            "loaded": plugin_loaded,
            "cadRunning": cad_running or plugin_loaded,
            "cadState": str(snap.get("cad_state") or ("ready" if plugin_loaded else "offline")),
            "activeDocument": str(snap.get("active_document") or ""),
            "documentPath": str(snap.get("document_path") or ""),
            "activeLayer": str(snap.get("active_layer") or ""),
            "activePid": int(snap.get("process_id") or 0),
            "activePort": int(snap.get("port") or (active_port_probe["port"] if active_port_probe.get("reachable") else selected_port)),
            "autocadVersion": str(snap.get("autocad_version") or ""),
            "exePath": str(snap.get("exe_path") or ""),
            "isSaving": bool(snap.get("is_saving", False)),
            "activeCommands": list(snap.get("active_commands") or []),
            "selectionCount": int(snap.get("selection_count") or 0),
            "openDocumentsCount": len(snap.get("open_documents") or []),
            "watchdogError": watchdog_error,
            "lastHealthCheck": last_health_check,
        }

        # Strip snapshot dict from wire payload to avoid duplicating document lists
        clean_primary_probe = {k: v for k, v in primary_probe.items() if k != "snapshot"}
        clean_active_probe = {k: v for k, v in active_port_probe.items() if k != "snapshot"}

        checks: list[dict[str, Any]] = []
        recommendations: list[dict[str, str]] = []

        # Check 1: Port 5055 responsiveness
        if primary_probe.get("reachable") and not primary_probe.get("authRejected"):
            checks.append({
                "id": "port_5055",
                "label": f"Port {primary_port}",
                "status": "pass",
                "detail": f"Répond en {primary_probe.get('latencyMs', 0):.0f} ms (HTTP {primary_probe.get('httpStatus')})",
                "hint": "Jeton local présent" if primary_probe.get("tokenPresent") else "Aucun fichier de jeton détecté",
            })
        elif primary_probe.get("authRejected"):
            checks.append({
                "id": "port_5055",
                "label": f"Port {primary_port}",
                "status": "fail",
                "detail": "Répond (HTTP 401) — jeton refusé",
                "hint": "Synchronisation de jeton requise",
            })
            recommendations.append({
                "severity": "error",
                "title": "Resynchroniser le jeton du bridge",
                "action": "Dans la ligne de commande AutoCAD, exécutez KJLBRIDGE pour régénérer le jeton local.",
            })
        elif instances:
            ports_str = ", ".join(str(i.get("port")) for i in instances)
            checks.append({
                "id": "port_5055",
                "label": f"Port {primary_port}",
                "status": "warn",
                "detail": f"Inactif, instance détectée sur : {ports_str}",
                "hint": "Port alternatif utilisé (multi-instances)",
            })
        else:
            checks.append({
                "id": "port_5055",
                "label": f"Port {primary_port}",
                "status": "fail",
                "detail": "Aucune réponse sur 127.0.0.1:5055",
                "hint": "AutoCAD arrêté ou plugin non chargé" if effective_windows else "Environnement hors Windows (AutoCAD absent)",
            })

        # Check 2: AutoCAD process
        if plugin_status["cadRunning"]:
            pid_label = f"PID {plugin_status['activePid']}" if plugin_status["activePid"] else "actif"
            checks.append({
                "id": "autocad_process",
                "label": "Processus AutoCAD",
                "status": "pass",
                "detail": f"Détecté ({pid_label})",
                "hint": plugin_status["autocadVersion"] or "Session en cours",
            })
        else:
            checks.append({
                "id": "autocad_process",
                "label": "Processus AutoCAD",
                "status": "warn" if not effective_windows else "fail",
                "detail": "acad.exe non détecté",
                "hint": "Lancez AutoCAD / Civil 3D" if effective_windows else "Exécution sous Windows requise",
            })
            if effective_windows:
                recommendations.append({
                    "severity": "info",
                    "title": "Démarrer AutoCAD",
                    "action": "Ouvrez AutoCAD ou Civil 3D avec un dessin actif, puis relancez ce diagnostic.",
                })

        # Check 3: .NET Plugin status
        if plugin_loaded:
            if plugin_status["cadState"] == "busy" or plugin_status["activeCommands"]:
                checks.append({
                    "id": "dotnet_plugin",
                    "label": "Plugin .NET",
                    "status": "warn",
                    "detail": f"Chargé — état : {plugin_status['cadState']}",
                    "hint": plugin_status["activeDocument"] or "Commande ou chargement en cours",
                })
                recommendations.append({
                    "severity": "warn",
                    "title": "AutoCAD est occupé",
                    "action": "Terminez la commande active dans AutoCAD (Échap) avant de lancer des opérations depuis l'application.",
                })
            elif not plugin_status["activeDocument"]:
                checks.append({
                    "id": "dotnet_plugin",
                    "label": "Plugin .NET",
                    "status": "warn",
                    "detail": "Chargé — aucun dessin actif",
                    "hint": f"Port {plugin_status['activePort']}",
                })
                recommendations.append({
                    "severity": "info",
                    "title": "Ouvrir un dessin DWG",
                    "action": "Ouvrez un fichier DWG dans AutoCAD pour activer l'extraction et la modification de blocs.",
                })
            else:
                checks.append({
                    "id": "dotnet_plugin",
                    "label": "Plugin .NET",
                    "status": "pass",
                    "detail": f"Prêt sur le port {plugin_status['activePort']}",
                    "hint": plugin_status["activeDocument"],
                })
        else:
            checks.append({
                "id": "dotnet_plugin",
                "label": "Plugin .NET",
                "status": "fail",
                "detail": "KJLProToolsBridge non détecté",
                "hint": "NETLOAD ou KJLBRIDGE requis" if effective_windows else "Bridge actif uniquement sous Windows",
            })
            if cad_running:
                recommendations.append({
                    "severity": "error",
                    "title": "Charger le plugin dans AutoCAD",
                    "action": "Si AutoCAD vient de démarrer, patientez quelques secondes. Sinon, exécutez NETLOAD puis KJLBRIDGE.",
                })

        # Check 4: Bundles & conflict detection
        conflict_bundles = [b for b in bundle_scan["bundles"] if b["status"] == "conflict"]
        warning_bundles = [b for b in bundle_scan["bundles"] if b["status"] == "warning"]
        if not bundle_scan["platformSupported"]:
            checks.append({
                "id": "bundles",
                "label": "Bundles AutoCAD",
                "status": "info",
                "detail": "Scan Windows non disponible ici",
                "hint": "Effectué automatiquement sous Windows",
            })
        elif conflict_bundles:
            names = ", ".join(b["folderName"] for b in conflict_bundles)
            checks.append({
                "id": "bundles",
                "label": "Bundles AutoCAD",
                "status": "fail",
                "detail": f"{len(conflict_bundles)} conflit(s) critique(s)",
                "hint": names,
            })
            recommendations.insert(0, {
                "severity": "error",
                "title": f"Déplacer le bundle en conflit ({names})",
                "action": (
                    "Fermez AutoCAD, déplacez ce dossier hors de %APPDATA%\\Autodesk\\ApplicationPlugins, "
                    "puis relancez AutoCAD pour éviter la boucle « Commande: *Annuler* »."
                ),
            })
        elif warning_bundles:
            checks.append({
                "id": "bundles",
                "label": "Bundles AutoCAD",
                "status": "warn",
                "detail": f"{len(warning_bundles)} avertissement(s) sur {bundle_scan['totalCount']} bundle(s)",
                "hint": ", ".join(b["folderName"] for b in warning_bundles[:2]),
            })
            recommendations.append({
                "severity": "warn",
                "title": "Vérifier les bundles signalés",
                "action": "Contrôlez les doublons KJLProTools ou les autres plugins KJL listés ci-dessous.",
            })
        elif bundle_scan["primaryCount"] == 0:
            checks.append({
                "id": "bundles",
                "label": "Bundles AutoCAD",
                "status": "warn",
                "detail": "Bundle KJLProTools introuvable",
                "hint": f"{bundle_scan['totalCount']} autre(s) bundle(s) trouvé(s)",
            })
            recommendations.append({
                "severity": "warn",
                "title": "Installer le bundle KJLProTools",
                "action": "Exécutez npm run deploy:plugin dans le terminal du projet puis redémarrez AutoCAD.",
            })
        else:
            checks.append({
                "id": "bundles",
                "label": "Bundles AutoCAD",
                "status": "pass",
                "detail": f"{bundle_scan['primaryCount']} bundle KJLProTools, aucun conflit",
                "hint": f"{bundle_scan['totalCount']} bundle(s) inspecté(s)",
            })

        # Determine overall health status
        if conflict_bundles or primary_probe.get("authRejected") or (cad_running and not plugin_loaded):
            overall_status = "error"
        elif any(c["status"] == "fail" for c in checks):
            overall_status = "error" if effective_windows else "warning"
        elif any(c["status"] == "warn" for c in checks):
            overall_status = "warning"
        else:
            overall_status = "healthy"

        return {
            "success": True,
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "platform": platform.system(),
            "overallStatus": overall_status,
            "checks": checks,
            "portProbe": clean_primary_probe,
            "activePortProbe": clean_active_probe if selected_port != primary_port else None,
            "instances": instances,
            "plugin": plugin_status,
            "bundleScan": bundle_scan,
            "recommendations": recommendations,
        }
