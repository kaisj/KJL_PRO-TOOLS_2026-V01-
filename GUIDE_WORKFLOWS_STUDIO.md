# Guide complet — Onglet **Workflows Studio** (KJL Pro Tools 2026)

L'onglet **Workflows Studio** permet de concevoir, simuler et exécuter des **pipelines d'automatisation AutoCAD** sous forme de graphe nodal interactif et animé, sans écrire de code LISP ou .NET.

Chaque étape du graphe exécute une opération réelle du bridge AutoCAD (`CADService`) et transmet automatiquement son résultat (entités, handles, blocs, calques, métriques) aux étapes suivantes.

---

## 1. Vue d'ensemble de l'interface

L'espace de travail s'organise en **5 zones complémentaires** :

1. **Barre supérieure (Contrôle & Exécution)**
   - Bouton pour afficher/masquer la palette de blocs à gauche.
   - **Nom du pipeline** (modifiable directement par clic) et compteur en direct (`étapes · liens · fichier DWG actif`).
   - **Modèles & Pipelines** : accès aux 5 modèles prêts à l'emploi, recherche instantanée, épinglage favoris, création d'un pipeline vierge et réutilisation / insertion d'un pipeline enregistré dans le graphe actif (`+`).
   - **Sauvegarder**, **Sauvegarder sous…**, **Importer** (`.json` / `.kjlflow.json`) et **Exporter** (`.kjlflow.json`).
   - Sélecteur de mode : **Simulation** (test sans modifier AutoCAD) ou **AutoCAD Réel**.
   - Bouton principal **Simuler** / **Exécuter** (remplacé par **Arrêter** pendant le déroulement).

2. **Palette gauche (Blocs de traitement)**
   - Regroupe les 26 nœuds disponibles en 4 familles : **Sources & Lecture**, **Actions AutoCAD**, **Logique & Contrôle**, **Sorties & Livrables**.
   - Un clic ajoute immédiatement le nœud sur le canevas.
   - Bouton **Sync DWG** pour rafraîchir les calques et types de ligne depuis le dessin AutoCAD actif.

3. **Canevas nodal interactif (Zone centrale)**
   - Espace infini avec grille magnétique (`20 px`), panoramique, zoom fluide, animation des flux actifs et mini-carte de navigation.

4. **Inspecteur d'étape (Panneau droit)**
   - S'ouvre dès qu'un nœud est sélectionné.
   - Permet de configurer les paramètres AutoCAD du nœud (calques via `LayerComboSelector`, blocs via `BlockNameSelector`, couleurs ACI 1–255 ou RGB `#RRGGBB` via la palette centralisée `CadColorControl`) et de consulter le dernier résultat retourné.

5. **Journal d'exécution (Tiroir inférieur)**
   - Trace chronologique étape par étape : horodatage, statut, nombre d'éléments traités et latence en millisecondes (`ms`).
   - Affiche également le bouton **Annuler les modifications** lorsqu'une étape a modifié des propriétés d'entités dans AutoCAD.

---

## 2. Manipuler le graphe nodal

### Navigation et affichage
- **Déplacer la vue (Panoramique)** : cliquer-glisser dans le vide du canevas (bouton gauche ou molette).
- **Zoomer / Dézoomer** : molette de la souris (centrée sur le curseur) ou boutons `-` / `+` en bas à gauche (`38 %` à `165 %`).
- **Ajuster** : recadre automatiquement l'ensemble du graphe au centre de l'écran.
- **Organiser** : recalcule proprement la disposition topologique (de gauche à droite par niveaux de dépendance) et recentre la vue.
- **Courbe / Ortho** : bascule le tracé des câbles entre **courbes de Bézier** fluides et **routage orthogonal** façon schéma technique.
- **Mini-carte** (en bas à droite) : affiche une vue globale colorée par catégorie/statut ; un clic à l'intérieur recentre instantanément la caméra à cet endroit.

