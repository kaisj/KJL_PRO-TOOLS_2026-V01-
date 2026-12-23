import { VALID_CAD_ENTITY_VALUES } from '../cadEntities';
import { autoLayoutWorkflow, createWorkflowNode, getCatalogItem } from '../workflowTemplates';
import type {
  WorkflowDefinition,
  WorkflowEdge,
  WorkflowNode,
  WorkflowNodeType,
} from '../workflowTypes';
import type { DistilledWorkflowStep } from './promptMappingTypes';
import { DXF_ENTITY_FILTER_OPTIONS } from '../workflowDxfEntities';
import { TextNormalizer } from './TextNormalizer';
import type { IntentMatch, WorkflowPromptChip } from './types';

const VALID_ENTITY_TYPES = VALID_CAD_ENTITY_VALUES;

const DESTRUCTIVE_NODE_TYPES = new Set<WorkflowNodeType>([
  'action_drawing_cleanup',
  'action_purge_blocks',
  'action_replace_blocks',
  'action_clear_highlights',
]);

export interface BuiltGraphItem {
  node: WorkflowNode;
  sourcePort?: 'out' | 'true' | 'false';
  connectFromNodeId?: string;
}

export class WorkflowGraphBuilder {
  private readonly normalizer: TextNormalizer;

  constructor(normalizer: TextNormalizer = new TextNormalizer()) {
    this.normalizer = normalizer;
  }

  public isDestructiveNode(node: WorkflowNode): boolean {
    if (DESTRUCTIVE_NODE_TYPES.has(node.type)) return true;
    if (
      node.type === 'action_transform_handles' &&
      ['erase', 'mirror'].includes(String(node.config?.transformMode))
    ) {
      return true;
    }
    if (node.type === 'action_cad_command') {
      const cmd = String(node.config?.command || '').toUpperCase();
      return /ERASE|PURGE|OVERKILL|AUDIT|MIRROR|EXPLODE|BURST|DELETE/.test(cmd);
    }
    return false;
  }

  public isDestructiveIntent(intent: IntentMatch): boolean {
    if (
      intent.kind === 'cleanup' ||
      intent.kind === 'purge_blocks' ||
      intent.kind === 'replace_blocks'
    ) {
      return true;
    }
    if (
      intent.kind === 'transform' &&
      ['erase', 'mirror'].includes(String(intent.params.transformMode))
    ) {
      return true;
    }
    if (intent.kind === 'cad_command') {
      const cmd = String(intent.params.command || '').toUpperCase();
      return /ERASE|PURGE|OVERKILL|AUDIT|MIRROR|EXPLODE|BURST|DELETE/.test(cmd);
    }
    return false;
  }

