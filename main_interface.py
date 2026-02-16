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
        "attributes": {"Fournisseur": "IKEA", "Serie": "Malm", "Materiau": "Bois"}
    },
    {
        "id": "2", "name": "CHAISE_ERG_01", "path": "MOB/CHAISE_A.dwg", "hash": "geom_hash_b2", "version": "1.0", 
        "tags": ["mobilier", "assise", "chaise"], "usage_count": 120, "isFavorite": False,
        "mapping_layer": "MOB_MOBILIER",
        "attributes": {"Fournisseur": "Steelcase", "Type": "Task", "Couleur": "Noir"}
    },
    {
        "id": "3", "name": "BUREAU_PRO_NEW", "path": "MOB/BUREAU_TEMP.dwg", "hash": "geom_hash_a1", "version": "1.1", 
        "tags": ["mobilier", "bureau"], "usage_count": 5, "isFavorite": False,
        "mapping_layer": "MOB_MOBILIER",
        "attributes": {"Fournisseur": "IKEA", "Note": "Copie de travail"}
    },
    {
        "id": "4", "name": "LAMPE_ARCHI", "path": "ELEC/LAMPE_L.dwg", "hash": "geom_hash_c3", "version": "2.1", 
        "tags": ["elec", "luminaire", "bureau"], "usage_count": 32, "isFavorite": True,
        "mapping_layer": "ELE_EQUIPEMENT",
        "attributes": {"Puissance": "15W", "Culot": "E27"}
    },
    {
        "id": "5", "name": "MOB_TABLE_REUNION", "path": "MOB/TABLE_R.dwg", "hash": "geom_hash_d4", "version": "1.0", 
        "tags": ["mobilier", "reunion", "table"], "usage_count": 12, "isFavorite": False,
        "mapping_layer": "MOB_MOBILIER",
        "attributes": {"Capacite": "8 pers", "Fournisseur": "IKEA"}
    },
]

DRAWING_BLOCK_VERSIONS = {
    "BUREAU_120x80": "1.0",
    "CHAISE_ERG_01": "1.0",
    "LAMPE_ARCHI": "2.0"
}

INSERTION_HISTORY = []
COLLECTIONS = {"Standard KJL": ["1", "2", "4"]}

@eel.expose
def get_library_assets():
    for asset in LIBRARY_DATABASE:
        asset["updateAvailable"] = False
        if asset["name"] in DRAWING_BLOCK_VERSIONS:
            if asset["version"] > DRAWING_BLOCK_VERSIONS[asset["name"]]:
                asset["updateAvailable"] = True
    return LIBRARY_DATABASE

@eel.expose
def get_frequent_assets():
    return sorted(LIBRARY_DATABASE, key=lambda x: x["usage_count"], reverse=True)[:4]

@eel.expose
def get_contextual_suggestions(last_asset_id):
    last_asset = next((a for a in LIBRARY_DATABASE if a["id"] == last_asset_id), None)
    if not last_asset: return []
    suggestions = []
    for asset in LIBRARY_DATABASE:
        if asset["id"] == last_asset_id: continue
        common = set(asset["tags"]) & set(last_asset["tags"])
        if common:
            suggestions.append(asset)
    return suggestions[:3]

@eel.expose
def log_insertion(asset_name, user="User_A"):
    for asset in LIBRARY_DATABASE:
        if asset["name"] == asset_name:
            asset["usage_count"] += 1
            break
    new_entry = {
        "id": hashlib.md5(str(datetime.datetime.now()).encode()).hexdigest()[:8],
        "assetName": asset_name,
        "user": user,
        "timestamp": datetime.datetime.now().strftime("%H:%M:%S"),
        "date": datetime.datetime.now().strftime("%Y-%m-%d")
    }
    INSERTION_HISTORY.insert(0, new_entry)
    return {"success": True, "history": INSERTION_HISTORY[:10]}

@eel.expose
def toggle_favorite(asset_id):
    for asset in LIBRARY_DATABASE:
        if asset["id"] == asset_id:
            asset["isFavorite"] = not asset["isFavorite"]
            return asset["isFavorite"]
    return False

@eel.expose
def get_collections():
    return COLLECTIONS

@eel.expose
def create_collection(name):
    if name and name not in COLLECTIONS:
        COLLECTIONS[name] = []
        return {"success": True, "collections": COLLECTIONS}
    return {"success": False, "error": "Nom invalide ou déjà existant"}

@eel.expose
def add_to_collection(coll_name, asset_id):
    if coll_name in COLLECTIONS:
        if asset_id not in COLLECTIONS[coll_name]:
            COLLECTIONS[coll_name].append(asset_id)
            return {"success": True, "collections": COLLECTIONS}
    return {"success": False}

@eel.expose
def analyze_library_duplicates():
    seen_hashes = {}
    duplicates = []
    for item in LIBRARY_DATABASE:
        h = item["hash"]
        if h in seen_hashes:
            duplicates.append(item["id"])
            if seen_hashes[h] not in duplicates:
                duplicates.append(seen_hashes[h])
        else:
            seen_hashes[h] = item["id"]
    return duplicates

@eel.expose
def get_insertion_history():
    return INSERTION_HISTORY

@eel.expose
def check_polyline_modified(current_hash):
    # Simulation: 10% de chance que la polyligne soit "modifiée" à chaque appel
    # Dans un vrai usage, le backend Python interrogerait l'API AutoCAD via COM/Interop
    is_modified = random.random() < 0.05 
    return is_modified