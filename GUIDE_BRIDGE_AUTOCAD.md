# Guide d'installation et de dépannage du bridge AutoCAD

Ce guide décrit comment remettre en service KJL Pro Tools après un changement
de machine, une réinstallation d'AutoCAD ou une panne de connexion.

## Architecture en bref

- Le plugin C# s'exécute dans `acad.exe` et expose le bridge HTTP sur
  `http://127.0.0.1:5055/`. Il n'utilise pas AutoCAD COM.
- `npm run dev` démarre le frontend Vite et le backend Flask.
- Flask lit l'état du plugin toutes les 500 ms. Le plugin suit les événements
  AutoCAD et publie le dessin actif, les commandes et l'état de sauvegarde.
- AutoCAD LT n'est pas pris en charge par ce plugin in-process.

## Prérequis

Pour utiliser l'application :

- Windows et une version complète d'AutoCAD compatible.
- Node.js avec npm.
- Python 3.12. Vérifiez la version réellement utilisée avec
  `python --version`; activer un environnement virtuel peut sélectionner une
  autre version que celle configurée dans PyCharm ou installée par défaut.

Pour reconstruire le plugin .NET, il faut aussi le SDK .NET correspondant et
les assemblies managées de la version complète d'AutoCAD installée. Les cibles
du projet sont :

| AutoCAD visé | Cible .NET | État de validation |
| --- | --- | --- |
| 2025 | .NET 8 | Validé sur la machine d'origine |
| 2026 | .NET 8 | Déclaré dans le bundle, mais à valider sur une installation 2026 |
| 2027 | .NET 10 | Bundle dédié |

Le SDK .NET n'est pas nécessaire pour lancer une DLL déjà construite. Il est
nécessaire pour reconstruire le plugin. AutoCAD LT ne remplace pas AutoCAD
complet pour la compilation ou l'exécution du bridge.

## Chemins et dossiers à conserver

Le plus simple lors d'un changement de machine est de conserver ou cloner tout
le dossier du dépôt. Sur cette machine, il se trouve ici :

```text
C:\Users\jlass\PycharmProjects\KJ_Tools\kjl-pro-tools-2026_LY\kjl-pro-tools-2026\
```

Sur une autre machine, le profil utilisateur et le chemin parent peuvent
différer. Les chemins importants sont :

| Chemin | À quoi il sert | À conserver ? |
| --- | --- | --- |
| Dossier racine du dépôt | Frontend, backend Python, dépendances, scripts et source du plugin | Oui, ou recloner le dépôt Git |
| `library_source\` dans le dépôt | Blocs DWG/DXF, documents et préférences de bibliothèque | Oui, sauvegarder séparément |
| `%APPDATA%\Autodesk\ApplicationPlugins\KJLProTools2026.bundle\` | Plugin .NET pour AutoCAD 2025/2026 | Oui pour ces versions |
| `%APPDATA%\Autodesk\ApplicationPlugins\KJLProTools2027.bundle\` | Plugin .NET pour AutoCAD 2027 | Oui pour cette version |
| `.env.local` à la racine | Configuration locale, notamment la clé Gemini si utilisée | Sauvegarder de façon privée, ne pas publier |
| Dossiers contenant les dessins DWG de travail | Dessins AutoCAD, souvent en dehors du dépôt | Sauvegarder séparément |

`library_source\` contient des fichiers et états locaux qui ne sont pas tous
versionnés par Git. Une copie du dépôt depuis GitHub ne remplace donc pas une
sauvegarde de cette bibliothèque. De même, les dessins enregistrés dans
`Documents` ou ailleurs ne sont pas automatiquement sauvegardés avec le
projet.

Les dossiers `.venv312\`, `node_modules\`, `dist\`,
`acad_plugin\KJLProToolsBridge\bin\` et
`acad_plugin\KJLProToolsBridge\obj\` sont générés et peuvent être recréés avec
les étapes ci-dessous; ils ne sont pas nécessaires dans une sauvegarde. Les
bundles installés sous `%APPDATA%` sont distincts du dépôt : le script
`install_bundle.ps1` les copie dans cet emplacement.

## Installation sur une nouvelle machine

1. Récupérez le dépôt complet et ouvrez un terminal à sa racine.
2. Installez les dépendances Python dans un environnement virtuel :

   ```powershell
   py -3.12 -m venv .venv312
   .\.venv312\Scripts\Activate.ps1
   python --version
   python -m pip install -r requirements.txt
   ```

   La commande `python --version` doit afficher Python 3.12.x. Utilisez un
   nouveau dossier d'environnement si `.venv` existe déjà avec une autre
   version de Python.

3. Installez les dépendances du frontend :

   ```powershell
   npm install
   ```

4. Si les fonctions d'IA sont utilisées, configurez localement la clé
   `GEMINI_API_KEY` dans `.env.local`. Ne copiez pas cette clé dans le dépôt.
5. Si le plugin doit être reconstruit, installez la version complète d'AutoCAD
   visée, le SDK .NET requis et vérifiez que les assemblies Autodesk sont
   présentes. Lancez ensuite depuis la racine :

   ```powershell
   dotnet build .\acad_plugin\KJLProToolsBridge\KJLProToolsBridge.csproj -c Release
   .\acad_plugin\install_bundle.ps1
   ```

   Le script d'installation copie les deux bundles dans
   `%APPDATA%\Autodesk\ApplicationPlugins`. Il attend les sorties de build
   .NET 8 et .NET 10; il faut donc disposer des assemblies AutoCAD requises pour
   les deux cibles, ou installer manuellement uniquement le bundle déjà compilé
   correspondant à sa version d'AutoCAD.

6. Démarrez ou redémarrez AutoCAD. Le bundle correspondant se charge au
   démarrage. Si AutoCAD était déjà ouvert, chargez la DLL correspondante avec
   `NETLOAD` :

   - AutoCAD 2025/2026 :
     `%APPDATA%\Autodesk\ApplicationPlugins\KJLProTools2026.bundle\Contents\KJLProToolsBridge.dll`
   - AutoCAD 2027 :
     `%APPDATA%\Autodesk\ApplicationPlugins\KJLProTools2027.bundle\Contents\KJLProToolsBridge.dll`

   Dans AutoCAD, tapez `NETLOAD`, appuyez sur Entrée, puis sélectionnez le
   chemin de la DLL. Dans la boîte de sélection, remplacez `%APPDATA%` par le
   chemin réel du profil Windows, par exemple
   `C:\Users\<utilisateur>\AppData\Roaming`. Utilisez uniquement le bundle
   correspondant à la version d'AutoCAD; ne chargez pas la DLL .NET 10 dans
   AutoCAD 2025.

## Démarrer et vérifier l'application

1. Laissez AutoCAD ouvert avec un dessin actif et le plugin chargé.
2. À la racine du dépôt, activez l'environnement Python si nécessaire puis
   lancez :

   ```powershell
   .\.venv312\Scripts\Activate.ps1
   npm run dev
   ```

   Le script démarre Vite sur le port 3000 et Flask dans le même terminal.
   Ouvrez `http://localhost:3000` et gardez le terminal ouvert pendant
   l'utilisation. `Ctrl+C` arrête les serveurs de développement.
