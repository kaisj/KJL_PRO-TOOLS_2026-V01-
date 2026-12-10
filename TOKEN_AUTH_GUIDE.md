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
# Lister les documents ouverts
Invoke-RestMethod -Uri "http://127.0.0.1:5055/cad/documents" -Headers @{"X-KJL-Token"=$token}

# Obtenir les informations du document actif
Invoke-RestMethod -Uri "http://127.0.0.1:5055/cad/active_document" -Headers @{"X-KJL-Token"=$token}

# Lister les calques
Invoke-RestMethod -Uri "http://127.0.0.1:5055/cad/layers" -Headers @{"X-KJL-Token"=$token}
```

### 3. Tester sans token (doit échouer)
```powershell
# Cette requête doit retourner une erreur 401/403
Invoke-RestMethod -Uri "http://127.0.0.1:5055/cad/documents"
```

### 4. Tester avec un mauvais token (doit échouer)
```powershell
Invoke-RestMethod -Uri "http://127.0.0.1:5055/cad/documents" -Headers @{"X-KJL-Token"="mauvais-token"}
```

## Routes disponibles du plugin

Le plugin expose les routes suivantes (préfixe `/cad/`) :

| Route | Méthode | Description |
|-------|---------|-------------|
| `/cad/health` | GET | Vérifier si le bridge est actif |
| `/cad/documents` | GET | Lister les documents DWG ouverts |
| `/cad/active_document` | GET | Informations du document actif |
| `/cad/layers` | GET | Lister les calques |
| `/cad/blocks` | GET | Lister les blocs |
| `/cad/execute` | POST | Exécuter une commande AutoCAD |
| `/cad/snapshot` | GET | Obtenir un snapshot du dessin |

**Note :** La route `/cad/status` n'existe pas. Utilisez `/cad/health` à la place.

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
**Solution :** Utiliser une route valide comme `/cad/health` ou `/cad/documents`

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
[KJL Bridge] Requête envoyée: /cad/documents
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
