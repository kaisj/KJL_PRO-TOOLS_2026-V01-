import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Copy,
  CopyPlus,
  Download,
  FilePlus2,
  FolderOpen,
  GitBranch,
  Layers,
  PanelLeftClose,
  PanelLeftOpen,
  PauseCircle,
  Play,
  Plus,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  CornerDownLeft,
  Square,
  Star,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { CADService } from '../../../bridge';
import { readCachedJSON, writeCachedJSON } from '../../../utils/localCache';
import { workspaceStore } from '../../../utils/workspaceStore';
import { useToast } from '../../ToastContext';
import { SelectableBlockItem } from '../BlockNameSelector';
import { SelectableLayerItem } from '../LayerComboSelector';
import WorkflowGraphCanvas from './WorkflowGraphCanvas';
import {
  WorkflowHelpButton,
  WorkflowHotspotsOverlay,
  WorkflowSpotlightTour,
} from './WorkflowHelpSystem';
import { HELP_TOUR_STEPS } from './workflowHelpData';
import WorkflowInspector from './WorkflowInspector';
import { revertWorkflowChanges, runWorkflowPipeline } from './workflowRunner';
import {
  autoLayoutWorkflow,
  createWorkflowNode,
  WORKFLOW_NODE_CATALOG,
  WORKFLOW_TEMPLATES,
} from './workflowTemplates';
import {
  appendWorkflowIntoExisting,
  buildWorkflowFromPrompt,
  type WorkflowPromptPreview,
} from './workflowPromptParser';
import {
  NodeExecutionState,
  WorkflowDefinition,
  WorkflowEdge,
  WorkflowLogEntry,
  WorkflowNode,
  WorkflowNodeCategory,
  WorkflowNodeType,
  WorkflowPayload,
  WorkflowRevertRecord,
} from './workflowTypes';

interface WorkflowStudioProps {
  activeFile?: string;
  isConnected?: boolean;
  isActive?: boolean;
}

const STORAGE_KEY = 'kjl_workflows_saved_v1';

function cloneWorkflow(def: WorkflowDefinition): WorkflowDefinition {
  return {
    ...def,
    nodes: def.nodes.map((n) => ({ ...n, config: { ...(n.config || {}) } })),
    edges: def.edges.map((e) => ({ ...e })),
  };
}

function normalizeLayers(raw: unknown): SelectableLayerItem[] {
  if (!Array.isArray(raw)) return [];
  const out: SelectableLayerItem[] = [];
  for (const item of raw) {
    if (typeof item === 'string' && item.trim()) {
      out.push({ name: item.trim(), color: '7', visible: true });
    } else if (item && typeof item === 'object') {
      const rec = item as Record<string, unknown>;
      const name = String(rec.name ?? '').trim();
      if (!name) continue;
      out.push({
        name,
        color: rec.color !== undefined ? String(rec.color) : '7',
        linetype: typeof rec.linetype === 'string' ? rec.linetype : undefined,
        visible: rec.visible !== false,
        isFrozen: Boolean(rec.isFrozen),
      });
    }
  }
  return out;
}

function normalizeBlocks(raw: unknown): SelectableBlockItem[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((b): b is Record<string, unknown> => Boolean(b) && typeof b === 'object')
    .map((b) => ({
      name: String(b.name || b.blockName || '').trim(),
      count: typeof b.count === 'number' ? b.count : undefined,
      type: typeof b.type === 'string' ? b.type : undefined,
    }))
    .filter((b) => Boolean(b.name));
}

const CATEGORY_GROUPS: Array<{ id: WorkflowNodeCategory; label: string }> = [
  { id: 'source', label: 'Sources & Lecture' },
  { id: 'action', label: 'Actions AutoCAD' },
  { id: 'logic', label: 'Logique & Contrôle' },
  { id: 'output', label: 'Sorties & Livrables' },
];

