import eel
import os
import sys
import re
import json
import datetime
import hashlib
import random

# Cache local pour simuler la détection de changement de forme
LAST_POLYLINE_HASH = None

# Simulation d'une base de données de bibliothèque intelligente
LIBRARY_DATABASE = [
    {
        "id": "1", "name": "BUREAU_120x80", "path": "MOB/BUREAU_A.dwg", "hash": "geom_hash_a1", "version": "1.2", 
        "tags": ["mobilier", "bureau", "travail"], "usage_count": 45, "isFavorite": True,
        "mapping_layer": "MOB_MOBILIER",
        "attributes": {"Fournisseur": "IKEA", "Serie": "Malm", "Materiau": "Bois"},
        "states": ["Standard", "Avec Tiroirs", "Version Pro"]
    },
    {
        "id": "2", "name": "CHAISE_ERG_01", "path": "MOB/CHAISE_A.dwg", "hash": "geom_hash_b2", "version": "1.0", 
        "tags": ["mobilier", "assise", "chaise"], "usage_count": 120, "isFavorite": False,
        "mapping_layer": "MOB_MOBILIER",
        "attributes": {"Fournisseur": "Steelcase", "Type": "Task", "Couleur": "Noir"},
        "states": ["Haut", "Bas", "Incliné"]
    },
]

INSERTION_HISTORY = []
COLLECTIONS = {"Standard KJL": ["1", "2"]}

@eel.expose
def get_library_assets():
    return LIBRARY_DATABASE

@eel.expose
def log_insertion(asset_name, user="User_A"):
    new_entry = {
        "id": hashlib.md5(str(datetime.datetime.now()).encode()).hexdigest()[:8],
        "assetName": asset_name, "user": user,
        "timestamp": datetime.datetime.now().strftime("%H:%M:%S")
    }
    INSERTION_HISTORY.insert(0, new_entry)
    return {"success": True}

@eel.expose
def check_polyline_modified(current_hash):
    return random.random() < 0.05 

@eel.expose
def insert_entities_with_handles(type, config):
    count = len(config.get('coords', []))
    handles = [f"H_{type.upper()}_{random.randint(1000, 9999)}_{i}" for i in range(count)]
    return {"success": True, "handles": handles}

@eel.expose
def update_entities_live(handles, params):
    print(f"DEBUG: Mise à jour Live de {len(handles)} entités avec params: {params}")
    return {"success": True}

@eel.expose
def get_styles(type):
    return ["Standard", "KJL_STYLE_01", "KJL_ANNOTATIVE"]

@eel.expose
def select_polyline():
    return [
      {"id": 1, "x": 0, "y": 0, "z": 0, "dist": 0},
      {"id": 2, "x": 100, "y": 0, "z": 0, "dist": 100},
      {"id": 3, "x": 100, "y": 100, "z": 0, "dist": 200}
    ]

@eel.expose
def get_asset_geometry(asset_id):
    # Simule des points 3D pour un wireframe (cube ou forme complexe)
    # Dans un vrai cas, on extrairait les entités du DWG via AutoCAD API
    points = []
    # Création d'un "cube" par défaut pour la démo
    size = 40
    points = [
        {"x": -size, "y": -size, "z": -size}, {"x": size, "y": -size, "z": -size},
        {"x": size, "y": size, "z": -size}, {"x": -size, "y": size, "z": -size},
        {"x": -size, "y": -size, "z": size}, {"x": size, "y": -size, "z": size},
        {"x": size, "y": size, "z": size}, {"x": -size, "y": size, "z": size},
    ]
    edges = [
        [0,1], [1,2], [2,3], [3,0], # Bottom
        [4,5], [5,6], [6,7], [7,4], # Top
        [0,4], [1,5], [2,6], [3,7]  # Verticals
    ]
    
    asset = next((a for a in LIBRARY_DATABASE if a["id"] == asset_id), None)
    states = asset.get("states", ["Standard"]) if asset else ["Standard"]
    
    return {"points": points, "edges": edges, "states": states}
