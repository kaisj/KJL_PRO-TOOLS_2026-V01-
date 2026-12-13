# Guide d'installation et de dépannage du bridge AutoCAD

Ce guide décrit comment remettre en service KJL Pro Tools après un changement
de machine, une réinstallation d'AutoCAD ou une panne de connexion.

## Architecture en bref

- Le plugin C# s'exécute dans `acad.exe` et expose le bridge HTTP sur
  `http://127.0.0.1:5055/`. Il n'utilise pas AutoCAD COM.
- `npm run dev` démarre le frontend Vite et le backend Flask.
- Flask lit l'état du plugin toutes les 1 seconde. Le plugin suit les événements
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

| AutoCAD visé | Cible .NET | État de validation                                                 |
| ------------- | ---------- | ------------------------------------------------------------------- |
| 2025          | .NET 8     | Validé sur la machine d'origine                                    |
| 2026          | .NET 8     | Déclaré dans le bundle, mais à valider sur une installation 2026 |
| 2027          | .NET 10    | Bundle dédié                                                      |

Le SDK .NET n'est pas nécessaire pour lancer une DLL déjà construite. Il est
nécessaire pour reconstruire le plugin. AutoCAD LT ne remplace pas AutoCAD
complet pour la compilation ou l'exécution du bridge.

## Installer ou mettre à jour le plugin AutoCAD

Avant de copier ou mettre à jour les bundles, enregistrez vos dessins puis
fermez toutes les instances d'AutoCAD (une DLL déjà chargée est verrouillée par
Windows).

Le déploiement est désormais **100 % relatif** (fonctionne quel que soit le nom
du dossier du projet, avec espaces ou parenthèses, et détecte automatiquement
AutoCAD 2025/2026/2027 pour compiler et copier les bundles) :

- **Depuis la racine du dépôt** (recommandé) :

```powershell
.\deploy_plugin.ps1
```

ou via npm (contourne aussi une éventuelle restriction `ExecutionPolicy`) :

```powershell
npm run deploy:plugin
```

