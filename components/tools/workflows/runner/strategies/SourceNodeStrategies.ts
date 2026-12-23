import { CADService } from '../../../../../bridge';
import { hasWildcards, matchesWildcard } from '../../../../../utils/wildcardMatch';
import type { ICadGateway } from '../../ports/ICadGateway';
import {
  compileSearchNodeToNativeChain,
  initNativeStepFeedback,
} from '../../prompt/CadNativeChainCompiler';
import type {
  NativeStepFeedback,
  WorkflowEntitySnapshot,
  WorkflowNode,
  WorkflowPayload,
} from '../../workflowTypes';
import type { INodeStrategy } from '../NodeHandlerDecorators';
import { PayloadUtils, SimulationDataFactory } from '../PayloadHelpers';
import type { NodeExecutionResult, RunWorkflowCallbacks } from '../types';

export class QueryEntitiesStrategy implements INodeStrategy {
  public readonly nodeType = 'source_query_entities' as const;

  constructor(private readonly cadGateway: ICadGateway = CADService) {}

  public async simulate(
    node: WorkflowNode,
    input: WorkflowPayload,
    callbacks: RunWorkflowCallbacks
  ): Promise<NodeExecutionResult> {
    const cfg = node.config || {};
    const entities = SimulationDataFactory.buildEntities(
      cfg,
      callbacks.simulationContext,
      'SIM_Q'
    );
    const handles = entities.map((e) => e.handle);
    const blockNames = Array.from(
      new Set(entities.map((e) => e.blockName).filter((b): b is string => Boolean(b)))
    );
    return {
      output: {
        ...PayloadUtils.empty(),
        handles,
        entities,
        blockNames,
        summaryRows: entities,
        count: entities.length,
        meta: { ...input.meta, simulated: true, queriedLayer: cfg.layer || '*' },
      },
      branchTaken: 'out',
      message: `[Simulation] ${entities.length} entité(s) virtuelle(s) générée(s) (calque: ${cfg.layer || 'Tous'}, type: ${cfg.entityType || 'ALL'}).`,
      processedCount: entities.length,
    };
  }

  public async executeLive(node: WorkflowNode): Promise<NodeExecutionResult> {
    const cfg = node.config || {};
    const res = await this.cadGateway.queryBatchObjects({
      layer: String(cfg.layer || '').trim() || undefined,
      entityType: String(cfg.entityType || 'ALL'),
      blockName: String(cfg.blockName || '').trim() || undefined,
      maxResults: Number(cfg.maxResults || 500),
    });
    const entitiesRaw = Array.isArray(res?.items)
      ? res.items
      : Array.isArray(res?.entities)
        ? res.entities
        : [];
    const entities: WorkflowEntitySnapshot[] = PayloadUtils.mapApiItemsToSnapshots(entitiesRaw);
    const handles = entities.map((e) => e.handle);
    const blockNames = Array.from(
      new Set(entities.map((e) => e.blockName).filter((b): b is string => Boolean(b)))
    );

    return {
      output: {
        ...PayloadUtils.empty(),
        handles,
        entities,
        blockNames,
        summaryRows: entities,
        count: entities.length,
      },
      branchTaken: 'out',
      message: res?.truncated
        ? `${entities.length} entité(s) chargée(s) sur ${res.totalMatched} correspondances dans AutoCAD.`
        : `${entities.length} entité(s) trouvée(s) dans AutoCAD.`,
      processedCount: entities.length,
    };
  }
}

type SearchTargetMode =
  | 'all'
  | 'block'
  | 'text'
  | 'dimension'
  | 'mleader'
  | 'hatch'
  | 'layer'
  | 'polyline'
  | 'line'
  | 'circle'
  | 'arc'
  | 'handle'
  | 'entity';

type SearchMatchMode = 'contains' | 'wildcard' | 'exact';

const SEARCH_TARGET_TO_ENTITY_TYPE: Partial<Record<SearchTargetMode, string>> = {
  block: 'BLOCK',
  text: 'TEXT',
  dimension: 'DIMENSION',
  mleader: 'MLEADER',
  hatch: 'HATCH',
  polyline: 'POLYLINE',
  line: 'LINE',
  circle: 'CIRCLE',
  arc: 'ARC',
};

const SEARCH_TARGET_LABELS: Record<SearchTargetMode, string> = {
  all: 'tout',
  block: 'blocs',
  text: 'textes',
  dimension: 'cotations',
  mleader: 'repères',
  hatch: 'hachures',
  layer: 'calques',
  polyline: 'polylignes',
  line: 'lignes',
  circle: 'cercles',
  arc: 'arcs',
  handle: 'handles',
  entity: 'entités',
};

function buildSearchPattern(query: string, matchMode: SearchMatchMode): string {
  const q = query.trim();
  if (!q) return '';
  if (matchMode === 'contains' && !hasWildcards(q)) {
    return `*${q}*`;
  }
  return q;
}

function collectNonEmptyStrings(values: unknown[]): string[] {
  const out: string[] = [];
  for (const v of values) {
    if (v === null || v === undefined) continue;
    const s = String(v).trim();
    if (s) out.push(s);
  }
  return out;
}

