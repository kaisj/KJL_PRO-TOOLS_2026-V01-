import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PauseCircle } from 'lucide-react';
import { CADService } from '../../../bridge';
import { useToast } from '../../ToastContext';
import WorkflowGraphCanvas from './WorkflowGraphCanvas';
import { WorkflowHotspotsOverlay, WorkflowSpotlightTour } from './WorkflowHelpSystem';
import WorkflowInspector from './WorkflowInspector';
import { useHybridPromptOrchestrator } from './hooks/useHybridPromptOrchestrator';
import { useWorkflowEditor } from './hooks/useWorkflowEditor';
import { useWorkflowExecution } from './hooks/useWorkflowExecution';
import { downloadJsonBlob, useWorkflowLibrary } from './hooks/useWorkflowLibrary';
import { promptMappingRepository } from './prompt/PromptMappingRepository';
import { workflowRepository } from './repositories/WorkflowRepository';
import { WorkflowLogsDrawer } from './ui/WorkflowLogsDrawer';
import { WorkflowNodePalette } from './ui/WorkflowNodePalette';
import { WorkflowPromptBar } from './ui/WorkflowPromptBar';
import { WorkflowSaveAsModal } from './ui/WorkflowSaveAsModal';
import { WorkflowPreflightDialog } from './ui/WorkflowPreflightDialog';
import { WorkflowDxfEntityExplorer, type WorkflowDxfEntityConfig } from './ui/WorkflowDxfEntityExplorer';
import { WorkflowToolbar } from './ui/WorkflowToolbar';
import { HELP_TOUR_STEPS } from './workflowHelpData';
import { createWorkflowNode, WORKFLOW_TEMPLATES } from './workflowTemplates';
import type { WorkflowDxfEntityDefinition } from './workflowDxfEntities';
import { validateWorkflow, type WorkflowPreflightReport } from './workflowValidation';
import type { WorkflowDefinition } from './workflowTypes';

interface WorkflowStudioProps {
  activeFile?: string;
  isConnected?: boolean;
  isActive?: boolean;
}

