"""KJL Pro Tools backend package."""
from __future__ import annotations

import os

from flask import Flask
from flask_cors import CORS

from backend.state import BASE_DIR


def create_app() -> Flask:
    """Application factory for the KJL Pro Tools Flask backend."""
    app = Flask(__name__, static_folder=None)

    # CORS: only allow the local frontend dev server / production build origins.
    allowed_origins = [
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ]
    CORS(app, origins=allowed_origins, supports_credentials=True)

    # Register all blueprints
    from backend.routes import register_blueprints
    register_blueprints(app)

    return app