const WorkflowStudio: React.FC<WorkflowStudioProps> = ({
  activeFile = '',
  isConnected = false,
  isActive = false,
}) => {
  const { addToast } = useToast();

  const [savedWorkflows, setSavedWorkflows] = useState<WorkflowDefinition[]>(() => {
    const stored = readCachedJSON<WorkflowDefinition[]>(STORAGE_KEY);
    return Array.isArray(stored) ? stored : [];
  });

  const [workflow, setWorkflow] = useState<WorkflowDefinition>(() =>
    cloneWorkflow(WORKFLOW_TEMPLATES[0])
  );
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(
    WORKFLOW_TEMPLATES[0].nodes[0]?.id || null
  );
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);

  // Palette, drawers & interactive help
  const [showPalette, setShowPalette] = useState(true);
  const [showTemplateMenu, setShowTemplateMenu] = useState(false);
  const [menuSearch, setMenuSearch] = useState('');
  const [promptText, setPromptText] = useState('');
  const [promptPreview, setPromptPreview] = useState<WorkflowPromptPreview | null>(null);
  const [promptAddValidation, setPromptAddValidation] = useState(true);
  const [promptModeSimulation, setPromptModeSimulation] = useState(false);
  const [showPromptMapping, setShowPromptMapping] = useState(false);
  const [selectedUnknownSegment, setSelectedUnknownSegment] = useState<string | null>(null);
  const [promptMappings, setPromptMappings] = useState<Array<{id:string; keywords:string; intent:string; nodeType:string; configJson:string; enabled:boolean}>>(() => {
    try {
      const raw = localStorage.getItem('kjl_wf_prompt_mappings_v1');
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch { return []; }
  });
  const [saveAsModal, setSaveAsModal] = useState<{
    source: WorkflowDefinition;
    name: string;
    category: string;
    description: string;
    isPinned: boolean;
  } | null>(null);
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

  // Pause operator confirmation
  const [pendingPause, setPendingPause] = useState<{
    node: WorkflowNode;
    input: WorkflowPayload;
    resolve: (ok: boolean) => void;
  } | null>(null);

  // CAD Context (layers, blocks, linetypes)
  const [drawingLayers, setDrawingLayers] = useState<SelectableLayerItem[]>([]);
  const [drawingBlocks, setDrawingBlocks] = useState<SelectableBlockItem[]>([]);
  const [linetypes, setLinetypes] = useState<string[]>(['ByLayer', 'ByBlock', 'Continuous']);
  const [isRefreshingContext, setIsRefreshingContext] = useState(false);

  const abortControllerRef = useRef<AbortController | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const templateMenuRef = useRef<HTMLDivElement>(null);

  const cacheSuffix = activeFile || 'default';

  const hydrateContext = useCallback(() => {
    const wsState = workspaceStore.getState();
    const matchesWs = !activeFile || wsState.cadFileName === activeFile;

    const layersData =
      (matchesWs ? workspaceStore.getSection('layers') : undefined) ??
      readCachedJSON<unknown[]>(`kjl_opt_layers_${cacheSuffix}`);
    setDrawingLayers(normalizeLayers(layersData));

    const blocksData =
      (matchesWs ? workspaceStore.getSection('blockCounter') : undefined) ??
      readCachedJSON<unknown[]>(`kjl_opt_block_list_${cacheSuffix}`);
    setDrawingBlocks(normalizeBlocks(blocksData));

    const wsLinetypes = matchesWs ? workspaceStore.getSection('linetypes') : undefined;
    if (Array.isArray(wsLinetypes) && wsLinetypes.length > 0) {
      setLinetypes(
        Array.from(
          new Set([
            'ByLayer',
            'ByBlock',
            ...wsLinetypes.filter((lt): lt is string => typeof lt === 'string' && lt.trim().length > 0),
          ])
        )
      );
    }
  }, [activeFile, cacheSuffix]);

  useEffect(() => {
    if (isActive) hydrateContext();
  }, [isActive, hydrateContext]);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (templateMenuRef.current && !templateMenuRef.current.contains(e.target as Node)) {
        setShowTemplateMenu(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, []);

  const refreshLayersFromCad = async () => {
    setIsRefreshingContext(true);
    try {
      const [layersRaw, linetypesRaw] = await Promise.all([
        CADService.fetchLayers(),
        CADService.getLinetypes().catch(() => []),
      ]);
      const norm = normalizeLayers(layersRaw);
      setDrawingLayers(norm);
      if (Array.isArray(layersRaw) && layersRaw.length > 0) {
        writeCachedJSON(`kjl_opt_layers_${cacheSuffix}`, layersRaw);
        workspaceStore.updateSection('layers', layersRaw, activeFile);
      }
      if (Array.isArray(linetypesRaw) && linetypesRaw.length > 0) {
        const clean = linetypesRaw.filter(
          (lt): lt is string => typeof lt === 'string' && lt.trim().length > 0
        );
        setLinetypes(Array.from(new Set(['ByLayer', 'ByBlock', ...clean])));
        workspaceStore.updateSection('linetypes', clean, activeFile);
      }
      addToast(`${norm.length} calque(s) actualisé(s).`, 'success');
    } catch (err: unknown) {
      addToast(`Actualisation impossible : ${err instanceof Error ? err.message : String(err)}`, 'error');
    } finally {
      setIsRefreshingContext(false);
    }
  };

  const refreshBlocksFromCad = async () => {
    setIsRefreshingContext(true);
    try {
      const res = await CADService.scanBlocks({ includeXrefs: false });
      const list = Array.isArray(res) ? res : Array.isArray(res?.blocks) ? res.blocks : [];
      const norm = normalizeBlocks(list);
      setDrawingBlocks(norm);
      if (list.length > 0) {
        writeCachedJSON(`kjl_opt_block_list_${cacheSuffix}`, list);
        workspaceStore.updateSection('blockCounter', list, activeFile);
      }
      addToast(`${norm.length} bloc(s) scanné(s).`, 'success');
    } catch (err: unknown) {
      addToast(`Scan blocs impossible : ${err instanceof Error ? err.message : String(err)}`, 'error');
    } finally {
      setIsRefreshingContext(false);
    }
  };

  const resetExecutionVisuals = () => {
    setNodeStates({});
    setEdgeStates({});
  };

  const loadWorkflowDefinition = (def: WorkflowDefinition) => {
    const cloned = cloneWorkflow(def);
    setWorkflow(cloned);
    setSelectedNodeId(cloned.nodes[0]?.id || null);
    setSelectedEdgeId(null);
    resetExecutionVisuals();
    setRunLogs([]);
    setRevertRecords([]);
    setShowTemplateMenu(false);
  };

  const handleSaveCurrentWorkflow = () => {
    const isBuiltInTemplate = workflow.isTemplate;
    if (isBuiltInTemplate) {
      handleOpenSaveAsModal(workflow, false);
      return;
    }
    const targetId = workflow.id || `wf_${Date.now().toString(36)}`;

    const toSave: WorkflowDefinition = {
      ...cloneWorkflow(workflow),
      id: targetId,
      isTemplate: false,
      updatedAt: new Date().toISOString(),
    };

    const nextList = [
      toSave,
      ...savedWorkflows.filter((w) => w.id !== targetId),
    ];
    setSavedWorkflows(nextList);
    setWorkflow(toSave);
    writeCachedJSON(STORAGE_KEY, nextList);
    addToast(`Workflow « ${toSave.name} » enregistré.`, 'success');
  };

  const handleOpenSaveAsModal = (sourceDef: WorkflowDefinition = workflow, appendCopySuffix = true) => {
    const baseName = sourceDef.name.trim() || 'Nouveau Pipeline CAD';
    const nextName =
      appendCopySuffix && !sourceDef.isTemplate ? `${baseName} (copie)` : baseName;
    setSaveAsModal({
      source: cloneWorkflow(sourceDef),
      name: nextName,
      category: sourceDef.category || 'Personnalisé',
      description: sourceDef.description || '',
      isPinned: Boolean(sourceDef.isPinned ?? true),
    });
    setShowTemplateMenu(false);
  };

  const handleConfirmSaveAs = (alsoExportJson = false) => {
    if (!saveAsModal) return;
    const cleanName = saveAsModal.name.trim();
    if (!cleanName) {
      addToast('Donnez un nom au pipeline avant de l’enregistrer.', 'warning');
      return;
    }

    const newId = `wf_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
    const savedCopy: WorkflowDefinition = {
      ...cloneWorkflow(saveAsModal.source),
      id: newId,
      name: cleanName,
      category: saveAsModal.category.trim() || 'Personnalisé',
      description: saveAsModal.description.trim(),
      isTemplate: false,
      isPinned: saveAsModal.isPinned,
      updatedAt: new Date().toISOString(),
    };

    const nextList = [savedCopy, ...savedWorkflows];
    setSavedWorkflows(nextList);
    setWorkflow(savedCopy);
    writeCachedJSON(STORAGE_KEY, nextList);
    setSaveAsModal(null);
    addToast(`Pipeline « ${cleanName} » enregistré sous votre bibliothèque réutilisable.`, 'success');

    if (alsoExportJson) {
      const blob = new Blob([JSON.stringify(savedCopy, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${cleanName.replace(/[^\w\-]+/g, '_') || 'workflow'}.kjlflow.json`;
      a.click();
      URL.revokeObjectURL(url);
    }
  };

  const handleTogglePinSavedWorkflow = (id: string) => {
    const nextList = savedWorkflows.map((w) =>
      w.id === id ? { ...w, isPinned: !w.isPinned } : w
    );
    setSavedWorkflows(nextList);
    if (workflow.id === id) {
      setWorkflow((prev) => ({ ...prev, isPinned: !prev.isPinned }));
    }
    writeCachedJSON(STORAGE_KEY, nextList);
  };

  const persistPromptMappings = (next: typeof promptMappings) => {
    setPromptMappings(next);
    try { localStorage.setItem('kjl_wf_prompt_mappings_v1', JSON.stringify(next)); } catch {}
  };

  const PROMPT_INTENT_OPTIONS: Array<{ value: string; label: string; nodeType: string; configJson?: string }> = [
    { value: 'source_select', label: 'Source: Sélection AutoCAD', nodeType: 'source_select_cad' },
    { value: 'source_query', label: 'Source: Requête entités DWG', nodeType: 'source_query_entities' },
    { value: 'source_scan_blocks', label: 'Source: Scanner les blocs', nodeType: 'source_scan_blocks' },
    { value: 'source_layers', label: 'Source: Lire calques / Métré', nodeType: 'source_fetch_layers' },
    { value: 'filter', label: 'Logique: Filtrer contexte', nodeType: 'logic_filter' },
    { value: 'condition', label: 'Logique: Condition / branche', nodeType: 'logic_condition' },
    { value: 'pause', label: 'Logique: Validation manuelle', nodeType: 'logic_pause' },
    { value: 'transform', label: 'Action: Transformer (copier/déplacer/miroir/effacer)', nodeType: 'action_transform_handles', configJson: '{"transformMode":"erase"}' },
    { value: 'cleanup', label: 'Action: Nettoyage DWG', nodeType: 'action_drawing_cleanup' },
    { value: 'purge_blocks', label: 'Action: Purger blocs inutilisés', nodeType: 'action_purge_blocks' },
    { value: 'replace_blocks', label: 'Action: Remplacer blocs', nodeType: 'action_replace_blocks' },
    { value: 'cad_command', label: 'Action: Commande AutoCAD', nodeType: 'action_cad_command', configJson: '{"command":"_.LINE","selectionMode":"none"}' },
    { value: 'zoom', label: 'Sortie: Zoom AutoCAD', nodeType: 'output_zoom_entities' },
    { value: 'export', label: 'Sortie: Export Excel/CSV (coordonnées)', nodeType: 'output_export_excel', configJson: '{"exportProfile":"coordinates","format":"xlsx"}' },
    { value: 'cad_table', label: 'Sortie: Tableau AutoCAD', nodeType: 'output_cad_table' },
    { value: 'summary', label: 'Sortie: Bilan / synthèse', nodeType: 'output_summary_report' },
    { value: 'takeoff', label: 'Action: Métré & MLeaders', nodeType: 'action_sync_takeoff_mleaders' },
  ];

  const handlePreviewPrompt = () => {
    const trimmed = promptText.trim();
    if (!trimmed) {
      addToast('Saisissez une commande de workflow à analyser.', 'warning');
      return;
    }
    const preview = buildWorkflowFromPrompt({
      prompt: trimmed,
      addValidationBeforeDestructive: promptAddValidation,
      currentWorkflow: workflow,
      customMappings: promptMappings.map(m => ({...m, enabled: m.enabled !== false})),
    });
    setPromptPreview(preview);
    if (preview.warnings.length > 0) addToast(`Aperçu généré avec ${preview.warnings.length} avertissement(s).`, 'warning');
    else addToast('Aperçu du workflow généré.', 'success');
  };

  const applyGeneratedWorkflow = (mode: 'replace' | 'insert') => {
    const trimmed = promptText.trim();
    if (!trimmed) {
      addToast('Saisissez une commande de workflow.', 'warning');
      return;
    }
    const preview = buildWorkflowFromPrompt({
      prompt: trimmed,
      addValidationBeforeDestructive: promptAddValidation,
      currentWorkflow: workflow,
      customMappings: promptMappings.map(m => ({...m, enabled: m.enabled !== false})),
    });
    setPromptPreview(preview);

    if (mode === 'replace') {
      setWorkflow(preview.workflow);
      setSelectedNodeId(preview.workflow.nodes[0]?.id || null);
      setSelectedEdgeId(null);
      resetExecutionVisuals();
      setRunLogs([]);
      setRevertRecords([]);
    } else {
      const merged = appendWorkflowIntoExisting(workflow, preview.workflow);
      setWorkflow(merged);
      const insertedId = merged.nodes[merged.nodes.length - preview.workflow.nodes.length]?.id || null;
      setSelectedNodeId(insertedId);
      setSelectedEdgeId(null);
    }

    if (promptModeSimulation) setDryRun(true);
    addToast(mode === 'replace' ? 'Workflow généré depuis la commande.' : 'Workflow généré et inséré dans le graphe.', 'success');
  };

  const handleInsertSavedIntoCanvas = (snippet: WorkflowDefinition) => {
    if (snippet.nodes.length === 0) return;
    const minSrcX = Math.min(...snippet.nodes.map((n) => n.x));
    const minSrcY = Math.min(...snippet.nodes.map((n) => n.y));
    const maxCurrX =
      workflow.nodes.length > 0 ? Math.max(...workflow.nodes.map((n) => n.x)) + 340 : 80;
    const baseY = workflow.nodes.length > 0 ? Math.min(...workflow.nodes.map((n) => n.y)) : 140;

    const idMap = new Map<string, string>();
    const stamp = Date.now().toString(36);
    const clonedNodes: WorkflowNode[] = snippet.nodes.map((n, idx) => {
      const newId = `node_${stamp}_${idx}_${Math.random().toString(36).slice(2, 5)}`;
      idMap.set(n.id, newId);
      return {
        ...n,
        id: newId,
        x: Math.round((maxCurrX + (n.x - minSrcX)) / 20) * 20,
        y: Math.round((baseY + (n.y - minSrcY)) / 20) * 20,
        config: { ...(n.config || {}) },
      };
    });

    const clonedEdges: WorkflowEdge[] = snippet.edges
      .filter((e) => idMap.has(e.source) && idMap.has(e.target))
      .map((e, idx) => ({
        ...e,
        id: `edge_${stamp}_${idx}_${Math.random().toString(36).slice(2, 5)}`,
        source: idMap.get(e.source)!,
        target: idMap.get(e.target)!,
      }));

    setWorkflow((prev) => ({
      ...prev,
      nodes: [...prev.nodes, ...clonedNodes],
      edges: [...prev.edges, ...clonedEdges],
      updatedAt: new Date().toISOString(),
    }));
    if (clonedNodes[0]) setSelectedNodeId(clonedNodes[0].id);
    setShowTemplateMenu(false);
    addToast(
      `« ${snippet.name} » inséré dans le graphe (+${clonedNodes.length} étapes).`,
      'success'
    );
  };

  const handleDeleteSavedWorkflow = (id: string) => {
    const nextList = savedWorkflows.filter((w) => w.id !== id);
    setSavedWorkflows(nextList);
    writeCachedJSON(STORAGE_KEY, nextList);
    addToast('Workflow supprimé.', 'info');
  };

  const handleNewBlankWorkflow = () => {
    const blank: WorkflowDefinition = {
      id: `wf_${Date.now().toString(36)}`,
      name: 'Nouveau Pipeline CAD',
      description: 'Pipeline personnalisé',
      routingMode: 'bezier',
      nodes: [createWorkflowNode('source_query_entities', 120, 180)],
      edges: [],
      updatedAt: new Date().toISOString(),
    };
    loadWorkflowDefinition(blank);
  };

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify(workflow, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${workflow.name.replace(/[^\w\-]+/g, '_') || 'workflow'}.kjlflow.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportJson = (ev: React.ChangeEvent<HTMLInputElement>) => {
    const file = ev.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || '{}'));
        if (!Array.isArray(parsed?.nodes) || !Array.isArray(parsed?.edges)) {
          throw new Error('Structure de workflow invalide.');
        }
        loadWorkflowDefinition({
          id: `wf_${Date.now().toString(36)}`,
          name: String(parsed.name || file.name.replace(/\.json$/i, '')),
          description: String(parsed.description || ''),
          routingMode: parsed.routingMode === 'orthogonal' ? 'orthogonal' : 'bezier',
          nodes: parsed.nodes,
          edges: parsed.edges,
          updatedAt: new Date().toISOString(),
          isTemplate: false,
        });
        addToast(`Workflow importé : ${file.name}`, 'success');
      } catch (err: unknown) {
        addToast(`Import impossible : ${err instanceof Error ? err.message : String(err)}`, 'error');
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
          (e) =>
            e.source === sourceId &&
            e.sourcePort === sourcePort &&
            e.target === targetId
        );
        if (exists) return prev;
        const newEdge: WorkflowEdge = {
          id: `edge_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
          source: sourceId,
          sourcePort,
          target: targetId,
          targetPort: 'in',
        };
        return {
          ...prev,
          edges: [...prev.edges, newEdge],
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
      nodes: prev.nodes.map((n) =>
        n.id === nodeId ? { ...n, disabled: !n.disabled } : n
      ),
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
        simulationContext: {
          layers: drawingLayers,
          blocks: drawingBlocks,
        },
        signal: controller.signal,
        onNodeState: (nodeId, state) => {
          setNodeStates((prev) => ({ ...prev, [nodeId]: state }));
        },
        onEdgeState: (edgeId, status) => {
          setEdgeStates((prev) => ({ ...prev, [edgeId]: status }));
        },
        onLog: (entry) => {
          setRunLogs((prev) => [...prev, entry]);
        },
        onPauseRequest: (node, input) =>
          new Promise<boolean>((resolve) => {
            setPendingPause({ node, input, resolve });
          }),
        onRevertRecord: (rec) => {
          setRevertRecords((prev) => [...prev, rec]);
        },
      });

      if (result.aborted) {
        addToast('Exécution du workflow arrêtée.', 'info');
      } else if (result.success) {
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
    const done = vals.filter((s) => s.status === 'success').length;
    const errors = vals.filter((s) => s.status === 'error').length;
    return { done, errors, total: workflow.nodes.length };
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
      const port: 'out' | 'true' | 'false' =
        src?.type === 'logic_condition' ? 'true' : 'out';
      handleQuickAddAfterNode(sourceNodeId, port, nextType);
    },
    [workflow.nodes]
  );

  return (
    <div className="h-full w-full flex flex-col bg-slate-50 dark:bg-slate-950 overflow-hidden">
      {/* Top Studio Header */}
      <header className="shrink-0 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => setShowPalette((p) => !p)}
            title={showPalette ? 'Masquer la palette' : 'Afficher la palette'}
            className="p-2 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            {showPalette ? <PanelLeftClose size={15} /> : <PanelLeftOpen size={15} />}
          </button>

          <div className="flex items-center gap-2 min-w-0">
            <GitBranch size={17} className="text-emerald-500 shrink-0" />
            <input
              value={workflow.name}
              onChange={(e) =>
                setWorkflow((prev) => ({ ...prev, name: e.target.value }))
              }
              className="bg-transparent border border-transparent hover:border-slate-200 dark:hover:border-slate-800 focus:border-emerald-500 focus:bg-slate-50 dark:focus:bg-slate-950 rounded-lg px-2 py-1 text-sm font-semibold text-slate-900 dark:text-white focus:outline-none min-w-[180px] max-w-[280px]"
            />
          </div>

          <span className="hidden xl:inline text-xs font-mono tabular-nums text-slate-400 dark:text-slate-500 whitespace-nowrap">
            {workflow.nodes.length} étapes · {workflow.edges.length} liens
            {activeFile ? ` · ${activeFile}` : ''}
          </span>
        </div>

        {/* Right Toolbar Actions */}
        <div className="flex items-center gap-2 flex-wrap">
          {/* Templates & Saved Dropdown */}
          <div ref={templateMenuRef} data-wf-help="templates" className="relative">
            <button
              type="button"
              onClick={() => setShowTemplateMenu((p) => !p)}
              className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 hover:border-emerald-500 text-xs font-medium text-slate-700 dark:text-slate-200 flex items-center gap-1.5 whitespace-nowrap transition-colors"
            >
              <FolderOpen size={14} className="text-emerald-500" />
              Modèles & Pipelines
              <ChevronDown size={13} />
            </button>

            {showTemplateMenu && (
              <div className="absolute left-0 mt-1.5 w-96 max-w-[calc(100vw-2rem)] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-2xl z-50 overflow-hidden">
                <div className="p-2.5 bg-slate-50 dark:bg-slate-950 border-b border-slate-100 dark:border-slate-800 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                      Bibliothèque & Modèles réutilisables
                    </span>
                    <button
                      type="button"
                      onClick={handleNewBlankWorkflow}
                      className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400 hover:underline flex items-center gap-1"
                    >
                      <FilePlus2 size={12} />
                      Nouveau vierge
                    </button>
                  </div>
                  <div className="relative">
                    <Search size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      value={menuSearch}
                      onChange={(e) => setMenuSearch(e.target.value)}
                      placeholder="Filtrer par nom ou catégorie..."
                      className="w-full pl-7 pr-2.5 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-800 dark:text-slate-200 focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                </div>

                {savedWorkflows.length > 0 && (
                  <>
                    <div className="px-3 py-1.5 bg-slate-50/70 dark:bg-slate-950/70 border-b border-slate-100 dark:border-slate-800">
                      <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                        Mes pipelines enregistrés ({savedWorkflows.length})
                      </span>
                    </div>
                    <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-52 overflow-y-auto">
                      {[...savedWorkflows]
                        .sort((a, b) => Number(Boolean(b.isPinned)) - Number(Boolean(a.isPinned)))
                        .filter((sw) => {
                          const q = menuSearch.trim().toLowerCase();
                          if (!q) return true;
                          return (
                            sw.name.toLowerCase().includes(q) ||
                            (sw.category || '').toLowerCase().includes(q) ||
                            (sw.description || '').toLowerCase().includes(q)
                          );
                        })
                        .map((sw) => (
                          <div
                            key={sw.id}
                            className="px-3 py-2 flex items-center justify-between gap-2 hover:bg-slate-50 dark:hover:bg-slate-800/60"
                          >
                            <button
                              type="button"
                              onClick={() => loadWorkflowDefinition(sw)}
                              className="flex-1 min-w-0 text-left"
                            >
                              <div className="flex items-center gap-1.5">
                                {sw.isPinned && (
                                  <Star size={11} className="text-amber-500 fill-amber-500 shrink-0" />
                                )}
                                <p className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">
                                  {sw.name}
                                </p>
                              </div>
                              <p className="text-[10.5px] font-mono text-slate-400 truncate">
                                {sw.category || 'Personnalisé'} · {sw.nodes.length} étapes
                              </p>
                            </button>
                            <div className="flex items-center gap-0.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => handleTogglePinSavedWorkflow(sw.id)}
                                title={sw.isPinned ? 'Retirer des favoris' : 'Épingler en favori'}
                                className={`p-1 rounded transition-colors ${
                                  sw.isPinned
                                    ? 'text-amber-500 hover:bg-amber-500/10'
                                    : 'text-slate-400 hover:text-amber-500'
                                }`}
                              >
                                <Star size={12} />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleInsertSavedIntoCanvas(sw)}
                                title="Réutiliser : insérer dans le graphe courant"
                                className="p-1 rounded text-slate-400 hover:text-emerald-500"
                              >
                                <Plus size={12} />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleOpenSaveAsModal(sw, true)}
                                title="Dupliquer / Sauvegarder sous…"
                                className="p-1 rounded text-slate-400 hover:text-sky-500"
                              >
                                <Copy size={12} />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteSavedWorkflow(sw.id)}
                                title="Supprimer"
                                className="p-1 rounded text-slate-400 hover:text-red-500"
                              >
                                <Trash2 size={12} />
                              </button>
                            </div>
                          </div>
                        ))}
                    </div>
                  </>
                )}

                <div className="px-3 py-1.5 bg-slate-50/70 dark:bg-slate-950/70 border-y border-slate-100 dark:border-slate-800">
                  <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                    Modèles prêts à l’emploi ({WORKFLOW_TEMPLATES.length})
                  </span>
                </div>
                <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-56 overflow-y-auto">
                  {WORKFLOW_TEMPLATES.filter((tpl) => {
                    const q = menuSearch.trim().toLowerCase();
                    if (!q) return true;
                    return (
                      tpl.name.toLowerCase().includes(q) ||
                      (tpl.category || '').toLowerCase().includes(q) ||
                      (tpl.description || '').toLowerCase().includes(q)
                    );
                  }).map((tpl) => (
                    <div
                      key={tpl.id}
                      className="px-3 py-2 flex items-start justify-between gap-2 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors"
                    >
                      <button
                        type="button"
                        onClick={() => loadWorkflowDefinition(tpl)}
                        className="flex-1 min-w-0 text-left"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">
                            {tpl.name}
                          </span>
                          <span className="text-[10px] font-mono text-slate-400 shrink-0">
                            {tpl.nodes.length} nœuds
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-2">
                          {tpl.description}
                        </p>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleInsertSavedIntoCanvas(tpl)}
                        title="Insérer ce modèle dans le graphe courant"
                        className="p-1 mt-0.5 rounded text-slate-400 hover:text-emerald-500 shrink-0"
                      >
                        <Plus size={12} />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div data-wf-help="save-share" className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleSaveCurrentWorkflow}
              title="Enregistrer le pipeline actif"
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-emerald-500 text-xs font-medium text-slate-700 dark:text-slate-200 flex items-center gap-1.5 whitespace-nowrap transition-colors"
            >
              <Save size={13} />
              Sauvegarder
            </button>

            <button
              type="button"
              onClick={() => handleOpenSaveAsModal(workflow, true)}
              title="Sauvegarder sous un nouveau nom pour réutiliser plus tard"
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-sky-500 text-xs font-medium text-slate-700 dark:text-slate-200 flex items-center gap-1.5 whitespace-nowrap transition-colors"
            >
              <CopyPlus size={13} className="text-sky-500" />
              Sauvegarder sous…
            </button>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              title="Importer un fichier .kjlflow.json"
              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-emerald-500 text-slate-600 dark:text-slate-300 transition-colors"
            >
              <Upload size={14} />
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,.kjlflow.json"
              onChange={handleImportJson}
              className="hidden"
            />

            <button
              type="button"
              onClick={handleExportJson}
              title="Exporter en JSON (.kjlflow.json)"
              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-emerald-500 text-slate-600 dark:text-slate-300 transition-colors"
            >
              <Download size={14} />
            </button>
          </div>

          {/* Dry-Run vs Real Mode Segmented Switch */}
          <div
            data-wf-help="exec-mode"
            className="flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800"
          >
            <button
              type="button"
              onClick={() => setDryRun(true)}
              className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                dryRun
                  ? 'bg-white dark:bg-slate-800 text-amber-600 dark:text-amber-400 shadow-sm'
                  : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              Simulation
            </button>
            <button
              type="button"
              onClick={() => setDryRun(false)}
              className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                !dryRun
                  ? 'bg-white dark:bg-slate-800 text-emerald-600 dark:text-emerald-400 shadow-sm'
                  : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              AutoCAD Réel
            </button>
          </div>

          {/* Primary Execute / Stop CTA */}
          <div data-wf-help="run-btn">
            {isRunning ? (
              <button
                type="button"
                onClick={handleStopPipeline}
                className="px-4 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors"
              >
                <Square size={13} />
                Arrêter
              </button>
            ) : (
              <button
                type="button"
                onClick={handleRunPipeline}
                disabled={workflow.nodes.length === 0}
                className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shadow-sm disabled:opacity-50 transition-colors"
              >
                <Play size={13} />
                {dryRun ? 'Simuler' : 'Exécuter'}
              </button>
            )}
          </div>

          {/* Unified Interactive Help Widget */}
          <WorkflowHelpButton
            inspectHelpActive={inspectHelpActive}
            tourActive={tourActive}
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
        </div>
      </header>

      {/* Pause Operator Banner */}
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

      {/* Prompt-to-workflow command bar */}
      <div className="shrink-0 border-b border-slate-200 dark:border-slate-800 bg-gradient-to-r from-emerald-50/70 via-white to-white dark:from-emerald-950/20 dark:via-slate-900 dark:to-slate-900 px-4 py-2.5">
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2 min-w-0">
              <Sparkles size={14} className="text-emerald-500 shrink-0" />
              <p className="text-xs font-semibold text-slate-800 dark:text-slate-100">Commande workflow (texte → graphe)</p>
              <span className="text-[11px] text-slate-400 hidden md:inline">Ex: sélectionné, blocks "Pt", export coordonnées vers excel</span>
            </div>
            <div className="flex items-center gap-3 text-[11px] text-slate-600 dark:text-slate-300">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input type="checkbox" checked={promptAddValidation} onChange={(e) => setPromptAddValidation(e.target.checked)} />
                Validation avant actions risquées
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input type="checkbox" checked={promptModeSimulation} onChange={(e) => setPromptModeSimulation(e.target.checked)} />
                Passer en simulation
              </label>
            </div>
          </div>

          <div className="flex items-stretch gap-2">
            <textarea
              value={promptText}
              onChange={(e) => setPromptText(e.target.value)}
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                  e.preventDefault();
                  applyGeneratedWorkflow('replace');
                }
              }}
              rows={2}
              placeholder={"Tapez une suite d'actions... ex: sélectionné, blocks \"Pt\", export coordonnées vers excel"}
              className="flex-1 min-w-0 bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-500 resize-y"
            />
            <div className="flex flex-col gap-2 shrink-0">
              <button type="button" onClick={handlePreviewPrompt} className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-emerald-500 text-xs font-medium text-slate-700 dark:text-slate-200">Aperçu</button>
              <div className="flex gap-2">
                <button type="button" onClick={() => applyGeneratedWorkflow('insert')} className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-emerald-500 text-xs font-medium text-slate-700 dark:text-slate-200">Insérer</button>
                <button type="button" onClick={() => applyGeneratedWorkflow('replace')} className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1.5">
                  <CornerDownLeft size={13} /> Générer
                </button>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[10px] text-slate-400">Exemples:</span>
            <button type="button" onClick={() => setShowPromptMapping(v=>!v)} className="px-2 py-1 rounded-md border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 hover:border-emerald-400 text-[10px] text-emerald-700 dark:text-emerald-300">
              {showPromptMapping ? 'Masquer Mapping MVP' : 'Mapping MVP'}
            </button>
            {[
              'sélectionné, blocks "Pt", export coordonnées vers excel',
              'scanner blocs, filtrer "Borne*", exporter excel',
              'sélectionné, effacer',
              'requête entités calque 0, modifier propriétés calque KJL_STANDARD, zoom',
            ].map((ex) => (
              <button
                key={ex}
                type="button"
                onClick={() => { setPromptText(ex); setPromptPreview(buildWorkflowFromPrompt({ prompt: ex, addValidationBeforeDestructive: promptAddValidation, currentWorkflow: workflow })); }}
                className="px-2 py-1 rounded-md border border-slate-200 dark:border-slate-800 bg-white/80 dark:bg-slate-950/50 hover:border-emerald-400 text-[10px] text-slate-600 dark:text-slate-300"
                title={ex}
              >
                {ex.length > 52 ? ex.slice(0, 52) + '…' : ex}
              </button>
            ))}
          </div>

          {showPromptMapping && (
            <div className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-white/90 dark:bg-slate-950/60 p-3 space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div>
                  <p className="text-[11px] font-semibold text-slate-800 dark:text-slate-100">Mapping MVP (apprentissage des commandes texte)</p>
                  <p className="text-[10px] text-slate-500">Clique un chip <span className="text-rose-500 font-medium">Non reconnu</span> puis assigne-lui une action. Les règles sont stockées localement (MVP).</p>
                </div>
                <button type="button" onClick={() => persistPromptMappings([...promptMappings, { id:`map_${Date.now()}`, keywords:'', intent:'filter', nodeType:'logic_filter', configJson:'', enabled:true }])} className="px-2 py-1 rounded-md border border-emerald-300 text-[10px] text-emerald-700 hover:bg-emerald-50">+ Règle</button>
              </div>

              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 p-2 space-y-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <p className="text-[10px] text-slate-600 dark:text-slate-300">
                    Segment sélectionné : <span className="font-semibold text-slate-800 dark:text-slate-100">{selectedUnknownSegment || 'Aucun (clique un chip rouge "Non reconnu")'}</span>
                  </p>
                  {selectedUnknownSegment && (
                    <button type="button" onClick={() => setSelectedUnknownSegment(null)} className="text-[10px] text-slate-400 hover:text-slate-600">Effacer</button>
                  )}
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <select
                    defaultValue="export"
                    onChange={(e) => {
                      if (!selectedUnknownSegment) return;
                      const opt = PROMPT_INTENT_OPTIONS.find(o => o.value === e.target.value);
                      if (!opt) return;
                      const next = [...promptMappings, { id:`map_${Date.now()}`, keywords:selectedUnknownSegment, intent:opt.value, nodeType:opt.nodeType, configJson: opt.configJson || '', enabled:true }];
                      persistPromptMappings(next);
                      addToast(`Règle ajoutée: "${selectedUnknownSegment}" → ${opt.label}`, 'success');
                      setSelectedUnknownSegment(null);
                    }}
                    className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded px-2 py-1 text-[10px] min-w-[280px]"
                    disabled={!selectedUnknownSegment}
                  >
                    <option value="export">Assigner ?? (choisir une action)</option>
                    {PROMPT_INTENT_OPTIONS.map(opt => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
                  </select>
                  <span className="text-[10px] text-slate-400">Astuce : tu peux ensuite modifier la règle (mots-clés / config JSON) ci-dessous.</span>
                </div>
              </div>

              <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
                {promptMappings.length === 0 && <p className="text-[10px] text-slate-400">Aucune règle personnalisée. Ajoute par ex. mots-clés «coordonnées points» → Export coordonnées.</p>}
                {promptMappings.map((m, idx) => (
                  <div key={m.id} className="grid grid-cols-12 gap-2 items-center">
                    <input value={m.keywords} onChange={(e)=>{ const next=[...promptMappings]; next[idx]={...m, keywords:e.target.value}; persistPromptMappings(next); }} placeholder="mots-clés (ex: coordonnées, xyz, points)" className="col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded px-2 py-1 text-[10px]" />
                    <select value={m.intent} onChange={(e)=>{ const opt = PROMPT_INTENT_OPTIONS.find(o=>o.value===e.target.value); const next=[...promptMappings]; next[idx]={...m, intent:e.target.value, nodeType: opt?.nodeType || m.nodeType, configJson: m.configJson || opt?.configJson || '' }; persistPromptMappings(next); }} className="col-span-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded px-2 py-1 text-[10px]">
                      {PROMPT_INTENT_OPTIONS.map(opt=> <option key={opt.value} value={opt.value}>{opt.label}</option>)}
                    </select>
                    <input value={m.configJson} onChange={(e)=>{ const next=[...promptMappings]; next[idx]={...m, configJson:e.target.value}; persistPromptMappings(next); }} placeholder='config JSON (ex: {"exportProfile":"coordinates"})' className="col-span-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded px-2 py-1 text-[10px] font-mono" />
                    <label className="col-span-1 text-[10px] inline-flex items-center gap-1"><input type="checkbox" checked={m.enabled !== false} onChange={(e)=>{ const next=[...promptMappings]; next[idx]={...m, enabled:e.target.checked}; persistPromptMappings(next); }} />Actif</label>
                    <button type="button" onClick={()=>persistPromptMappings(promptMappings.filter(x=>x.id!==m.id))} className="col-span-1 text-[10px] text-rose-500 hover:underline">Suppr.</button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {promptPreview && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white/80 dark:bg-slate-950/50 p-2.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] font-medium text-slate-700 dark:text-slate-200">
                  Aperçu: {promptPreview.workflow.nodes.length} étape(s) · {promptPreview.recognizedCount} reconnue(s)
                </p>
                <button type="button" onClick={() => setPromptPreview(null)} className="text-[10px] text-slate-400 hover:text-slate-600">Masquer</button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {promptPreview.chips.map((chip, idx) => (
                  <button
                    key={`${chip.label}-${idx}`}
                    type="button"
                    onClick={() => {
                      if (chip.nodeId) { setSelectedNodeId(chip.nodeId); return; }
                      if (chip.status === 'unknown') {
                        const raw = (chip.detail || chip.label).replace(/^Non reconnu\s*:\s*/i, '').trim();
                        setShowPromptMapping(true);
                        setSelectedUnknownSegment(raw);
                        addToast(`Segment non reconnu sélectionné: "${raw}". Choisis une action dans Mapping MVP.`, 'info');
                      }
                    }}
                    className={`px-2 py-1 rounded-md border text-[10px] ${
                      chip.status === 'ok'
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/30 dark:text-emerald-300 dark:border-emerald-800'
                        : chip.status === 'warning'
                          ? 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/30 dark:text-amber-300 dark:border-amber-800'
                          : 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/30 dark:text-rose-300 dark:border-rose-800'
                    }`}
                    title={chip.detail || chip.label}
                  >
                    {chip.label}
                  </button>
                ))}
              </div>
              {promptPreview.warnings.length > 0 && (
                <div className="text-[10px] text-amber-700 dark:text-amber-300 space-y-0.5">
                  {promptPreview.warnings.slice(0, 4).map((w, i) => <div key={i}>? {w}</div>)}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Main Split IDE Area */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Left Palette */}
        {showPalette && (
          <aside
            data-wf-help="palette"
            className="w-60 shrink-0 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 flex flex-col overflow-hidden"
          >
            <div className="px-3 py-2.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                Blocs de traitement
              </span>
              <button
                type="button"
                onClick={refreshLayersFromCad}
                disabled={isRefreshingContext}
                title="Synchroniser calques et blocs du DWG"
                className="text-[11px] text-emerald-600 dark:text-emerald-400 hover:underline flex items-center gap-1 disabled:opacity-50"
              >
                <Layers size={11} />
                Sync DWG
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-3 space-y-4">
              {CATEGORY_GROUPS.map((group) => {
                const items = WORKFLOW_NODE_CATALOG.filter((c) => c.category === group.id);
                return (
                  <div key={group.id} className="space-y-1.5">
                    <p className="text-[11px] font-semibold text-slate-400 dark:text-slate-500 px-1">
                      {group.label}
                    </p>
                    <div className="space-y-1">
                      {items.map((item) => (
                        <button
                          key={item.type}
                          type="button"
                          onClick={() => handleAddPaletteNode(item.type)}
                          title={item.shortDesc}
                          className="w-full px-2.5 py-2 rounded-lg border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 hover:border-emerald-500 hover:bg-emerald-500/5 text-left flex items-center justify-between gap-2 transition-colors group"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate">
                              {item.label}
                            </p>
                            <p className="text-[10px] text-slate-400 truncate">
                              {item.shortDesc}
                            </p>
                          </div>
                          <Plus
                            size={13}
                            className="shrink-0 text-slate-400 group-hover:text-emerald-500"
                          />
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </aside>
        )}

        {/* Center Graph + Bottom Timeline */}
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

          {/* Bottom Execution Trace Drawer */}
          <div
            data-wf-help="logs-drawer"
            className="shrink-0 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800"
          >
            <div className="px-4 py-2 flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setShowLogsDrawer((p) => !p)}
                className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-200"
              >
                {showLogsDrawer ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
                <span>Journal d’exécution</span>
                <span className="font-mono tabular-nums text-[11px] text-slate-400">
                  {statsSummary.done}/{statsSummary.total} étapes
                  {statsSummary.errors > 0 ? ` · ${statsSummary.errors} erreur(s)` : ''}
                </span>
              </button>

              <div className="flex items-center gap-2">
                {!isConnected && !dryRun && (
                  <span className="hidden sm:inline-flex items-center gap-1 text-[11px] text-amber-600 dark:text-amber-400">
                    <AlertTriangle size={12} />
                    AutoCAD hors ligne
                  </span>
                )}
                {revertRecords.length > 0 && (
                  <button
                    type="button"
                    onClick={handleRevertChanges}
                    disabled={isReverting}
                    className="px-2.5 py-1 rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/30 text-amber-700 dark:text-amber-300 text-xs font-medium flex items-center gap-1.5 hover:bg-amber-100 dark:hover:bg-amber-900/40 disabled:opacity-50"
                  >
                    <RotateCcw size={12} className={isReverting ? 'animate-spin' : ''} />
                    Annuler les modifications ({revertRecords.length})
                  </button>
                )}
              </div>
            </div>

            {showLogsDrawer && (
              <div className="border-t border-slate-100 dark:border-slate-800 max-h-44 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/70">
                {runLogs.length === 0 ? (
                  <p className="px-4 py-3 text-xs text-slate-400">
                    Lancez le pipeline en mode Simulation ou AutoCAD Réel pour tracer chaque étape ici.
                  </p>
                ) : (
                  runLogs.map((log) => (
                    <div
                      key={log.id}
                      className="px-4 py-2 flex items-center justify-between gap-3 text-xs hover:bg-slate-50 dark:hover:bg-slate-950/50"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="font-mono tabular-nums text-[11px] text-slate-400 shrink-0">
                          {log.timestamp}
                        </span>
                        <span
                          className={`font-semibold shrink-0 ${
                            log.status === 'error'
                              ? 'text-red-600 dark:text-red-400'
                              : 'text-emerald-600 dark:text-emerald-400'
                          }`}
                        >
                          {log.nodeLabel}
                        </span>
                        <span className="text-slate-600 dark:text-slate-300 truncate">
                          {log.message}
                        </span>
                      </div>
                      <span className="font-mono tabular-nums text-[11px] text-slate-400 shrink-0">
                        {typeof log.count === 'number' ? `${log.count} élém. · ` : ''}
                        {typeof log.durationMs === 'number' ? `${log.durationMs} ms` : ''}
                      </span>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        </div>

        {/* Right Node Inspector */}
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

      {/* Unified Interactive Help Overlays (Options 1 + 2) */}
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

      {/* Save As Reusable Pipeline Modal */}
      {saveAsModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => setSaveAsModal(null)}
        >
          <div
            className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <CopyPlus size={16} className="text-sky-500" />
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Sauvegarder sous un nouveau pipeline
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSaveAsModal(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X size={15} />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Nom du pipeline réutilisable
                </label>
                <input
                  autoFocus
                  value={saveAsModal.name}
                  onChange={(e) =>
                    setSaveAsModal((prev) => (prev ? { ...prev, name: e.target.value } : null))
                  }
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleConfirmSaveAs(false);
                    if (e.key === 'Escape') setSaveAsModal(null);
                  }}
                  placeholder="Ex: Standardisation VRD + Purge"
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Catégorie métier
                </label>
                <input
                  list="kjl-workflow-categories"
                  value={saveAsModal.category}
                  onChange={(e) =>
                    setSaveAsModal((prev) => (prev ? { ...prev, category: e.target.value } : null))
                  }
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-500"
                />
                <datalist id="kjl-workflow-categories">
                  <option value="VRD & Réseaux" />
                  <option value="Électricité & Blocs" />
                  <option value="Livraison & Normes" />
                  <option value="Métré & Tableaux" />
                  <option value="Macros AutoCAD" />
                  <option value="Personnalisé" />
                </datalist>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Description / Usage prévu
                </label>
                <textarea
                  rows={2}
                  value={saveAsModal.description}
                  onChange={(e) =>
                    setSaveAsModal((prev) =>
                      prev ? { ...prev, description: e.target.value } : null
                    )
                  }
                  placeholder="Décrivez brièvement quand réutiliser ce pipeline..."
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-500"
                />
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={saveAsModal.isPinned}
                  onChange={(e) =>
                    setSaveAsModal((prev) =>
                      prev ? { ...prev, isPinned: e.target.checked } : null
                    )
                  }
                  className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                />
                Épingler en favori en haut de « Modèles & Pipelines »
              </label>
            </div>

            <div className="px-5 py-3.5 bg-slate-50 dark:bg-slate-950 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setSaveAsModal(null)}
                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={() => handleConfirmSaveAs(true)}
                className="px-3 py-1.5 rounded-lg border border-sky-300 dark:border-sky-700 text-xs font-medium text-sky-700 dark:text-sky-300 hover:bg-sky-50 dark:hover:bg-sky-950/40 flex items-center gap-1.5"
              >
                <Download size={13} />
                Enregistrer + JSON
              </button>
              <button
                type="button"
                onClick={() => handleConfirmSaveAs(false)}
                className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1.5"
              >
                <Save size={13} />
                Enregistrer
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default WorkflowStudio;
