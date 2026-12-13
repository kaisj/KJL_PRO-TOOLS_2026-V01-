import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PauseCircle } from 'lucide-react';
import { useToast } from '../../ToastContext';
import { SelectableBlockItem } from '../BlockNameSelector';
import { SelectableLayerItem } from '../LayerComboSelector';
import WorkflowGraphCanvas from './WorkflowGraphCanvas';
import { WorkflowHotspotsOverlay, WorkflowSpotlightTour } from './WorkflowHelpSystem';
import { HELP_TOUR_STEPS } from './workflowHelpData';
import WorkflowInspector from './WorkflowInspector';
import { revertWorkflowChanges, runWorkflowPipeline } from './workflowRunner';
import { autoLayoutWorkflow, createWorkflowNode, WORKFLOW_TEMPLATES } from './workflowTemplates';
import { hybridPromptEngine, type WorkflowPromptPreview } from './workflowPromptParser';
import { promptMappingRepository } from './prompt/PromptMappingRepository';
import type { PromptIntentOption, PromptMappingRule } from './prompt/promptMappingTypes';
import { cadContextService } from './repositories/CadContextService';
import { workflowRepository } from './repositories/WorkflowRepository';
import { defaultBrowserStorage } from './ports/IStorageProvider';
import { WorkflowLogsDrawer } from './ui/WorkflowLogsDrawer';
import { WorkflowNodePalette } from './ui/WorkflowNodePalette';
import { WorkflowPromptBar } from './ui/WorkflowPromptBar';
import { WorkflowSaveAsModal, type SaveAsModalState } from './ui/WorkflowSaveAsModal';
import { WorkflowToolbar } from './ui/WorkflowToolbar';
import {
  NodeExecutionState,
  WorkflowDefinition,
  WorkflowEdge,
  WorkflowLogEntry,
  WorkflowNode,
  WorkflowNodeType,
  WorkflowPayload,
  WorkflowRevertRecord,
} from './workflowTypes';

interface WorkflowStudioProps {
  activeFile?: string;
  isConnected?: boolean;
  isActive?: boolean;
}

