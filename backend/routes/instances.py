"""AutoCAD instance discovery, switching, and launcher endpoints."""
from __future__ import annotations

import hashlib
import os
import platform
import subprocess

from flask import jsonify, request

from backend.routes import instances_bp
from backend.helpers import api_error
from backend.services import cad_proxy
from backend.state import STATE_LOCK, WATCHDOG_STATE, _sync_watchdog_from_snapshot, cad_logger
from cad_plugin_client import (
    CADPluginError,
    call_cad_plugin,
    discover_running_cad_instances,
    fetch_plugin_state,
    get_active_plugin_port,
    set_active_plugin_url,
)


_ACAD_RELEASE_TO_YEAR = {
    "R20.0": 2015,
    "R20.1": 2016,
    "R21.0": 2017,
    "R22.0": 2018,
    "R23.0": 2019,
    "R23.1": 2020,
    "R24.0": 2021,
    "R24.1": 2022,
    "R24.2": 2023,
    "R24.3": 2024,
    "R25.0": 2025,
    "R25.1": 2026,
    "R26.0": 2027,
    "R26.1": 2028,
}


def _extract_year_from_text(*texts):
    import re
    for txt in texts:
        if not txt:
            continue
        m = re.search(r"\b(20[1-3]\d)\b", str(txt))
        if m:
            try:
                return int(m.group(1))
            except ValueError:
                pass
    return 0


def _read_pe_product_info(exe_path):
    """Best-effort PE version lookup via win32api without invoking external binaries."""
    info = {"fileVersion": "", "productName": ""}
    if platform.system() != "Windows":
        return info
    try:
        import win32api  # type: ignore

        fixed = win32api.GetFileVersionInfo(exe_path, "\\")
        if isinstance(fixed, dict):
            ms = fixed.get("FileVersionMS", 0)
            ls = fixed.get("FileVersionLS", 0)
            info["fileVersion"] = f"{(ms >> 16) & 0xFFFF}.{ms & 0xFFFF}.{(ls >> 16) & 0xFFFF}.{ls & 0xFFFF}"

        trans = win32api.GetFileVersionInfo(exe_path, "\\VarFileInfo\\Translation")
        if trans:
            lang, codepage = trans[0]
            sub = f"\\StringFileInfo\\{lang:04X}{codepage:04X}\\ProductName"
            pname = win32api.GetFileVersionInfo(exe_path, sub)
            if pname:
                info["productName"] = str(pname).strip()
    except Exception:
        pass
    return info


def _running_autocad_exes():
    """Returns a set of normalized lowercase paths of currently running acad.exe / acadlt.exe."""
    running = set()
    if platform.system() != "Windows":
        return running
    try:
        import psutil  # type: ignore

        for proc in psutil.process_iter(["name", "exe"]):
            pname = (proc.info.get("name") or "").lower()
            if pname in ("acad.exe", "acadlt.exe"):
                pexe = proc.info.get("exe") or ""
                if pexe:
                    running.add(os.path.normcase(os.path.abspath(pexe)))
    except Exception:
        pass
    return running