function getSearchCandidatesForEntity(
  entity: WorkflowEntitySnapshot,
  raw: Record<string, unknown>,
  target: SearchTargetMode
): string[] {
  const textFields = collectNonEmptyStrings([
    raw?.text,
    raw?.textContent,
    raw?.contents,
    raw?.value,
    raw?.stringValue,
    raw?.label,
  ]);
  const dimFields = collectNonEmptyStrings([
    raw?.dimensionText,
    raw?.overrideText,
    raw?.measurement,
    raw?.dimStyle,
    raw?.styleName,
    ...textFields,
  ]);
  const mleaderFields = collectNonEmptyStrings([raw?.mleaderText, raw?.styleName, ...textFields]);
  const hatchFields = collectNonEmptyStrings([raw?.patternName, raw?.hatchPattern, raw?.name]);
  const commonFields = collectNonEmptyStrings([
    entity.layer,
    entity.color,
    entity.linetype,
    entity.handle,
    entity.entityType,
  ]);

  switch (target) {
    case 'block':
      return collectNonEmptyStrings([entity.blockName]);
    case 'layer':
      return collectNonEmptyStrings([entity.layer]);
    case 'text':
      return textFields.length > 0 ? textFields : collectNonEmptyStrings([raw?.name]);
    case 'dimension':
      return [...dimFields, ...collectNonEmptyStrings([entity.layer, entity.handle])];
    case 'mleader':
      return [...mleaderFields, ...collectNonEmptyStrings([entity.layer, entity.handle])];
    case 'hatch':
      return [...hatchFields, ...collectNonEmptyStrings([entity.layer, entity.handle])];
    case 'handle':
      return collectNonEmptyStrings([entity.handle]);
    case 'polyline':
    case 'line':
    case 'circle':
    case 'arc':
      return collectNonEmptyStrings([
        ...commonFields,
        raw?.name,
        raw?.length,
        raw?.area,
        raw?.radius,
      ]);
    case 'entity':
      return collectNonEmptyStrings([entity.entityType, entity.blockName, entity.layer, ...textFields]);
    case 'all':
    default:
      return collectNonEmptyStrings([
        entity.blockName,
        ...commonFields,
        ...dimFields,
        ...mleaderFields,
        ...hatchFields,
        raw?.name,
      ]);
  }
}

function matchesSearchSnapshot(
  entity: WorkflowEntitySnapshot,
  raw: Record<string, unknown>,
  query: string,
  target: SearchTargetMode,
  matchMode: SearchMatchMode,
  caseSensitive: boolean
): boolean {
  const q = query.trim();
  if (!q) return true;
  const opts = {
    caseSensitive,
    exactWithoutWildcard: matchMode === 'exact',
    multiPattern: matchMode !== 'exact',
    allowOrKeyword: true,
  };
  const candidates = getSearchCandidatesForEntity(entity, raw, target);
  if (candidates.length === 0) return false;
  return candidates.some((c) => matchesWildcard(c, q, opts));
}

function aggregateBlocksFromEntities(
  entities: WorkflowEntitySnapshot[]
): { blockNames: string[]; blocks: Array<Record<string, unknown>>; layers: Array<Record<string, unknown>> } {
  const blockCounts = new Map<string, { name: string; count: number; layers: Set<string> }>();
  const layerCounts = new Map<string, number>();

  for (const e of entities) {
    const lyr = String(e.layer || '').trim();
    if (lyr) {
      layerCounts.set(lyr, (layerCounts.get(lyr) || 0) + 1);
    }
    const bn = String(e.blockName || '').trim();
    if (bn) {
      const entry = blockCounts.get(bn) || { name: bn, count: 0, layers: new Set<string>() };
      entry.count += 1;
      if (lyr) entry.layers.add(lyr);
      blockCounts.set(bn, entry);
    }
  }

  const blockNames = Array.from(blockCounts.keys());
  const blocks = Array.from(blockCounts.values()).map((b) => ({
    name: b.name,
    blockName: b.name,
    count: b.count,
    layer: Array.from(b.layers).join(', '),
  }));
  const layers = Array.from(layerCounts.entries()).map(([name, count]) => ({
    name,
    count,
  }));

  return { blockNames, blocks, layers };
}

function deriveSimSampleName(query: string, fallbackPrefix: string): string {
  const cleaned = query
    .replace(/[*?]/g, '')
    .split(/[,;|]/)[0]
    ?.trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '_');
  return cleaned || fallbackPrefix;
}

function resolveEffectiveQueryEntityType(
  searchTarget: SearchTargetMode,
  configuredEntityType: string
): string {
  const mapped = SEARCH_TARGET_TO_ENTITY_TYPE[searchTarget];
  if (mapped) return mapped;
  return configuredEntityType || 'ALL';
}

export class SearchCadStrategy implements INodeStrategy {
  public readonly nodeType = 'source_search_cad' as const;

  constructor(private readonly cadGateway: ICadGateway = CADService) {}

