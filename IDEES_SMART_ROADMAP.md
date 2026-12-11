# KJL Pro Tools — Feuille de route & Idées Smart

> Document mémoire regroupant les idées d'évolution produit et d'automatisation intelligente pour **KJL Pro Tools** (AutoCAD 2015–2027, Civil 3D, Structural Detailing via le bridge .NET in-process + backend Python + interface React).
> **Statut :** En attente — aucune implémentation démarrée pour le moment.

---

## 0. État de l'existant (socle déjà en place à amplifier)

Plusieurs briques déjà présentes dans l'application servent de fondation directe aux futures fonctionnalités smart :

- **Interface & Navigation :** `Dashboard`, thèmes clair/sombre (`Settings`), sélecteur multi-sessions & multi-versions AutoCAD/Civil 3D.
- **Blocs :** `BlockManager`, `BlockReplacePanel` (remplacement base-à-base depuis dessin courant/externe/disque), `BlockInstanceEditor`, `BlockLabelerPanel`, `BlockCounter` (export XLSX), `block-colorizer` (X-Ray, heatmap, surlignage).
- **Géométrie & Métrés :** `PolylineTools`, `PolylineCalepinagePanel`, `PolylineTakeoffPanel`, `CoordinateLabeler`.
- **Calques & Recherche :** `LayerManager`, `AdvancedSearch` (jokers `n*` / `*n` / `*n*`, support XREF et zoom ciblé), `LibraryView` (empreinte SHA-256 pour audit de versions).
- **Nettoyage & Bridge :** Deep Purge, Cleanup (AUDIT/OVERKILL/PURGE), aperçus géométriques/blocs.

---

## 1. Priorités recommandées (par vagues d'attaque)

### Top 5 — Gains de productivité immédiats (P1)
| # | Chantier | Valeur terrain immédiate | Socle existant réutilisable |
|---|---|---|---|
| 1 | **Batch Processing multi-dessins & multi-objets** | Traiter 10 à 100 DWG ou milliers d'entités sans ouvrir chaque onglet manuellement | `cad_plugin_client`, `BlockManager`, `LayerManager` |
| 2 | **Templates & Chartes par discipline** | Appliquer en 1 clic une charte complète (calques + styles + blocs standard + cartouches) | `LayerManager`, `LibraryView`, `cad_backend/library_store` |
| 3 | **Macros visuelles & Pipelines (Workflow Builder)** | Enchaîner `Nettoyage -> Standardisation calques -> Numérotation -> Métré XLSX -> PDF` en un bouton | Routes HTTP `/cad/*` du bridge .NET |
| 4 | **Smart Selection (Sélection multicritères sauvegardée)** | Sélectionner/zoomer/éditer par combinaison *type + calque + attribut + échelle + zone + XREF* | `AdvancedSearch`, `BlockInstanceEditor` |
| 5 | **Connectivité Excel / CSV / API bidirectionnelle** | Sync bidirectionnelle tableaux d'attributs, nomenclatures et métrés sans copier-coller | `BlockCounter` (XLSX), `PolylineTakeoffPanel` |

### Innovations différenciantes (P2 / R&D)
| Concept | Promesse clé |
|---|---|
| **Smart Blocks** | Blocs contextuels qui ajustent orientation, échelle d'annotation, calque cible et attributs selon la géométrie voisine |
| **Auto-Organize & Audit Norme** | Correction automatique des calques hors charte, entités sur calque `0`, échelles incohérentes, doublons et orphelins |
| **Drawing DNA** | Apprentissage local des habitudes du projet/utilisateur (préfixes de calques, blocs favoris, tolérances, formats de cotation) |

---

## 2. Catalogue détaillé des fonctionnalités Smart (amélioré pour AutoCAD)

### 2.1 Assistant de dessin intelligent (*Drawing Assistant*)
- **Suggestion / Affectation automatique de calques :** Associer automatiquement des règles métier (*ex. : toute polyligne fermée de surface > X sur `SURFACES`, bloc porte sur `ARC-OUVERTURES`, texte de cote sur `COTATIONS`*), avec mode *vérification a posteriori* pour les objets déjà dessinés.
- **Styles prédictifs par contexte :** Basculer rapidement entre profils métier (**VRD / Civil 3D**, **Structure / Béton**, **CVC / Plomberie**, **Électricité**, **Architecture**) qui règlent d'un clic le calque courant, le type de ligne, la hauteur de texte et les unités.
- **Bibliothèque de templates & blocs par discipline :** Étendre `LibraryView` avec des *packs* prêts à l'emploi (légendes, cartouches, symboles normalisés, détails types) et insertion directe avec aperçu et versionnage SHA-256.
- **Guide pas-à-pas interactif :** Checklists de contrôle adaptées au type de livrable (ex. : *Préparation avant diffusion DOE / APD* : purge -> audit -> vérif XREF -> cartouche -> PDF).

