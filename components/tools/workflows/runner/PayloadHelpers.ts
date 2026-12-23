import { aciToRgbTuple } from '../../../../utils/blockHighlightColors';
import { matchesWildcard } from '../../../../utils/wildcardMatch';
import type { WorkflowEntitySnapshot, WorkflowPayload } from '../workflowTypes';
import type { WorkflowSimulationContext } from './types';

export class PayloadUtils {
  public static empty(): WorkflowPayload {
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

  public static merge(list: WorkflowPayload[]): WorkflowPayload {
    if (list.length === 0) return PayloadUtils.empty();
    if (list.length === 1) return list[0];

    const handleSet = new Set<string>();
    const entityMap = new Map<string, WorkflowEntitySnapshot>();
    const blockNameSet = new Set<string>();
    const blocks: Array<Record<string, unknown>> = [];
    const layers: Array<Record<string, unknown>> = [];
    const summaryRows: Array<Record<string, unknown>> = [];
    let cleanupReport: Record<string, unknown> | null = null;
    let mergedMeta: Record<string, unknown> = {};

    for (const item of list) {
      for (const h of item.handles) {
        if (h) handleSet.add(h);
      }
      for (const ent of item.entities) {
        if (ent.handle) {
          const key = ent.handle.toUpperCase();
          handleSet.add(ent.handle);
          const prev = entityMap.get(key);
          entityMap.set(key, prev ? { ...prev, ...ent, x: ent.x ?? prev.x, y: ent.y ?? prev.y, z: ent.z ?? prev.z, blockName: ent.blockName ?? prev.blockName } : ent);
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

  public static processedCountSafe(res: unknown): number {
    const record =
      res && typeof res === 'object' ? (res as Record<string, unknown>) : {};
    const n = Number(record.count ?? record.processed ?? 0);
    return Number.isFinite(n) ? n : 0;
  }

  public static resolveError(res: unknown, fallback: string): string {
    if (res && typeof res === 'object') {
      const err = (res as { error?: unknown }).error;
      if (typeof err === 'string' && err.trim()) return err;
    }
    return fallback;
  }

  public static parseListInput(raw: unknown): string[] {
    if (Array.isArray(raw)) {
      return raw.map((v) => String(v).trim()).filter(Boolean);
    }
    return String(raw ?? '')
      .split(/[\n,;]+/)
      .map((v) => v.trim())
      .filter(Boolean);
  }

  public static parseColorPayload(colorStr: string): {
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

  public static evaluateCondition(
    input: WorkflowPayload,
    config: Record<string, unknown>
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

  public static filterPayload(
    input: WorkflowPayload,
    config: Record<string, unknown>
  ): WorkflowPayload {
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
      if (Number.isFinite(minBlockCount) && minBlockCount > 0 && countVal < minBlockCount) {
        return false;
      }
      return true;
    });

    const handles =
      input.entities.length > 0
        ? filteredEntities.map((e) => e.handle).filter(Boolean)
        : input.handles;

    const blockNames =
      filteredBlocks.length > 0
        ? Array.from(
            new Set(filteredBlocks.map((b) => String(b.name || b.blockName || '')).filter(Boolean))
          )
        : input.blockNames.filter(
            (n) =>
              !blockPattern ||
              matchesWildcard(n, blockPattern, { multiPattern: true, allowOrKeyword: true })
          );

    const filteredSummaryRows =
      input.entities.length > 0
        ? filteredEntities
        : input.blocks.length > 0
          ? filteredBlocks
          : input.summaryRows.filter((row) => {
              const name = String(row.blockName || row.Bloc || row.name || row.Name || '');
              const layer = String(row.layer || row.Layer || row.Calque || '');
              const rowType = String(row.entityType || row.type || row.Type || '');
              const countVal = Number(row.count ?? row.Count ?? row.total ?? 1);
              if (
                blockPattern &&
                (!name || !matchesWildcard(name, blockPattern, { multiPattern: true, allowOrKeyword: true }))
              ) {
                return false;
              }
              if (
                layerPattern &&
                (!layer || !matchesWildcard(layer, layerPattern, { multiPattern: true, allowOrKeyword: true }))
              ) {
                return false;
              }
              if (entityType !== 'ALL' && rowType && !rowType.toUpperCase().includes(entityType)) {
                return false;
              }
              if (Number.isFinite(minBlockCount) && minBlockCount > 0 && countVal < minBlockCount) {
                return false;
              }
              return true;
            });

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
      summaryRows: filteredSummaryRows,
      count,
    };
  }

  public static interpolateVars(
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

  private static parseFiniteCoord(val: unknown): number | undefined {
    if (val === undefined || val === null || val === '') return undefined;
    const n = Number(val);
    return Number.isFinite(n) ? n : undefined;
  }

  public static extractPointCoords(raw: unknown): { x?: number; y?: number; z?: number } {
    if (!raw || typeof raw !== 'object') return {};
    const record = raw as Record<string, unknown>;
    const pt =
      record.position ??
      record.insertionPoint ??
      record.basePoint ??
      record.coords ??
      (record.point && typeof record.point === 'object' ? record.point : undefined);
    const arrPt = Array.isArray(pt) ? (pt as unknown[]) : undefined;
    const objPt =
      pt && !Array.isArray(pt) && typeof pt === 'object'
        ? (pt as Record<string, unknown>)
        : undefined;
    const x = PayloadUtils.parseFiniteCoord(
      record.x ?? record.X ?? record.posX ?? record.positionX ?? objPt?.x ?? objPt?.X ?? arrPt?.[0]
    );
    const y = PayloadUtils.parseFiniteCoord(
      record.y ?? record.Y ?? record.posY ?? record.positionY ?? objPt?.y ?? objPt?.Y ?? arrPt?.[1]
    );
    const z = PayloadUtils.parseFiniteCoord(
      record.z ?? record.Z ?? record.posZ ?? record.positionZ ?? objPt?.z ?? objPt?.Z ?? arrPt?.[2]
    );
    return { x, y, z };
  }

  public static mapApiItemsToSnapshots(rawItems: unknown): WorkflowEntitySnapshot[] {
    if (!Array.isArray(rawItems)) return [];
    return rawItems
      .map((e) => {
        const coords = PayloadUtils.extractPointCoords(e);
        const rec: Record<string, unknown> =
          e && typeof e === 'object' ? (e as Record<string, unknown>) : {};
        return {
          handle: String(rec.handle || ''),
          entityType: String(rec.entityType || ''),
          layer: String(rec.layer || ''),
          color: rec.color !== undefined ? String(rec.color) : 'ByLayer',
          linetype: rec.linetype ? String(rec.linetype) : 'ByLayer',
          lineweight: rec.lineweight ? String(rec.lineweight) : 'ByLayer',
          linetypeScale: typeof rec.linetypeScale === 'number' ? rec.linetypeScale : undefined,
          blockName: rec.blockName ? String(rec.blockName) : null,
          ...(coords.x !== undefined ? { x: coords.x } : {}),
          ...(coords.y !== undefined ? { y: coords.y } : {}),
          ...(coords.z !== undefined ? { z: coords.z } : {}),
        };
      })
      .filter((e) => Boolean(e.handle));
  }

  public static buildLoopGroups(
    input: WorkflowPayload,
    config: Record<string, unknown>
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
              ...PayloadUtils.empty(),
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
            ...PayloadUtils.empty(),
            layers: [layerRec],
            summaryRows: [layerRec],
            count: 1,
            meta: { ...input.meta, loopItem: key },
          });
        }
      }
    } else if (input.entities.length > 0) {
      for (const ent of input.entities) {
        const key = String(ent.blockName || '').trim();
        if (!key) continue;
        if (filterPattern && !matchesWildcard(key, filterPattern, opts)) continue;
        if (!groups.has(key)) {
          groups.set(key, {
            ...PayloadUtils.empty(),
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
                raw: b as Record<string, unknown>,
              }))
              .filter((x) => Boolean(x.name))
          : input.blockNames.map((name) => ({
              name,
              raw: { name } as Record<string, unknown>,
            }));

      for (const item of names) {
        if (filterPattern && !matchesWildcard(item.name, filterPattern, opts)) continue;
        if (!groups.has(item.name)) {
          groups.set(item.name, {
            ...PayloadUtils.empty(),
            blockNames: [item.name],
            blocks: [item.raw],
            summaryRows: [item.raw],
            count: Number(item.raw?.count ?? item.raw?.total ?? 1),
            meta: { ...input.meta, loopItem: item.name },
          });
        }
      }
    }

    return Array.from(groups.entries())
      .slice(0, maxIterations)
      .map(([key, payload]) => ({ key, payload }));
  }

  public static nowTimeLabel(): string {
    return new Date().toLocaleTimeString('fr-FR', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  }
}

export class SimulationDataFactory {
  public static buildLayers(
    simCtx?: WorkflowSimulationContext
  ): Array<Record<string, unknown>> {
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

  public static buildBlocks(
    simCtx?: WorkflowSimulationContext
  ): Array<Record<string, unknown>> {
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

  private static resolveEntityType(filterType: string, idx: number): string {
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

  public static buildEntities(
    cfg: Record<string, unknown>,
    simCtx?: WorkflowSimulationContext,
    handlePrefix = 'SIM'
  ): WorkflowEntitySnapshot[] {
    const layerFilter = String(cfg.layer || '').trim();
    const blockFilter = String(cfg.blockName || '').trim();
    const typeFilter = String(cfg.entityType || 'ALL').trim().toUpperCase();
    const maxResults = Math.max(1, Number(cfg.maxResults || 500));

    const simLayers = SimulationDataFactory.buildLayers(simCtx).map((l) => String(l.name));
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

    const simBlocks = SimulationDataFactory.buildBlocks(simCtx).map((b) => String(b.name));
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
        : SimulationDataFactory.resolveEntityType(typeFilter, i);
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
        x: Number((100 + i * 12.5).toFixed(3)),
        y: Number((200 + (i % 3) * 8.25).toFixed(3)),
        z: 0,
      });
    }
    return entities;
  }

  public static buildBlockInstances(
    blocks: Array<Record<string, unknown>>,
    simCtx?: WorkflowSimulationContext,
    handlePrefix = 'SIM_BLK'
  ): Array<Record<string, unknown>> {
    const simLayers = SimulationDataFactory.buildLayers(simCtx).map((l) => String(l.name));
    const result: Array<Record<string, unknown>> = [];
    let seq = 0;
    for (let bIdx = 0; bIdx < blocks.length; bIdx++) {
      const b = blocks[bIdx];
      const name = String(b?.name || b?.blockName || b?.Bloc || '').trim();
      if (!name) continue;
      const rawCount = Number(b?.count ?? b?.Count ?? b?.total ?? 2);
      const instanceCount = Math.max(1, Math.min(Number.isFinite(rawCount) ? rawCount : 2, 10));
      const blockType = String(b?.type || b?.Type || 'Static');
      const baseLayer = String(b?.layer || b?.Layer || b?.Calque || simLayers[bIdx % simLayers.length] || '0');
      for (let i = 0; i < instanceCount; i++) {
        seq += 1;
        result.push({
          handle: `${handlePrefix}_${1000 + seq}`,
          Handle: `${handlePrefix}_${1000 + seq}`,
          entityType: blockType.toLowerCase().includes('dyn') ? 'DynamicBlockReference' : 'BlockReference',
          blockName: name,
          Bloc: name,
          name,
          layer: baseLayer,
          Calque: baseLayer,
          type: blockType,
          x: Number((100 + bIdx * 25 + i * 6.5).toFixed(3)),
          y: Number((200 + bIdx * 15 + (i % 4) * 4.25).toFixed(3)),
          z: 0,
        });
      }
    }
    return result;
  }
}
