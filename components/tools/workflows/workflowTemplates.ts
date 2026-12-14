import type {
  WorkflowCatalogItem,
  WorkflowDefinition,
  WorkflowNode,
  WorkflowNodeType,
} from './workflowTypes';
import { defaultNodeDescriptorRegistry } from './registry/NodeDescriptorRegistry';

export interface CadCommandPreset {
  id: string;
  label: string;
  command: string;
  argsText: string;
  selectionMode: 'pickfirst' | 'none';
  outputCaptureMode: 'created' | 'modified' | 'merged' | 'upstream';
  description: string;
  aliases?: string[];
  category?: string;
  risk?: 'safe' | 'interactive' | 'destructive';
}

export const CAD_COMMAND_PRESETS: CadCommandPreset[] = [
  // --- Courant (sélection / transformation) ---
  {
    id: 'erase_selected',
    label: 'Effacer la sélection (ERASE)',
    command: '_.ERASE',
    argsText: '',
    selectionMode: 'pickfirst',
    outputCaptureMode: 'upstream',
    description: 'Supprime les objets transmis par le flux (sélection PickFirst).',
    aliases: ['EF', 'E', 'DELETE'],
    category: 'Édition',
    risk: 'destructive',
  },
  {
    id: 'copy_interactive',
    label: 'Copier (COPY) - interactif',
    command: '_.COPY',
    argsText: '',
    selectionMode: 'pickfirst',
    outputCaptureMode: 'created',
    description: 'Copie les objets du flux. AutoCAD demandera le point de base et le déplacement (interactif).',
    aliases: ['CP', 'COPIER'],
    category: 'Édition',
    risk: 'interactive',
  },
  {
    id: 'copy_displacement',
    label: 'Copier avec déplacement (COPY)',
    command: '_.COPY',
    argsText: '0,0,0\n@1000,0,0\n<ENTER>',
    selectionMode: 'pickfirst',
    outputCaptureMode: 'created',
    description: 'Copie les objets du flux avec un déplacement paramétrable (remplacez les coordonnées).',
    aliases: ['CP', 'COPIER'],
    category: 'Édition',
    risk: 'safe',
  },
  {
    id: 'move_interactive',
    label: 'Déplacer (MOVE) - interactif',
    command: '_.MOVE',
    argsText: '',
    selectionMode: 'pickfirst',
    outputCaptureMode: 'modified',
    description: 'Déplace les objets du flux. AutoCAD demandera le point de base et la destination (interactif).',
    aliases: ['D', 'DP', 'DEPLACER'],
    category: 'Édition',
    risk: 'interactive',
  },
  {
    id: 'move_displacement',
    label: 'Déplacer avec déplacement (MOVE)',
    command: '_.MOVE',
    argsText: '0,0,0\n@1000,0,0',
    selectionMode: 'pickfirst',
    outputCaptureMode: 'modified',
    description: 'Déplace les objets du flux avec un déplacement paramétrable (remplacez les coordonnées).',
    aliases: ['D', 'DP', 'DEPLACER'],
    category: 'Édition',
    risk: 'safe',
  },
  {
    id: 'mirror_interactive_keep',
    label: 'Miroir (MIRROR) - conserver source',
    command: '_.MIRROR',
    argsText: '0,0\n0,1000\nN',
    selectionMode: 'pickfirst',
    outputCaptureMode: 'created',
    description: 'Miroir des objets du flux selon 2 points d’axe (à adapter). Conserve la source (N).',
    aliases: ['MI', 'MIROIR'],
    category: 'Édition',
    risk: 'interactive',
  },
  {
    id: 'mirror_interactive_delete',
    label: 'Miroir (MIRROR) - supprimer source',
    command: '_.MIRROR',
    argsText: '0,0\n0,1000\nY',
    selectionMode: 'pickfirst',
    outputCaptureMode: 'merged',
    description: 'Miroir des objets du flux selon 2 points d’axe (à adapter). Supprime la source (Y).',
    aliases: ['MI', 'MIROIR'],
    category: 'Édition',
    risk: 'destructive',
  },
  {
    id: 'rotate_interactive',
    label: 'Rotation (ROTATE) - interactif',
    command: '_.ROTATE',
    argsText: '0,0\n45',
    selectionMode: 'pickfirst',
    outputCaptureMode: 'modified',
    description: 'Fait pivoter les objets du flux (point de base + angle à adapter).',
    aliases: ['RO', 'ROTATION'],
    category: 'Édition',
    risk: 'interactive',
  },
  {
    id: 'scale_interactive',
    label: 'Échelle (SCALE) - interactif',
    command: '_.SCALE',
    argsText: '0,0\n2',
    selectionMode: 'pickfirst',
    outputCaptureMode: 'modified',
    description: 'Met les objets du flux à l’échelle (point de base + facteur à adapter).',
    aliases: ['EC', 'ECHELLE'],
    category: 'Édition',
    risk: 'interactive',
  },

  // --- Géométrie / correction ---
  {
    id: 'explode_capture',
    label: 'Exploser & capturer résultats',
    command: '_.EXPLODE',
    argsText: '',
    selectionMode: 'pickfirst',
    outputCaptureMode: 'created',
    description: 'Décompose les blocs/polylignes transmis et transmet les nouvelles entités créées.',
    aliases: ['X', 'DECOMPOSER'],
    category: 'Géométrie',
    risk: 'safe',
  },
  {
    id: 'join_entities',
    label: 'Joindre (JOIN)',
    command: '_.JOIN',
    argsText: '',
    selectionMode: 'pickfirst',
    outputCaptureMode: 'merged',
    description: 'Joint les objets compatibles du flux en une seule entité (JOIN natif).',
    aliases: ['J', 'JOINDRE'],
    category: 'Géométrie',
    risk: 'safe',
  },
  {
    id: 'pedit_join',
    label: 'Joindre polylignes (PEDIT)',
    command: '_.PEDIT',
    argsText: 'M\n<SELECTION>\n<ENTER>\nJ\n0.01\n<ENTER>',
    selectionMode: 'pickfirst',
    outputCaptureMode: 'merged',
    description: 'Assemble les lignes/arcs/polylignes du flux avec une tolérance de 0.01.',
    aliases: ['PE', 'PEDIT'],
    category: 'Géométrie',
    risk: 'safe',
  },
  {
    id: 'overkill_clean',
    label: 'Nettoyer doublons (OVERKILL)',
    command: '_.OVERKILL',
    argsText: '',
    selectionMode: 'pickfirst',
    outputCaptureMode: 'modified',
    description: 'Supprime les doublons/superpositions sur les objets sélectionnés.',
    aliases: ['OVERKILL'],
    category: 'Nettoyage',
    risk: 'destructive',
  },
  {
    id: 'flatten_objects',
    label: 'Aplatir en 2D (FLATTEN)',
    command: '_.FLATTEN',
    argsText: '',
    selectionMode: 'pickfirst',
    outputCaptureMode: 'modified',
    description: 'Projette les objets du flux sur le plan 2D (selon disponibilité commande).',
    aliases: ['FLATTEN'],
    category: 'Géométrie',
    risk: 'safe',
  },
  {
    id: 'burst_blocks',
    label: 'Éclater blocs (BURST)',
    command: '_.BURST',
    argsText: '',
    selectionMode: 'pickfirst',
    outputCaptureMode: 'created',
    description: 'Éclate les blocs en conservant les valeurs d’attributs (si disponible).',
    aliases: ['BURST'],
    category: 'Blocs',
    risk: 'safe',
  },

  // --- Calques / organisation ---
  {
    id: 'layer_new_set',
    label: 'Créer/Activer calque (-LAYER)',
    command: '_.-LAYER',
    argsText: 'N\n{{layer}}\nM\n{{layer}}\nC\n7\n{{layer}}\n\n',
    selectionMode: 'none',
    outputCaptureMode: 'upstream',
    description: 'Crée (si besoin) puis active un calque. Utilise {{layer}} ou remplacez par un nom.',
    aliases: ['-LA', '-LAYER', 'CALQUE'],
    category: 'Calques',
    risk: 'safe',
  },
  {
    id: 'layer_freeze',
    label: 'Geler calque (-LAYER Freeze)',
    command: '_.-LAYER',
    argsText: 'F\n{{layer}}\n\n',
    selectionMode: 'none',
    outputCaptureMode: 'upstream',
    description: 'Gèle le calque ciblé (ou {{layer}} depuis le flux).',
    aliases: ['-LA', '-LAYER'],
    category: 'Calques',
    risk: 'safe',
  },
  {
    id: 'layer_off',
    label: 'Éteindre calque (-LAYER Off)',
    command: '_.-LAYER',
    argsText: 'OFF\n{{layer}}\n\n',
    selectionMode: 'none',
    outputCaptureMode: 'upstream',
    description: 'Éteint le calque ciblé sans le geler.',
    aliases: ['-LA', '-LAYER'],
    category: 'Calques',
    risk: 'safe',
  },
  {
    id: 'layer_lock',
    label: 'Verrouiller calque (-LAYER Lock)',
    command: '_.-LAYER',
    argsText: 'LO\n{{layer}}\n\n',
    selectionMode: 'none',
    outputCaptureMode: 'upstream',
    description: 'Verrouille le calque ciblé.',
    aliases: ['-LA', '-LAYER'],
    category: 'Calques',
    risk: 'safe',
  },

  // --- Nettoyage / maintenance dessin ---
  {
    id: 'purge_all',
    label: 'Purge profonde (-PURGE All)',
    command: '_.-PURGE',
    argsText: 'A\n*\nN',
    selectionMode: 'none',
    outputCaptureMode: 'upstream',
    description: 'Purge tous les éléments non référencés sans boîte de dialogue.',
    aliases: ['-PU', '-PURGE'],
    category: 'Nettoyage',
    risk: 'destructive',
  },
  {
    id: 'purge_blocks',
    label: 'Purger les blocs (-PURGE B)',
    command: '_.-PURGE',
    argsText: 'B\n*\nN',
    selectionMode: 'none',
    outputCaptureMode: 'upstream',
    description: 'Purge uniquement les définitions de blocs non référencées.',
    aliases: ['-PU', '-PURGE'],
    category: 'Nettoyage',
    risk: 'destructive',
  },
  {
    id: 'purge_regapps',
    label: 'Purger RegApps (-PURGE R)',
    command: '_.-PURGE',
    argsText: 'R\n*\nN',
    selectionMode: 'none',
    outputCaptureMode: 'upstream',
    description: 'Supprime les applications enregistrées inutilisées (souvent utile avant partage).',
    aliases: ['-PU', '-PURGE'],
    category: 'Nettoyage',
    risk: 'safe',
  },
  {
    id: 'audit_fix',
    label: 'Audit & corriger (AUDIT)',
    command: '_.AUDIT',
    argsText: 'Y',
    selectionMode: 'none',
    outputCaptureMode: 'upstream',
    description: 'Vérifie et corrige les erreurs du dessin actif.',
    aliases: ['AUDIT'],
    category: 'Maintenance',
    risk: 'safe',
  },
  {
    id: 'regen_all',
    label: 'Régénérer toutes les vues',
    command: '_.REGENALL',
    argsText: '',
    selectionMode: 'none',
    outputCaptureMode: 'upstream',
    description: 'Force le recalcul graphique de tout le dessin AutoCAD.',
    aliases: ['REA', 'REGENALL'],
    category: 'Affichage',
    risk: 'safe',
  },
  {
    id: 'zoom_extents',
    label: 'Zoom étendu (_ZOOM E)',
    command: '_.ZOOM',
    argsText: '_E',
    selectionMode: 'none',
    outputCaptureMode: 'upstream',
    description: "Cadre la vue active sur l'ensemble des objets du modèle.",
    aliases: ['Z', 'ZOOM'],
    category: 'Affichage',
    risk: 'safe',
  },
  {
    id: 'qsave_dwg',
    label: 'Enregistrer le DWG (QSAVE)',
    command: '_.QSAVE',
    argsText: '',
    selectionMode: 'none',
    outputCaptureMode: 'upstream',
    description: 'Sauvegarde silencieuse du dessin actif sur disque.',
    aliases: ['QSAVE'],
    category: 'Fichier',
    risk: 'safe',
  },
  {
    id: 'paste_special',
    label: 'Collage spécial (PASTESPEC) - interactif',
    command: '_.PASTESPEC',
    argsText: '',
    selectionMode: 'none',
    outputCaptureMode: 'created',
    description: 'Ouvre le collage spécial (souvent interactif). Utile pour coller depuis le presse-papiers.',
    aliases: ['CO', 'COLLAGSPEC', 'PASTESPEC'],
    category: 'Presse-papiers',
    risk: 'interactive',
  },
];

