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

---

## 1. Vue d'ensemble de l'interface

L'espace de travail est organisé en 6 zones :

1. **Barre supérieure (Contrôle & Exécution)**
   - Afficher/masquer la palette
   - Nom du workflow (éditable), compteur `étapes · liens · fichier DWG`
   - **Modèles & Pipelines** (modèles prêts, pipelines sauvegardés, recherche, favoris, insertion `+`)
   - **Sauvegarder / Sauvegarder sous… / Importer / Exporter** (`.kjlflow.json`)
   - Mode **Simulation** / **AutoCAD Réel**
   - **Vérifier** le graphe et les risques avant lancement
   - **DXF** : explorer, inspecter et configurer les types de géométrie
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
- `nettoyage dwg, purger blocs, zoom`

### Ce que le parser comprend en local
- **Sources** : `sélectionné`, `sélection autocad`, `requête entités`, `scanner blocs`, `lire calques`, `handles manuels`
- **Filtres & Logique** : `blocks "Pt"`, `calque ...`, `filtrer`, `condition` (`si > 5`), `pour chaque calque/bloc`, `validation/pause`
- **Actions** : `modifier propriétés`, `créer/standardiser calque`, `coloriser`, `surbrillance`, `effacer surbrillances`, `calepiner polyligne`, `renuméroter attributs`, `effacer/supprimer`, `copier`, `déplacer`, `miroir`, `purge`, `nettoyage`, `remplacer bloc`, `métré / mleaders`, `script lisp`
- **Commandes/alias** : `EF`, `E`, `CP`, `M`, `D`, `DP`, `MI`, `RO`, `EC`, `X`, `J`, `PE`, `CO`, `L`, `PL`, `LA`, `REA`, `QSAVE`, `_.COMMANDE`
- **Sorties** : `export excel/csv`, `coordonnées`, `zoom`, `tableau autocad`, `bilan`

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
- **Scanner les Blocs** : inventaire des blocs (et xrefs en option)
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
- **Tableau AutoCAD** : table native dans le DWG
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

### Conseils de fiabilité
- Filtrer tôt (bloc/calque/type) avant les actions en lot
- Sur gros DWG, limiter les résultats (`maxResults`) en amont
- Pour les commandes AutoCAD complexes, préférer les variantes `_.-COMMANDE` (moins de boîtes de dialogue)
- Tester les prompts générés en mode Simulation avant exécution réelle

---

## 9. Sauvegarde, partage et réutilisation

- **Sauvegarder / Sauvegarder sous…** : stocke les workflows dans l'app
- **Exporter / Importer** : fichiers `.kjlflow.json` (partage/archivage)
- **Insérer** un modèle/pipeline existant dans le graphe courant via le menu `Modèles & Pipelines` (`+`)
- Les workflows générés depuis texte peuvent être renommés puis sauvegardés comme modèles internes d'équipe

---

## 10. Dépannage rapide

- **Le prompt génère un workflow incomplet** : cliquer **Aperçu**, lire les avertissements, puis compléter dans l'inspecteur.
- **Le scroll du menu « Chaîner une étape » zoomait la vue** : corrigé (le menu capture la molette).
- **Une commande AutoCAD se bloque** : vérifier les sous-commandes (`<ENTER>`, options manquantes), utiliser une variante `-` (ligne de commande) si possible.
- **L’alias PGP ne s’applique pas** : importer un `.pgp` valide puis cliquer l’alias détecté pour appliquer la commande canonique.
- **L’export coordonnées n’a pas toutes les XYZ** : dépend des données disponibles dans le flux/source et du contexte DWG (enrichissement best-effort).
