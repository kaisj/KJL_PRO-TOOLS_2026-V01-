import * as XLSX from 'xlsx';
import { CADService } from '../../../bridge';
import { aciToRgbTuple } from '../../../utils/blockHighlightColors';
import { matchesWildcard } from '../../../utils/wildcardMatch';
import {
  NodeExecutionState,
  WorkflowDefinition,
  WorkflowEdge,
  WorkflowEntitySnapshot,
  WorkflowLogEntry,
  WorkflowNode,
  WorkflowPayload,
  WorkflowRevertRecord,
} from './workflowTypes';

export interface WorkflowSimulationContext {
  layers?: Array<{ name: string; color?: string; linetype?: string }>;
  blocks?: Array<{ name: string; count?: number; type?: string }>;
}

export interface RunWorkflowCallbacks {
  dryRun: boolean;
  activeFile?: string;
  simulationContext?: WorkflowSimulationContext;
  signal: AbortSignal;
  onNodeState: (nodeId: string, state: NodeExecutionState) => void;
  onEdgeState: (edgeId: string, status: 'idle' | 'active' | 'success' | 'skipped' | 'error') => void;
  onLog: (entry: WorkflowLogEntry) => void;
  onPauseRequest: (node: WorkflowNode, input: WorkflowPayload) => Promise<boolean>;
  onRevertRecord: (record: WorkflowRevertRecord) => void;
}

function emptyPayload(): WorkflowPayload {
  return {
    handles: [],
    entities: [],
    blockNames: [],
    blocks: [],
    layers: [],
    cleanupReport: null,
    summaryRows: [],
    count: 0,
    meta: {},
  };
}

function mergePayloads(list: WorkflowPayload[]): WorkflowPayload {
  if (list.length === 0) return emptyPayload();
  if (list.length === 1) return list[0];

  const handleSet = new Set<string>();
  const entityMap = new Map<string, WorkflowEntitySnapshot>();
  const blockNameSet = new Set<string>();
  const blocks: Array<Record<string, any>> = [];
  const layers: Array<Record<string, any>> = [];
  const summaryRows: Array<Record<string, any>> = [];
  let cleanupReport: Record<string, any> | null = null;
  let mergedMeta: Record<string, any> = {};

  for (const item of list) {
    for (const h of item.handles) {
      if (h) handleSet.add(h);
    }
    for (const ent of item.entities) {
      if (ent.handle) {
        handleSet.add(ent.handle);
        entityMap.set(ent.handle.toUpperCase(), ent);
      }
    }
    for (const bn of item.blockNames) {
      if (bn) blockNameSet.add(bn);
    }
    blocks.push(...item.blocks);
    layers.push(...item.layers);
    summaryRows.push(...item.summaryRows);
    if (item.cleanupReport) cleanupReport = item.cleanupReport;
    mergedMeta = { ...mergedMeta, ...item.meta };
  }

  const handles = Array.from(handleSet);
  const entities = Array.from(entityMap.values());
  const blockNames = Array.from(blockNameSet);
  const count =
    handles.length > 0
      ? handles.length
      : blocks.length > 0
        ? blocks.reduce((acc, b) => acc + Number(b.count ?? b.total ?? 1), 0)
        : layers.length > 0
          ? layers.length
          : summaryRows.length;

  return {
    handles,
    entities,
    blockNames,
    blocks,
    layers,
    cleanupReport,
    summaryRows,
    count,
    meta: mergedMeta,
  };
}

function processedCountSafe(res: any): number {
  const n = Number(res?.count ?? res?.processed ?? 0);
  return Number.isFinite(n) ? n : 0;
}

function parseListInput(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.map((v) => String(v).trim()).filter(Boolean);
  }
  return String(raw ?? '')
    .split(/[\n,;]+/)
    .map((v) => v.trim())
    .filter(Boolean);
}

function parseColorPayload(colorStr: string): {
  mode: 'aci' | 'rgb';
  aci?: number;
  red?: number;
  green?: number;
  blue?: number;
} {
  const trimmed = (colorStr || '3').trim();
  if (/^#[0-9a-f]{6}$/i.test(trimmed)) {
    return {
      mode: 'rgb',
      red: Number.parseInt(trimmed.slice(1, 3), 16),
      green: Number.parseInt(trimmed.slice(3, 5), 16),
      blue: Number.parseInt(trimmed.slice(5, 7), 16),
    };
  }
  const rgbMatch = trimmed.match(/^(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})$/);
  if (rgbMatch) {
    return {
      mode: 'rgb',
      red: Math.min(255, Math.max(0, Number(rgbMatch[1]))),
      green: Math.min(255, Math.max(0, Number(rgbMatch[2]))),
      blue: Math.min(255, Math.max(0, Number(rgbMatch[3]))),
    };
  }
  const aci = Math.min(255, Math.max(1, Number.parseInt(trimmed, 10) || 7));
  const [red, green, blue] = aciToRgbTuple(aci);
  return { mode: 'aci', aci, red, green, blue };
}

function evaluateCondition(
  input: WorkflowPayload,
  config: Record<string, any>
): { passed: boolean; actual: number; summary: string } {
  const metric = String(config.targetMetric || 'auto');
  let actual = input.count;
  if (metric === 'handles') actual = input.handles.length;
  else if (metric === 'blocks') actual = input.blocks.length;
  else if (metric === 'layers') actual = input.layers.length;

  const threshold = Number(config.threshold ?? 0);
  const op = String(config.operator || 'gt');
  let passed = false;
  switch (op) {
    case 'gte':
      passed = actual >= threshold;
      break;
    case 'eq':
      passed = actual === threshold;
      break;
    case 'lt':
      passed = actual < threshold;
      break;
    case 'lte':
      passed = actual <= threshold;
      break;
    case 'gt':
    default:
      passed = actual > threshold;
      break;
  }
  const opSym =
    op === 'gte' ? '>=' : op === 'eq' ? '=' : op === 'lt' ? '<' : op === 'lte' ? '<=' : '>';
  return {
    passed,
    actual,
    summary: `Condition (${actual} ${opSym} ${threshold}) → ${passed ? 'OUI' : 'NON'}`,
  };
}

function filterPayload(input: WorkflowPayload, config: Record<string, any>): WorkflowPayload {
  const layerPattern = String(config.layerPattern || '').trim();
  const blockPattern = String(config.blockPattern || '').trim();
  const entityType = String(config.entityType || 'ALL').trim().toUpperCase();
  const minBlockCount = Number(config.minBlockCount ?? 0);

  const filteredEntities = input.entities.filter((e) => {
    if (
      layerPattern &&
      !matchesWildcard(e.layer || '', layerPattern, { multiPattern: true, allowOrKeyword: true })
    ) {
      return false;
    }
    if (entityType !== 'ALL' && e.entityType && !e.entityType.toUpperCase().includes(entityType)) {
      return false;
    }
    if (
      blockPattern &&
      e.blockName &&
      !matchesWildcard(e.blockName, blockPattern, { multiPattern: true, allowOrKeyword: true })
    ) {
      return false;
    }
    if (blockPattern && !e.blockName) return false;
    return true;
  });

  const filteredBlocks = input.blocks.filter((b) => {
    const name = String(b.name || b.blockName || '');
    const countVal = Number(b.count ?? b.total ?? 1);
    if (
      blockPattern &&
      !matchesWildcard(name, blockPattern, { multiPattern: true, allowOrKeyword: true })
    ) {
      return false;
    }
    if (
      layerPattern &&
      b.layer &&
      !matchesWildcard(String(b.layer), layerPattern, { multiPattern: true, allowOrKeyword: true })
    ) {
      return false;
    }
    if (Number.isFinite(minBlockCount) && minBlockCount > 0 && countVal < minBlockCount) return false;
    return true;
  });

  const handles =
    input.entities.length > 0
      ? filteredEntities.map((e) => e.handle).filter(Boolean)
      : input.handles;

  const blockNames =
    filteredBlocks.length > 0
      ? Array.from(new Set(filteredBlocks.map((b) => String(b.name || b.blockName || '')).filter(Boolean)))
      : input.blockNames.filter(
          (n) =>
            !blockPattern ||
            matchesWildcard(n, blockPattern, { multiPattern: true, allowOrKeyword: true })
        );

  const count =
    filteredEntities.length > 0
      ? filteredEntities.length
      : filteredBlocks.length > 0
        ? filteredBlocks.reduce((acc, b) => acc + Number(b.count ?? b.total ?? 1), 0)
        : handles.length;

  return {
    ...input,
    handles,
    entities: filteredEntities,
    blocks: filteredBlocks,
    blockNames,
    count,
  };
}

function interpolateWorkflowVars(
  raw: string,
  input: WorkflowPayload,
  activeFile?: string
): string {
  if (!raw || !raw.includes('{{')) return raw;
  const firstLayer =
    String(input.meta?.loopItem || '') ||
    input.entities[0]?.layer ||
    String(input.layers[0]?.name || '') ||
    '0';
  const firstBlock =
    String(input.meta?.loopItem || '') ||
    input.blockNames[0] ||
    input.entities.find((e) => e.blockName)?.blockName ||
    '';

  const vars: Record<string, string> = {
    count: String(input.count ?? 0),
    activeFile: String(activeFile || ''),
    layer: firstLayer,
    block: firstBlock,
    firstHandle: String(input.handles[0] || ''),
    handlesCsv: input.handles.join(','),
    loopItem: String(input.meta?.loopItem ?? ''),
    loopIndex: String(input.meta?.loopIndex ?? 1),
    loopTotal: String(input.meta?.loopTotal ?? 1),
  };

  return raw.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, key: string) =>
    key in vars ? vars[key] : ''
  );
}

function mapApiItemsToSnapshots(rawItems: unknown): WorkflowEntitySnapshot[] {
  if (!Array.isArray(rawItems)) return [];
  return rawItems
    .map((e: any) => ({
      handle: String(e?.handle || ''),
      entityType: String(e?.entityType || ''),
      layer: String(e?.layer || ''),
      color: e?.color !== undefined ? String(e.color) : 'ByLayer',
      linetype: e?.linetype ? String(e.linetype) : 'ByLayer',
      lineweight: e?.lineweight ? String(e.lineweight) : 'ByLayer',
      linetypeScale: typeof e?.linetypeScale === 'number' ? e.linetypeScale : undefined,
      blockName: e?.blockName ? String(e.blockName) : null,
    }))
    .filter((e: WorkflowEntitySnapshot) => Boolean(e.handle));
}