def discover_autocad_installations():
    """Detects real AutoCAD installations via Windows Registry and standard Autodesk folders."""
    if platform.system() != "Windows":
        return []

    found = {}  # norm_exe -> metadata dict
    running_exes = _running_autocad_exes()

    def register_candidate(install_dir, product_name="", release_key="", source="filesystem", exe_override=""):
        if not install_dir and not exe_override:
            return
        candidates = []
        if exe_override:
            candidates.append(exe_override)
        elif install_dir:
            for bin_name in ("acad.exe", "acadlt.exe"):
                candidates.append(os.path.join(install_dir, bin_name))

        for exe_path in candidates:
            if not exe_path or not os.path.isfile(exe_path):
                continue
            base_lower = os.path.basename(exe_path).lower()
            if base_lower not in ("acad.exe", "acadlt.exe"):
                continue

            abs_exe = os.path.abspath(exe_path)
            norm_exe = os.path.normcase(abs_exe)
            dir_path = os.path.dirname(abs_exe)
            folder_name = os.path.basename(dir_path)
            is_lt = base_lower == "acadlt.exe" or "lt" in folder_name.lower().split()

            rel_clean = str(release_key or "").strip()
            year = _extract_year_from_text(product_name, folder_name)
            if not year and rel_clean:
                for prefix, mapped_year in _ACAD_RELEASE_TO_YEAR.items():
                    if rel_clean.upper().startswith(prefix):
                        year = mapped_year
                        break

            pe_info = _read_pe_product_info(abs_exe)
            if not year:
                year = _extract_year_from_text(pe_info.get("productName"))

            display_name = str(product_name or "").strip()
            if not display_name or display_name.lower() in ("autocad", "autocad application"):
                if "autocad" in folder_name.lower() or "civil" in folder_name.lower():
                    display_name = folder_name
                elif year:
                    display_name = f"AutoCAD {'LT ' if is_lt else ''}{year}"
                else:
                    display_name = pe_info.get("productName") or "AutoCAD"

            entry_id = hashlib.sha256(norm_exe.encode("utf-8")).hexdigest()[:16]
            existing = found.get(norm_exe)
            if existing:
                if source == "registry" and existing["source"] != "registry":
                    existing["source"] = "registry"
                if display_name and len(display_name) > len(existing["name"]) and ("autocad" in display_name.lower() or "civil" in display_name.lower()):
                    existing["name"] = display_name
                if rel_clean and not existing["release"]:
                    existing["release"] = rel_clean
                if year and not existing["year"]:
                    existing["year"] = year
                continue

            found[norm_exe] = {
                "id": entry_id,
                "name": display_name,
                "version": pe_info.get("fileVersion") or rel_clean or (str(year) if year else ""),
                "release": rel_clean,
                "year": year,
                "exePath": abs_exe,
                "installDir": dir_path,
                "isLT": is_lt,
                "isRunning": norm_exe in running_exes,
                "source": source,
            }

    # 1. Windows Registry scan (HKLM Autodesk\AutoCAD & AutoCAD LT)
    try:
        import winreg  # type: ignore

        reg_roots = [
            r"SOFTWARE\Autodesk\AutoCAD",
            r"SOFTWARE\Autodesk\AutoCAD LT",
            r"SOFTWARE\Autodesk\AutoCAD Structural Detailing",
        ]
        wow_flags = [
            winreg.KEY_READ | getattr(winreg, "KEY_WOW64_64KEY", 0),
            winreg.KEY_READ | getattr(winreg, "KEY_WOW64_32KEY", 0),
        ]

        for reg_path in reg_roots:
            for access_flag in wow_flags:
                try:
                    base_key = winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, reg_path, 0, access_flag)
                except OSError:
                    continue
                try:
                    rel_count = winreg.QueryInfoKey(base_key)[0]
                    for i in range(rel_count):
                        rel_name = winreg.EnumKey(base_key, i)
                        try:
                            rel_key = winreg.OpenKey(base_key, rel_name, 0, access_flag)
                        except OSError:
                            continue
                        try:
                            try:
                                loc, _ = winreg.QueryValueEx(rel_key, "AcadLocation")
                                register_candidate(str(loc), "", rel_name, source="registry")
                            except OSError:
                                pass

                            prod_count = winreg.QueryInfoKey(rel_key)[0]
                            for j in range(prod_count):
                                prod_sub = winreg.EnumKey(rel_key, j)
                                try:
                                    prod_key = winreg.OpenKey(rel_key, prod_sub, 0, access_flag)
                                except OSError:
                                    continue
                                try:
                                    acad_loc = ""
                                    prod_name = ""
                                    rel_val = rel_name
                                    try:
                                        acad_loc = str(winreg.QueryValueEx(prod_key, "AcadLocation")[0] or "").strip()
                                    except OSError:
                                        pass
                                    try:
                                        prod_name = str(winreg.QueryValueEx(prod_key, "ProductName")[0] or "").strip()
                                    except OSError:
                                        pass
                                    try:
                                        rel_prop = str(winreg.QueryValueEx(prod_key, "Release")[0] or "").strip()
                                        if rel_prop:
                                            rel_val = rel_prop
                                    except OSError:
                                        pass
                                    if acad_loc:
                                        register_candidate(acad_loc, prod_name, rel_val, source="registry")
                                finally:
                                    winreg.CloseKey(prod_key)
                        finally:
                            winreg.CloseKey(rel_key)
                finally:
                    winreg.CloseKey(base_key)

        # App Paths fallback
        for exe_key_name in ("acad.exe", "acadlt.exe"):
            for access_flag in wow_flags:
                try:
                    ak = winreg.OpenKey(
                        winreg.HKEY_LOCAL_MACHINE,
                        rf"SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\{exe_key_name}",
                        0,
                        access_flag,
                    )
                except OSError:
                    continue
                try:
                    try:
                        val, _ = winreg.QueryValueEx(ak, "")
                        if val:
                            val = str(val).strip().strip('"')
                            register_candidate(os.path.dirname(val), "", "", source="registry", exe_override=val)
                    except OSError:
                        pass
                    try:
                        pval, _ = winreg.QueryValueEx(ak, "Path")
                        if pval:
                            for seg in str(pval).split(";"):
                                seg = seg.strip().strip('"')
                                if seg:
                                    register_candidate(seg, "", "", source="registry")
                    except OSError:
                        pass
                finally:
                    winreg.CloseKey(ak)
    except Exception:
        pass

    # 2. Standard Autodesk installation folders
    base_roots = []
    for env_var in ("ProgramFiles", "ProgramW6432", "ProgramFiles(x86)", "SystemDrive"):
        val = os.environ.get(env_var)
        if not val:
            continue
        if env_var == "SystemDrive" and not val.endswith("\\"):
            val = val + "\\"
        candidate_autodesk = os.path.join(val, "Autodesk")
        if os.path.isdir(candidate_autodesk) and candidate_autodesk not in base_roots:
            base_roots.append(candidate_autodesk)

    for root_dir in base_roots:
        try:
            for entry_name in os.listdir(root_dir):
                full_sub = os.path.join(root_dir, entry_name)
                if os.path.isdir(full_sub) and ("autocad" in entry_name.lower() or "civil" in entry_name.lower()):
                    register_candidate(full_sub, entry_name, "", source="filesystem")
        except OSError:
            continue

    items = list(found.values())
    items.sort(key=lambda x: (-int(x.get("year") or 0), bool(x.get("isLT")), str(x.get("name") or "").lower()))
    return items


