import type { PromptIntentKind } from '../prompt/promptMappingTypes';
import { DXF_ENTITY_FILTER_OPTIONS } from '../workflowDxfEntities';
import type {
  WorkflowCatalogItem,
  WorkflowNodeCategory,
  WorkflowNodeType,
} from '../workflowTypes';

export interface NodeFlowContract {
  inputs: string;
  operation: string;
  outputs: string;
  tip: string;
  recommendedNext: WorkflowNodeType[];
}

export interface NodePromptIntentSpec {
  value: PromptIntentKind;
  label: string;
  configJson?: string;
}

export interface WorkflowNodeDescriptor extends WorkflowCatalogItem {
  flowContract: NodeFlowContract;
  aiConfigHint: string;
  promptIntent: NodePromptIntentSpec;
}

const DEFAULT_DESCRIPTORS: WorkflowNodeDescriptor[] = [
  // =========================================================================
  // SOURCES
  // =========================================================================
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
    flowContract: {
      inputs: 'Aucune entrée requise (point de départ).',
      operation: 'Interroge le dessin AutoCAD actif selon calque, type d’entité et nom de bloc.',
      outputs: 'Transmet handles, état complet des entités (pour Undo) et compteur.',
      tip: 'Placez toujours ce nœud avant « Modifier Propriétés » pour capturer les propriétés d’origine et activer l’annulation.',
      recommendedNext: ['logic_condition', 'action_batch_modify'],
    },
    aiConfigHint:
      `lire des entités du DWG. Config: layer (string, accepte * et \"ou\"), entityType ('ALL'|'${DXF_ENTITY_FILTER_OPTIONS.map((option) => option.value).join("'|")}'), blockName (string, accepte *), maxResults (number, défaut 500)`,
    promptIntent: {
      value: 'source_query',
      label: 'Source: Requête entités DWG',
    },
  },
  {
    type: 'source_search_cad',
    category: 'source',
    label: 'Chercher dans AutoCAD',
    shortDesc: 'Blocs, textes, cotations, repères, hachures, calques, formes ou handles',
    hasInput: false,
    outputs: [{ id: 'out', label: 'Résultats' }],
    defaultConfig: {
      query: '',
      searchTarget: 'block',
      matchMode: 'contains',
      entityType: 'ALL',
      layer: '',
      caseSensitive: false,
      highlightInCad: false,
      zoomFirst: false,
      maxResults: 500,
      nativeExecutionMode: 'hybrid',
      nativeTargetLayer: '',
      nativeColor: '',
      preferredNativeTools: [],
    },
    flowContract: {
      inputs: 'Aucune entrée requise (point de départ).',
      operation:
        'Recherche des objets AutoCAD et compile automatiquement une chaîne native (LISP / _QSELECT / _FIND / _.-LAYER / _.CHPROP) avec retour d’exécution étape par étape.',
      outputs:
        'Transmet handles, entités, blockNames uniques, comptages blocks et lignes de synthèse pour alimenter colorisation, encadrement, zoom ou export.',
      tip: 'Laissez le terme vide pour lister toutes les entités d’un type (ex. toutes les cotations ou hachures), ou activez LISP / _LAYER / _COLOR pour chaîner des actions natives.',
      recommendedNext: [
        'action_colorize_blocks',
        'action_highlight_blocks',
        'output_zoom_entities',
        'action_batch_modify',
        'output_export_excel',
      ],
    },
    aiConfigHint:
      "rechercher dans AutoCAD avec chaîne native (LISP/_QSELECT/_FIND/_LAYER/_COLOR). Config: query (string, vide=tous), searchTarget ('block'|'text'|'dimension'|'mleader'|'hatch'|'layer'|'polyline'|'line'|'circle'|'arc'|'handle'|'entity'|'all'), matchMode ('contains'|'wildcard'|'exact'), entityType ('ALL'|'BLOCK'|'POLYLINE'|'LINE'|'CIRCLE'|'ARC'|'TEXT'|'HATCH'|'DIMENSION'|'MLEADER'), layer (string), caseSensitive (boolean), highlightInCad (boolean), zoomFirst (boolean), maxResults (number, défaut 500), nativeExecutionMode ('api'|'hybrid'|'native_lisp'), nativeTargetLayer (string), nativeColor (string ACI ou '#RRGGBB'), preferredNativeTools (('qselect'|'find'|'layer'|'color'|'lisp')[])",
    promptIntent: {
      value: 'source_search',
      label: 'Source: Chercher dans AutoCAD',
    },
  },
  {
    type: 'source_select_cad',
    category: 'source',
    label: 'Sélection AutoCAD',
    shortDesc: 'Sélection avancée par critères (source, filtres, opérations)',
    hasInput: false,
    outputs: [{ id: 'out', label: 'Sélection' }],
    defaultConfig: {
      source: 'manual',
      operation: 'none',
      filters: {
        entityTypes: [],
        layers: [],
        colors: [],
        maxResults: 500,
      },
      highlight: false,
    },
    flowContract: {
      inputs: 'Aucune entrée requise (point de départ).',
      operation: 'Sélectionne des entités selon la source (tout le dessin, vue actuelle, sélection courante, zone, manuel) et applique des filtres (types, calques, couleurs) puis une opération (remplacer, ajouter, retirer, inverser, effacer).',
      outputs: 'Transmet handles, entités et compteur de la sélection finale.',
      tip: 'Utilisez "Vue actuelle" pour capturer rapidement ce qui est visible, ou "Tout le dessin" pour un scan complet. Les filtres progressifs permettent de cibler précisément.',
      recommendedNext: ['action_batch_modify', 'output_export_excel', 'logic_filter'],
    },
    aiConfigHint:
      "sélection avancée par critères. Config: source ('all'|'current_view'|'current_selection'|'zone'|'manual'), operation ('none'|'replace'|'add'|'remove'|'invert'|'clear') où 'none'=simplement sélectionner sans action, filters { entityTypes[], layers[], colors[], maxResults }, zone { type, points }, highlight (boolean)",
    promptIntent: {
      value: 'source_select',
      label: 'Source: Sélection AutoCAD',
    },
  },
  {
    type: 'source_scan_blocks',
    category: 'source',
    label: 'Scanner les Blocs',
    shortDesc: 'Métré des blocs : tout le dessin ou sélection AutoCAD, tous / liste / un bloc',
    hasInput: false,
    outputs: [{ id: 'out', label: 'Blocs' }],
    defaultConfig: {
      includeXrefs: false,
      scope: 'drawing',
      blockFilterMode: 'all',
      blockFilterText: '',
    },
    flowContract: {
      inputs: 'Aucune entrée requise (point de départ).',
      operation: 'Scanne les occurrences de blocs du dessin actif (ou d’une sélection AutoCAD) et compte chaque bloc ; filtrage optionnel sur tous les blocs, une liste ou un bloc unique.',
      outputs: 'Transmet blocks, blockNames, lignes de synthèse (nom, quantité, type) et total d’occurrences.',
      tip: 'Pour un métré ciblé : Portée=Sélection AutoCAD + Bloc à compter=Un seul bloc ou Liste de blocs. Enchaînez avec Tableau AutoCAD (colonne Aperçu) et Export Excel.',
      recommendedNext: ['logic_filter', 'output_cad_table', 'output_export_excel'],
    },
    aiConfigHint:
      'inventaire des blocs du dessin ou d’une sélection AutoCAD. Config: includeXrefs (boolean), scope ("drawing"|"selection"), blockFilterMode ("all"|"list"|"single"), blockFilterText (string, noms ou jokers séparés par virgule)',
    promptIntent: {
      value: 'source_scan_blocks',
      label: 'Source: Scanner les blocs',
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
    flowContract: {
      inputs: 'Aucune entrée requise (point de départ).',
      operation: 'Lit la table des calques AutoCAD et calcule optionnellement le métré (longueurs/surfaces).',
      outputs: 'Transmet layers, summaryRows de métré et le nombre de calques.',
      tip: 'Idéal en début de pipeline pour exporter un tableau de métré calques ou préparer un audit.',
      recommendedNext: ['action_drawing_cleanup', 'output_export_excel'],
    },
    aiConfigHint:
      'lire les calques et métrés. Config: includeTakeoff (boolean), unitScale (number)',
    promptIntent: {
      value: 'source_layers',
      label: 'Source: Lire calques / métré',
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
    flowContract: {
      inputs: 'Aucune entrée requise (saisie manuelle).',
      operation: 'Convertit une liste de handles hexadécimaux saisis au clavier en flux exploitable.',
      outputs: 'Transmet handles et entrées associées.',
      tip: 'Pratique pour cibler précisément quelques objets connus sans re-scanner tout le dessin.',
      recommendedNext: ['action_batch_modify', 'output_zoom_entities'],
    },
    aiConfigHint: 'injecter une liste de handles explicites. Config: handlesText (string)',
    promptIntent: {
      value: 'source_manual_handles',
      label: 'Source: Handles manuels',
    },
  },

  // =========================================================================
  // ACTIONS
  // =========================================================================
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
    flowContract: {
      inputs: 'Attend handles (et entities amont pour permettre Undo).',
      operation: 'Applique calque, couleur ACI/RGB, type de ligne, épaisseur et échelle sur tous les handles reçus.',
      outputs: 'Transmet les résultats traités et lignes de rapport.',
      tip: 'Laissez un champ sur « Ne pas modifier » pour conserver la propriété existante sur les objets.',
      recommendedNext: ['output_zoom_entities', 'output_export_excel'],
    },
    aiConfigHint:
      "modifier calque/couleur/type de ligne/épaisseur des entités du flux. Config: layer (string), color (string ACI 1..255 ou '#RRGGBB'), newLayerColor (string), linetype (string), lineweight (string), linetypeScale (string)",
    promptIntent: {
      value: 'batch_modify',
      label: 'Action: Modifier propriétés (calque/couleur)',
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
    flowContract: {
      inputs: 'Entrée optionnelle (laisse passer le flux amont intact).',
      operation: 'Crée ou met à jour un calque normalisé (couleur, type de ligne, épaisseur, gel/verrouillage) dans AutoCAD.',
      outputs: 'Transmet le flux amont inchangé enrichi du calque créé.',
      tip: 'Placez cette étape juste avant « Modifier Propriétés » pour garantir que le calque de destination existe.',
      recommendedNext: ['action_batch_modify', 'output_summary_report'],
    },
    aiConfigHint:
      'créer ou standardiser un calque. Config: layerName (string), color (string), linetype (string), isLocked (boolean), isFrozen (boolean), visible (boolean), isPlottable (boolean)',
    promptIntent: {
      value: 'create_layer',
      label: 'Action: Standardiser / créer calque',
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
    flowContract: {
      inputs: 'Utilise blockNames amont (sauf si vous saisissez des noms manuellement).',
      operation: 'Applique une couleur ACI (1–255) ou RGB vraie (#RRGGBB) aux définitions/blocs ciblés.',
      outputs: 'Transmet le flux amont et le nombre de blocs colorisés.',
      tip: 'Cliquez sur le carré de couleur dans l’inspecteur pour ouvrir la palette AutoCAD ACI/RGB.',
      recommendedNext: ['output_summary_report', 'output_export_excel'],
    },
    aiConfigHint: 'coloriser des blocs. Config: color (string), blockNamesText (string)',
    promptIntent: {
      value: 'colorize_blocks',
      label: 'Action: Coloriser blocs',
      configJson: '{"color":"30"}',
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
    flowContract: {
      inputs: 'Utilise blockNames amont (ou noms saisis manuellement).',
      operation: 'Génère un halo visuel translucide (calque KJL_HIGHLIGHT) autour des blocs dans AutoCAD.',
      outputs: 'Transmet le flux amont et le nombre de définitions surlignées.',
      tip: 'Associez « Effacer Surbrillances » dans un pipeline complémentaire pour nettoyer les halos après contrôle.',
      recommendedNext: ['output_export_excel', 'action_clear_highlights'],
    },
    aiConfigHint:
      'mettre en surbrillance des blocs. Config: blockNamesText (string), paddingPercent (number), transparency (number), fillHatch (boolean)',
    promptIntent: {
      value: 'highlight_blocks',
      label: 'Action: Surbrillance blocs',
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
    flowContract: {
      inputs: 'Entrée optionnelle (peut suivre une pause de validation).',
      operation: 'Supprime tous les halos visuels KJL_HIGHLIGHT générés dans le dessin actif.',
      outputs: 'Transmet le flux amont et le nombre d’entités supprimées.',
      tip: 'Très utile après une « Validation Manuelle » pour inspecter puis nettoyer automatiquement.',
      recommendedNext: ['output_summary_report'],
    },
    aiConfigHint: 'effacer les surbrillances KJL_HIGHLIGHT. Config: {}',
    promptIntent: {
      value: 'clear_highlights',
      label: 'Action: Effacer surbrillances',
    },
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
    flowContract: {
      inputs: 'Entrée optionnelle (laisse passer le contexte).',
      operation: 'Exécute Audit d’intégrité, Overkill géométrique et Purge profonde multi-passes sur le DWG actif.',
      outputs: 'Transmet cleanupReport et les métriques chiffrées (doublons, fusions, éléments purgés).',
      tip: 'Enchaînez avec « Purger Blocs Inutilisés » ou « Export Excel » pour conserver une trace avant livraison.',
      recommendedNext: ['action_purge_blocks', 'output_summary_report'],
    },
    aiConfigHint:
      'nettoyage complet (audit/overkill/purge). Config: audit (boolean), fixErrors (boolean), overkill (boolean), purge (boolean), purgeEmpty (boolean), tolerance (number)',
    promptIntent: {
      value: 'cleanup',
      label: 'Action: Nettoyage DWG (Audit/Overkill/Purge)',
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
    flowContract: {
      inputs: 'Entrée optionnelle.',
      operation: 'Analyse ou purge les définitions de blocs non référencées dans le dessin.',
      outputs: 'Transmet le nombre de blocs purgeables ou purgés.',
      tip: 'Activez « Mode aperçu uniquement » pour dresser un inventaire sans rien supprimer.',
      recommendedNext: ['output_summary_report', 'output_export_excel'],
    },
    aiConfigHint: 'purger les définitions de blocs inutilisées. Config: previewOnly (boolean)',
    promptIntent: {
      value: 'purge_blocks',
      label: 'Action: Purger blocs inutilisés',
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
    flowContract: {
      inputs: 'Utilise blockNames amont comme blocs source (ou saisie explicite) + bloc cible.',
      operation: 'Remplace chaque occurrence des blocs source par le bloc cible en préservant calque/rotation/attributs.',
      outputs: "Transmet le nombre d'occurrences remplacées.",
      tip: 'Intercalez "Validation Manuelle" juste avant pour confirmer la liste des blocs détectés.',
      recommendedNext: ['action_purge_blocks', 'output_summary_report'],
    },
    aiConfigHint:
      "remplacer des blocs source par un bloc cible. Config: sourceBlockNamesText (string), targetBlockName (string), scope ('all_layouts'|'model_only'), preserveLayer (boolean), preserveRotation (boolean), preserveScale (boolean), preserveAttributes (boolean), purgeOldBlocks (boolean)",
    promptIntent: {
      value: 'replace_blocks',
      label: 'Action: Remplacer blocs',
    },
  },
  {
    type: 'action_transform_handles',
    category: 'action',
    label: 'Transformer (Copier/Déplacer/Miroir/Effacer)',
    shortDesc: 'Transformation paramétrique des entités du flux (sans prompts AutoCAD)',
    hasInput: true,
    outputs: [{ id: 'out', label: 'Transformés' }],
    defaultConfig: {
      transformMode: 'copy',
      baseX: 0,
      baseY: 0,
      baseZ: 0,
      dx: 1000,
      dy: 0,
      dz: 0,
      toX: 1000,
      toY: 0,
      toZ: 0,
      useDestinationPoint: false,
      axisP1X: 0,
      axisP1Y: 0,
      axisP2X: 0,
      axisP2Y: 1000,
      eraseSource: false,
      copyCount: 1,
    },
    flowContract: {
      inputs: 'Attend des handles (ou entités) du flux amont.',
      operation: 'Applique une transformation paramétrique (copier, déplacer, miroir, effacer) directement via l’API AutoCAD (sans prompts).',
      outputs: 'Transmet les handles créés/modifiés (ou vide si effacement) pour enchaîner le flux.',
      tip: 'Utilisez les coordonnées DX/DY/DZ ou un axe miroir fixe pour des workflows reproductibles. Pour copier/coller interactif, utilisez plutôt le nœud Commande AutoCAD.',
      recommendedNext: ['output_zoom_entities', 'output_export_excel', 'output_summary_report'],
    },
    aiConfigHint:
      "transformation paramétrique. Config: transformMode ('copy'|'move'|'mirror'|'erase'), dx (number), dy (number), dz (number), copyCount (number), axisP1X (number), axisP1Y (number), axisP2X (number), axisP2Y (number), eraseSource (boolean)",
    promptIntent: {
      value: 'transform',
      label: 'Action: Transformer (copier/déplacer/miroir/effacer)',
      configJson: '{"transformMode":"copy"}',
    },
  },
  {
    type: 'action_cad_command',
    category: 'action',
    label: 'Commande AutoCAD',
    shortDesc: 'Exécuter toute commande AutoCAD / LISP avec PickFirst & capture',
    hasInput: true,
    outputs: [{ id: 'out', label: 'Capturés' }],
    defaultConfig: {
      presetId: 'explode_capture',
      command: '_.EXPLODE',
      argsText: '',
      selectionMode: 'pickfirst',
      suppressDialogs: true,
      bringToFront: false,
      outputCaptureMode: 'created',
      maxCaptured: 1000,
    },
    flowContract: {
      inputs: 'Accepte des handles amont (injectés en PickFirst si sélectionné).',
      operation: 'Exécute toute commande AutoCAD native avec contrôle silencieux des dialogues et capture différentielle.',
      outputs: 'Transmet les entités créées, modifiées, fusionnées ou le flux amont selon le mode de capture.',
      tip: 'Utilisez le préfixe « _.- » (ex. _.-PURGE) pour forcer la ligne de commande et utilisez « Écouter AutoCAD » pour reprendre la dernière commande.',
      recommendedNext: ['action_batch_modify', 'output_zoom_entities'],
    },
    aiConfigHint:
      "commande AutoCAD / alias. Config: command (string ex: '_.ROTATE', '_.SCALE', '_.JOIN', '_.EXPLODE', '_.OVERKILL', '_.-PURGE', '_.QSAVE'), argsText (string avec sauts de ligne, <ENTER>, <SELECTION>, {{layer}}), selectionMode ('pickfirst'|'none'), outputCaptureMode ('created'|'modified'|'merged'|'upstream')",
    promptIntent: {
      value: 'cad_command',
      label: 'Action: Commande AutoCAD',
      configJson: '{"command":"_.LINE","selectionMode":"none"}',
    },
  },
  {
    type: 'action_cad_script',
    category: 'action',
    label: 'Macro / Script LISP',
    shortDesc: 'Enchaîner commandes ou AutoLISP avec variables {{...}}',
    hasInput: true,
    outputs: [{ id: 'out', label: 'Exécuté' }],
    defaultConfig: {
      scriptText: '_.REGENALL',
      selectionMode: 'pickfirst',
      suppressDialogs: true,
      bringToFront: false,
      outputCaptureMode: 'merged',
    },
    flowContract: {
      inputs: 'Accepte tout flux amont (handles, calque, compteur) pour interpoler {{loopItem}}, {{layer}}, {{count}}.',
      operation: 'Exécute une séquence multi-lignes de commandes ou expressions AutoLISP dans le contexte AutoCAD.',
      outputs: 'Transmet les entités créées/modifiées ou le flux amont enrichi.',
      tip: 'Idéal pour encapsuler une macro métier ou une expression (command ...) paramétrée dans une boucle.',
      recommendedNext: ['action_drawing_cleanup', 'output_summary_report'],
    },
    aiConfigHint:
      "script multi-lignes / LISP. Config: scriptText (string), selectionMode ('pickfirst'|'none'), outputCaptureMode ('created'|'modified'|'merged'|'upstream')",
    promptIntent: {
      value: 'cad_script',
      label: 'Action: Macro / Script LISP',
    },
  },
  {
    type: 'action_distribute_polyline',
    category: 'action',
    label: 'Calepiner Polyligne',
    shortDesc: 'Distribuer un bloc le long de la polyligne du flux',
    hasInput: true,
    outputs: [{ id: 'out', label: 'Blocs créés' }],
    defaultConfig: {
      polylineHandle: '',
      blockName: 'PT',
      layer: 'KJL_CALEPINAGE',
      mode: 'fixed_step',
      step: 5,
      count: 10,
      scale: 1,
      alignTangent: true,
      includeStart: true,
      includeEnd: true,
      autoCreateBlock: true,
      autoNumber: true,
      attrTag: 'NUM',
      startNumber: 1,
      padding: 2,
      numberPrefix: '',
    },
    flowContract: {
      inputs: 'Utilise le premier handle polyligne reçu en amont (ou un handle explicite).',
      operation: 'Calepine et insère un bloc le long de la polyligne (pas fixe, division égale ou milieux) avec numérotation d’attribut.',
      outputs: 'Transmet les handles des nouveaux blocs créés et leur compteur.',
      tip: 'Enchaînez ensuite « Éditer Attributs » ou « Modifier Propriétés » pour standardiser ou renuméroter les blocs posés.',
      recommendedNext: ['action_batch_modify', 'output_zoom_entities'],
    },
    aiConfigHint:
      "calepiner/implanter un bloc le long d'une polyligne. Config: blockName (string), layer (string), mode ('fixed_step'|'equal_division'|'segment_midpoints'), step (number), count (number), scale (number), alignTangent (boolean), autoNumber (boolean), attrTag (string), startNumber (number), numberPrefix (string)",
    promptIntent: {
      value: 'distribute_polyline',
      label: 'Action: Calepiner sur polyligne',
    },
  },
  {
    type: 'action_sync_takeoff_mleaders',
    category: 'action',
    label: 'Métré & MLeaders',
    shortDesc: 'Calculer les longueurs/surfaces par calque et synchroniser les repères',
    hasInput: true,
    outputs: [{ id: 'out', label: 'Métrés' }],
    defaultConfig: {
      unitScale: 1.0,
      layerName: '',
      syncMLeaders: true,
    },
    flowContract: {
      inputs: 'Entrée optionnelle (peut recevoir {{layer}} depuis une boucle ou filtrer sur un calque).',
      operation: 'Calcule le métré (longueurs, aires, comptages) par calque et met à jour les repères MLeader liés.',
      outputs: 'Transmet summaryRows structuré et layers pour alimenter un Tableau AutoCAD ou un export Excel.',
      tip: 'Reliez directement ce nœud à « Tableau AutoCAD » et « Export Excel / CSV » pour produire les deux livrables en un clic.',
      recommendedNext: ['output_cad_table', 'output_export_excel'],
    },
    aiConfigHint:
      'calculer le métré par calque et synchroniser MLeaders. Config: unitScale (number), layerName (string), syncMLeaders (boolean)',
    promptIntent: {
      value: 'takeoff',
      label: 'Action: Métré & MLeaders',
    },
  },
  {
    type: 'action_edit_attributes',
    category: 'action',
    label: 'Éditer Attributs',
    shortDesc: 'Mettre à jour ou renuméroter les attributs des blocs du flux',
    hasInput: true,
    outputs: [{ id: 'out', label: 'Attributs MAJ' }],
    defaultConfig: {
      mode: 'renumber',
      attributeTag: '',
      value: '',
      prefix: 'P-',
      suffix: '',
      startNumber: 1,
      step: 1,
      padDigits: 2,
      sortMode: 'left_right',
    },
    flowContract: {
      inputs: 'Attend des handles de blocs avec attributs depuis le flux amont.',
      operation: 'Met à jour, préfixe/suffixe ou renumérote automatiquement les attributs (tri spatial gauche→droite ou haut→bas).',
      outputs: 'Transmet les handles traités et le nombre d’attributs mis à jour.',
      tip: 'Laissez le tag d’attribut vide pour cibler automatiquement le premier attribut de chaque bloc.',
      recommendedNext: ['output_zoom_entities', 'output_summary_report'],
    },
    aiConfigHint:
      "modifier/renuméroter les attributs de blocs. Config: mode ('renumber'|'set'|'prefix_suffix'), attributeTag (string), value (string), prefix (string), suffix (string), startNumber (number), step (number), padDigits (number), sortMode ('left_right'|'top_bottom'|'none')",
    promptIntent: {
      value: 'edit_attributes',
      label: 'Action: Éditer / renuméroter attributs',
      configJson: '{"mode":"renumber"}',
    },
  },

  // =========================================================================
  // LOGIC
  // =========================================================================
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
    flowContract: {
      inputs: 'Attend entities, handles ou blocks depuis une Source.',
      operation: 'Filtre le flux en mémoire avec jokers (*, ?) sur nom de bloc, calque ou seuil minimal d’occurrences.',
      outputs: 'Transmet uniquement les éléments conformes aux critères.',
      tip: 'Exécuté localement sans appel AutoCAD supplémentaire : idéal pour affiner un scan global.',
      recommendedNext: ['action_highlight_blocks', 'output_export_excel'],
    },
    aiConfigHint:
      "filtrer le flux. Config: layerPattern (string, accepte * ou \"A ou B\"), blockPattern (string, accepte * ou \"PT*\"), entityType ('ALL'|'BLOCK'|'POLYLINE'|'LINE'|'TEXT'), minBlockCount (number)",
    promptIntent: {
      value: 'filter',
      label: 'Logique: Filtrer contexte',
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
    flowContract: {
      inputs: 'Attend un flux amont avec compteur (handles, blocs ou calques).',
      operation: 'Compare la métrique choisie au seuil défini et route le flux vers le port Oui ou Non.',
      outputs: 'Port Oui : flux inchangé si vrai · Port Non : flux inchangé si faux.',
      tip: 'La branche non choisie est automatiquement marquée « Ignorée » et n’exécute aucune action.',
      recommendedNext: ['action_batch_modify', 'output_summary_report'],
    },
    aiConfigHint:
      "branche Oui/Non. Config: operator ('gt'|'gte'|'eq'|'lt'|'lte'), threshold (number), targetMetric ('auto'|'handles'|'blocks'|'layers')",
    promptIntent: {
      value: 'condition',
      label: 'Logique: Condition / branche',
    },
  },
  {
    type: 'logic_foreach',
    category: 'logic',
    label: 'Boucle Calque / Bloc',
    shortDesc: 'Répéter la suite du pipeline pour chaque calque ou bloc du flux',
    hasInput: true,
    outputs: [{ id: 'out', label: 'Par élément' }],
    defaultConfig: {
      iterateBy: 'layer',
      filterPattern: '',
      maxIterations: 25,
    },
    flowContract: {
      inputs: 'Attend un flux amont contenant des entités, calques ou blocs.',
      operation: 'Regroupe le flux par calque ou par bloc (avec filtre jokers) et ré-exécute la suite du graphe pour chaque élément.',
      outputs: 'Chaque itération reçoit uniquement les éléments du groupe et expose {{loopItem}} / {{layer}}.',
      tip: 'Combinez avec « Standardiser Calque » ou « Macro / Script LISP » utilisant {{loopItem}} pour traiter chaque lot automatiquement.',
      recommendedNext: ['action_batch_modify', 'action_cad_script'],
    },
    aiConfigHint:
      "boucle par calque ou bloc. Config: iterateBy ('layer'|'block'), filterPattern (string), maxIterations (number)",
    promptIntent: {
      value: 'foreach',
      label: 'Logique: Boucle Calque / Bloc',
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
    flowContract: {
      inputs: 'Attend n’importe quel flux amont à vérifier.',
      operation: 'Suspend l’exécution réelle et affiche une bannière de confirmation à l’opérateur.',
      outputs: 'Laisse passer le flux inchangé si l’opérateur clique sur « Continuer ».',
      tip: 'Indispensable avant une mutation massive en mode AutoCAD Réel.',
      recommendedNext: ['action_batch_modify', 'action_replace_blocks'],
    },
    aiConfigHint:
      'validation manuelle humaine avant une action risquée. Config: prompt (string)',
    promptIntent: {
      value: 'pause',
      label: 'Logique: Validation manuelle',
    },
  },

  // =========================================================================
  // OUTPUTS
  // =========================================================================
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
    flowContract: {
      inputs: 'Attend au moins un handle dans le flux amont.',
      operation: 'Cadre la vue AutoCAD directement sur le premier objet transmis.',
      outputs: 'Nœud terminal (aucune sortie requise).',
      tip: 'Reliez ce nœud après un filtre ou une modification pour contrôler visuellement le résultat dans AutoCAD.',
      recommendedNext: [],
    },
    aiConfigHint: 'zoomer dans AutoCAD sur les objets du flux. Config: bringToFront (boolean)',
    promptIntent: {
      value: 'zoom',
      label: 'Sortie: Zoom AutoCAD',
    },
  },
  {
    type: 'output_cad_table',
    category: 'output',
    label: 'Tableau AutoCAD',
    shortDesc: 'Insérer un tableau natif AutoCAD (Table) avec choix d’emplacement (manuel, X/Y/Z ou vue)',
    hasInput: true,
    outputs: [],
    defaultConfig: {
      title: 'Synthèse Workflow KJL',
      headerName: 'Élément / Calque',
      headerCount: 'Valeur / Qté',
      headerType: 'Détail / Type',
      contentMode: 'auto',
      includePreview: false,
      headerPreview: 'Aperçu',
      placementMode: 'interactive',
      insertX: 0,
      insertY: 0,
      insertZ: 0,
      layer: 'KJL_TABLEAUX',
      textHeight: 2.5,
      zoomAfterInsert: false,
    },
    flowContract: {
      inputs: 'Attend summaryRows, blocks, layers ou entities depuis le flux amont.',
      operation: 'Génère un véritable tableau natif AutoCAD (AcDbTable) au point cliqué manuellement, aux coordonnées X/Y/Z ou au centre de vue, avec confirmation Handle/XYZ.',
      outputs: 'Nœud terminal (fournit aussi le handle du tableau si chaîné vers Zoom).',
      tip: 'Utilisez « Cliquer dans AutoCAD » pour pointer l’emplacement exact dans le plan, ou saisissez X/Y/Z.',
      recommendedNext: [],
    },
    aiConfigHint:
      'insérer un tableau natif AutoCAD. Config: title (string), headerName (string), headerCount (string), headerType (string), contentMode ("auto"|"coordinates" : colonnes N° / X / Y / Z séparées, 3 décimales), includePreview (boolean, colonne Aperçu avec miniature du bloc), headerPreview (string), placementMode ("interactive"|"coordinates"|"view_center"), insertX (number), insertY (number), insertZ (number), layer (string), textHeight (number), zoomAfterInsert (boolean), columns (optionnel: [{key, header, widthFactor, align}])',
    promptIntent: {
      value: 'cad_table',
      label: 'Sortie: Tableau AutoCAD',
    },
  },
  {
    type: 'output_export_excel',
    category: 'output',
    label: 'Export Excel / CSV',
    shortDesc: 'Exporter les données du flux (coordonnées, quantitatif, propriétés) vers Excel/CSV',
    hasInput: true,
    outputs: [],
    defaultConfig: {
      format: 'xlsx',
      exportProfile: 'auto',
      dataSource: 'auto',
      filePrefix: 'KJL_Workflow_Export',
      columnsPreset: 'auto',
      customColumns: '',
      groupBy: '',
      includeCoordinates: true,
      enrichCoordinates: true,
      onlyBlocks: false,
    },
    flowContract: {
      inputs: 'Attend summaryRows, entities, blocks, layers ou handles.',
      operation: 'Exporte les données du flux en tableau configurable (style mini extraction de données) : choix de la source, profil (coordonnées/quantitatif/personnalisé), colonnes, regroupement, enrichissement des coordonnées des points de base des blocs.',
      outputs: 'Nœud terminal. Télécharge un fichier .xlsx ou .csv.',
      tip: 'Coordonnées point de base bloc : Profil=Coordonnées + Source=Entités du flux (ou Handles) + Enrichir coords CAD=ON. Quantitatif : Profil=Quantitatif + Grouper par=Nom de bloc/Calque.',
      recommendedNext: [],
    },
    aiConfigHint:
      "exporter en Excel/CSV configurable. Config: format ('xlsx'|'csv'), exportProfile ('auto'|'coordinates'|'quantities'|'custom'), dataSource ('auto'|'entities'|'summaryRows'|'blocks'|'layers'|'handles'), filePrefix, columnsPreset ('auto'|'coordinates'|'quantities'|'entities'|'blocks'|'layers'|'custom'), customColumns, groupBy, includeCoordinates, enrichCoordinates, onlyBlocks",
    promptIntent: {
      value: 'export',
      label: 'Sortie: Export Excel/CSV (configurable)',
      configJson: '{"exportProfile":"coordinates","dataSource":"auto","columnsPreset":"coordinates","includeCoordinates":true,"enrichCoordinates":true,"onlyBlocks":false,"format":"xlsx"}',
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
    flowContract: {
      inputs: 'Attend n’importe quel flux ou rapport de nettoyage amont.',
      operation: 'Consolide les compteurs finaux et écrit une entrée de synthèse dans le journal d’exécution.',
      outputs: 'Nœud terminal (aucune sortie requise).',
      tip: 'Utile sur la branche « Non » d’une condition pour confirmer que le dessin était déjà conforme.',
      recommendedNext: [],
    },
    aiConfigHint: 'bilan / synthèse dans le journal. Config: title (string)',
    promptIntent: {
      value: 'summary',
      label: 'Sortie: Bilan / synthèse',
    },
  },
];

export interface PromptIntentOptionDescriptor {
  value: PromptIntentKind;
  label: string;
  nodeType: WorkflowNodeType | 'macro_pipeline';
  configJson?: string;
}

export class NodeDescriptorRegistry {
  private readonly descriptors = new Map<WorkflowNodeType, WorkflowNodeDescriptor>();
  private readonly orderedTypes: WorkflowNodeType[] = [];

  constructor(initialDescriptors: WorkflowNodeDescriptor[] = []) {
    initialDescriptors.forEach((d) => this.register(d));
  }

  public register(descriptor: WorkflowNodeDescriptor): void {
    if (!this.descriptors.has(descriptor.type)) {
      this.orderedTypes.push(descriptor.type);
    }
    this.descriptors.set(descriptor.type, descriptor);
  }

  public get(type: WorkflowNodeType): WorkflowNodeDescriptor | undefined {
    return this.descriptors.get(type);
  }

  public getOrFallback(type: WorkflowNodeType): WorkflowNodeDescriptor {
    return (
      this.descriptors.get(type) ||
      this.descriptors.get(this.orderedTypes[0]) ||
      DEFAULT_DESCRIPTORS[0]
    );
  }

  public listAll(): WorkflowNodeDescriptor[] {
    return this.orderedTypes
      .map((t) => this.descriptors.get(t)!)
      .filter(Boolean);
  }

  public listByCategory(category: WorkflowNodeCategory): WorkflowNodeDescriptor[] {
    return this.listAll().filter((d) => d.category === category);
  }

  public getAllNodeTypes(): WorkflowNodeType[] {
    return [...this.orderedTypes];
  }

  public getCatalogItems(): WorkflowCatalogItem[] {
    return this.listAll().map((d) => ({
      type: d.type,
      category: d.category,
      label: d.label,
      shortDesc: d.shortDesc,
      hasInput: d.hasInput,
      outputs: d.outputs,
      defaultConfig: { ...d.defaultConfig },
    }));
  }

  public getFlowContracts(): Record<WorkflowNodeType, NodeFlowContract> {
    const out = {} as Record<WorkflowNodeType, NodeFlowContract>;
    for (const d of this.listAll()) {
      out[d.type] = d.flowContract;
    }
    return out;
  }

  public getPromptIntentOptions(includeMacroPipeline = true): PromptIntentOptionDescriptor[] {
    const categoryOrder: WorkflowNodeCategory[] = ['source', 'logic', 'action', 'output'];
    const options: PromptIntentOptionDescriptor[] = [];
    for (const cat of categoryOrder) {
      for (const d of this.listByCategory(cat)) {
        options.push({
          value: d.promptIntent.value,
          label: d.promptIntent.label,
          nodeType: d.type,
          ...(d.promptIntent.configJson ? { configJson: d.promptIntent.configJson } : {}),
        });
      }
    }
    if (includeMacroPipeline) {
      options.push({
        value: 'macro_pipeline',
        label: 'Macro apprise (pipeline multi-étapes)',
        nodeType: 'macro_pipeline',
      });
    }
    return options;
  }

  public buildAiCatalogPromptSection(): string {
    const sections: Array<{ cat: WorkflowNodeCategory; heading: string }> = [
      { cat: 'source', heading: 'SOURCES:' },
      { cat: 'logic', heading: 'LOGIQUE:' },
      { cat: 'action', heading: 'ACTIONS:' },
      { cat: 'output', heading: 'SORTIES:' },
    ];
    return sections
      .map(({ cat, heading }) => {
        const lines = this.listByCategory(cat).map(
          (d) => `- ${d.type}: ${d.aiConfigHint}`
        );
        return `${heading}\n${lines.join('\n')}`;
      })
      .join('\n\n');
  }

  public static createDefault(): NodeDescriptorRegistry {
    return new NodeDescriptorRegistry(DEFAULT_DESCRIPTORS);
  }
}

export const defaultNodeDescriptorRegistry = NodeDescriptorRegistry.createDefault();
