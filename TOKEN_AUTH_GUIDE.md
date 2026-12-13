# Guide d'authentification Bridge AutoCAD - Token System

## Vue d'ensemble

Le bridge AutoCAD utilise un **token d'authentification partagé** pour sécuriser les communications entre le backend Flask et le plugin .NET in-process. Ce système empêche les programmes malveillants locaux d'exécuter des commandes AutoCAD destructrices.

## Architecture

```
┌─────────────────┐         ┌──────────────────┐         ┌─────────────────┐
│   Frontend      │────────▶│   Backend Flask  │────────▶│  Plugin .NET    │
│   React/Vite    │         │   (Python)       │         │  (AutoCAD)      │
└─────────────────┘         └──────────────────┘         └─────────────────┘
                                    │                            │
                                    │                            │
                                    ▼                            ▼
                          Lit token depuis               Vérifie token dans
                          fichier local                  header X-KJL-Token
```

## Emplacement du token

Le token est stocké dans :
```
%LOCALAPPDATA%\KJLProTools\bridge_token_{port}.txt
```

Exemple pour le port 5055 :
```
C:\Users\{username}\AppData\Local\KJLProTools\bridge_token_5055.txt
```

## Format du token

Le token est un **GUID aléatoire** généré au démarrage du plugin AutoCAD :
```
exemple: 3f8a2b1c-4d5e-6f7a-8b9c-0d1e2f3a4b5c
```

## Cycle de vie du token

1. **Génération** : Le plugin .NET génère un GUID aléatoire au démarrage
2. **Écriture** : Le token est écrit dans `%LOCALAPPDATA%\KJLProTools\bridge_token_{port}.txt`
3. **Lecture** : Le backend Flask lit le token depuis ce fichier
4. **Envoi** : Le backend inclut le token dans le header `X-KJL-Token` à chaque requête
5. **Vérification** : Le plugin vérifie que le token correspond avant d'exécuter la commande
6. **Suppression** : Le fichier token est supprimé à la fermeture d'AutoCAD

## Commandes de test PowerShell

### 1. Lire le token
```powershell
$token = Get-Content "$env:LOCALAPPDATA\KJLProTools\bridge_token_5055.txt"
Write-Host "Token: $token"
```

### 2. Tester une route valide
Le plugin expose les routes sous `/cad/*`. Voici quelques exemples :

```powershell
# Vérifier l'état du bridge
Invoke-RestMethod -Uri "http://127.0.0.1:5055/cad/health" -Headers @{"X-KJL-Token"=$token}

# Obtenir l'état complet du dessin
Invoke-RestMethod -Uri "http://127.0.0.1:5055/cad/state" -Headers @{"X-KJL-Token"=$token}

# Lister les calques
Invoke-RestMethod -Uri "http://127.0.0.1:5055/cad/fetch_layers" -Headers @{"X-KJL-Token"=$token}
```

### 3. Tester sans token (doit échouer)
```powershell
# Cette requête doit retourner une erreur 401/403
Invoke-RestMethod -Uri "http://127.0.0.1:5055/cad/health"
```

### 4. Tester avec un mauvais token (doit échouer)
```powershell
Invoke-RestMethod -Uri "http://127.0.0.1:5055/cad/health" -Headers @{"X-KJL-Token"="mauvais-token"}
```

## Routes disponibles du plugin

Le plugin expose les routes suivantes (préfixe `/cad/`) :

### Routes d'état et santé
| Route | Méthode | Description |
|-------|---------|-------------|
| `/cad/state` | GET | État complet du dessin et du bridge |
| `/cad/health` | GET | Vérifier si le bridge est actif |
| `/cad/watchdog` | GET | État du watchdog et des instances |

### Routes documents et calques
| Route | Méthode | Description |
|-------|---------|-------------|
| `/cad/activate_document` | POST | Activer un document spécifique |
| `/cad/get_styles` | POST | Obtenir les styles du document |
| `/cad/fetch_mleader_styles` | GET | Obtenir les styles de leaders multi-lignes |
| `/cad/fetch_layers` | GET | Lister les calques |
| `/cad/get_linetypes` | GET | Lister les types de lignes |
| `/cad/apply_layers` | POST | Appliquer des modifications de calques |

### Routes blocs et scan
| Route | Méthode | Description |
|-------|---------|-------------|
| `/cad/scan_blocks` | GET | Scanner les blocs du dessin |
| `/cad/scan_status` | GET | État du scan de blocs |
| `/cad/scan_block_definitions` | GET | Scanner les définitions de blocs |
| `/cad/scan_definitions_status` | GET | État du scan de définitions |
| `/cad/scan_definitions_result` | GET | Résultat du scan de définitions |
| `/cad/run_block_count_selection` | POST | Exécuter un comptage de blocs |
| `/cad/get_block_insertion_points` | GET | Points d'insertion des blocs |
| `/cad/get_block_details` | POST | Détails d'un bloc spécifique |
| `/cad/highlight_blocks` | POST | Surligner des blocs |
| `/cad/clear_block_highlights` | POST | Effacer les surlignages |
| `/cad/preview_purge_blocks` | GET | Prévisualiser la purge de blocs |
| `/cad/purge_unused_blocks` | POST | Purger les blocs inutilisés |
| `/cad/run_deep_purge` | POST | Exécuter une purge profonde |
| `/cad/rename_block` | POST | Renommer un bloc |
| `/cad/batch_rename_blocks` | POST | Renommer plusieurs blocs |
| `/cad/export_wblock` | POST | Exporter un bloc en WBLOCK |
| `/cad/batch_export_wblocks` | POST | Exporter plusieurs blocs |

