"""Static file serving for the React SPA."""
from __future__ import annotations

import os

from flask import send_from_directory

from backend.routes import static_bp
from backend.helpers import api_error
from backend.state import BASE_DIR


@static_bp.route('/', defaults={'path': ''})
@static_bp.route('/<path:path>', methods=['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'])
def serve_react_app(path):
    """Serve compiled React SPA static assets or index.html for router deep paths."""
    if path == 'api' or path.startswith('api/'):
        return api_error(f"Endpoint API inconnu : /{path}", 404)
    dist_dir = os.path.join(BASE_DIR, "dist")
    if os.path.exists(dist_dir):
        if path != "" and os.path.exists(os.path.join(dist_dir, path)):
            return send_from_directory(dist_dir, path)
        else:
            return send_from_directory(dist_dir, "index.html")
    return api_error("Application non compilÃ©e. ExÃ©cutez 'npm run build' d'abord.", 503)
