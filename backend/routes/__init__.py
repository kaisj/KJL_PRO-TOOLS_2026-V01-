"""Flask blueprints for the KJL Pro Tools backend API."""
from __future__ import annotations

from flask import Blueprint

health_bp = Blueprint("health", __name__)
library_bp = Blueprint("library", __name__)
cad_bp = Blueprint("cad", __name__)
workspace_bp = Blueprint("workspace", __name__)
instances_bp = Blueprint("instances", __name__)
static_bp = Blueprint("static", __name__)
backup_bp = Blueprint("backup", __name__)


def register_blueprints(app):
    """Register all blueprints with the Flask app."""
    from backend.routes import health, library, cad, workspace, instances, static, backup
    app.register_blueprint(health_bp)
    app.register_blueprint(library_bp)
    app.register_blueprint(cad_bp)
    app.register_blueprint(workspace_bp)
    app.register_blueprint(instances_bp)
    app.register_blueprint(static_bp)
    app.register_blueprint(backup_bp)