function downloadJsonBlob(filename: string, jsonText: string): void {
  const blob = new Blob([jsonText], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function readBoolPref(key: string, defaultValue: boolean): boolean {
  const val = defaultBrowserStorage.getItem(key);
  return val === null ? defaultValue : val === '1';
}

function writeBoolPref(key: string, value: boolean): void {
  defaultBrowserStorage.setItem(key, value ? '1' : '0');
}

const WorkflowStudio: React.FC<WorkflowStudioProps> = ({
  activeFile = '',
  isConnected = false,
  isActive = false,
}) => {
  const { addToast } = useToast();

  const [savedWorkflows, setSavedWorkflows] = useState<WorkflowDefinition[]>(() =>
    workflowRepository.loadAll()
  );
  const [workflow, setWorkflow] = useState<WorkflowDefinition>(() =>
    workflowRepository.clone(WORKFLOW_TEMPLATES[0])
  );
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(
    WORKFLOW_TEMPLATES[0].nodes[0]?.id || null
  );
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);

  // Palette, drawers & interactive help
  const [showPalette, setShowPalette] = useState(true);
  const [promptBarCollapsed, setPromptBarCollapsed] = useState<boolean>(() =>
    readBoolPref('kjl_wf_prompt_bar_collapsed_v1', false)
  );
  const [promptText, setPromptText] = useState('');
  const [promptPreview, setPromptPreview] = useState<WorkflowPromptPreview | null>(null);
  const [promptAddValidation, setPromptAddValidation] = useState(true);
  const [promptModeSimulation, setPromptModeSimulation] = useState(false);
  const [promptAutoAi, setPromptAutoAi] = useState<boolean>(() =>
    readBoolPref('kjl_wf_auto_ai_v1', true)
  );
  const [autoDistill, setAutoDistill] = useState<boolean>(() =>
    readBoolPref('kjl_wf_auto_distill_v1', true)
  );
  const [aiAvailable, setAiAvailable] = useState<boolean | null>(null);
  const [isAiResolving, setIsAiResolving] = useState(false);
  const [aiErrorMessage, setAiErrorMessage] = useState<string | null>(null);
  const [showPromptMapping, setShowPromptMapping] = useState(false);
  const [selectedUnknownSegment, setSelectedUnknownSegment] = useState<string | null>(null);
  const [promptMappings, setPromptMappings] = useState<PromptMappingRule[]>(() =>
    promptMappingRepository.loadAll()
  );
  const activeMatchedRuleIdsRef = useRef<string[]>([]);
  const [saveAsModal, setSaveAsModal] = useState<SaveAsModalState | null>(null);
  const [showLogsDrawer, setShowLogsDrawer] = useState(false);
  const [inspectHelpActive, setInspectHelpActive] = useState(false);
  const [tourActive, setTourActive] = useState(false);
  const [tourStep, setTourStep] = useState(0);

  // Execution state
  const [dryRun, setDryRun] = useState(false);
  const [isRunning, setIsRunning] = useState(false);
  const [nodeStates, setNodeStates] = useState<Record<string, NodeExecutionState>>({});
  const [edgeStates, setEdgeStates] = useState<
    Record<string, 'idle' | 'active' | 'success' | 'skipped' | 'error'>
  >({});
  const [runLogs, setRunLogs] = useState<WorkflowLogEntry[]>([]);
  const [revertRecords, setRevertRecords] = useState<WorkflowRevertRecord[]>([]);
  const [isReverting, setIsReverting] = useState(false);
  const [pendingPause, setPendingPause] = useState<{
    node: WorkflowNode;
    input: WorkflowPayload;
    resolve: (ok: boolean) => void;
  } | null>(null);

  // CAD Context
  const [drawingLayers, setDrawingLayers] = useState<SelectableLayerItem[]>([]);
  const [drawingBlocks, setDrawingBlocks] = useState<SelectableBlockItem[]>([]);
  const [linetypes, setLinetypes] = useState<string[]>(['ByLayer', 'ByBlock', 'Continuous']);
  const [isRefreshingContext, setIsRefreshingContext] = useState(false);
  const abortControllerRef = useRef<AbortController | null>(null);

  const hydrateContext = useCallback(() => {
    const ctx = cadContextService.hydrateFromCache(activeFile);
    setDrawingLayers(ctx.layers);
    setDrawingBlocks(ctx.blocks);
    setLinetypes(ctx.linetypes);
  }, [activeFile]);

  useEffect(() => {
    if (isActive) hydrateContext();
  }, [isActive, hydrateContext]);

  useEffect(() => {
    let cancelled = false;
    hybridPromptEngine.checkAiStatus().then((st) => {
      if (!cancelled) setAiAvailable(st.available);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const refreshLayersFromCad = async () => {
    setIsRefreshingContext(true);
    try {
      const res = await cadContextService.refreshLayersAndLinetypes(activeFile);
      setDrawingLayers(res.layers);
      if (res.linetypes) setLinetypes(res.linetypes);
      addToast(`${res.layers.length} calque(s) actualisé(s).`, 'success');
    } catch (err: unknown) {
      addToast(
        `Actualisation impossible : ${err instanceof Error ? err.message : String(err)}`,
        'error'
      );
    } finally {
      setIsRefreshingContext(false);
    }
  };

  const refreshBlocksFromCad = async () => {
    setIsRefreshingContext(true);
    try {
      const blocks = await cadContextService.refreshBlocks(activeFile);
      setDrawingBlocks(blocks);
      addToast(`${blocks.length} bloc(s) scanné(s).`, 'success');
    } catch (err: unknown) {
      addToast(
        `Scan blocs impossible : ${err instanceof Error ? err.message : String(err)}`,
        'error'
      );
    } finally {
      setIsRefreshingContext(false);
    }
  };

  const resetExecutionVisuals = () => {
    setNodeStates({});
    setEdgeStates({});
  };

  const loadWorkflowDefinition = (def: WorkflowDefinition) => {
    const cloned = workflowRepository.clone(def);
    setWorkflow(cloned);
    setSelectedNodeId(cloned.nodes[0]?.id || null);
    setSelectedEdgeId(null);
    resetExecutionVisuals();
    setRunLogs([]);
    setRevertRecords([]);
  };

  const handleSaveCurrentWorkflow = () => {
    if (workflow.isTemplate) {
      handleOpenSaveAsModal(workflow, false);
      return;
    }
    const { list, saved } = workflowRepository.save(savedWorkflows, workflow);
    setSavedWorkflows(list);
    setWorkflow(saved);
    addToast(`Workflow « ${saved.name} » enregistré.`, 'success');
  };

  const handleOpenSaveAsModal = (
    sourceDef: WorkflowDefinition = workflow,
    appendCopySuffix = true
  ) => {
    const baseName = sourceDef.name.trim() || 'Nouveau Pipeline CAD';
    const nextName = appendCopySuffix && !sourceDef.isTemplate ? `${baseName} (copie)` : baseName;
    setSaveAsModal({
      source: workflowRepository.clone(sourceDef),
      name: nextName,
      category: sourceDef.category || 'Personnalisé',
      description: sourceDef.description || '',
      isPinned: Boolean(sourceDef.isPinned ?? true),
    });
  };

  const handleConfirmSaveAs = (alsoExportJson = false) => {
    if (!saveAsModal) return;
    const cleanName = saveAsModal.name.trim();
    if (!cleanName) {
      addToast('Donnez un nom au pipeline avant de l’enregistrer.', 'warning');
      return;
    }
    const { list, saved } = workflowRepository.saveAs(savedWorkflows, saveAsModal.source, {
      name: cleanName,
      category: saveAsModal.category,
      description: saveAsModal.description,
      isPinned: saveAsModal.isPinned,
    });
    setSavedWorkflows(list);
    setWorkflow(saved);
    setSaveAsModal(null);
    addToast(
      `Pipeline « ${cleanName} » enregistré sous votre bibliothèque réutilisable.`,
      'success'
    );
    if (alsoExportJson) {
      downloadJsonBlob(
        `${cleanName.replace(/[^\w\-]+/g, '_') || 'workflow'}.kjlflow.json`,
        workflowRepository.serializeToJson(saved)
      );
    }
  };

  const handleTogglePinSavedWorkflow = (id: string) => {
    setSavedWorkflows(workflowRepository.togglePin(savedWorkflows, id));
    if (workflow.id === id) {
      setWorkflow((prev) => ({ ...prev, isPinned: !prev.isPinned }));
    }
  };

  const handleInsertSavedIntoCanvas = (snippet: WorkflowDefinition) => {
    const { updated, addedNodes } = workflowRepository.mergeSnippetIntoWorkflow(workflow, snippet);
    if (addedNodes.length === 0) return;
    setWorkflow(updated);
    setSelectedNodeId(addedNodes[0].id);
    addToast(
      `« ${snippet.name} » inséré dans le graphe (+${addedNodes.length} étapes).`,
      'success'
    );
  };

  const handleDeleteSavedWorkflow = (id: string) => {
    setSavedWorkflows(workflowRepository.remove(savedWorkflows, id));
    addToast('Workflow supprimé.', 'info');
  };

  const handleNewBlankWorkflow = () => {
    loadWorkflowDefinition(workflowRepository.createBlank());
  };

  const handleExportJson = () => {
    downloadJsonBlob(
      `${workflow.name.replace(/[^\w\-]+/g, '_') || 'workflow'}.kjlflow.json`,
      workflowRepository.serializeToJson(workflow)
    );
  };

  const handleImportJson = (ev: React.ChangeEvent<HTMLInputElement>) => {
    const file = ev.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const imported = workflowRepository.parseImportedJson(
          String(reader.result || '{}'),
          file.name.replace(/\.json$/i, '')
        );
        loadWorkflowDefinition(imported);
        addToast(`Workflow importé : ${file.name}`, 'success');
      } catch (err: unknown) {
        addToast(
          `Import impossible : ${err instanceof Error ? err.message : String(err)}`,
          'error'
        );
      }
    };
    reader.readAsText(file);
    ev.target.value = '';
  };

  // Prompt & Distillation actions
  const persistPromptMappings = (next: PromptMappingRule[]) => {
    setPromptMappings(next);
    promptMappingRepository.saveAll(next);
  };

  const runStage2AiResolution = async (
    trimmedPrompt: string
  ): Promise<WorkflowPromptPreview | null> => {
    setIsAiResolving(true);
    setAiErrorMessage(null);
    try {
      const aiRes = await hybridPromptEngine.requestAiParse({
        prompt: trimmedPrompt,
        activeFile,
        availableLayers: drawingLayers.map((l) => l.name),
        availableBlocks: drawingBlocks.map((b) => b.name),
        addValidationBeforeDestructive: promptAddValidation,
      });
      setAiAvailable(true);
      const aiPreview = hybridPromptEngine.buildPreviewFromAiResponse(trimmedPrompt, aiRes, {
        addValidationBeforeDestructive: promptAddValidation,
      });
      setPromptPreview(aiPreview);
      return aiPreview;
    } catch (err: unknown) {
      setAiErrorMessage(err instanceof Error ? err.message : String(err));
      return null;
    } finally {
      setIsAiResolving(false);
    }
  };

  const distillPreviewOrWorkflow = (
    promptStr: string,
    targetWorkflow: WorkflowDefinition,
    options?: {
      keywords?: string;
      source?: 'distilled_ai' | 'workflow_macro' | 'user_corrected';
      confidence?: number;
      silent?: boolean;
    }
  ) => {
    const cleanPrompt = promptStr.trim();
    if (!cleanPrompt || targetWorkflow.nodes.length === 0) return;
    const { mappings: nextMappings, isUpdate } = promptMappingRepository.distillWorkflowRule(
      promptMappings,
      {
        prompt: cleanPrompt,
        keywords: options?.keywords || cleanPrompt,
        workflow: targetWorkflow,
        source: options?.source || 'workflow_macro',
        confidence: options?.confidence ?? 0.92,
      }
    );
    persistPromptMappings(nextMappings);
    if (!options?.silent) {
      addToast(
        isUpdate
          ? `Règle mémorisée mise à jour (« ${cleanPrompt.slice(0, 40)} »).`
          : `Pipeline mémorisé en règle locale (« ${cleanPrompt.slice(0, 40)} »).`,
        'success'
      );
    }
  };

  const buildLocalPreviewForText = (text: string): WorkflowPromptPreview =>
    hybridPromptEngine.buildLocalPreview({
      prompt: text,
      addValidationBeforeDestructive: promptAddValidation,
      currentWorkflow: workflow,
      customMappings: promptMappings.map((m) => ({ ...m, enabled: m.enabled !== false })),
    });

  const handlePreviewPrompt = async (forceAi = false) => {
    const trimmed = promptText.trim();
    if (!trimmed) {
      addToast('Saisissez une commande de workflow à analyser.', 'warning');
      return;
    }
    setAiErrorMessage(null);
    const localPreview = buildLocalPreviewForText(trimmed);
    setPromptPreview(localPreview);

    const shouldCallAi =
      forceAi || (promptAutoAi && localPreview.needsAiFallback && aiAvailable !== false);
    if (shouldCallAi) {
      const aiPreview = await runStage2AiResolution(trimmed);
      if (aiPreview) {
        addToast(
          `Analyse Hybride IA réussie (${aiPreview.workflow.nodes.length} étape(s) · ${Math.round(aiPreview.confidence * 100)}%).`,
          'success'
        );
        return;
      }
      if (forceAi) {
        addToast('Résolution IA indisponible — aperçu local conservé.', 'warning');
        return;
      }
    }

    if (localPreview.warnings.length > 0) {
      addToast(`Aperçu généré avec ${localPreview.warnings.length} avertissement(s).`, 'warning');
    } else {
      addToast(
        localPreview.sourceMode === 'local_learned'
          ? 'Aperçu résolu instantanément depuis la mémoire apprise.'
          : 'Aperçu du workflow généré.',
        'success'
      );
    }
  };

  const applyGeneratedWorkflow = async (mode: 'replace' | 'insert') => {
    const trimmed = promptText.trim();
    if (!trimmed) {
      addToast('Saisissez une commande de workflow.', 'warning');
      return;
    }

    let preview: WorkflowPromptPreview | null =
      promptPreview && promptPreview.prompt === trimmed ? promptPreview : null;

    if (!preview) {
      const localPreview = buildLocalPreviewForText(trimmed);
      preview = localPreview;
      if (promptAutoAi && localPreview.needsAiFallback && aiAvailable !== false) {
        const aiPreview = await runStage2AiResolution(trimmed);
        if (aiPreview) preview = aiPreview;
      }
    }

    setPromptPreview(preview);
    activeMatchedRuleIdsRef.current = preview.matchedRuleIds;

    if (preview.matchedRuleIds.length > 0) {
      persistPromptMappings(
        promptMappingRepository.recordRuleUsage(promptMappings, preview.matchedRuleIds, true)
      );
    }

    if (mode === 'replace') {
      setWorkflow(preview.workflow);
      setSelectedNodeId(preview.workflow.nodes[0]?.id || null);
      setSelectedEdgeId(null);
      resetExecutionVisuals();
      setRunLogs([]);
      setRevertRecords([]);
    } else {
      const merged = hybridPromptEngine.appendIntoExisting(workflow, preview.workflow);
      setWorkflow(merged);
      const insertedId =
        merged.nodes[merged.nodes.length - preview.workflow.nodes.length]?.id || null;
      setSelectedNodeId(insertedId);
      setSelectedEdgeId(null);
    }

    if (autoDistill && preview.sourceMode === 'hybrid_ai' && preview.workflow.nodes.length > 0) {
      distillPreviewOrWorkflow(trimmed, preview.workflow, {
        keywords: preview.aiMetadata?.distillationKeywords || trimmed,
        source: 'distilled_ai',
        confidence: preview.confidence,
        silent: true,
      });
    }

    if (promptModeSimulation) setDryRun(true);
    addToast(
      mode === 'replace'
        ? preview.sourceMode === 'hybrid_ai'
          ? 'Workflow généré via IA et mémorisé pour la suite.'
          : 'Workflow généré depuis la commande.'
        : 'Workflow généré et inséré dans le graphe.',
      'success'
    );
  };

  const handleExportMappings = () => {
    downloadJsonBlob(
      `kjl_workflow_mappings_${new Date().toISOString().slice(0, 10)}.json`,
      promptMappingRepository.exportJson(promptMappings)
    );
  };

  const handleImportMappings = (ev: React.ChangeEvent<HTMLInputElement>) => {
    const file = ev.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const res = promptMappingRepository.importJson(
          String(reader.result || ''),
          promptMappings
        );
        persistPromptMappings(res.mappings);
        addToast(
          `Import terminé : ${res.added} règle(s) ajoutée(s)${res.skipped ? `, ${res.skipped} ignorée(s)` : ''}.`,
          'success'
        );
      } catch (err: unknown) {
        addToast(
          `Import Mapping impossible : ${err instanceof Error ? err.message : String(err)}`,
          'error'
        );
      }
    };
    reader.readAsText(file);
    ev.target.value = '';
  };

  // Graph mutators
  const handleAddPaletteNode = (type: WorkflowNodeType) => {
    const offset = (workflow.nodes.length % 5) * 40;
    const newNode = createWorkflowNode(type, 160 + offset, 140 + offset);
    setWorkflow((prev) => ({
      ...prev,
      nodes: [...prev.nodes, newNode],
      updatedAt: new Date().toISOString(),
    }));
    setSelectedNodeId(newNode.id);
    setSelectedEdgeId(null);
  };

  const handleQuickAddAfterNode = (
    sourceNodeId: string,
    sourcePort: 'out' | 'true' | 'false',
    type: WorkflowNodeType
  ) => {
    const src = workflow.nodes.find((n) => n.id === sourceNodeId);
    if (!src) return;
    const yOffset = sourcePort === 'true' ? -80 : sourcePort === 'false' ? 100 : 0;
    const newNode = createWorkflowNode(type, src.x + 340, Math.max(40, src.y + yOffset));
    const newEdge: WorkflowEdge = {
      id: `edge_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      source: sourceNodeId,
      sourcePort,
      target: newNode.id,
      targetPort: 'in',
    };
    setWorkflow((prev) => ({
      ...prev,
      nodes: [...prev.nodes, newNode],
      edges: [...prev.edges, newEdge],
      updatedAt: new Date().toISOString(),
    }));
    setSelectedNodeId(newNode.id);
  };

  const handleMoveNode = useCallback((nodeId: string, x: number, y: number) => {
    setWorkflow((prev) => ({
      ...prev,
      nodes: prev.nodes.map((n) => (n.id === nodeId ? { ...n, x, y } : n)),
    }));
  }, []);

  const handleConnectEdge = useCallback(
    (sourceId: string, sourcePort: 'out' | 'true' | 'false', targetId: string) => {
      if (sourceId === targetId) return;
      setWorkflow((prev) => {
        const exists = prev.edges.some(
          (e) => e.source === sourceId && e.sourcePort === sourcePort && e.target === targetId
        );
        if (exists) return prev;
        return {
          ...prev,
          edges: [
            ...prev.edges,
            {
              id: `edge_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
              source: sourceId,
              sourcePort,
              target: targetId,
              targetPort: 'in',
            },
          ],
          updatedAt: new Date().toISOString(),
        };
      });
    },
    []
  );

  const handleDeleteEdge = useCallback((edgeId: string) => {
    setWorkflow((prev) => ({
      ...prev,
      edges: prev.edges.filter((e) => e.id !== edgeId),
      updatedAt: new Date().toISOString(),
    }));
    setSelectedEdgeId((curr) => (curr === edgeId ? null : curr));
  }, []);

  const handleDeleteNode = useCallback((nodeId: string) => {
    setWorkflow((prev) => ({
      ...prev,
      nodes: prev.nodes.filter((n) => n.id !== nodeId),
      edges: prev.edges.filter((e) => e.source !== nodeId && e.target !== nodeId),
      updatedAt: new Date().toISOString(),
    }));
    setSelectedNodeId((curr) => (curr === nodeId ? null : curr));
  }, []);

  const handleToggleDisableNode = useCallback((nodeId: string) => {
    setWorkflow((prev) => ({
      ...prev,
      nodes: prev.nodes.map((n) => (n.id === nodeId ? { ...n, disabled: !n.disabled } : n)),
    }));
  }, []);

  const handleUpdateNode = useCallback((nodeId: string, patch: Partial<WorkflowNode>) => {
    setWorkflow((prev) => ({
      ...prev,
      nodes: prev.nodes.map((n) => (n.id === nodeId ? { ...n, ...patch } : n)),
    }));
  }, []);

  const handleUpdateConfig = useCallback((nodeId: string, configPatch: Record<string, any>) => {
    setWorkflow((prev) => ({
      ...prev,
      nodes: prev.nodes.map((n) =>
        n.id === nodeId ? { ...n, config: { ...(n.config || {}), ...configPatch } } : n
      ),
    }));
  }, []);

  // Execution
  const handleRunPipeline = async () => {
    if (workflow.nodes.length === 0 || isRunning) return;
    if (!dryRun && !isConnected) {
      addToast(
        'AutoCAD est déconnecté. Activez le mode Simulation ou connectez AutoCAD.',
        'warning'
      );
    }

    const controller = new AbortController();
    abortControllerRef.current = controller;
    setIsRunning(true);
    setShowLogsDrawer(true);
    setRunLogs([]);
    setRevertRecords([]);
    resetExecutionVisuals();

    try {
      const result = await runWorkflowPipeline(workflow, {
        dryRun,
        activeFile,
        simulationContext: { layers: drawingLayers, blocks: drawingBlocks },
        signal: controller.signal,
        onNodeState: (nodeId, state) => setNodeStates((prev) => ({ ...prev, [nodeId]: state })),
        onEdgeState: (edgeId, status) => setEdgeStates((prev) => ({ ...prev, [edgeId]: status })),
        onLog: (entry) => setRunLogs((prev) => [...prev, entry]),
        onPauseRequest: (node, input) =>
          new Promise<boolean>((resolve) => setPendingPause({ node, input, resolve })),
        onRevertRecord: (rec) => setRevertRecords((prev) => [...prev, rec]),
      });

      if (result.aborted) {
        addToast('Exécution du workflow arrêtée.', 'info');
      } else if (result.success) {
        if (activeMatchedRuleIdsRef.current.length > 0) {
          persistPromptMappings(
            promptMappingRepository.recordRuleUsage(
              promptMappings,
              activeMatchedRuleIdsRef.current,
              true
            )
          );
        }
        addToast(
          dryRun
            ? 'Simulation du pipeline terminée sans erreur.'
            : 'Pipeline AutoCAD exécuté avec succès.',
          'success'
        );
      } else {
        addToast('Pipeline terminé avec une erreur — consultez le journal.', 'error');
      }
    } finally {
      setIsRunning(false);
      setPendingPause(null);
      abortControllerRef.current = null;
    }
  };

  const handleStopPipeline = () => {
    if (pendingPause) {
      pendingPause.resolve(false);
      setPendingPause(null);
    }
    abortControllerRef.current?.abort();
  };

  const handleRevertChanges = async () => {
    if (revertRecords.length === 0 || isReverting) return;
    setIsReverting(true);
    try {
      const restored = await revertWorkflowChanges(revertRecords);
      setRevertRecords([]);
      addToast(`${restored} modification(s) restaurée(s) dans AutoCAD.`, 'success');
    } catch (err: unknown) {
      addToast(
        `Restauration impossible : ${err instanceof Error ? err.message : String(err)}`,
        'error'
      );
    } finally {
      setIsReverting(false);
    }
  };

  const selectedNode = useMemo(
    () => workflow.nodes.find((n) => n.id === selectedNodeId) || null,
    [workflow.nodes, selectedNodeId]
  );

  const statsSummary = useMemo(() => {
    const vals = Object.values(nodeStates) as NodeExecutionState[];
    return {
      done: vals.filter((s) => s.status === 'success').length,
      errors: vals.filter((s) => s.status === 'error').length,
      total: workflow.nodes.length,
    };
  }, [nodeStates, workflow.nodes.length]);

  const handlePrepareTourStep = useCallback(
    (stepIdx: number) => {
      const step = HELP_TOUR_STEPS[stepIdx];
      if (!step) return;
      if (step.targetId === 'palette') setShowPalette(true);
      if (step.requiresInspector && !selectedNodeId && workflow.nodes[0]) {
        setSelectedNodeId(workflow.nodes[0].id);
      }
      if (step.requiresLogs) setShowLogsDrawer(true);
    },
    [selectedNodeId, workflow.nodes]
  );

  const handleQuickChainFromInspector = useCallback(
    (sourceNodeId: string, nextType: WorkflowNodeType) => {
      const src = workflow.nodes.find((n) => n.id === sourceNodeId);
      const port: 'out' | 'true' | 'false' = src?.type === 'logic_condition' ? 'true' : 'out';
      handleQuickAddAfterNode(sourceNodeId, port, nextType);
    },
    [workflow.nodes]
  );

  return (
    <div className="h-full w-full flex flex-col bg-slate-50 dark:bg-slate-950 overflow-hidden">
      <WorkflowToolbar
        workflow={workflow}
        savedWorkflows={savedWorkflows}
        activeFile={activeFile}
        showPalette={showPalette}
        dryRun={dryRun}
        isRunning={isRunning}
        inspectHelpActive={inspectHelpActive}
        tourActive={tourActive}
        onTogglePalette={() => setShowPalette((p) => !p)}
        onRenameWorkflow={(name) => setWorkflow((prev) => ({ ...prev, name }))}
        onLoadWorkflow={loadWorkflowDefinition}
        onNewBlankWorkflow={handleNewBlankWorkflow}
        onInsertIntoCanvas={handleInsertSavedIntoCanvas}
        onTogglePinSaved={handleTogglePinSavedWorkflow}
        onDeleteSaved={handleDeleteSavedWorkflow}
        onSaveCurrent={handleSaveCurrentWorkflow}
        onOpenSaveAs={handleOpenSaveAsModal}
        onImportJson={handleImportJson}
        onExportJson={handleExportJson}
        onSetDryRun={setDryRun}
        onRunPipeline={() => void handleRunPipeline()}
        onStopPipeline={handleStopPipeline}
        onToggleInspectHelp={() => {
          setTourActive(false);
          setInspectHelpActive((p) => !p);
        }}
        onStartTour={() => {
          setInspectHelpActive(false);
          setTourStep(0);
          setTourActive(true);
        }}
      />

      {pendingPause && (
        <div className="shrink-0 bg-amber-50 dark:bg-amber-950/50 border-b border-amber-200 dark:border-amber-800 px-4 py-2.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <PauseCircle size={18} className="text-amber-600 dark:text-amber-400 shrink-0" />
            <div className="min-w-0">
              <p className="text-xs font-semibold text-amber-900 dark:text-amber-100">
                Validation requise : {pendingPause.node.label}
              </p>
              <p className="text-[11px] text-amber-700 dark:text-amber-300 truncate">
                {pendingPause.node.config.prompt} · {pendingPause.input.count} élément(s) en attente
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                pendingPause.resolve(false);
                setPendingPause(null);
              }}
              className="px-3 py-1.5 rounded-lg border border-amber-300 dark:border-amber-700 text-xs font-medium text-amber-800 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/40"
            >
              Annuler
            </button>
            <button
              type="button"
              onClick={() => {
                pendingPause.resolve(true);
                setPendingPause(null);
              }}
              className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold"
            >
              Continuer le pipeline
            </button>
          </div>
        </div>
      )}

      <WorkflowPromptBar
        promptText={promptText}
        promptBarCollapsed={promptBarCollapsed}
        promptAddValidation={promptAddValidation}
        promptModeSimulation={promptModeSimulation}
        promptAutoAi={promptAutoAi}
        autoDistill={autoDistill}
        isAiResolving={isAiResolving}
        aiErrorMessage={aiErrorMessage}
        promptPreview={promptPreview}
        showPromptMapping={showPromptMapping}
        promptMappings={promptMappings}
        selectedUnknownSegment={selectedUnknownSegment}
        onChangePromptText={setPromptText}
        onToggleCollapsed={() =>
          setPromptBarCollapsed((prev) => {
            const next = !prev;
            writeBoolPref('kjl_wf_prompt_bar_collapsed_v1', next);
            return next;
          })
        }
        onChangeAddValidation={setPromptAddValidation}
        onChangeModeSimulation={setPromptModeSimulation}
        onToggleAutoAi={(checked) => {
          setPromptAutoAi(checked);
          writeBoolPref('kjl_wf_auto_ai_v1', checked);
        }}
        onToggleAutoDistill={(checked) => {
          setAutoDistill(checked);
          writeBoolPref('kjl_wf_auto_distill_v1', checked);
        }}
        onPreviewPrompt={(forceAi) => void handlePreviewPrompt(forceAi)}
        onApplyPrompt={(mode) => void applyGeneratedWorkflow(mode)}
        onSelectExample={(ex) => {
          setPromptText(ex);
          setAiErrorMessage(null);
          setPromptPreview(buildLocalPreviewForText(ex));
        }}
        onToggleShowMapping={() => setShowPromptMapping((v) => !v)}
        onDismissAiError={() => setAiErrorMessage(null)}
        onDismissPreview={() => setPromptPreview(null)}
        onDistillPreview={(preview) =>
          distillPreviewOrWorkflow(preview.prompt, preview.workflow, {
            keywords: preview.aiMetadata?.distillationKeywords || preview.prompt,
            source: preview.sourceMode === 'hybrid_ai' ? 'distilled_ai' : 'workflow_macro',
            confidence: preview.confidence,
          })
        }
        onSelectNodeId={setSelectedNodeId}
        onSelectUnknownSegment={(raw) => {
          setShowPromptMapping(true);
          setSelectedUnknownSegment(raw);
          addToast(
            `Segment non reconnu sélectionné: "${raw}". Choisis une action dans Mémoire & Mapping.`,
            'info'
          );
        }}
        onClearUnknownSegment={() => setSelectedUnknownSegment(null)}
        onAssignUnknownSegment={(segment, opt: PromptIntentOption) => {
          const next = [
            promptMappingRepository.createEmpty({
              keywords: segment,
              intent: opt.value,
              nodeType: opt.nodeType,
              configJson: opt.configJson || '',
              source: 'user_corrected',
              scope: 'segment',
            }),
            ...promptMappings,
          ];
          persistPromptMappings(next);
          addToast(`Règle apprise: "${segment}" → ${opt.label}`, 'success');
          setSelectedUnknownSegment(null);
        }}
        onSaveCurrentAsMacro={() =>
          distillPreviewOrWorkflow(promptText.trim() || workflow.name, workflow, {
            source: 'workflow_macro',
            confidence: 0.95,
          })
        }
        onAddEmptyRule={() =>
          persistPromptMappings([
            ...promptMappings,
            promptMappingRepository.createEmpty({ intent: 'filter', nodeType: 'logic_filter' }),
          ])
        }
        onUpdateRule={(idx, nextRule) => {
          const next = [...promptMappings];
          next[idx] = nextRule;
          persistPromptMappings(next);
        }}
        onDeleteRule={(ruleId) =>
          persistPromptMappings(promptMappings.filter((x) => x.id !== ruleId))
        }
        onExportMappings={handleExportMappings}
        onImportMappings={handleImportMappings}
      />

      {/* Main Split IDE Area */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {showPalette && (
          <WorkflowNodePalette
            isRefreshingContext={isRefreshingContext}
            onRefreshContext={() => void refreshLayersFromCad()}
            onAddNode={handleAddPaletteNode}
          />
        )}

        <div className="flex-1 flex flex-col min-w-0 min-h-0">
          <div className="flex-1 relative min-h-0">
            <WorkflowGraphCanvas
              workflowId={workflow.id}
              nodes={workflow.nodes}
              edges={workflow.edges}
              routingMode={workflow.routingMode || 'bezier'}
              selectedNodeId={selectedNodeId}
              selectedEdgeId={selectedEdgeId}
              nodeStates={nodeStates}
              edgeStates={edgeStates}
              isRunning={isRunning}
              onSelectNode={setSelectedNodeId}
              onSelectEdge={setSelectedEdgeId}
              onMoveNode={handleMoveNode}
              onConnectEdge={handleConnectEdge}
              onDeleteEdge={handleDeleteEdge}
              onDeleteNode={handleDeleteNode}
              onToggleDisableNode={handleToggleDisableNode}
              onQuickAddAfterNode={handleQuickAddAfterNode}
              onAutoLayout={() => setWorkflow((prev) => autoLayoutWorkflow(prev))}
              onToggleRoutingMode={() =>
                setWorkflow((prev) => ({
                  ...prev,
                  routingMode: prev.routingMode === 'orthogonal' ? 'bezier' : 'orthogonal',
                }))
              }
            />
          </div>

          <WorkflowLogsDrawer
            showLogsDrawer={showLogsDrawer}
            statsSummary={statsSummary}
            isConnected={isConnected}
            dryRun={dryRun}
            revertRecords={revertRecords}
            isReverting={isReverting}
            runLogs={runLogs}
            onToggleDrawer={() => setShowLogsDrawer((p) => !p)}
            onRevertChanges={() => void handleRevertChanges()}
          />
        </div>

        {selectedNode && (
          <WorkflowInspector
            node={selectedNode}
            execState={nodeStates[selectedNode.id]}
            drawingLayers={drawingLayers}
            drawingBlocks={drawingBlocks}
            linetypes={linetypes}
            isRefreshingContext={isRefreshingContext}
            onRefreshLayers={refreshLayersFromCad}
            onRefreshBlocks={refreshBlocksFromCad}
            onUpdateNode={handleUpdateNode}
            onUpdateConfig={handleUpdateConfig}
            onDeleteNode={handleDeleteNode}
            onQuickChainNext={handleQuickChainFromInspector}
            onClose={() => setSelectedNodeId(null)}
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

      {saveAsModal && (
        <WorkflowSaveAsModal
          modalState={saveAsModal}
          onChange={setSaveAsModal}
          onClose={() => setSaveAsModal(null)}
          onConfirm={handleConfirmSaveAs}
        />
      )}
    </div>
  );
};

export default WorkflowStudio;