### Routes entités et insertion
| Route | Méthode | Description |
|-------|---------|-------------|
| `/cad/select_polyline` | POST | Sélectionner une polyligne |
| `/cad/check_polyline_modified` | GET | Vérifier si une polyligne est modifiée |
| `/cad/check_objects` | POST | Vérifier des objets |
| `/cad/delete_objects` | POST | Supprimer des objets |
| `/cad/insert_cad_block` | POST | Insérer un bloc CAD |
| `/cad/insert_entities_with_handles` | POST | Insérer des entités avec handles |
| `/cad/update_entities_live` | POST | Mettre à jour des entités en temps réel |
| `/cad/create_cad_table` | POST | Créer un tableau CAD |
| `/cad/get_drawing_stats` | GET | Statistiques du dessin |
| `/cad/get_asset_geometry` | POST | Géométrie d'un asset |
| `/cad/run_version_audit` | POST | Exécuter un audit de version |
| `/cad/update_asset` | POST | Mettre à jour un asset |
| `/cad/start_coordinate_labeling` | POST | Démarrer l'étiquetage de coordonnées |
| `/cad/update_label_live` | POST | Mettre à jour une étiquette en temps réel |

**Note :** Les routes `/cad/documents`, `/cad/active_document`, `/cad/layers`, `/cad/blocks`, `/cad/execute` et `/cad/snapshot` n'existent pas. Utilisez les routes listées ci-dessus.

## Dépannage

### Problème : Token non trouvé
**Symptôme :** Le backend ne peut pas se connecter au bridge
**Cause :** Le fichier token n'existe pas ou est illisible
**Solution :**
1. Vérifier qu'AutoCAD est lancé avec le plugin KJLProToolsBridge
2. Vérifier que le fichier `%LOCALAPPDATA%\KJLProTools\bridge_token_5055.txt` existe
3. Relancer AutoCAD pour régénérer le token

### Problème : Erreur 401/403
**Symptôme :** Le backend reçoit une erreur d'authentification
**Cause :** Le token est incorrect ou manquant
**Solution :**
1. Vérifier que le header `X-KJL-Token` est bien envoyé
2. Vérifier que le token correspond au fichier local
3. Relancer AutoCAD pour régénérer le token

### Problème : Route inconnue
**Symptôme :** `{"success":false,"error":"Route plugin inconnue : /cad/status"}`
**Cause :** La route demandée n'existe pas dans le plugin
**Solution :** Utiliser une route valide comme `/cad/health` ou `/cad/state`

## Sécurité

### Ce que le token protège
- ✅ Empêche les programmes locaux non autorisés d'exécuter des commandes AutoCAD
- ✅ Protège contre les scripts malveillants qui tentent de piloter AutoCAD
- ✅ Assure que seules les requêtes du backend Flask sont acceptées

### Ce que le token ne protège pas
- ❌ Ne chiffre pas les communications (HTTP local non chiffré)
- ❌ Ne protège pas contre un attaquant qui a accès au fichier token
- ❌ Ne remplace pas une authentification utilisateur complète

### Bonnes pratiques
1. Ne jamais committer le fichier token dans Git
2. Ne jamais partager le token publiquement
3. Le token est régénéré à chaque démarrage d'AutoCAD
4. Le fichier token est supprimé à la fermeture d'AutoCAD

## Implémentation technique

### Côté Plugin .NET (`PluginEntry.cs`)
```csharp
// Génération du token au démarrage
var token = Guid.NewGuid().ToString();
var tokenPath = Path.Combine(
    Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
    "KJLProTools",
    $"bridge_token_{port}.txt"
);
File.WriteAllText(tokenPath, token);

// Vérification du token sur chaque requête
if (!ValidateToken(context.Request))
{
    context.Response.StatusCode = 401;
    return;
}
```

### Côté Backend Python (`cad_plugin_client.py`)
```python
def _read_bridge_token(port: int) -> str | None:
    """Lit le token depuis le fichier local"""
    token_path = Path(os.environ.get('LOCALAPPDATA', '')) / 'KJLProTools' / f'bridge_token_{port}.txt'
    if token_path.exists():
        return token_path.read_text().strip()
    return None

def _send_cad_command(command: str, payload: dict) -> dict:
    """Envoie une commande au bridge avec le token"""
    token = _read_bridge_token(port)
    headers = {'X-KJL-Token': token} if token else {}
    response = requests.post(url, json=payload, headers=headers)
    return response.json()
```

## Logs utiles

### Backend Flask
```
[KJL Bridge] Token trouvé pour port 5055
[KJL Bridge] Requête envoyée: /cad/state
[KJL Bridge] Réponse reçue: 200 OK
```

### Plugin .NET
```
[KJL Pro Bridge .NET] Serveur démarré sur http://127.0.0.1:5055/
[KJL Pro Bridge .NET] Token généré: 3f8a2b1c-4d5e-6f7a-8b9c-0d1e2f3a4b5c
[KJL Pro Bridge .NET] Token écrit dans: C:\Users\...\bridge_token_5055.txt
```

## Support

Pour toute question ou problème avec le système de token :
1. Vérifier les logs backend Flask
2. Vérifier les logs AutoCAD (fenêtre de commande)
3. Vérifier l'existence du fichier token
4. Tester avec les commandes PowerShell ci-dessus
