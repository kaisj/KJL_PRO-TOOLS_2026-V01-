
import eel
import os
import sys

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
        {"name": "EQUIP_PC", "count": 45, "type": "Dynamic"}
    ]

@eel.expose
def get_layers():
    return [{"name": "0", "color": "#FFFFFF", "linetype": "Continuous", "visible": True, "locked": False, "plottable": True}]
