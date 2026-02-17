import eel
import os
import mimetypes
import socket

# 1. ENREGISTREMENT DES TYPES MIME (DOIT ÊTRE FAIT AVANT TOUT)
mimetypes.init()
mimetypes.add_type('application/javascript', '.ts')
mimetypes.add_type('application/javascript', '.tsx')

# --- UTILITAIRES ---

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
    # Détection du dossier racine
    root_dir = os.path.dirname(os.path.abspath(__file__))
    
    # DIAGNOSTIC : On vérifie si index.tsx est bien là
    tsx_path = os.path.join(root_dir, "index.tsx")
    print(f"\n" + "="*50)
    print(f" DIAGNOSTIC KJL PRO TOOLS")
    print(f" Dossier racine : {root_dir}")
    print(f" Fichier index.tsx trouvé : {'OUI' if os.path.exists(tsx_path) else 'NON (!!) '}")
    
    # Liste des fichiers pour debug
    files = os.listdir(root_dir)
    print(f" Fichiers détectés : {len(files)}")
    print("="*50 + "\n")

    # Initialisation
    eel.init(root_dir)
    
    port = find_available_port(8888)
    
    try:
        # Lancement
        print(f" Lancement sur http://localhost:{port}")
        eel.start('index.html', 
                  mode='chrome', 
                  port=port, 
                  size=(1600, 1000),
                  cmdline_args=['--disable-gpu', '--no-sandbox', '--disable-cache'])
    except Exception as e:
        print(f"[ERREUR] : {e}")
        eel.start('index.html', port=port)

if __name__ == '__main__':
    start_app()
