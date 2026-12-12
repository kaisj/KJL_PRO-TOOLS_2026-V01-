import { WorkflowNodeType } from './workflowTypes';

export interface HelpHotspotItem {
  id: string;
  title: string;
  zone: string;
  summary: string;
  gesture?: string;
  cadTip: string;
  placement?: 'bottom' | 'top' | 'left' | 'right';
}

export interface HelpTourStep {
  id: string;
  targetId: string;
  title: string;
  description: string;
  tryActionLabel?: string;
  interactiveHint?: string;
  requiresInspector?: boolean;
  requiresLogs?: boolean;
}

export interface NodeFlowContract {
  inputs: string;
  operation: string;
  outputs: string;
  tip: string;
  recommendedNext: WorkflowNodeType[];
}

export const HELP_HOTSPOTS: HelpHotspotItem[] = [
  {
    id: 'templates',
    title: 'Modèles & Pipelines enregistrés',
    zone: 'Barre supérieure',
    summary:
      'Chargez un pipeline CAD prêt à l’emploi, épinglez vos pipelines favoris ou insérez un pipeline enregistré directement dans le graphe actif pour le réutiliser.',
    gesture: 'Clic → Charger, Épingler ou Insérer (+)',
    cadTip: 'Utilisez le bouton + sur un pipeline enregistré pour l’imbriquer dans votre flux courant.',
    placement: 'bottom',
  },
  {
    id: 'save-share',
    title: 'Sauvegarde, « Sauvegarder sous… » & JSON',
    zone: 'Barre supérieure',
    summary:
      'Enregistrez le graphe courant, dupliquez-le sous un nouveau nom/catégorie via « Sauvegarder sous… » pour le réutiliser, ou exportez en .kjlflow.json.',
    gesture: 'Sauvegarder · Sauvegarder sous… · Importer · Exporter',
    cadTip: 'Sauvegarder sous un nom explicite enrichit votre bibliothèque de pipelines réutilisables.',
    placement: 'bottom',
  },
  {
    id: 'exec-mode',
    title: 'Mode Simulation vs AutoCAD Réel',
    zone: 'Contrôle d’exécution',
    summary:
      'En mode Simulation, aucune écriture n’est envoyée à AutoCAD : les étapes valident les paramètres et tracent le flux à blanc.',
    gesture: 'Basculer avant de lancer',
    cadTip: 'Validez toujours un nouveau branchement conditionnel en Simulation avant de basculer sur AutoCAD Réel.',
    placement: 'bottom',
  },
  {
    id: 'run-btn',
    title: 'Exécuter / Simuler le pipeline',
    zone: 'Contrôle d’exécution',
    summary:
      'Lance le parcours topologique de gauche à droite. Les câbles actifs s’animent en temps réel à mesure que les handles et données circulent.',
    gesture: 'Clic → Exécuter · Arrêter à tout moment',
    cadTip: 'Si une étape Validation Manuelle est présente, le flux marque une pause jusqu’à votre confirmation.',
    placement: 'bottom',
  },
  {
    id: 'palette',
    title: 'Palette des blocs CAD',
    zone: 'Panneau gauche',
    summary:
      'Catalogue de 26 étapes réparties en Sources, Actions AutoCAD (dont Commandes & LISP), Logique (dont Boucles) et Sorties (dont Tableau AutoCAD).',
    gesture: 'Clic sur un bloc → ajout sur le canevas',
    cadTip: 'Vous pouvez aussi ajouter et relier une étape directement depuis le bouton + d’un port de sortie.',
    placement: 'right',
  },
  {
    id: 'canvas-graph',
    title: 'Canevas nodal interactif',
    zone: 'Espace central',
    summary:
      'Déplacez les nœuds sur la grille magnétique, tirez un fil depuis un port droit vers un port gauche, ou survolez un port pour inspecter son contrat de flux.',
    gesture: 'Glisser fond = Panoramique · Molette = Zoom · Suppr = Couper lien',
    cadTip: 'Les nœuds Condition disposent de deux sorties articulées (Oui en vert, Non en ambre).',
    placement: 'bottom',
  },
  {
    id: 'canvas-controls',
    title: 'Outils de cadrage & routage',
    zone: 'Bas gauche du canevas',
    summary:
      'Zoomez, recadrez tout le graphe (Ajuster), réalignez automatiquement les colonnes (Organiser) ou basculez les câbles entre Courbe et Ortho.',
    gesture: 'Organiser → aligne le DAG automatiquement',
    cadTip: 'Le tracé Ortho facilite la lecture des grands pipelines comportant plusieurs branches parallèles.',
    placement: 'top',
  },
  {
    id: 'minimap',
    title: 'Mini-carte de navigation',
    zone: 'Bas droite du canevas',
    summary:
      'Vue d’ensemble colorée par catégorie et état d’exécution (vert = succès, rouge = erreur). Pratique sur les graphes étendus.',
    gesture: 'Clic dans la mini-carte → recentrer la vue',
    cadTip: 'Repérez immédiatement quelle branche a été exécutée ou ignorée après un test.',
    placement: 'top',
  },
  {
    id: 'inspector',
    title: 'Inspecteur d’étape & Contrat de flux',
    zone: 'Panneau droit',
    summary:
      'Configurez les paramètres AutoCAD du nœud sélectionné (calques, blocs, couleurs ACI/RGB, tolérances) et consultez le dernier résultat retourné.',
    gesture: 'Clic sur ? dans l’inspecteur → Contrat Entrée/Sortie',
    cadTip: 'Passez un nœud sur « Erreur : Continuer » ou « Désactivée » pour ajuster le comportement sans casser les câbles.',
    placement: 'left',
  },
  {
    id: 'logs-drawer',
    title: 'Journal & Annulation AutoCAD',
    zone: 'Tiroir inférieur',
    summary:
      'Trace horodatée avec durée en ms et nombre d’éléments traités par étape. Permet d’annuler les modifications par lot effectuées dans AutoCAD.',
    gesture: 'Cliquer pour déplier · Annuler les modifications',
    cadTip: 'Lorsqu’une requête amont précède « Modifier Propriétés », l’état initial des objets est mémorisé pour restauration.',
    placement: 'top',
  },
];