### 2.2 Automatisation & Pipelines (*Batch Processing & Macros*)
- **Batch Processing multi-entités :** Sélectionner N blocs ou M entités et appliquer des transformations combinées (rotation relative, mise à l'échelle par point de base, changement de calque, incrémentation d'attributs, remplacement conditionnel).
- **Batch Processing multi-DWG (hors-écran / side-database .NET) :** Exploiter `Database.ReadDwgFile()` dans le bridge .NET (déjà utilisé pour l'inspection externe) pour auditer, renommer des blocs, corriger des calques ou extraire des quantitatifs sur tout un dossier de DWG sans bloquer l'écran AutoCAD.
- **Macros visuelles (No-Code CAD) :** Constructeur d'étapes glisser-déposer utilisant les opérations du bridge (*ex. : `Audit + Overkill` -> `Normaliser calques` -> `Recalculer métrés` -> `Exporter XLSX`*), sauvegardables en JSON et partageables en équipe.
- **Déclencheurs intelligents (optionnels) :** Rappel ou exécution auto avant fermeture/sauvegarde (*ex. : avertir si des calques temporaires `KJL_BLOCK_HIGHLIGHT` restent allumés avant impression*).

### 2.3 Intelligence contextuelle & Détection d'anomalies
- **Détecteur d'erreurs courantes (*Pattern Checker*) :**
  - Blocs éclatés par erreur ou insérés sur le calque `0` / `Defpoints` avec couleur forcée (non `ByLayer`).
  - Échelles Z ≠ 1 ou échelles non uniformes (`X != Y`) accidentelles sur des symboles 2D.
  - Textes/MTexts vides, attributs requis manquants ou doublons d'identifiants (`TAG` / `NUM`).
  - XREFs non résolus, imbriqués en chemin absolu au lieu de relatif, ou unités incohérentes (`INSUNITS`).
- **Panneau contextuel *Sélection active* :** Quand l'utilisateur clique un objet dans AutoCAD, afficher instantanément les actions pertinentes (*bloc -> éditer attributs / remplacer / isoler / compter* ; *polyligne -> métré / calepinage / tableau d'implantation* ; *XREF -> scanner / recharger*).
- **Historique intelligent & Recommandations :** Mémoriser les séquences récentes pour proposer en raccourci la prochaine action logique (ex. après `Compter blocs` -> `Exporter vers Excel` ou `Créer tableau AutoCAD`).

### 2.4 Performance & Optimisation DWG (*Performance Booster*)
- **Indexation & Cache incrémental par document :** Mettre en cache les résultats de scan blocs/XREF/recherche tant que l'horodatage/compteur de modifications AutoCAD (`DBMOD` / événements `ObjectModified`) n'a pas changé, pour des réponses quasi instantanées sur les plans de >50 Mo.
- **Optimisation DWG sans perte :** Assistant combinant suppression des *RegApps* orphelins, filtres de calques vides, listes d'échelles excessives (`SCALELISTEDIT` reset), objets à géométrie dégénérée (longueur 0) et purge récursive.
- **Audit des images & trames lourdes :** Lister les images raster / PDF attachés, leur résolution/poids sur disque et signaler les doublons ou chemins cassés.

### 2.5 Sélection intelligente (*Smart Selection*)
- **Constructeur de filtres multicritères :** Combiner `ET / OU / SAUF` sur : type d'entité, nom de bloc (avec jokers `*`), valeur d'attribut, calque, couleur, échelle, plage de surface/longueur, espace (Objet vs Papier), XREF ou non.
- **Vues & Filtres sauvegardés :** Sauvegarder des requêtes métier réutilisables (*ex. : "Toutes les vannes DN>100 sur calque CVC_*"*) et isoler/zoomer/sélectionner dans AutoCAD en 1 clic.

### 2.6 Spécialisations métier (Bâtiment, MEP, VRD / Civil 3D, SIG)
- **Modules MEP (CVC, Plomberie, Électricité) :**
  - Calculs rapides de linéaires par diamètre/section + comptage d'équipements (raccordements, luminaires, bouches).
  - Numérotation de circuits / repérage automatique le long des cheminements (extension de `PolylineCalepinagePanel`).
- **Passerelle BIM / IFC (métadonnées) :** Associer des jeux de propriétés normalisés (type IFC, niveau, zone, lot) aux blocs/calques et exporter un inventaire structuré exploitable côté Revit/BIM.
- **Passerelle SIG / Topographie (VRD & Civil 3D) :**
  - Import/export **GeoJSON / CSV / Shapefile** avec gestion des systèmes de coordonnées (Lambert / UTM / local).
  - Génération automatique de tableaux de coordonnées et étiquetage XYZ amélioré depuis `CoordinateLabeler`.

### 2.7 Analyse, Qualité & Reporting (*Drawing Analytics & Audit*)
- **Score de santé du dessin (0–100) :** Indicateur synthétique basé sur : respect de la charte calques, propreté (RegApps/échelles/doublons), blocs sur `ByLayer`, intégrité des XREFs et absence d'entités orphelines.
- **Rapports automatiques multi-formats :** Export d'un dossier complet par projet (**XLSX** détaillé + **PDF / HTML** récapitulatif avec miniatures de blocs, métriques par calque/lot et comparatif avant/après nettoyage).
- **Comparateur de versions de plans :** Comparer deux états d'un DWG (ou deux révisions) sur les blocs ajoutés/supprimés/déplacés, variations de métrés et modifications de calques.

