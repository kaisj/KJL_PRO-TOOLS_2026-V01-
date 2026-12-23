import { CADService } from '../../../../../bridge';
import type { ICadGateway } from '../../ports/ICadGateway';
import type { WorkflowNode, WorkflowPayload } from '../../workflowTypes';
import type { INodeStrategy } from '../NodeHandlerDecorators';
import { PayloadUtils, SimulationDataFactory } from '../PayloadHelpers';
import type { NodeExecutionResult, RunWorkflowCallbacks } from '../types';

export class CreateLayerStrategy implements INodeStrategy {
  public readonly nodeType = 'action_create_layer' as const;

  constructor(private readonly cadGateway: ICadGateway = CADService) {}

  private resolveLayerName(
    node: WorkflowNode,
    input: WorkflowPayload,
    callbacks: RunWorkflowCallbacks
  ): string {
    const cfg = node.config || {};
    const name = PayloadUtils.interpolateVars(
      String(cfg.layerName || ''),
      input,
      callbacks.activeFile
    ).trim();
    if (!name) throw new Error('Nom de calque manquant.');
    return name;
  }

  public async simulate(
    node: WorkflowNode,
    input: WorkflowPayload,
    callbacks: RunWorkflowCallbacks
  ): Promise<NodeExecutionResult> {
    const cfg = node.config || {};
    const name = this.resolveLayerName(node, input, callbacks);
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

  public async executeLive(
    node: WorkflowNode,
    input: WorkflowPayload,
    callbacks: RunWorkflowCallbacks
  ): Promise<NodeExecutionResult> {
    const cfg = node.config || {};
    const name = this.resolveLayerName(node, input, callbacks);
    await this.cadGateway.applyLayers([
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
}

export class BatchModifyStrategy implements INodeStrategy {
  public readonly nodeType = 'action_batch_modify' as const;

  constructor(private readonly cadGateway: ICadGateway = CADService) {}

  private prepareParams(cfg: Record<string, unknown>, input: WorkflowPayload) {
    const targetLayer = String(cfg.layer || '').trim() || undefined;
    const targetColor = String(cfg.color || '').trim() || undefined;
    const targetLinetype = String(cfg.linetype || '').trim() || undefined;
    const targetLineweight = String(cfg.lineweight || '').trim() || undefined;
    const ltScaleNum = Number.parseFloat(String(cfg.linetypeScale || '').replace(',', '.'));
    const targetLtScale =
      Number.isFinite(ltScaleNum) && ltScaleNum > 0 ? ltScaleNum : undefined;

    const updatedSnapshots = input.entities.map((e) => ({
      ...e,
      layer: targetLayer || e.layer,
      color: targetColor || e.color,
      linetype: targetLinetype || e.linetype,
      lineweight: targetLineweight || e.lineweight,
      linetypeScale: targetLtScale ?? e.linetypeScale,
    }));

    return {
      targetLayer,
      targetColor,
      targetLinetype,
      targetLineweight,
      targetLtScale,
      updatedSnapshots,
    };
  }

  public async simulate(
    node: WorkflowNode,
    input: WorkflowPayload
  ): Promise<NodeExecutionResult> {
    const cfg = node.config || {};
    const { targetLayer, targetColor, updatedSnapshots } = this.prepareParams(cfg, input);
    return {
      output: {
        ...input,
        entities: updatedSnapshots,
        summaryRows: updatedSnapshots.length > 0 ? updatedSnapshots : input.summaryRows,
        count: input.handles.length,
      },
      branchTaken: 'out',
      message: `[Simulation] Modifierait ${input.handles.length} objet(s) → calque=${targetLayer || 'inchangé'}, couleur=${targetColor || 'inchangée'}.`,
      processedCount: input.handles.length,
    };
  }

  public async executeLive(
    node: WorkflowNode,
    input: WorkflowPayload,
    callbacks: RunWorkflowCallbacks
  ): Promise<NodeExecutionResult> {
    const cfg = node.config || {};
    const handles = input.handles;
    if (handles.length === 0) {
      return {
        output: input,
        branchTaken: 'out',
        message: 'Aucun handle reçu en entrée — aucune modification appliquée.',
        processedCount: 0,
      };
    }

    const {
      targetLayer,
      targetColor,
      targetLinetype,
      targetLineweight,
      targetLtScale,
      updatedSnapshots,
    } = this.prepareParams(cfg, input);

    if (input.entities.length > 0) {
      callbacks.onRevertRecord?.({
        nodeId: node.id,
        nodeLabel: node.label,
        snapshots: input.entities.map((e) => ({ ...e })),
      });
    }

    const res = await this.cadGateway.batchProcessObjects({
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
    const apiSnapshots = PayloadUtils.mapApiItemsToSnapshots(apiResults);
    const prevByHandle = new Map(
      input.entities.map((e) => [e.handle.toUpperCase(), e])
    );
    const mergedEntities =
      apiSnapshots.length > 0
        ? apiSnapshots.map((snap) => {
            const prev = prevByHandle.get(snap.handle.toUpperCase());
            return prev
              ? {
                  ...prev,
                  ...snap,
                  blockName: snap.blockName ?? prev.blockName,
                  x: snap.x ?? prev.x,
                  y: snap.y ?? prev.y,
                  z: snap.z ?? prev.z,
                }
              : snap;
          })
        : updatedSnapshots;
    return {
      output: {
        ...input,
        entities: mergedEntities,
        summaryRows: mergedEntities,
        count: processed,
      },
      branchTaken: 'out',
      message: `${processed} objet(s) modifié(s) dans AutoCAD.`,
      detail: res?.errorCount ? `${res.errorCount} erreur(s) partielle(s)` : undefined,
      processedCount: processed,
    };
  }
}

export class ColorizeBlocksStrategy implements INodeStrategy {
  public readonly nodeType = 'action_colorize_blocks' as const;

  constructor(private readonly cadGateway: ICadGateway = CADService) {}

  private resolveNames(cfg: Record<string, unknown>, input: WorkflowPayload): string[] {
    const explicitNames = PayloadUtils.parseListInput(cfg.blockNamesText);
    return explicitNames.length > 0 ? explicitNames : input.blockNames;
  }

  public async simulate(
    node: WorkflowNode,
    input: WorkflowPayload
  ): Promise<NodeExecutionResult> {
    const cfg = node.config || {};
    const names = this.resolveNames(cfg, input);
    return {
      output: input,
      branchTaken: 'out',
      message: `[Simulation] Coloriserait ${names.length || 'la sélection'} bloc(s) en ${cfg.color || '30'}.`,
      processedCount: names.length,
    };
  }

  public async executeLive(
    node: WorkflowNode,
    input: WorkflowPayload,
    callbacks: RunWorkflowCallbacks
  ): Promise<NodeExecutionResult> {
    const cfg = node.config || {};
    const names = this.resolveNames(cfg, input);
    if (names.length === 0) {
      throw new Error('Aucun nom de bloc fourni ou transmis en amont.');
    }
    const colorPayload = PayloadUtils.parseColorPayload(String(cfg.color || '30'));
    const res = await this.cadGateway.colorizeSelectedBlocks({
      ...colorPayload,
      names,
      expectedDocument: callbacks.activeFile || undefined,
    });
    return {
      output: input,
      branchTaken: 'out',
      message: `${res?.coloredCount ?? names.length} bloc(s) colorisé(s) (${cfg.color || '30'}).`,
      processedCount: Number(res?.coloredCount ?? names.length),
    };
  }
}

export class HighlightBlocksStrategy implements INodeStrategy {
  public readonly nodeType = 'action_highlight_blocks' as const;

  constructor(private readonly cadGateway: ICadGateway = CADService) {}

  private resolveNames(cfg: Record<string, unknown>, input: WorkflowPayload): string[] {
    const explicitNames = PayloadUtils.parseListInput(cfg.blockNamesText);
    return explicitNames.length > 0 ? explicitNames : input.blockNames;
  }

  public async simulate(
    node: WorkflowNode,
    input: WorkflowPayload
  ): Promise<NodeExecutionResult> {
    const names = this.resolveNames(node.config || {}, input);
    return {
      output: input,
      branchTaken: 'out',
      message: `[Simulation] Créerait un halo visuel autour de ${names.length} bloc(s).`,
      processedCount: names.length,
    };
  }

  public async executeLive(
    node: WorkflowNode,
    input: WorkflowPayload,
    callbacks: RunWorkflowCallbacks
  ): Promise<NodeExecutionResult> {
    const cfg = node.config || {};
    const names = this.resolveNames(cfg, input);
    if (names.length === 0) {
      throw new Error('Aucun bloc à mettre en surbrillance.');
    }
    const res = await this.cadGateway.highlightBlocks(names, {
      expectedDocument: callbacks.activeFile || undefined,
      paddingPercent: Number(cfg.paddingPercent ?? 18),
      transparency: Number(cfg.transparency ?? 65),
      fillHatch: cfg.fillHatch !== false,
    });
    return {
      output: input,
      branchTaken: 'out',
      message: `Surbrillance générée pour ${names.length} définition(s) de bloc.`,
      processedCount: Number(res?.framed ?? names.length),
    };
  }
}

export class ClearHighlightsStrategy implements INodeStrategy {
  public readonly nodeType = 'action_clear_highlights' as const;

  constructor(private readonly cadGateway: ICadGateway = CADService) {}

  public async simulate(
    _node: WorkflowNode,
    input: WorkflowPayload
  ): Promise<NodeExecutionResult> {
    return {
      output: input,
      branchTaken: 'out',
      message: '[Simulation] Supprimerait les halos KJL_HIGHLIGHT.',
      processedCount: 0,
    };
  }

  public async executeLive(
    _node: WorkflowNode,
    input: WorkflowPayload,
    callbacks: RunWorkflowCallbacks
  ): Promise<NodeExecutionResult> {
    const res = await this.cadGateway.clearBlockHighlights(callbacks.activeFile || undefined);
    return {
      output: input,
      branchTaken: 'out',
      message: `Halos supprimés (${res?.removed ?? 0} entité(s)).`,
      processedCount: Number(res?.removed ?? 0),
    };
  }
}

export class DrawingCleanupStrategy implements INodeStrategy {
  public readonly nodeType = 'action_drawing_cleanup' as const;

  constructor(private readonly cadGateway: ICadGateway = CADService) {}

  public async simulate(
    node: WorkflowNode,
    input: WorkflowPayload
  ): Promise<NodeExecutionResult> {
    const cfg = node.config || {};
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

  public async executeLive(
    node: WorkflowNode,
    input: WorkflowPayload
  ): Promise<NodeExecutionResult> {
    const cfg = node.config || {};
    const res = await this.cadGateway.runDrawingCleanup({
      audit: cfg.audit !== false,
      fixErrors: cfg.fixErrors !== false,
      overkill: cfg.overkill !== false,
      purge: cfg.purge !== false,
      purgeEmpty: cfg.purgeEmpty !== false,
      ignoreLayer: Boolean(cfg.ignoreLayer),
      ignoreColor: Boolean(cfg.ignoreColor),
      tolerance: Number(cfg.tolerance || 0.001),
    });
    if (!res?.success) throw new Error(PayloadUtils.resolveError(res, 'Échec du nettoyage DWG.'));
    const num = (value: unknown): number => {
      const n = Number(value);
      return Number.isFinite(n) ? n : 0;
    };
    const totalPurged = num(res.totalPurged ?? res.purged);
    const duplicatesRemoved = num(res.duplicatesRemoved);
    const linesMerged = num(res.linesMerged);
    const emptyRemoved = num(res.emptyRemoved);
    const verticesCleaned = num(res.verticesCleaned);
    const total =
      totalPurged + duplicatesRemoved + linesMerged + emptyRemoved + verticesCleaned;

    const reportRows = [
      { Metrique: 'Doublons supprimés', Valeur: duplicatesRemoved },
      { Metrique: 'Lignes fusionnées', Valeur: linesMerged },
      { Metrique: 'Objets vides supprimés', Valeur: emptyRemoved },
      { Metrique: 'Sommets nettoyés', Valeur: verticesCleaned },
      { Metrique: 'Éléments purgés', Valeur: totalPurged },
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
}

export class PurgeBlocksStrategy implements INodeStrategy {
  public readonly nodeType = 'action_purge_blocks' as const;

  constructor(private readonly cadGateway: ICadGateway = CADService) {}

  public async simulate(
    node: WorkflowNode,
    input: WorkflowPayload
  ): Promise<NodeExecutionResult> {
    const cfg = node.config || {};
    return {
      output: { ...input, count: 2 },
      branchTaken: 'out',
      message: `[Simulation] ${cfg.previewOnly ? 'Listerait' : 'Purgerait'} ~2 définition(s) de blocs inutilisée(s).`,
      processedCount: 2,
    };
  }

  public async executeLive(
    node: WorkflowNode,
    input: WorkflowPayload
  ): Promise<NodeExecutionResult> {
    const cfg = node.config || {};
    if (cfg.previewOnly) {
      const prev = await this.cadGateway.previewPurgeBlocks();
      const count = Array.isArray(prev?.blocks) ? prev.blocks.length : Number(prev?.count ?? 0);
      return {
        output: input,
        branchTaken: 'out',
        message: `${count} bloc(s) inutilisé(s) détecté(s) (mode aperçu).`,
        processedCount: count,
      };
    }

    const res = await this.cadGateway.purgeUnusedBlocks();
    const purgedCount = Number(
      res?.purgedCount ?? (Array.isArray(res?.purged) ? res.purged.length : 0)
    );
    return {
      output: input,
      branchTaken: 'out',
      message: `${purgedCount} bloc(s) inutilisé(s) purgé(s).`,
      processedCount: purgedCount,
    };
  }
}

export class TransformHandlesStrategy implements INodeStrategy {
  public readonly nodeType = 'action_transform_handles' as const;

  constructor(private readonly cadGateway: ICadGateway = CADService) {}

  private resolveMode(cfg: Record<string, unknown>): 'erase' | 'move' | 'copy' | 'mirror' {
    const mode = String(cfg.transformMode || 'copy').trim().toLowerCase();
    const allowed = new Set(['erase', 'move', 'copy', 'mirror']);
    return (allowed.has(mode) ? mode : 'copy') as 'erase' | 'move' | 'copy' | 'mirror';
  }

  public async simulate(
    node: WorkflowNode,
    input: WorkflowPayload,
    callbacks: RunWorkflowCallbacks
  ): Promise<NodeExecutionResult> {
    const cfg = node.config || {};
    const safeMode = this.resolveMode(cfg);
    const handles = input.handles;
    const labels: Record<string, string> = {
      erase: 'Effacer',
      move: 'Déplacer',
      copy: 'Copier',
      mirror: 'Miroir',
    };
    const simCount =
      safeMode === 'copy'
        ? handles.length * Math.max(1, Number(cfg.copyCount || 1))
        : handles.length;
    const simHandles =
      safeMode === 'copy'
        ? Array.from({ length: Math.max(1, simCount) }, (_, i) => `SIM_TR_${i + 1}`)
        : handles;
    const simEntities =
      safeMode === 'erase'
        ? []
        : (
            input.entities.length > 0
              ? input.entities
              : SimulationDataFactory.buildEntities(
                  { maxResults: Math.max(1, simCount) },
                  callbacks.simulationContext,
                  'SIM_TR'
                )
          )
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

  public async executeLive(
    node: WorkflowNode,
    input: WorkflowPayload,
    callbacks: RunWorkflowCallbacks
  ): Promise<NodeExecutionResult> {
    const cfg = node.config || {};
    const safeMode = this.resolveMode(cfg);
    const handles = input.handles;
    if (handles.length === 0) {
      throw new Error('Aucune entité à transformer (flux amont vide).');
    }

    const res = await this.cadGateway.transformHandles({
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
      throw new Error(PayloadUtils.resolveError(res, 'Transformation AutoCAD impossible.'));
    }

    const outEntities = PayloadUtils.mapApiItemsToSnapshots(res.items);
    const outHandles = Array.isArray(res.handles)
      ? res.handles.filter(Boolean)
      : outEntities.map((e) => e.handle);
    const createdHandles = Array.isArray(res.createdHandles)
      ? res.createdHandles.filter(Boolean)
      : [];
    const modifiedHandles = Array.isArray(res.modifiedHandles)
      ? res.modifiedHandles.filter(Boolean)
      : [];
    const deletedHandles = Array.isArray(res.deletedHandles)
      ? res.deletedHandles.filter(Boolean)
      : [];

    if (createdHandles.length > 0) {
      callbacks.onRevertRecord?.({
        nodeId: node.id,
        nodeLabel: node.label,
        snapshots: [],
        createdHandles,
      });
    }

    const nextPayload: WorkflowPayload =
      safeMode === 'erase'
        ? { ...input, handles: [], entities: [], blockNames: [], count: 0 }
        : {
            ...input,
            handles:
              outHandles.length > 0
                ? outHandles
                : safeMode === 'move'
                  ? modifiedHandles
                  : input.handles,
            entities: outEntities.length > 0 ? outEntities : input.entities,
            blockNames:
              outEntities.length > 0
                ? Array.from(
                    new Set(outEntities.map((e) => e.blockName).filter((b): b is string => Boolean(b)))
                  )
                : input.blockNames,
            count: (
              outHandles.length > 0
                ? outHandles
                : outEntities.length > 0
                  ? outEntities
                  : input.entities
            ).length,
            meta: { ...input.meta, lastTransform: safeMode },
          };

    const labels: Record<string, string> = {
      erase: 'Supprimés',
      move: 'Déplacés',
      copy: 'Copiés',
      mirror: 'Miroir',
    };
    const countOut =
      safeMode === 'erase'
        ? deletedHandles.length
        : safeMode === 'copy' || (safeMode === 'mirror' && !Boolean(cfg.eraseSource))
          ? createdHandles.length
          : modifiedHandles.length || PayloadUtils.processedCountSafe(res);

    return {
      output: nextPayload,
      branchTaken: 'out',
      message: `${labels[safeMode] || safeMode} : ${countOut} objet(s) (source: ${Number(res.processed ?? handles.length)}).`,
      processedCount: countOut,
    };
  }
}

export class ReplaceBlocksStrategy implements INodeStrategy {
  public readonly nodeType = 'action_replace_blocks' as const;

  constructor(private readonly cadGateway: ICadGateway = CADService) {}

  private resolveParams(cfg: Record<string, unknown>, input: WorkflowPayload) {
    const explicitSources = PayloadUtils.parseListInput(cfg.sourceBlockNamesText);
    const sourceBlockNames = explicitSources.length > 0 ? explicitSources : input.blockNames;
    const targetBlockName = String(cfg.targetBlockName || '').trim();
    return { sourceBlockNames, targetBlockName };
  }

  public async simulate(
    node: WorkflowNode,
    input: WorkflowPayload
  ): Promise<NodeExecutionResult> {
    const { sourceBlockNames, targetBlockName } = this.resolveParams(node.config || {}, input);
    return {
      output: input,
      branchTaken: 'out',
      message: `[Simulation] Remplacerait [${sourceBlockNames.join(', ') || 'amont'}] par « ${targetBlockName || '?'} ».`,
      processedCount: sourceBlockNames.length,
    };
  }

  public async executeLive(
    node: WorkflowNode,
    input: WorkflowPayload,
    callbacks: RunWorkflowCallbacks
  ): Promise<NodeExecutionResult> {
    const cfg = node.config || {};
    const { sourceBlockNames, targetBlockName } = this.resolveParams(cfg, input);
    if (sourceBlockNames.length === 0 || !targetBlockName) {
      throw new Error('Précisez les blocs source et le bloc cible.');
    }
    const res = await this.cadGateway.replaceBlocks({
      expectedDocument: callbacks.activeFile || undefined,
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
    if (!res?.success) throw new Error(PayloadUtils.resolveError(res, 'Échec du remplacement de blocs.'));
    return {
      output: input,
      branchTaken: 'out',
      message: `${Number(res.replacedCount ?? 0)} occurrence(s) remplacée(s) par « ${targetBlockName} ».`,
      processedCount: Number(res.replacedCount ?? 0),
    };
  }
}

export function createActionCadStrategies(cadGateway: ICadGateway = CADService): INodeStrategy[] {
  return [
    new CreateLayerStrategy(cadGateway),
    new BatchModifyStrategy(cadGateway),
    new ColorizeBlocksStrategy(cadGateway),
    new HighlightBlocksStrategy(cadGateway),
    new ClearHighlightsStrategy(cadGateway),
    new DrawingCleanupStrategy(cadGateway),
    new PurgeBlocksStrategy(cadGateway),
    new TransformHandlesStrategy(cadGateway),
    new ReplaceBlocksStrategy(cadGateway),
  ];
}
