import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { GitBranch, PauseCircle, WifiOff, X } from 'lucide-react';
import { useToast } from '../../ToastContext';
import WorkflowGraphCanvas from './WorkflowGraphCanvas';
import { WorkflowHotspotsOverlay, WorkflowSpotlightTour } from './WorkflowHelpSystem';
import WorkflowInspector from './WorkflowInspector';
import { analyzeWorkflowHealth } from './editor/WorkflowHealthAnalyzer';
import { exportWorkflowToLisp } from './editor/WorkflowScriptExporter';
import {
  buildMacroWorkflowFromRows,
  type MacroRecordedRow,
} from './editor/MacroRecorderMapping';
import { useHybridPromptOrchestrator } from './hooks/useHybridPromptOrchestrator';
import { useWorkflowEditor } from './hooks/useWorkflowEditor';
import { useWorkflowExecution, workflowCanModifyDrawing } from './hooks/useWorkflowExecution';
import { downloadJsonBlob, useWorkflowLibrary } from './hooks/useWorkflowLibrary';
import { promptMappingRepository } from './prompt/PromptMappingRepository';
import { workflowRepository } from './repositories/WorkflowRepository';
import { WorkflowBatchModal } from './ui/WorkflowBatchModal';
import { WorkflowCommandPalette } from './ui/WorkflowCommandPalette';
import {
  WorkflowDxfExplorerModal,
  type DxfExplorerApplyPayload,
} from './ui/WorkflowDxfExplorerModal';
import { WorkflowLogsDrawer } from './ui/WorkflowLogsDrawer';
import { WorkflowMacroRecorderModal } from './ui/WorkflowMacroRecorderModal';
import { WorkflowNodePalette } from './ui/WorkflowNodePalette';
import { WorkflowPromptBar } from './ui/WorkflowPromptBar';
import { WorkflowSaveAsModal } from './ui/WorkflowSaveAsModal';
import { WorkflowStepDebuggerBar } from './ui/WorkflowStepDebuggerBar';
import { WorkflowToolbar } from './ui/WorkflowToolbar';
import { WorkflowVariablesPanel } from './ui/WorkflowVariablesPanel';
import { HELP_TOUR_STEPS } from './workflowHelpData';
import { WORKFLOW_TEMPLATES } from './workflowTemplates';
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
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [healthOpen, setHealthOpen] = useState(false);
  const [variablesOpen, setVariablesOpen] = useState(false);
  const [dxfExplorerOpen, setDxfExplorerOpen] = useState(false);
  const [dxfExplorerInitialEntity, setDxfExplorerInitialEntity] = useState<string | undefined>(undefined);
  const [batchModalOpen, setBatchModalOpen] = useState(false);
  const [macroRecorderOpen, setMacroRecorderOpen] = useState(false);
  const [offlineBannerDismissed, setOfflineBannerDismissed] = useState(false);
  const toggleFullscreen = useCallback(() => setIsFullscreen((prev) => !prev), []);

  const openDxfExplorer = useCallback((initialEntity?: string) => {
    setDxfExplorerInitialEntity(initialEntity);
    setDxfExplorerOpen(true);
  }, []);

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

  const getSimulationContext = useCallback(
    () => ({
      layers: libraryRef.current.drawingLayers,
      blocks: libraryRef.current.drawingBlocks,
    }),
    []
  );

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
      execution.clearBreakpoints();
    },
    [editor.replaceWorkflowResetHistory, execution.resetExecutionState, execution.clearBreakpoints]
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

  const handleGenerateMacro = useCallback(
    (
      rows: MacroRecordedRow[],
      options: { mode: 'replace' | 'insert'; addPause: boolean }
    ) => {
      const timeLabel = new Date().toLocaleTimeString('fr-FR', {
        hour: '2-digit',
        minute: '2-digit',
      });
      const snippet = buildMacroWorkflowFromRows(rows, {
        name: `Macro AutoCAD ${timeLabel}`,
        includePause: options.addPause,
      });
      if (snippet.nodes.length === 0) return;
      const current = workflowRef.current;
      if (options.mode === 'insert' && current.nodes.length > 0) {
        const { updated, addedNodes } = workflowRepository.mergeSnippetIntoWorkflow(current, snippet);
        editor.commitChange('Insérer macro enregistrée', () => updated);
        if (addedNodes[0]) editor.setSelectedNodeId(addedNodes[0].id);
        editor.setSelectedEdgeId(null);
        addToast(
          `Macro insérée (+${addedNodes.length} étape(s)). Complétez les arguments si besoin puis testez en Simulation.`,
          'success'
        );
      } else {
        editor.commitChange('Workflow généré depuis macro', () => snippet);
        if (snippet.nodes[0]) editor.setSelectedNodeId(snippet.nodes[0].id);
        editor.setSelectedEdgeId(null);
        execution.resetExecutionState();
        addToast(
          `Workflow généré depuis la macro enregistrée (${snippet.nodes.length} étape(s)). Testez-le en Simulation avant exécution réelle.`,
          'success'
        );
      }
      setMacroRecorderOpen(false);
    },
    [
      editor.commitChange,
      editor.setSelectedNodeId,
      editor.setSelectedEdgeId,
      execution.resetExecutionState,
      addToast,
    ]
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
    onSaveGeneratedWorkflow: library.saveGeneratedAsTemplate,
    onEnableDryRun: useCallback(() => execution.setDryRun(true), [execution.setDryRun]),
    addToast,
  });

  onRunSuccessRef.current = promptOrchestrator.recordActiveRuleSuccess;

  const statsSummary = useMemo(
    () => execution.buildStatsSummary(editor.workflow.nodes.length),
    [execution, editor.workflow.nodes.length]
  );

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

  const healthReport = useMemo(
    () => analyzeWorkflowHealth(editor.workflow),
    [editor.workflow]
  );

  const handleExportLisp = useCallback(() => {
    const code = exportWorkflowToLisp(editor.workflow);
    const blob = new Blob([code], { type: 'text/plain;charset=utf-8' });
    const safeName = (editor.workflow.name || 'workflow')
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '_');
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${safeName}.lsp`;
    a.click();
    URL.revokeObjectURL(url);
    addToast(`Script AutoLISP exporté (${safeName}.lsp).`, 'success');
  }, [editor.workflow, addToast]);

  const handleFocusPrompt = useCallback(() => {
    if (promptOrchestrator.promptBarCollapsed) {
      promptOrchestrator.toggleCollapsed();
    }
    window.requestAnimationFrame(() => {
      const ta = document.querySelector<HTMLTextAreaElement>(
        'textarea[placeholder*="chercher bloc"]'
      );
      ta?.focus();
    });
  }, [promptOrchestrator]);

  const handleApplyDxfToActiveNode = useCallback(
    (payload: DxfExplorerApplyPayload) => {
      const target = editor.selectedNode;
      if (!target) return;
      if (target.type === 'source_query_entities') {
        editor.updateConfig(target.id, {
          entityType: payload.entityType,
          ...(payload.layer ? { layer: payload.layer } : {}),
          ...(payload.entityType === 'BLOCK' ? { blockName: payload.pattern } : {}),
          maxResults: payload.maxResults,
        });
      } else if (target.type === 'source_search_cad') {
        editor.updateConfig(target.id, {
          searchTarget: payload.searchTarget,
          entityType: payload.entityType,
          query: payload.pattern,
          ...(payload.layer ? { layer: payload.layer } : {}),
          ...(payload.nativeColor ? { nativeColor: payload.nativeColor } : {}),
          maxResults: payload.maxResults,
        });
      } else if (target.type === 'source_select_cad') {
        const currentFilters = target.config?.filters || {};
        editor.updateConfig(target.id, {
          filters: {
            ...currentFilters,
            entityTypes: payload.entityType === 'ALL' ? ['ALL'] : [payload.entityType],
            ...(payload.layer ? { layers: [payload.layer] } : {}),
            maxResults: payload.maxResults,
          },
        });
      } else if (target.type === 'logic_filter') {
        editor.updateConfig(target.id, {
          entityType: payload.entityType,
          ...(payload.layer ? { layerPattern: payload.layer } : {}),
          ...(payload.entityType === 'BLOCK' && payload.pattern
            ? { blockPattern: payload.pattern }
            : {}),
        });
      }
      addToast(`Configuration DXF « ${payload.label} » appliquée à « ${target.label} ».`, 'success');
    },
    [editor.selectedNode, editor.updateConfig, addToast]
  );

  const handleCreateNodeFromDxf = useCallback(
    (
      type: 'source_query_entities' | 'source_search_cad',
      payload: DxfExplorerApplyPayload
    ) => {
      if (type === 'source_query_entities') {
        editor.addPaletteNode(type, {
          label: `Lire : ${payload.label}`,
          configPatch: {
            entityType: payload.entityType,
            layer: payload.layer,
            blockName: payload.entityType === 'BLOCK' ? payload.pattern : '',
            maxResults: payload.maxResults,
          },
        });
      } else {
        editor.addPaletteNode(type, {
          label: `Chercher : ${payload.label}`,
          configPatch: {
            searchTarget: payload.searchTarget,
            entityType: payload.entityType,
            query: payload.pattern,
            layer: payload.layer,
            nativeColor: payload.nativeColor,
            maxResults: payload.maxResults,
          },
        });
      }
      addToast(`Nœud créé pour « ${payload.label} ».`, 'success');
    },
    [editor.addPaletteNode, addToast]
  );

  const handleTestDxfPrompt = useCallback(
    (prompt: string) => {
      if (promptOrchestrator.promptBarCollapsed) {
        promptOrchestrator.toggleCollapsed();
      }
      promptOrchestrator.setPromptText(prompt);
      addToast('Exemple chargé dans la barre NLP.', 'info');
    },
    [promptOrchestrator, addToast]
  );

  // Global Workflows Studio shortcuts: Ctrl+K (Command Palette), Ctrl+L (Auto-Layout)
  useEffect(() => {
    if (!isActive) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'k') {
        ev.preventDefault();
        setCommandPaletteOpen((prev) => !prev);
        return;
      }
      const target = ev.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) {
        return;
      }
      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'l') {
        ev.preventDefault();
        editor.autoLayout();
        return;
      }
      if (ev.key === 'F9' && editor.selectedNodeId) {
        ev.preventDefault();
        execution.toggleBreakpoint(editor.selectedNodeId);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isActive, editor.autoLayout, editor.selectedNodeId, execution.toggleBreakpoint]);

  useEffect(() => {
    if (!isFullscreen) return;
    if (!isActive) {
      setIsFullscreen(false);
      return;
    }
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape') return;
      if (commandPaletteOpen) {
        ev.preventDefault();
        setCommandPaletteOpen(false);
        return;
      }
      if (variablesOpen) {
        ev.preventDefault();
        setVariablesOpen(false);
        return;
      }
      if (dxfExplorerOpen) {
        ev.preventDefault();
        setDxfExplorerOpen(false);
        return;
      }
      if (healthOpen) {
        ev.preventDefault();
        setHealthOpen(false);
        return;
      }
      if (inspectHelpActive || tourActive || library.saveAsModal || editor.selectedNodeIds.length > 1) return;
      ev.preventDefault();
      setIsFullscreen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isFullscreen, isActive, commandPaletteOpen, variablesOpen, dxfExplorerOpen, healthOpen, inspectHelpActive, tourActive, library.saveAsModal, editor.selectedNodeIds.length]);

  const activeWorkflowName = editor.workflow.name.trim() || 'Nouveau workflow';
  const activeWorkflowSaved = library.savedWorkflows.some((sw) => sw.id === editor.workflow.id);
  const activeWorkflowStatus = editor.workflow.isTemplate
    ? 'Modèle prédéfini'
    : activeWorkflowSaved
      ? 'Enregistré'
      : 'Non enregistré';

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
        onRunPipeline={() => void execution.runPipeline(editor.workflow)}
        onStopPipeline={execution.stopPipeline}
        onOpenBatchModal={() => setBatchModalOpen(true)}
        onOpenMacroRecorder={() => setMacroRecorderOpen(true)}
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
        healthReport={healthReport}
        healthOpen={healthOpen}
        onToggleHealth={() => setHealthOpen((p) => !p)}
        onCloseHealth={() => setHealthOpen(false)}
        onFocusNode={editor.setSelectedNodeId}
        onOpenCommandPalette={() => setCommandPaletteOpen(true)}
        onExportLisp={handleExportLisp}
        variableCount={editor.workflow.variables?.length || 0}
        onOpenVariables={() => setVariablesOpen(true)}
        onOpenDxfExplorer={() => openDxfExplorer()}
        simStepDelayMs={execution.simStepDelayMs}
        onChangeSimStepDelayMs={execution.setSimStepDelayMs}
      />

      {!isConnected && !offlineBannerDismissed && (
        <div className="shrink-0 bg-slate-100 dark:bg-slate-900/90 border-b border-slate-200 dark:border-slate-800 px-4 py-1.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0 text-[11px] text-slate-600 dark:text-slate-300">
            <WifiOff size={13} className="text-amber-500 shrink-0" />
            <span className="truncate">
              AutoCAD hors ligne — les données en cache sont utilisées. Exécution sûre disponible en mode Simulation.
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {!execution.dryRun && (
              <button
                type="button"
                onClick={() => execution.setDryRun(true)}
                className="px-2 py-0.5 rounded-md bg-amber-500/15 border border-amber-400/50 text-[10.5px] font-medium text-amber-700 dark:text-amber-300 hover:bg-amber-500/25 transition-colors whitespace-nowrap"
              >
                Passer en Simulation
              </button>
            )}
            <button
              type="button"
              onClick={() => setOfflineBannerDismissed(true)}
              aria-label="Masquer le bandeau hors ligne"
              className="p-0.5 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
            >
              <X size={13} />
            </button>
          </div>
        </div>
      )}

      {execution.pendingBreakpoint && (
        <WorkflowStepDebuggerBar
          node={execution.pendingBreakpoint.node}
          input={execution.pendingBreakpoint.input}
          reason={execution.pendingBreakpoint.reason}
          onContinue={() => execution.resolvePendingBreakpoint('continue')}
          onStepNext={() => execution.resolvePendingBreakpoint('step')}
          onStop={() => execution.resolvePendingBreakpoint('stop')}
        />
      )}

      {execution.pendingPause && (
        <div className="shrink-0 bg-amber-50 dark:bg-amber-950/50 border-b border-amber-200 dark:border-amber-800 px-4 py-2.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <PauseCircle size={18} className="text-amber-600 dark:text-amber-400 shrink-0" />
            <div className="min-w-0">
              <p className="text-xs font-semibold text-amber-900 dark:text-amber-100">
                Validation requise
                {execution.pendingPause.docName ? ` (${execution.pendingPause.docName})` : ''} :{' '}
                {execution.pendingPause.node.label}
              </p>
              <p className="text-[11px] text-amber-700 dark:text-amber-300 truncate">
                {String(execution.pendingPause.node.config.prompt ?? '')} · {execution.pendingPause.input.count} élément(s) en attente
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
        onApplyPrompt={(mode, options) =>
          void promptOrchestrator.applyGeneratedWorkflow(mode, options)
        }
        onRenamePreviewWorkflow={promptOrchestrator.renamePreviewWorkflow}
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
        onSaveTrainedActionChain={promptOrchestrator.saveTrainedActionChain}
        onInstallNativePacks={promptOrchestrator.installNativeTrainingPacks}
        onTestRuleInPrompt={promptOrchestrator.testRuleInPrompt}
        onLoadRuleToCanvas={promptOrchestrator.loadRuleToCanvas}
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
            onOpenDxfExplorer={() => openDxfExplorer()}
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
              breakpoints={execution.breakpoints}
              onToggleBreakpoint={execution.toggleBreakpoint}
              onRunFromNode={(nodeId) =>
                void execution.runPipeline(editor.workflow, { startFromNodeId: nodeId })
              }
              onOpenCommandPalette={() => setCommandPaletteOpen(true)}
              onAddNode={editor.addPaletteNode}
            />

            <div className="pointer-events-none absolute top-3 right-3 z-30 max-w-[min(360px,calc(100%-1.5rem))]">
              <div className="bg-white/90 dark:bg-slate-900/90 backdrop-blur border border-slate-200/80 dark:border-slate-700/80 rounded-xl shadow-sm px-3 py-2 flex items-center gap-2.5">
                <span className="p-1.5 rounded-lg bg-emerald-500/12 text-emerald-500 shrink-0">
                  <GitBranch size={15} />
                </span>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-[9px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                      Workflow
                    </span>
                    <span
                      className={`px-1.5 py-0.5 rounded-md border text-[9px] font-medium whitespace-nowrap ${
                        editor.workflow.isTemplate
                          ? 'border-sky-200 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300'
                          : activeWorkflowSaved
                            ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300'
                            : 'border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 text-amber-700 dark:text-amber-300'
                      }`}
                    >
                      {activeWorkflowStatus}
                    </span>
                  </div>
                  <p
                    className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate"
                    title={activeWorkflowName}
                  >
                    {activeWorkflowName}
                  </p>
                  <p className="text-[10px] text-slate-400 dark:text-slate-500">
                    {editor.workflow.nodes.length} étapes · {editor.workflow.edges.length} liens
                  </p>
                </div>
              </div>
            </div>
          </div>

          <WorkflowLogsDrawer
            showLogsDrawer={showLogsDrawer}
            statsSummary={statsSummary}
            isConnected={isConnected}
            dryRun={execution.dryRun}
            revertRecords={execution.revertRecords}
            isReverting={execution.isReverting}
            restorePoint={execution.restorePoint}
            isRestoringBackup={execution.isRestoringBackup}
            runLogs={execution.runLogs}
            runHistory={execution.runHistory}
            totalDurationMs={execution.totalDurationMs}
            onToggleDrawer={() => setShowLogsDrawer((p) => !p)}
            onRevertChanges={() => void execution.revertChanges()}
            onRestoreBackup={() => void execution.restoreBackup()}
            onFocusNode={editor.setSelectedNodeId}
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
            hasBreakpoint={execution.breakpoints.includes(editor.selectedNode.id)}
            onToggleBreakpoint={execution.toggleBreakpoint}
            onOpenDxfExplorer={openDxfExplorer}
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

      {library.saveAsModal && (
        <WorkflowSaveAsModal
          modalState={library.saveAsModal}
          onChange={library.setSaveAsModal}
          onClose={() => library.setSaveAsModal(null)}
          onConfirm={library.confirmSaveAs}
        />
      )}

      <WorkflowCommandPalette
        open={commandPaletteOpen}
        savedWorkflows={library.savedWorkflows}
        isRunning={execution.isRunning}
        dryRun={execution.dryRun}
        isFullscreen={isFullscreen}
        canUndo={editor.canUndo}
        canRedo={editor.canRedo}
        onClose={() => setCommandPaletteOpen(false)}
        onRunPipeline={() => void execution.runPipeline(editor.workflow)}
        onStopPipeline={execution.stopPipeline}
        onSetDryRun={execution.setDryRun}
        onAutoLayout={editor.autoLayout}
        onToggleRoutingMode={editor.toggleRoutingMode}
        onTogglePalette={() => setShowPalette((p) => !p)}
        onToggleFullscreen={toggleFullscreen}
        onToggleLogs={() => setShowLogsDrawer((p) => !p)}
        onOpenHealth={() => setHealthOpen(true)}
        onSaveCurrent={library.saveCurrentWorkflow}
        onExportJson={library.exportJson}
        onExportLisp={handleExportLisp}
        onUndo={editor.undo}
        onRedo={editor.redo}
        onAddNode={editor.addPaletteNode}
        onLoadWorkflow={handleLoadWorkflow}
        onFocusPrompt={handleFocusPrompt}
        onOpenDxfExplorer={() => openDxfExplorer()}
      />

      <WorkflowVariablesPanel
        open={variablesOpen}
        workflow={editor.workflow}
        onChangeVariables={editor.updateVariables}
        onClose={() => setVariablesOpen(false)}
      />

      <WorkflowDxfExplorerModal
        open={dxfExplorerOpen}
        initialEntity={dxfExplorerInitialEntity}
        activeNode={editor.selectedNodeIds.length === 1 ? editor.selectedNode : null}
        drawingLayers={library.drawingLayers}
        drawingBlocks={library.drawingBlocks}
        isRefreshingContext={library.isRefreshingContext}
        onRefreshLayers={() => void library.refreshLayersFromCad()}
        onRefreshBlocks={() => void library.refreshBlocksFromCad()}
        onApplyToActiveNode={handleApplyDxfToActiveNode}
        onCreateNode={handleCreateNodeFromDxf}
        onTestPrompt={handleTestDxfPrompt}
        onClose={() => setDxfExplorerOpen(false)}
      />

      <WorkflowBatchModal
        open={batchModalOpen}
        workflowName={editor.workflow.name}
        workflowNodeCount={editor.workflow.nodes.length}
        canModifyDrawing={workflowCanModifyDrawing(editor.workflow)}
        dryRun={execution.dryRun}
        isConnected={isConnected}
        isRunning={execution.isRunning}
        batchState={execution.batchState}
        pendingPause={execution.pendingPause}
        onResolvePause={execution.resolvePendingPause}
        onRun={(targets, options) => void execution.runBatch(editor.workflow, targets, options)}
        onStop={execution.stopPipeline}
        onRestoreTarget={(targetId) => void execution.restoreBatchBackup(targetId)}
        onClose={() => setBatchModalOpen(false)}
      />

      <WorkflowMacroRecorderModal
        open={macroRecorderOpen}
        isConnected={isConnected}
        existingNodeCount={editor.workflow.nodes.length}
        onGenerate={handleGenerateMacro}
        onClose={() => setMacroRecorderOpen(false)}
      />
    </div>
  );
};

export default WorkflowStudio;