function buildLoopGroups(
  input: WorkflowPayload,
  config: Record<string, any>
): Array<{ key: string; payload: WorkflowPayload }> {
  const iterateBy = String(config.iterateBy || 'layer') === 'block' ? 'block' : 'layer';
  const filterPattern = String(config.filterPattern || '').trim();
  const maxIterations = Math.max(1, Math.min(200, Number(config.maxIterations ?? 25)));
  const opts = { multiPattern: true, allowOrKeyword: true };

  const groups = new Map<string, WorkflowPayload>();

  if (iterateBy === 'layer') {
    if (input.entities.length > 0) {
      for (const ent of input.entities) {
        const key = String(ent.layer || '0').trim() || '0';
        if (filterPattern && !matchesWildcard(key, filterPattern, opts)) continue;
        if (!groups.has(key)) {
          groups.set(key, {
            ...emptyPayload(),
            meta: { ...input.meta, loopItem: key },
          });
        }
        const g = groups.get(key)!;
        g.entities.push(ent);
        g.handles.push(ent.handle);
        if (ent.blockName && !g.blockNames.includes(ent.blockName)) {
          g.blockNames.push(ent.blockName);
        }
        g.summaryRows.push(ent);
        g.count = g.entities.length;
      }
    } else if (input.layers.length > 0) {
      for (const layerRec of input.layers) {
        const key = String(layerRec.name || '').trim();
        if (!key) continue;
        if (filterPattern && !matchesWildcard(key, filterPattern, opts)) continue;
        groups.set(key, {
          ...emptyPayload(),
          layers: [layerRec],
          summaryRows: [layerRec],
          count: 1,
          meta: { ...input.meta, loopItem: key },
        });
      }
    }
  } else {
    if (input.entities.length > 0) {
      for (const ent of input.entities) {
        const key = String(ent.blockName || '').trim();
        if (!key) continue;
        if (filterPattern && !matchesWildcard(key, filterPattern, opts)) continue;
        if (!groups.has(key)) {
          groups.set(key, {
            ...emptyPayload(),
            blockNames: [key],
            meta: { ...input.meta, loopItem: key },
          });
        }
        const g = groups.get(key)!;
        g.entities.push(ent);
        g.handles.push(ent.handle);
        g.summaryRows.push(ent);
        g.count = g.entities.length;
      }
    } else {
      const names =
        input.blocks.length > 0
          ? input.blocks
              .map((b) => ({
                name: String(b.name || b.blockName || '').trim(),
                raw: b as Record<string, any>,
              }))
              .filter((x) => Boolean(x.name))
          : input.blockNames.map((name) => ({
              name,
              raw: { name } as Record<string, any>,
            }));

      for (const item of names) {
        if (filterPattern && !matchesWildcard(item.name, filterPattern, opts)) continue;
        if (!groups.has(item.name)) {
          groups.set(item.name, {
            ...emptyPayload(),
            blockNames: [item.name],
            blocks: [item.raw],
            summaryRows: [item.raw],
            count: Number(item.raw?.count ?? item.raw?.total ?? 1),
            meta: { ...input.meta, loopItem: item.name },
          });
        }
      }
    }
  }

  return Array.from(groups.entries())
    .slice(0, maxIterations)
    .map(([key, payload]) => ({ key, payload }));
}

