import eel
import os
import mimetypes
import socket
import sys

# 1. FIX RÉPERTOIRE DE TRAVAIL (Indispensable pour les chemins avec espaces/parenthèses)
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
os.chdir(BASE_DIR)

# 2. CONFIGURATION MIME (Force Windows à reconnaître le TypeScript/React)
mimetypes.init()
mimetypes.add_type('application/javascript', '.ts')
mimetypes.add_type('application/javascript', '.tsx')
mimetypes.add_type('application/javascript', '.js')

# --- UTILITAIRES RÉSEAU ---

def is_port_in_use(port):
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.settimeout(0.1)
        return s.connect_ex(('localhost', port)) == 0

def find_available_port(start_port=8888):
    port = start_port
    while is_port_in_use(port):
        port += 1
    return port

# --- FONCTIONS EXPOSÉES ---

@eel.expose
def get_library_assets():
    return [
        {"id": "1", "name": "BUREAU_120x80", "path": "MOB/BUREAU_A.dwg", "version": "1.2", "isFavorite": True, "tags": ["mobilier"], "attributes": {}},
        {"id": "2", "name": "CHAISE_ERG_01", "path": "MOB/CHAISE_A.dwg", "version": "1.0", "isFavorite": False, "tags": ["mobilier"], "attributes": {}}
    ]

@eel.expose
def get_collections(): return {"Standard KJL": ["1", "2"]}
@eel.expose
def get_insertion_history(): return []
@eel.expose
def get_frequent_assets(): return []
@eel.expose
def select_polyline(): return []
@eel.expose
def check_polyline_modified(): return False

# --- LANCEMENT ---

def start_app():
    # Diagnostic final avant démarrage
    print(f"\n" + "="*50)
    print(f" INITIALISATION KJL PRO TOOLS")
    print(f" Dossier Actif : {os.getcwd()}")
    print(f" index.html présent : {'OUI' if os.path.exists('index.html') else 'NON (!!)'}")
    print(f" index.tsx  présent : {'OUI' if os.path.exists('index.tsx') else 'NON (!!)'}")
    print("="*50 + "\n")

    # Initialisation sur le point courant (grâce au chdir)
    eel.init('.')
    
    port = find_available_port(8888)
    
    try:
        # Lancement avec options de debug Chrome
        eel.start('index.html', 
                  mode='chrome', 
                  port=port, 
                  size=(1600, 1000),
                  cmdline_args=[
                      '--disable-gpu', 
                      '--no-sandbox', 
                      '--disable-cache',
                      '--remote-debugging-port=9222'
                  ])
    except Exception as e:
        print(f"[ERREUR DE LANCEMENT] : {e}")
        # Repli sur le navigateur par défaut si Chrome échoue
        eel.start('index.html', mode='default', port=port)

if __name__ == '__main__':
    start_app()