def _focus_running_autocad_exe(target_exe_norm):
    """If an AutoCAD window belonging to target_exe_norm already exists, bring it to front maximized."""
    if platform.system() != "Windows":
        return False
    try:
        import psutil  # type: ignore
        import win32con  # type: ignore
        import win32gui  # type: ignore
        import win32process  # type: ignore

        target_pids = set()
        for proc in psutil.process_iter(["pid", "name", "exe"]):
            pname = (proc.info.get("name") or "").lower()
            pexe = proc.info.get("exe") or ""
            if pname in ("acad.exe", "acadlt.exe") and pexe:
                if os.path.normcase(os.path.abspath(pexe)) == target_exe_norm:
                    target_pids.add(proc.info["pid"])

        if not target_pids:
            return False

        matched_hwnds = []

        def _enum_cb(hwnd, _):
            if not win32gui.IsWindowVisible(hwnd):
                return True
            if win32gui.GetWindowTextLength(hwnd) == 0:
                return True
            _, pid = win32process.GetWindowThreadProcessId(hwnd)
            if pid in target_pids:
                title = win32gui.GetWindowText(hwnd) or ""
                lower_title = title.lower()
                if "autocad" in lower_title or "civil 3d" in lower_title or "civil" in lower_title:
                    matched_hwnds.append(hwnd)
            return True

        win32gui.EnumWindows(_enum_cb, None)
        if not matched_hwnds:
            return False

        hwnd = matched_hwnds[0]
        win32gui.ShowWindow(hwnd, win32con.SW_MAXIMIZE)
        try:
            win32gui.SetForegroundWindow(hwnd)
        except Exception:
            pass
        return True
    except Exception:
        return False


