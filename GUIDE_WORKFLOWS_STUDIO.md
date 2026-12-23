# Guide complet — Onglet **Workflows Studio** (KJL Pro Tools 2026)

L'onglet **Workflows Studio** permet de concevoir, simuler et exécuter des **pipelines d'automatisation AutoCAD** sous forme de graphe nodal, sans écrire de code LISP/.NET.

Chaque étape exécute une opération réelle du bridge AutoCAD (`CADService`) et transmet son résultat (handles, entités, blocs, calques, métrés, lignes de bilan) aux étapes suivantes.

---

## Nouveautés / Boosts intégrés

### 1) Commande texte → Workflow (NOUVEAU)
Une barre en haut de Workflows Studio permet de **décrire un workflow en texte** (FR/EN) pour générer automatiquement un graphe (nœuds + liens + paramètres préremplis).

- Boutons : **Aperçu / Insérer / Générer**
- Options : **Validation avant actions risquées** (ON par défaut), **Passer en simulation**
- Exemples cliquables + raccourci `Ctrl+Entrée` (générer)
- Aperçu en chips (reconnu / avertissement / non reconnu)
- La génération ne lance **aucune exécution AutoCAD** (brouillon éditable)

Exemple :
`sélectionné, blocks, "Pt", export coordonnées vers excel`

Résultat généré (MVP) :
1. **Sélection AutoCAD**
2. **Filtrer Contexte** (bloc `Pt`, type `BLOCK`)
3. **Export Excel / CSV** (mode coordonnées, `.xlsx`)

