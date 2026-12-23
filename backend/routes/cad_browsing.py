"""Local file/folder browsing and native picker routes."""
from __future__ import annotations

import os
import subprocess
import sys

from flask import jsonify, request

from backend.cad_services import FileBrowserService, ServiceError
from backend.helpers import _pick_folder_native, api_error
from backend.routes import cad_bp

_browser = FileBrowserService()


@cad_bp.route("/api/browse_files", methods=["POST"])
def api_browse_files():
    req_data = request.json or {}
    try:
        result = _browser.browse(req_data.get("path") or "")
    except ServiceError as err:
        return api_error(str(err), err.status_code)
    return jsonify({"success": True, **result})


@cad_bp.route("/api/pick_file", methods=["POST"])
def api_pick_file():
    req_data = request.json or {}
    initial_dir = str(req_data.get("initialDir") or "")
    title = str(req_data.get("title") or "Choisir un fichier")
    file_types = req_data.get("fileTypes") or ["dwg", "dxf", "json", "csv", "txt", "pdf"]

    if sys.platform == "win32":
        try:
            import win32com.client
            shell = win32com.client.Dispatch("Shell.Application")
            file_types_str = ";".join(f"*.{ft}" for ft in file_types)
            folder = shell.BrowseForFolder(0, title, 0x40 | 0x1, initial_dir or "")
            if folder:
                return jsonify({"success": True, "cancelled": False, "path": folder.Self.Path})
        except Exception:
            pass
        try:
            import tkinter as tk
            from tkinter import filedialog
            root = tk.Tk()
            root.withdraw()
            root.attributes("-topmost", True)
            path = filedialog.askopenfilename(
                title=title,
                initialdir=initial_dir or None,
                filetypes=[("Fichiers supportés", " ".join(f"*.{ft}" for ft in file_types)), ("Tous les fichiers", "*.*")],
            )
            root.destroy()
            if path:
                return jsonify({"success": True, "cancelled": False, "path": path})
        except Exception:
            pass
        return jsonify({"success": True, "cancelled": True, "path": None})
    elif sys.platform == "darwin":
        try:
            script = f'osascript -e \'POSIX path of (choose file with prompt "{title}")\''
            result = subprocess.run(["osascript", "-e", script], capture_output=True, text=True, timeout=120)
            if result.returncode == 0 and result.stdout.strip():
                return jsonify({"success": True, "cancelled": False, "path": result.stdout.strip().rstrip("/")})
        except Exception:
            pass
        return jsonify({"success": True, "cancelled": True, "path": None})
    else:
        try:
            result = subprocess.run(["zenity", "--file-selection", f"--title={title}", f"--filename={initial_dir}"], capture_output=True, text=True, timeout=120)
            if result.returncode == 0 and result.stdout.strip():
                return jsonify({"success": True, "cancelled": False, "path": result.stdout.strip()})
        except Exception:
            pass
        return jsonify({"success": True, "cancelled": True, "path": None})


@cad_bp.route("/api/pick_folder", methods=["POST"])
def api_pick_folder():
    req_data = request.json or {}
    initial_dir = str(req_data.get("initialDir") or "")
    title = str(req_data.get("title") or "Choisir un dossier")
    path = _pick_folder_native(initial_dir=initial_dir, title=title)
    if not path:
        return jsonify({"success": True, "cancelled": True, "path": None})
    return jsonify({"success": True, "cancelled": False, "path": os.path.abspath(path)})


@cad_bp.route("/api/pick_save_path", methods=["POST"])
def api_pick_save_path():
    req_data = request.json or {}
    default_name = str(req_data.get("defaultName") or "export.xlsx")
    initial_dir = str(req_data.get("initialDir") or "")
    title = str(req_data.get("title") or "Enregistrer sous...")

    if sys.platform == "win32":
        try:
            import win32con
            import win32gui
            flags = (
                win32con.OFN_EXPLORER
                | win32con.OFN_OVERWRITEPROMPT
                | win32con.OFN_PATHMUSTEXIST
                | win32con.OFN_HIDEREADONLY
                | win32con.OFN_NOCHANGEDIR
            )
            try:
                chosen, _custom_filter, _flags = win32gui.GetSaveFileNameW(
                    InitialDir=initial_dir,
                    Flags=flags,
                    File=default_name,
                    DefExt="xlsx",
                    Title=title,
                    Filter="Classeur Excel (*.xlsx)\0*.xlsx\0",
                    FilterIndex=1,
                )
            except Exception as err:
                args = getattr(err, "args", ())
                if len(args) >= 2 and args[0] == 0 and args[1] == "GetSaveFileNameW":
                    return jsonify({"success": True, "cancelled": True, "path": None})
                raise
        except Exception as err:
            return api_error(f"Boîte d'enregistrement indisponible : {err}")

        if not chosen:
            return jsonify({"success": True, "cancelled": True, "path": None})
        chosen = str(chosen)
        if not chosen.lower().endswith(".xlsx"):
            chosen += ".xlsx"
        return jsonify({"success": True, "cancelled": False, "path": os.path.abspath(chosen)})
    elif sys.platform == "darwin":
        try:
            script = f'osascript -e \'POSIX path of (choose file name with prompt "{title}" default name "{default_name}")\''
            result = subprocess.run(["osascript", "-e", script], capture_output=True, text=True, timeout=120)
            if result.returncode == 0 and result.stdout.strip():
                return jsonify({"success": True, "cancelled": False, "path": result.stdout.strip().rstrip("/")})
        except Exception:
            pass
        return jsonify({"success": True, "cancelled": True, "path": None})
    else:
        try:
            result = subprocess.run(["zenity", "--file-selection", "--save", f"--title={title}", f"--filename={initial_dir}/{default_name}"], capture_output=True, text=True, timeout=120)
            if result.returncode == 0 and result.stdout.strip():
                return jsonify({"success": True, "cancelled": False, "path": result.stdout.strip()})
        except Exception:
            pass
        return jsonify({"success": True, "cancelled": True, "path": None})


