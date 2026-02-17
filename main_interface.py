import eel
import os
import sys
import random
import socket

# --- UTILITAIRES RÉSEAU ---

def is_port_in_use(port):
    """Vérifie si un port est actuellement utilisé sur localhost."""
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.settimeout(0.1)
        return s.connect_ex(('localhost', port)) == 0

def find_available_port(start_port=8888, max_attempts=10):
    """Cherche le premier port disponible à partir de 8888."""
    port = start_port
    while port < start_port + max_attempts:
        if not is_port_in_use(port):
            return port
        print(f"[RESEAU] Port {port} occupé, tentative sur le port {port + 1}...")
        port += 1
    return start_port

# --- FONCTIONS EXPOSÉES (MOCK) ---
# Ces fonctions permettent à l'interface de fonctionner même sans AutoCAD connecté.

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
    # On force le port 8888
    port = find_available_port(8888)
    
    # Résolution du chemin absolu
    base_path = os.path.dirname(os.path.abspath(__file__))
    eel.init(base_path)
    
    print(f"\n" + "="*50)
    print(f" KJL PRO TOOLS 2026 - MOTEUR ACTIF")
    print(f" Interface accessible sur : http://localhost:{port}")
    print(f" Dossier source : {base_path}")
    print("="*50 + "\n")
    
    try:
        # Lancement en mode chrome (ou par défaut si non trouvé)
        eel.start('index.html', 
                  mode='chrome', 
                  port=port, 
                  size=(1600, 1000),
                  cmdline_args=['--disable-gpu', '--no-sandbox'])
    except Exception as e:
        print(f"[ERREUR] Echec Chrome : {e}. Tentative mode par défaut...")
        eel.start('index.html', port=port)

if __name__ == '__main__':
    start_app()