export const HELP_TOUR_STEPS: HelpTourStep[] = [
  {
    id: 'tour-templates',
    targetId: 'templates',
    title: '1. Partez d’un modèle ou d’une base vierge',
    description:
      'Ouvrez le menu Modèles & Pipelines pour charger un scénario métier prêt à l’emploi (Audit calque 0, Nettoyage DWG, Contrôle Blocs) ou démarrer un pipeline personnalisé.',
  },
  {
    id: 'tour-palette',
    targetId: 'palette',
    title: '2. Empilez vos briques d’automatisation',
    description:
      'La palette regroupe vos Sources (requête, sélection, scan blocs/calques), Actions AutoCAD, nœuds de Logique et Sorties. Un clic ajoute l’étape sur le graphe.',
  },
  {
    id: 'tour-canvas',
    targetId: 'canvas-graph',
    title: '3. Câblez et pilotez les données',
    description:
      'Glissez d’un port droit vers un port gauche pour relier deux étapes, ou cliquez sur le + d’un port pour chaîner l’étape suivante. Survolez un port pour voir exactement ce qui y transite.',
  },
  {
    id: 'tour-controls',
    targetId: 'canvas-controls',
    title: '4. Gardez un graphe lisible',
    description:
      'Utilisez Ajuster pour recadrer l’ensemble, Organiser pour aligner automatiquement les colonnes, et Courbe / Ortho selon votre préférence visuelle.',
  },
  {
    id: 'tour-inspector',
    targetId: 'inspector',
    title: '5. Paramétrez chaque étape avec vos outils CAD',
    description:
      'Cliquez sur n’importe quel nœud pour éditer ses calques, blocs et couleurs ACI/RGB. L’icône ? de l’inspecteur affiche son contrat Entrée → Sortie et propose les étapes suivantes adaptées.',
    requiresInspector: true,
  },
  {
    id: 'tour-run',
    targetId: 'run-btn',
    title: '6. Simulez puis exécutez en toute sécurité',
    description:
      'Basculez sur Simulation pour tester votre logique sans modifier le DWG, puis passez en AutoCAD Réel. Les modifications de propriétés restent réversibles depuis le journal en bas.',
    tryActionLabel: 'Astuce : passez sur « Simulation » puis cliquez ici pour voir les câbles s’animer.',
    requiresLogs: true,
  },
];