### 2.8 Intégrations externes & Écosystème
- **Synchronisation Excel / Google Sheets en boucle fermée :** Exporter une table d'attributs ou de métrés vers Excel, laisser le chiffreur modifier les libellés/quantités/références, puis réinjecter les changements dans les blocs AutoCAD avec prévisualisation des écarts (*diff*).
- **Imports/Exports enrichis :** Génération batch de **PDF multi-foliotage**, export **SVG** propre pour schémas/présentations web, et API locale documentée (REST/Webhooks) pour connecter des scripts Python ou outils internes d'entreprise.
- **Architecture d'extensions / Scripts utilisateur :** Permettre aux utilisateurs avancés d'ajouter leurs propres scripts Python ou règles JSON dans un dossier `custom_scripts/` reconnus par l'UI.

### 2.9 Collaboration & Suivi de projet (*Collaboration Hub*)
- **Bibliothèque partagée réseau / cloud :** Synchronisation d'un dépôt commun de blocs, chartes de calques et macros pour toute une équipe (évolution directe de `LibraryView` sur lecteur réseau/OneDrive/Nextcloud).
- **Annotations & Revues géolocalisées dans le DWG :** Créer des remarques liées à des coordonnées `(X, Y)` + capture/miniature + statut (*Ouvert / Résolu*), permettant à un collaborateur de cliquer une remarque dans l'app et de zoomer directement sur la zone AutoCAD.
- **Journal de révisions :** Historique lisible des interventions effectuées via KJL Pro Tools (purges, remplacements de blocs, exports, rénumérotations) par fichier et par date.

### 2.10 Interface avancée & Ergonomie (*UX*)
- **Palette de commandes rapides (`Ctrl+K`) :** Rechercher et lancer n'importe quel outil, macro, bloc ou calque au clavier sans naviguer dans les menus.
- **Raccourcis clavier configurables :** Associer des raccourcis globaux ou contextuels aux actions fréquentes (zoom instance suivante, isolement, capture métré).
- **Dashboard Multi-Projets :** Vue consolidée des derniers DWG ouverts, alertes de santé détectées et accès direct aux macros favorites.

### 2.11 Briques IA & Vision (ciblées sur de vrais usages CAO)
- **Reconnaissance & Regroupement de géométries non-bloc :** Détecter des motifs répétés de lignes/arcs (ex. meubles ou symboles dessinés en géométrie brute) et proposer de les convertir automatiquement en **bloc unique** propre.
- **Normalisation assistée de noms & chartes :** Mapper intelligemment des calques ou blocs hétérogènes provenant d'un sous-traitant (ex. `MUR_EXT_20`, `MURS-EXT` -> `ARC-MUR-EXT`) avec validation humaine avant application.
- **Génération assistée de détails / légendes :** Construire automatiquement une légende graphique complète dans AutoCAD à partir des blocs et calques réellement présents dans la vue ou le dessin.

---

## 3. Concepts phares à forte différenciation

### A. *Smart Blocks* (Blocs adaptatifs)
- Définir des règles d'insertion par bloc : calque cible imposé, échelle automatique selon `CANNOSCALE` / unité du dessin, alignement automatique tangent à la polyligne/mur le plus proche, et pré-remplissage intelligent d'attributs (numéro incrémental, nom du calque ou zone englobante).

### B. *Auto-Organize* (Mise au propre en 1 clic)
- Profil de règles configurable (*"Règle Agence"*) qui enchaîne :
  1. Réaffectation des entités vers les calques cibles (par type/bloc).
  2. Passage forcé des propriétés internes des blocs en `ByLayer` / `ByBlock`.
  3. Suppression des entités vides/orphelines, doublons et *RegApps*.
  4. Rapport synthétique *Avant / Après* avec possibilité d'annulation (`UNDO` AutoCAD groupé).

### C. *Drawing DNA* (Profil intelligent par utilisateur & client)
- Base locale légère (JSON/SQLite) qui observe anonymement les choix validés par le projeteur :
  - Correspondances calques préférées, tolérances de tri, formats d'étiquettes, unités de métrés, blocs favoris.
  - Pré-remplit automatiquement les formulaires des outils selon le client ou le type de dossier détecté.

---

## 4. Notes techniques pour la future implémentation
- **Compatibilité multi-versions :** Toute nouvelle commande côté CAO devra respecter les 3 cibles du bridge (`net45` pour AutoCAD 2015, `net48` pour Civil 3D / AutoCAD 2021–2024, `net8.0-windows` / `net10.0-windows` pour 2025–2027) sans dépendance COM.
- **Sécurité AutoCAD :** Toute opération modifiant le dessin doit rester encapsulée dans une transaction AutoCAD propre (groupée pour `UNDO` facile) avec garde sur `expectedDocument`.
- **Approche recommandée :** Attaquer itérativement par lots courts en commençant par **Smart Selection + Batch Processing + Macros/Pipelines** (fort levier immédiat sur la base de code existante).
