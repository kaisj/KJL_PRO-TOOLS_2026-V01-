
import eel
import os
import sys
import re
import json
import csv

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
def insert_texts(config):
    print(f"Inserting texts: {config}")
    return {"success": True, "count": 3}

@eel.expose
def insert_mleaders(config):
    print(f"Inserting MLeaders: {config}")
    return {"success": True, "count": 3}

@eel.expose
def insert_dimensions(config):
    print(f"Inserting Dims: {config}")
    return {"success": True, "count": 2}

@eel.expose
def delete_objects(obj_type):
    print(f"Deleting: {obj_type}")
    return True

@eel.expose
def get_styles(style_type):
    if style_type == 'dim':
        return ['Standard', 'ISO-25', 'Annotative']
    return ['Standard', 'Annotative']

@eel.expose
def count_blocks():
    return [
        {"name": "MOB_Bureau", "count": 12, "type": "Static"},
        {"name": "EQUIP_PC", "count": 45, "type": "Dynamic"},
        {"name": "CHAISE_Ergo", "count": 15, "type": "Static"},
        {"name": "LAMP_Table", "count": 8, "type": "Static"},
        {"name": "PORT_Entree", "count": 4, "type": "Dynamic"},
        {"name": "FEN_Alu", "count": 10, "type": "Dynamic"}
    ]

@eel.expose
def get_block_definitions():
    """Simulates fetching all block definitions from the CAD database with enhanced PRO data."""
    return [
        {"name": "MOB_Table_Reunion", "type": "Static", "count": 4, "isUsed": True, "isXRef": False, "path": "Internal"},
        {"name": "EQUIP_Clim_Ext", "type": "Dynamic", "count": 2, "isUsed": True, "isXRef": False, "path": "Internal"},
        {"name": "ARCHI_Logo_Client", "type": "Static", "count": 1, "isUsed": True, "isXRef": True, "path": "C:/Projects/Ref/Logos.dwg"},
        {"name": "MOB_Fauteuil_V01", "type": "Static", "count": 12, "isUsed": True, "isXRef": False, "path": "Internal"},
        {"name": "ELEC_Prise_Double", "type": "Dynamic", "count": 24, "isUsed": True, "isXRef": False, "path": "Internal"},
        {"name": "EQUIP_PC_Portable", "type": "Static", "count": 0, "isUsed": False, "isXRef": False, "path": "Internal"},
        {"name": "KJL_Title_Block", "type": "Static", "count": 1, "isUsed": True, "isXRef": False, "path": "Internal"},
        {"name": "FEN_Alu_Coulissante", "type": "Dynamic", "count": 8, "isUsed": True, "isXRef": False, "path": "Internal"},
    ]

@eel.expose
def rename_block_definition(old_name, new_name):
    print(f"Renaming block '{old_name}' to '{new_name}'")
    return {"success": True}

@eel.expose
def purge_unused_blocks():
    print("Purging unused block definitions...")
    return {"success": True, "purgedCount": 2}

@eel.expose
def export_wblock(block_name, path, settings):
    print(f"Exporting WBlock: {block_name} to {path} with settings {settings}")
    return {"success": True}

@eel.expose
def batch_export_wblocks(block_names, path, settings):
    """Handles multiple WBlock exports in a single call."""
    print(f"Batch Exporting {len(block_names)} blocks to {path}...")
    for name in block_names:
        print(f"-> Exporting {name}...")
    return {"success": True, "exportedCount": len(block_names)}

@eel.expose
def run_block_pro_audit():
    """Simulates a PRO deep audit process."""
    print("Running Block PRO Deep Audit...")
    return {"success": True, "optimizedCount": 5}

@eel.expose
def export_to_excel(data_json):
    try:
        data = json.loads(data_json)
        print(f"Exporting {len(data)} blocks to Excel...")
        return {"success": True, "message": "Report generated successfully"}
    except Exception as e:
        return {"success": False, "error": str(e)}

@eel.expose
def get_layers():
    return [
        {"name": "0", "color": "7", "linetype": "Continuous", "lineweight": "Default", "visible": True, "isFrozen": False, "isLocked": False, "isPlottable": True, "description": "Default layer"},
        {"name": "CLOISON", "color": "1", "linetype": "Continuous", "lineweight": "0.35", "visible": True, "isFrozen": False, "isLocked": False, "isPlottable": True, "description": "Interior walls"},
        {"name": "KJL_ANNOTATIONS", "color": "3", "linetype": "Continuous", "lineweight": "Default", "visible": True, "isFrozen": False, "isLocked": False, "isPlottable": True, "description": "Project annotations"}
    ]

@eel.expose
def apply_layers_to_drawing(layers_json):
    try:
        layers = json.loads(layers_json)
        print(f"Applying {len(layers)} layers to active AutoCAD drawing...")
        return {"success": True}
    except Exception as e:
        return {"success": False, "error": str(e)}

@eel.expose
def export_layers_csv(active_file, layers_json):
    try:
        layers = json.loads(layers_json)
        base_name = active_file.replace('.dwg', '').replace('.DWG', '')
        filename = f"{base_name}_Layers.csv"
        with open(filename, 'w', newline='', encoding='utf-8') as f:
            if layers:
                writer = csv.DictWriter(f, fieldnames=layers[0].keys())
                writer.writeheader()
                writer.writerows(layers)
        return {"success": True, "filename": filename}
    except Exception as e:
        return {"success": False, "error": str(e)}

@eel.expose
def import_layers_from_file():
    return [
        {"name": "NEW_IMPORT_LAYER", "color": "2", "linetype": "Dashed", "lineweight": "Default", "visible": True, "isFrozen": False, "isLocked": False, "isPlottable": True}
    ]

@eel.expose
def get_linetypes():
    linetypes = {"Continuous", "ByLayer", "ByBlock"}
    try:
        root_dir = os.path.dirname(os.path.abspath(__file__))
        for file_name in os.listdir(root_dir):
            if file_name.lower().endswith('.lin'):
                file_path = os.path.join(root_dir, file_name)
                try:
                    with open(file_path, 'r', encoding='utf-8', errors='ignore') as f:
                        for line in f:
                            line = line.strip()
                            if line.startswith('*'):
                                parts = line.split(',')
                                if parts:
                                    lt_name = parts[0][1:].strip()
                                    if lt_name:
                                        linetypes.add(lt_name)
                except Exception as file_error:
                    print(f"Error reading linetype file {file_name}: {file_error}")
    except Exception as e:
        print(f"Global error scanning linetypes: {e}")
    return sorted(list(linetypes))