export const NODE_FLOW_CONTRACTS: Record<WorkflowNodeType, NodeFlowContract> = {
  source_query_entities: {
    inputs: 'Aucune entrée requise (point de départ).',
    operation: 'Interroge le dessin AutoCAD actif selon calque, type d’entité et nom de bloc.',
    outputs: 'Transmet handles, état complet des entités (pour Undo) et compteur.',
    tip: 'Placez toujours ce nœud avant « Modifier Propriétés » pour capturer les propriétés d’origine et activer l’annulation.',
    recommendedNext: ['logic_condition', 'action_batch_modify'],
  },
  source_select_cad: {
    inputs: 'Aucune entrée requise (sélection interactive).',
    operation: 'Invite l’utilisateur à sélectionner directement des objets dans la fenêtre AutoCAD.',
    outputs: 'Transmet handles et entités sélectionnées avec leur état initial.',
    tip: 'Utile pour appliquer un pipeline standardisé sur une zone graphique choisie à la main.',
    recommendedNext: ['action_batch_modify', 'output_export_excel'],
  },
  source_scan_blocks: {
    inputs: 'Aucune entrée requise (point de départ).',
    operation: 'Scanne toutes les définitions et occurrences de blocs du dessin actif.',
    outputs: 'Transmet blocks, blockNames, lignes de synthèse et total d’occurrences.',
    tip: 'Enchaînez avec « Filtrer Contexte » pour isoler uniquement une famille de blocs (ex. PT_*).',
    recommendedNext: ['logic_filter', 'output_export_excel'],
  },
  source_fetch_layers: {
    inputs: 'Aucune entrée requise (point de départ).',
    operation: 'Lit la table des calques AutoCAD et calcule optionnellement le métré (longueurs/surfaces).',
    outputs: 'Transmet layers, summaryRows de métré et le nombre de calques.',
    tip: 'Idéal en début de pipeline pour exporter un tableau de métré calques ou préparer un audit.',
    recommendedNext: ['action_drawing_cleanup', 'output_export_excel'],
  },
  source_manual_handles: {
    inputs: 'Aucune entrée requise (saisie manuelle).',
    operation: 'Convertit une liste de handles hexadécimaux saisis au clavier en flux exploitable.',
    outputs: 'Transmet handles et entrées associées.',
    tip: 'Pratique pour cibler précisément quelques objets connus sans re-scanner tout le dessin.',
    recommendedNext: ['action_batch_modify', 'output_zoom_entities'],
  },
  action_batch_modify: {
    inputs: 'Attend handles (et entities amont pour permettre Undo).',
    operation: 'Applique calque, couleur ACI/RGB, type de ligne, épaisseur et échelle sur tous les handles reçus.',
    outputs: 'Transmet les résultats traités et lignes de rapport.',
    tip: 'Laissez un champ sur « Ne pas modifier » pour conserver la propriété existante sur les objets.',
    recommendedNext: ['output_zoom_entities', 'output_export_excel'],
  },
  action_create_layer: {
    inputs: 'Entrée optionnelle (laisse passer le flux amont intact).',
    operation: 'Crée ou met à jour un calque normalisé (couleur, type de ligne, épaisseur, gel/verrouillage) dans AutoCAD.',
    outputs: 'Transmet le flux amont inchangé enrichi du calque créé.',
    tip: 'Placez cette étape juste avant « Modifier Propriétés » pour garantir que le calque de destination existe.',
    recommendedNext: ['action_batch_modify', 'output_summary_report'],
  },
  action_colorize_blocks: {
    inputs: 'Utilise blockNames amont (sauf si vous saisissez des noms manuellement).',
    operation: 'Applique une couleur ACI (1–255) ou RGB vraie (#RRGGBB) aux définitions/blocs ciblés.',
    outputs: 'Transmet le flux amont et le nombre de blocs colorisés.',
    tip: 'Cliquez sur le carré de couleur dans l’inspecteur pour ouvrir la palette AutoCAD ACI/RGB.',
    recommendedNext: ['output_summary_report', 'output_export_excel'],
  },
  action_highlight_blocks: {
    inputs: 'Utilise blockNames amont (ou noms saisis manuellement).',
    operation: 'Génère un halo visuel translucide (calque KJL_HIGHLIGHT) autour des blocs dans AutoCAD.',
    outputs: 'Transmet le flux amont et le nombre de définitions surlignées.',
    tip: 'Associez « Effacer Surbrillances » dans un pipeline complémentaire pour nettoyer les halos après contrôle.',
    recommendedNext: ['output_export_excel', 'action_clear_highlights'],
  },
  action_clear_highlights: {
    inputs: 'Entrée optionnelle (peut suivre une pause de validation).',
    operation: 'Supprime tous les halos visuels KJL_HIGHLIGHT générés dans le dessin actif.',
    outputs: 'Transmet le flux amont et le nombre d’entités supprimées.',
    tip: 'Très utile après une « Validation Manuelle » pour inspecter puis nettoyer automatiquement.',
    recommendedNext: ['output_summary_report'],
  },
  action_drawing_cleanup: {
    inputs: 'Entrée optionnelle (laisse passer le contexte).',
    operation: 'Exécute Audit d’intégrité, Overkill géométrique et Purge profonde multi-passes sur le DWG actif.',
    outputs: 'Transmet cleanupReport et les métriques chiffrées (doublons, fusions, éléments purgés).',
    tip: 'Enchaînez avec « Purger Blocs Inutilisés » ou « Export Excel » pour conserver une trace avant livraison.',
    recommendedNext: ['action_purge_blocks', 'output_summary_report'],
  },
  action_purge_blocks: {
    inputs: 'Entrée optionnelle.',
    operation: 'Analyse ou purge les définitions de blocs non référencées dans le dessin.',
    outputs: 'Transmet le nombre de blocs purgeables ou purgés.',
    tip: 'Activez « Mode aperçu uniquement » pour dresser un inventaire sans rien supprimer.',
    recommendedNext: ['output_summary_report', 'output_export_excel'],
  },
  action_replace_blocks: {
    inputs: 'Utilise blockNames amont comme blocs source (ou saisie explicite) + bloc cible.',
    operation: 'Remplace chaque occurrence des blocs source par le bloc cible en pr?servant calque/rotation/attributs.',
    outputs: "Transmet le nombre d'occurrences remplac?es.",
    tip: "Intercalez \"Validation Manuelle\" juste avant pour confirmer la liste des blocs d?tect?s.",
    recommendedNext: ['action_purge_blocks', 'output_summary_report'],
  },
  action_transform_handles: {
    inputs: 'Attend des handles (ou entit?s) du flux amont.',
    operation: 'Applique une transformation param?trique (copier, d?placer, miroir, effacer) directement via l?API AutoCAD (sans prompts).',
    outputs: 'Transmet les handles cr??s/modifi?s (ou vide si effacement) pour encha?ner le flux.',
    tip: 'Utilisez les coordonn?es DX/DY/DZ ou un axe miroir fixe pour des workflows reproductibles. Pour copier/coller interactif, utilisez plut?t le n?ud Commande AutoCAD.',
    recommendedNext: ['output_zoom_entities', 'output_export_excel', 'output_summary_report'],
  },
  action_cad_command: {
    inputs: 'Accepte des handles amont (injectés en PickFirst si sélectionné).',
    operation: 'Exécute toute commande AutoCAD native avec contrôle silencieux des dialogues et capture différentielle.',
    outputs: 'Transmet les entités créées, modifiées, fusionnées ou le flux amont selon le mode de capture.',
    tip: 'Utilisez le préfixe « _.- » (ex. _.-PURGE) pour forcer la ligne de commande et utilisez « Écouter AutoCAD » pour reprendre la dernière commande.',
    recommendedNext: ['action_batch_modify', 'output_zoom_entities'],
  },
  action_cad_script: {
    inputs: 'Accepte tout flux amont (handles, calque, compteur) pour interpoler {{loopItem}}, {{layer}}, {{count}}.',
    operation: 'Exécute une séquence multi-lignes de commandes ou expressions AutoLISP dans le contexte AutoCAD.',
    outputs: 'Transmet les entités créées/modifiées ou le flux amont enrichi.',
    tip: 'Idéal pour encapsuler une macro métier ou une expression (command ...) paramétrée dans une boucle.',
    recommendedNext: ['action_drawing_cleanup', 'output_summary_report'],
  },
  action_distribute_polyline: {
    inputs: 'Utilise le premier handle polyligne reçu en amont (ou un handle explicite).',
    operation: 'Calepine et insère un bloc le long de la polyligne (pas fixe, division égale ou milieux) avec numérotation d’attribut.',
    outputs: 'Transmet les handles des nouveaux blocs créés et leur compteur.',
    tip: 'Enchaînez ensuite « Éditer Attributs » ou « Modifier Propriétés » pour standardiser ou renuméroter les blocs posés.',
    recommendedNext: ['action_batch_modify', 'output_zoom_entities'],
  },
  action_sync_takeoff_mleaders: {
    inputs: 'Entrée optionnelle (peut recevoir {{layer}} depuis une boucle ou filtrer sur un calque).',
    operation: 'Calcule le métré (longueurs, aires, comptages) par calque et met à jour les repères MLeader liés.',
    outputs: 'Transmet summaryRows structuré et layers pour alimenter un Tableau AutoCAD ou un export Excel.',
    tip: 'Reliez directement ce nœud à « Tableau AutoCAD » et « Export Excel / CSV » pour produire les deux livrables en un clic.',
    recommendedNext: ['output_cad_table', 'output_export_excel'],
  },
  action_edit_attributes: {
    inputs: 'Attend des handles de blocs avec attributs depuis le flux amont.',
    operation: 'Met à jour, préfixe/suffixe ou renumérote automatiquement les attributs (tri spatial gauche→droite ou haut→bas).',
    outputs: 'Transmet les handles traités et le nombre d’attributs mis à jour.',
    tip: 'Laissez le tag d’attribut vide pour cibler automatiquement le premier attribut de chaque bloc.',
    recommendedNext: ['output_zoom_entities', 'output_summary_report'],
  },
  logic_filter: {
    inputs: 'Attend entities, handles ou blocks depuis une Source.',
    operation: 'Filtre le flux en mémoire avec jokers (*, ?) sur nom de bloc, calque ou seuil minimal d’occurrences.',
    outputs: 'Transmet uniquement les éléments conformes aux critères.',
    tip: 'Exécuté localement sans appel AutoCAD supplémentaire : idéal pour affiner un scan global.',
    recommendedNext: ['action_highlight_blocks', 'output_export_excel'],
  },
  logic_condition: {
    inputs: 'Attend un flux amont avec compteur (handles, blocs ou calques).',
    operation: 'Compare la métrique choisie au seuil défini et route le flux vers le port Oui ou Non.',
    outputs: 'Port Oui : flux inchangé si vrai · Port Non : flux inchangé si faux.',
    tip: 'La branche non choisie est automatiquement marquée « Ignorée » et n’exécute aucune action.',
    recommendedNext: ['action_batch_modify', 'output_summary_report'],
  },
  logic_foreach: {
    inputs: 'Attend un flux amont contenant des entités, calques ou blocs.',
    operation: 'Regroupe le flux par calque ou par bloc (avec filtre jokers) et ré-exécute la suite du graphe pour chaque élément.',
    outputs: 'Chaque itération reçoit uniquement les éléments du groupe et expose {{loopItem}} / {{layer}}.',
    tip: 'Combinez avec « Standardiser Calque » ou « Macro / Script LISP » utilisant {{loopItem}} pour traiter chaque lot automatiquement.',
    recommendedNext: ['action_batch_modify', 'action_cad_script'],
  },
  logic_pause: {
    inputs: 'Attend n’importe quel flux amont à vérifier.',
    operation: 'Suspend l’exécution réelle et affiche une bannière de confirmation à l’opérateur.',
    outputs: 'Laisse passer le flux inchangé si l’opérateur clique sur « Continuer ».',
    tip: 'Indispensable avant une mutation massive en mode AutoCAD Réel.',
    recommendedNext: ['action_batch_modify', 'action_replace_blocks'],
  },
  output_zoom_entities: {
    inputs: 'Attend au moins un handle dans le flux amont.',
    operation: 'Cadre la vue AutoCAD directement sur le premier objet transmis.',
    outputs: 'Nœud terminal (aucune sortie requise).',
    tip: 'Reliez ce nœud après un filtre ou une modification pour contrôler visuellement le résultat dans AutoCAD.',
    recommendedNext: [],
  },
  output_cad_table: {
    inputs: 'Attend summaryRows, blocks, layers ou entities depuis le flux amont.',
    operation: 'Génère un véritable tableau natif AutoCAD (AcDbTable) directement dans le dessin actif.',
    outputs: 'Nœud terminal (aucune sortie requise).',
    tip: 'Idéal après « Métré & MLeaders » ou « Scanner les Blocs » pour insérer la légende chiffrée dans le plan.',
    recommendedNext: [],
  },
  output_export_excel: {
    inputs: 'Attend summaryRows, entities, blocks, layers ou handles.',
    operation: 'Génère et télécharge un fichier Excel (.xlsx) ou CSV (.csv) structuré avec les données du flux.',
    outputs: 'Nœud terminal (aucune sortie requise).',
    tip: 'Peut être branché en parallèle d’une action visuelle pour archiver l’état du dessin.',
    recommendedNext: [],
  },
  output_summary_report: {
    inputs: 'Attend n’importe quel flux ou rapport de nettoyage amont.',
    operation: 'Consolide les compteurs finaux et écrit une entrée de synthèse dans le journal d’exécution.',
    outputs: 'Nœud terminal (aucune sortie requise).',
    tip: 'Utile sur la branche « Non » d’une condition pour confirmer que le dessin était déjà conforme.',
    recommendedNext: [],
  },
};