@instances_bp.route("/api/autocad_versions", methods=["GET", "POST"])
def api_autocad_versions():
    """Lists real AutoCAD installations detected on this Windows machine."""
    versions = discover_autocad_installations()
    return jsonify({
        "success": True,
        "platform": platform.system(),
        "versions": versions,
    })


@instances_bp.route("/api/cad_instances", methods=["GET", "POST"])
def api_cad_instances():
    """Discovers all running AutoCAD sessions whose KJLProToolsBridge HTTP server is responding."""
    instances = discover_running_cad_instances(timeout=0.4)
    active_port = get_active_plugin_port()
    with STATE_LOCK:
        WATCHDOG_STATE["cad_instances"] = instances
    return jsonify({
        "success": True,
        "active_plugin_port": active_port,
        "instances": instances,
    })


@instances_bp.route("/api/switch_cad_instance", methods=["POST"])
def api_switch_cad_instance():
    """Switches the active backend AutoCAD target by port, PID, or exePath, optionally opening a drawing and focusing AutoCAD."""
    req_data = request.json or {}
    raw_port = req_data.get("port")
    raw_pid = req_data.get("pid")
    raw_exe = str(req_data.get("exePath") or "").strip()
    target_file = str(req_data.get("file") or "").strip()
    should_focus = bool(req_data.get("focus", True))

    instances = discover_running_cad_instances(timeout=0.45)
    target = None

    if raw_port is not None:
        try:
            want_port = int(raw_port)
            target = next((inst for inst in instances if int(inst.get("port") or 0) == want_port), None)
        except Exception:
            target = None

    if target is None and raw_pid is not None:
        try:
            want_pid = int(raw_pid)
            target = next((inst for inst in instances if int(inst.get("pid") or 0) == want_pid), None)
        except Exception:
            target = None

    if target is None and raw_exe:
        norm_want = os.path.normcase(os.path.abspath(raw_exe))
        target = next(
            (
                inst
                for inst in instances
                if inst.get("exe_path") and os.path.normcase(os.path.abspath(inst["exe_path"])) == norm_want
            ),
            None,
        )

    if target is None:
        return api_error(
            "Session AutoCAD cible introuvable sur le bridge local. VÃ©rifiez que le plugin est chargÃ© sur cette instance.",
            404,
        )

    set_active_plugin_url(target["port"])

    activation_result = None
    if target_file:
        try:
            activation_result = call_cad_plugin(
                "cad/activate_document",
                {"file": target_file},
                base_url=target["url"],
            )
        except CADPluginError as err:
            return api_error(f"Activation du dessin impossible : {err}", err.status_code)

    if should_focus:
        focused = False
        try:
            call_cad_plugin("cad/focus_window", {"maximize": False}, timeout=3.0, base_url=target["url"])
            focused = True
        except Exception:
            focused = False
        if not focused and target.get("exe_path"):
            _focus_running_autocad_exe(os.path.normcase(os.path.abspath(target["exe_path"])))

    try:
        instances = discover_running_cad_instances(timeout=0.4)
        snap = fetch_plugin_state(timeout=2.0, base_url=target["url"])
        _sync_watchdog_from_snapshot(snap, instances=instances)
        updated_target = next((inst for inst in instances if inst["port"] == target["port"]), target)
    except Exception:
        updated_target = target

    with STATE_LOCK:
        watchdog_copy = dict(WATCHDOG_STATE)

    cad_logger.info(
        "BRIDGE",
        f"Basculement vers {updated_target.get('label', 'AutoCAD')} (port {updated_target.get('port')}, PID {updated_target.get('pid')})",
    )
    return jsonify({
        "success": True,
        "instance": updated_target,
        "activation": activation_result,
        "watchdog": watchdog_copy,
    })


