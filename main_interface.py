
import eel
import os
import sys
import re
import json
import csv
import hashlib

# Simulation d'une base de données de bibliothèque enrichie
LIBRARY_DATABASE = [
    {"id": "1", "name": "BUREAU_120x80", "path": "MOB/BUREAU_A.dwg", "hash": "geom_hash_a1", "attributes": {"Fournisseur": "IKEA", "Serie": "Malm", "Materiau": "Bois"}},
    {"id": "2", "name": "CHAISE_ERG_01", "path": "MOB/CHAISE_A.dwg", "hash": "geom_hash_b2", "attributes": {"Fournisseur": "Steelcase", "Type": "Task", "Couleur": "Noir"}},
    {"id": "3", "name": "BUREAU_PRO_NEW", "path": "MOB/BUREAU_TEMP.dwg", "hash": "geom_hash_a1", "attributes": {"Fournisseur": "IKEA", "Note": "Copie de travail"}}, # Doublon de l'ID 1
    {"id": "4", "name": "LAMPE_ARCHI", "path": "ELEC/LAMPE_L.dwg", "hash": "geom_hash_c3", "attributes": {"Puissance": "15W", "Culot": "E27"}},
    {"id": "5", "name": "MOB_TABLE_REUNION", "path": "MOB/TABLE_R.dwg", "hash": "geom_hash_d4", "attributes": {"Capacite": "8 pers", "Fournisseur": "IKEA"}},
]

@eel.expose
def get_library_assets():
    """Retourne la liste complète des assets avec métadonnées."""
    return LIBRARY_DATABASE

@eel.expose
def analyze_library_duplicates():
    """Identifie les doublons basés sur le hash géométrique."""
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
def extract_polyline_coords():
    try:
        return [
            {"id": 1, "x": 145.23, "y": 890.12, "z": 0.0, "dist": 0.0},
            {"id": 2, "x": 160.45, "y": 905.34, "z": 0.0, "dist": 21.52},
            {"id": 3, "x": 180.89, "y": 910.11, "z": 0.0, "dist": 42.10}
        ]
    except Exception as e:
        return {"error": str(e)}

@eel.expose
def insert_blocks(config):
    print(f"Inserting blocks: {config}")
    return {"success": True, "count": 3}

@eel.expose
def run_block_count_selection():
    print("CAD: Waiting for selection...")
    return [
        {"name": "MOB_Bureau", "count": 5, "type": "Simple"},
        {"name": "CHAISE_Ergo", "count": 8, "type": "Simple"}
    ]

@eel.expose
def get_block_definitions():
    return [
        {"name": "MOB_Table_Reunion", "type": "Static", "count": 4, "isUsed": True, "isXRef": False, "path": "Internal"},
        {"name": "EQUIP_Clim_Ext", "type": "Dynamic", "count": 2, "isUsed": True, "isXRef": False, "path": "Internal"},
    ]

@eel.expose
def get_layers():
    return [{"name": "0", "color": "7", "linetype": "Continuous", "visible": True}]

@eel.expose
def get_linetypes():
    return ["Continuous", "ByLayer", "Dashed"]
