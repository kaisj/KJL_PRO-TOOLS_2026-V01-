# Guide complet ? Onglet **Workflows Studio** (KJL Pro Tools 2026)

L'onglet **Workflows Studio** permet de concevoir, simuler et ex?cuter des **pipelines d'automatisation AutoCAD** sous forme de graphe nodal, sans ?crire de code LISP/.NET.

Chaque ?tape ex?cute une op?ration r?elle du bridge AutoCAD (`CADService`) et transmet son r?sultat (handles, entit?s, blocs, calques, m?triques, lignes de bilan) aux ?tapes suivantes.

---

## Nouveaut?s / Boosts int?gr?s

### 1) Commande texte ? Workflow (NOUVEAU)
Une barre en haut de Workflows Studio permet de **d?crire un workflow en texte** (FR/EN) pour g?n?rer automatiquement un graphe (n?uds + liens + param?tres pr?remplis).

- Boutons : **Aper?u / Ins?rer / G?n?rer**
- Options : **Validation avant actions risqu?es** (ON par d?faut), **Passer en simulation**
- Exemples cliquables + raccourci `Ctrl+Entr?e` (g?n?rer)
- Aper?u en chips (reconnu / avertissement / non reconnu)
- La g?n?ration ne lance **aucune ex?cution AutoCAD** (brouillon ?ditable)

Exemple :
`selectionn?, blocks, "Pt", export coordonn?es vers excel`

R?sultat g?n?r? (MVP) :
1. **S?lection AutoCAD**
2. **Filtrer Contexte** (bloc `Pt`, type `BLOCK`)
3. **Export Excel / CSV** (mode coordonn?es, `.xlsx`)