@instances_bp.route("/api/launch_autocad", methods=["POST"])
def api_launch_autocad():
    """Launches (or switches/activates) an allowlisted AutoCAD version installed on this workstation."""
    if platform.system() != "Windows":
        return api_error("Le lancement d'AutoCAD n'est disponible que sous Windows.", 400)

    req_data = request.json or {}
    version_id = str(req_data.get("versionId") or req_data.get("id") or "").strip()
    if not version_id:
        return api_error("Identifiant de version AutoCAD manquant.", 400)

    installed = discover_autocad_installations()
    target = next((item for item in installed if item["id"] == version_id), None)
    if not target:
        return api_error("Version AutoCAD sÃ©lectionnÃ©e introuvable ou non autorisÃ©e.", 404)

    exe_path = target["exePath"]
    norm_exe = os.path.normcase(os.path.abspath(exe_path))

    base_name = os.path.basename(exe_path).lower()
    if base_name not in ("acad.exe", "acadlt.exe"):
        return api_error("Chemin exÃ©cutable AutoCAD non autorisÃ©.", 403)
    if not os.path.isfile(exe_path):
        return api_error("ExÃ©cutable AutoCAD introuvable.", 404)

    instances = discover_running_cad_instances(timeout=0.4)
    matched_bridge = next(
        (
            inst
            for inst in instances
            if inst.get("exe_path") and os.path.normcase(os.path.abspath(inst["exe_path"])) == norm_exe
        ),
        None,
    )

    if matched_bridge:
        set_active_plugin_url(matched_bridge["port"])
        try:
            call_cad_plugin("cad/focus_window", {"maximize": False}, timeout=3.0, base_url=matched_bridge["url"])
        except Exception:
            _focus_running_autocad_exe(norm_exe)
        try:
            snap = fetch_plugin_state(timeout=2.0, base_url=matched_bridge["url"])
            instances = discover_running_cad_instances(timeout=0.4)
            _sync_watchdog_from_snapshot(snap, instances=instances)
        except Exception:
            pass
        cad_logger.info("LAUNCHER", f"Basculement vers session active : {target['name']} (port {matched_bridge['port']})")
        return jsonify({
            "success": True,
            "action": "focused",
            "bridgeConnected": True,
            "switchedInstance": matched_bridge,
            "version": target,
        })

    if _focus_running_autocad_exe(norm_exe):
        cad_logger.info("LAUNCHER", f"AutoCAD dÃ©jÃ  ouvert mis au premier plan (bridge non dÃ©tectÃ©) : {target['name']}")
        return jsonify({
            "success": True,
            "action": "focused",
            "bridgeConnected": False,
            "version": target,
        })

    try:
        creation_flags = getattr(subprocess, "DETACHED_PROCESS", 0) | getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0)
        proc = subprocess.Popen(
            [exe_path],
            cwd=target["installDir"],
            close_fds=True,
            creationflags=creation_flags,
        )
        cad_logger.success("LAUNCHER", f"Lancement de {target['name']} (PID {proc.pid}) : {exe_path}")
        return jsonify({
            "success": True,
            "action": "launched",
            "pid": proc.pid,
            "version": target,
        })
    except Exception as err:
        cad_logger.error("LAUNCHER", f"Impossible de lancer {target['name']} : {err}")
        return api_error(f"Impossible de dÃ©marrer {target['name']} : {err}", 500)


