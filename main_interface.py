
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
def export_to_excel(data_json):
    try:
        data = json.loads(data_json)
        print(f"Exporting {len(data)} blocks to Excel...")
        return {"success": True, "message": "Report generated successfully"}
    except Exception as e:
        return {"success": False, "error": str(e)}

@eel.expose
def get_layers():
    # Simulation of pyautocad layer scanning
    return [
        {"name": "0", "color": "7", "linetype": "Continuous", "lineweight": "Default", "visible": True, "isFrozen": False, "isLocked": False, "isPlottable": True, "description": "Default layer"},
        {"name": "CLOISON", "color": "1", "linetype": "Continuous", "lineweight": "0.35", "visible": True, "isFrozen": False, "isLocked": False, "isPlottable": True, "description": "Interior walls"},
        {"name": "KJL_ANNOTATIONS", "color": "3", "linetype": "Continuous", "lineweight": "Default", "visible": True, "isFrozen": False, "isLocked": False, "isPlottable": True, "description": "Project annotations"}
    ]

@eel.expose
def apply_layers_to_drawing(layers_json):
    """
    Simulates applying the UI layer state back to AutoCAD using pyautocad.
    """
    try:
        layers = json.loads(layers_json)
        print(f"Applying {len(layers)} layers to active AutoCAD drawing...")
        # Conceptual: acad = Autocad(); for layer in layers: acad.doc.Layers.Add(layer['name'])...
        return {"success": True}
    except Exception as e:
        return {"success": False, "error": str(e)}

@eel.expose
def export_layers_csv(active_file, layers_json):
    """
    Exports layer list to CSV named after the active drawing.
    """
    try:
        layers = json.loads(layers_json)
        base_name = active_file.replace('.dwg', '').replace('.DWG', '')
        filename = f"{base_name}_Layers.csv"
        
        # Save to current project root for simplicity
        with open(filename, 'w', newline='', encoding='utf-8') as f:
            if layers:
                writer = csv.DictWriter(f, fieldnames=layers[0].keys())
                writer.writeheader()
                writer.writerows(layers)
        
        print(f"Layer CSV exported: {filename}")
        return {"success": True, "filename": filename}
    except Exception as e:
        return {"success": False, "error": str(e)}

@eel.expose
def import_layers_from_file():
    """
    Simulates importing layer configurations from a file.
    """
    # In a real app, this would use a file dialog.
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