### 2) Nœud paramétrique de transformation (NOUVEAU)
Nouveau nœud **Transformer (Copier/Déplacer/Miroir/Effacer)** (`action_transform_handles`) :
- Exécution **paramétrique via API** (sans prompts AutoCAD)
- Modes : `Copier`, `Déplacer`, `Miroir`, `Effacer`
- Copie : `DX/DY/DZ` + nombre de copies
- Miroir : axe `P1/P2` + option supprimer la source
- Sortie : handles créés/modifiés (ou flux vidé en cas d'effacement) pour enchaîner le pipeline

### 3) Commande AutoCAD boostée (commande + sous-commandes)
Le nœud **Commande AutoCAD** a été amélioré :
- **Catalogue de recettes** (presets) avec recherche (commande + alias + description)
- Support des **alias AutoCAD** (ex. `CP`, `MI`, `D/DP`, `EF`, `CO`)
- Bouton **Importer .pgp** pour charger vos alias depuis un fichier `acad.pgp`
- Suggestions alias → commande canonique (`CP → _.COPY`, etc.)
- Sous-commandes / arguments plus robustes :
  - token `<ENTER>` / `<VIDE>`
  - token `<SELECTION>`
  - support compact `A;*;N` / `TOUT;*;N` (découpage automatique)

### 4) Export coordonnées amélioré
L’export Excel/CSV peut produire un tableau orienté **coordonnées** (X/Y/Z) quand le contexte le demande (ex. « export coordonnées »), avec enrichissement best-effort des positions de blocs.

### 5) Vérification avant exécution (inspirée du Studio 2027)
Le bouton **Vérifier** contrôle le graphe avant son lancement et présente un rapport lisible :
- liens cassés, ports incompatibles, identifiants manquants/dupliqués et cycles (bloquants)
- commandes/scripts vides et paramètres indispensables oubliés
- actions risquées en mode réel, avec avertissement si aucun nœud **Validation Manuelle** ne protège tous les chemins amont
- confirmation globale avant un lancement réel qui contient des actions à risque ; les nœuds de validation manuelle gardent leur pause individuelle
- l’exécution réelle est bloquée si AutoCAD est déconnecté ; la Simulation reste disponible

Les erreurs structurelles bloquent l’exécution. Les avertissements peuvent être confirmés explicitement ; cliquer sur le nom d’une étape dans le rapport la sélectionne dans le canevas.

### 6) Thèmes et fonds interactifs du canevas
Le bouton **Fond** dans les contrôles du canevas ouvre un sélecteur d’apparence :
- cinq thèmes : **Studio clair**, **Graphite**, **Aurora**, **Papier chaud** et **Menthe**
- trois motifs de fond : **Points**, **Grille** ou **Uni**
- préférences mémorisées localement sur l’appareil ; le magnétisme des nœuds reste indépendant du motif choisi

### 7) Bibliothèque d’entités DXF
Le bouton **DXF** ouvre un explorateur intégré au Workflow Studio :
- catalogue recherchable des familles de courbes, surfaces/solides, annotations, blocs/attributs et références
- correspondance entre noms DXF, classes AutoCAD et filtres réellement compris par le bridge
- propriétés géométriques usuelles documentées et échantillon d’objets (handle, type, calque, couleur, point d’ancrage) inspectable si AutoCAD est connecté
- configuration directe d’une source : type, pattern de calque, nom de bloc et limite de résultats
- le type sélectionné met à jour une source existante ou crée un nœud **Lire entités DWG**; les filtres sont également proposés dans l’inspecteur

### 8) Correctif UX
- Le scroll dans la liste **« Chaîner une étape »** ne zoome plus le canevas quand le pointeur est au-dessus du menu.

### 6) Exécution en lot multi-DWG (NOUVEAU)
Le bouton **Lot…** de la barre supérieure ouvre une fenêtre pour exécuter le workflow courant sur **plusieurs dessins déjà ouverts dans AutoCAD** (un onglet par dessin), avec point de restauration par fichier. Voir §10.

### 7) Enregistreur de macro → workflow (NOUVEAU)
Le bouton **Macro…** de la barre supérieure capture les commandes exécutées dans AutoCAD pendant un enregistrement et les transforme en étapes **Commande AutoCAD** chaînées, prêtes à être ajustées. Voir §11.

### 8) Template « Métré Blocs avec Aperçu » (NOUVEAU)
Nouveau modèle prêt à l'emploi **Métré Blocs avec Aperçu (Tableau CAD + Excel)** : compte les blocs (tout le dessin ou sélection AutoCAD ; tous, une liste ou un seul bloc), insère un tableau AutoCAD **Rapport de Comptage de Blocs** avec **colonne Aperçu** (miniature native du bloc), Nom, Quantité et Type, et exporte le métré en Excel. Voir §12.

### 9) Copie rapide de nœuds sur le canevas (NOUVEAU)
- **Alt + clic sur un nœud puis glisser** : duplique le nœud (ou toute la sélection si plusieurs nœuds sont sélectionnés) et emmène directement la copie sous le curseur.
- **Ctrl + C** : copie le ou les nœuds sélectionnés (ainsi que les liens entre eux).
- **Ctrl + V** : colle la copie à côté (+40 px par collage successif). Comme toujours, `Ctrl + Z` annule.

### 10) Tâches combinées dans la commande texte (NOUVEAU)
La commande texte enchaîne plusieurs tâches dans une seule phrase (séparées par virgule, `et`, `puis`, ou même collées avec un verbe conjugué du type « colorie-les… »). Le tableau AutoCAD sait aussi générer un **tableau de coordonnées** avec des colonnes séparées **N° / X / Y / Z** (chaque coordonnée dans sa propre colonne, format 3 décimales) quand la phrase le demande.

Exemple :
`chercher les blocs *pt*, colorise en vert et insère tableau de coordonnées dans autocad`

Workflow généré :
1. **Chercher bloc « *pt* »** (joker sur les blocs)
2. **Coloriser Blocs** (couleur vert = ACI 3, appliquée aux blocs réellement trouvés en amont)
3. **Tableau des coordonnées** (titre `TABLEAU DES COORDONNÉES`, colonnes `N°`, `X`, `Y`, `Z`, insertion par clic dans AutoCAD)

Formulations reconnues : `colorise` / `colorie` / `coloriser` / `mettre en vert`, `insère` / `insérer` / `ajoute un tableau de coordonnées`, `sans cliquer` (insertion au centre de la vue) ou `aux coordonnées X,Y` (placement précis).

---

## 1. Vue d'ensemble de l'interface

L'espace de travail est organisé en 6 zones :

1. **Barre supérieure (Contrôle & Exécution)**
   - Afficher/masquer la palette
   - Nom du workflow (éditable), compteur `étapes · liens · fichier DWG`
   - **Modèles & Pipelines** (modèles prêts, pipelines sauvegardés, recherche, favoris, insertion `+`)
   - **Sauvegarder / Sauvegarder sous… / Importer / Exporter** (`.kjlflow.json`)
   - Mode **Simulation** / **AutoCAD Réel**
   - **Lot…** (exécution multi-DWG, voir §10)
   - **Macro…** (enregistreur de macro → workflow, voir §11)
   - **Simuler / Exécuter / Arrêter**

2. **Commande workflow (Texte → Graphe)** *(nouveau)*
   - Saisie texte d'une suite d'actions
   - **Aperçu / Insérer / Générer**
   - Options de sécurité/génération
   - Aperçu des étapes détectées + avertissements

3. **Palette gauche (Blocs de traitement)**
   - Nœuds par familles : **Sources & Lecture**, **Actions AutoCAD**, **Logique & Contrôle**, **Sorties & Livrables**
   - Clic pour ajouter un nœud
   - En-tête **Blocs de traitement** repliable, ainsi que chaque famille (état mémorisé localement)
   - **Sync DWG** (calques/blocs/types de ligne selon contexte)

4. **Canevas nodal (centre)**
   - Pan/zoom, grille magnétique, connexions par glisser-déposer
   - Menu rapide `+` sur les sorties pour chaîner une étape
   - Mini-carte, auto-layout, mode de liens (courbe/ortho)

5. **Inspecteur d'étape (droite)**
   - Paramètres du nœud sélectionné
   - Champs contextuels (calques, blocs, couleurs, commandes, etc.)
   - Aperçu du dernier résultat du nœud

6. **Journal d'exécution (bas)**
   - Statut par étape, durée, nombre d'éléments, messages
   - Bouton **Annuler les modifications** (quand des actions réversibles ont été mémorisées)

---

## 2. Générer un workflow depuis une commande texte (Hybride + Auto-apprentissage)

### Architecture à 2 étages + Distillation
1. **Étage 1 (Local déterministe < 5 ms)** : couvre les **27 nœuds du catalogue**, l'extraction de paramètres (calques, blocs `*`/`ou`, couleurs ACI/noms/RGB, déplacements `dx/dy`, nombre de copies, pas de calepinage, préfixes/départ d'attributs, commandes/alias AutoCAD), la correspondance approximative (tolérance aux fautes) et vos règles mémorisées.
2. **Étage 2 (Hybride IA Gemini serveur)** : si l'option **Hybride IA** est cochée (ou via le bouton **IA**), les requêtes complexes ou non reconnues sont analysées par le microservice serveur Gemini avec schéma JSON strict contraint aux 27 nœuds valides.
3. **Auto-apprentissage par distillation (Mémoire & Mapping v2)** : lorsqu'une commande est résolue par l'IA (ou via **+ Mémoriser graphe** / **Mémoriser en règle locale**), la recette multi-étapes est enregistrée localement. Les exécutions suivantes d'une demande identique ou proche sont résolues instantanément en local.