function nowTimeLabel(): string {
  return new Date().toLocaleTimeString('fr-FR', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function buildSimulatedLayers(
  simCtx?: WorkflowSimulationContext
): Array<Record<string, any>> {
  const realLayers = Array.isArray(simCtx?.layers) ? simCtx!.layers! : [];
  if (realLayers.length > 0) {
    return realLayers.slice(0, 12).map((l, idx) => ({
      name: l.name,
      layer: l.name,
      color: l.color || '7',
      linetype: l.linetype || 'Continuous',
      visible: true,
      totalLength: Number((45.5 * (idx + 1)).toFixed(2)),
      totalArea: idx % 2 === 1 ? Number((18.25 * (idx + 1)).toFixed(2)) : 0,
      entityCount: 6 + idx * 3,
      count: 6 + idx * 3,
    }));
  }
  return [
    { name: '0', layer: '0', color: '7', linetype: 'Continuous', visible: true, totalLength: 145.5, totalArea: 0, entityCount: 14, count: 14 },
    { name: 'KJL_VRD', layer: 'KJL_VRD', color: '3', linetype: 'Continuous', visible: true, totalLength: 320.0, totalArea: 42.5, entityCount: 22, count: 22 },
    { name: 'KJL_ELEC', layer: 'KJL_ELEC', color: '1', linetype: 'DASHED', visible: true, totalLength: 88.2, totalArea: 0, entityCount: 9, count: 9 },
  ];
}

function buildSimulatedBlocks(
  simCtx?: WorkflowSimulationContext
): Array<Record<string, any>> {
  const realBlocks = Array.isArray(simCtx?.blocks) ? simCtx!.blocks! : [];
  if (realBlocks.length > 0) {
    return realBlocks.slice(0, 15).map((b, idx) => ({
      name: b.name,
      count: typeof b.count === 'number' && b.count > 0 ? b.count : 4 + idx * 2,
      type: b.type || 'Static',
    }));
  }
  return [
    { name: 'VANNE_DN100', count: 12, type: 'Static' },
    { name: 'REGARD_EP', count: 8, type: 'Dynamic' },
    { name: 'LAMPE_LED', count: 5, type: 'Static' },
  ];
}

function resolveSimulatedEntityType(filterType: string, idx: number): string {
  switch (filterType) {
    case 'BLOCK':
      return 'BlockReference';
    case 'POLYLINE':
      return 'Polyline';
    case 'LINE':
      return 'Line';
    case 'CIRCLE':
      return 'Circle';
    case 'ARC':
      return 'Arc';
    case 'TEXT':
      return 'DBText';
    case 'HATCH':
      return 'Hatch';
    case 'DIMENSION':
      return 'AlignedDimension';
    case 'MLEADER':
      return 'MLeader';
    default:
      return ['Polyline', 'BlockReference', 'Line', 'DBText'][idx % 4];
  }
}

function buildSimulatedEntities(
  cfg: Record<string, any>,
  simCtx?: WorkflowSimulationContext,
  handlePrefix = 'SIM'
): WorkflowEntitySnapshot[] {
  const layerFilter = String(cfg.layer || '').trim();
  const blockFilter = String(cfg.blockName || '').trim();
  const typeFilter = String(cfg.entityType || 'ALL').trim().toUpperCase();
  const maxResults = Math.max(1, Number(cfg.maxResults || 500));

  const simLayers = buildSimulatedLayers(simCtx).map((l) => String(l.name));
  const matchingLayers = layerFilter
    ? simLayers.filter((l) =>
        matchesWildcard(l, layerFilter, { multiPattern: true, allowOrKeyword: true })
      )
    : simLayers;
  const targetLayers =
    matchingLayers.length > 0
      ? matchingLayers
      : layerFilter && !/[*?,;]/.test(layerFilter)
        ? [layerFilter]
        : simLayers;

  const simBlocks = buildSimulatedBlocks(simCtx).map((b) => String(b.name));
  const matchingBlocks = blockFilter
    ? simBlocks.filter((b) =>
        matchesWildcard(b, blockFilter, { multiPattern: true, allowOrKeyword: true })
      )
    : simBlocks;
  const targetBlocks =
    matchingBlocks.length > 0
      ? matchingBlocks
      : blockFilter && !/[*?,;]/.test(blockFilter)
        ? [blockFilter]
        : simBlocks;

  const sampleCount = Math.min(maxResults, Math.max(3, Math.min(6, targetLayers.length * 2)));
  const entities: WorkflowEntitySnapshot[] = [];
  for (let i = 0; i < sampleCount; i++) {
    const entityType = blockFilter
      ? 'BlockReference'
      : resolveSimulatedEntityType(typeFilter, i);
    const layer = targetLayers[i % targetLayers.length] || '0';
    const blockName =
      entityType === 'BlockReference'
        ? targetBlocks[i % targetBlocks.length] || 'PT_SIM_01'
        : null;
    entities.push({
      handle: `${handlePrefix}_${101 + i}`,
      entityType,
      layer,
      color: 'ByLayer',
      linetype: 'Continuous',
      lineweight: 'ByLayer',
      linetypeScale: 1,
      blockName,
    });
  }
  return entities;
}

async function executeSingleNode(
  node: WorkflowNode,
  input: WorkflowPayload,
  callbacks: RunWorkflowCallbacks
): Promise<{
  output: WorkflowPayload;
  branchTaken: 'out' | 'true' | 'false';
  message: string;
  detail?: string;
  processedCount: number;
}> {
  const { dryRun, activeFile } = callbacks;
  const cfg = node.config || {};

  switch (node.type) {
    case 'source_query_entities': {
      if (dryRun) {
        const entities = buildSimulatedEntities(cfg, callbacks.simulationContext, 'SIM_Q');
        const handles = entities.map((e) => e.handle);
        const blockNames = Array.from(
          new Set(entities.map((e) => e.blockName).filter((b): b is string => Boolean(b)))
        );
        return {
          output: {
            ...emptyPayload(),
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
      const res = await CADService.queryBatchObjects({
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
      const entities: WorkflowEntitySnapshot[] = entitiesRaw.map((e: any) => ({
        handle: String(e.handle || ''),
        entityType: String(e.entityType || ''),
        layer: String(e.layer || ''),
        color: e.color !== undefined ? String(e.color) : 'ByLayer',
        linetype: e.linetype ? String(e.linetype) : 'ByLayer',
        lineweight: e.lineweight ? String(e.lineweight) : 'ByLayer',
        linetypeScale: typeof e.linetypeScale === 'number' ? e.linetypeScale : undefined,
        blockName: e.blockName ? String(e.blockName) : null,
      })).filter((e: WorkflowEntitySnapshot) => Boolean(e.handle));

      const handles = entities.map((e) => e.handle);
      const blockNames = Array.from(
        new Set(entities.map((e) => e.blockName).filter((b): b is string => Boolean(b)))
      );

      return {
        output: {
          ...emptyPayload(),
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

    case 'source_select_cad': {
      if (dryRun) {
        const entities = buildSimulatedEntities({ maxResults: 3 }, callbacks.simulationContext, 'SIM_SEL');
        const handles = entities.map((e) => e.handle);
        const blockNames = Array.from(
          new Set(entities.map((e) => e.blockName).filter((b): b is string => Boolean(b)))
        );
        return {
          output: {
            ...emptyPayload(),
            handles,
            entities,
            blockNames,
            summaryRows: entities,
            count: handles.length,
            meta: { ...input.meta, simulated: true },
          },
          branchTaken: 'out',
          message: `[Simulation] ${handles.length} objet(s) sélectionné(s) virtuellement dans AutoCAD.`,
          processedCount: handles.length,
        };
      }
      const res = await CADService.selectBatchObjects();
      const entitiesRaw = Array.isArray(res?.items)
        ? res.items
        : Array.isArray(res?.entities)
          ? res.entities
          : [];
      const entities: WorkflowEntitySnapshot[] = entitiesRaw.map((e: any) => ({
        handle: String(e.handle || ''),
        entityType: String(e.entityType || ''),
        layer: String(e.layer || ''),
        color: e.color !== undefined ? String(e.color) : 'ByLayer',
        linetype: e.linetype ? String(e.linetype) : 'ByLayer',
        lineweight: e.lineweight ? String(e.lineweight) : 'ByLayer',
        blockName: e.blockName ? String(e.blockName) : null,
      })).filter((e: WorkflowEntitySnapshot) => Boolean(e.handle));
      const handles = entities.map((e) => e.handle);

      return {
        output: {
          ...emptyPayload(),
          handles,
          entities,
          summaryRows: entities,
          count: handles.length,
        },
        branchTaken: 'out',
        message: `${handles.length} objet(s) sélectionné(s) dans AutoCAD.`,
        processedCount: handles.length,
      };
    }

    case 'source_scan_blocks': {
      if (dryRun) {
        const blocks = buildSimulatedBlocks(callbacks.simulationContext);
        const blockNames = Array.from(
          new Set(blocks.map((b) => String(b.name || '')).filter(Boolean))
        );
        const totalInstances = blocks.reduce(
          (acc, b) => acc + Number(b.count ?? 1),
          0
        );
        return {
          output: {
            ...emptyPayload(),
            blocks,
            blockNames,
            summaryRows: blocks,
            count: totalInstances || blockNames.length,
            meta: { ...input.meta, simulated: true },
          },
          branchTaken: 'out',
          message: `[Simulation] ${blockNames.length} définition(s) · ${totalInstances} occurrence(s) virtuelle(s)${cfg.includeXrefs ? ' (XRefs incluses)' : ''}.`,
          processedCount: totalInstances || blockNames.length,
        };
      }
      const raw = await CADService.scanBlocks({ includeXrefs: Boolean(cfg.includeXrefs) });
      const blocks = Array.isArray(raw) ? raw : Array.isArray(raw?.blocks) ? raw.blocks : [];
      const blockNames = Array.from(
        new Set(
          blocks
            .map((b: any) => String(b?.name || b?.blockName || '').trim())
            .filter(Boolean)
        )
      ) as string[];
      const totalInstances = blocks.reduce(
        (acc: number, b: any) => acc + Number(b?.count ?? b?.total ?? 1),
        0
      );

      return {
        output: {
          ...emptyPayload(),
          blocks,
          blockNames,
          summaryRows: blocks,
          count: totalInstances || blockNames.length,
        },
        branchTaken: 'out',
        message: `${blockNames.length} définition(s) · ${totalInstances} occurrence(s) détectée(s).`,
        processedCount: totalInstances || blockNames.length,
      };
    }

    case 'source_fetch_layers': {
      if (dryRun) {
        const scale = Number(cfg.unitScale || 1);
        const layers = buildSimulatedLayers(callbacks.simulationContext).map((l) => ({
          ...l,
          totalLength: Number((Number(l.totalLength || 0) * scale).toFixed(2)),
          totalArea: Number((Number(l.totalArea || 0) * scale * scale).toFixed(2)),
        }));
        return {
          output: {
            ...emptyPayload(),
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
      const layersRaw = await CADService.fetchLayers();
      const layers = Array.isArray(layersRaw) ? layersRaw : [];
      let takeoffRows: any[] = [];
      if (cfg.includeTakeoff) {
        try {
          const takeoff = await CADService.getLayerTakeoff(Number(cfg.unitScale || 1));
          if (Array.isArray(takeoff)) takeoffRows = takeoff;
          else if (Array.isArray(takeoff?.layers)) takeoffRows = takeoff.layers;
        } catch {
          // Takeoff optional
        }
      }
      const rows = takeoffRows.length > 0 ? takeoffRows : layers;
      return {
        output: {
          ...emptyPayload(),
          layers,
          summaryRows: rows,
          count: layers.length,
        },
        branchTaken: 'out',
        message: `${layers.length} calque(s) lu(s) depuis AutoCAD.`,
        processedCount: layers.length,
      };
    }

    case 'source_manual_handles': {
      const handles = parseListInput(cfg.handlesText);
      const entities: WorkflowEntitySnapshot[] = handles.map((h) => ({ handle: h }));
      return {
        output: {
          ...emptyPayload(),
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

    case 'logic_filter': {
      const filtered = filterPayload(input, cfg);
      return {
        output: filtered,
        branchTaken: 'out',
        message: `${filtered.count} élément(s) conservé(s) après filtrage.`,
        processedCount: filtered.count,
      };
    }

    case 'logic_condition': {
      const res = evaluateCondition(input, cfg);
      return {
        output: input,
        branchTaken: res.passed ? 'true' : 'false',
        message: dryRun ? `[Simulation] ${res.summary}` : res.summary,
        processedCount: res.actual,
      };
    }

    case 'logic_pause': {
      if (dryRun) {
        return {
          output: input,
          branchTaken: 'out',
          message: '[Simulation] Validation manuelle ignorée en mode simulation.',
          processedCount: input.count,
        };
      }
      const confirmed = await callbacks.onPauseRequest(node, input);
      if (!confirmed) {
        throw new Error('Pipeline interrompu par l’opérateur.');
      }
      return {
        output: input,
        branchTaken: 'out',
        message: `Validation opérateur confirmée (${input.count} élément(s)).`,
        processedCount: input.count,
      };
    }

    case 'action_create_layer': {
      const name = interpolateWorkflowVars(String(cfg.layerName || ''), input, activeFile).trim();
      if (!name) throw new Error('Nom de calque manquant.');
      if (dryRun) {
        return {
          output: {
            ...input,
            layers: [...input.layers, { name, color: cfg.color || '7' }],
          },
          branchTaken: 'out',
          message: `[Simulation] Créerait / mettrait à jour le calque « ${name} » (couleur ${cfg.color || '7'}).`,
          processedCount: 1,
        };
      }
      await CADService.applyLayers([
        {
          name,
          color: String(cfg.color || '7'),
          linetype: String(cfg.linetype || 'Continuous'),
          lineweight: String(cfg.lineweight || 'ByLineWeightDefault'),
          visible: cfg.visible !== false,
          isFrozen: Boolean(cfg.isFrozen),
          isLocked: Boolean(cfg.isLocked),
          isPlottable: cfg.isPlottable !== false,
        },
      ]);
      return {
        output: {
          ...input,
          layers: [...input.layers, { name, color: cfg.color || '7' }],
        },
        branchTaken: 'out',
        message: `Calque « ${name} » appliqué dans AutoCAD.`,
        processedCount: 1,
      };
    }

    case 'action_batch_modify': {
      const handles = input.handles;
      const targetLayer = String(cfg.layer || '').trim() || undefined;
      const targetColor = String(cfg.color || '').trim() || undefined;
      const targetLinetype = String(cfg.linetype || '').trim() || undefined;
      const targetLineweight = String(cfg.lineweight || '').trim() || undefined;
      const ltScaleNum = Number.parseFloat(String(cfg.linetypeScale || '').replace(',', '.'));
      const targetLtScale = Number.isFinite(ltScaleNum) && ltScaleNum > 0 ? ltScaleNum : undefined;

      const updatedSnapshots = input.entities.map((e) => ({
        ...e,
        layer: targetLayer || e.layer,
        color: targetColor || e.color,
        linetype: targetLinetype || e.linetype,
        lineweight: targetLineweight || e.lineweight,
        linetypeScale: targetLtScale ?? e.linetypeScale,
      }));

      if (dryRun) {
        return {
          output: {
            ...input,
            entities: updatedSnapshots,
            summaryRows: updatedSnapshots.length > 0 ? updatedSnapshots : input.summaryRows,
            count: handles.length,
          },
          branchTaken: 'out',
          message: `[Simulation] Modifierait ${handles.length} objet(s) → calque=${targetLayer || 'inchangé'}, couleur=${targetColor || 'inchangée'}.`,
          processedCount: handles.length,
        };
      }
      if (handles.length === 0) {
        return {
          output: input,
          branchTaken: 'out',
          message: 'Aucun handle reçu en entrée — aucune modification appliquée.',
          processedCount: 0,
        };
      }

      if (input.entities.length > 0) {
        callbacks.onRevertRecord({
          nodeId: node.id,
          nodeLabel: node.label,
          snapshots: input.entities.map((e) => ({ ...e })),
        });
      }

      const res = await CADService.batchProcessObjects({
        handles,
        layer: targetLayer,
        newLayerColor: String(cfg.newLayerColor || '').trim() || undefined,
        color: targetColor,
        linetype: targetLinetype,
        lineweight: targetLineweight,
        linetypeScale: targetLtScale,
      });

      const processed = Number(res?.processed ?? handles.length);
      const apiResults = Array.isArray(res?.results) ? res.results : [];
      const mergedEntities =
        apiResults.length > 0 ? mapApiItemsToSnapshots(apiResults) : updatedSnapshots;
      return {
        output: {
          ...input,
          entities: mergedEntities,
          summaryRows: apiResults.length > 0 ? apiResults : input.summaryRows,
          count: processed,
        },
        branchTaken: 'out',
        message: `${processed} objet(s) modifié(s) dans AutoCAD.`,
        detail: res?.errorCount ? `${res.errorCount} erreur(s) partielle(s)` : undefined,
        processedCount: processed,
      };
    }

    case 'action_colorize_blocks': {
      const explicitNames = parseListInput(cfg.blockNamesText);
      const names = explicitNames.length > 0 ? explicitNames : input.blockNames;
      const colorPayload = parseColorPayload(String(cfg.color || '30'));
      if (dryRun) {
        return {
          output: input,
          branchTaken: 'out',
          message: `[Simulation] Coloriserait ${names.length || 'la sélection'} bloc(s) en ${cfg.color || '30'}.`,
          processedCount: names.length,
        };
      }
      if (names.length === 0) {
        throw new Error('Aucun nom de bloc fourni ou transmis en amont.');
      }
      const res = await CADService.colorizeSelectedBlocks({
        ...colorPayload,
        names,
        expectedDocument: activeFile || undefined,
      });
      return {
        output: input,
        branchTaken: 'out',
        message: `${res?.coloredCount ?? names.length} bloc(s) colorisé(s) (${cfg.color || '30'}).`,
        processedCount: Number(res?.coloredCount ?? names.length),
      };
    }

    case 'action_highlight_blocks': {
      const explicitNames = parseListInput(cfg.blockNamesText);
      const names = explicitNames.length > 0 ? explicitNames : input.blockNames;
      if (dryRun) {
        return {
          output: input,
          branchTaken: 'out',
          message: `[Simulation] Créerait un halo visuel autour de ${names.length} bloc(s).`,
          processedCount: names.length,
        };
      }
      if (names.length === 0) {
        throw new Error('Aucun bloc à mettre en surbrillance.');
      }
      const res = await CADService.highlightBlocks(names, {
        expectedDocument: activeFile || undefined,
        paddingPercent: Number(cfg.paddingPercent ?? 18),
        transparency: Number(cfg.transparency ?? 65),
        fillHatch: cfg.fillHatch !== false,
      });
      return {
        output: input,
        branchTaken: 'out',
        message: `Surbrillance générée pour ${names.length} définition(s) de bloc.`,
        processedCount: Number(res?.highlightedCount ?? names.length),
      };
    }

    case 'action_clear_highlights': {
      if (dryRun) {
        return {
          output: input,
          branchTaken: 'out',
          message: '[Simulation] Supprimerait les halos KJL_HIGHLIGHT.',
          processedCount: 0,
        };
      }
      const res = await CADService.clearBlockHighlights(activeFile || undefined);
      return {
        output: input,
        branchTaken: 'out',
        message: `Halos supprimés (${res?.deletedCount ?? 0} entité(s)).`,
        processedCount: Number(res?.deletedCount ?? 0),
      };
    }

    case 'action_drawing_cleanup': {
      if (dryRun) {
        const simReport = {
          success: true,
          duplicatesRemoved: cfg.overkill !== false ? 3 : 0,
          linesMerged: cfg.overkill !== false ? 2 : 0,
          emptyRemoved: cfg.purgeEmpty !== false ? 1 : 0,
          verticesCleaned: cfg.overkill !== false ? 4 : 0,
          totalPurged: cfg.purge !== false ? 5 : 0,
        };
        const simTotal =
          simReport.duplicatesRemoved +
          simReport.linesMerged +
          simReport.emptyRemoved +
          simReport.verticesCleaned +
          simReport.totalPurged;
        const simRows = [
          { Metrique: 'Doublons supprimés (simulé)', Valeur: simReport.duplicatesRemoved },
          { Metrique: 'Lignes fusionnées (simulé)', Valeur: simReport.linesMerged },
          { Metrique: 'Objets vides supprimés (simulé)', Valeur: simReport.emptyRemoved },
          { Metrique: 'Sommets nettoyés (simulé)', Valeur: simReport.verticesCleaned },
          { Metrique: 'Éléments purgés (simulé)', Valeur: simReport.totalPurged },
        ];
        return {
          output: {
            ...input,
            cleanupReport: simReport,
            summaryRows: [...input.summaryRows, ...simRows],
            count: simTotal,
          },
          branchTaken: 'out',
          message: `[Simulation] Exécuterait Audit + Overkill + Purge profonde (~${simTotal} élément(s) estimé(s)).`,
          processedCount: simTotal,
        };
      }
      const res = await CADService.runDrawingCleanup({
        audit: cfg.audit !== false,
        fixErrors: cfg.fixErrors !== false,
        overkill: cfg.overkill !== false,
        purge: cfg.purge !== false,
        purgeEmpty: cfg.purgeEmpty !== false,
        ignoreLayer: Boolean(cfg.ignoreLayer),
        ignoreColor: Boolean(cfg.ignoreColor),
        tolerance: Number(cfg.tolerance || 0.001),
      });
      if (!res?.success) throw new Error(res?.error || 'Échec du nettoyage DWG.');
      const total =
        (res.totalPurged ?? res.purged ?? 0) +
        (res.duplicatesRemoved ?? 0) +
        (res.linesMerged ?? 0) +
        (res.emptyRemoved ?? 0) +
        (res.verticesCleaned ?? 0);

      const reportRows = [
        { Metrique: 'Doublons supprimés', Valeur: res.duplicatesRemoved ?? 0 },
        { Metrique: 'Lignes fusionnées', Valeur: res.linesMerged ?? 0 },
        { Metrique: 'Objets vides supprimés', Valeur: res.emptyRemoved ?? 0 },
        { Metrique: 'Sommets nettoyés', Valeur: res.verticesCleaned ?? 0 },
        { Metrique: 'Éléments purgés', Valeur: res.totalPurged ?? res.purged ?? 0 },
      ];

      return {
        output: {
          ...input,
          cleanupReport: res,
          summaryRows: [...input.summaryRows, ...reportRows],
          count: total,
        },
        branchTaken: 'out',
        message: `Nettoyage DWG terminé : ${total} élément(s) optimisé(s).`,
        processedCount: total,
      };
    }

    case 'action_purge_blocks': {
      if (dryRun || cfg.previewOnly) {
        if (dryRun) {
          return {
            output: { ...input, count: 2 },
            branchTaken: 'out',
            message: `[Simulation] ${cfg.previewOnly ? 'Listerait' : 'Purgerait'} ~2 définition(s) de blocs inutilisée(s).`,
            processedCount: 2,
          };
        }
        const prev = await CADService.previewPurgeBlocks();
        const count = Array.isArray(prev?.blocks) ? prev.blocks.length : Number(prev?.count ?? 0);
        return {
          output: input,
          branchTaken: 'out',
          message: `${count} bloc(s) inutilisé(s) détecté(s) (mode aperçu).`,
          processedCount: count,
        };
      }
      const res = await CADService.purgeUnusedBlocks();
      const purgedCount = Number(res?.purgedCount ?? (Array.isArray(res?.purged) ? res.purged.length : 0));
      return {
        output: input,
        branchTaken: 'out',
        message: `${purgedCount} bloc(s) inutilisé(s) purgé(s).`,
        processedCount: purgedCount,
      };
    }

    case 'action_transform_handles': {
      const mode = String(cfg.transformMode || 'copy').trim().toLowerCase();
      const allowed = new Set(['erase', 'move', 'copy', 'mirror']);
      const safeMode = (allowed.has(mode) ? mode : 'copy') as 'erase' | 'move' | 'copy' | 'mirror';
      const handles = input.handles;

      if (dryRun) {
        const labels: Record<string, string> = { erase: 'Effacer', move: 'Déplacer', copy: 'Copier', mirror: 'Miroir' };
        const simCount = safeMode === 'copy' ? handles.length * Math.max(1, Number(cfg.copyCount || 1)) : handles.length;
        const simHandles = safeMode === 'copy'
          ? Array.from({ length: Math.max(1, simCount) }, (_, i) => `SIM_TR_${i + 1}`)
          : handles;
        const simEntities = safeMode === 'erase'
          ? []
          : (input.entities.length > 0 ? input.entities : buildSimulatedEntities({ maxResults: Math.max(1, simCount) }, callbacks.simulationContext, 'SIM_TR'))
              .slice(0, Math.max(1, simCount))
              .map((e, i) => ({ ...e, handle: simHandles[i] || e.handle }));
        return {
          output: {
            ...input,
            handles: safeMode === 'erase' ? [] : simHandles,
            entities: simEntities,
            count: safeMode === 'erase' ? 0 : simEntities.length,
            meta: { ...input.meta, simulated: true, transformMode: safeMode },
          },
          branchTaken: 'out',
          message: `[Simulation] ${labels[safeMode] || safeMode} : ${handles.length} objet(s) source${safeMode === 'copy' ? `, ${simCount} copie(s) simulée(s)` : ''}.`,
          processedCount: simCount,
        };
      }

      if (handles.length === 0) {
        throw new Error('Aucune entité à transformer (flux amont vide).');
      }

      const res = await CADService.transformHandles({
        handles,
        mode: safeMode,
        dx: Number(cfg.dx ?? 0),
        dy: Number(cfg.dy ?? 0),
        dz: Number(cfg.dz ?? 0),
        baseX: Number(cfg.baseX ?? 0),
        baseY: Number(cfg.baseY ?? 0),
        baseZ: Number(cfg.baseZ ?? 0),
        toX: Number(cfg.toX ?? 0),
        toY: Number(cfg.toY ?? 0),
        toZ: Number(cfg.toZ ?? 0),
        useDestinationPoint: Boolean(cfg.useDestinationPoint),
        axisP1X: Number(cfg.axisP1X ?? 0),
        axisP1Y: Number(cfg.axisP1Y ?? 0),
        axisP2X: Number(cfg.axisP2X ?? 0),
        axisP2Y: Number(cfg.axisP2Y ?? 1000),
        eraseSource: safeMode === 'mirror' ? Boolean(cfg.eraseSource) : safeMode === 'erase',
        copyCount: Math.max(1, Number(cfg.copyCount ?? 1)),
      });

      if (!res?.success) {
        throw new Error(res?.error || 'Transformation AutoCAD impossible.');
      }

      const outEntities = mapApiItemsToSnapshots(res.items);
      const outHandles = Array.isArray(res.handles) ? res.handles.filter(Boolean) : outEntities.map(e => e.handle);
      const createdHandles = Array.isArray(res.createdHandles) ? res.createdHandles.filter(Boolean) : [];
      const modifiedHandles = Array.isArray(res.modifiedHandles) ? res.modifiedHandles.filter(Boolean) : [];
      const deletedHandles = Array.isArray(res.deletedHandles) ? res.deletedHandles.filter(Boolean) : [];

      if (createdHandles.length > 0) {
        callbacks.onRevertRecord({
          nodeId: node.id,
          nodeLabel: node.label,
          snapshots: [],
          createdHandles,
        });
      }

      const nextPayload = safeMode === 'erase'
        ? { ...input, handles: [], entities: [], blockNames: [], count: 0 }
        : {
            ...input,
            handles: outHandles.length > 0 ? outHandles : (safeMode === 'move' ? modifiedHandles : input.handles),
            entities: outEntities.length > 0 ? outEntities : input.entities,
            blockNames: outEntities.length > 0
              ? Array.from(new Set(outEntities.map(e => e.blockName).filter((b): b is string => Boolean(b))))
              : input.blockNames,
            count: (outHandles.length > 0 ? outHandles : (outEntities.length > 0 ? outEntities : input.entities)).length,
            meta: { ...input.meta, lastTransform: safeMode },
          };

      const labels: Record<string, string> = { erase: 'Supprimés', move: 'Déplacés', copy: 'Copiés', mirror: 'Miroir' };
      const countOut = safeMode === 'erase'
        ? deletedHandles.length
        : (safeMode === 'copy' || (safeMode === 'mirror' && !Boolean(cfg.eraseSource))
          ? createdHandles.length
          : (modifiedHandles.length || processedCountSafe(res)));
      return {
        output: nextPayload,
        branchTaken: 'out',
        message: `${labels[safeMode] || safeMode} : ${countOut} objet(s) (source: ${Number(res.processed ?? handles.length)}).`,
        processedCount: countOut,
      };
    }

    case 'action_replace_blocks': {
      const explicitSources = parseListInput(cfg.sourceBlockNamesText);
      const sourceBlockNames = explicitSources.length > 0 ? explicitSources : input.blockNames;
      const targetBlockName = String(cfg.targetBlockName || '').trim();
      if (dryRun) {
        return {
          output: input,
          branchTaken: 'out',
          message: `[Simulation] Remplacerait [${sourceBlockNames.join(', ') || 'amont'}] par « ${targetBlockName || '?'} ».`,
          processedCount: sourceBlockNames.length,
        };
      }
      if (sourceBlockNames.length === 0 || !targetBlockName) {
        throw new Error('Précisez les blocs source et le bloc cible.');
      }
      const res = await CADService.replaceBlocks({
        expectedDocument: activeFile || undefined,
        sourceBlockNames,
        sourceMode: 'drawing',
        targetBlockName,
        scope: cfg.scope === 'model_only' ? 'model_only' : 'all_layouts',
        preserveLayer: cfg.preserveLayer !== false,
        preserveRotation: cfg.preserveRotation !== false,
        preserveScale: cfg.preserveScale !== false,
        preserveAttributes: cfg.preserveAttributes !== false,
        purgeOldBlocks: Boolean(cfg.purgeOldBlocks),
      });
      if (!res?.success) throw new Error(res?.error || 'Échec du remplacement de blocs.');
      return {
        output: input,
        branchTaken: 'out',
        message: `${res.replacedCount ?? 0} occurrence(s) remplacée(s) par « ${targetBlockName} ».`,
        processedCount: Number(res.replacedCount ?? 0),
      };
    }

    case 'action_cad_command': {
      const rawCommand = String(cfg.command || '').trim();
      const command = interpolateWorkflowVars(rawCommand, input, activeFile);
      if (!command) {
        throw new Error('Précisez le nom de la commande AutoCAD à exécuter.');
      }
      const rawArgs = String(cfg.argsText ?? '').split(/\r?\n/);
      const args = rawArgs
        .flatMap((line) => {
          const interpolated = interpolateWorkflowVars(line, input, activeFile);
          // Allow compact syntax: "A;*;N" on one line.
          if (interpolated.includes(';') && !interpolated.includes('<') && !interpolated.includes('{{')) {
            return interpolated.split(';').map((part) => part.trim());
          }
          return [interpolated];
        })
        .map((line) => {
          const trimmed = line.trim();
          if (trimmed === '' || trimmed.toUpperCase() === '<ENTER>' || trimmed.toUpperCase() === '<VIDE>') return '';
          if (trimmed.toUpperCase() === '<SELECTION>') return '__KJL_SELECTION__';
          return line;
        })
        .filter((line, idx, arr) => !(line === '__KJL_SELECTION__') && (line.length > 0 || (arr.length > 1 && idx < arr.length - 1)));

      const selectionMode: 'pickfirst' | 'none' =
        cfg.selectionMode === 'none' ? 'none' : 'pickfirst';
      const outputCaptureMode = (
        ['created', 'modified', 'merged', 'upstream'].includes(String(cfg.outputCaptureMode))
          ? String(cfg.outputCaptureMode)
          : 'created'
      ) as 'created' | 'modified' | 'merged' | 'upstream';

      if (dryRun) {
        const previewCmd = [command, ...args.map((a) => (a === '' ? '<ENTER>' : a))].join(' ');
        if (outputCaptureMode === 'upstream') {
          return {
            output: input,
            branchTaken: 'out',
            message: `[Simulation] Exécuterait « ${previewCmd} » (PickFirst: ${selectionMode === 'pickfirst' ? input.handles.length : 0} obj · Capture: upstream).`,
            processedCount: input.count,
          };
        }
        const simCaptured: WorkflowEntitySnapshot[] =
          outputCaptureMode === 'created'
            ? (input.entities.length > 0 ? input.entities : buildSimulatedEntities({ maxResults: 3 }, callbacks.simulationContext, 'SIM_CMD')).map(
                (e, idx) => ({
                  ...e,
                  handle: `SIM_NEW_${201 + idx}`,
                  entityType: /EXPLODE/i.test(command) ? 'Polyline' : e.entityType || 'Line',
                  blockName: /EXPLODE/i.test(command) ? null : e.blockName,
                })
              )
            : input.entities.length > 0
              ? input.entities
              : buildSimulatedEntities({ maxResults: 3 }, callbacks.simulationContext, 'SIM_CMD');
        const simHandles = simCaptured.map((e) => e.handle);
        const simBlockNames = Array.from(
          new Set(simCaptured.map((e) => e.blockName).filter((b): b is string => Boolean(b)))
        );
        return {
          output: {
            ...emptyPayload(),
            handles: simHandles,
            entities: simCaptured,
            blockNames: simBlockNames,
            summaryRows: simCaptured,
            count: simCaptured.length,
            meta: { ...input.meta, simulated: true, lastCommand: command },
          },
          branchTaken: 'out',
          message: `[Simulation] Exécuterait « ${previewCmd} » (PickFirst: ${selectionMode === 'pickfirst' ? input.handles.length : 0} obj · ${simCaptured.length} entité(s) simulée(s) en sortie).`,
          processedCount: simCaptured.length,
        };
      }

      const res = await CADService.executeCadCommand({
        command,
        args,
        handles: selectionMode === 'pickfirst' ? input.handles : [],
        selectionMode,
        suppressDialogs: cfg.suppressDialogs !== false,
        bringToFront: Boolean(cfg.bringToFront),
        outputCaptureMode,
        maxCaptured: Number(cfg.maxCaptured || 1000),
      });

      if (!res?.success) {
        throw new Error(res?.error || `Échec de la commande ${command}.`);
      }

      if (outputCaptureMode === 'upstream') {
        return {
          output: input,
          branchTaken: 'out',
          message: `Commande ${command} exécutée (${res.createdCount ?? 0} créé(s), ${res.modifiedCount ?? 0} modifié(s)). Flux amont conservé.`,
          processedCount: input.count,
        };
      }

      const capturedEntities = mapApiItemsToSnapshots(res.items);
      const handles = capturedEntities.map((e) => e.handle);
      const blockNames = Array.from(
        new Set(capturedEntities.map((e) => e.blockName).filter((b): b is string => Boolean(b)))
      );

      return {
        output: {
          ...emptyPayload(),
          handles,
          entities: capturedEntities,
          blockNames,
          summaryRows: capturedEntities,
          count: capturedEntities.length,
          meta: {
            ...input.meta,
            lastCommand: command,
            createdCount: res.createdCount ?? 0,
            modifiedCount: res.modifiedCount ?? 0,
          },
        },
        branchTaken: 'out',
        message: `Commande ${command} exécutée : ${capturedEntities.length} entité(s) transmise(s) (créés: ${res.createdCount ?? 0}, modifiés: ${res.modifiedCount ?? 0}).`,
        processedCount: capturedEntities.length,
      };
    }

    case 'action_cad_script': {
      const scriptLines = String(cfg.scriptText ?? '')
        .split(/\r?\n/)
        .map((line) => interpolateWorkflowVars(line.trim(), input, activeFile))
        .filter(Boolean);

      if (scriptLines.length === 0) {
        throw new Error('Le script / macro AutoCAD est vide.');
      }

      const selectionMode: 'pickfirst' | 'none' =
        cfg.selectionMode === 'none' ? 'none' : 'pickfirst';
      const outputCaptureMode = (
        ['created', 'modified', 'merged', 'upstream'].includes(String(cfg.outputCaptureMode))
          ? String(cfg.outputCaptureMode)
          : 'merged'
      ) as 'created' | 'modified' | 'merged' | 'upstream';

      if (dryRun) {
        if (outputCaptureMode === 'upstream') {
          return {
            output: input,
            branchTaken: 'out',
            message: `[Simulation] Exécuterait ${scriptLines.length} ligne(s) : ${scriptLines.slice(0, 3).join(' | ')}`,
            processedCount: scriptLines.length,
          };
        }
        const simCaptured =
          input.entities.length > 0
            ? input.entities
            : buildSimulatedEntities({ maxResults: 3 }, callbacks.simulationContext, 'SIM_SCR');
        return {
          output: {
            ...emptyPayload(),
            handles: simCaptured.map((e) => e.handle),
            entities: simCaptured,
            blockNames: Array.from(
              new Set(simCaptured.map((e) => e.blockName).filter((b): b is string => Boolean(b)))
            ),
            summaryRows: simCaptured,
            count: simCaptured.length,
            meta: { ...input.meta, simulated: true, scriptLinesCount: scriptLines.length },
          },
          branchTaken: 'out',
          message: `[Simulation] Exécuterait ${scriptLines.length} ligne(s) : ${scriptLines.slice(0, 3).join(' | ')} (${simCaptured.length} entité(s) en sortie).`,
          processedCount: simCaptured.length,
        };
      }

      const res = await CADService.executeCadCommand({
        scriptLines,
        handles: selectionMode === 'pickfirst' ? input.handles : [],
        selectionMode,
        suppressDialogs: cfg.suppressDialogs !== false,
        bringToFront: Boolean(cfg.bringToFront),
        outputCaptureMode,
      });

      if (!res?.success) {
        throw new Error(res?.error || 'Échec de la macro AutoCAD.');
      }

      if (outputCaptureMode === 'upstream') {
        return {
          output: input,
          branchTaken: 'out',
          message: `Script (${scriptLines.length} ligne(s)) exécuté dans AutoCAD.`,
          processedCount: scriptLines.length,
        };
      }

      const capturedEntities = mapApiItemsToSnapshots(res.items);
      const handles = capturedEntities.map((e) => e.handle);
      const blockNames = Array.from(
        new Set(capturedEntities.map((e) => e.blockName).filter((b): b is string => Boolean(b)))
      );

      return {
        output: {
          ...emptyPayload(),
          handles,
          entities: capturedEntities,
          blockNames,
          summaryRows: capturedEntities,
          count: capturedEntities.length,
          meta: { ...input.meta, scriptLinesCount: scriptLines.length },
        },
        branchTaken: 'out',
        message: `Macro (${scriptLines.length} ligne(s)) exécutée : ${capturedEntities.length} entité(s) capturée(s).`,
        processedCount: capturedEntities.length,
      };
    }

    case 'action_distribute_polyline': {
      const explicitHandle = String(cfg.polylineHandle || '').trim();
      const upstreamCurve = input.entities.find((e) =>
        /poly|line|arc|spline/i.test(e.entityType || '')
      )?.handle;
      const polylineHandle = explicitHandle || upstreamCurve || input.handles[0] || '';
      const blockName = String(cfg.blockName || 'PT').trim() || 'PT';
      const layer = interpolateWorkflowVars(String(cfg.layer || 'KJL_CALEPINAGE'), input, activeFile);

      if (dryRun) {
        const simCount = cfg.mode === 'equal_division' ? Math.max(1, Number(cfg.count || 5)) : 5;
        const simEntities: WorkflowEntitySnapshot[] = Array.from({ length: Math.min(simCount, 10) }, (_, idx) => ({
          handle: `SIM_DIST_${301 + idx}`,
          entityType: 'BlockReference',
          layer,
          blockName,
        }));
        return {
          output: {
            ...emptyPayload(),
            handles: simEntities.map((e) => e.handle),
            entities: simEntities,
            blockNames: [blockName],
            summaryRows: simEntities,
            count: simEntities.length,
            meta: { ...input.meta, simulated: true, polylineHandle: polylineHandle || 'SIM_POLY' },
          },
          branchTaken: 'out',
          message: `[Simulation] Répartirait ${simEntities.length} bloc(s) « ${blockName} » sur ${polylineHandle || '(polyligne amont)'} (calque ${layer}).`,
          processedCount: simEntities.length,
        };
      }

      if (!polylineHandle) {
        throw new Error('Aucune polyligne source disponible (fournissez un handle ou reliez une requête polyligne).');
      }

      const res = await CADService.distributeBlocksOnPolyline({
        polylineHandle,
        mode:
          cfg.mode === 'equal_division' || cfg.mode === 'segment_midpoints'
            ? cfg.mode
            : 'fixed_step',
        step: Number(cfg.step || 5),
        count: Number(cfg.count || 10),
        blockName,
        scale: Number(cfg.scale || 1),
        layer,
        alignTangent: cfg.alignTangent !== false,
        includeStart: cfg.includeStart !== false,
        includeEnd: cfg.includeEnd !== false,
        autoCreateBlock: cfg.autoCreateBlock !== false,
        autoNumber: cfg.autoNumber !== false,
        attrTag: String(cfg.attrTag || 'NUM'),
        startNumber: Number(cfg.startNumber ?? 1),
        padding: Number(cfg.padding ?? 2),
        numberPrefix: String(cfg.numberPrefix || ''),
      });

      if (!res?.success) {
        throw new Error(res?.error || 'Échec du calepinage sur polyligne.');
      }

      const createdHandles: string[] = Array.isArray(res?.handles) ? res.handles : [];
      const createdEntities: WorkflowEntitySnapshot[] = createdHandles.map((h) => ({
        handle: String(h),
        entityType: 'BlockReference',
        layer,
        blockName,
      }));

      return {
        output: {
          ...emptyPayload(),
          handles: createdHandles,
          entities: createdEntities,
          blockNames: [blockName],
          summaryRows: createdEntities,
          count: createdHandles.length,
          meta: { ...input.meta, polylineHandle },
        },
        branchTaken: 'out',
        message: `${createdHandles.length} bloc(s) « ${blockName} » implanté(s) sur ${polylineHandle}.`,
        processedCount: createdHandles.length,
      };
    }

    case 'action_sync_takeoff_mleaders': {
      const unitScale = Number(cfg.unitScale || 1.0);
      const layerFilter = interpolateWorkflowVars(String(cfg.layerName || '').trim(), input, activeFile);
      const syncMLeaders = cfg.syncMLeaders !== false;

      if (dryRun) {
        const simRaw: Array<Record<string, any>> = buildSimulatedLayers(callbacks.simulationContext).map((r) => ({
          ...r,
          totalLength: Number((Number(r.totalLength || 0) * unitScale).toFixed(2)),
          totalArea: Number((Number(r.totalArea || 0) * unitScale * unitScale).toFixed(2)),
        }));
        const simFiltered = layerFilter
          ? simRaw.filter((r) =>
              matchesWildcard(String(r.layer || r.name || ''), layerFilter, {
                multiPattern: true,
                allowOrKeyword: true,
              })
            )
          : simRaw;
        const simTableRows = simFiltered.map((r) => {
          const name = String(r.layer || r.name || '0');
          const totalLen = Number(r.totalLength ?? 0);
          const totalArea = Number(r.totalArea ?? 0);
          const objCount = Number(r.entityCount ?? 0);
          const metricLabel =
            totalLen > 0 && totalArea > 0
              ? `L=${totalLen.toFixed(2)} | S=${totalArea.toFixed(2)}`
              : totalLen > 0
                ? `L=${totalLen.toFixed(2)}`
                : totalArea > 0
                  ? `S=${totalArea.toFixed(2)}`
                  : `${objCount} obj.`;
          return {
            ...r,
            name,
            count: metricLabel,
            type: `${objCount} entité(s)`,
          };
        });
        return {
          output: {
            ...input,
            layers: simFiltered,
            summaryRows: simTableRows,
            count: simFiltered.length,
          },
          branchTaken: 'out',
          message: `[Simulation] Calculerait le métré sur ${simFiltered.length} calque(s) (échelle ×${unitScale})${syncMLeaders ? ' + synchronisation MLeaders' : ''}.`,
          processedCount: simFiltered.length,
        };
      }

      const takeoffRes = await CADService.getLayerTakeoff(unitScale);
      const rawLayers: Array<Record<string, any>> = Array.isArray(takeoffRes)
        ? takeoffRes
        : Array.isArray(takeoffRes?.layers)
          ? takeoffRes.layers
          : [];

      const filteredRows = layerFilter
        ? rawLayers.filter((r) =>
            matchesWildcard(String(r.layer || r.name || ''), layerFilter, {
              multiPattern: true,
              allowOrKeyword: true,
            })
          )
        : rawLayers;

      let syncedCount = 0;
      if (syncMLeaders) {
        try {
          const syncRes = await CADService.syncTakeoffMLeaders(layerFilter || undefined, unitScale);
          syncedCount = Number(syncRes?.updatedCount ?? syncRes?.updated ?? syncRes?.synced ?? 0);
        } catch {
          // MLeader sync is optional if none exist yet
        }
      }

      const tableRows = filteredRows.map((r) => {
        const name = String(r.layer || r.name || '0');
        const totalLen = Number(r.totalLength ?? r.length ?? 0);
        const totalArea = Number(r.totalArea ?? r.area ?? 0);
        const objCount = Number(r.entityCount ?? r.count ?? 0);
        const metricLabel =
          totalLen > 0 && totalArea > 0
            ? `L=${totalLen.toFixed(2)} | S=${totalArea.toFixed(2)}`
            : totalLen > 0
              ? `L=${totalLen.toFixed(2)}`
              : totalArea > 0
                ? `S=${totalArea.toFixed(2)}`
                : `${objCount} obj.`;
        return {
          ...r,
          name,
          count: metricLabel,
          type: `${objCount} entité(s)`,
        };
      });

      return {
        output: {
          ...input,
          layers: filteredRows,
          summaryRows: tableRows,
          count: filteredRows.length,
        },
        branchTaken: 'out',
        message: `Métré calculé sur ${filteredRows.length} calque(s)${syncMLeaders ? ` · ${syncedCount} repère(s) MLeader mis à jour` : ''}.`,
        processedCount: filteredRows.length,
      };
    }

    case 'action_edit_attributes': {
      const mode: 'set' | 'renumber' | 'prefix_suffix' =
        cfg.mode === 'set' || cfg.mode === 'prefix_suffix' ? cfg.mode : 'renumber';
      const attributeTag = String(cfg.attributeTag || '').trim();
      const targetHandles =
        input.entities.length > 0
          ? input.entities
              .filter((e) => !e.entityType || /block/i.test(e.entityType) || Boolean(e.blockName))
              .map((e) => e.handle)
          : input.handles;

      if (dryRun) {
        return {
          output: input,
          branchTaken: 'out',
          message: `[Simulation] Éditerait les attributs (${mode}${attributeTag ? `, tag ${attributeTag}` : ''}) sur ${targetHandles.length} bloc(s).`,
          processedCount: targetHandles.length,
        };
      }

      if (targetHandles.length === 0) {
        return {
          output: input,
          branchTaken: 'out',
          message: 'Aucun bloc transmis pour la modification d’attributs.',
          processedCount: 0,
        };
      }

      const res = await CADService.batchEditAttributes({
        handles: targetHandles,
        attributeTag: attributeTag || undefined,
        mode,
        value: interpolateWorkflowVars(String(cfg.value || ''), input, activeFile),
        prefix: interpolateWorkflowVars(String(cfg.prefix || ''), input, activeFile),
        suffix: interpolateWorkflowVars(String(cfg.suffix || ''), input, activeFile),
        startNumber: Number(cfg.startNumber ?? 1),
        step: Number(cfg.step ?? 1) || 1,
        padDigits: Number(cfg.padDigits ?? 2),
        sortMode:
          cfg.sortMode === 'none' || cfg.sortMode === 'top_bottom'
            ? cfg.sortMode
            : 'left_right',
      });

      if (!res?.success) {
        throw new Error(res?.error || 'Échec de modification des attributs.');
      }

      const updatedEntities = mapApiItemsToSnapshots(res.items);
      return {
        output: {
          ...input,
          entities: updatedEntities.length > 0 ? updatedEntities : input.entities,
          summaryRows: updatedEntities.length > 0 ? updatedEntities : input.summaryRows,
          count: Number(res.updatedAttributes ?? updatedEntities.length),
        },
        branchTaken: 'out',
        message: `${res.updatedBlocks ?? 0} bloc(s) · ${res.updatedAttributes ?? 0} attribut(s) mis à jour.`,
        processedCount: Number(res.updatedAttributes ?? 0),
      };
    }

    case 'logic_foreach': {
      const groups = buildLoopGroups(input, cfg);
      return {
        output: input,
        branchTaken: 'out',
        message: `${groups.length} groupe(s) identifié(s) pour l’itération (${cfg.iterateBy === 'block' ? 'par bloc' : 'par calque'}).`,
        processedCount: groups.length,
      };
    }

    case 'output_cad_table': {
      const rawRows =
        input.summaryRows.length > 0
          ? input.summaryRows
          : input.blocks.length > 0
            ? input.blocks
            : input.layers.length > 0
              ? input.layers
              : input.entities;

      const normalizedRows = rawRows.slice(0, 500).map((r: any, idx: number) => ({
        name: String(
          r?.name ?? r?.blockName ?? (r?.handle ? `${r?.entityType || 'Entité'} (${r.handle})` : r?.layer) ?? `Ligne ${idx + 1}`
        ),
        count: String(
          r?.count ?? r?.total ?? r?.entityType ?? r?.totalLength ?? '1'
        ),
        type: String(
          r?.type ?? r?.layer ?? r?.color ?? 'Entité'
        ),
      }));

      const title = interpolateWorkflowVars(
        String(cfg.title || 'Synthèse Workflow KJL'),
        input,
        activeFile
      );

      if (dryRun) {
        return {
          output: input,
          branchTaken: 'out',
          message: `[Simulation] Insérerait un Tableau AutoCAD « ${title} » (${normalizedRows.length} ligne(s)).`,
          processedCount: normalizedRows.length,
        };
      }

      if (normalizedRows.length === 0) {
        return {
          output: input,
          branchTaken: 'out',
          message: 'Aucune donnée à insérer dans le Tableau AutoCAD.',
          processedCount: 0,
        };
      }

      const res = await CADService.createCADTable(normalizedRows, {
        title,
        headerName: String(cfg.headerName || 'Élément / Calque'),
        headerCount: String(cfg.headerCount || 'Valeur / Qté'),
        headerType: String(cfg.headerType || 'Détail / Type'),
      });
      if (res && res.success === false) {
        throw new Error(res.error || 'Création du tableau AutoCAD impossible.');
      }

      return {
        output: input,
        branchTaken: 'out',
        message: `Tableau AutoCAD « ${title} » inséré (${normalizedRows.length} ligne(s)).`,
        processedCount: normalizedRows.length,
      };
    }

    case 'output_zoom_entities': {
      const handle = input.handles[0];
      if (dryRun) {
        return {
          output: input,
          branchTaken: 'out',
          message: `[Simulation] Cadrerait AutoCAD sur le handle ${handle || '(premier objet)'}.`,
          processedCount: handle ? 1 : 0,
        };
      }
      if (!handle) {
        return {
          output: input,
          branchTaken: 'out',
          message: 'Aucun handle disponible pour le zoom.',
          processedCount: 0,
        };
      }
      await CADService.zoomEntity({
        handle,
        expectedDocument: activeFile || undefined,
        bringToFront: cfg.bringToFront !== false,
      });
      return {
        output: input,
        branchTaken: 'out',
        message: `Vue AutoCAD cadrée sur l’objet ${handle}.`,
        processedCount: 1,
      };
    }

    case 'output_export_excel': {
      const exportProfile = String(cfg.exportProfile || 'auto').trim().toLowerCase();
      const wantsCoordinates = exportProfile === 'coordinates' || /coord/i.test(String(cfg.filePrefix || ''));

      const sourceRows =
        wantsCoordinates && input.entities.length > 0
          ? input.entities
          : wantsCoordinates && input.handles.length > 0
            ? input.handles.map((h) => ({ handle: h }))
          : input.summaryRows.length > 0
            ? input.summaryRows
            : input.entities.length > 0
              ? input.entities
              : input.blocks.length > 0
                ? input.blocks
                : input.layers.length > 0
                  ? input.layers
                  : input.handles.map((h) => ({ Handle: h }));

      let rows: Array<Record<string, any>> = sourceRows;
      if (wantsCoordinates) {
        const asNum = (v: unknown) => {
          const n = Number(v);
          return Number.isFinite(n) ? n : undefined;
        };
        const pick = (obj: any, keys: string[]) => {
          for (const k of keys) {
            if (obj && obj[k] !== undefined && obj[k] !== null && obj[k] !== '') return obj[k];
          }
          return undefined;
        };

        let coordIndex = new Map<string, { x?: number; y?: number; z?: number; name?: string; layer?: string }>();
        if (!dryRun) {
          try {
            const pts = await CADService.getBlockInsertionPoints({ includeXrefs: false });
            const list = Array.isArray(pts) ? pts : (Array.isArray((pts as any)?.items) ? (pts as any).items : []);
            for (const p of list as any[]) {
              const handle = String(p?.handle || p?.Handle || '').trim().toUpperCase();
              if (!handle) continue;
              coordIndex.set(handle, {
                x: asNum(p?.x ?? p?.X ?? p?.position?.x),
                y: asNum(p?.y ?? p?.Y ?? p?.position?.y),
                z: asNum(p?.z ?? p?.Z ?? p?.position?.z),
                name: String(p?.name || p?.blockName || p?.BlockName || ''),
                layer: String(p?.layer || p?.Layer || ''),
              });
            }
          } catch {
            // keep best-effort export without coordinates enrichment
          }
        }

        rows = sourceRows.map((r: any, idx: number) => {
          const handle = String(pick(r, ['handle', 'Handle', 'HANDLE', 'id']) || '').trim();
          const key = handle.toUpperCase();
          const fromIdx = coordIndex.get(key);
          const x = asNum(pick(r, ['x', 'X', 'posX', 'positionX', 'east', 'Easting']));
          const y = asNum(pick(r, ['y', 'Y', 'posY', 'positionY', 'north', 'Northing']));
          const z = asNum(pick(r, ['z', 'Z', 'posZ', 'positionZ', 'elevation', 'Elevation']));
          return {
            Index: idx + 1,
            Handle: handle || '',
            Type: String(pick(r, ['entityType', 'type', 'Type']) || (fromIdx ? 'BlockReference' : '')),
            Bloc: String(pick(r, ['blockName', 'name', 'Bloc', 'Name']) || fromIdx?.name || ''),
            Calque: String(pick(r, ['layer', 'Layer', 'Calque']) || fromIdx?.layer || ''),
            X: x ?? fromIdx?.x ?? '',
            Y: y ?? fromIdx?.y ?? '',
            Z: z ?? fromIdx?.z ?? '',
          };
        });

        if (rows.length === 0 && input.handles.length > 0) {
          rows = input.handles.map((h, idx) => {
            const info = coordIndex.get(h.toUpperCase());
            return { Index: idx + 1, Handle: h, Type: info ? 'BlockReference' : '', Bloc: info?.name || '', Calque: info?.layer || '', X: info?.x ?? '', Y: info?.y ?? '', Z: info?.z ?? '' };
          });
        }
      }

      if (dryRun) {
        return {
          output: input,
          branchTaken: 'out',
          message: `[Simulation] Exporterait ${rows.length} ligne(s) vers ${cfg.format === 'csv' ? 'CSV' : 'Excel (.xlsx)'}${wantsCoordinates ? ' (coordonnées)' : ''}.`,
          processedCount: rows.length,
        };
      }

      if (rows.length === 0) {
        return {
          output: input,
          branchTaken: 'out',
          message: 'Aucune donnée à exporter.',
          processedCount: 0,
        };
      }

      const prefixRaw = interpolateWorkflowVars(
        String(cfg.filePrefix || (wantsCoordinates ? 'KJL_Coordonnees_Export' : 'KJL_Workflow_Export')),
        input,
        activeFile
      );
      const prefix = prefixRaw.replace(/[^\w\-]+/g, '_');
      const ws = XLSX.utils.json_to_sheet(rows);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, wantsCoordinates ? 'Coordonnees' : 'Workflow_CAD');
      const ext = cfg.format === 'csv' ? 'csv' : 'xlsx';
      XLSX.writeFile(wb, `${prefix}_${new Date().toISOString().slice(0, 10)}.${ext}`, {
        bookType: ext,
      });

      return {
        output: input,
        branchTaken: 'out',
        message: `Fichier ${ext.toUpperCase()} téléchargé (${rows.length} ligne(s)${wantsCoordinates ? ', coordonnées' : ''}).`,
        processedCount: rows.length,
      };
    }

    case 'output_summary_report': {
      const title = interpolateWorkflowVars(
        String(cfg.title || 'Bilan Workflow'),
        input,
        activeFile
      );
      const count = input.count || input.summaryRows.length;
      return {
        output: input,
        branchTaken: 'out',
        message: `${title} — ${count} élément(s) consolidé(s).`,
        processedCount: count,
      };
    }

    default:
      return {
        output: input,
        branchTaken: 'out',
        message: 'Étape ignorée (type inconnu).',
        processedCount: 0,
      };
  }
}

export async function runWorkflowPipeline(
  workflow: WorkflowDefinition,
  callbacks: RunWorkflowCallbacks
): Promise<{ success: boolean; aborted: boolean }> {
  const nodeMap = new Map<string, WorkflowNode>(workflow.nodes.map((n) => [n.id, n]));
  const outgoing = new Map<string, WorkflowEdge[]>();
  const incoming = new Map<string, WorkflowEdge[]>();

  workflow.nodes.forEach((n) => {
    outgoing.set(n.id, []);
    incoming.set(n.id, []);
    callbacks.onNodeState(n.id, { nodeId: n.id, status: 'queued' });
  });

  workflow.edges.forEach((e) => {
    if (nodeMap.has(e.source) && nodeMap.has(e.target)) {
      outgoing.get(e.source)!.push(e);
      incoming.get(e.target)!.push(e);
      callbacks.onEdgeState(e.id, 'idle');
    }
  });

  // Topological sort (Kahn)
  const inDegree = new Map<string, number>();
  workflow.nodes.forEach((n) => inDegree.set(n.id, incoming.get(n.id)!.length));
  const queue: string[] = workflow.nodes
    .filter((n) => (inDegree.get(n.id) || 0) === 0)
    .sort((a, b) => a.x - b.x || a.y - b.y)
    .map((n) => n.id);

  const order: string[] = [];
  while (queue.length > 0) {
    const id = queue.shift()!;
    order.push(id);
    for (const edge of outgoing.get(id) || []) {
      const nextDeg = (inDegree.get(edge.target) || 1) - 1;
      inDegree.set(edge.target, nextDeg);
      if (nextDeg === 0) queue.push(edge.target);
    }
  }

  // Append any cycle leftovers safely
  workflow.nodes.forEach((n) => {
    if (!order.includes(n.id)) order.push(n.id);
  });

  const outputs = new Map<string, WorkflowPayload>();
  const edgeState = new Map<string, 'success' | 'skipped' | 'error'>();
  const loopHandledNodes = new Set<string>();
  let hasFatalError = false;
  let aborted = false;
  let logSeq = 0;
  const nextLogId = (prefix: string) => `${prefix}_${Date.now()}_${++logSeq}`;

  for (const nodeId of order) {
    if (loopHandledNodes.has(nodeId)) {
      continue;
    }

    if (callbacks.signal.aborted || hasFatalError) {
      aborted = callbacks.signal.aborted;
      callbacks.onNodeState(nodeId, { nodeId, status: 'skipped', message: 'Non exécuté' });
      for (const e of outgoing.get(nodeId) || []) {
        edgeState.set(e.id, 'skipped');
        callbacks.onEdgeState(e.id, 'skipped');
      }
      continue;
    }

    const node = nodeMap.get(nodeId)!;
    const inEdges = incoming.get(nodeId) || [];

    // Check if all incoming edges are skipped/error
    if (inEdges.length > 0) {
      const activeInEdges = inEdges.filter((e) => edgeState.get(e.id) === 'success');
      if (activeInEdges.length === 0) {
        callbacks.onNodeState(nodeId, {
          nodeId,
          status: 'skipped',
          message: 'Branche non empruntée',
        });
        for (const e of outgoing.get(nodeId) || []) {
          edgeState.set(e.id, 'skipped');
          callbacks.onEdgeState(e.id, 'skipped');
        }
        continue;
      }
    }

    if (node.disabled) {
      const passthrough = mergePayloads(
        inEdges
          .filter((e) => edgeState.get(e.id) === 'success')
          .map((e) => outputs.get(e.source) || emptyPayload())
      );
      outputs.set(nodeId, passthrough);
      callbacks.onNodeState(nodeId, {
        nodeId,
        status: 'skipped',
        message: 'Nœud désactivé (contourné)',
        output: passthrough,
      });
      for (const e of outgoing.get(nodeId) || []) {
        if (e.sourcePort === 'false') {
          edgeState.set(e.id, 'skipped');
          callbacks.onEdgeState(e.id, 'skipped');
        } else {
          edgeState.set(e.id, 'success');
          callbacks.onEdgeState(e.id, 'success');
        }
      }
      continue;
    }

    const inputPayload = mergePayloads(
      inEdges
        .filter((e) => edgeState.get(e.id) === 'success')
        .map((e) => outputs.get(e.source) || emptyPayload())
    );

    const startedAt = performance.now();
    callbacks.onNodeState(nodeId, {
      nodeId,
      status: node.type === 'logic_pause' && !callbacks.dryRun ? 'waiting_confirm' : 'running',
      startedAt,
    });

    for (const e of inEdges) {
      if (edgeState.get(e.id) === 'success') {
        callbacks.onEdgeState(e.id, 'active');
      }
    }

    // Subgraph For-Each Loop Orchestration
    if (node.type === 'logic_foreach') {
      const reachable = new Set<string>();
      const bfs: string[] = (outgoing.get(nodeId) || []).map((e) => e.target);
      while (bfs.length > 0) {
        const nextId = bfs.shift()!;
        if (nextId === nodeId || reachable.has(nextId)) continue;
        reachable.add(nextId);
        for (const e of outgoing.get(nextId) || []) {
          bfs.push(e.target);
        }
      }

      // Exclude convergence nodes that also receive an edge from outside {nodeId} U loopBody
      const loopBodyIds = new Set<string>(reachable);
      let changed = true;
      while (changed) {
        changed = false;
        for (const candId of Array.from(loopBodyIds)) {
          const candIn = incoming.get(candId) || [];
          const hasExternalIn = candIn.some(
            (e) => e.source !== nodeId && !loopBodyIds.has(e.source)
          );
          if (hasExternalIn) {
            loopBodyIds.delete(candId);
            changed = true;
          }
        }
      }

      const groups = buildLoopGroups(inputPayload, node.config || {});
      const loopDurationMs = Math.round(performance.now() - startedAt);
      outputs.set(nodeId, inputPayload);

      for (const e of inEdges) {
        if (edgeState.get(e.id) === 'success') {
          callbacks.onEdgeState(e.id, 'success');
        }
      }

      if (groups.length === 0) {
        callbacks.onNodeState(nodeId, {
          nodeId,
          status: 'success',
          startedAt,
          durationMs: loopDurationMs,
          processedCount: 0,
          message: 'Aucun groupe correspondant pour la boucle.',
          output: inputPayload,
        });
        callbacks.onLog({
          id: nextLogId(nodeId),
          timestamp: nowTimeLabel(),
          nodeId,
          nodeLabel: node.label,
          status: 'success',
          durationMs: loopDurationMs,
          count: 0,
          message: 'Boucle ignorée (0 groupe trouvé).',
          isDryRun: callbacks.dryRun,
        });
        for (const e of outgoing.get(nodeId) || []) {
          edgeState.set(e.id, 'skipped');
          callbacks.onEdgeState(e.id, 'skipped');
        }
        continue;
      }

      loopBodyIds.forEach((dId) => loopHandledNodes.add(dId));
      const subOrder = order.filter((id) => loopBodyIds.has(id));
      const subOutputsHistory = new Map<string, WorkflowPayload[]>();
      const subTotalProcessed = new Map<string, number>();
      const subRanAtLeastOnce = new Set<string>();
      const subLastSuccessEdge = new Set<string>();

      for (const e of outgoing.get(nodeId) || []) {
        edgeState.set(e.id, 'success');
        callbacks.onEdgeState(e.id, 'success');
      }

      let completedIterations = 0;
      for (let gIdx = 0; gIdx < groups.length; gIdx++) {
        if (callbacks.signal.aborted || hasFatalError) {
          aborted = callbacks.signal.aborted;
          break;
        }
        const grp = groups[gIdx];
        const iterPayload: WorkflowPayload = {
          ...grp.payload,
          meta: {
            ...grp.payload.meta,
            loopItem: grp.key,
            loopIndex: gIdx + 1,
            loopTotal: groups.length,
          },
        };
        outputs.set(nodeId, iterPayload);

        // Reset internal loop-body edge states for this iteration
        for (const subId of subOrder) {
          for (const e of outgoing.get(subId) || []) {
            edgeState.delete(e.id);
          }
        }

        for (const subId of subOrder) {
          if (callbacks.signal.aborted || hasFatalError) {
            aborted = callbacks.signal.aborted;
            break;
          }
          const subNode = nodeMap.get(subId)!;
          const subInEdges = incoming.get(subId) || [];
          const activeSubIn = subInEdges.filter((e) => edgeState.get(e.id) === 'success');
          if (subInEdges.length > 0 && activeSubIn.length === 0) {
            for (const e of outgoing.get(subId) || []) {
              edgeState.set(e.id, 'skipped');
              callbacks.onEdgeState(e.id, 'skipped');
            }
            if (!subRanAtLeastOnce.has(subId)) {
              callbacks.onNodeState(subId, {
                nodeId: subId,
                status: 'skipped',
                message: 'Branche non empruntée',
              });
            }
            continue;
          }

          const subInput = mergePayloads(
            activeSubIn.map((e) => outputs.get(e.source) || emptyPayload())
          );

          if (subNode.disabled) {
            outputs.set(subId, subInput);
            subRanAtLeastOnce.add(subId);
            if (!subOutputsHistory.has(subId)) subOutputsHistory.set(subId, []);
            subOutputsHistory.get(subId)!.push(subInput);
            callbacks.onNodeState(subId, {
              nodeId: subId,
              status: 'skipped',
              message: 'Nœud désactivé (contourné)',
              output: subInput,
            });
            for (const e of outgoing.get(subId) || []) {
              const st = e.sourcePort === 'false' ? 'skipped' : 'success';
              edgeState.set(e.id, st);
              if (st === 'success') subLastSuccessEdge.add(e.id);
              callbacks.onEdgeState(e.id, st);
            }
            continue;
          }

          const subStarted = performance.now();
          callbacks.onNodeState(subId, {
            nodeId: subId,
            status:
              subNode.type === 'logic_pause' && !callbacks.dryRun
                ? 'waiting_confirm'
                : 'running',
            startedAt: subStarted,
          });

          try {
            const subRes = await executeSingleNode(subNode, subInput, callbacks);
            const subDuration = Math.round(performance.now() - subStarted);
            outputs.set(subId, subRes.output);
            subRanAtLeastOnce.add(subId);
            if (!subOutputsHistory.has(subId)) subOutputsHistory.set(subId, []);
            subOutputsHistory.get(subId)!.push(subRes.output);
            const accumCount = (subTotalProcessed.get(subId) || 0) + subRes.processedCount;
            subTotalProcessed.set(subId, accumCount);

            callbacks.onNodeState(subId, {
              nodeId: subId,
              status: 'success',
              startedAt: subStarted,
              durationMs: subDuration,
              processedCount: accumCount,
              message: `[${gIdx + 1}/${groups.length} · ${grp.key}] ${subRes.message}`,
              output: subRes.output,
              branchTaken: subRes.branchTaken,
            });
            callbacks.onLog({
              id: nextLogId(`${subId}_${gIdx}`),
              timestamp: nowTimeLabel(),
              nodeId: subId,
              nodeLabel: `${subNode.label} [${grp.key}]`,
              status: 'success',
              durationMs: subDuration,
              count: subRes.processedCount,
              message: subRes.message,
              isDryRun: callbacks.dryRun,
            });
            for (const e of outgoing.get(subId) || []) {
              const okBranch =
                subNode.type === 'logic_condition'
                  ? e.sourcePort === subRes.branchTaken
                  : e.sourcePort === 'out';
              edgeState.set(e.id, okBranch ? 'success' : 'skipped');
              if (okBranch) subLastSuccessEdge.add(e.id);
              callbacks.onEdgeState(e.id, okBranch ? 'success' : 'skipped');
            }
          } catch (subErr: unknown) {
            const subDuration = Math.round(performance.now() - subStarted);
            const errMsg = subErr instanceof Error ? subErr.message : String(subErr);
            subRanAtLeastOnce.add(subId);
            callbacks.onNodeState(subId, {
              nodeId: subId,
              status: 'error',
              startedAt: subStarted,
              durationMs: subDuration,
              error: errMsg,
              message: errMsg,
            });
            callbacks.onLog({
              id: nextLogId(`${subId}_${gIdx}`),
              timestamp: nowTimeLabel(),
              nodeId: subId,
              nodeLabel: `${subNode.label} [${grp.key}]`,
              status: 'error',
              durationMs: subDuration,
              message: errMsg,
              isDryRun: callbacks.dryRun,
            });
            if (subNode.onError === 'continue') {
              outputs.set(subId, subInput);
              if (!subOutputsHistory.has(subId)) subOutputsHistory.set(subId, []);
              subOutputsHistory.get(subId)!.push(subInput);
              for (const e of outgoing.get(subId) || []) {
                edgeState.set(e.id, 'success');
                subLastSuccessEdge.add(e.id);
                callbacks.onEdgeState(e.id, 'success');
              }
            } else {
              hasFatalError = true;
              for (const e of outgoing.get(subId) || []) {
                edgeState.set(e.id, 'error');
                callbacks.onEdgeState(e.id, 'error');
              }
              break;
            }
          }
        }
        if (callbacks.signal.aborted || hasFatalError) {
          aborted = callbacks.signal.aborted;
          break;
        }
        completedIterations++;
      }

      // Restore merged outputs & post-loop edge states for any downstream convergence node
      for (const subId of subOrder) {
        const hist = subOutputsHistory.get(subId);
        if (hist && hist.length > 0) {
          outputs.set(subId, mergePayloads(hist));
        }
        if (!subRanAtLeastOnce.has(subId) && (aborted || hasFatalError)) {
          callbacks.onNodeState(subId, {
            nodeId: subId,
            status: 'skipped',
            message: 'Non exécuté',
          });
        }
        for (const e of outgoing.get(subId) || []) {
          if (!loopBodyIds.has(e.target) && subLastSuccessEdge.has(e.id)) {
            edgeState.set(e.id, 'success');
            callbacks.onEdgeState(e.id, 'success');
          }
        }
      }

      const totalLoopMs = Math.round(performance.now() - startedAt);
      const loopStatus = hasFatalError ? 'error' : aborted ? 'skipped' : 'success';
      const loopMsg = aborted
        ? `Boucle interrompue : ${completedIterations}/${groups.length} groupe(s) traité(s).`
        : `Boucle terminée : ${completedIterations}/${groups.length} groupe(s) traité(s).`;

      callbacks.onNodeState(nodeId, {
        nodeId,
        status: loopStatus,
        startedAt,
        durationMs: totalLoopMs,
        processedCount: completedIterations,
        message: loopMsg,
        output: inputPayload,
      });
      callbacks.onLog({
        id: nextLogId(`${nodeId}_summary`),
        timestamp: nowTimeLabel(),
        nodeId,
        nodeLabel: node.label,
        status: loopStatus,
        durationMs: totalLoopMs,
        count: completedIterations,
        message: loopMsg,
        isDryRun: callbacks.dryRun,
      });
      continue;
    }

    try {
      const res = await executeSingleNode(node, inputPayload, callbacks);
      const durationMs = Math.round(performance.now() - startedAt);
      outputs.set(nodeId, res.output);

      for (const e of inEdges) {
        if (edgeState.get(e.id) === 'success') {
          callbacks.onEdgeState(e.id, 'success');
        }
      }

      callbacks.onNodeState(nodeId, {
        nodeId,
        status: 'success',
        startedAt,
        durationMs,
        processedCount: res.processedCount,
        message: res.message,
        output: res.output,
        branchTaken: res.branchTaken,
      });

      callbacks.onLog({
        id: nextLogId(nodeId),
        timestamp: nowTimeLabel(),
        nodeId,
        nodeLabel: node.label,
        status: 'success',
        durationMs,
        count: res.processedCount,
        message: res.message,
        detail: res.detail,
        isDryRun: callbacks.dryRun,
      });

      for (const e of outgoing.get(nodeId) || []) {
        const matchesBranch =
          node.type === 'logic_condition'
            ? e.sourcePort === res.branchTaken
            : e.sourcePort === 'out';
        if (matchesBranch) {
          edgeState.set(e.id, 'success');
          callbacks.onEdgeState(e.id, 'success');
        } else {
          edgeState.set(e.id, 'skipped');
          callbacks.onEdgeState(e.id, 'skipped');
        }
      }
    } catch (err: unknown) {
      const durationMs = Math.round(performance.now() - startedAt);
      const errMsg = err instanceof Error ? err.message : String(err);

      for (const e of inEdges) {
        if (edgeState.get(e.id) === 'success') {
          callbacks.onEdgeState(e.id, 'error');
        }
      }

      callbacks.onNodeState(nodeId, {
        nodeId,
        status: 'error',
        startedAt,
        durationMs,
        error: errMsg,
        message: errMsg,
      });

      callbacks.onLog({
        id: nextLogId(nodeId),
        timestamp: nowTimeLabel(),
        nodeId,
        nodeLabel: node.label,
        status: 'error',
        durationMs,
        message: errMsg,
        isDryRun: callbacks.dryRun,
      });

      if (node.onError === 'continue') {
        outputs.set(nodeId, inputPayload);
        for (const e of outgoing.get(nodeId) || []) {
          edgeState.set(e.id, 'success');
          callbacks.onEdgeState(e.id, 'success');
        }
      } else {
        hasFatalError = true;
        for (const e of outgoing.get(nodeId) || []) {
          edgeState.set(e.id, 'error');
          callbacks.onEdgeState(e.id, 'error');
        }
      }
    }
  }

  return { success: !hasFatalError && !aborted, aborted };
}

export async function revertWorkflowChanges(records: WorkflowRevertRecord[]): Promise<number> {
  let restoredTotal = 0;
  for (let i = records.length - 1; i >= 0; i--) {
    const rec = records[i];

    // 1) Undo created entities (e.g. copy/mirror transform)
    const created = (rec.createdHandles || []).filter(Boolean);
    if (created.length > 0) {
      try {
        const del = await CADService.deleteHandles(created);
        restoredTotal += Number(del?.deletedCount ?? created.length);
      } catch {
        // continue; property restore may still be possible
      }
    }

    // 2) Restore previous properties
    // Group by original properties to minimize batch API calls
    const groups = new Map<
      string,
      {
        handles: string[];
        layer?: string;
        color?: string;
        linetype?: string;
        lineweight?: string;
      }
    >();
    for (const snap of rec.snapshots) {
      if (!snap.handle) continue;
      const key = `${snap.layer || ''}||${snap.color || ''}||${snap.linetype || ''}||${snap.lineweight || ''}`;
      if (!groups.has(key)) {
        groups.set(key, {
          handles: [],
          layer: snap.layer || undefined,
          color: snap.color || undefined,
          linetype: snap.linetype || undefined,
          lineweight: snap.lineweight || undefined,
        });
      }
      groups.get(key)!.handles.push(snap.handle);
    }

    for (const g of groups.values()) {
      try {
        const res = await CADService.batchProcessObjects({
          handles: g.handles,
          layer: g.layer,
          color: g.color,
          linetype: g.linetype,
          lineweight: g.lineweight,
        });
        restoredTotal += Number(res?.updatedCount ?? g.handles.length);
      } catch {
        // ignore group failure and continue
      }
    }
  }
  return restoredTotal;
}