3. Dans AutoCAD, lancez la commande `KJLBRIDGE`. Elle affiche le port, l'état,
   le dessin actif et le PID d'AutoCAD.
4. Ouvrez `http://127.0.0.1:5055/cad/state` dans un navigateur. Une réponse
   saine ressemble à ceci :

   ```json
   {
     "connected": true,
     "cad_state": "ready",
     "active_document": "test1.dwg",
     "active_commands": [],
     "is_saving": false
   }
   ```

   `cad_state` peut être momentanément `busy` pendant une commande AutoCAD
   active, notamment pendant l'exécution de `KJLBRIDGE`. Vérifiez à nouveau
   l'endpoint après la fin de la commande.

5. Pour un diagnostic supplémentaire, AutoCAD étant ouvert, lancez à la racine :

   ```powershell
   python .\connection-test.py
   ```

## Après désinstallation ou réinstallation d'AutoCAD

Les bundles sont installés dans le profil Windows de l'utilisateur, sous
`%APPDATA%\Autodesk\ApplicationPlugins`; ils peuvent donc rester présents
après la désinstallation d'AutoCAD.

- Si vous réinstallez la même version complète d'AutoCAD, démarrez-la et
  vérifiez `KJLBRIDGE` ainsi que l'endpoint `/cad/state`.
- Si le plugin ne se charge pas, fermez AutoCAD, reconstruisez le bundle à
  partir des assemblies de cette installation, relancez
  `install_bundle.ps1`, puis redémarrez AutoCAD.
- Si vous désinstallez définitivement le plugin, fermez AutoCAD puis supprimez
  uniquement les dossiers `KJLProTools2026.bundle` et
  `KJLProTools2027.bundle` dans `%APPDATA%\Autodesk\ApplicationPlugins`.
  Ne supprimez pas le dossier `ApplicationPlugins` entier : d'autres
  extensions Autodesk peuvent s'y trouver.

## Dépannage rapide

| Symptôme | Vérification |
| --- | --- |
| Le navigateur ne peut pas joindre le port 5055 | Vérifiez qu'AutoCAD est ouvert, qu'un dessin est actif et que `KJLBRIDGE` confirme le port 5055. Si nécessaire, chargez la DLL avec `NETLOAD`. |
| AutoCAD affiche une erreur de chargement .NET | Vérifiez que vous utilisez le bundle de la bonne version d'AutoCAD et que le plugin a été compilé contre les assemblies Autodesk correspondantes. |
| L'interface ne démarre pas ou Flask échoue | Vérifiez que l'environnement `.venv` est activé, que `pip install -r requirements.txt` a réussi et consultez les messages du terminal et `flask.log`. |
| Le plugin disparaît après une mise à jour d'AutoCAD | Fermez AutoCAD, reconstruisez et réinstallez le bundle pour la nouvelle version, puis redémarrez AutoCAD. |

Ne contournez pas un avertissement de sécurité AutoCAD ou Windows pour charger
un plugin dont la provenance n'est pas vérifiée.