  public async simulate(
    node: WorkflowNode,
    input: WorkflowPayload,
    callbacks: RunWorkflowCallbacks
  ): Promise<NodeExecutionResult> {
    const cfg = node.config || {};
    const query = String(cfg.query || '').trim();
    const searchTarget = (String(cfg.searchTarget || 'block') as SearchTargetMode) || 'block';
    const matchMode = (String(cfg.matchMode || 'contains') as SearchMatchMode) || 'contains';
    const caseSensitive = Boolean(cfg.caseSensitive);
    const layerFilter = String(cfg.layer || '').trim();
    const maxResults = Number(cfg.maxResults || 500);
    const effectiveEntityType = resolveEffectiveQueryEntityType(
      searchTarget,
      String(cfg.entityType || 'ALL')
    );

    const nativeChain = compileSearchNodeToNativeChain(cfg);
    const nativeSteps: NativeStepFeedback[] = initNativeStepFeedback(nativeChain.steps);
    const emitLiveSteps = Boolean(callbacks.onNodeState);

    const emitStepProgress = (activeCommand?: string, message?: string) => {
      callbacks.onNodeState?.(node.id, {
        nodeId: node.id,
        status: 'running',
        activeCommand,
        nativeSteps: nativeSteps.map((s) => ({ ...s })),
        message,
      });
    };

    const baseEntities = SimulationDataFactory.buildEntities(
      {
        layer: layerFilter,
        entityType: effectiveEntityType,
        maxResults: Math.min(maxResults, 20),
      },
      callbacks.simulationContext,
      'SIM_S'
    );

    let matched = baseEntities.filter((e) => {
      if (layerFilter && !matchesWildcard(e.layer || '', layerFilter, { allowOrKeyword: true })) {
        return false;
      }
      if (
        effectiveEntityType !== 'ALL' &&
        e.entityType &&
        !String(e.entityType).toUpperCase().includes(effectiveEntityType)
      ) {
        return false;
      }
      return matchesSearchSnapshot(
        e,
        { text: e.blockName || '', patternName: e.blockName || '' },
        query,
        searchTarget,
        matchMode,
        caseSensitive
      );
    });

    // If simulation context had no matching items for the user's pattern/type, synthesize 3 realistic hits
    if (matched.length === 0) {
      const sample = deriveSimSampleName(
        query,
        SEARCH_TARGET_LABELS[searchTarget]?.toUpperCase() || 'OBJET'
      );
      const simLayer = searchTarget === 'layer' ? sample : layerFilter || '0';
      const simType = effectiveEntityType !== 'ALL' ? effectiveEntityType : 'BLOCK';
      matched = [1, 2, 3].map((idx) => ({
        handle: searchTarget === 'handle' && query ? `${sample}${idx}` : `SIM_S_${idx}`,
        entityType: simType,
        layer: simLayer,
        color: 'ByLayer',
        linetype: 'ByLayer',
        lineweight: 'ByLayer',
        linetypeScale: 1,
        blockName: simType === 'BLOCK' ? `${sample}_0${idx}` : null,
        x: Number((idx * 10.5).toFixed(2)),
        y: Number((idx * 4.2).toFixed(2)),
        z: 0,
      }));
    }

    // Stream step-by-step live native execution feedback in simulation
    for (let i = 0; i < nativeChain.steps.length; i++) {
      const step = nativeChain.steps[i];
      const stepStart = Date.now();
      nativeSteps[i].status = 'running';
      emitStepProgress(step.command, `[Simulation] ${step.label}…`);
      if (emitLiveSteps) {
        await new Promise((r) => setTimeout(r, 90));
      }
      nativeSteps[i].status = 'success';
      nativeSteps[i].durationMs = Math.max(1, Date.now() - stepStart);
      nativeSteps[i].detail =
        step.kind === 'layer'
          ? `Calque simulé: ${cfg.nativeTargetLayer || query || layerFilter || '0'}`
          : step.kind === 'color'
            ? `Couleur simulée: ${cfg.nativeColor || 'ACI'}`
            : `${matched.length} objet(s)`;
      emitStepProgress(step.command, `[Simulation] ${step.label} OK`);
    }

    const handles = matched.map((e) => e.handle);
    const { blockNames, blocks, layers } = aggregateBlocksFromEntities(matched);

    const notes: string[] = [];
    if (nativeChain.summaryBadges.length > 0) notes.push(nativeChain.summaryBadges.join(' → '));
    if (cfg.highlightInCad && handles.length > 0) notes.push('surbrillance simulée');
    if (cfg.zoomFirst && handles.length > 0) notes.push('zoom simulé');

    const targetLabel = SEARCH_TARGET_LABELS[searchTarget] || searchTarget;
    return {
      output: {
        ...PayloadUtils.empty(),
        handles,
        entities: matched,
        blockNames,
        blocks,
        layers,
        summaryRows: matched,
        count: matched.length,
        meta: {
          ...input.meta,
          simulated: true,
          searchQuery: query,
          searchTarget,
          matchMode,
          nativeChainBadges: nativeChain.summaryBadges,
          ssgetFilter: nativeChain.ssgetFilter,
          ...(layerFilter ? { queriedLayer: layerFilter } : {}),
        },
      },
      branchTaken: 'out',
      message: `[Simulation] ${matched.length} résultat(s) pour « ${query || '*'} » (${targetLabel}${notes.length ? ` · ${notes.join(' · ')}` : ''}).`,
      detail: nativeChain.ssgetFilter,
      processedCount: matched.length,
      nativeSteps,
    };
  }

