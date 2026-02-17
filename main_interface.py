import eel
import os

# Initialisation du répertoire de travail
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
os.chdir(BASE_DIR)

# Fonctions exposées à l'interface (Mocks pour le fonctionnement hors AutoCAD)
@eel.expose
def get_library_assets():
    return [{"id": "1", "name": "BUREAU_KJL", "path": "MOB/BUREAU.dwg", "isFavorite": True, "tags": ["mobilier"], "attributes": {}}]

@eel.expose
def get_collections(): return {"Standard KJL": ["1"]}

@eel.expose
def get_insertion_history(): return []

@eel.expose
def select_polyline():
    return [{"id": 1, "x": 0, "y": 0, "z": 0, "dist": 0}, {"id": 2, "x": 100, "y": 100, "z": 0, "dist": 141.4}]

@eel.expose
def check_polyline_modified(): return False

def start_app():
    print("Démarrage de KJL Pro Tools 2026...")
    eel.init('.') # Initialise le dossier courant
    try:
        # Lancement standard
        eel.start('index.html', mode='chrome', port=0)
    except Exception as e:
        print(f"Erreur : {e}")
        eel.start('index.html', mode='default')

if __name__ == '__main__':
    start_app()