export const MODAL_COMMAND_WARNINGS: Record<string, string> = {
  PURGE: '_.-PURGE',
  HATCH: '_.-HATCH',
  BHATCH: '_.-BHATCH',
  INSERT: '_.-INSERT',
  LAYER: '_.-LAYER',
  BLOCK: '_.-BLOCK',
  PLOT: '_.-PLOT',
  WBLOCK: '_.-WBLOCK',
  STYLE: '_.-STYLE',
  DIMSTYLE: '_.-DIMSTYLE',
  EXPORTPDF: '_.-EXPORT',
};

export const WORKFLOW_NODE_CATALOG: WorkflowCatalogItem[] =
  defaultNodeDescriptorRegistry.getCatalogItems();

export function getCatalogItem(type: WorkflowNodeType): WorkflowCatalogItem {
  return defaultNodeDescriptorRegistry.getOrFallback(type);
}

export function createWorkflowNode(
  type: WorkflowNodeType,
  x: number,
  y: number,
  overrides?: Partial<WorkflowNode>
): WorkflowNode {
  const meta = getCatalogItem(type);
  return {
    id: `node_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    type,
    label: overrides?.label || meta.label,
    x: Math.round(x / 20) * 20,
    y: Math.round(y / 20) * 20,
    disabled: overrides?.disabled ?? false,
    onError: overrides?.onError ?? 'stop',
    config: { ...meta.defaultConfig, ...(overrides?.config || {}) },
  };
}

export function autoLayoutWorkflow(def: WorkflowDefinition): WorkflowDefinition {
  const nodes = def.nodes;
  if (nodes.length === 0) return def;

  const incoming = new Map<string, number>();
  const adj = new Map<string, string[]>();
  nodes.forEach((n) => {
    incoming.set(n.id, 0);
    adj.set(n.id, []);
  });

  def.edges.forEach((e) => {
    if (adj.has(e.source) && incoming.has(e.target)) {
      adj.get(e.source)!.push(e.target);
      incoming.set(e.target, (incoming.get(e.target) || 0) + 1);
    }
  });

  const level = new Map<string, number>();
  const queue: string[] = [];
  nodes.forEach((n) => {
    if ((incoming.get(n.id) || 0) === 0) {
      level.set(n.id, 0);
      queue.push(n.id);
    }
  });

  let guard = 0;
  while (queue.length > 0 && guard < nodes.length * 4) {
    guard++;
    const curr = queue.shift()!;
    const currLvl = level.get(curr) || 0;
    for (const next of adj.get(curr) || []) {
      const candidate = currLvl + 1;
      if ((level.get(next) ?? -1) < candidate) {
        level.set(next, candidate);
      }
      incoming.set(next, Math.max(0, (incoming.get(next) || 0) - 1));
      if (incoming.get(next) === 0) {
        queue.push(next);
      }
    }
  }

  nodes.forEach((n) => {
    if (!level.has(n.id)) level.set(n.id, 0);
  });

  const columns = new Map<number, WorkflowNode[]>();
  nodes.forEach((n) => {
    const col = level.get(n.id) || 0;
    if (!columns.has(col)) columns.set(col, []);
    columns.get(col)!.push(n);
  });

  const updatedPositions = new Map<string, { x: number; y: number }>();
  const sortedCols = Array.from(columns.keys()).sort((a, b) => a - b);
  sortedCols.forEach((colIdx) => {
    const list = columns.get(colIdx)!.sort((a, b) => a.y - b.y);
    const totalHeight = (list.length - 1) * 160;
    const startY = Math.max(80, 260 - totalHeight / 2);
    list.forEach((node, rowIdx) => {
      updatedPositions.set(node.id, {
        x: 80 + colIdx * 340,
        y: Math.round((startY + rowIdx * 160) / 20) * 20,
      });
    });
  });

  return {
    ...def,
    nodes: nodes.map((n) => ({
      ...n,
      ...(updatedPositions.get(n.id) || {}),
    })),
    updatedAt: new Date().toISOString(),
  };
}

export const WORKFLOW_TEMPLATES: WorkflowDefinition[] = [
  {
    id: 'tpl_audit_standardize',
    name: 'Audit & Standardisation DWG',
    description:
      'Interroge les objets du calque 0, vérifie la présence d’entités avec branche conditionnelle, valide puis standardise vers un calque normalisé.',
    category: 'Livraison & Normes',
    routingMode: 'bezier',
    updatedAt: '2026-01-01T00:00:00.000Z',
    isTemplate: true,
    nodes: [
      {
        id: 'n1',
        type: 'source_query_entities',
        label: 'Entités sur Calque 0',
        x: 80,
        y: 180,
        onError: 'stop',
        config: { layer: '0', entityType: 'ALL', blockName: '', maxResults: 500 },
      },
      {
        id: 'n2',
        type: 'logic_condition',
        label: 'Objets détectés ?',
        x: 420,
        y: 180,
        onError: 'stop',
        config: { operator: 'gt', threshold: 0, targetMetric: 'count' },
      },
      {
        id: 'n3',
        type: 'action_create_layer',
        label: 'Créer KJL_STANDARD',
        x: 760,
        y: 80,
        onError: 'stop',
        config: {
          layerName: 'KJL_STANDARD',
          color: '3',
          linetype: 'Continuous',
          lineweight: 'LineWeight025',
          visible: true,
          isFrozen: false,
          isLocked: false,
          isPlottable: true,
        },
      },
      {
        id: 'n4',
        type: 'action_batch_modify',
        label: 'Migrer & Couleur DuCalque',
        x: 1100,
        y: 80,
        onError: 'stop',
        config: {
          layer: 'KJL_STANDARD',
          newLayerColor: '3',
          color: 'ByLayer',
          linetype: 'ByLayer',
          lineweight: 'ByLayer',
          linetypeScale: '',
        },
      },
      {
        id: 'n5',
        type: 'output_export_excel',
        label: 'Export Audit Excel',
        x: 1440,
        y: 80,
        onError: 'continue',
        config: { format: 'xlsx', filePrefix: 'Audit_Calque_0' },
      },
      {
        id: 'n6',
        type: 'output_summary_report',
        label: 'Dessin déjà conforme',
        x: 760,
        y: 280,
        onError: 'continue',
        config: { title: 'Aucune entité hors norme sur calque 0' },
      },
    ],
    edges: [
      { id: 'e1', source: 'n1', sourcePort: 'out', target: 'n2', targetPort: 'in' },
      { id: 'e2', source: 'n2', sourcePort: 'true', target: 'n3', targetPort: 'in' },
      { id: 'e3', source: 'n3', sourcePort: 'out', target: 'n4', targetPort: 'in' },
      { id: 'e4', source: 'n4', sourcePort: 'out', target: 'n5', targetPort: 'in' },
      { id: 'e5', source: 'n2', sourcePort: 'false', target: 'n6', targetPort: 'in' },
    ],
  },
  {
    id: 'tpl_clean_deliverable',
    name: 'Nettoyage Géométrique & Purge',
    description:
      'Pipeline complet avant envoi client : Audit d’erreurs, Overkill, purge des blocs inutilisés puis bilan chiffré.',
    category: 'Qualité DWG',
    routingMode: 'bezier',
    updatedAt: '2026-01-01T00:00:00.000Z',
    isTemplate: true,
    nodes: [
      {
        id: 'c1',
        type: 'source_fetch_layers',
        label: 'État Initial Calques',
        x: 80,
        y: 160,
        onError: 'stop',
        config: { includeTakeoff: false, unitScale: 1.0 },
      },
      {
        id: 'c2',
        type: 'action_drawing_cleanup',
        label: 'Audit + Overkill + Purge',
        x: 420,
        y: 160,
        onError: 'stop',
        config: {
          audit: true,
          fixErrors: true,
          overkill: true,
          purge: true,
          purgeEmpty: true,
          ignoreLayer: false,
          ignoreColor: false,
          tolerance: 0.001,
        },
      },
      {
        id: 'c3',
        type: 'action_purge_blocks',
        label: 'Purge Blocs Restants',
        x: 760,
        y: 160,
        onError: 'continue',
        config: { previewOnly: false },
      },
      {
        id: 'c4',
        type: 'output_summary_report',
        label: 'Rapport Livraison',
        x: 1100,
        y: 160,
        onError: 'continue',
        config: { title: 'Bilan Nettoyage avant Livraison' },
      },
    ],
    edges: [
      { id: 'ce1', source: 'c1', sourcePort: 'out', target: 'c2', targetPort: 'in' },
      { id: 'ce2', source: 'c2', sourcePort: 'out', target: 'c3', targetPort: 'in' },
      { id: 'ce3', source: 'c3', sourcePort: 'out', target: 'c4', targetPort: 'in' },
    ],
  },
  {
    id: 'tpl_blocks_highlight_export',
    name: 'Contrôle Blocs & Métré Excel',
    description:
      'Scanne tous les blocs du dessin, filtre selon un nom ou seuil, met en évidence dans AutoCAD et exporte le métré.',
    category: 'Métré & Contrôle',
    routingMode: 'bezier',
    updatedAt: '2026-01-01T00:00:00.000Z',
    isTemplate: true,
    nodes: [
      {
        id: 'b1',
        type: 'source_scan_blocks',
        label: 'Inventaire Blocs DWG',
        x: 80,
        y: 160,
        onError: 'stop',
        config: { includeXrefs: false },
      },
      {
        id: 'b2',
        type: 'logic_filter',
        label: 'Filtrer Blocs Actifs',
        x: 420,
        y: 160,
        onError: 'stop',
        config: { layerPattern: '', blockPattern: '*', entityType: 'ALL', minBlockCount: 1 },
      },
      {
        id: 'b3',
        type: 'action_highlight_blocks',
        label: 'Halo Contrôle Visuel',
        x: 760,
        y: 80,
        onError: 'continue',
        config: { blockNamesText: '', paddingPercent: 18, transparency: 65, fillHatch: true },
      },
      {
        id: 'b4',
        type: 'output_export_excel',
        label: 'Métré Blocs (.xlsx)',
        x: 760,
        y: 260,
        onError: 'continue',
        config: {
          format: 'xlsx',
          exportProfile: 'coordinates',
          dataSource: 'auto',
          columnsPreset: 'coordinates',
          includeCoordinates: true,
          enrichCoordinates: true,
          onlyBlocks: true,
          filePrefix: 'Metre_Blocs_DWG',
        },
      },
    ],
    edges: [
      { id: 'be1', source: 'b1', sourcePort: 'out', target: 'b2', targetPort: 'in' },
      { id: 'be2', source: 'b2', sourcePort: 'out', target: 'b3', targetPort: 'in' },
      { id: 'be3', source: 'b2', sourcePort: 'out', target: 'b4', targetPort: 'in' },
    ],
  },
  {
    id: 'tpl_hybrid_explode_standardize',
    name: 'Hybride : Exploser + Capturer + Standardiser',
    description:
      'Interroge des blocs cibles, exécute _.EXPLODE dans AutoCAD en capturant les nouvelles entités créées puis les migre sur un calque normalisé.',
    category: 'Hybride Commandes',
    routingMode: 'bezier',
    updatedAt: '2026-01-01T00:00:00.000Z',
    isTemplate: true,
    nodes: [
      {
        id: 'he1',
        type: 'source_query_entities',
        label: 'Blocs à décomposer',
        x: 80,
        y: 160,
        onError: 'stop',
        config: { layer: '*', entityType: 'BLOCK', blockName: '', maxResults: 300 },
      },
      {
        id: 'he2',
        type: 'logic_pause',
        label: 'Confirmer explosion',
        x: 420,
        y: 160,
        onError: 'stop',
        config: { prompt: 'Confirmez la décomposition (EXPLODE) des blocs détectés.' },
      },
      {
        id: 'he3',
        type: 'action_cad_command',
        label: '_.EXPLODE (Capture créés)',
        x: 760,
        y: 160,
        onError: 'stop',
        config: {
          presetId: 'explode_capture',
          command: '_.EXPLODE',
          argsText: '',
          selectionMode: 'pickfirst',
          suppressDialogs: true,
          bringToFront: false,
          outputCaptureMode: 'created',
          maxCaptured: 1000,
        },
      },
      {
        id: 'he4',
        type: 'action_batch_modify',
        label: 'Migrer entités créées',
        x: 1100,
        y: 160,
        onError: 'stop',
        config: {
          layer: 'KJL_STANDARD',
          newLayerColor: '3',
          color: 'ByLayer',
          linetype: 'ByLayer',
          lineweight: 'ByLayer',
          linetypeScale: '',
        },
      },
    ],
    edges: [
      { id: 'hee1', source: 'he1', sourcePort: 'out', target: 'he2', targetPort: 'in' },
      { id: 'hee2', source: 'he2', sourcePort: 'out', target: 'he3', targetPort: 'in' },
      { id: 'hee3', source: 'he3', sourcePort: 'out', target: 'he4', targetPort: 'in' },
    ],
  },
  {
    id: 'tpl_hybrid_takeoff_table_excel',
    name: 'Hybride : Métré + Tableau AutoCAD + Excel',
    description:
      'Calcule le métré des calques et synchronise les repères MLeader, insère un Tableau AutoCAD natif et exporte vers Excel.',
    category: 'Métré & Livrables',
    routingMode: 'bezier',
    updatedAt: '2026-01-01T00:00:00.000Z',
    isTemplate: true,
    nodes: [
      {
        id: 'ht1',
        type: 'action_sync_takeoff_mleaders',
        label: 'Métré & Sync MLeaders',
        x: 80,
        y: 160,
        onError: 'stop',
        config: { unitScale: 1.0, layerName: '', syncMLeaders: true },
      },
      {
        id: 'ht2',
        type: 'output_cad_table',
        label: 'Tableau Métré DWG',
        x: 440,
        y: 80,
        onError: 'continue',
        config: {
          title: 'Métré Réseaux & Calques',
          headerName: 'Calque',
          headerCount: 'Longueur / Surface',
          headerType: 'Objets',
        },
      },
      {
        id: 'ht3',
        type: 'output_export_excel',
        label: 'Export Métré (.xlsx)',
        x: 440,
        y: 260,
        onError: 'continue',
        config: { format: 'xlsx', filePrefix: 'Metre_Calques_DWG' },
      },
    ],
    edges: [
      { id: 'hte1', source: 'ht1', sourcePort: 'out', target: 'ht2', targetPort: 'in' },
      { id: 'hte2', source: 'ht1', sourcePort: 'out', target: 'ht3', targetPort: 'in' },
    ],
  },
];
