import { CADService } from '../../../../../bridge';
import type { ICadGateway } from '../../ports/ICadGateway';
import type { WorkflowNode, WorkflowNodeType, WorkflowPayload } from '../../workflowTypes';
import { PayloadUtils, SimulationDataFactory } from '../PayloadHelpers';
import type { INodeHandler, NodeExecutionResult, RunWorkflowCallbacks } from '../types';

export class ActionCadNodeHandler implements INodeHandler {
  public readonly supportedTypes: readonly WorkflowNodeType[] = [
    'action_create_layer',
    'action_batch_modify',
    'action_colorize_blocks',
    'action_highlight_blocks',
    'action_clear_highlights',
    'action_drawing_cleanup',
    'action_purge_blocks',
    'action_transform_handles',
    'action_replace_blocks',
  ];

  private readonly cadGateway: ICadGateway;

  constructor(cadGateway: ICadGateway = CADService) {
    this.cadGateway = cadGateway;
  }

  public async execute(
    node: WorkflowNode,
    input: WorkflowPayload,
    callbacks: RunWorkflowCallbacks
  ): Promise<NodeExecutionResult> {
    const cfg = node.config || {};
    switch (node.type) {
      case 'action_create_layer':
        return this.executeCreateLayer(cfg, input, callbacks);
      case 'action_batch_modify':
        return this.executeBatchModify(node, cfg, input, callbacks);
      case 'action_colorize_blocks':
        return this.executeColorizeBlocks(cfg, input, callbacks);
      case 'action_highlight_blocks':
        return this.executeHighlightBlocks(cfg, input, callbacks);
      case 'action_clear_highlights':
        return this.executeClearHighlights(input, callbacks);
      case 'action_drawing_cleanup':
        return this.executeDrawingCleanup(cfg, input, callbacks);
      case 'action_purge_blocks':
        return this.executePurgeBlocks(cfg, input, callbacks);
      case 'action_transform_handles':
        return this.executeTransformHandles(node, cfg, input, callbacks);
      case 'action_replace_blocks':
        return this.executeReplaceBlocks(cfg, input, callbacks);
      default:
        throw new Error(`Action CAD non gérée : ${node.type}`);
    }
  }

  private async executeCreateLayer(
    cfg: Record<string, any>,
    input: WorkflowPayload,
    callbacks: RunWorkflowCallbacks
  ): Promise<NodeExecutionResult> {
    const name = PayloadUtils.interpolateVars(
      String(cfg.layerName || ''),
      input,
      callbacks.activeFile
    ).trim();
    if (!name) throw new Error('Nom de calque manquant.');

    if (callbacks.dryRun) {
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

  private async executeBatchModify(
    node: WorkflowNode,
    cfg: Record<string, any>,
    input: WorkflowPayload,
    callbacks: RunWorkflowCallbacks
  ): Promise<NodeExecutionResult> {
    const handles = input.handles;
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

    if (callbacks.dryRun) {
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
    const mergedEntities =
      apiResults.length > 0 ? PayloadUtils.mapApiItemsToSnapshots(apiResults) : updatedSnapshots;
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

  private async executeColorizeBlocks(
    cfg: Record<string, any>,
    input: WorkflowPayload,
    callbacks: RunWorkflowCallbacks
  ): Promise<NodeExecutionResult> {
    const explicitNames = PayloadUtils.parseListInput(cfg.blockNamesText);
    const names = explicitNames.length > 0 ? explicitNames : input.blockNames;
    const colorPayload = PayloadUtils.parseColorPayload(String(cfg.color || '30'));
    if (callbacks.dryRun) {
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

  private async executeHighlightBlocks(
    cfg: Record<string, any>,
    input: WorkflowPayload,
    callbacks: RunWorkflowCallbacks
  ): Promise<NodeExecutionResult> {
    const explicitNames = PayloadUtils.parseListInput(cfg.blockNamesText);
    const names = explicitNames.length > 0 ? explicitNames : input.blockNames;
    if (callbacks.dryRun) {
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
      processedCount: Number(res?.highlightedCount ?? names.length),
    };
  }

  private async executeClearHighlights(
    input: WorkflowPayload,
    callbacks: RunWorkflowCallbacks
  ): Promise<NodeExecutionResult> {
    if (callbacks.dryRun) {
      return {
        output: input,
        branchTaken: 'out',
        message: '[Simulation] Supprimerait les halos KJL_HIGHLIGHT.',
        processedCount: 0,
      };
    }
    const res = await this.cadGateway.clearBlockHighlights(callbacks.activeFile || undefined);
    return {
      output: input,
      branchTaken: 'out',
      message: `Halos supprimés (${res?.deletedCount ?? 0} entité(s)).`,
      processedCount: Number(res?.deletedCount ?? 0),
    };
  }

  private async executeDrawingCleanup(
    cfg: Record<string, any>,
    input: WorkflowPayload,
    callbacks: RunWorkflowCallbacks
  ): Promise<NodeExecutionResult> {
    if (callbacks.dryRun) {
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

  private async executePurgeBlocks(
    cfg: Record<string, any>,
    input: WorkflowPayload,
    callbacks: RunWorkflowCallbacks
  ): Promise<NodeExecutionResult> {
    if (callbacks.dryRun || cfg.previewOnly) {
      if (callbacks.dryRun) {
        return {
          output: { ...input, count: 2 },
          branchTaken: 'out',
          message: `[Simulation] ${cfg.previewOnly ? 'Listerait' : 'Purgerait'} ~2 définition(s) de blocs inutilisée(s).`,
          processedCount: 2,
        };
      }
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

  private async executeTransformHandles(
    node: WorkflowNode,
    cfg: Record<string, any>,
    input: WorkflowPayload,
    callbacks: RunWorkflowCallbacks
  ): Promise<NodeExecutionResult> {
    const mode = String(cfg.transformMode || 'copy').trim().toLowerCase();
    const allowed = new Set(['erase', 'move', 'copy', 'mirror']);
    const safeMode = (allowed.has(mode) ? mode : 'copy') as
      | 'erase'
      | 'move'
      | 'copy'
      | 'mirror';
    const handles = input.handles;

    if (callbacks.dryRun) {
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
      throw new Error(res?.error || 'Transformation AutoCAD impossible.');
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

  private async executeReplaceBlocks(
    cfg: Record<string, any>,
    input: WorkflowPayload,
    callbacks: RunWorkflowCallbacks
  ): Promise<NodeExecutionResult> {
    const explicitSources = PayloadUtils.parseListInput(cfg.sourceBlockNamesText);
    const sourceBlockNames = explicitSources.length > 0 ? explicitSources : input.blockNames;
    const targetBlockName = String(cfg.targetBlockName || '').trim();
    if (callbacks.dryRun) {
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
    if (!res?.success) throw new Error(res?.error || 'Échec du remplacement de blocs.');
    return {
      output: input,
      branchTaken: 'out',
      message: `${res.replacedCount ?? 0} occurrence(s) remplacée(s) par « ${targetBlockName} ».`,
      processedCount: Number(res.replacedCount ?? 0),
    };
  }
}