  public suggestName(prompt: string, nodes: WorkflowNode[]): string {
    const parts: string[] = [];
    const push = (value: string) => {
      const clean = value.trim();
      if (clean && !parts.includes(clean)) parts.push(clean);
    };
    const colorLabels: Record<string, string> = {
      '1': 'Rouge',
      '2': 'Jaune',
      '3': 'Vert',
      '4': 'Cyan',
      '5': 'Bleu',
      '6': 'Magenta',
      '7': 'Blanc',
    };
    const targetLabels: Record<string, string> = {
      block: 'Blocs',
      layer: 'Calques',
      text: 'Textes',
      entity: 'Entités',
    };

    for (const node of nodes) {
      const cfg = node.config || {};
      switch (node.type) {
        case 'source_search_cad': {
          const query = String(cfg.query || '').trim();
          const target = String(cfg.searchTarget || 'block').toLowerCase();
          if (query) push(`${targetLabels[target] || 'Éléments'} ${query}`);
          else push('Recherche AutoCAD');
          break;
        }
        case 'source_scan_blocks':
          push('Scan blocs');
          break;
        case 'source_query_entities':
          push('Entités DWG');
          break;
        case 'source_select_cad':
          if (nodes.length > 1) push('Sélection AutoCAD');
          break;
        case 'action_colorize_blocks': {
          const color = String(cfg.color || '').trim();
          if (colorLabels[color]) push(colorLabels[color]);
          else if (color) push(`Couleur ${color}`);
          break;
        }
        case 'action_highlight_blocks':
          push('Surbrillance');
          break;
        case 'action_drawing_cleanup':
          push('Nettoyage DWG');
          break;
        case 'action_purge_blocks':
          push('Purge blocs');
          break;
        case 'action_replace_blocks':
          push('Remplacement blocs');
          break;
        case 'action_distribute_polyline':
          push('Calepinage');
          break;
        case 'action_edit_attributes':
          push('Attributs');
          break;
        case 'action_transform_handles':
          push('Transformation');
          break;
        case 'action_cad_command':
          push('Chaîne AutoCAD');
          break;
        case 'logic_condition':
          push('Conditionnel');
          break;
        case 'output_cad_table': {
          const mode = String(cfg.contentMode || '').toLowerCase();
          const title = String(cfg.title || '');
          if (mode === 'coordinates' || /coordonn/i.test(title)) push('Tableau coordonnées');
          else push('Tableau AutoCAD');
          break;
        }
        case 'output_export_excel':
          push(String(cfg.format || '').toLowerCase() === 'csv' ? 'Export CSV' : 'Export Excel');
          break;
        case 'output_zoom_entities':
          push('Zoom AutoCAD');
          break;
        case 'output_summary_report':
          push('Bilan');
          break;
        default:
          break;
      }
    }

    const composed = parts.slice(0, 4).join(' · ');
    if (composed) return composed;

    const fallback = String(prompt || '')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/[.,;:!?]+$/g, '');
    if (fallback) {
      const short = fallback.length > 56 ? `${fallback.slice(0, 55).trim()}…` : fallback;
      return short.charAt(0).toUpperCase() + short.slice(1);
    }
    return 'Nouveau workflow';
  }

  public buildNodeForIntent(intent: IntentMatch): { node: WorkflowNode; warning?: string } {
    if (intent.explicitNodeType) {
      try {
        const cat = getCatalogItem(intent.explicitNodeType);
        if (cat && cat.type === intent.explicitNodeType) {
          const node = createWorkflowNode(intent.explicitNodeType, 40, 80);
          node.config = { ...node.config, ...intent.params };
          return { node, warning: intent.warning };
        }
      } catch {
        // fallback to switch
      }
    }

    switch (intent.kind) {
      case 'source_select': {
        const n = createWorkflowNode('source_select_cad', 40, 80);
        const existingFilters =
          n.config.filters && typeof n.config.filters === 'object' ? n.config.filters : {};
        n.config = {
          ...n.config,
          source: intent.params.source || n.config.source || 'manual',
          operation: intent.params.operation || n.config.operation || 'none',
          filters: {
            ...existingFilters,
            ...(intent.params.filters || {}),
          },
        };
        if (n.config.source === 'current_view') n.label = 'Sélection (Vue courante)';
        else if (n.config.source === 'current_selection') n.label = 'Sélection courante';
        else if (n.config.source === 'all') n.label = 'Sélection (Tout le dessin)';
        return { node: n, warning: intent.warning };
      }
      case 'source_query': {
        const n = createWorkflowNode('source_query_entities', 40, 80);
        n.config = {
          ...n.config,
          ...(intent.params.layer ? { layer: String(intent.params.layer) } : {}),
          ...(intent.params.entityType && VALID_ENTITY_TYPES.has(String(intent.params.entityType))
            ? { entityType: String(intent.params.entityType) }
            : {}),
          ...(intent.params.blockName ? { blockName: String(intent.params.blockName) } : {}),
          ...(typeof intent.params.maxResults === 'number'
            ? { maxResults: intent.params.maxResults }
            : {}),
        };
        if (n.config.layer) n.label = `Requête (${n.config.layer})`;
        else if (n.config.blockName) n.label = `Requête (${n.config.blockName})`;
        return { node: n };
      }
      case 'source_search': {
        const n = createWorkflowNode('source_search_cad', 40, 80);
        const query = String(intent.params.query ?? '').trim();
        const searchTarget = String(intent.params.searchTarget || 'block');
        const matchMode = String(intent.params.matchMode || 'contains');
        n.config = {
          ...n.config,
          query,
          searchTarget,
          matchMode,
          ...(intent.params.entityType && VALID_ENTITY_TYPES.has(String(intent.params.entityType))
            ? { entityType: String(intent.params.entityType) }
            : {}),
          ...(intent.params.layer ? { layer: String(intent.params.layer) } : {}),
          caseSensitive: Boolean(intent.params.caseSensitive),
          ...(intent.params.highlightInCad !== undefined
            ? { highlightInCad: Boolean(intent.params.highlightInCad) }
            : {}),
          ...(intent.params.zoomFirst !== undefined
            ? { zoomFirst: Boolean(intent.params.zoomFirst) }
            : {}),
          ...(typeof intent.params.maxResults === 'number'
            ? { maxResults: intent.params.maxResults }
            : {}),
          ...(intent.params.nativeExecutionMode
            ? { nativeExecutionMode: intent.params.nativeExecutionMode }
            : {}),
          ...(intent.params.nativeTargetLayer
            ? { nativeTargetLayer: String(intent.params.nativeTargetLayer) }
            : {}),
          ...(intent.params.nativeColor
            ? { nativeColor: String(intent.params.nativeColor) }
            : {}),
          ...(Array.isArray(intent.params.preferredNativeTools)
            ? { preferredNativeTools: intent.params.preferredNativeTools }
            : {}),
        };
        const targetWords: Record<string, string> = {
          block: 'bloc',
          text: 'texte',
          dimension: 'cotations',
          mleader: 'repères',
          hatch: 'hachures',
          layer: 'calque',
          polyline: 'polylignes',
          line: 'lignes',
          circle: 'cercles',
          arc: 'arcs',
          handle: 'handle',
        };
        const targetWord = targetWords[searchTarget] || '';
        if (query) {
          n.label = targetWord ? `Chercher ${targetWord} « ${query} »` : `Chercher « ${query} »`;
        } else if (targetWord) {
          n.label = n.config.layer
            ? `Chercher ${targetWord} (${n.config.layer})`
            : `Chercher ${targetWord}`;
        } else if (searchTarget === 'entity' && n.config.entityType && n.config.entityType !== 'ALL') {
          n.label = n.config.layer
            ? `Chercher ${n.config.entityType} (${n.config.layer})`
            : `Chercher ${n.config.entityType}`;
        }
        return { node: n, warning: intent.warning };
      }
      case 'source_scan_blocks': {
        const n = createWorkflowNode('source_scan_blocks', 40, 80);
        if (intent.params.includeXrefs !== undefined) {
          n.config = { ...n.config, includeXrefs: Boolean(intent.params.includeXrefs) };
        }
        return { node: n };
      }
      case 'source_layers': {
        const n = createWorkflowNode('source_fetch_layers', 40, 80);
        n.config = { ...n.config, includeTakeoff: intent.params.includeTakeoff !== false };
        return { node: n };
      }
      case 'source_manual_handles': {
        const n = createWorkflowNode('source_manual_handles', 40, 80);
        n.config = { ...n.config, ...intent.params };
        return { node: n };
      }
      case 'filter': {
        const n = createWorkflowNode('logic_filter', 40, 80);
        const pattern = String(intent.params.blockPattern || '').trim();
        const layerPattern = String(intent.params.layerPattern || '').trim();
        n.config = {
          ...n.config,
          blockPattern: pattern || n.config.blockPattern || '',
          layerPattern: layerPattern || n.config.layerPattern || '',
          entityType: intent.params.entityType || n.config.entityType || 'ALL',
          ...(typeof intent.params.minBlockCount === 'number'
            ? { minBlockCount: intent.params.minBlockCount }
            : {}),
        };
        if (pattern) n.label = `Filtrer blocs (${pattern})`;
        else if (layerPattern) n.label = `Filtrer calques (${layerPattern})`;
        return { node: n, warning: intent.warning };
      }
      case 'condition': {
        const n = createWorkflowNode('logic_condition', 40, 80);
        n.config = { ...n.config, ...intent.params };
        n.label = `Si ${n.config.operator || 'gt'} ${n.config.threshold ?? 0}`;
        return { node: n };
      }
      case 'foreach': {
        const n = createWorkflowNode('logic_foreach', 40, 80);
        n.config = { ...n.config, ...intent.params };
        return { node: n };
      }
      case 'pause':
        return { node: createWorkflowNode('logic_pause', 40, 80) };
      case 'batch_modify': {
        const n = createWorkflowNode('action_batch_modify', 40, 80);
        n.config = { ...n.config, ...intent.params };
        if (n.config.layer) n.label = `Modifier → ${n.config.layer}`;
        return { node: n };
      }
      case 'create_layer': {
        const n = createWorkflowNode('action_create_layer', 40, 80);
        n.config = { ...n.config, ...intent.params };
        if (n.config.layerName) n.label = `Calque ${n.config.layerName}`;
        return { node: n };
      }
      case 'colorize_blocks': {
        const n = createWorkflowNode('action_colorize_blocks', 40, 80);
        n.config = { ...n.config, ...intent.params };
        return { node: n };
      }
      case 'highlight_blocks': {
        const n = createWorkflowNode('action_highlight_blocks', 40, 80);
        n.config = { ...n.config, ...intent.params };
        return { node: n };
      }
      case 'clear_highlights':
        return { node: createWorkflowNode('action_clear_highlights', 40, 80) };
      case 'transform': {
        const n = createWorkflowNode('action_transform_handles', 40, 80);
        const mode = String(intent.params.transformMode || 'copy');
        n.config = { ...n.config, ...intent.params, transformMode: mode };
        const labels: Record<string, string> = {
          erase: 'Effacer',
          copy: 'Copier',
          move: 'Déplacer',
          mirror: 'Miroir',
        };
        n.label = labels[mode] || n.label;
        return { node: n };
      }
      case 'cleanup':
        return { node: createWorkflowNode('action_drawing_cleanup', 40, 80) };
      case 'purge_blocks':
        return { node: createWorkflowNode('action_purge_blocks', 40, 80) };
      case 'replace_blocks': {
        const n = createWorkflowNode('action_replace_blocks', 40, 80);
        n.config = { ...n.config, ...intent.params };
        return { node: n };
      }
      case 'distribute_polyline': {
        const n = createWorkflowNode('action_distribute_polyline', 40, 80);
        n.config = { ...n.config, ...intent.params };
        return { node: n };
      }
      case 'edit_attributes': {
        const n = createWorkflowNode('action_edit_attributes', 40, 80);
        n.config = { ...n.config, ...intent.params };
        return { node: n };
      }
      case 'cad_command': {
        const n = createWorkflowNode('action_cad_command', 40, 80);
        n.config = {
          ...n.config,
          ...(intent.params.presetId ? { presetId: String(intent.params.presetId) } : {}),
          command: String(intent.params.command || n.config.command || ''),
          argsText: String(intent.params.argsText ?? ''),
          selectionMode: intent.params.selectionMode || 'pickfirst',
          ...(intent.params.outputCaptureMode
            ? { outputCaptureMode: intent.params.outputCaptureMode }
            : {}),
        };
        if (n.config.command) {
          n.label =
            intent.label && intent.label.startsWith('Commande ')
              ? intent.label
              : intent.label || `Commande ${String(n.config.command).replace(/^_+\./, '')}`;
        }
        return { node: n, warning: intent.warning };
      }
      case 'cad_script': {
        const n = createWorkflowNode('action_cad_script', 40, 80);
        n.config = { ...n.config, ...intent.params };
        return { node: n };
      }
      case 'zoom':
        return { node: createWorkflowNode('output_zoom_entities', 40, 80) };
      case 'export': {
        const n = createWorkflowNode('output_export_excel', 40, 80);
        const profile = intent.params.exportProfile || 'auto';
        const isCoords = profile === 'coordinates';
        const isQuantities = profile === 'quantities';
        n.config = {
          ...n.config,
          format: intent.params.format === 'csv' ? 'csv' : 'xlsx',
          exportProfile: profile,
          dataSource: 'auto',
          groupBy: intent.params.groupBy || '',
          ...(isCoords
            ? {
                columnsPreset: 'coordinates',
                includeCoordinates: true,
                enrichCoordinates: true,
                onlyBlocks: true,
              }
            : isQuantities
              ? {
                  columnsPreset: 'quantities',
                  groupBy: intent.params.groupBy || 'blockName',
                }
              : {}),
          ...(intent.params.onlyBlocks ? { onlyBlocks: true } : {}),
          filePrefix: isCoords
            ? 'KJL_Coordonnees_Blocs'
            : isQuantities
              ? 'KJL_Quantitatif_Blocs'
              : n.config.filePrefix || 'KJL_Workflow_Export',
        };
        if (isCoords) n.label = 'Export coordonnées Excel';
        else if (isQuantities) n.label = 'Export quantitatif Excel';
        return { node: n };
      }
      case 'cad_table': {
        const n = createWorkflowNode('output_cad_table', 40, 80);
        n.config = { ...n.config, ...intent.params };
        if (String(intent.params.contentMode || '') === 'coordinates') {
          n.label = 'Tableau des coordonnées';
        }
        return { node: n };
      }
      case 'takeoff': {
        const n = createWorkflowNode('action_sync_takeoff_mleaders', 40, 80);
        n.config = { ...n.config, ...intent.params };
        return { node: n };
      }
      case 'summary':
      default:
        return { node: createWorkflowNode('output_summary_report', 40, 80) };
    }
  }

  public buildFromStepsList(
    prompt: string,
    steps: DistilledWorkflowStep[],
    options: {
      workflowName?: string;
      description?: string;
      addValidationBeforeDestructive?: boolean;
    }
  ): { workflow: WorkflowDefinition; chips: WorkflowPromptChip[]; warnings: string[] } {
    const nodes: WorkflowNode[] = [];
    const edges: WorkflowEdge[] = [];
    const chips: WorkflowPromptChip[] = [];
    const warnings: string[] = [];
    const stamp = Date.now().toString(36);
    const stepIndexToNodeIndex = new Map<number, number>();

    steps.forEach((step, stepIdx) => {
      const node = createWorkflowNode(step.nodeType, 40 + nodes.length * 280, 120, {
        label: step.label || undefined,
        config: step.config || {},
      });

      if (options.addValidationBeforeDestructive && this.isDestructiveNode(node)) {
        const prevNode = nodes[nodes.length - 1];
        if (!prevNode || prevNode.type !== 'logic_pause') {
          const pauseNode = createWorkflowNode('logic_pause', 40 + nodes.length * 280, 120);
          pauseNode.label = 'Validation avant action';
          nodes.push(pauseNode);
          if (nodes.length >= 2) {
            edges.push({
              id: `e_ai_p_${stepIdx}_${stamp}`,
              source: nodes[nodes.length - 2].id,
              sourcePort: step.sourcePort || 'out',
              target: pauseNode.id,
              targetPort: 'in',
            });
          }
          chips.push({
            label: 'Validation manuelle (auto)',
            status: 'warning',
            nodeId: pauseNode.id,
            detail: 'Ajoutée avant action destructive',
          });
        }
      }

      const currNodeIdx = nodes.length;
      nodes.push(node);
      stepIndexToNodeIndex.set(stepIdx, currNodeIdx);

      const prevSourceIdx =
        typeof step.connectFromStepIndex === 'number' && step.connectFromStepIndex >= 0
          ? stepIndexToNodeIndex.get(step.connectFromStepIndex)
          : currNodeIdx - 1;

      if (typeof prevSourceIdx === 'number' && prevSourceIdx >= 0 && prevSourceIdx < currNodeIdx) {
        const sourceNode = nodes[prevSourceIdx];
        const alreadyConnected = edges.some((e) => e.target === node.id);
        if (!alreadyConnected && sourceNode) {
          edges.push({
            id: `e_step_${stepIdx}_${stamp}`,
            source: sourceNode.id,
            sourcePort: step.sourcePort || 'out',
            target: node.id,
            targetPort: 'in',
          });
        }
      }

      chips.push({
        label: node.label,
        status: 'ok',
        nodeId: node.id,
        detail: `Nœud: ${node.type}`,
        ...(step.sourcePort === 'true'
          ? { branchTag: 'oui' as const }
          : step.sourcePort === 'false'
            ? { branchTag: 'non' as const }
            : {}),
      });
    });

    const workflow: WorkflowDefinition = autoLayoutWorkflow({
      id: `wf_prompt_${stamp}`,
      name: options.workflowName || this.suggestName(prompt, nodes),
      description: options.description || (prompt ? `Généré depuis : ${prompt}` : 'Workflow généré'),
      category: 'Généré',
      routingMode: 'bezier',
      nodes,
      edges,
      updatedAt: new Date().toISOString(),
      isTemplate: false,
      generatedFromPrompt: prompt,
      generatedAt: new Date().toISOString(),
    });

    return { workflow, chips, warnings };
  }

  public shouldPrependImplicitSelect(firstSegment: string): boolean {
    const firstNorm = this.normalizer.normalize(firstSegment);
    const firstHasExplicitSource =
      /\b(requete|rechercher|recherche|chercher|cherche|hercher|trouver|trouve|localiser|localise|reperer|repere|search|find|locate|selection|selectionne|selectionnee|selected|scanner|scan|lire|lister|handles|query|tous|toutes|vue|mettre|exporter|coloriser|colorize|colorizer|encadrer|entourer|surbrillance)\b/.test(
        firstNorm
      );
    return (
      !firstHasExplicitSource &&
      ((/\b(?:bloc|blocs|block|blocks)\b/.test(firstNorm) && /"|'|\*/.test(firstSegment)) ||
        this.normalizer.hasAny(firstNorm, ['coordonnees', 'coordonnées']))
    );
  }

  public finalizeGraphWithEdges(
    prompt: string,
    nodes: WorkflowNode[],
    chips: WorkflowPromptChip[],
    warnings: string[],
    customEdges: WorkflowEdge[] | null = null
  ): { workflow: WorkflowDefinition; chips: WorkflowPromptChip[] } {
    if (
      !nodes.some((n) => n.type.startsWith('source_')) &&
      nodes.some((n) => n.type === 'output_export_excel' || n.type === 'output_cad_table')
    ) {
      const src = createWorkflowNode('source_select_cad', 40, 80);
      nodes.unshift(src);
      chips.unshift({
        label: 'Source implicite: Sélection AutoCAD',
        status: 'warning',
        nodeId: src.id,
      });
      warnings.push('Aucune source détectée : "Sélection AutoCAD" ajoutée par défaut.');
      if (customEdges && nodes.length >= 2) {
        customEdges.unshift({
          id: `e_prompt_implicit_src_${Date.now().toString(36)}`,
          source: src.id,
          sourcePort: 'out',
          target: nodes[1].id,
          targetPort: 'in',
        });
      }
    }

    if (nodes.length === 0) {
      const src = createWorkflowNode('source_select_cad', 40, 80);
      const report = createWorkflowNode('output_summary_report', 40, 80);
      report.label = 'Bilan (à compléter)';
      nodes.push(src, report);
      warnings.push(
        'Commande complexe ou inconnue : utilisez « IA » pour une interprétation sémantique.'
      );
      chips.push({ label: 'Brouillon créé', status: 'warning', nodeId: src.id });
    }

    const stamp = Date.now().toString(36);
    const edges: WorkflowEdge[] = customEdges ? [...customEdges] : [];
    if (!customEdges) {
      for (let i = 0; i < nodes.length - 1; i++) {
        edges.push({
          id: `e_prompt_${i}_${stamp}`,
          source: nodes[i].id,
          sourcePort: 'out',
          target: nodes[i + 1].id,
          targetPort: 'in',
        });
      }
    }

    const workflow: WorkflowDefinition = autoLayoutWorkflow({
      id: `wf_prompt_${stamp}`,
      name: this.suggestName(prompt, nodes),
      description: prompt
        ? `Généré depuis la commande : ${prompt}`
        : 'Workflow généré depuis une commande',
      category: 'Généré',
      routingMode: 'bezier',
      nodes,
      edges,
      updatedAt: new Date().toISOString(),
      isTemplate: false,
      generatedFromPrompt: prompt,
      generatedAt: new Date().toISOString(),
    });

    const chipsWithIds = chips.map((c) => {
      if (c.nodeId) return c;
      const found = workflow.nodes.find(
        (n) =>
          c.label.includes(n.label) ||
          n.label.includes(c.label.replace(/^Filtrer blocs.*$/, 'Filtrer'))
      );
      return found ? { ...c, nodeId: found.id } : c;
    });

    return { workflow, chips: chipsWithIds };
  }

  public finalizeSequentialGraph(
    prompt: string,
    nodes: WorkflowNode[],
    chips: WorkflowPromptChip[],
    warnings: string[]
  ): { workflow: WorkflowDefinition; chips: WorkflowPromptChip[] } {
    return this.finalizeGraphWithEdges(prompt, nodes, chips, warnings, null);
  }

  public appendWorkflowIntoExisting(
    existing: WorkflowDefinition,
    snippet: WorkflowDefinition
  ): WorkflowDefinition {
    const offsetX = Math.max(0, ...existing.nodes.map((n) => n.x + 320)) + 120;
    const minY = Math.min(40, ...existing.nodes.map((n) => n.y));
    const idMap = new Map<string, string>();
    const stamp = Date.now().toString(36);
    const clonedNodes = snippet.nodes.map((n, idx) => {
      const newId = `${n.id}_m_${stamp}_${idx}`;
      idMap.set(n.id, newId);
      return {
        ...n,
        id: newId,
        x: Math.round((n.x + offsetX) / 20) * 20,
        y: Math.round((n.y - minY + 60) / 20) * 20,
        config: { ...(n.config || {}) },
      };
    });
    const clonedEdges = snippet.edges
      .map((e, idx) => {
        const source = idMap.get(e.source);
        const target = idMap.get(e.target);
        if (!source || !target) return null;
        return { ...e, id: `${e.id}_m_${idx}`, source, target };
      })
      .filter(Boolean) as WorkflowDefinition['edges'];
    return {
      ...existing,
      nodes: [...existing.nodes, ...clonedNodes],
      edges: [...existing.edges, ...clonedEdges],
      updatedAt: new Date().toISOString(),
    };
  }
}