### Nœuds et connexions
- **Déplacer un nœud** : cliquer-glisser la carte (alignement automatique sur la grille `20 px`).
- **Connecter deux nœuds (Glisser-déposer)** : cliquer sur le port de sortie à droite d'un nœud et glisser vers le port d'entrée à gauche d'un autre nœud. L'aimantation sur le port cible s'allume en vert dès qu'il est à portée.
- **Chaînage rapide (`+`)** : survoler un port de sortie fait apparaître un bouton `+`. Cliquer dessus ouvre un menu contextuel permettant d'ajouter et de relier automatiquement l'étape suivante.
- **Désactiver temporairement une étape** : icône œil sur la carte (ou bouton **Activée / Désactivée** dans l'inspecteur). Une étape désactivée est contournée proprement sans couper la transmission des données amont.
- **Supprimer un lien** : cliquer sur le câble pour le sélectionner, puis appuyer sur `Suppr` / `Retour arrière` ou cliquer sur la croix rouge au milieu du câble.
- **Supprimer un nœud** : icône corbeille sur la carte ou bouton **Supprimer** en bas de l'inspecteur (les liens attachés sont supprimés automatiquement).

### Lecture visuelle des états et animations
- **En attente / En file** : bordure neutre.
- **Exécution en cours** : bordure émeraude lumineuse, icône animée et paquet lumineux circulant le long des câbles actifs.
- **Validation requise** : bannière ambre en haut du studio attendant la décision de l'opérateur.
- **Succès** : bordure verte, compteur d'éléments traités et durée en `ms` affichés en bas de la carte.
- **Branche non empruntée / Ignoré** : câble en pointillés discrets et carte atténuée.
- **Erreur** : bordure et câble rouges avec détail de l'erreur dans l'inspecteur et le journal.

---

## 3. Catalogue complet des nœuds

### A. Sources & Lecture (Entrées du pipeline)

| Nœud | Fonction AutoCAD | Paramètres principaux | Données transmises en aval |
| :--- | :--- | :--- | :--- |
| **Requête Entités DWG** | `queryBatchObjects` | Calque cible (ou vide = tous), Type d'entité (`ALL`, `POLYLINE`, `LINE`, `CIRCLE`, `ARC`, `BLOCK`, `TEXT`, `HATCH`, `DIMENSION`, `MLEADER`), Nom de bloc, Limite (`maxResults`) | `handles`, `entities` (avec état complet avant modification), `blockNames`, `count` |
| **Sélection AutoCAD** | `selectBatchObjects` | Aucun (invite interactive directe dans AutoCAD) | `handles`, `entities`, `count` |
| **Scanner les Blocs** | `scanBlocks` | Inclure les XRefs (`includeXrefs`) | `blocks`, `blockNames`, `count` (total des occurrences) |
| **Lire Calques & Métré** | `fetchLayers` + `getLayerTakeoff` | Calculer le métré (`includeTakeoff`), Facteur d'échelle (`unitScale`) | `layers`, `summaryRows`, `count` (nombre de calques) |
| **Handles Manuels** | Injection directe | Liste de handles séparés par virgule, point-virgule ou retour à la ligne | `handles`, `entities`, `count` |

---

### B. Actions AutoCAD (Transformations sur le DWG)

| Nœud | Fonction AutoCAD | Paramètres principaux | Données utilisées / transmises |
| :--- | :--- | :--- | :--- |
| **Modifier Propriétés** | `batchProcessObjects` | Calque cible, Couleur si nouveau calque, Couleur des entités (ACI / RGB / `ByLayer` / `ByBlock`), Type de ligne, Épaisseur, Échelle type de ligne | Lit les `handles` amont ; **sauvegarde l'état initial** pour permettre l'annulation (*Undo*) |
| **Standardiser Calque** | `applyLayers` | Nom du calque, Couleur (ACI/RGB), Type de ligne, Épaisseur, Visibilité / Gel / Verrouillage / Traçabilité | Crée ou met à jour le calque dans AutoCAD et enrichit `layers` |
| **Coloriser Blocs** | `colorizeSelectedBlocks` | Couleur cible (ACI 1–255 ou RGB `#RRGGBB`), Noms de blocs (optionnel) | Utilise les noms saisis, sinon les `blockNames` transmis en amont |
| **Surbrillance Blocs** | `highlightBlocks` | Blocs explicites (optionnel), Marge (`%`), Transparence (`%`), Remplissage hachuré | Utilise les noms saisis, sinon les `blockNames` amont ; génère les halos dans AutoCAD |
| **Effacer Surbrillances** | `clearBlockHighlights` | Aucun | Supprime les halos `KJL_HIGHLIGHT` du dessin actif |
| **Nettoyage DWG** | `runDrawingCleanup` | Audit, Correction auto, Overkill, Purge multi-passes, Objets vides, Ignorer calque/couleur, Tolérance | Retourne le rapport chiffré (`cleanupReport`, `summaryRows`, `count`) |
| **Purger Blocs Inutilisés** | `previewPurgeBlocks` / `purgeUnusedBlocks` | Mode aperçu uniquement (`previewOnly`) | Liste ou supprime les définitions non référencées |
| **Remplacer Blocs** | `replaceBlocks` | Blocs source (vide = flux amont), Bloc cible, Périmètre, Conserver calque / rotation / échelle / attributs, Purger anciens | Substitue les blocs dans AutoCAD |
| **Commande AutoCAD** | `executeCadCommand` | Recette rapide, Commande (`_.EXPLODE`, `_.-PURGE`, etc.), **Écouter AutoCAD**, Arguments (`<SELECTION>`, `<ENTER>`), PickFirst, Capture sortie (`created`, `modified`, `merged`, `upstream`) | Exécute toute commande AutoCAD avec capture différentielle des entités créées/modifiées |
| **Macro / Script LISP** | `executeCadCommand` (`scriptLines`) | Script multi-lignes / expressions AutoLISP avec variables `{{loopItem}}`, `{{layer}}`, `{{count}}`, `{{firstHandle}}`, `{{activeFile}}` | Enchaîne des macros ou AutoLISP paramétrés dans le contexte du flux |
| **Calepiner Polyligne** | `distributeBlocksOnPolyline` | Handle polyligne (vide = flux amont), Bloc, Calque, Mode (`Pas fixe` / `Division égale` / `Milieux`), Alignement tangente, Auto-numérotation attribut | Insère les blocs le long de la polyligne et transmet leurs `handles` |
| **Métré & MLeaders** | `getLayerTakeoff` + `syncTakeoffMLeaders` | Calque filtré (optionnel, supporte `*` et `{{loopItem}}`), Échelle unité, Sync MLeaders | Calcule longueurs/aires/comptes et synchronise les repères MLeader du DWG |
| **Éditer Attributs** | `batchEditAttributes` | Mode (`Renuméroter`, `Valeur fixe`, `Préfixe/Suffixe`), Tag, Tri spatial (`Gauche→Droite`, `Haut→Bas`) | Met à jour ou renumérote en lot les attributs des blocs du flux |

---

### C. Logique & Contrôle de flux

| Nœud | Rôle | Paramètres principaux | Comportement |
| :--- | :--- | :--- | :--- |
| **Filtrer Contexte** | Affine les données reçues avant l'étape suivante | Motif nom de bloc (`*`, `?`), Motif calque (`*`, `?`), Occurrences minimum | Filtre `entities`, `blocks`, `handles` et `blockNames` sans rappel AutoCAD |
| **Condition / Branche** | Aiguillage dynamique du graphe | Métrique (`Flux global`, `Handles`, `Blocs`, `Calques`), Opérateur (`>`, `>=`, `=`, `<`, `<=`), Seuil | Active soit le port **Oui** (`true`), soit le port **Non** (`false`) ; l'autre branche est marquée **Ignorée** |
| **Boucle Calque / Bloc** | Itération automatique par groupe | Itérer par (`Calque` ou `Bloc`), Filtre jokers optionnel, Limite max d'itérations | Découpe le flux par groupe et exécute le sous-graphe en aval pour chacun en exposant `{{loopItem}}` / `{{layer}}` |
| **Validation Manuelle** | Point de contrôle humain avant mutation critique | Message personnalisé affiché à l'opérateur | Met le pipeline en pause et affiche les boutons **Annuler** / **Continuer le pipeline** |

---

### D. Sorties & Livrables

| Nœud | Rôle | Paramètres principaux | Résultat |
| :--- | :--- | :--- | :--- |
| **Zoom AutoCAD** | Cadre la vue AutoCAD sur le résultat | Mettre AutoCAD au premier plan (`bringToFront`) | Appelle `zoomEntity` sur le premier `handle` disponible en amont |
| **Tableau AutoCAD** | Insère un véritable tableau natif dans le DWG | Titre, En-têtes des 3 colonnes (supporte `{{...}}`) | Génère un `AcDbTable` structuré à partir des `summaryRows` / `blocks` / `layers` du flux |
| **Export Excel / CSV** | Exporte les données consolidées du flux | Format (`xlsx` ou `csv`), Préfixe du fichier | Génère et télécharge immédiatement un fichier `.xlsx` ou `.csv` |
| **Bilan & Synthèse** | Clôture et résume une branche | Titre du bilan | Consolide le total final dans le journal d'exécution |

---

## 4. Relayage de contexte et multi-branches

Le moteur d'exécution parcourt le graphe dans l'ordre topologique (des sources vers les sorties) :

- **Transmission automatique** : chaque nœud reçoit un objet contexte unifié (`handles`, `entities`, `blockNames`, `blocks`, `layers`, `summaryRows`, `count`) produit par ses parents directs.
- **Fusion de branches (Fan-in)** : si plusieurs nœuds sont raccordés vers un même nœud cible, leurs `handles`, `entities`, `blockNames`, `blocks` et `layers` sont dédupliqués et fusionnés automatiquement.
- **Priorité aux saisies manuelles** : sur des nœuds comme *Coloriser Blocs*, *Surbrillance Blocs* ou *Remplacer Blocs*, laisser le champ texte de blocs vide indique au nœud d'utiliser automatiquement les `blockNames` issus du flux amont ; y saisir des noms force au contraire cette liste explicite.
- **Branchements parallèles (Fan-out)** : un port de sortie peut alimenter plusieurs nœuds simultanément (ex. *Filtrer Contexte* alimentant à la fois *Halo Contrôle Visuel* et *Export Excel*).

---

## 5. Sécurité : Simulation, Validation, Erreurs et Annulation

### Mode Simulation vs AutoCAD Réel
- **Simulation** : n'envoie **aucune écriture** à AutoCAD. Le pipeline vérifie l'enchaînement, évalue les filtres/conditions et consigne dans le journal l'action exacte qui serait effectuée (`[Simulation] ...`). Idéal pour valider la logique d'un nouveau graphe.
- **AutoCAD Réel** : exécute les appels réels via le bridge local sur le dessin actif. Si AutoCAD est hors ligne, l'erreur réelle du bridge est remontée clairement sur l'étape concernée.

### Gestion des erreurs par étape
Dans l'inspecteur, chaque nœud dispose du réglage :
- **`Erreur : Arrêter`** *(par défaut)* : interrompt proprement le reste de la branche/du pipeline en cas d'échec.
- **`Erreur : Continuer`** : journalise l'erreur sur le nœud mais laisse le flux poursuivre avec le contexte amont.

### Annuler les modifications (Undo)
Lorsqu'une étape **Modifier Propriétés** reçoit des `entities` issues d'une requête ou sélection préalable, elle mémorise avant exécution les valeurs d'origine (`layer`, `color`, `linetype`, `lineweight`) de chaque `handle`.
Après l'exécution, le bouton **Annuler les modifications** apparaît dans le tiroir inférieur pour restaurer d'un clic les propriétés d'origine dans AutoCAD.

---

## 6. Les 5 modèles prêts à l'emploi

Accessibles depuis le menu **Modèles & Pipelines** :

1. **Audit & Standardisation DWG** (`Livraison & Normes`)
   - *Requête Entités DWG (`calque 0`)* → *Condition (`count > 0`)* :
     - Si **Oui** : *Créer `KJL_STANDARD`* → *Migrer & Couleur DuCalque* → *Export Audit Excel*.
     - Si **Non** : *Bilan « Dessin déjà conforme »*.

2. **Nettoyage Géométrique & Purge** (`Qualité DWG`)
   - *Lire Calques* → *Nettoyage DWG (Audit + Overkill + Purge)* → *Purger Blocs Inutilisés* → *Bilan Livraison*.

3. **Contrôle Blocs & Métré Excel** (`Métré & Contrôle`)
   - *Scanner les Blocs* → *Filtrer Blocs Actifs* → en parallèle : *Surbrillance Blocs* + *Export Métré Blocs (`.xlsx`)*.

4. **Hybride : Exploser Blocs & Standardiser** (`Hybride Commande`)
   - *Requête Blocs* → *Commande AutoCAD (`_.EXPLODE`, capture créés)* → *Modifier Propriétés (`KJL_DECOMPOSES`)* → *Zoom AutoCAD*.

5. **Hybride : Métré MLeaders + Tableau DWG + Excel** (`Hybride Livrables`)
   - *Métré & MLeaders* → en parallèle : *Tableau AutoCAD* + *Export Excel Métré*.

---

## 7. Sauvegarde sous, Réutilisation et Bonnes Pratiques

- **Sauvegarder sous…** : permet d'enregistrer le graphe actif sous un nouveau nom, catégorie et description (avec option d'épinglage en favori et export `.kjlflow.json` simultané) sans écraser votre modèle d'origine.
- **Réutiliser un pipeline dans un autre graphe** : dans le menu **Modèles & Pipelines**, cliquez sur **`+` (Insérer)** à côté de n'importe quel pipeline ou modèle pour ajouter l'ensemble de ses étapes dans le graphe courant (avec repositionnement automatique sans collision).
- **Portabilité `.kjlflow.json`** : utilisez les boutons **Exporter** et **Importer** (icônes flèche bas/haut dans la barre supérieure) pour partager un pipeline avec un collègue ou l'archiver avec un projet.
- **Bonnes pratiques sur gros fichiers DWG** :
  - Toujours placer une étape **Filtrer Contexte** ou une limite `maxResults` sur **Requête Entités DWG** avant un traitement en lot.
  - Insérer une étape **Validation Manuelle** juste avant **Modifier Propriétés**, **Remplacer Blocs** ou **Commande AutoCAD** sur les plans critiques.
  - Préférer les variantes ligne de commande (`_.-PURGE`, `_.-LAYER`) sur **Commande AutoCAD** afin d'éviter toute fenêtre bloquante.
  - Lancer d'abord un passage en mode **Simulation** lorsque vous modifiez un graphe conditionnel ou une boucle.
