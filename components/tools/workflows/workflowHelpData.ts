import {
  defaultNodeDescriptorRegistry,
  type NodeFlowContract,
} from './registry/NodeDescriptorRegistry';
import type { WorkflowNodeType } from './workflowTypes';

export type { NodeFlowContract };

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
    id: 'dxf-explorer',
    title: 'Bibliothèque d’entités DXF',
    zone: 'Barre supérieure',
    summary:
      'Explore les familles d’entités DXF, leurs classes AutoCAD et propriétés géométriques usuelles. Inspecte un échantillon du DWG connecté puis applique le type comme source ou filtre au workflow.',
    gesture: 'DXF → sélectionner un type → Inspecter ou Appliquer',
    cadTip: 'Les polylignes, textes et blocs partagent des filtres de requête génériques; la classe AutoCAD observée reste affichée dans les résultats.',
    placement: 'bottom',
  },
  {
    id: 'preflight',
    title: 'Vérifier avant lancement',
    zone: 'Barre supérieure',
    summary:
      'Contrôle les connexions, ports, cycles et paramètres obligatoires. En mode AutoCAD réel, repère aussi les commandes à risque et demande une confirmation avant leur lancement.',
    gesture: 'Vérifier → corriger ou confirmer les avertissements',
    cadTip: 'Une erreur structurelle bloque le lancement. Pour une action destructrice, placez une Validation Manuelle sur tous les chemins amont.',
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
    summary: `Catalogue de ${defaultNodeDescriptorRegistry.listAll().length} étapes réparties en Sources, Actions AutoCAD (dont Commandes & LISP), Logique (dont Boucles) et Sorties (dont Tableau AutoCAD). Le panneau entier et chaque catégorie peuvent être repliés indépendamment.`,
    gesture: 'Cliquer sur une catégorie pour la replier · Clic sur un bloc → ajout sur le canevas',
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
    id: 'canvas-style',
    title: 'Thèmes et fonds du canevas',
    zone: 'Contrôles du canevas',
    summary:
      'Personnalisez l’espace de travail avec cinq ambiances (Studio clair, Graphite, Aurora, Papier chaud et Menthe), puis choisissez un fond à points, quadrillé ou uni.',
    gesture: 'Fond → choisir une ambiance et un motif',
    cadTip: 'Le thème et le motif choisis sont mémorisés localement sur cet appareil.',
    placement: 'top',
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

export const NODE_FLOW_CONTRACTS: Record<WorkflowNodeType, NodeFlowContract> =
  defaultNodeDescriptorRegistry.getFlowContracts();
