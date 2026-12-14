import { CADService } from '../../../../../bridge';
import type { ICadGateway } from '../../ports/ICadGateway';
import type { WorkflowEntitySnapshot, WorkflowNode, WorkflowPayload } from '../../workflowTypes';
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
      filters: cfg.filters as any,
      zone: cfg.zone as any,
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

export class ScanBlocksStrategy implements INodeStrategy {
  public readonly nodeType = 'source_scan_blocks' as const;

  constructor(private readonly cadGateway: ICadGateway = CADService) {}

  public async simulate(
    node: WorkflowNode,
    input: WorkflowPayload,
    callbacks: RunWorkflowCallbacks
  ): Promise<NodeExecutionResult> {
    const cfg = node.config || {};
    const blocks = SimulationDataFactory.buildBlocks(callbacks.simulationContext);
    const blockNames = Array.from(
      new Set(blocks.map((b) => String(b.name || '')).filter(Boolean))
    );
    const totalInstances = blocks.reduce((acc, b) => acc + Number(b.count ?? 1), 0);
    return {
      output: {
        ...PayloadUtils.empty(),
        blocks,
        blockNames,
        summaryRows: blocks,
        count: totalInstances || blockNames.length,
        meta: { ...input.meta, simulated: true, includeXrefs: Boolean(cfg.includeXrefs) },
      },
      branchTaken: 'out',
      message: `[Simulation] ${blockNames.length} définition(s) · ${totalInstances} occurrence(s) virtuelle(s)${cfg.includeXrefs ? ' (XRefs incluses)' : ''}.`,
      processedCount: totalInstances || blockNames.length,
    };
  }

  public async executeLive(node: WorkflowNode): Promise<NodeExecutionResult> {
    const cfg = node.config || {};
    const includeXrefs = Boolean(cfg.includeXrefs);
    const raw = await this.cadGateway.scanBlocks({ includeXrefs });
    const blocks = Array.isArray(raw) ? raw : Array.isArray(raw?.blocks) ? raw.blocks : [];
    const blockNames = Array.from(
      new Set(
        blocks.map((b: any) => String(b?.name || b?.blockName || '').trim()).filter(Boolean)
      )
    ) as string[];
    const totalInstances = blocks.reduce(
      (acc: number, b: any) => acc + Number(b?.count ?? b?.total ?? 1),
      0
    );

    return {
      output: {
        ...PayloadUtils.empty(),
        blocks,
        blockNames,
        summaryRows: blocks,
        count: totalInstances || blockNames.length,
        meta: { includeXrefs },
      },
      branchTaken: 'out',
      message: `${blockNames.length} définition(s) · ${totalInstances} occurrence(s) détectée(s).`,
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
    let takeoffRows: any[] = [];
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
    new SelectCadStrategy(cadGateway),
    new ScanBlocksStrategy(cadGateway),
    new FetchLayersStrategy(cadGateway),
    new ManualHandlesStrategy(),
  ];
}
