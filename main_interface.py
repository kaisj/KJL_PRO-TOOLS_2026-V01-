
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

# --- COORDINATE LABELER (XY-XYZ) ---
@eel.expose
def start_coordinate_labeling(config):
    print(f"Starting labeling: {config['mode']}")
    return {"success": True, "handles": ["H1", "H2"]}

@eel.expose
def update_label_live(handles, params):
    print(f"Live Update: {params}")
    return {"success": True}

@eel.expose
def get_mleader_styles():
    return ["Standard", "KJL_Anno", "Annotative"]

# --- NEW: BLOCK COUNTER PRO LOGIC (from block_counter.py) ---
@eel.expose
def run_block_count_selection():
    """Simulates picking objects in AutoCAD for counting."""
    print("CAD: Waiting for selection...")
    # Simulated response after selection
    return [
        {"name": "MOB_Bureau", "count": 5, "type": "Simple"},
        {"name": "CHAISE_Ergo", "count": 8, "type": "Simple"}
    ]

@eel.expose
def create_cad_table(data_json, settings_json):
    """Replicates create_autocad_table logic: insert a table object in CAD."""
    data = json.loads(data_json)
    settings = json.loads(settings_json)
    print(f"Creating CAD Table: '{settings['title']}' with {len(data)} rows")
    # This would execute LISP: (vla-AddTable modelspace point numrows numcols...)
    return {"success": True}

@eel.expose
def export_counter_excel(data_json, settings_json):
    """Generates an XLSX report based on block count data."""
    print("Generating Excel Report...")
    return {"success": True, "path": "C:/Exports/BlockReport.xlsx"}

@eel.expose
def get_block_definitions():
    return [
        {"name": "MOB_Table_Reunion", "type": "Static", "count": 4, "isUsed": True, "isXRef": False, "path": "Internal"},
        {"name": "EQUIP_Clim_Ext", "type": "Dynamic", "count": 2, "isUsed": True, "isXRef": False, "path": "Internal"},
        {"name": "ARCHI_Logo_Client", "type": "Static", "count": 1, "isUsed": True, "isXRef": True, "path": "C:/Projects/Ref/Logos.dwg"},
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
    print(f"Exporting WBlock: {block_name} to {path}")
    return {"success": True}

@eel.expose
def batch_export_wblocks(block_names, path, settings):
    return {"success": True, "exportedCount": len(block_names)}

@eel.expose
def run_block_pro_audit():
    return {"success": True, "optimizedCount": 5}

@eel.expose
def get_layers():
    return [{"name": "0", "color": "7", "linetype": "Continuous", "visible": True}]

@eel.expose
def apply_layers_to_drawing(layers_json):
    return {"success": True}

@eel.expose
def get_linetypes():
    return ["Continuous", "ByLayer", "Dashed"]