### 2) N?ud param?trique de transformation (NOUVEAU)
Nouveau n?ud **Transformer (Copier/D?placer/Miroir/Effacer)** (`action_transform_handles`) :
- Ex?cution **param?trique via API** (sans prompts AutoCAD)
- Modes : `Copier`, `D?placer`, `Miroir`, `Effacer`
- Copie : `DX/DY/DZ` + nombre de copies
- Miroir : axe `P1/P2` + option supprimer la source
- Sortie : handles cr??s/modifi?s (ou flux vid? en cas d'effacement) pour encha?ner le pipeline

### 3) Commande AutoCAD boost?e (commande + sous-commandes)
Le n?ud **Commande AutoCAD** a ?t? am?lior? :
- **Catalogue de recettes** (presets) avec recherche (commande + alias + description)
- Support des **alias AutoCAD** (ex. `CP`, `MI`, `D/DP`, `EF`, `CO`)
- Bouton **Importer .pgp** pour charger vos alias depuis un fichier `acad.pgp`
- Suggestions alias ? commande canonique (`CP ? _.COPY`, etc.)
- Sous-commandes / arguments plus robustes :
  - token `<ENTER>` / `<VIDE>`
  - token `<SELECTION>`
  - support compact `A;*;N` / `TOUT;*;N` (d?coupage automatique)

### 4) Export coordonn?es am?lior?
L?export Excel/CSV peut produire un tableau orient? **coordonn?es** (X/Y/Z) quand le contexte le demande (ex. ?export coordonn?es??), avec enrichissement best-effort des positions de blocs.

### 5) Correctif UX
- Le scroll dans la liste **?Cha?ner une ?tape?** ne zoome plus le canevas quand le pointeur est au-dessus du menu.

---

## 1. Vue d'ensemble de l'interface

L'espace de travail est organis? en 6 zones :

1. **Barre sup?rieure (Contr?le & Ex?cution)**
   - Afficher/masquer la palette
   - Nom du workflow (?ditable), compteur `?tapes ? liens ? fichier DWG`
   - **Mod?les & Pipelines** (mod?les pr?ts, pipelines sauvegard?s, recherche, favoris, insertion `+`)
   - **Sauvegarder / Sauvegarder sous? / Importer / Exporter** (`.kjlflow.json`)
   - Mode **Simulation** / **AutoCAD R?el**
   - **Simuler / Ex?cuter / Arr?ter**

2. **Commande workflow (Texte ? Graphe)** *(nouveau)*
   - Saisie texte d'une suite d'actions
   - **Aper?u / Ins?rer / G?n?rer**
   - Options de s?curit?/g?n?ration
   - Aper?u des ?tapes d?tect?es + avertissements

3. **Palette gauche (Blocs de traitement)**
   - N?uds par familles : **Sources & Lecture**, **Actions AutoCAD**, **Logique & Contr?le**, **Sorties & Livrables**
   - Clic pour ajouter un n?ud
   - **Sync DWG** (calques/blocs/types de ligne selon contexte)

4. **Canevas nodal (centre)**
   - Pan/zoom, grille magn?tique, connexions par glisser-d?poser
   - Menu rapide `+` sur les sorties pour cha?ner une ?tape
   - Mini-carte, auto-layout, mode de liens (courbe/ortho)

5. **Inspecteur d'?tape (droite)**
   - Param?tres du n?ud s?lectionn?
   - Champs contextuels (calques, blocs, couleurs, commandes, etc.)
   - Aper?u du dernier r?sultat du n?ud

6. **Journal d'ex?cution (bas)**
   - Statut par ?tape, dur?e, nombre d'?l?ments, messages
   - Bouton **Annuler les modifications** (quand des actions r?versibles ont ?t? m?moris?es)

---

## 2. G?n?rer un workflow depuis une commande texte (MVP)

### Comment l'utiliser
1. Saisir une commande en haut (ex. `s?lectionn?, blocks "Pt", export coordonn?es vers excel`)
2. Cliquer **Aper?u** pour v?rifier les ?tapes d?tect?es
3. Cliquer :
   - **Ins?rer** : ajoute au graphe actuel
   - **G?n?rer** : remplace le graphe actuel
4. Ajuster les param?tres dans l'inspecteur si n?cessaire
5. Lancer en **Simulation** puis en **AutoCAD R?el**

### Raccourci
- `Ctrl + Entr?e` dans la zone de commande : **G?n?rer**

### Exemples utiles
- `s?lectionn?, blocks "Pt", export coordonn?es vers excel`
- `scanner blocs, filtrer "Borne*", exporter excel`
- `s?lectionn?, effacer`
- `requ?te entit?s calque 0, modifier propri?t?s calque KJL_STANDARD, zoom`

### Ce que le parser comprend (MVP)
- **Sources** : `s?lectionn?`, `s?lection autocad`, `requ?te entit?s`, `scanner blocs`, `lire calques`, `m?tr?`
- **Filtres** : `blocks "Pt"`, `bloc ...`, `calque ...`, `filtrer`, `seulement`
- **Logique** : `condition`, `si`, `validation`, `pause`
- **Actions** : `effacer/supprimer`, `copier`, `d?placer`, `miroir`, `purge`, `nettoyage`, `remplacer bloc`
- **Commandes/alias** : `EF`, `E`, `CP`, `M`, `D`, `DP`, `MI`, `CO`, `L`, `PL`, `LA`, `_.COMMANDE`
- **Sorties** : `export excel/csv`, `coordonn?es`, `zoom`, `tableau autocad`, `bilan`

### Comportements intelligents (MVP)
- Ajout automatique d'une **source** si la commande commence par un filtre/export sans source explicite (s?lection par d?faut, avec avertissement)
- Ajout automatique d'une **Validation Manuelle** avant actions risqu?es (si option activ?e)
- Avertissements visibles en cas d'ambigu?t? (ex. motif ? confirmer)
- Pas d'ex?cution AutoCAD pendant la g?n?ration

### Limites MVP
- Parsing d?terministe (pas d'IA) : certaines phrases complexes peuvent n?cessiter un ajustement manuel
- Les workflows g?n?r?s sont des brouillons ? valider (surtout en mode r?el)

---

## 3. Manipuler le graphe nodal

### Navigation
- **Pan** : clic-glisser dans le vide
- **Zoom** : molette (centr?e sur le curseur) ou boutons `+ / -`
- **Ajuster** : recentre le graphe
- **Organiser** : auto-layout (r?ordonne les n?uds)
- **Courbe / Ortho** : style des liens
- **Mini-carte** : navigation rapide

### N?uds et liens
- **D?placer un n?ud** : glisser-d?poser (grille magn?tique)
- **Connecter** : tirer d'un port de sortie vers un port d'entr?e
- **Cha?ner une ?tape** : bouton `+` au survol d'un port de sortie (menu de n?uds)
- **Supprimer un lien** : clic sur le lien puis `Suppr` / bouton croix
- **D?sactiver un n?ud** : ic?ne ?il / inspecteur
- **Supprimer un n?ud** : corbeille / inspecteur

### Statuts visuels
- `En attente / En file` : neutre
- `Ex?cution` : bordure active + animation
- `Validation requise` : pause manuelle (banni?re ambre)
- `Succ?s` : vert + dur?e / nombre trait?
- `Ignor? / branche non prise` : att?nu?
- `Erreur` : rouge + message dans inspecteur/journal

---

## 4. Catalogue des n?uds (r?sum? pratique)

### A. Sources & Lecture
- **Requ?te Entit?s DWG** : lit les entit?s du dessin (calque/type/nom bloc/limite)
- **S?lection AutoCAD** : r?cup?re la s?lection courante
- **Scanner les Blocs** : inventaire des blocs (et xrefs en option)
- **Lire Calques & M?tr?** : calques + m?tr?s (option)
- **Handles Manuels** : injecte une liste de handles

### B. Actions AutoCAD
- **Modifier Propri?t?s** : calque/couleur/type de ligne/?paisseur/?chelle (sur handles du flux)
- **Standardiser Calque** : cr?e/met ? jour un calque
- **Coloriser Blocs** : applique une couleur aux blocs cibl?s
- **Surbrillance Blocs / Effacer Surbrillances** : halos visuels de contr?le
- **Nettoyage DWG** : audit/overkill/purge/objets vides...
- **Purger Blocs Inutilis?s** : aper?u ou purge
- **Remplacer Blocs** : substitution de blocs (avec options de conservation)
- **Transformer (Copier/D?placer/Miroir/Effacer)** *(nouveau)* : transformation param?trique sur handles
- **Commande AutoCAD** *(boost?e)* : commande + sous-commandes, presets, alias PGP, capture
- **Macro / Script LISP** : ex?cution script?e
- **Calepiner Polyligne** : distribution de blocs le long d'une polyligne
- **M?tr? & MLeaders** : m?tr?s + synchronisation MLeaders
- **?diter Attributs** : renum?rotation / valeurs / pr?fixes-suffixes

### C. Logique & Contr?le
- **Filtrer Contexte** : filtre bloc/calque/type/occurrences
- **Condition / Branche** : route `Oui / Non`
- **Boucle Calque / Bloc** : it?ration par groupe
- **Validation Manuelle** : pause avant action critique

### D. Sorties & Livrables
- **Zoom AutoCAD** : cadre la vue sur le premier handle
- **Tableau AutoCAD** : table native dans le DWG
- **Export Excel / CSV** : export du contexte (dont mode coordonn?es)
- **Bilan & Synth?se** : r?sum? final dans le journal

---

## 5. Commande AutoCAD + alias PGP (d?tails utiles)

### Pourquoi utiliser ce n?ud
Le n?ud **Commande AutoCAD** est id?al pour les s?quences interactives ou sp?cifiques AutoCAD (purge, pedit, join, pastespec, etc.) avec sous-commandes.

### Fonctionnalit?s cl?s
- Recherche de recettes (presets) par nom/commande/alias
- Insertion rapide des tokens d'arguments :
  - `<SELECTION>` : injecte les handles du flux
  - `<ENTER>` : validation/ligne vide
- Arguments multi-lignes (une r?ponse par ligne)
- Mode de s?lection : `PickFirst` / `Aucune`
- Mode de capture : `Fusion / Cr??s / Modifi?s / Entr?e`

### Import `.pgp` (aliases)
Dans l'inspecteur du n?ud **Commande AutoCAD** :
1. Cliquer **Importer .pgp**
2. S?lectionner votre fichier (ex. `acad.pgp`)
3. Les alias d?tect?s sont charg?s pour ce n?ud
4. Taper un alias (`CP`, `MI`, `D`...) pour voir la correspondance et appliquer la commande canonique

> Le fichier PGP sert de **catalogue d'alias**. L'ex?cution utilise la commande/les arguments d?finis dans le n?ud.

---

## 6. N?ud Transformer (Copier/D?placer/Miroir/Effacer) ? d?tails

### Quand l'utiliser
? privil?gier pour les automatisations **reproductibles** (sans interaction) :
- copier/d?placer des objets d?tect?s par le workflow
- miroir selon un axe connu
- suppression cibl?e d'objets du flux

### Param?tres
- **Copier** : `DX, DY, DZ`, `Nombre de copies`
- **D?placer** : `DX, DY, DZ`
- **Miroir** : `Axe P1 (X,Y)`, `Axe P2 (X,Y)`, `Supprimer la source`
- **Effacer** : supprime les entit?s du flux

### Entr?es / sorties
- Entr?e : `handles` / entit?s du flux amont
- Sortie :
  - copie/miroir (sans suppression source) : nouveaux handles cr??s
  - d?placer/miroir (source supprim?e) : handles transform?s
  - effacer : flux vid?

### Limite d'annulation
- L'annulation automatique peut supprimer les **entit?s cr??es** (copies/miroirs) si enregistr?es.
- Les transformations destructives g?om?triques (d?placer/effacer/miroir avec suppression source) ne sont pas enti?rement restaurables automatiquement (pas d'undo g?om?trique complet).

---

## 7. Export coordonn?es (Excel/CSV)

Le n?ud **Export Excel / CSV** peut exporter des colonnes orient?es coordonn?es :
- `Index, Handle, Type, Bloc, Calque, X, Y, Z`

Cas typique :
- `S?lection AutoCAD` ? `Filtrer Contexte (blocks "Pt")` ? `Export Excel / CSV`

Le mode coordonn?es est activ? automatiquement dans les cas pr?vus (ex. commande texte contenant ?coordonn?es?), et l?export tente d?enrichir les positions via le bridge AutoCAD.

---

## 8. S?curit?, simulation et bonnes pratiques

### Simulation d'abord
- Utiliser **Simulation** pour valider la logique (filtres, branchements, n?uds g?n?r?s par texte)
- Passer en **AutoCAD R?el** ensuite

### Actions risqu?es
- Effacer, purge, nettoyage, remplacement, commandes destructives : ajouter une **Validation Manuelle** avant
- L'option du g?n?rateur texte peut l'ins?rer automatiquement

### Annulation des modifications
- Certaines actions (ex. modification de propri?t?s) enregistrent un ?tat pour restauration
- Les copies cr??es par transformation peuvent ?tre supprim?es lors du revert (si trac?es)

### Conseils de fiabilit?
- Filtrer t?t (bloc/calque/type) avant les actions en lot
- Sur gros DWG, limiter les r?sultats (`maxResults`) en amont
- Pour les commandes AutoCAD complexes, pr?f?rer les variantes `_.-COMMANDE` (moins de bo?tes de dialogue)
- Tester les prompts g?n?r?s en mode Simulation avant ex?cution r?elle

---

## 9. Sauvegarde, partage et r?utilisation

- **Sauvegarder / Sauvegarder sous?** : stocke les workflows dans l'app
- **Exporter / Importer** : fichiers `.kjlflow.json` (partage/archivage)
- **Ins?rer** un mod?le/pipeline existant dans le graphe courant via le menu `Mod?les & Pipelines` (`+`)
- Les workflows g?n?r?s depuis texte peuvent ?tre renomm?s puis sauvegard?s comme mod?les internes d'?quipe

---

## 10. D?pannage rapide

- **Le prompt g?n?re un workflow incomplet** : cliquer **Aper?u**, lire les avertissements, puis compl?ter dans l'inspecteur.
- **Le scroll du menu ?Cha?ner une ?tape? zoomait la vue** : corrig? (le menu capture la molette).
- **Une commande AutoCAD se bloque** : v?rifier les sous-commandes (`<ENTER>`, options manquantes), utiliser une variante `-` (ligne de commande) si possible.
- **L?alias PGP ne s?applique pas** : importer un `.pgp` valide puis cliquer l?alias d?tect? pour appliquer la commande canonique.
- **L?export coordonn?es n?a pas toutes les XYZ** : d?pend des donn?es disponibles dans le flux/source et du contexte DWG (enrichissement best-effort).