const WorkflowStudio: React.FC<WorkflowStudioProps> = ({
  activeFile = '',
  isConnected = false,
  isActive = false,
}) => {
  const { addToast } = useToast();

  const [showPalette, setShowPalette] = useState(true);
  const [showLogsDrawer, setShowLogsDrawer] = useState(false);
  const [inspectHelpActive, setInspectHelpActive] = useState(false);
  const [tourActive, setTourActive] = useState(false);
  const [tourStep, setTourStep] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [preflightState, setPreflightState] = useState<{
    report: WorkflowPreflightReport;
    pendingRun: boolean;
  } | null>(null);
  const [isDxfExplorerOpen, setIsDxfExplorerOpen] = useState(false);
  const toggleFullscreen = useCallback(() => setIsFullscreen((prev) => !prev), []);

  const editor = useWorkflowEditor({
    initialWorkflow: WORKFLOW_TEMPLATES[0],
    isActive,
  });

  const workflowRef = useRef(editor.workflow);
  workflowRef.current = editor.workflow;
  const getCurrentWorkflow = useCallback(() => workflowRef.current, []);

  const onRunSuccessRef = useRef<() => void>(() => {});
  const libraryRef = useRef<{
    drawingLayers: ReturnType<typeof useWorkflowLibrary>['drawingLayers'];
    drawingBlocks: ReturnType<typeof useWorkflowLibrary>['drawingBlocks'];
  }>({ drawingLayers: [], drawingBlocks: [] });

  const getSimulationContext = useCallback(() => libraryRef.current, []);

  const execution = useWorkflowExecution({
    activeFile,
    isConnected,
    drawingLayers: libraryRef.current.drawingLayers,
    drawingBlocks: libraryRef.current.drawingBlocks,
    getSimulationContext,
    onOpenLogsDrawer: useCallback(() => setShowLogsDrawer(true), []),
    onRunSuccess: useCallback(() => onRunSuccessRef.current(), []),
    addToast,
  });

  const handleLoadWorkflow = useCallback(
    (def: WorkflowDefinition) => {
      editor.replaceWorkflowResetHistory(def);
      execution.resetExecutionState();
    },
    [editor.replaceWorkflowResetHistory, execution.resetExecutionState]
  );

  const handleInsertSnippet = useCallback(
    (snippet: WorkflowDefinition) => {
      let addedFirstId: string | null = null;
      let addedCount = 0;
      editor.commitChange(`Insérer « ${snippet.name} »`, (curr) => {
        const { updated, addedNodes } = workflowRepository.mergeSnippetIntoWorkflow(curr, snippet);
        addedCount = addedNodes.length;
        addedFirstId = addedNodes[0]?.id ?? null;
        return addedCount > 0 ? updated : curr;
      });
      if (addedCount > 0) {
        if (addedFirstId) editor.setSelectedNodeId(addedFirstId);
        addToast(
          `« ${snippet.name} » inséré dans le graphe (+${addedCount} étapes).`,
          'success'
        );
      }
    },
    [editor.commitChange, editor.setSelectedNodeId, addToast]
  );

  const library = useWorkflowLibrary({
    activeFile,
    isActive,
    getCurrentWorkflow,
    onLoadWorkflowReset: handleLoadWorkflow,
    onSyncSavedMeta: editor.syncSavedWorkflowMeta,
    onMergeSnippet: handleInsertSnippet,
    onTogglePinCurrent: editor.togglePinCurrentIfMatch,
    addToast,
  });

  libraryRef.current.drawingLayers = library.drawingLayers;
  libraryRef.current.drawingBlocks = library.drawingBlocks;

  const promptOrchestrator = useHybridPromptOrchestrator({
    activeFile,
    drawingLayers: library.drawingLayers,
    drawingBlocks: library.drawingBlocks,
    getCurrentWorkflow,
    onReplaceWorkflow: useCallback(
      (nextDef) => {
        editor.commitChange('Générer workflow (commande texte)', () => nextDef);
        editor.setSelectedNodeId(nextDef.nodes[0]?.id || null);
        editor.setSelectedEdgeId(null);
        execution.resetExecutionState();
      },
      [editor.commitChange, editor.setSelectedNodeId, editor.setSelectedEdgeId, execution.resetExecutionState]
    ),
    onInsertWorkflow: useCallback(
      (merged, insertedNodeId) => {
        editor.commitChange('Insérer workflow généré', () => merged);
        editor.setSelectedNodeId(insertedNodeId);
        editor.setSelectedEdgeId(null);
      },
      [editor.commitChange, editor.setSelectedNodeId, editor.setSelectedEdgeId]
    ),
    onEnableDryRun: useCallback(() => execution.setDryRun(true), [execution.setDryRun]),
    addToast,
  });

  onRunSuccessRef.current = promptOrchestrator.recordActiveRuleSuccess;

  const statsSummary = useMemo(
    () => execution.buildStatsSummary(editor.workflow.nodes.length),
    [execution, editor.workflow.nodes.length]
  );

  const buildPreflightReport = useCallback(
    () => validateWorkflow(editor.workflow, { includeLiveRiskWarnings: !execution.dryRun }),
    [editor.workflow, execution.dryRun]
  );

  const handleInspectWorkflow = useCallback(() => {
    setPreflightState({ report: buildPreflightReport(), pendingRun: false });
  }, [buildPreflightReport]);

  const handleRunWorkflow = useCallback(() => {
    if (!execution.dryRun && !isConnected) {
      addToast('AutoCAD est déconnecté. Connectez le bridge avant toute exécution réelle.', 'warning');
      return;
    }
    const report = buildPreflightReport();
    if (!report.canRun || report.warningCount > 0 || (!execution.dryRun && report.riskyNodeCount > 0)) {
      setPreflightState({ report, pendingRun: true });
      return;
    }
    void execution.runPipeline(editor.workflow);
  }, [
    execution.dryRun,
    execution.runPipeline,
    isConnected,
    buildPreflightReport,
    editor.workflow,
    addToast,
  ]);

  const handleConfirmPreflightRun = useCallback(() => {
    if (!preflightState?.pendingRun) return;
    if (!execution.dryRun && !isConnected) {
      setPreflightState(null);
      addToast('AutoCAD est déconnecté. Connectez le bridge avant toute exécution réelle.', 'warning');
      return;
    }
    const latestReport = buildPreflightReport();
    if (!latestReport.canRun) {
      setPreflightState({ report: latestReport, pendingRun: true });
      addToast('Le lancement reste bloqué : corrigez les erreurs signalées.', 'error');
      return;
    }
    setPreflightState(null);
    void execution.runPipeline(editor.workflow);
  }, [
    preflightState,
    execution.dryRun,
    execution.runPipeline,
    isConnected,
    buildPreflightReport,
    editor.workflow,
    addToast,
  ]);

  const handleInspectDxfEntity = useCallback(async (queryType: string) => {
    if (!isConnected) throw new Error('AutoCAD est déconnecté.');
    return CADService.queryBatchObjects({ entityType: queryType, maxResults: 200 });
  }, [isConnected]);

  const handleApplyDxfEntity = useCallback((
    entity: WorkflowDxfEntityDefinition,
    config: WorkflowDxfEntityConfig
  ) => {
    const selectedNode = editor.selectedNode;
    if (selectedNode?.type === 'source_query_entities') {
      editor.updateConfig(selectedNode.id, {
        entityType: entity.queryType,
        layer: config.layer,
        blockName: config.blockName,
        maxResults: config.maxResults,
      });
      addToast(`« ${selectedNode.label} » configuré sur ${entity.label}.`, 'success');
    } else if (selectedNode?.type === 'source_select_cad') {
      const filters = selectedNode.config?.filters || {};
      editor.updateConfig(selectedNode.id, {
        filters: {
          ...filters,
          entityTypes: [entity.queryType],
          layers: config.layer ? [config.layer] : [],
          maxResults: config.maxResults,
        },
      });
      addToast(`Filtre DXF ${entity.label} appliqué à « ${selectedNode.label} ».`, 'success');
    } else {
      const offset = (editor.workflow.nodes.length % 6) * 40;
      const sourceNode = createWorkflowNode('source_query_entities', 160 + offset, 140 + offset, {
        label: `Lire ${entity.label}`,
        config: {
          entityType: entity.queryType,
          layer: config.layer,
          blockName: config.blockName,
          maxResults: config.maxResults,
        },
      });
      editor.commitChange(`Ajouter source DXF « ${entity.label} »`, (current) => ({
        ...current,
        nodes: [...current.nodes, sourceNode],
        updatedAt: new Date().toISOString(),
      }));
      editor.setSelectedNodeId(sourceNode.id);
      addToast(`Source « ${entity.label} » ajoutée au canevas. Reliez-la au pipeline pour l’utiliser.`, 'success');
    }
    setIsDxfExplorerOpen(false);
  }, [editor.selectedNode, editor.workflow.nodes.length, editor.updateConfig, editor.commitChange, editor.setSelectedNodeId, addToast]);

  const handlePrepareTourStep = useCallback(
    (stepIdx: number) => {
      const step = HELP_TOUR_STEPS[stepIdx];
      if (!step) return;
      if (step.targetId === 'palette') setShowPalette(true);
      if (step.requiresInspector && !editor.selectedNodeId && editor.workflow.nodes[0]) {
        editor.setSelectedNodeId(editor.workflow.nodes[0].id);
      }
      if (step.requiresLogs) setShowLogsDrawer(true);
    },
    [editor.selectedNodeId, editor.setSelectedNodeId, editor.workflow.nodes]
  );

  useEffect(() => {
    if (!isFullscreen) return;
    if (!isActive) {
      setIsFullscreen(false);
      return;
    }
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape') return;
      if (inspectHelpActive || tourActive || library.saveAsModal || editor.selectedNodeIds.length > 1) return;
      ev.preventDefault();
      setIsFullscreen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isFullscreen, isActive, inspectHelpActive, tourActive, library.saveAsModal, editor.selectedNodeIds.length]);

  return (
    <div
      data-wf-fullscreen={isFullscreen ? 'true' : 'false'}
      className={
        isFullscreen
          ? 'fixed inset-0 z-[150] h-screen w-screen flex flex-col bg-slate-50 dark:bg-slate-950 overflow-hidden'
          : 'h-full w-full flex flex-col bg-slate-50 dark:bg-slate-950 overflow-hidden'
      }
    >
      <WorkflowToolbar
        workflow={editor.workflow}
        savedWorkflows={library.savedWorkflows}
        activeFile={activeFile}
        showPalette={showPalette}
        isFullscreen={isFullscreen}
        dryRun={execution.dryRun}
        isRunning={execution.isRunning}
        inspectHelpActive={inspectHelpActive}
        tourActive={tourActive}
        canUndo={editor.canUndo}
        canRedo={editor.canRedo}
        undoLabel={editor.undoLabel}
        redoLabel={editor.redoLabel}
        onUndo={editor.undo}
        onRedo={editor.redo}
        onTogglePalette={() => setShowPalette((p) => !p)}
        onRenameWorkflow={editor.renameWorkflow}
        onLoadWorkflow={handleLoadWorkflow}
        onNewBlankWorkflow={library.newBlankWorkflow}
        onInsertIntoCanvas={library.insertSavedIntoCanvas}
        onTogglePinSaved={library.togglePinSavedWorkflow}
        onDeleteSaved={library.deleteSavedWorkflow}
        onSaveCurrent={library.saveCurrentWorkflow}
        onOpenSaveAs={library.openSaveAsModal}
        onImportJson={library.importJson}
        onExportJson={library.exportJson}
        onSetDryRun={execution.setDryRun}
        onValidateWorkflow={handleInspectWorkflow}
        onOpenDxfExplorer={() => setIsDxfExplorerOpen(true)}
        onRunPipeline={handleRunWorkflow}
        onStopPipeline={execution.stopPipeline}
        onToggleInspectHelp={() => {
          setTourActive(false);
          setInspectHelpActive((p) => !p);
        }}
        onStartTour={() => {
          setInspectHelpActive(false);
          setTourStep(0);
          setTourActive(true);
        }}
        onToggleFullscreen={toggleFullscreen}
      />

      {execution.pendingPause && (
        <div className="shrink-0 bg-amber-50 dark:bg-amber-950/50 border-b border-amber-200 dark:border-amber-800 px-4 py-2.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <PauseCircle size={18} className="text-amber-600 dark:text-amber-400 shrink-0" />
            <div className="min-w-0">
              <p className="text-xs font-semibold text-amber-900 dark:text-amber-100">
                Validation requise : {execution.pendingPause.node.label}
              </p>
              <p className="text-[11px] text-amber-700 dark:text-amber-300 truncate">
                {execution.pendingPause.node.config.prompt} · {execution.pendingPause.input.count} élément(s) en attente
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => execution.resolvePendingPause(false)}
              className="px-3 py-1.5 rounded-lg border border-amber-300 dark:border-amber-700 text-xs font-medium text-amber-800 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/40"
            >
              Annuler
            </button>
            <button
              type="button"
              onClick={() => execution.resolvePendingPause(true)}
              className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold"
            >
              Continuer le pipeline
            </button>
          </div>
        </div>
      )}

      <WorkflowPromptBar
        promptText={promptOrchestrator.promptText}
        promptBarCollapsed={promptOrchestrator.promptBarCollapsed}
        promptAddValidation={promptOrchestrator.promptAddValidation}
        promptModeSimulation={promptOrchestrator.promptModeSimulation}
        livePreviewEnabled={promptOrchestrator.livePreviewEnabled}
        promptAutoAi={promptOrchestrator.promptAutoAi}
        autoDistill={promptOrchestrator.autoDistill}
        aiStatus={promptOrchestrator.aiStatus}
        isAiResolving={promptOrchestrator.isAiResolving}
        aiErrorMessage={promptOrchestrator.aiErrorMessage}
        promptPreview={promptOrchestrator.promptPreview}
        showPromptMapping={promptOrchestrator.showPromptMapping}
        promptMappings={promptOrchestrator.promptMappings}
        selectedUnknownSegment={promptOrchestrator.selectedUnknownSegment}
        drawingLayers={library.drawingLayers}
        drawingBlocks={library.drawingBlocks}
        onChangePromptText={promptOrchestrator.setPromptText}
        onToggleCollapsed={promptOrchestrator.toggleCollapsed}
        onChangeAddValidation={promptOrchestrator.setPromptAddValidation}
        onChangeModeSimulation={promptOrchestrator.setPromptModeSimulation}
        onToggleLivePreview={promptOrchestrator.toggleLivePreview}
        onToggleAutoAi={promptOrchestrator.toggleAutoAi}
        onToggleAutoDistill={promptOrchestrator.toggleAutoDistill}
        onPreviewPrompt={(forceAi) => void promptOrchestrator.previewPrompt(forceAi)}
        onApplyPrompt={(mode) => void promptOrchestrator.applyGeneratedWorkflow(mode)}
        onSelectExample={promptOrchestrator.selectExample}
        onToggleShowMapping={() => promptOrchestrator.setShowPromptMapping((v) => !v)}
        onDismissAiError={() => promptOrchestrator.setAiErrorMessage(null)}
        onDismissPreview={() => promptOrchestrator.setPromptPreview(null)}
        onDistillPreview={(preview) =>
          promptOrchestrator.distillPreviewOrWorkflow(preview.prompt, preview.workflow, {
            keywords: preview.aiMetadata?.distillationKeywords || preview.prompt,
            source: preview.sourceMode === 'hybrid_ai' ? 'distilled_ai' : 'workflow_macro',
            confidence: preview.confidence,
          })
        }
        onSelectNodeId={editor.setSelectedNodeId}
        onSelectUnknownSegment={promptOrchestrator.selectUnknownSegment}
        onClearUnknownSegment={() => promptOrchestrator.setSelectedUnknownSegment(null)}
        onAssignUnknownSegment={promptOrchestrator.assignUnknownSegment}
        onSaveCurrentAsMacro={() =>
          promptOrchestrator.distillPreviewOrWorkflow(
            promptOrchestrator.promptText.trim() || editor.workflow.name,
            editor.workflow,
            { source: 'workflow_macro', confidence: 0.95 }
          )
        }
        onAddEmptyRule={() =>
          promptOrchestrator.persistPromptMappings([
            ...promptOrchestrator.promptMappings,
            promptMappingRepository.createEmpty({ intent: 'filter', nodeType: 'logic_filter' }),
          ])
        }
        onUpdateRule={(idx, nextRule) => {
          const next = [...promptOrchestrator.promptMappings];
          next[idx] = nextRule;
          promptOrchestrator.persistPromptMappings(next);
        }}
        onDeleteRule={(ruleId) =>
          promptOrchestrator.persistPromptMappings(
            promptOrchestrator.promptMappings.filter((x) => x.id !== ruleId)
          )
        }
        onExportMappings={() => promptOrchestrator.exportMappings(downloadJsonBlob)}
        onImportMappings={promptOrchestrator.importMappings}
      />

      <div className="flex-1 flex min-h-0 overflow-hidden">
        {showPalette && (
          <WorkflowNodePalette
            isRefreshingContext={library.isRefreshingContext}
            onRefreshContext={() => void library.refreshLayersFromCad()}
            onAddNode={editor.addPaletteNode}
          />
        )}

        <div className="flex-1 flex flex-col min-w-0 min-h-0">
          <div className="flex-1 relative min-h-0">
            <WorkflowGraphCanvas
              workflowId={editor.workflow.id}
              nodes={editor.workflow.nodes}
              edges={editor.workflow.edges}
              routingMode={editor.workflow.routingMode || 'bezier'}
              selectedNodeId={editor.selectedNodeId}
              selectedNodeIds={editor.selectedNodeIds}
              selectedEdgeId={editor.selectedEdgeId}
              nodeStates={execution.nodeStates}
              edgeStates={execution.edgeStates}
              isRunning={execution.isRunning}
              onSelectNode={editor.setSelectedNodeId}
              onSelectNodes={editor.setSelectedNodeIds}
              onToggleSelectNode={editor.toggleSelectNode}
              onSelectEdge={editor.setSelectedEdgeId}
              onMoveNode={editor.moveNode}
              onMoveNodes={editor.moveNodes}
              onConnectEdge={editor.connectEdge}
              onDeleteEdge={editor.deleteEdge}
              onDeleteNode={editor.deleteNode}
              onDeleteNodes={editor.deleteNodes}
              onDuplicateNodes={editor.duplicateNodes}
              onToggleDisableNode={editor.toggleDisableNode}
              onToggleDisableNodes={editor.toggleDisableNodes}
              onAlignNodes={editor.alignNodes}
              onQuickAddAfterNode={editor.quickAddAfterNode}
              onAutoLayout={editor.autoLayout}
              onToggleRoutingMode={editor.toggleRoutingMode}
            />
          </div>

          <WorkflowLogsDrawer
            showLogsDrawer={showLogsDrawer}
            statsSummary={statsSummary}
            isConnected={isConnected}
            dryRun={execution.dryRun}
            revertRecords={execution.revertRecords}
            isReverting={execution.isReverting}
            runLogs={execution.runLogs}
            onToggleDrawer={() => setShowLogsDrawer((p) => !p)}
            onRevertChanges={() => void execution.revertChanges()}
          />
        </div>

        {editor.selectedNodeIds.length === 1 && editor.selectedNode && (
          <WorkflowInspector
            node={editor.selectedNode}
            execState={execution.nodeStates[editor.selectedNode.id]}
            drawingLayers={library.drawingLayers}
            drawingBlocks={library.drawingBlocks}
            linetypes={library.linetypes}
            isRefreshingContext={library.isRefreshingContext}
            onRefreshLayers={library.refreshLayersFromCad}
            onRefreshBlocks={library.refreshBlocksFromCad}
            onUpdateNode={editor.updateNode}
            onUpdateConfig={editor.updateConfig}
            onDeleteNode={editor.deleteNode}
            onQuickChainNext={editor.quickChainFromInspector}
            onClose={() => editor.setSelectedNodeId(null)}
          />
        )}
      </div>

      <WorkflowHotspotsOverlay
        active={inspectHelpActive}
        onClose={() => setInspectHelpActive(false)}
      />
      <WorkflowSpotlightTour
        active={tourActive}
        stepIndex={tourStep}
        onChangeStep={setTourStep}
        onClose={() => setTourActive(false)}
        onPrepareStep={handlePrepareTourStep}
      />

      {preflightState && (
        <WorkflowPreflightDialog
          report={preflightState.report}
          isDryRun={execution.dryRun}
          pendingRun={preflightState.pendingRun}
          onClose={() => setPreflightState(null)}
          onRun={handleConfirmPreflightRun}
          onSelectNode={(nodeId) => {
            editor.setSelectedNodeId(nodeId);
            setPreflightState(null);
          }}
        />
      )}

      {isDxfExplorerOpen && (
        <WorkflowDxfEntityExplorer
          isOpen
          isConnected={isConnected}
          activeFile={activeFile}
          selectedNodeLabel={
            editor.selectedNode?.type === 'source_query_entities' || editor.selectedNode?.type === 'source_select_cad'
              ? editor.selectedNode.label
              : undefined
          }
          initialConfig={
            editor.selectedNode?.type === 'source_query_entities'
              ? {
                  layer: String(editor.selectedNode.config?.layer || ''),
                  blockName: String(editor.selectedNode.config?.blockName || ''),
                  maxResults: Number(editor.selectedNode.config?.maxResults || 500),
                }
              : editor.selectedNode?.type === 'source_select_cad'
                ? {
                    layer: String(editor.selectedNode.config?.filters?.layers?.[0] || ''),
                    maxResults: Number(editor.selectedNode.config?.filters?.maxResults || 500),
                  }
                : undefined
          }
          onClose={() => setIsDxfExplorerOpen(false)}
          onApply={handleApplyDxfEntity}
          onInspect={handleInspectDxfEntity}
        />
      )}

      {library.saveAsModal && (
        <WorkflowSaveAsModal
          modalState={library.saveAsModal}
          onChange={library.setSaveAsModal}
          onClose={() => library.setSaveAsModal(null)}
          onConfirm={library.confirmSaveAs}
        />
      )}
    </div>
  );
};

export default WorkflowStudio;
