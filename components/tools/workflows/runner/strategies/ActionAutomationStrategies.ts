import { CADService } from '../../../../../bridge';
import { matchesWildcard } from '../../../../../utils/wildcardMatch';
import type { ICadGateway } from '../../ports/ICadGateway';
import type {
  WorkflowEntitySnapshot,
  WorkflowNode,
  WorkflowPayload,
} from '../../workflowTypes';
import type { INodeStrategy } from '../NodeHandlerDecorators';
import { PayloadUtils, SimulationDataFactory } from '../PayloadHelpers';
import type { NodeExecutionResult, RunWorkflowCallbacks } from '../types';

export class CadCommandStrategy implements INodeStrategy {
  public readonly nodeType = 'action_cad_command' as const;

  constructor(private readonly cadGateway: ICadGateway = CADService) {}

  private parseCommandSpec(
    cfg: Record<string, unknown>,
    input: WorkflowPayload,
    activeFile?: string
  ) {
    const rawCommand = String(cfg.command || '').trim();
    const command = PayloadUtils.interpolateVars(rawCommand, input, activeFile);
    if (!command) {
      throw new Error('Précisez le nom de la commande AutoCAD à exécuter.');
    }

    const rawArgs = String(cfg.argsText ?? '').split(/\r?\n/);
    const args = rawArgs
      .flatMap((line) => {
        const interpolated = PayloadUtils.interpolateVars(line, input, activeFile);
        if (interpolated.includes(';') && !interpolated.includes('<') && !interpolated.includes('{{')) {
          return interpolated.split(';').map((part) => part.trim());
        }
        return [interpolated];
      })
      .map((line) => {
        const trimmed = line.trim();
        if (trimmed === '' || trimmed.toUpperCase() === '<ENTER>' || trimmed.toUpperCase() === '<VIDE>') {
          return '';
        }
        if (trimmed.toUpperCase() === '<SELECTION>') return '__KJL_SELECTION__';
        return line;
      })
      .filter(
        (line, idx, arr) =>
          !(line === '__KJL_SELECTION__') &&
          (line.length > 0 || (arr.length > 1 && idx < arr.length - 1))
      );

    const selectionMode: 'pickfirst' | 'none' = cfg.selectionMode === 'none' ? 'none' : 'pickfirst';
    const outputCaptureMode = (
      ['created', 'modified', 'merged', 'upstream'].includes(String(cfg.outputCaptureMode))
        ? String(cfg.outputCaptureMode)
        : 'created'
    ) as 'created' | 'modified' | 'merged' | 'upstream';

    return { command, args, selectionMode, outputCaptureMode };
  }

