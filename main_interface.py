import eel
import os
import sys
import re
import json
import datetime
import hashlib
import random
import math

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
    {
        "id": "3", "name": "BUREAU_V2_TMP", "path": "TMP/BUREAU_OLD.dwg", "hash": "geom_hash_a1", "version": "1.0", 
        "tags": ["temp"], "usage_count": 5, "isFavorite": False,
        "mapping_layer": "0",
        "attributes": {"Note": "Copie probable de BUREAU_120x80"},
        "states": ["Standard"]
    },
]

INSERTION_HISTORY = []
COLLECTIONS = {"Standard KJL": ["1", "2"]}

@eel.expose
def get_library_assets():
    return LIBRARY_DATABASE

@eel.expose
def browse_local_folder():
    simulated_paths = [
        "C:/Projets/KJL_Project_Alpha",
        "D:/Bibliotheque_Standard/2026",
        "Z:/Serveur/Assets_Engineering"
    ]
    return random.choice(simulated_paths)

@eel.expose
def get_local_library_content(folder_path):
    extensions = [
        (".dwg", "CAD"), (".dxf", "CAD"),
        (".xlsx", "Excel"), (".xls", "Excel"),
        (".docx", "Word"), (".doc", "Word"),
        (".pdf", "PDF"),
        (".skp", "SketchUp"), (".obj", "3D"), (".fbx", "3D")
    ]
    
    items = []
    items.append({"name": "Modeles_Rendu", "isFolder": True, "path": folder_path + "/Modeles_Rendu"})
    items.append({"name": "Notes_Calcul", "isFolder": True, "path": folder_path + "/Notes_Calcul"})
    
    # On fixe certains hash pour simuler des doublons avec le cloud ou entre eux
    fixed_hashes = ["geom_hash_a1", "geom_hash_b2", "local_hash_unique_x"]

    for i in range(15):
        ext, category = random.choice(extensions)
        name = f"Document_{i+1:02d}{ext}"
        if category == "CAD": name = f"Plan_Etage_{i+1}{ext}"
        if category == "3D": name = f"Mobilier_Fixe_{i+1}{ext}"
        
        # Simuler un doublon local 1 fois sur 4
        h = random.choice(fixed_hashes) if i % 4 == 0 else f"hash_unique_{i}"

        items.append({
            "id": f"local_{i}",
            "name": name,
            "isFolder": False,
            "extension": ext,
            "category": category,
            "path": folder_path + "/" + name,
            "hash": h,
            "size": f"{random.randint(1, 50)} MB",
            "modified": datetime.datetime.now().strftime("%d/%m/%Y"),
            "attributes": {"Type": category, "Source": "Local Explorer"}
        })
    
    return items

@eel.expose
def analyze_all_duplicates(local_items=None):
    """Analyse les doublons entre la DB cloud et les items locaux fournis"""
    all_items = []
    # Ajouter le cloud
    for a in LIBRARY_DATABASE:
        all_items.append({**a, "source": "Cloud"})
    
    # Ajouter le local si fourni
    if local_items:
        for li in local_items:
            if not li.get("isFolder"):
                all_items.append({**li, "source": "Local"})
                
    # Groupement par hash
    hash_map = {}
    for item in all_items:
        h = item.get("hash")
        if h:
            if h not in hash_map: hash_map[h] = []
            hash_map[h].append(item)
            
    # Filtrer uniquement les groupes de plus de 1 item
    duplicates = []
    for h, group in hash_map.items():
        if len(group) > 1:
            duplicates.append({
                "hash": h,
                "items": group
            })
            
    return duplicates

@eel.expose
def run_version_audit():
    """Simule un scan du dessin AutoCAD et compare avec la bibliothèque pour les versions."""
    # Simulation de blocs présents dans le dessin avec leurs versions actuelles
    drawing_blocks = [
        {"name": "BUREAU_120x80", "current_version": "1.0", "count": 12},
        {"name": "CHAISE_ERG_01", "current_version": "1.0", "count": 24},
        {"name": "CLOISON_VITREE", "current_version": "2.1", "count": 5}
    ]
    
    outdated = []
    for db in drawing_blocks:
        # Chercher dans la library
        lib_item = next((a for a in LIBRARY_DATABASE if a["name"] == db["name"]), None)
        if lib_item and lib_item["version"] != db["current_version"]:
            outdated.append({
                "name": db["name"],
                "current_version": db["current_version"],
                "library_version": lib_item["version"],
                "count": db["count"],
                "id": lib_item["id"]
            })
            
    return outdated

@eel.expose
def update_asset(asset_name):
    """Simule la mise à jour d'un asset dans AutoCAD."""
    print(f"DEBUG: Mise à jour du bloc {asset_name} vers la dernière version de la bibliothèque.")
    return {"success": True}

@eel.expose
def merge_assets(master_id, slave_ids):
    # Simuler une fusion : on garde le master, on supprime/archive les slaves
    print(f"Fusion de {len(slave_ids)} assets vers {master_id}")
    return {"success": True, "message": "Fusion effectuée avec succès"}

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
def delete_objects(entity_type):
    print(f"DEBUG: Suppression des entités de type: {entity_type}")
    return {"success": True}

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
    points = []
    edges = []
    
    if "local" in str(asset_id):
        segments = 8
        points = [{"x": math.cos(i*2*math.pi/segments)*20, "y": math.sin(i*2*math.pi/segments)*20, "z": 0} for i in range(segments)]
        edges = [[i, (i+1)%segments] for i in range(segments)]
    elif asset_id == "2": 
        segments = 12
        radius = 20
        height = 40
        for i in range(segments):
            angle = (i / segments) * 2 * math.pi
            points.append({"x": math.cos(angle) * radius, "y": math.sin(angle) * radius, "z": 0})
        for i in range(segments):
            angle = (i / segments) * 2 * math.pi
            points.append({"x": math.cos(angle) * radius, "y": math.sin(angle) * radius, "z": height})
        for i in range(segments):
            edges.append([i, (i + 1) % segments])
            edges.append([i + segments, ((i + 1) % segments) + segments])
            edges.append([i, i + segments])
    else: 
        w, l, h = 60, 40, 30
        points = [
            {"x": -w, "y": -l, "z": 0}, {"x": w, "y": -l, "z": 0},
            {"x": w, "y": l, "z": 0}, {"x": -w, "y": l, "z": 0},
            {"x": -w, "y": -l, "z": h}, {"x": w, "y": -l, "z": h},
            {"x": w, "y": l, "z": h}, {"x": -w, "y": l, "z": h},
        ]
        edges = [
            [0,1], [1,2], [2,3], [3,0],
            [4,5], [5,6], [6,7], [7,4],
            [0,4], [1,5], [2,6], [3,7]
        ]
    
    asset = next((a for a in LIBRARY_DATABASE if a["id"] == asset_id), None)
    states = asset.get("states", ["Standard"]) if asset else ["Standard"]
    
    return {"points": points, "edges": edges, "states": states}
