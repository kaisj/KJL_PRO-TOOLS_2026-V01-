import eel
import os
import mimetypes

# 1. RÉPERTOIRE DE TRAVAIL
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
os.chdir(BASE_DIR)

# 2. CONFIGURATION DES TYPES MIME
# On ne définit PAS .tsx comme application/javascript pour éviter que le navigateur
# ne tente de l'exécuter nativement (ce qui cause la SyntaxError).
mimetypes.init()
mimetypes.add_type('text/plain', '.ts')
mimetypes.add_type('text/plain', '.tsx')
mimetypes.add_type('text/css', '.css')

# --- FONCTIONS EXPOSÉES ---
@eel.expose
def get_library_assets():
    return [{"id": "1", "name": "BUREAU_KJL", "path": "MOB/BUREAU.dwg", "isFavorite": True, "tags": ["mobilier"], "attributes": {}}]

@eel.expose
def get_collections(): return {"Standard KJL": ["1"]}
@eel.expose
def get_insertion_history(): return []
@eel.expose
def get_frequent_assets(): return []
@eel.expose
def select_polyline(): return [{"id":1, "x":0, "y":0, "dist":0}, {"id":2, "x":100, "y":100, "dist":141.4}]
@eel.expose
def check_polyline_modified(): return False

# --- LANCEMENT ---
def start_app():
    print(f"--- KJL PRO TOOLS 2026 ENGINE ---")
    eel.init('.')
    
    # Port 8889 pour éviter les conflits de cache
    try:
        eel.start('index.html', 
                  mode='chrome', 
                  port=8889,
                  cmdline_args=[
                      '--disable-cache', 
                      '--disable-gpu'
                  ])
    except Exception as e:
        print(f"Erreur de lancement: {e}")
        eel.start('index.html', port=8889)

if __name__ == '__main__':
    start_app()