  public async executeLive(
    node: WorkflowNode,
    _input: WorkflowPayload,
    callbacks: RunWorkflowCallbacks = {}
  ): Promise<NodeExecutionResult> {
    const cfg = node.config || {};
    const query = String(cfg.query || '').trim();
    const searchTarget = (String(cfg.searchTarget || 'block') as SearchTargetMode) || 'block';
    const matchMode = (String(cfg.matchMode || 'contains') as SearchMatchMode) || 'contains';
    const caseSensitive = Boolean(cfg.caseSensitive);
    const layerFilter = String(cfg.layer || '').trim();
    const entityTypeCfg = String(cfg.entityType || 'ALL');
    const maxResults = Math.max(1, Number(cfg.maxResults || 500));
    const nativeMode = String(cfg.nativeExecutionMode || 'hybrid');
    const nativeTargetLayer = String(cfg.nativeTargetLayer || '').trim();
    const nativeColor = String(cfg.nativeColor || '').trim();
    const cadPattern = buildSearchPattern(query, matchMode);
    const effectiveEntityType = resolveEffectiveQueryEntityType(searchTarget, entityTypeCfg);

    const nativeChain = compileSearchNodeToNativeChain(cfg);
    const nativeSteps: NativeStepFeedback[] = initNativeStepFeedback(nativeChain.steps);
    let logSeq = 0;

    const emitStepProgress = (activeCommand?: string, message?: string) => {
      callbacks.onNodeState?.(node.id, {
        nodeId: node.id,
        status: 'running',
        activeCommand,
        nativeSteps: nativeSteps.map((s) => ({ ...s })),
        message,
      });
    };

    const logStep = (status: 'success' | 'error', msg: string, detail?: string, durationMs?: number) => {
      callbacks.onLog?.({
        id: `${node.id}_nat_${Date.now()}_${++logSeq}`,
        timestamp: PayloadUtils.nowTimeLabel(),
        nodeId: node.id,
        nodeLabel: node.label,
        status,
        durationMs,
        message: msg,
        detail,
      });
    };

    const findStepIdx = (kind: string) => nativeChain.steps.findIndex((s) => s.kind === kind);

    // 1. Mark primary native selection steps running
    const primaryKinds = ['find', 'qselect', 'lisp'];
    const primaryIndices = primaryKinds
      .map((k) => findStepIdx(k))
      .filter((idx) => idx >= 0);

    const queryStart = Date.now();
    for (const idx of primaryIndices) {
      nativeSteps[idx].status = 'running';
    }
    const firstPrimary = primaryIndices.length > 0 ? nativeChain.steps[primaryIndices[0]] : undefined;
    emitStepProgress(firstPrimary?.command, firstPrimary ? `${firstPrimary.label}…` : 'Recherche AutoCAD…');

    // In explicit native_lisp mode, run the compiled AutoLISP selection script in AutoCAD first
    const lispIdx = findStepIdx('lisp');
    if (nativeMode === 'native_lisp' && lispIdx >= 0 && this.cadGateway.executeCadCommand) {
      const lispStart = Date.now();
      try {
        await this.cadGateway.executeCadCommand({
          command: '_.SELECT',
          args: [],
          scriptLines: [`(setq _kjl_ss ${nativeChain.ssgetFilter})`, '(if _kjl_ss (sssetfirst nil _kjl_ss))'],
          selectionMode: 'none',
          suppressDialogs: true,
          bringToFront: false,
          outputCaptureMode: 'upstream',
        });
        nativeSteps[lispIdx].status = 'success';
        nativeSteps[lispIdx].durationMs = Math.max(1, Date.now() - lispStart);
        nativeSteps[lispIdx].detail = nativeChain.ssgetFilter;
        logStep('success', `LISP exécuté : ${nativeChain.ssgetFilter}`, undefined, nativeSteps[lispIdx].durationMs);
      } catch (err) {
        nativeSteps[lispIdx].status = 'error';
        nativeSteps[lispIdx].durationMs = Math.max(1, Date.now() - lispStart);
        nativeSteps[lispIdx].detail = err instanceof Error ? err.message : 'Fallback API';
        logStep('error', `LISP fallback API : ${nativeSteps[lispIdx].detail}`);
      }
      emitStepProgress(nativeChain.steps[lispIdx]?.command, 'Lecture des entités trouvées…');
    }

    const needsWideFetch = ['all', 'text', 'dimension', 'mleader', 'hatch', 'handle'].includes(
      searchTarget
    );

    const queryPayload: {
      layer?: string;
      entityType?: string;
      blockName?: string;
      maxResults?: number;
    } = {
      entityType: effectiveEntityType,
      maxResults: needsWideFetch ? Math.max(500, maxResults) : maxResults,
    };

    if (searchTarget === 'block') {
      if (cadPattern) queryPayload.blockName = cadPattern;
      if (layerFilter) queryPayload.layer = layerFilter;
    } else if (searchTarget === 'layer') {
      if (cadPattern) queryPayload.layer = cadPattern;
      else if (layerFilter) queryPayload.layer = layerFilter;
    } else if (layerFilter) {
      queryPayload.layer = layerFilter;
    }

    const res = await this.cadGateway.queryBatchObjects(queryPayload);
    const entitiesRaw: Array<Record<string, unknown>> = Array.isArray(res?.items)
      ? res.items
      : Array.isArray(res?.entities)
        ? res.entities
        : [];
    const mappedSnapshots = PayloadUtils.mapApiItemsToSnapshots(entitiesRaw);

    const filtered: WorkflowEntitySnapshot[] = [];
    for (let i = 0; i < mappedSnapshots.length; i++) {
      const snap = mappedSnapshots[i];
      const raw = entitiesRaw[i] || {};
      if (matchesSearchSnapshot(snap, raw, query, searchTarget, matchMode, caseSensitive)) {
        filtered.push(snap);
        if (filtered.length >= maxResults) break;
      }
    }

    const handles = filtered.map((e) => e.handle);
    const { blockNames, blocks, layers } = aggregateBlocksFromEntities(filtered);
    const queryDuration = Math.max(1, Date.now() - queryStart);

    for (const idx of primaryIndices) {
      if (nativeSteps[idx].status === 'running') {
        nativeSteps[idx].status = 'success';
        nativeSteps[idx].durationMs = queryDuration;
        nativeSteps[idx].detail = `${filtered.length} objet(s)`;
      }
    }
    emitStepProgress(firstPrimary?.command, `${filtered.length} résultat(s) trouvé(s)`);

    const extraNotes: string[] = [];

    // 2. Native _.-LAYER step (read-only thaw/on when searching layer, mutating _M + CHPROP when nativeTargetLayer set)
    const layerIdx = findStepIdx('layer');
    if (layerIdx >= 0) {
      const step = nativeChain.steps[layerIdx];
      const lyrStart = Date.now();
      nativeSteps[layerIdx].status = 'running';
      emitStepProgress(step.command, `${step.label}…`);
      if (nativeTargetLayer && handles.length > 0 && this.cadGateway.executeCadCommand) {
        try {
          await this.cadGateway.executeCadCommand({
            command: '_.-LAYER',
            args: step.argsText.split('\n').filter(Boolean),
            scriptLines: [
              `(command "_.-LAYER" "_M" "${nativeTargetLayer.replace(/"/g, '\\"')}" "")`,
              `(command "_.CHPROP" "_P" "" "_LA" "${nativeTargetLayer.replace(/"/g, '\\"')}" "")`,
            ],
            handles,
            selectionMode: 'pickfirst',
            suppressDialogs: true,
            bringToFront: false,
            outputCaptureMode: 'modified',
          });
          nativeSteps[layerIdx].status = 'success';
          nativeSteps[layerIdx].durationMs = Math.max(1, Date.now() - lyrStart);
          nativeSteps[layerIdx].detail = `→ ${nativeTargetLayer}`;
          extraNotes.push(`calque ${nativeTargetLayer}`);
          logStep('success', `${step.command} → ${nativeTargetLayer}`, undefined, nativeSteps[layerIdx].durationMs);
        } catch (err) {
          nativeSteps[layerIdx].status = 'error';
          nativeSteps[layerIdx].durationMs = Math.max(1, Date.now() - lyrStart);
          nativeSteps[layerIdx].detail = err instanceof Error ? err.message : 'Erreur _.-LAYER';
          logStep('error', `Échec ${step.command}: ${nativeSteps[layerIdx].detail}`);
        }
      } else {
        nativeSteps[layerIdx].status = 'success';
        nativeSteps[layerIdx].durationMs = Math.max(1, Date.now() - lyrStart);
        nativeSteps[layerIdx].detail = `${layers.length} calque(s) vérifié(s)`;
      }
      emitStepProgress(step.command, step.label);
    }

    // 3. Native _COLOR / _.CHPROP step (mutating ONLY when nativeColor is explicitly configured on this node)
    const colorIdx = findStepIdx('color');
    if (colorIdx >= 0) {
      const step = nativeChain.steps[colorIdx];
      const colStart = Date.now();
      nativeSteps[colorIdx].status = 'running';
      emitStepProgress(step.command, `${step.label}…`);
      if (nativeColor && handles.length > 0 && this.cadGateway.executeCadCommand) {
        try {
          await this.cadGateway.executeCadCommand({
            command: '_.CHPROP',
            args: ['_P', '', '_C', nativeColor, ''],
            handles,
            selectionMode: 'pickfirst',
            suppressDialogs: true,
            bringToFront: false,
            outputCaptureMode: 'modified',
          });
          nativeSteps[colorIdx].status = 'success';
          nativeSteps[colorIdx].durationMs = Math.max(1, Date.now() - colStart);
          nativeSteps[colorIdx].detail = `Couleur ${nativeColor} (${handles.length} obj.)`;
          extraNotes.push(`couleur ${nativeColor}`);
          logStep('success', `_.CHPROP couleur ${nativeColor}`, `${handles.length} objet(s)`, nativeSteps[colorIdx].durationMs);
        } catch (err) {
          nativeSteps[colorIdx].status = 'error';
          nativeSteps[colorIdx].durationMs = Math.max(1, Date.now() - colStart);
          nativeSteps[colorIdx].detail = err instanceof Error ? err.message : 'Erreur _.CHPROP';
          logStep('error', `Échec _.CHPROP: ${nativeSteps[colorIdx].detail}`);
        }
      } else {
        nativeSteps[colorIdx].status = 'success';
        nativeSteps[colorIdx].durationMs = Math.max(1, Date.now() - colStart);
        nativeSteps[colorIdx].detail = 'Délégué au nœud aval';
      }
      emitStepProgress(step.command, step.label);
    }

    // 4. Optional highlight
    const hlIdx = findStepIdx('highlight');
    if (cfg.highlightInCad && handles.length > 0 && this.cadGateway.highlightSelection) {
      const hlStart = Date.now();
      if (hlIdx >= 0) {
        nativeSteps[hlIdx].status = 'running';
        emitStepProgress(nativeChain.steps[hlIdx].command, 'Surbrillance temps réel…');
      }
      try {
        await this.cadGateway.highlightSelection({ handles });
        extraNotes.push('mis en surbrillance');
        if (hlIdx >= 0) {
          nativeSteps[hlIdx].status = 'success';
          nativeSteps[hlIdx].durationMs = Math.max(1, Date.now() - hlStart);
          nativeSteps[hlIdx].detail = `${handles.length} objet(s)`;
        }
      } catch {
        if (hlIdx >= 0) {
          nativeSteps[hlIdx].status = 'error';
          nativeSteps[hlIdx].durationMs = Math.max(1, Date.now() - hlStart);
          nativeSteps[hlIdx].detail = 'Surbrillance ignorée';
        }
      }
    }

    // 5. Optional zoom
    const zmIdx = findStepIdx('zoom');
    if (cfg.zoomFirst && handles[0] && this.cadGateway.zoomEntity) {
      const zmStart = Date.now();
      if (zmIdx >= 0) {
        nativeSteps[zmIdx].status = 'running';
        emitStepProgress(nativeChain.steps[zmIdx].command, 'Zoom sur résultat…');
      }
      try {
        await this.cadGateway.zoomEntity({ handle: handles[0], bringToFront: true });
        extraNotes.push('vue cadrée');
        if (zmIdx >= 0) {
          nativeSteps[zmIdx].status = 'success';
          nativeSteps[zmIdx].durationMs = Math.max(1, Date.now() - zmStart);
          nativeSteps[zmIdx].detail = handles[0];
        }
      } catch {
        if (zmIdx >= 0) {
          nativeSteps[zmIdx].status = 'error';
          nativeSteps[zmIdx].durationMs = Math.max(1, Date.now() - zmStart);
          nativeSteps[zmIdx].detail = 'Zoom ignoré';
        }
      }
    }

    const targetLabel = SEARCH_TARGET_LABELS[searchTarget] || searchTarget;
    const modeHint = matchMode === 'exact' ? 'exact' : matchMode === 'wildcard' ? 'joker' : 'contient';
    return {
      output: {
        ...PayloadUtils.empty(),
        handles,
        entities: filtered,
        blockNames,
        blocks,
        layers,
        summaryRows: filtered,
        count: filtered.length,
        meta: {
          searchQuery: query,
          searchTarget,
          matchMode,
          nativeChainBadges: nativeChain.summaryBadges,
          ssgetFilter: nativeChain.ssgetFilter,
          ...(layerFilter ? { queriedLayer: layerFilter } : {}),
        },
      },
      branchTaken: 'out',
      message: `${filtered.length} résultat(s) trouvé(s) pour « ${query || '*'} » (${targetLabel} · ${modeHint}${extraNotes.length ? ` · ${extraNotes.join(' · ')}` : ''}).`,
      detail: nativeChain.ssgetFilter,
      processedCount: filtered.length,
      nativeSteps,
    };
  }
}

