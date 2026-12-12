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

export interface RunWorkflowCallbacks {
  dryRun: boolean;
  activeFile?: string;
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

function nowTimeLabel(): string {
  return new Date().toLocaleTimeString('fr-FR', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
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
        return {
          output: { ...input, meta: { ...input.meta, queriedLayer: cfg.layer || '*' } },
          branchTaken: 'out',
          message: `[Simulation] Requête DWG prête (calque: ${cfg.layer || 'Tous'}, type: ${cfg.entityType || 'ALL'})`,
          processedCount: input.count,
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
        return {
          output: input,
          branchTaken: 'out',
          message: '[Simulation] Demanderait une sélection interactive dans AutoCAD.',
          processedCount: 0,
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
        return {
          output: input,
          branchTaken: 'out',
          message: `[Simulation] Scannerait tous les blocs du dessin${cfg.includeXrefs ? ' (XRefs incluses)' : ''}.`,
          processedCount: 0,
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
        return {
          output: input,
          branchTaken: 'out',
          message: '[Simulation] Chargerait la liste des calques AutoCAD.',
          processedCount: 0,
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
      const name = String(cfg.layerName || '').trim();
      if (!name) throw new Error('Nom de calque manquant.');
      if (dryRun) {
        return {
          output: input,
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
      if (dryRun) {
        return {
          output: input,
          branchTaken: 'out',
          message: `[Simulation] Modifierait ${handles.length} objet(s) → calque=${cfg.layer || 'inchangé'}, couleur=${cfg.color || 'inchangée'}.`,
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

      const ltScaleNum = Number.parseFloat(String(cfg.linetypeScale || '').replace(',', '.'));
      const res = await CADService.batchProcessObjects({
        handles,
        layer: String(cfg.layer || '').trim() || undefined,
        newLayerColor: String(cfg.newLayerColor || '').trim() || undefined,
        color: String(cfg.color || '').trim() || undefined,
        linetype: String(cfg.linetype || '').trim() || undefined,
        lineweight: String(cfg.lineweight || '').trim() || undefined,
        linetypeScale: Number.isFinite(ltScaleNum) && ltScaleNum > 0 ? ltScaleNum : undefined,
      });

      const processed = Number(res?.processed ?? handles.length);
      return {
        output: {
          ...input,
          summaryRows: Array.isArray(res?.results) ? res.results : input.summaryRows,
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
        return {
          output: input,
          branchTaken: 'out',
          message: '[Simulation] Exécuterait Audit + Overkill + Purge profonde sur le DWG actif.',
          processedCount: 0,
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
        const msg = dryRun
          ? '[Simulation] Analyserait / purgerait les blocs inutilisés.'
          : 'Aperçu des blocs purgeables effectué.';
        if (dryRun) {
          return { output: input, branchTaken: 'out', message: msg, processedCount: 0 };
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
      const rows =
        input.summaryRows.length > 0
          ? input.summaryRows
          : input.entities.length > 0
            ? input.entities
            : input.blocks.length > 0
              ? input.blocks
              : input.layers.length > 0
                ? input.layers
                : input.handles.map((h) => ({ Handle: h }));

      if (dryRun) {
        return {
          output: input,
          branchTaken: 'out',
          message: `[Simulation] Exporterait ${rows.length} ligne(s) vers ${cfg.format === 'csv' ? 'CSV' : 'Excel (.xlsx)'}.`,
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

      const prefix = String(cfg.filePrefix || 'KJL_Workflow_Export').replace(/[^\w\-]+/g, '_');
      const ws = XLSX.utils.json_to_sheet(rows);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Workflow_CAD');
      const ext = cfg.format === 'csv' ? 'csv' : 'xlsx';
      XLSX.writeFile(wb, `${prefix}_${new Date().toISOString().slice(0, 10)}.${ext}`, {
        bookType: ext,
      });

      return {
        output: input,
        branchTaken: 'out',
        message: `Fichier ${ext.toUpperCase()} téléchargé (${rows.length} ligne(s)).`,
        processedCount: rows.length,
      };
    }

    case 'output_summary_report': {
      const title = String(cfg.title || 'Bilan Workflow');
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
  let hasFatalError = false;
  let aborted = false;

  for (const nodeId of order) {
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
        id: `${nodeId}_${Date.now()}`,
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
        id: `${nodeId}_${Date.now()}`,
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
      const res = await CADService.batchProcessObjects({
        handles: g.handles,
        layer: g.layer,
        color: g.color,
        linetype: g.linetype,
        lineweight: g.lineweight,
      });
      restoredTotal += Number(res?.processed ?? g.handles.length);
    }
  }
  return restoredTotal;
}