@cad_bp.route("/api/pick_cad_file", methods=["POST"])
def api_pick_cad_file():
    """Opens a native file picker for CAD files."""
    req_data = request.get_json(silent=True) or {}
    initial_dir = str(req_data.get("initialDir") or req_data.get("initialPath") or "")
    title = str(req_data.get("title") or "Choisir un fichier CAD")

    if sys.platform == "win32":
        try:
            import win32con
            import win32gui
            flags = (
                win32con.OFN_EXPLORER
                | win32con.OFN_FILEMUSTEXIST
                | win32con.OFN_PATHMUSTEXIST
                | win32con.OFN_NOCHANGEDIR
            )
            try:
                chosen, _custom_filter, _flags = win32gui.GetOpenFileNameW(
                    InitialDir=initial_dir,
                    Flags=flags,
                    DefExt="dwg",
                    Title=title,
                    Filter="Fichiers CAD (*.dwg;*.dxf)\0*.dwg;*.dxf\0",
                    FilterIndex=1,
                )
            except Exception as err:
                args = getattr(err, "args", ())
                if len(args) >= 2 and args[0] == 0 and args[1] == "GetOpenFileNameW":
                    return jsonify({"success": True, "cancelled": True, "path": None})
                raise
        except Exception as err:
            return api_error(f"Boîte de sélection indisponible : {err}")

        if not chosen:
            return jsonify({"success": True, "cancelled": True, "path": None})
        return jsonify({"success": True, "cancelled": False, "path": os.path.abspath(str(chosen))})
    else:
        # Fallback to tkinter for non-Windows
        try:
            import tkinter as tk
            from tkinter import filedialog
            root = tk.Tk()
            root.withdraw()
            root.attributes("-topmost", True)
            path = filedialog.askopenfilename(
                title=title,
                initialdir=initial_dir or None,
                filetypes=[("Fichiers CAD", "*.dwg *.dxf"), ("Tous les fichiers", "*.*")],
            )
            root.destroy()
            if path:
                return jsonify({"success": True, "cancelled": False, "path": path})
        except Exception:
            pass
        return jsonify({"success": True, "cancelled": True, "path": None})


@cad_bp.route("/api/pick_local_folder", methods=["POST"])
def api_pick_local_folder():
    """Opens a native folder picker."""
    req_data = request.get_json(silent=True) or {}
    initial_dir = str(req_data.get("initialDir") or req_data.get("initialPath") or "")
    title = str(req_data.get("title") or "Choisir un dossier")
    path = _pick_folder_native(initial_dir=initial_dir, title=title)
    if not path:
        return jsonify({"success": True, "cancelled": True, "path": None})
    return jsonify({"success": True, "cancelled": False, "path": os.path.abspath(path)})


def _browse_quick_places() -> list[dict[str, str]]:
    return _browser.quick_places()


def _browse_drives() -> list[dict[str, str]]:
    return _browser.drives()


@cad_bp.route("/api/browse_fs", methods=["POST"])
def api_browse_fs():
    """Browses the filesystem."""
    req_data = request.get_json(silent=True) or {}
    path = str(req_data.get("path") or request.args.get("path") or "").strip()
    include_files = bool(
        req_data.get("includeFiles")
        or req_data.get("include_files")
        or request.args.get("includeFiles")
    )
    try:
        result = _browser.browse_filesystem(path, include_files=include_files)
    except ServiceError as err:
        return api_error(str(err), err.status_code)
    return jsonify({"success": True, **result})


@cad_bp.route("/api/browse_local_folder", methods=["POST"])
def api_browse_local_folder():
    """Browses a local folder for library content."""
    req_data = request.json or {}
    try:
        result = _browser.browse_library_folder(req_data.get("path") or "")
    except ServiceError as err:
        return api_error(str(err), err.status_code)
    return jsonify({"success": True, **result})