export class SelectCadStrategy implements INodeStrategy {
  public readonly nodeType = 'source_select_cad' as const;

  constructor(private readonly cadGateway: ICadGateway = CADService) {}

  public async simulate(
    node: WorkflowNode,
    input: WorkflowPayload,
    callbacks: RunWorkflowCallbacks
  ): Promise<NodeExecutionResult> {
    const cfg = node.config || {};
    const source = String(cfg.source || 'manual');
    const entities = SimulationDataFactory.buildEntities(
      { maxResults: 3 },
      callbacks.simulationContext,
      'SIM_SEL'
    );
    const handles = entities.map((e) => e.handle);
    const blockNames = Array.from(
      new Set(entities.map((e) => e.blockName).filter((b): b is string => Boolean(b)))
    );
    return {
      output: {
        ...PayloadUtils.empty(),
        handles,
        entities,
        blockNames,
        summaryRows: entities,
        count: handles.length,
        meta: { ...input.meta, simulated: true, source },
      },
      branchTaken: 'out',
      message: `[Simulation] ${handles.length} objet(s) sélectionné(s) virtuellement (source: ${source}).`,
      processedCount: handles.length,
    };
  }

  public async executeLive(node: WorkflowNode): Promise<NodeExecutionResult> {
    const cfg = node.config || {};
    const source = String(cfg.source || 'manual');

    // Rétrocompatibilité : si pas de source définie, utiliser l'ancien comportement
    if (!cfg.source) {
      const res = await this.cadGateway.selectBatchObjects();
      const entitiesRaw = Array.isArray(res?.items)
        ? res.items
        : Array.isArray(res?.entities)
          ? res.entities
          : [];
      const entities = PayloadUtils.mapApiItemsToSnapshots(entitiesRaw);
      const handles = entities.map((e) => e.handle);
      const blockNames = Array.from(
        new Set(entities.map((e) => e.blockName).filter((b): b is string => Boolean(b)))
      );

      return {
        output: {
          ...PayloadUtils.empty(),
          handles,
          entities,
          blockNames,
          summaryRows: entities,
          count: handles.length,
        },
        branchTaken: 'out',
        message: `${handles.length} objet(s) sélectionné(s) dans AutoCAD.`,
        processedCount: handles.length,
      };
    }

    // Nouveau comportement V1 : sélection par critères
    const res = await this.cadGateway.selectByCriteria({
      source: source as 'all' | 'current_view' | 'current_selection' | 'zone' | 'manual',
      operation: ((String(cfg.operation || 'none') === 'none' ? 'replace' : String(cfg.operation || 'replace')) as 'replace' | 'add' | 'remove' | 'invert' | 'clear'),
      filters: cfg.filters as Parameters<ICadGateway['selectByCriteria']>[0]['filters'],
      zone: cfg.zone as Parameters<ICadGateway['selectByCriteria']>[0]['zone'],
      highlight: Boolean(cfg.highlight),
      expectedDocument: String(cfg.expectedDocument || ''),
    });

    const entitiesRaw = Array.isArray(res?.items) ? res.items : [];
    const entities = PayloadUtils.mapApiItemsToSnapshots(entitiesRaw);
    const handles = entities.map((e) => e.handle);
    const blockNames = Array.from(
      new Set(entities.map((e) => e.blockName).filter((b): b is string => Boolean(b)))
    );

    return {
      output: {
        ...PayloadUtils.empty(),
        handles,
        entities,
        blockNames,
        summaryRows: entities,
        count: handles.length,
        meta: { source, operation: cfg.operation || 'replace' },
      },
      branchTaken: 'out',
      message: res?.truncated
        ? `${entities.length} entité(s) chargée(s) sur ${res.totalMatched} correspondances (source: ${source}).`
        : `${entities.length} entité(s) sélectionnée(s) (source: ${source}).`,
      processedCount: entities.length,
    };
  }
}