  public async simulate(
    node: WorkflowNode,
    input: WorkflowPayload,
    callbacks: RunWorkflowCallbacks
  ): Promise<NodeExecutionResult> {
    const cfg = node.config || {};
    const { command, args, selectionMode, outputCaptureMode } = this.parseCommandSpec(
      cfg,
      input,
      callbacks.activeFile
    );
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
        ? (
            input.entities.length > 0
              ? input.entities
              : SimulationDataFactory.buildEntities(
                  { maxResults: 3 },
                  callbacks.simulationContext,
                  'SIM_CMD'
                )
          ).map((e, idx) => ({
            ...e,
            handle: `SIM_NEW_${201 + idx}`,
            entityType: /EXPLODE/i.test(command) ? 'Polyline' : e.entityType || 'Line',
            blockName: /EXPLODE/i.test(command) ? null : e.blockName,
          }))
        : input.entities.length > 0
          ? input.entities
          : SimulationDataFactory.buildEntities(
              { maxResults: 3 },
              callbacks.simulationContext,
              'SIM_CMD'
            );

    const simHandles = simCaptured.map((e) => e.handle);
    const simBlockNames = Array.from(
      new Set(simCaptured.map((e) => e.blockName).filter((b): b is string => Boolean(b)))
    );
    return {
      output: {
        ...PayloadUtils.empty(),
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

  public async executeLive(
    node: WorkflowNode,
    input: WorkflowPayload,
    callbacks: RunWorkflowCallbacks
  ): Promise<NodeExecutionResult> {
    const cfg = node.config || {};
    const { command, args, selectionMode, outputCaptureMode } = this.parseCommandSpec(
      cfg,
      input,
      callbacks.activeFile
    );

    const res = await this.cadGateway.executeCadCommand({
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
      throw new Error(PayloadUtils.resolveError(res, `Échec de la commande ${command}.`));
    }

    if (outputCaptureMode === 'upstream') {
      return {
        output: input,
        branchTaken: 'out',
        message: `Commande ${command} exécutée (${res.createdCount ?? 0} créé(s), ${res.modifiedCount ?? 0} modifié(s)). Flux amont conservé.`,
        processedCount: input.count,
      };
    }

    const capturedEntities = PayloadUtils.mapApiItemsToSnapshots(res.items);
    const handles = capturedEntities.map((e) => e.handle);
    const blockNames = Array.from(
      new Set(capturedEntities.map((e) => e.blockName).filter((b): b is string => Boolean(b)))
    );

    return {
      output: {
        ...PayloadUtils.empty(),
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
}

export class CadScriptStrategy implements INodeStrategy {
  public readonly nodeType = 'action_cad_script' as const;

  constructor(private readonly cadGateway: ICadGateway = CADService) {}

  private parseScriptSpec(
    cfg: Record<string, unknown>,
    input: WorkflowPayload,
    activeFile?: string
  ) {
    const scriptLines = String(cfg.scriptText ?? '')
      .split(/\r?\n/)
      .map((line) => PayloadUtils.interpolateVars(line.trim(), input, activeFile))
      .filter(Boolean);

    if (scriptLines.length === 0) {
      throw new Error('Le script / macro AutoCAD est vide.');
    }

    const selectionMode: 'pickfirst' | 'none' = cfg.selectionMode === 'none' ? 'none' : 'pickfirst';
    const outputCaptureMode = (
      ['created', 'modified', 'merged', 'upstream'].includes(String(cfg.outputCaptureMode))
        ? String(cfg.outputCaptureMode)
        : 'merged'
    ) as 'created' | 'modified' | 'merged' | 'upstream';

    return { scriptLines, selectionMode, outputCaptureMode };
  }

  public async simulate(
    node: WorkflowNode,
    input: WorkflowPayload,
    callbacks: RunWorkflowCallbacks
  ): Promise<NodeExecutionResult> {
    const cfg = node.config || {};
    const { scriptLines, outputCaptureMode } = this.parseScriptSpec(
      cfg,
      input,
      callbacks.activeFile
    );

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
        : SimulationDataFactory.buildEntities(
            { maxResults: 3 },
            callbacks.simulationContext,
            'SIM_SCR'
          );

    return {
      output: {
        ...PayloadUtils.empty(),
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

  public async executeLive(
    node: WorkflowNode,
    input: WorkflowPayload,
    callbacks: RunWorkflowCallbacks
  ): Promise<NodeExecutionResult> {
    const cfg = node.config || {};
    const { scriptLines, selectionMode, outputCaptureMode } = this.parseScriptSpec(
      cfg,
      input,
      callbacks.activeFile
    );

    const res = await this.cadGateway.executeCadCommand({
      scriptLines,
      handles: selectionMode === 'pickfirst' ? input.handles : [],
      selectionMode,
      suppressDialogs: cfg.suppressDialogs !== false,
      bringToFront: Boolean(cfg.bringToFront),
      outputCaptureMode,
    });

    if (!res?.success) {
      throw new Error(PayloadUtils.resolveError(res, 'Échec de la macro AutoCAD.'));
    }

    if (outputCaptureMode === 'upstream') {
      return {
        output: input,
        branchTaken: 'out',
        message: `Script (${scriptLines.length} ligne(s)) exécuté dans AutoCAD.`,
        processedCount: scriptLines.length,
      };
    }

    const capturedEntities = PayloadUtils.mapApiItemsToSnapshots(res.items);
    const handles = capturedEntities.map((e) => e.handle);
    const blockNames = Array.from(
      new Set(capturedEntities.map((e) => e.blockName).filter((b): b is string => Boolean(b)))
    );

    return {
      output: {
        ...PayloadUtils.empty(),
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
}

export class DistributePolylineStrategy implements INodeStrategy {
  public readonly nodeType = 'action_distribute_polyline' as const;

  constructor(private readonly cadGateway: ICadGateway = CADService) {}

  private resolveParams(
    cfg: Record<string, unknown>,
    input: WorkflowPayload,
    activeFile?: string
  ) {
    const explicitHandle = String(cfg.polylineHandle || '').trim();
    const upstreamCurve = input.entities.find((e) =>
      /poly|line|arc|spline/i.test(e.entityType || '')
    )?.handle;
    const polylineHandle = explicitHandle || upstreamCurve || input.handles[0] || '';
    const blockName = String(cfg.blockName || 'PT').trim() || 'PT';
    const layer = PayloadUtils.interpolateVars(
      String(cfg.layer || 'KJL_CALEPINAGE'),
      input,
      activeFile
    );
    return { polylineHandle, blockName, layer };
  }

  public async simulate(
    node: WorkflowNode,
    input: WorkflowPayload,
    callbacks: RunWorkflowCallbacks
  ): Promise<NodeExecutionResult> {
    const cfg = node.config || {};
    const { polylineHandle, blockName, layer } = this.resolveParams(
      cfg,
      input,
      callbacks.activeFile
    );
    const simCount = cfg.mode === 'equal_division' ? Math.max(1, Number(cfg.count || 5)) : 5;
    const simEntities: WorkflowEntitySnapshot[] = Array.from(
      { length: Math.min(simCount, 10) },
      (_, idx) => ({
        handle: `SIM_DIST_${301 + idx}`,
        entityType: 'BlockReference',
        layer,
        blockName,
        x: Number((idx * Number(cfg.step || 5)).toFixed(3)),
        y: 0,
        z: 0,
      })
    );
    return {
      output: {
        ...PayloadUtils.empty(),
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

  public async executeLive(
    node: WorkflowNode,
    input: WorkflowPayload,
    callbacks: RunWorkflowCallbacks
  ): Promise<NodeExecutionResult> {
    const cfg = node.config || {};
    const { polylineHandle, blockName, layer } = this.resolveParams(
      cfg,
      input,
      callbacks.activeFile
    );

    if (!polylineHandle) {
      throw new Error(
        'Aucune polyligne source disponible (fournissez un handle ou reliez une requête polyligne).'
      );
    }

    const res = await this.cadGateway.distributeBlocksOnPolyline({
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
      throw new Error(PayloadUtils.resolveError(res, 'Échec du calepinage sur polyligne.'));
    }

    const createdHandles: string[] = Array.isArray(res?.handles) ? res.handles : [];
    const apiItems = Array.isArray(res?.items) ? PayloadUtils.mapApiItemsToSnapshots(res.items) : [];
    const rawPts: unknown[] = Array.isArray(res?.points)
      ? res.points
      : Array.isArray(res?.coords)
        ? res.coords
        : [];
    const createdEntities: WorkflowEntitySnapshot[] =
      apiItems.length > 0
        ? apiItems
        : createdHandles.map((h, idx) => {
            const ptCoords = PayloadUtils.extractPointCoords(rawPts[idx]);
            return {
              handle: String(h),
              entityType: 'BlockReference',
              layer,
              blockName,
              ...(ptCoords.x !== undefined ? { x: ptCoords.x } : {}),
              ...(ptCoords.y !== undefined ? { y: ptCoords.y } : {}),
              ...(ptCoords.z !== undefined ? { z: ptCoords.z } : {}),
            };
          });

    return {
      output: {
        ...PayloadUtils.empty(),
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
}

export class SyncTakeoffMLeadersStrategy implements INodeStrategy {
  public readonly nodeType = 'action_sync_takeoff_mleaders' as const;

  constructor(private readonly cadGateway: ICadGateway = CADService) {}

  private formatRows(rows: Array<Record<string, unknown>>) {
    return rows.map((r) => {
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
  }

  public async simulate(
    node: WorkflowNode,
    input: WorkflowPayload,
    callbacks: RunWorkflowCallbacks
  ): Promise<NodeExecutionResult> {
    const cfg = node.config || {};
    const unitScale = Number(cfg.unitScale || 1.0);
    const layerFilter = PayloadUtils.interpolateVars(
      String(cfg.layerName || '').trim(),
      input,
      callbacks.activeFile
    );
    const syncMLeaders = cfg.syncMLeaders !== false;

    const simRaw: Array<Record<string, unknown>> = SimulationDataFactory.buildLayers(
      callbacks.simulationContext
    ).map((r) => ({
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
    const simTableRows = this.formatRows(simFiltered);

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

  public async executeLive(
    node: WorkflowNode,
    input: WorkflowPayload,
    callbacks: RunWorkflowCallbacks
  ): Promise<NodeExecutionResult> {
    const cfg = node.config || {};
    const unitScale = Number(cfg.unitScale || 1.0);
    const layerFilter = PayloadUtils.interpolateVars(
      String(cfg.layerName || '').trim(),
      input,
      callbacks.activeFile
    );
    const syncMLeaders = cfg.syncMLeaders !== false;

    const takeoffRes = await this.cadGateway.getLayerTakeoff(unitScale);
    const rawLayers: Array<Record<string, unknown>> = Array.isArray(takeoffRes)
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
        const syncRes = await this.cadGateway.syncTakeoffMLeaders(
          layerFilter || undefined,
          unitScale
        );
        syncedCount = Number(syncRes?.updatedCount ?? syncRes?.updated ?? syncRes?.synced ?? 0);
      } catch {
        // MLeader sync is optional
      }
    }

    const tableRows = this.formatRows(filteredRows);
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
}

export class EditAttributesStrategy implements INodeStrategy {
  public readonly nodeType = 'action_edit_attributes' as const;

  constructor(private readonly cadGateway: ICadGateway = CADService) {}

  private resolveTargetHandles(input: WorkflowPayload): string[] {
    return input.entities.length > 0
      ? input.entities
          .filter((e) => !e.entityType || /block/i.test(e.entityType) || Boolean(e.blockName))
          .map((e) => e.handle)
      : input.handles;
  }

  public async simulate(
    node: WorkflowNode,
    input: WorkflowPayload
  ): Promise<NodeExecutionResult> {
    const cfg = node.config || {};
    const mode: 'set' | 'renumber' | 'prefix_suffix' =
      cfg.mode === 'set' || cfg.mode === 'prefix_suffix' ? cfg.mode : 'renumber';
    const attributeTag = String(cfg.attributeTag || '').trim();
    const targetHandles = this.resolveTargetHandles(input);

    return {
      output: input,
      branchTaken: 'out',
      message: `[Simulation] Éditerait les attributs (${mode}${attributeTag ? `, tag ${attributeTag}` : ''}) sur ${targetHandles.length} bloc(s).`,
      processedCount: targetHandles.length,
    };
  }

  public async executeLive(
    node: WorkflowNode,
    input: WorkflowPayload,
    callbacks: RunWorkflowCallbacks
  ): Promise<NodeExecutionResult> {
    const cfg = node.config || {};
    const mode: 'set' | 'renumber' | 'prefix_suffix' =
      cfg.mode === 'set' || cfg.mode === 'prefix_suffix' ? cfg.mode : 'renumber';
    const attributeTag = String(cfg.attributeTag || '').trim();
    const targetHandles = this.resolveTargetHandles(input);

    if (targetHandles.length === 0) {
      return {
        output: input,
        branchTaken: 'out',
        message: 'Aucun bloc transmis pour la modification d’attributs.',
        processedCount: 0,
      };
    }

    const res = await this.cadGateway.batchEditAttributes({
      handles: targetHandles,
      attributeTag: attributeTag || undefined,
      mode,
      value: PayloadUtils.interpolateVars(String(cfg.value || ''), input, callbacks.activeFile),
      prefix: PayloadUtils.interpolateVars(String(cfg.prefix || ''), input, callbacks.activeFile),
      suffix: PayloadUtils.interpolateVars(String(cfg.suffix || ''), input, callbacks.activeFile),
      startNumber: Number(cfg.startNumber ?? 1),
      step: Number(cfg.step ?? 1) || 1,
      padDigits: Number(cfg.padDigits ?? 2),
      sortMode:
        cfg.sortMode === 'none' || cfg.sortMode === 'top_bottom' ? cfg.sortMode : 'left_right',
    });

    if (!res?.success) {
      throw new Error(PayloadUtils.resolveError(res, 'Échec de modification des attributs.'));
    }

    const updatedEntities = PayloadUtils.mapApiItemsToSnapshots(res.items);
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
}

export function createActionAutomationStrategies(
  cadGateway: ICadGateway = CADService
): INodeStrategy[] {
  return [
    new CadCommandStrategy(cadGateway),
    new CadScriptStrategy(cadGateway),
    new DistributePolylineStrategy(cadGateway),
    new SyncTakeoffMLeadersStrategy(cadGateway),
    new EditAttributesStrategy(cadGateway),
  ];
}