- **Si votre terminal est déjà dans le dossier `acad_plugin\`** :

```powershell
.\install_bundle.ps1
```

Options utiles :

- `-SkipBuild` : installe uniquement les DLL déjà compilées sans relancer `dotnet build`.
- `-AutoCADDir "D:\Autodesk\AutoCAD 2026"` : indique un dossier AutoCAD personnalisé si installé hors `C:\Program Files\Autodesk\`.
- Compilation manuelle éventuelle depuis la racine : `dotnet build ".\acad_plugin\KJLProToolsBridge\KJLProToolsBridge.csproj" -c Release`.



Le script installe les bundles dans
`%APPDATA%\Autodesk\ApplicationPlugins` :

| Version d'AutoCAD | Bundle installé                     |
| ----------------- | ------------------------------------ |
| 2025 et 2026      | `KJLProTools2026.bundle` (.NET 8)  |
| 2027              | `KJLProTools2027.bundle` (.NET 10) |

Redémarrez AutoCAD après l'installation; le bundle correspondant est chargé
au démarrage. Pour un premier chargement manuel ou si le chargement automatique
échoue, utilisez `NETLOAD` et choisissez la DLL de la version utilisée :

- AutoCAD 2025/2026 :
  `%APPDATA%\Autodesk\ApplicationPlugins\KJLProTools2026.bundle\Contents\KJLProToolsBridge.dll`
- AutoCAD 2027 :
  `%APPDATA%\Autodesk\ApplicationPlugins\KJLProTools2027.bundle\Contents\KJLProToolsBridge.dll`

Dans la boîte de fichiers `NETLOAD`, remplacez `%APPDATA%` par le chemin réel
du profil Windows, par exemple
`C:\Users\<utilisateur>\AppData\Roaming`.

`NETLOAD` ne remplace pas une DLL déjà chargée. Pour mettre à jour le plugin
dans une session qui l'a déjà chargé, fermez AutoCAD, relancez le script
d'installation, puis redémarrez AutoCAD. Si le script signale que le fichier
est utilisé, vérifiez qu'aucune instance AutoCAD n'est encore ouverte et
relancez-le.

## Chemins et dossiers à conserver

Le plus simple lors d'un changement de machine est de conserver ou cloner tout
le dossier du dépôt. Sur cette machine, il se trouve ici :

```text
C:\Users\jlass\PycharmProjects\KJ_Tools\kjl-pro-tools-2026_LY\kjl-pro-tools-2026\
```

Sur une autre machine, le profil utilisateur et le chemin parent peuvent
différer. Les chemins importants sont :

| Chemin                                                            | À quoi il sert                                                     | À conserver ?                                |
| ----------------------------------------------------------------- | ------------------------------------------------------------------- | --------------------------------------------- |
| Dossier racine du dépôt                                         | Frontend, backend Python, dépendances, scripts et source du plugin | Oui, ou recloner le dépôt Git               |
| `library_source\` dans le dépôt                               | Blocs DWG/DXF, documents et préférences de bibliothèque          | Oui, sauvegarder séparément                 |
| `%APPDATA%\Autodesk\ApplicationPlugins\KJLProTools2026.bundle\` | Plugin .NET pour AutoCAD 2025/2026                                  | Oui pour ces versions                         |
| `%APPDATA%\Autodesk\ApplicationPlugins\KJLProTools2027.bundle\` | Plugin .NET pour AutoCAD 2027                                       | Oui pour cette version                        |
| `.env.local` à la racine                                       | Configuration locale, notamment la clé Gemini si utilisée         | Sauvegarder de façon privée, ne pas publier |
| Dossiers contenant les dessins DWG de travail                     | Dessins AutoCAD, souvent en dehors du dépôt                       | Sauvegarder séparément                      |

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
5. Si vous devez reconstruire ou installer le plugin, suivez la section
   [Installer ou mettre à jour le plugin AutoCAD](#installer-ou-mettre-à-jour-le-plugin-autocad).
   Vérifiez que les assemblies Autodesk et le SDK .NET correspondant à la
   version visée sont installés.
6. Après l'installation du plugin, démarrez AutoCAD avec un dessin actif.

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

Après une mise à jour des routes Flask, redémarrez `main_interface.py` :
elles ne sont pas rechargées automatiquement. Après une compilation du plugin,
rechargez la DLL du bundle correspondant avec `NETLOAD` ou redémarrez AutoCAD.

## Onglet Block Colorizer

L'onglet **Block Colorizer** s'appuie sur le plugin .NET in-process du bridge,
pas sur AutoCAD COM. Il regroupe trois outils :

- **Colorizer** applique une couleur ACI ou RGB récursivement aux définitions
  des blocs sélectionnés et à leurs sous-blocs. Toutes les occurrences qui
  partagent ces définitions sont donc modifiées. Les XRefs sont ignorées; les
  modifications restent annulables avec la commande AutoCAD `UNDO`.
- **X-Ray** analyse les entités, calques et blocs imbriqués des insertions
  sélectionnées. La profondeur et le nombre de nœuds sont plafonnés pour
  protéger AutoCAD des blocs récursifs ou très volumineux.
- **Heatmap** calcule une densité spatiale réelle des insertions de blocs du
  dessin actif. L'analyse est limitée à 100 000 insertions et signale lorsque
  cette limite est atteinte.

Les outils de sélection réutilisent la sélection AutoCAD active si elle
contient des insertions de blocs; sinon AutoCAD demande de sélectionner des blocs. La
Heatmap lit le dessin sans le modifier.

## Édition des occurrences dans Block Manager

Après le scan des définitions, double-cliquez sur le nom d'un bloc dans la
liste ou sur sa carte pour ouvrir ses occurrences dans le dessin actif. La
fenêtre affiche une ligne par insertion avec son Handle, son calque, le point
d'insertion, la rotation en degrés et les échelles X/Y/Z.

Cliquez sur une ligne (ou sur **Zoom**) pour sélectionner l'insertion et
zoomer dessus dans AutoCAD. Le point d'insertion, le calque, la rotation et
les échelles sont modifiables directement et se synchronisent sans modifier
les références d'attributs. Les noms de calque doivent déjà exister dans le
dessin et les facteurs d'échelle ne peuvent pas être nuls. Les XRefs restent
consultables et zoomables, mais sont en lecture seule. Les propriétés
dynamiques du bloc sont affichées à titre d'information et ne sont pas
modifiables dans cette fenêtre.

Les cases à cocher permettent d'appliquer une rotation et/ou une échelle
uniforme à toutes les occurrences chargées ou seulement à celles cochées;
le point d'insertion est préservé. Pour identifier une insertion,
cochez-en exactement une puis utilisez **Colorer l'occurrence**. Cette
commande modifie la couleur de l'insertion uniquement; les entités internes
à couleur explicite ou réglées **ByLayer** peuvent conserver leur apparence.
Les changements de position, rotation et échelle appliquent le même
changement géométrique aux références d'attributs pour qu'elles restent
attachées au bloc; leur texte et leur couleur ne sont pas modifiés par l'onglet
**Occurrences**. La coloration ne change que la couleur de l'insertion.

L'onglet **Renumérotation & Attributs** propose un tri spatial intelligent
(gauche → droite, haut → bas, serpentins aller-retour ou le long d'une polyligne
sélectionnée dans AutoCAD via `/cad/pick_renumber_polyline`), avec un aperçu en
temps réel avant d'appliquer la séquence dans une seule transaction annulable.
**Réaligner sur définition** restaure la position, la rotation et l'échelle du
tag choisi depuis la définition du bloc tout en conservant son texte, sa couleur
et son calque.

L'onglet **Blocs Dynamiques** lit les paramètres dynamiques complets (états de
visibilité, distances, angles, symétries/flips, listes de valeurs autorisées)
et permet de les ajuster individuellement ou en lot directement dans AutoCAD.

L'onglet **Excel ↔ Handle** exporte le classeur `.xlsx` complet (`Handle`, `Bloc`,
`Calque`, `X/Y/Z`, `Rotation`, `Échelles`, `ATTR:*` et `DYN:*`) et permet de
réimporter le fichier modifié en ciblant exactement les mêmes entités AutoCAD par
leur `Handle`, avec aperçu des différences avant application.

Les champs d'occurrence se synchronisent automatiquement après une courte
pause de saisie (ou dès que le champ perd le focus); le dessin AutoCAD est
redessiné à la confirmation et la liste reçoit les valeurs renvoyées par le
bridge, sans actualisation manuelle. Le sélecteur RGB anneau/pipette est un
composant partagé entre COLORIZER, Block Manager et Layer Manager; sa dernière
couleur RGB choisie est conservée lors du passage d'un onglet à l'autre.

## Libellés automatiques des blocs

Dans **Block Counter** ou **Block Manager**, cochez un seul type de bloc puis
ouvrez **Libellés auto**. Le panneau permet de définir le préfixe, le numéro
de départ, l'incrément, le remplissage à zéro, le nom du bloc, le suffixe,
la hauteur, l'échelle, la rotation et le décalage. **Créer les libellés**
insère un MText lié à chaque occurrence du type sélectionné; **Insérer /
synchroniser** réconcilie ensuite les occurrences sans créer de doublons.

Les MText sont associés à leur insertion source au moyen de son **Handle**,
enregistré avec des XData dans le DWG. Les paramètres du groupe sont également
persistés dans le dictionnaire du dessin. Les `ObjectId` ne servent qu'aux
accès temporaires pendant une transaction et ne sont pas utilisés comme
identifiants persistants. Un Handle reste stable lors de la fermeture et de la
réouverture du même DWG; une copie ou un transfert vers un autre dessin peut
attribuer de nouveaux Handles.

Les changements de position ou de rotation des blocs suivis déclenchent une
synchronisation AutoCAD différée et regroupée (debounce de 120 ms). Les
changements de paramètres depuis le panneau sont également regroupés après
120 ms; si une mise à jour est déjà en cours, seule la dernière configuration
est envoyée ensuite. Les MText restent des entités DWG normales : les
transactions sont annulables avec `UNDO` et rétablissables avec `REDO` dans
AutoCAD. Si une insertion source est supprimée, son libellé orphelin est
conservé pour que `UNDO` puisse rétablir le lien; **Synchroniser** nettoie ces
orphelins. Après `UNDO` ou `REDO`, utilisez **Actualiser** dans le panneau pour
relire l'état du DWG. Le bouton Excel exporte le texte, la séquence, les
Handles source et libellé ainsi que les coordonnées affichées.

## Outils Polylignes, Implantation, Calepinage & Métré par Calque

L'onglet **Polylignes** prend en charge la géométrie exacte des courbes AutoCAD (`Polyline`, `Polyline2d`, `Polyline3d`, `Arc`, `Spline`, `Line`) :

- **Visual Geometry Canvas (fidélité arcs & live update)** : les segments courbes (`Bulge`) et splines sont rendus fidèlement (arcs SVG `A` exacts et échantillonnage curviligne) avec calcul exact des longueurs curvilignes et surfaces. Tant que **Surveillance Live CAD** est actif, toute modification de la polyligne dans AutoCAD met automatiquement à jour la miniature et le tableau de sommets via `/cad/get_tracked_polyline`.
- **Tableau d'implantation automatique** (`/cad/create_implantation_table`) : génère un tableau AutoCAD formaté (`Point`, `X`, `Y`, `Z`, `Cumul`, `Segment / Rayon` et ligne de synthèse) avec choix du point d'insertion dans le dessin.
- **Calepinage / répartition intelligente** (`/cad/distribute_blocks_polyline`) : répartit des blocs par **Pas fixe**, **Division égale** ou **Milieux de segments** le long de la courbe réelle (`Curve.GetPointAtDist` + `GetFirstDerivative`), avec orientation tangente automatique, décalage latéral et aperçu temps réel dans le canvas.
- **Métré dynamique par calque avec MLeader lié** (`CadTakeoffOps`, `/cad/get_layer_takeoff`, `/cad/place_takeoff_mleader`, `/cad/sync_takeoff_mleaders`) : calcule linéaires (`ml`) et surfaces (`m²`) par calque et pose des `MLeader` liés par XData (`KJL_TAKEOFF_MLEADER_V1`) qui se mettent à jour automatiquement lorsque la géométrie du calque change dans AutoCAD.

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

| Symptôme                                              | Vérification                                                                                                                                                  |
| ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Le navigateur ne peut pas joindre le port 5055         | Vérifiez qu'AutoCAD est ouvert, qu'un dessin est actif et que `KJLBRIDGE` confirme le port 5055. Si nécessaire, chargez la DLL avec `NETLOAD`.           |
| AutoCAD affiche une erreur de chargement .NET          | Vérifiez que vous utilisez le bundle de la bonne version d'AutoCAD et que le plugin a été compilé contre les assemblies Autodesk correspondantes.          |
| L'interface ne démarre pas ou Flask échoue           | Vérifiez que l'environnement `.venv` est activé, que `pip install -r requirements.txt` a réussi et consultez les messages du terminal et `flask.log`. |
| Le plugin disparaît après une mise à jour d'AutoCAD | Fermez AutoCAD, reconstruisez et réinstallez le bundle pour la nouvelle version, puis redémarrez AutoCAD.                                                    |

Ne contournez pas un avertissement de sécurité AutoCAD ou Windows pour charger
un plugin dont la provenance n'est pas vérifiée.