type ScanScope = 'drawing' | 'selection';
type BlockFilterMode = 'all' | 'list' | 'single';

export class ScanBlocksStrategy implements INodeStrategy {
  public readonly nodeType = 'source_scan_blocks' as const;

  constructor(private readonly cadGateway: ICadGateway = CADService) {}

  private resolveScope(cfg: Record<string, unknown>): ScanScope {
    return String(cfg.scope || 'drawing').trim().toLowerCase() === 'selection' ? 'selection' : 'drawing';
  }

  private resolveFilter(cfg: Record<string, unknown>): { mode: BlockFilterMode; pattern: string } {
    const rawMode = String(cfg.blockFilterMode || 'all').trim().toLowerCase();
    const mode: BlockFilterMode = rawMode === 'list' || rawMode === 'single' ? rawMode : 'all';
    return { mode, pattern: String(cfg.blockFilterText ?? '').trim() };
  }

  private filterBlocks<T extends Record<string, unknown>>(
    blocks: T[],
    mode: BlockFilterMode,
    pattern: string
  ): T[] {
    if (mode === 'all' || !pattern) return blocks;
    const options = {
      exactWithoutWildcard: true,
      multiPattern: mode !== 'single',
      allowOrKeyword: mode !== 'single',
    };
    return blocks.filter((b) => {
      const name = String(b?.name ?? b?.blockName ?? '').trim();
      const displayName = String(b?.displayName ?? '').trim();
      return (
        (name !== '' && matchesWildcard(name, pattern, options)) ||
        (displayName !== '' && matchesWildcard(displayName, pattern, options))
      );
    });
  }

