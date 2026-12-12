import type {
  WorkflowCatalogItem,
  WorkflowDefinition,
  WorkflowNode,
  WorkflowNodeType,
} from './workflowTypes';

export const WORKFLOW_NODE_CATALOG: WorkflowCatalogItem[] = [
  // SOURCES
  {
    type: 'source_query_entities',
    category: 'source',
    label: 'Requête Entités DWG',
    shortDesc: 'Filtrer le dessin actif par calque, type ou nom de bloc',
    hasInput: false,
    outputs: [{ id: 'out', label: 'Entités' }],
    defaultConfig: {
      layer: '',
      entityType: 'ALL',
      blockName: '',
      maxResults: 500,
    },
  },
  {
    type: 'source_select_cad',
    category: 'source',
    label: 'Sélection AutoCAD',
    shortDesc: 'Sélection interactive des objets directement dans le DWG',
    hasInput: false,
    outputs: [{ id: 'out', label: 'Sélection' }],
    defaultConfig: {},
  },
  {
    type: 'source_scan_blocks',
    category: 'source',
    label: 'Scanner les Blocs',
    shortDesc: 'Inventaire complet des blocs et comptage du dessin',
    hasInput: false,
    outputs: [{ id: 'out', label: 'Blocs' }],
    defaultConfig: {
      includeXrefs: false,
    },
  },
  {
    type: 'source_fetch_layers',
    category: 'source',
    label: 'Lire Calques & Métré',
    shortDesc: 'Charger les calques du dessin et métriques associées',
    hasInput: false,
    outputs: [{ id: 'out', label: 'Calques' }],
    defaultConfig: {
      includeTakeoff: true,
      unitScale: 1.0,
    },
  },
  {
    type: 'source_manual_handles',
    category: 'source',
    label: 'Handles Manuels',
    shortDesc: 'Injecter une liste explicite de handles AutoCAD',
    hasInput: false,
    outputs: [{ id: 'out', label: 'Handles' }],
    defaultConfig: {
      handlesText: '',
    },
  },

  // ACTIONS
  {
    type: 'action_batch_modify',
    category: 'action',
    label: 'Modifier Propriétés',
    shortDesc: 'Appliquer calque, couleur ACI/RGB, ligne et épaisseur',
    hasInput: true,
    outputs: [{ id: 'out', label: 'Modifiés' }],
    defaultConfig: {
      layer: '',
      newLayerColor: '3',
      color: '',
      linetype: '',
      lineweight: '',
      linetypeScale: '',
    },
  },
  {
    type: 'action_create_layer',
    category: 'action',
    label: 'Standardiser Calque',
    shortDesc: 'Créer ou mettre à jour un calque normalisé AutoCAD',
    hasInput: true,
    outputs: [{ id: 'out', label: 'Calque prêt' }],
    defaultConfig: {
      layerName: 'KJL_STANDARD',
      color: '3',
      linetype: 'Continuous',
      lineweight: 'ByLineWeightDefault',
      visible: true,
      isFrozen: false,
      isLocked: false,
      isPlottable: true,
    },
  },
  {
    type: 'action_colorize_blocks',
    category: 'action',
    label: 'Coloriser Blocs',
    shortDesc: 'Appliquer une couleur ACI ou RGB aux blocs ciblés',
    hasInput: true,
    outputs: [{ id: 'out', label: 'Colorisés' }],
    defaultConfig: {
      color: '30',
      blockNamesText: '',
    },
  },
  {
    type: 'action_highlight_blocks',
    category: 'action',
    label: 'Surbrillance Blocs',
    shortDesc: 'Générer un halo visuel autour des blocs dans AutoCAD',
    hasInput: true,
    outputs: [{ id: 'out', label: 'Surlignés' }],
    defaultConfig: {
      blockNamesText: '',
      paddingPercent: 18,
      transparency: 65,
      fillHatch: true,
    },
  },
  {
    type: 'action_clear_highlights',
    category: 'action',
    label: 'Effacer Surbrillances',
    shortDesc: 'Nettoyer les halos KJL_HIGHLIGHT du dessin actif',
    hasInput: true,
    outputs: [{ id: 'out', label: 'Nettoyé' }],
    defaultConfig: {},
  },
  {
    type: 'action_drawing_cleanup',
    category: 'action',
    label: 'Nettoyage DWG',
    shortDesc: 'Audit, Overkill géométrique et Purge profonde multi-passes',
    hasInput: true,
    outputs: [{ id: 'out', label: 'Rapport' }],
    defaultConfig: {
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
    type: 'action_purge_blocks',
    category: 'action',
    label: 'Purger Blocs Inutilisés',
    shortDesc: 'Supprimer les définitions de blocs non référencées',
    hasInput: true,
    outputs: [{ id: 'out', label: 'Purgés' }],
    defaultConfig: {
      previewOnly: false,
    },
  },
  {
    type: 'action_replace_blocks',
    category: 'action',
    label: 'Remplacer Blocs',
    shortDesc: 'Substituer les blocs source par un bloc cible du DWG',
    hasInput: true,
    outputs: [{ id: 'out', label: 'Remplacés' }],
    defaultConfig: {
      sourceBlockNamesText: '',
      targetBlockName: '',
      scope: 'all_layouts',
      preserveLayer: true,
      preserveRotation: true,
      preserveScale: true,
      preserveAttributes: true,
      purgeOldBlocks: false,
    },
  },

  // LOGIC
  {
    type: 'logic_filter',
    category: 'logic',
    label: 'Filtrer Contexte',
    shortDesc: 'Sous-filtrer entités ou blocs par calque, nom ou seuil',
    hasInput: true,
    outputs: [{ id: 'out', label: 'Filtrés' }],
    defaultConfig: {
      layerPattern: '',
      blockPattern: '',
      entityType: 'ALL',
      minBlockCount: 1,
    },
  },
  {
    type: 'logic_condition',
    category: 'logic',
    label: 'Condition / Branche',
    shortDesc: 'Orienter le flux selon le nombre d’éléments ou un critère',
    hasInput: true,
    outputs: [
      { id: 'true', label: 'Oui' },
      { id: 'false', label: 'Non' },
    ],
    defaultConfig: {
      operator: 'gt',
      threshold: 0,
      targetMetric: 'auto',
    },
  },
  {
    type: 'logic_pause',
    category: 'logic',
    label: 'Validation Manuelle',
    shortDesc: 'Suspendre le pipeline pour vérifier le contexte avant action',
    hasInput: true,
    outputs: [{ id: 'out', label: 'Validé' }],
    defaultConfig: {
      prompt: 'Vérifiez le nombre d’objets détectés avant de modifier AutoCAD.',
    },
  },

  // OUTPUTS
  {
    type: 'output_zoom_entities',
    category: 'output',
    label: 'Zoom AutoCAD',
    shortDesc: 'Cadrer la vue AutoCAD sur le premier objet transmis',
    hasInput: true,
    outputs: [],
    defaultConfig: {
      bringToFront: true,
    },
  },
  {
    type: 'output_export_excel',
    category: 'output',
    label: 'Export Excel / CSV',
    shortDesc: 'Générer un fichier .xlsx ou .csv avec les données du flux',
    hasInput: true,
    outputs: [],
    defaultConfig: {
      format: 'xlsx',
      filePrefix: 'KJL_Workflow_Export',
    },
  },
  {
    type: 'output_summary_report',
    category: 'output',
    label: 'Bilan & Synthèse',
    shortDesc: 'Consolider le bilan final dans le journal du pipeline',
    hasInput: true,
    outputs: [],
    defaultConfig: {
      title: 'Bilan d’exécution CAD',
    },
  },
];

export function getCatalogItem(type: WorkflowNodeType): WorkflowCatalogItem {
  return (
    WORKFLOW_NODE_CATALOG.find((item) => item.type === type) ||
    WORKFLOW_NODE_CATALOG[0]
  );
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
        config: { format: 'xlsx', filePrefix: 'Metre_Blocs_DWG' },
      },
    ],
    edges: [
      { id: 'be1', source: 'b1', sourcePort: 'out', target: 'b2', targetPort: 'in' },
      { id: 'be2', source: 'b2', sourcePort: 'out', target: 'b3', targetPort: 'in' },
      { id: 'be3', source: 'b2', sourcePort: 'out', target: 'b4', targetPort: 'in' },
    ],
  },
];
