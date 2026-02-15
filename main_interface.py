
import eel
import os
import sys
import re
import json
import datetime

# Simulation d'une base de données de bibliothèque enrichie
LIBRARY_DATABASE = [
    {"id": "1", "name": "BUREAU_120x80", "path": "MOB/BUREAU_A.dwg", "hash": "geom_hash_a1", "attributes": {"Fournisseur": "IKEA", "Serie": "Malm", "Materiau": "Bois"}},
    {"id": "2", "name": "CHAISE_ERG_01", "path": "MOB/CHAISE_A.dwg", "hash": "geom_hash_b2", "attributes": {"Fournisseur": "Steelcase", "Type": "Task", "Couleur": "Noir"}},
    {"id": "3", "name": "BUREAU_PRO_NEW", "path": "MOB/BUREAU_TEMP.dwg", "hash": "geom_hash_a1", "attributes": {"Fournisseur": "IKEA", "Note": "Copie de travail"}},
    {"id": "4", "name": "LAMPE_ARCHI", "path": "ELEC/LAMPE_L.dwg", "hash": "geom_hash_c3", "attributes": {"Puissance": "15W", "Culot": "E27"}},
    {"id": "5", "name": "MOB_TABLE_REUNION", "path": "MOB/TABLE_R.dwg", "hash": "geom_hash_d4", "attributes": {"Capacite": "8 pers", "Fournisseur": "IKEA"}},
]

# Nouvelles structures de données collaboratives
COLLECTIONS = {
    "Projet Tertiaire X": ["1", "2", "5"],
    "Standard KJL 2026": ["2", "4"]
}

INSERTION_HISTORY = [
    {"id": "h1", "assetName": "BUREAU_120x80", "user": "Admin", "timestamp": "2025-05-20 10:30:12"},
    {"id": "h2", "assetName": "CHAISE_ERG_01", "user": "Expert_User", "timestamp": "2025-05-20 11:15:45"},
]

@eel.expose
def get_library_assets():
    return LIBRARY_DATABASE

@eel.expose
def get_collections():
    return COLLECTIONS

@eel.expose
def create_collection(name):
    if name not in COLLECTIONS:
        COLLECTIONS[name] = []
    return COLLECTIONS

@eel.expose
def add_to_collection(coll_name, asset_id):
    if coll_name in COLLECTIONS and asset_id not in COLLECTIONS[coll_name]:
        COLLECTIONS[coll_name].append(asset_id)
    return COLLECTIONS

@eel.expose
def get_insertion_history():
    return INSERTION_HISTORY

@eel.expose
def log_insertion(asset_name, user="Current User"):
    new_entry = {
        "id": hashlib.md5(str(datetime.datetime.now()).encode()).hexdigest()[:8],
        "assetName": asset_name,
        "user": user,
        "timestamp": datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    }
    INSERTION_HISTORY.insert(0, new_entry)
    return INSERTION_HISTORY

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

# ... rest of existing exposes unchanged ...
@eel.expose
def extract_polyline_coords():
    return [{"id": 1, "x": 145.23, "y": 890.12, "z": 0.0, "dist": 0.0}]
@eel.expose
def insert_blocks(config):
    return {"success": True, "count": 3}
@eel.expose
def run_block_count_selection():
    return [{"name": "MOB_Bureau", "count": 5, "type": "Simple"}]
@eel.expose
def get_block_definitions():
    return [{"name": "MOB_Table", "type": "Static", "count": 4, "isUsed": True, "isXRef": False, "path": "Internal"}]
@eel.expose
def get_layers():
    return [{"name": "0", "color": "7", "linetype": "Continuous", "visible": True}]
@eel.expose
def get_linetypes():
    return ["Continuous", "ByLayer", "Dashed"]