  private describeFilter(mode: BlockFilterMode, pattern: string): string {
    if (mode === 'all' || !pattern) return 'tous les blocs';
    return `${mode === 'single' ? 'bloc' : 'liste'} « ${pattern} »`;
  }

  public async simulate(
    node: WorkflowNode,
    input: WorkflowPayload,
    callbacks: RunWorkflowCallbacks
  ): Promise<NodeExecutionResult> {
    const cfg = node.config || {};
    const scope = this.resolveScope(cfg);
    const { mode, pattern } = this.resolveFilter(cfg);
    const blocks = this.filterBlocks(
      SimulationDataFactory.buildBlocks(callbacks.simulationContext),
      mode,
      pattern
    );
    const blockNames = Array.from(
      new Set(blocks.map((b) => String(b.name || '')).filter(Boolean))
    );
    const totalInstances = blocks.reduce((acc, b) => acc + Number(b.count ?? 1), 0);
    const scopeLabel = scope === 'selection' ? 'sélection AutoCAD' : 'dessin complet';
    return {
      output: {
        ...PayloadUtils.empty(),
        blocks,
        blockNames,
        summaryRows: blocks,
        count: totalInstances || blockNames.length,
        meta: {
          ...input.meta,
          simulated: true,
          includeXrefs: Boolean(cfg.includeXrefs),
          scope,
          blockFilterMode: mode,
          blockFilterText: pattern,
        },
      },
      branchTaken: 'out',
      message: `[Simulation] ${blockNames.length} définition(s) · ${totalInstances} occurrence(s) virtuelle(s) (${scopeLabel} · ${this.describeFilter(mode, pattern)}${cfg.includeXrefs && scope === 'drawing' ? ' · XRefs incluses' : ''}).`,
      processedCount: totalInstances || blockNames.length,
    };
  }

