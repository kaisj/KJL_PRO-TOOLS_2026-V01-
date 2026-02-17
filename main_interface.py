import eel
import os
import sys
import random
import datetime
import hashlib
import math
import socket

# --- UTILITAIRES RÉSEAU ---

def is_port_in_use(port):
    """Vérifie si un port est actuellement utilisé sur localhost."""
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        return s.connect_ex(('localhost', port)) == 0

def find_available_port(start_port=8000, max_attempts=100):
    """Cherche le premier port disponible à partir du port de départ."""
    port = start_port
    while port < start_port + max_attempts:
        if not is_port_in_use(port):
            return port
        print(f"Port {port} occupé, tentative sur le port {port + 1}...")
        port += 1
    return start_port # Fallback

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
    # Détection du port
    port = find_available_port(8000)
    
    # Initialise le dossier courant comme racine des fichiers web
    directory = os.path.dirname(os.path.abspath(__file__))
    eel.init(directory)
    
    print(f"\n" + "="*40)
    print(f" KJL PRO TOOLS ENGINE - SESSION ACTIVE")
    print(f"="*40)
    print(f" Racine du projet : {directory}")
    print(f" Interface Web    : http://localhost:{port}")
    print(f"="*40 + "\n")
    
    try:
        # On tente de lancer en mode chrome
        eel.start('index.html', mode='chrome', size=(1600, 1000), port=port)
    except Exception as e:
        print(f"Note: Mode Chrome non disponible ou erreur : {e}")
        print("Ouverture avec le navigateur par défaut...")
        # Fallback sur le navigateur par défaut
        eel.start('index.html', mode='default', size=(1600, 1000), port=port)

if __name__ == '__main__':
    start_app()
