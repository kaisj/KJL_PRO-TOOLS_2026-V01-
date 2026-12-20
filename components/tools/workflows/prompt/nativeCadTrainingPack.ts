import type { DistilledWorkflowStep, PromptMappingRule } from './promptMappingTypes';

export interface NativeCadTrainingChainSpec {
  id: string;
  title: string;
  category: string;
  description: string;
  keywords: string;
  steps: DistilledWorkflowStep[];
}

export const NATIVE_CAD_TRAINING_PACKS: NativeCadTrainingChainSpec[] = [
  {
    id: 'pack_delivery_clean',
    title: 'Pack Livraison Propre',
    category: 'Qualité DWG',
    description: 'Audit + Overkill + Purge → Purge RegApps → RegenAll → Zoom Étendu → QSave',
    keywords:
      'preparer livraison | livrer plan | nettoyer avant envoi | pack livraison | clean final',
    steps: [
      {
        nodeType: 'action_drawing_cleanup',
        label: 'Audit + Overkill + Purge',
        config: {
          audit: true,
          fixErrors: true,
          overkill: true,
          purge: true,
          purgeEmpty: true,
          tolerance: 0.001,
        },
      },
      {
        nodeType: 'action_cad_command',
        label: 'Purge RegApps',
        config: {
          presetId: 'purge_regapps',
          command: '_.-PURGE',
          argsText: 'R\n*\nN',
          selectionMode: 'none',
          suppressDialogs: true,
          outputCaptureMode: 'upstream',
        },
      },
      {
        nodeType: 'action_cad_command',
        label: '_.REGENALL',
        config: {
          presetId: 'regen_all',
          command: '_.REGENALL',
          argsText: '',
          selectionMode: 'none',
          suppressDialogs: true,
          outputCaptureMode: 'upstream',
        },
      },
      {
        nodeType: 'action_cad_command',
        label: 'Zoom Étendu',
        config: {
          presetId: 'zoom_extents',
          command: '_.ZOOM',
          argsText: '_E',
          selectionMode: 'none',
          suppressDialogs: true,
          outputCaptureMode: 'upstream',
        },
      },
      {
        nodeType: 'action_cad_command',
        label: '_.QSAVE',
        config: {
          presetId: 'qsave_dwg',
          command: '_.QSAVE',
          argsText: '',
          selectionMode: 'none',
          suppressDialogs: true,
          outputCaptureMode: 'upstream',
        },
      },
    ],
  },
  {
    id: 'pack_rebuild_2d',
    title: 'Reconstruction 2D (Flatten + PEDIT + Overkill)',
    category: 'Géométrie',
    description: 'Sélection → Aplatir Z=0 → Joindre polylignes (0.01) → Overkill → Zoom',
    keywords:
      'reconstruction 2d | reparer polylignes | aplatir et joindre | flatten join | nettoyer lignes 2d',
    steps: [
      {
        nodeType: 'source_select_cad',
        label: 'Sélection courante',
        config: { source: 'current_selection', operation: 'none', filters: { maxResults: 500 } },
      },
      {
        nodeType: 'action_cad_command',
        label: '_.FLATTEN (2D)',
        config: {
          presetId: 'flatten_objects',
          command: '_.FLATTEN',
          argsText: '',
          selectionMode: 'pickfirst',
          suppressDialogs: true,
          outputCaptureMode: 'modified',
        },
      },
      {
        nodeType: 'action_cad_command',
        label: '_.PEDIT (Joindre)',
        config: {
          presetId: 'pedit_join',
          command: '_.PEDIT',
          argsText: 'M\n<SELECTION>\n<ENTER>\nJ\n0.01\n<ENTER>',
          selectionMode: 'pickfirst',
          suppressDialogs: true,
          outputCaptureMode: 'merged',
        },
      },
      {
        nodeType: 'action_cad_command',
        label: '_.OVERKILL',
        config: {
          presetId: 'overkill_clean',
          command: '_.OVERKILL',
          argsText: '',
          selectionMode: 'pickfirst',
          suppressDialogs: true,
          outputCaptureMode: 'modified',
        },
      },
      {
        nodeType: 'output_zoom_entities',
        label: 'Zoom Résultat',
        config: { bringToFront: true },
      },
    ],
  },
  {
    id: 'pack_maintenance_express',
    title: 'Maintenance Express DWG',
    category: 'Maintenance',
    description: 'Purge Zéro → Purge RegApps → Audit Y → RegenAll → QSave',
    keywords: 'maintenance express | maintenance dwg | check sante dwg | reparation rapide',
    steps: [
      {
        nodeType: 'action_cad_command',
        label: 'Purge longueurs nulles',
        config: {
          presetId: 'purge_zero_length',
          command: '_.-PURGE',
          argsText: 'Z',
          selectionMode: 'none',
          suppressDialogs: true,
          outputCaptureMode: 'upstream',
        },
      },
      {
        nodeType: 'action_cad_command',
        label: 'Purge RegApps',
        config: {
          presetId: 'purge_regapps',
          command: '_.-PURGE',
          argsText: 'R\n*\nN',
          selectionMode: 'none',
          suppressDialogs: true,
          outputCaptureMode: 'upstream',
        },
      },
      {
        nodeType: 'action_cad_command',
        label: 'Audit & corriger',
        config: {
          presetId: 'audit_fix',
          command: '_.AUDIT',
          argsText: 'Y',
          selectionMode: 'none',
          suppressDialogs: true,
          outputCaptureMode: 'upstream',
        },
      },
      {
        nodeType: 'action_cad_command',
        label: '_.REGENALL',
        config: {
          presetId: 'regen_all',
          command: '_.REGENALL',
          argsText: '',
          selectionMode: 'none',
          suppressDialogs: true,
          outputCaptureMode: 'upstream',
        },
      },
      {
        nodeType: 'action_cad_command',
        label: '_.QSAVE',
        config: {
          presetId: 'qsave_dwg',
          command: '_.QSAVE',
          argsText: '',
          selectionMode: 'none',
          suppressDialogs: true,
          outputCaptureMode: 'upstream',
        },
      },
    ],
  },
  {
    id: 'pack_draworder_presentation',
    title: 'Ordre de Tracé Présentation',
    category: 'Affichage',
    description: 'Hachures arrière → Textes/cotes avant → RegenAll → Zoom Étendu',
    keywords:
      'ordre trace | preparer impression | hachures derriere textes devant | mise en ordre affichage',
    steps: [
      {
        nodeType: 'action_cad_command',
        label: '_.HATCHTOBACK',
        config: {
          presetId: 'hatch_back_order',
          command: '_.HATCHTOBACK',
          argsText: '',
          selectionMode: 'none',
          suppressDialogs: true,
          outputCaptureMode: 'upstream',
        },
      },
      {
        nodeType: 'action_cad_command',
        label: '_.TEXTTOFRONT A',
        config: {
          presetId: 'text_to_front',
          command: '_.TEXTTOFRONT',
          argsText: 'A',
          selectionMode: 'none',
          suppressDialogs: true,
          outputCaptureMode: 'upstream',
        },
      },
      {
        nodeType: 'action_cad_command',
        label: '_.REGENALL',
        config: {
          presetId: 'regen_all',
          command: '_.REGENALL',
          argsText: '',
          selectionMode: 'none',
          suppressDialogs: true,
          outputCaptureMode: 'upstream',
        },
      },
      {
        nodeType: 'action_cad_command',
        label: 'Zoom Étendu',
        config: {
          presetId: 'zoom_extents',
          command: '_.ZOOM',
          argsText: '_E',
          selectionMode: 'none',
          suppressDialogs: true,
          outputCaptureMode: 'upstream',
        },
      },
    ],
  },
  {
    id: 'pack_unlock_thaw_all_layers',
    title: 'Tout Débloquer Calques (LAYTHW + LAYON + Unlock *)',
    category: 'Calques',
    description: 'Libère tous les calques gelés, rallume les calques éteints et déverrouille *',
    keywords:
      'tout deverrouiller calques | liberer tous les calques | afficher tous les calques | reset calques',
    steps: [
      {
        nodeType: 'action_cad_command',
        label: '_.LAYTHW (Dégeler tout)',
        config: {
          presetId: 'layer_thaw_all',
          command: '_.LAYTHW',
          argsText: '',
          selectionMode: 'none',
          suppressDialogs: true,
          outputCaptureMode: 'upstream',
        },
      },
      {
        nodeType: 'action_cad_command',
        label: '_.LAYON (Allumer tout)',
        config: {
          presetId: 'layer_on_all',
          command: '_.LAYON',
          argsText: '',
          selectionMode: 'none',
          suppressDialogs: true,
          outputCaptureMode: 'upstream',
        },
      },
      {
        nodeType: 'action_cad_command',
        label: 'Déverrouiller *',
        config: {
          presetId: 'layer_unlock',
          command: '_.-LAYER',
          argsText: 'U\n*\n\n',
          selectionMode: 'none',
          suppressDialogs: true,
          outputCaptureMode: 'upstream',
        },
      },
    ],
  },
  {
    id: 'pack_burst_standardize',
    title: 'BURST Blocs + Migration Calque + Purge',
    category: 'Blocs',
    description: 'Sélection → Validation → _.BURST (garde attributs) → Migration calque → Purge Blocs',
    keywords:
      'eclater blocs propre | burst et nettoyer | decomposer blocs attributs | burst standardiser',
    steps: [
      {
        nodeType: 'source_query_entities',
        label: 'Blocs cibles',
        config: { layer: '*', entityType: 'BLOCK', blockName: '', maxResults: 300 },
      },
      {
        nodeType: 'logic_pause',
        label: 'Confirmer BURST',
        config: { prompt: 'Confirmez l’éclatement BURST des blocs ciblés.' },
      },
      {
        nodeType: 'action_cad_command',
        label: '_.BURST',
        config: {
          presetId: 'burst_blocks',
          command: '_.BURST',
          argsText: '',
          selectionMode: 'pickfirst',
          suppressDialogs: true,
          outputCaptureMode: 'created',
        },
      },
      {
        nodeType: 'action_batch_modify',
        label: 'Migrer → KJL_STANDARD',
        config: {
          layer: 'KJL_STANDARD',
          newLayerColor: '3',
          color: 'ByLayer',
          linetype: 'ByLayer',
          lineweight: 'ByLayer',
        },
      },
      {
        nodeType: 'action_purge_blocks',
        label: 'Purge Blocs',
        config: { previewOnly: false },
      },
    ],
  },
  {
    id: 'pack_sync_xref_atts',
    title: 'Synchroniser XRefs & Attributs',
    category: 'Blocs',
    description: 'Recharge toutes les XRefs, synchronise les attributs ATTSYNC et régénère',
    keywords:
      'recharger xref et attributs | sync xref | mettre a jour references externes | synchroniser dessin',
    steps: [
      {
        nodeType: 'action_cad_command',
        label: 'Recharger XRefs',
        config: {
          presetId: 'xref_reload_all',
          command: '_.-XREF',
          argsText: 'R\n*',
          selectionMode: 'none',
          suppressDialogs: true,
          outputCaptureMode: 'upstream',
        },
      },
      {
        nodeType: 'action_cad_command',
        label: 'ATTSYNC *',
        config: {
          presetId: 'attsync_all',
          command: '_.ATTSYNC',
          argsText: 'N\n*',
          selectionMode: 'none',
          suppressDialogs: true,
          outputCaptureMode: 'modified',
        },
      },
      {
        nodeType: 'action_cad_command',
        label: '_.REGENALL',
        config: {
          presetId: 'regen_all',
          command: '_.REGENALL',
          argsText: '',
          selectionMode: 'none',
          suppressDialogs: true,
          outputCaptureMode: 'upstream',
        },
      },
    ],
  },
  {
    id: 'pack_implantation_xyz_table',
    title: 'Implantation Blocs (XYZ + Tableau + Excel)',
    category: 'Métré & Livrables',
    description: 'Requête blocs → Filtre → Tableau AutoCAD interactif → Export Excel XYZ',
    keywords:
      'implantation blocs | extraire implantation | tableau coordonnees blocs | releve xyz blocs',
    steps: [
      {
        nodeType: 'source_query_entities',
        label: 'Requête Blocs',
        config: { layer: '*', entityType: 'BLOCK', blockName: '', maxResults: 1000 },
      },
      {
        nodeType: 'logic_filter',
        label: 'Filtrer Blocs',
        config: { layerPattern: '', blockPattern: '*', entityType: 'BLOCK', minBlockCount: 1 },
      },
      {
        nodeType: 'output_cad_table',
        label: 'Tableau Implantation',
        config: {
          title: 'Coordonnées Blocs (X/Y/Z)',
          headerName: 'Bloc',
          headerCount: 'Calque',
          headerType: 'X / Y / Z',
          placementMode: 'interactive',
          layer: 'KJL_TABLEAUX',
          textHeight: 2.5,
          zoomAfterInsert: true,
        },
        connectFromStepIndex: 1,
      },
      {
        nodeType: 'output_export_excel',
        label: 'Export Excel XYZ',
        config: {
          format: 'xlsx',
          exportProfile: 'coordinates',
          dataSource: 'entities',
          columnsPreset: 'coordinates',
          includeCoordinates: true,
          enrichCoordinates: true,
          onlyBlocks: true,
          filePrefix: 'Implantation_Blocs_XYZ',
        },
        connectFromStepIndex: 1,
      },
    ],
  },
];

export function buildRuleFromTrainingPack(spec: NativeCadTrainingChainSpec): PromptMappingRule {
  const now = new Date().toISOString();
  return {
    id: `pack_${spec.id}`,
    keywords: spec.keywords,
    description: spec.description,
    normalizedPrompt: spec.keywords.split('|')[0]?.trim() || spec.title,
    intent: 'macro_pipeline',
    nodeType: 'macro_pipeline',
    configJson: '',
    enabled: true,
    scope: 'workflow',
    source: 'cad_action_chain',
    steps: spec.steps.map((s) => ({ ...s, config: { ...(s.config || {}) } })),
    confidence: 0.96,
    usageCount: 0,
    successCount: 0,
    createdAt: now,
  };
}