  public async executeLive(node: WorkflowNode): Promise<NodeExecutionResult> {
    const cfg = node.config || {};
    const includeXrefs = Boolean(cfg.includeXrefs);
    const scope = this.resolveScope(cfg);
    const { mode, pattern } = this.resolveFilter(cfg);
    const raw =
      scope === 'selection'
        ? await this.cadGateway.runBlockCountSelection()
        : await this.cadGateway.scanBlocks({ includeXrefs });
    const scanned = Array.isArray(raw) ? raw : Array.isArray(raw?.blocks) ? raw.blocks : [];
    const blocks = this.filterBlocks(scanned, mode, pattern).map((b) => ({
      ...b,
      displayName: b?.displayName ?? b?.name ?? b?.blockName ?? '',
    }));
    const blockNames = Array.from(
      new Set(
        blocks.map((b) => String(b?.name || b?.blockName || '').trim()).filter(Boolean)
      )
    ) as string[];
    const totalInstances = blocks.reduce(
      (acc: number, b) => acc + Number(b?.count ?? b?.total ?? 1),
      0
    );
    const scopeLabel = scope === 'selection' ? 'sélection AutoCAD' : 'dessin';
    const filterLabel =
      mode !== 'all' && pattern ? ` · filtre ${this.describeFilter(mode, pattern)}` : '';

    return {
      output: {
        ...PayloadUtils.empty(),
        blocks,
        blockNames,
        summaryRows: blocks,
        count: totalInstances || blockNames.length,
        meta: { includeXrefs, scope, blockFilterMode: mode, blockFilterText: pattern },
      },
      branchTaken: 'out',
      message: `${blockNames.length} définition(s) · ${totalInstances} occurrence(s) détectée(s) (${scopeLabel}${filterLabel}).`,
      processedCount: totalInstances || blockNames.length,
    };
  }
}

export class FetchLayersStrategy implements INodeStrategy {
  public readonly nodeType = 'source_fetch_layers' as const;

  constructor(private readonly cadGateway: ICadGateway = CADService) {}

  public async simulate(
    node: WorkflowNode,
    input: WorkflowPayload,
    callbacks: RunWorkflowCallbacks
  ): Promise<NodeExecutionResult> {
    const cfg = node.config || {};
    const scale = Number(cfg.unitScale || 1);
    const layers = SimulationDataFactory.buildLayers(callbacks.simulationContext).map((l) => ({
      ...l,
      totalLength: Number((Number(l.totalLength || 0) * scale).toFixed(2)),
      totalArea: Number((Number(l.totalArea || 0) * scale * scale).toFixed(2)),
    }));
    return {
      output: {
        ...PayloadUtils.empty(),
        layers,
        summaryRows: layers,
        count: layers.length,
        meta: { ...input.meta, simulated: true },
      },
      branchTaken: 'out',
      message: `[Simulation] ${layers.length} calque(s) simulé(s)${cfg.includeTakeoff !== false ? ` (métré ×${scale})` : ''}.`,
      processedCount: layers.length,
    };
  }

  public async executeLive(node: WorkflowNode): Promise<NodeExecutionResult> {
    const cfg = node.config || {};
    const layersRaw = await this.cadGateway.fetchLayers();
    const layers = Array.isArray(layersRaw) ? layersRaw : [];
    let takeoffRows: Array<Record<string, unknown>> = [];
    if (cfg.includeTakeoff) {
      try {
        const takeoff = await this.cadGateway.getLayerTakeoff(Number(cfg.unitScale || 1));
        if (Array.isArray(takeoff)) takeoffRows = takeoff;
        else if (Array.isArray(takeoff?.layers)) takeoffRows = takeoff.layers;
      } catch {
        // Takeoff optional
      }
    }
    const rows = takeoffRows.length > 0 ? takeoffRows : layers;
    return {
      output: {
        ...PayloadUtils.empty(),
        layers,
        summaryRows: rows,
        count: layers.length,
      },
      branchTaken: 'out',
      message: `${layers.length} calque(s) lu(s) depuis AutoCAD.`,
      processedCount: layers.length,
    };
  }
}

export class ManualHandlesStrategy implements INodeStrategy {
  public readonly nodeType = 'source_manual_handles' as const;

  public async executeLive(node: WorkflowNode): Promise<NodeExecutionResult> {
    const cfg = node.config || {};
    const handles = PayloadUtils.parseListInput(cfg.handlesText);
    const entities: WorkflowEntitySnapshot[] = handles.map((h) => ({ handle: h }));
    return {
      output: {
        ...PayloadUtils.empty(),
        handles,
        entities,
        summaryRows: entities,
        count: handles.length,
      },
      branchTaken: 'out',
      message: `${handles.length} handle(s) injecté(s) dans le flux.`,
      processedCount: handles.length,
    };
  }
}

export function createSourceNodeStrategies(cadGateway: ICadGateway = CADService): INodeStrategy[] {
  return [
    new QueryEntitiesStrategy(cadGateway),
    new SearchCadStrategy(cadGateway),
    new SelectCadStrategy(cadGateway),
    new ScanBlocksStrategy(cadGateway),
    new FetchLayersStrategy(cadGateway),
    new ManualHandlesStrategy(),
  ];
}
