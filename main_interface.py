import eel
import os
import sys
import random
import datetime
import hashlib
import math

# --- CONFIGURATION DES FONCTIONS EXPOSÉES ---

LIBRARY_DATABASE = [
    {
        "id": "1", "name": "BUREAU_120x80", "path": "MOB/BUREAU_A.dwg", "hash": "geom_hash_a1", "version": "1.2", 
        "tags": ["mobilier", "bureau"], "usage_count": 45, "isFavorite": True,
        "attributes": {"Fournisseur": "IKEA", "Serie": "Malm"},
        "states": ["Standard", "Avec Tiroirs"]
    },
    {
        "id": "2", "name": "CHAISE_ERG_01", "path": "MOB/CHAISE_A.dwg", "hash": "geom_hash_b2", "version": "1.0", 
        "tags": ["mobilier", "assise"], "usage_count": 120, "isFavorite": False,
        "attributes": {"Fournisseur": "Steelcase"},
        "states": ["Haut", "Bas"]
    }
]

@eel.expose
def get_library_assets():
    return LIBRARY_DATABASE

@eel.expose
def get_frequent_assets(): return []
@eel.expose
def get_collections(): return {"Standard KJL": ["1", "2"]}
@eel.expose
def get_insertion_history(): return []

@eel.expose
def select_polyline():
    return [
      {"id": 1, "x": 0, "y": 0, "z": 0, "dist": 0},
      {"id": 2, "x": 100, "y": 0, "z": 0, "dist": 100},
      {"id": 3, "x": 100, "y": 100, "z": 0, "dist": 200}
    ]

@eel.expose
def check_polyline_modified():
    return random.random() < 0.02

@eel.expose
def get_asset_geometry(asset_id):
    # Géométrie de test simple (cube)
    size = 30
    return {
        "points": [
            {"x": -size, "y": -size, "z": 0}, {"x": size, "y": -size, "z": 0},
            {"x": size, "y": size, "z": 0}, {"x": -size, "y": size, "z": 0},
            {"x": -size, "y": -size, "z": size}, {"x": size, "y": -size, "z": size},
            {"x": size, "y": size, "z": size}, {"x": -size, "y": size, "z": size},
        ],
        "edges": [
            [0,1], [1,2], [2,3], [3,0],
            [4,5], [5,6], [6,7], [7,4],
            [0,4], [1,5], [2,6], [3,7]
        ],
        "states": ["Standard", "Option B"]
    }

# --- LANCEMENT ---

def start_app():
    # Initialise le dossier courant comme racine des fichiers web
    directory = os.path.dirname(os.path.abspath(__file__))
    eel.init(directory)
    
    print(f"--- KJL PRO TOOLS ENGINE ---")
    print(f"Racine du projet : {directory}")
    print(f"Serveur démarré sur http://localhost:8000")
    
    # Tentative de lancement
    try:
        # mode=None utilise le navigateur par défaut du système (plus fiable que de forcer chrome)
        eel.start('index.html', mode='chrome', size=(1600, 1000), port=8000)
    except Exception as e:
        print(f"Erreur lors du lancement de Chrome : {e}")
        print("Tentative avec le navigateur par défaut...")
        eel.start('index.html', mode='default', size=(1600, 1000))

if __name__ == '__main__':
    start_app()