### Comment l'utiliser
1. Saisir une commande en haut (ex. `requête blocs "PT*", renuméroter attributs préfixe "P-", coloriser vert`)
2. Cliquer **Aperçu** (ou **IA** pour forcer l'analyse sémantique) pour vérifier les étapes, le score de confiance et le mode de résolution (`Local rapide`, `Mémoire apprise` ou `Hybride IA`)
3. Cliquer :
   - **Insérer** : ajoute au graphe actuel
   - **Générer** : remplace le graphe actuel
4. Cliquer **Mémoire & Mapping** pour gérer les règles simples ou macros multi-étapes, voir le compteur d'usage (`×N`), ou **Exporter / Importer JSON** pour partager vos règles avec l'équipe.

### Raccourci
- `Ctrl + Entrée` dans la zone de commande : **Générer**

### Exemples utiles
- `sélectionné, blocks "Pt", export coordonnées vers excel`
- `requête entités polylignes, calepiner polyligne pas 5 bloc "PT"`
- `requête blocs "PT*", renuméroter attributs préfixe "P-", coloriser vert`
- `chercher les blocs *pt*, colorise en vert et insère tableau de coordonnées dans autocad`
- `nettoyage dwg, purger blocs, zoom`

### Ce que le parser comprend en local
- **Sources** : `sélectionné`, `sélection autocad`, `requête entités`, `scanner blocs`, `lire calques`, `handles manuels`
- **Filtres & Logique** : `blocks "Pt"`, `calque ...`, `filtrer`, `condition` (`si > 5`), `pour chaque calque/bloc`, `validation/pause`
- **Actions** : `modifier propriétés`, `créer/standardiser calque`, `coloriser`, `surbrillance`, `effacer surbrillances`, `calepiner polyligne`, `renuméroter attributs`, `effacer/supprimer`, `copier`, `déplacer`, `miroir`, `purge`, `nettoyage`, `remplacer bloc`, `métré / mleaders`, `script lisp`
- **Commandes/alias** : `EF`, `E`, `CP`, `M`, `D`, `DP`, `MI`, `RO`, `EC`, `X`, `J`, `PE`, `CO`, `L`, `PL`, `LA`, `REA`, `QSAVE`, `_.COMMANDE`
- **Sorties** : `export excel/csv`, `coordonnées`, `zoom`, `tableau autocad`, `tableau de coordonnées` (colonnes N° / X / Y / Z séparées), `bilan`

### Comportements intelligents
- Ajout automatique d'une **source** si la commande commence par une action/filtre/export sans source explicite (avec avertissement)
- Ajout automatique d'une **Validation Manuelle** avant actions risquées (si option activée)
- Aucune exécution AutoCAD pendant la génération (brouillon éditable, testable en Simulation)

---

## 3. Manipuler le graphe nodal

### Navigation
- **Pan** : clic-glisser dans le vide
- **Zoom** : molette (centrée sur le curseur) ou boutons `+ / -`
- **Ajuster** : recentre le graphe
- **Organiser** : auto-layout (réordonne les nœuds)
- **Courbe / Ortho** : style des liens
- **Mini-carte** : navigation rapide

### Nœuds et liens
- **Déplacer un nœud** : glisser-déposer (grille magnétique)
- **Connecter** : tirer d'un port de sortie vers un port d'entrée
- **Chaîner une étape** : bouton `+` au survol d'un port de sortie (menu de nœuds)
- **Supprimer un lien** : clic sur le lien puis `Suppr` / bouton croix
- **Désactiver un nœud** : icône œil / inspecteur
- **Supprimer un nœud** : corbeille / inspecteur

### Statuts visuels
- `En attente / En file` : neutre
- `Exécution` : bordure active + animation
- `Validation requise` : pause manuelle (bannière ambre)
- `Succès` : vert + durée / nombre traité
- `Ignoré / branche non prise` : atténué
- `Erreur` : rouge + message dans inspecteur/journal

---

## 4. Catalogue des nœuds (résumé pratique)

### A. Sources & Lecture
- **Requête Entités DWG** : lit les entités du dessin (calque/type/nom bloc/limite)
- **Sélection AutoCAD** : récupère la sélection courante
- **Scanner les Blocs** : inventaire/métré des blocs — portée *tout le dessin* ou *sélection lancée dans AutoCAD*, filtre *tous les blocs*, *liste de blocs* (noms séparés par des virgules, jokers `*` acceptés) ou *un seul bloc* (xrefs en option)
- **Lire Calques & Métré** : calques + métrés (option)
- **Handles Manuels** : injecte une liste de handles

### B. Actions AutoCAD
- **Modifier Propriétés** : calque/couleur/type de ligne/épaisseur/échelle (sur handles du flux)
- **Standardiser Calque** : crée/met à jour un calque
- **Coloriser Blocs** : applique une couleur aux blocs ciblés
- **Surbrillance Blocs / Effacer Surbrillances** : halos visuels de contrôle
- **Nettoyage DWG** : audit/overkill/purge/objets vides...
- **Purger Blocs Inutilisés** : aperçu ou purge
- **Remplacer Blocs** : substitution de blocs (avec options de conservation)
- **Transformer (Copier/Déplacer/Miroir/Effacer)** *(nouveau)* : transformation paramétrique sur handles
- **Commande AutoCAD** *(boostée)* : commande + sous-commandes, presets, alias PGP, capture
- **Macro / Script LISP** : exécution scriptée
- **Calepiner Polyligne** : distribution de blocs le long d'une polyligne
- **Métré & MLeaders** : métrés + synchronisation MLeaders
- **Éditer Attributs** : renumérotation / valeurs / préfixes-suffixes

### C. Logique & Contrôle
- **Filtrer Contexte** : filtre bloc/calque/type/occurrences
- **Condition / Branche** : route `Oui / Non`
- **Boucle Calque / Bloc** : itération par groupe
- **Validation Manuelle** : pause avant action critique

### D. Sorties & Livrables
- **Zoom AutoCAD** : cadre la vue sur le premier handle
- **Tableau AutoCAD** : table native dans le DWG (option **colonne Aperçu** avec miniatures des blocs)
- **Export Excel / CSV** : export du contexte (dont mode coordonnées)
- **Bilan & Synthèse** : résumé final dans le journal

---

## 5. Commande AutoCAD + alias PGP (détails utiles)

### Pourquoi utiliser ce nœud
Le nœud **Commande AutoCAD** est idéal pour les séquences interactives ou spécifiques AutoCAD (purge, pedit, join, pastespec, etc.) avec sous-commandes.

### Fonctionnalités clés
- Recherche de recettes (presets) par nom/commande/alias
- Insertion rapide des tokens d'arguments :
  - `<SELECTION>` : injecte les handles du flux
  - `<ENTER>` : validation/ligne vide
- Arguments multi-lignes (une réponse par ligne)
- Mode de sélection : `PickFirst` / `Aucune`
- Mode de capture : `Fusion / Créés / Modifiés / Entrée`

### Import `.pgp` (aliases)
Dans l'inspecteur du nœud **Commande AutoCAD** :
1. Cliquer **Importer .pgp**
2. Sélectionner votre fichier (ex. `acad.pgp`)
3. Les alias détectés sont chargés pour ce nœud
4. Taper un alias (`CP`, `MI`, `D`...) pour voir la correspondance et appliquer la commande canonique

> Le fichier PGP sert de **catalogue d'alias**. L'exécution utilise la commande/les arguments définis dans le nœud.

---

## 6. Nœud Transformer (Copier/Déplacer/Miroir/Effacer) — détails

### Quand l'utiliser
À privilégier pour les automatisations **reproductibles** (sans interaction) :
- copier/déplacer des objets détectés par le workflow
- miroir selon un axe connu
- suppression ciblée d'objets du flux

### Paramètres
- **Copier** : `DX, DY, DZ`, `Nombre de copies`
- **Déplacer** : `DX, DY, DZ`
- **Miroir** : `Axe P1 (X,Y)`, `Axe P2 (X,Y)`, `Supprimer la source`
- **Effacer** : supprime les entités du flux

### Entrées / sorties
- Entrée : `handles` / entités du flux amont
- Sortie :
  - copie/miroir (sans suppression source) : nouveaux handles créés
  - déplacer/miroir (source supprimée) : handles transformés
  - effacer : flux vidé

### Limite d'annulation
- L'annulation automatique peut supprimer les **entités créées** (copies/miroirs) si enregistrées.
- Les transformations destructives géométriques (déplacer/effacer/miroir avec suppression source) ne sont pas entièrement restaurables automatiquement (pas d'undo géométrique complet).
- Pour revenir à l'état complet du fichier avant l'exécution, utiliser le **point de restauration DWG** (bouton « Restaurer le DWG » dans le journal, voir §8).

---

## 7. Export coordonnées (Excel/CSV)

Le nœud **Export Excel / CSV** peut exporter des colonnes orientées coordonnées :
- `Index, Handle, Type, Bloc, Calque, X, Y, Z`

Cas typique :
- `Sélection AutoCAD` → `Filtrer Contexte (blocks "Pt")` → `Export Excel / CSV`

Le mode coordonnées est activé automatiquement dans les cas prévus (ex. commande texte contenant « coordonnées »), et l’export tente d’enrichir les positions via le bridge AutoCAD.

---

## 8. Sécurité, simulation et bonnes pratiques

### Simulation d'abord
- Utiliser **Simulation** pour valider la logique (filtres, branchements, nœuds générés par texte)
- Passer en **AutoCAD Réel** ensuite

### Actions risquées
- Effacer, purge, nettoyage, remplacement, commandes destructives : ajouter une **Validation Manuelle** avant
- L'option du générateur texte peut l'insérer automatiquement

### Annulation des modifications
- Certaines actions (ex. modification de propriétés) enregistrent un état pour restauration
- Les copies créées par transformation peuvent être supprimées lors du revert (si tracées)

### Point de restauration DWG automatique
- Avant chaque exécution **réelle** (hors Simulation) d'un workflow qui peut modifier le dessin (nœuds `action_*` ou `Tableau CAD` actifs), le serveur copie automatiquement le `.dwg` / `.dxf` actif dans `.kjl_cache/workflow_backups/`.
- Un workflow qui ne lit que des données (sources, filtres, exports, simulation) ne crée pas de sauvegarde inutile.
- Le journal affiche une ligne « Point de restauration » puis un bouton vert **Restaurer le DWG** : il remet le fichier sur le disque dans l'état d'avant l'exécution (plus complet que l'annulation des propriétés).
- Seuls les **20 derniers** points de restauration sont conservés ; les plus anciens sont supprimés automatiquement.
- La restauration remplace le fichier sur le disque : si le dessin est ouvert dans AutoCAD, **fermez-le sans enregistrer puis rouvrez-le** pour voir la version restaurée. Si Windows verrouille le fichier, l'app propose de fermer le dessin et de réessayer.
- Si la sauvegarde échoue (dessin jamais enregistré, serveur indisponible…), un avertissement s'affiche et le workflow s'exécute quand même, sans filet.

### Conseils de fiabilité
- Filtrer tôt (bloc/calque/type) avant les actions en lot
- Sur gros DWG, limiter les résultats (`maxResults`) en amont
- Pour les commandes AutoCAD complexes, préférer les variantes `_.-COMMANDE` (moins de boîtes de dialogue)
- Tester les prompts générés en mode Simulation avant exécution réelle

---

## 9. Sauvegarde, partage et réutilisation

- **Titre du workflow** : le nom s'affiche et se modifie directement dans la barre supérieure, avec un badge d'état **Non enregistré / Enregistré / Modèle prédéfini** pour distinguer chaque workflow d'un coup d'œil. Le titre et son badge sont aussi rappelés en haut à droite du canevas.
- **Titre automatique** : un workflow généré depuis le texte reçoit un titre lisible déduit des étapes (ex. `Blocs *pt* · Vert · Tableau coordonnées`). Le champ **Titre du workflow** de l'aperçu permet de le renommer avant de générer.
- **Générer + modèle** : génère le graphe et l'enregistre aussitôt dans **Mes modèles enregistrés** (modèle épinglé en favori).
- **Sauvegarder / Sauvegarder sous…** : stocke les workflows dans l'app ; `Sauvegarder sous…` crée un nouveau modèle réutilisable (nom, catégorie métier, description, épinglage).
- **Exporter / Importer** : fichiers `.kjlflow.json` (partage/archivage)
- **Insérer** un modèle/pipeline existant dans le graphe courant via le menu `Modèles & Pipelines` (`+`)
- Les workflows générés depuis texte peuvent être renommés puis sauvegardés comme modèles internes d'équipe

---

## 10. Exécution en lot multi-DWG

Le mode **Lot** applique le workflow courant à plusieurs dessins sans les ouvrir un par un.

### Comment l'utiliser
1. Cliquer **Lot…** dans la barre supérieure (à côté de Exécuter / Simuler).
2. La fenêtre liste les **dessins déjà ouverts** dans AutoCAD : cocher ceux à traiter (tous cochés par défaut), filtrer par nom, ou ajouter un nom manuellement (utile en Simulation si AutoCAD est hors ligne).
3. Choisir les options :
   - **Continuer le lot si un dessin échoue** (activé par défaut)
   - **Revenir au dessin initialement actif à la fin du lot** (activé par défaut)
4. Cliquer **Lancer sur N dessin(s)**.

### Déroulement pour chaque dessin
1. **Activation** du dessin dans AutoCAD (onglet basculé automatiquement).
2. **Point de restauration** du fichier (en mode réel, si le workflow modifie le dessin et que le fichier est enregistré sur le disque).
3. **Exécution** du pipeline sur ce dessin (le journal et le graphe affichent l'avancement sur le dessin en cours).
4. Enchaînement sur le dessin suivant.

La fenêtre affiche la progression et, pour chaque dessin : statut (En attente / Activation / Sauvegarde / Exécution / Réussi / Erreur / Arrêté / Ignoré), durée, nombre d'étapes, message d'erreur éventuel et bouton **Restaurer** si un point de restauration a été créé.

### Points importants
- **Dessins déjà ouverts uniquement** : le lot bascule entre les onglets du dessin ouvert dans AutoCAD ; il n'ouvre pas de fichiers depuis le disque.
- **Enregistrement** : si le workflow modifie le dessin et que vous voulez sauvegarder, incluez une commande d'enregistrement (ex. `QSAVE`) dans le pipeline. Sinon, les modifications restent non enregistrées dans chaque onglet.
- **Sécurité / annulation** : en lot, l'annulation « Annuler (n) » par entités n'est pas utilisée (elle agirait sur un mauvais dessin). L'annulation se fait **par dessin** via le bouton **Restaurer** de chaque ligne (remise du `.dwg` dans l'état d'avant le lot ; fermer puis rouvrir le dessin dans AutoCAD pour voir la version restaurée).
- **Dessin non enregistré** : pas de point de restauration possible ; un avertissement s'affiche pour cette ligne.
- **Validation manuelle** : si le workflow contient une étape *Validation Manuelle*, le lot se met en pause et affiche la bannière de validation (dans la fenêtre Lot et dans le Studio) avec le nom du dessin concerné.
- **Arrêt** : le bouton **Arrêter le lot** (ou Arrêter dans la barre) stoppe après l'étape en cours ; les dessins non traités passent en « Ignoré ».
- **Mode Simulation** : le pipeline est simulé pour chaque dessin sélectionné, sans activer ni modifier les dessins.
- La fenêtre peut être fermée pendant l'exécution : le lot continue et reste visible via le journal.

---

## 11. Enregistreur de macro → workflow

L'enregistreur capture les commandes que vous exécutez réellement dans AutoCAD et les convertit en un workflow éditable.

### Comment l'utiliser
1. Cliquer **Macro…** dans la barre supérieure (bouton rouge, à côté de Lot…).
2. Cliquer **Démarrer l'enregistrement** : le voyant **REC** et un chronomètre s'affichent, avec la liste des commandes captées en direct.
3. Retourner dans AutoCAD et effectuer vos commandes normalement (ligne de commande, ruban, outils).
4. Revenir dans la fenêtre et cliquer **Arrêter** : la liste passe en revue éditable.

### Revue avant génération
Pour chaque commande captée, vous pouvez :
- **Cocher / décocher** l'étape pour l'inclure ou l'exclure du workflow ;
- Modifier le **nom de commande** (normalisé en `_.COMMANDE` pour fonctionner en version française ou anglaise) ;
- Modifier les **arguments / sous-commandes** (1 ligne = 1 réponse AutoCAD, `<ENTER>` pour valider) ;
- Supprimer une ligne.

Repères affichés par ligne : **recette reconnue** (arguments préremplis), **Arguments non captés**, **Interactif** ou **Destructif**. Les commandes à boîte de dialogue connues (ex. `PURGE`, `HATCH`, `LAYER`) sont automatiquement converties en variante ligne de commande (`-PURGE`, `-HATCH`, `-LAYER`…).

### Génération du workflow
- **Destination** : *Remplacer le graphe actuel* ou *Ajouter à la suite du graphe* (les étapes sont chaînées automatiquement et insérées après les nœuds existants).
- **Validation manuelle** : une étape *Validation Manuelle* peut être ajoutée avant la macro (cochée d'office si une commande destructive a été captée).
- Le workflow généré s'appelle `Macro AutoCAD HH:MM`, reste un brouillon éditable et **ne lance aucune exécution AutoCAD** lors de la génération.

### Ce qui est capté (et ce qui ne l'est pas)
- **Capté** : le nom de chaque commande exécutée dans AutoCAD (global, hors commandes internes du plugin), avec le dessin, le calque courant et l'heure. Le plugin conserve les **25 dernières** commandes ; l'app les relève chaque seconde pendant l'enregistrement.
- **Non capté** : les réponses aux invites (sélection d'objets, coordonnées, options). Les recettes connues (QSAVE, AUDIT, -PURGE, ZOOM, etc.) fournissent des arguments par défaut à adapter.
- L'enregistrement **ne modifie pas le dessin**. Fermer la fenêtre arrête l'enregistrement.
- Si le pont AutoCAD est momentanément injoignable, un avertissement s'affiche et la capture reprend automatiquement dès le rétablissement.

### Bon usage
- Enregistrez une action simple et reproductible (ex. `-PURGE` → `AUDIT` → `QSAVE`), puis **testez en Simulation** avant l'exécution réelle.
- Pour les commandes interactives (sélection, points), complétez les arguments ou préférez les nœuds dédiés (Transformer, Modifier Propriétés, Purger Blocs…).
- Le workflow généré peut ensuite être sauvegardé, exporté en `.kjlflow.json` ou exécuté en **lot multi-DWG**.

---

## 12. Template « Métré Blocs avec Aperçu »

Le modèle **Métré Blocs avec Aperçu (Tableau CAD + Excel)** (catégorie *Métré & Livrables*, menu `Modèles prêts à l'emploi` ou barre de commandes) produit le métré des blocs et deux livrables : un tableau AutoCAD avec aperçu et un fichier Excel.

### Ce que fait le modèle
1. **Scanner les Blocs** : lit et compte les occurrences de blocs.
2. **Filtrer Contexte** : ne garde que les blocs présents au moins une fois.
3. **Tableau AutoCAD** : insère le tableau **Rapport de Comptage de Blocs** avec les colonnes **Aperçu** (miniature native du bloc), **Nom du Bloc**, **Quantité** et **Type** (*Simple* / *Dynamique*).
4. **Export Excel** : génère le métré `.xlsx` (colonnes Bloc, Quantite, Type) ; le tableau et l'Excel peuvent être utilisés ensemble ou séparément (désactiver un nœud pour ne garder que l'autre).

### Choisir la portée et les blocs (inspecteur du nœud Scanner les Blocs)
- **Portée du métré** :
  - *Tout le dessin* : scan global de tous les calques/espaces ;
  - *Sélection lancée dans AutoCAD* : AutoCAD demande de sélectionner les blocs (ou utilise la présélection active). Les XRefs ne sont pas incluses dans ce mode.
- **Blocs à compter** :
  - *Tous les blocs* ;
  - *Liste de blocs* : noms séparés par des virgules, jokers acceptés (ex. `PORTE_90, FENETRE_*, PT_*`) ;
  - *Un seul bloc* : choisir le bloc dans la liste déroulante ou saisir son nom exact.

### Colonne Aperçu du tableau AutoCAD
Dans l'inspecteur du nœud **Tableau AutoCAD**, cocher **Colonne « Aperçu » avec miniature du bloc** (activée dans le modèle) et personnaliser au besoin l'en-tête (*Aperçu*). La miniature est la définition native du bloc du dessin, ajustée automatiquement à la cellule. Si un bloc ne peut pas être affiché (ex. nom introuvable, XRef), la cellule affiche `—` sans bloquer l'insertion. Le plugin AutoCAD (`KJLProToolsBridge`) doit être à jour.

### Bon usage
- Le tableau est inséré par **pointage manuel** dans AutoCAD par défaut (ou en choisissant une position dans l'inspecteur).
- Vérifier le résultat en **Simulation** avant l'exécution réelle ; en cas de doute sur un gros dessin, commencer par *Un seul bloc* ou une *Liste de blocs*.
- Pour n'avoir que l'Excel, désactiver le nœud **Tableau AutoCAD** ; pour n'avoir que le tableau, désactiver le nœud **Export Excel**.

---

## 13. Dépannage rapide

- **Le prompt génère un workflow incomplet** : cliquer **Aperçu**, lire les avertissements, puis compléter dans l'inspecteur.
- **Le scroll du menu « Chaîner une étape » zoomait la vue** : corrigé (le menu capture la molette).
- **Une commande AutoCAD se bloque** : vérifier les sous-commandes (`<ENTER>`, options manquantes), utiliser une variante `-` (ligne de commande) si possible.
- **L’alias PGP ne s’applique pas** : importer un `.pgp` valide puis cliquer l’alias détecté pour appliquer la commande canonique.
- **L’export coordonnées n’a pas toutes les XYZ** : dépend des données disponibles dans le flux/source et du contexte DWG (enrichissement best-effort).
- **Le lot ne trouve aucun dessin** : vérifier qu'AutoCAD est connecté et que les dessins sont ouverts ; sinon ajouter les noms manuellement (Simulation) ou actualiser la liste.
- **L’enregistreur de macro ne capte rien** : vérifier que le pont AutoCAD est connecté, que l'enregistrement est bien en cours, et que des commandes ont été exécutées entre Démarrer et Arrêter (hors commandes internes KJL).
- **La colonne Aperçu affiche « — »** : vérifier que le plugin AutoCAD a été redéployé (`npm run deploy:plugin`) puis relancé AutoCAD ; les blocs XRef et les définitions introuvables n'ont pas de miniature.
- **Le métré ne trouve aucun bloc** : en mode *Sélection*, vérifier que la sélection contient bien des blocs (INSERT) ; en mode *Liste/Un seul bloc*, vérifier l'orthographe exacte ou utiliser un joker (`*`).
