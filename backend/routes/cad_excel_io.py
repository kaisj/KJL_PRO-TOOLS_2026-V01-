"""Excel/CSV import and full drawing export routes."""
from __future__ import annotations

from flask import jsonify, request, send_file

from backend.cad_services.errors import ServiceError
from backend.cad_services.excel_io import ExcelFullExportService, ExcelImportService
from backend.helpers import api_error
from backend.routes import cad_bp
from cad_plugin_client import CADPluginError

_import_service = ExcelImportService()
_export_service = ExcelFullExportService()


@cad_bp.route("/api/import_excel", methods=["POST"])
def api_import_excel():
    """Importe des données depuis Excel/CSV ou JSON vers AutoCAD."""
    try:
        json_body = request.get_json(silent=True)
        uploaded_file = request.files.get("file") if request.files else None
        if isinstance(json_body, dict):
            raw_data = json_body.get("data", json_body)
        else:
            raw_data = request.form.get("data")
        return jsonify(_import_service.import_payload(raw_data, uploaded_file))
    except CADPluginError as err:
        return api_error(str(err), err.status_code)
    except ServiceError as err:
        return api_error(str(err), err.status_code)
    except Exception as err:
        return api_error(f"Erreur d'import Excel : {str(err)}", 500)


@cad_bp.route("/api/sync_excel_entities", methods=["POST"])
def api_sync_excel_entities():
    """Met à jour en direct (Live Update) les blocs, textes et points implantés depuis Excel/CSV."""
    return jsonify(_import_service.sync_excel_entities(request.json or {}))


@cad_bp.route("/api/delete_handles", methods=["POST"])
def api_delete_handles():
    """Supprime uniquement les entités AutoCAD ciblées par leurs handles (Excel/CSV)."""
    return jsonify(_import_service.delete_handles(request.json or {}))


@cad_bp.route("/api/transform_handles", methods=["POST"])
def api_transform_handles():
    """Transforme des entités AutoCAD (copy/move/mirror/erase/rotate/scale) via handles."""
    return jsonify(_import_service.transform_handles(request.json or {}))


@cad_bp.route("/api/export_excel", methods=["POST"])
def api_export_excel():
    """Exporte des données AutoCAD vers Excel (.xlsx) ou CSV avec coordonnées X, Y, Z complètes."""
    try:
        req_data = request.get_json(silent=True) or {}
        artifact = _export_service.export_excel(req_data)
    except CADPluginError as err:
        return api_error(str(err), err.status_code)
    except ServiceError as err:
        return api_error(str(err), err.status_code)
    except Exception as err:
        return api_error(f"Erreur d'export Excel : {str(err)}", 500)
    return send_file(
        artifact.stream,
        mimetype=artifact.mimetype,
        as_attachment=True,
        download_name=artifact.filename,
    )
