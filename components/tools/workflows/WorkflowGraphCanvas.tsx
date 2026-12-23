import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Box,
  BoxSelect,
  CheckCircle2,
  Crosshair,
  Eraser,
  Eye,
  EyeOff,
  FileCode2,
  FileSpreadsheet,
  Filter,
  GitBranch,
  Hand,
  Layers,
  Loader2,
  Magnet,
  Map as MapIcon,
  Maximize2,
  Minus,
  MousePointerClick,
  Copy,
  Network,
  Palette,
  PauseCircle,
  Plus,
  Move,
  Repeat,
  Replace,
  Route,
  Ruler,
  Search,
  Sparkles,
  Spline,
  Table2,
  Tag,
  Terminal,
  Trash2,
  Wand2,
  XCircle,
  ZoomIn,
} from 'lucide-react';
import { aciHex } from '../../../utils/blockHighlightColors';
import type {
  DuplicateNodesResult,
  WorkflowAlignMode,
} from './hooks/useWorkflowEditor';
import {
  WorkflowContextMenu,
  type CanvasContextMenuState,
} from './ui/WorkflowContextMenu';
import { WorkflowSelectionBar } from './ui/WorkflowSelectionBar';
import { WorkflowThemePopover } from './ui/WorkflowThemePopover';
import {
  buildCanvasBackgroundStyle,
  loadCanvasThemePrefs,
  resolveCanvasAccent,
  resolveCanvasPalette,
  saveCanvasThemePrefs,
  type WorkflowCanvasThemePrefs,
} from './ui/workflowCanvasThemes';
import {
  getCatalogItem,
  WORKFLOW_NODE_CATALOG,
} from './workflowTemplates';
import { NODE_FLOW_CONTRACTS } from './workflowHelpData';
import {
  NodeExecutionState,
  NodeRunStatus,
  WorkflowEdge,
  WorkflowNode,
  WorkflowNodeCategory,
  WorkflowNodeType,
} from './workflowTypes';

export const NODE_WIDTH = 272;
export const NODE_HEIGHT = 104;

const MIN_CANVAS_ZOOM = 0.38;
const MAX_CANVAS_ZOOM = 2.5;
const MINIMAP_FOCUS_ZOOM = 2;

interface ViewportState {
  x: number;
  y: number;
  zoom: number;
}

interface WorkflowGraphCanvasProps {
  workflowId?: string;
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
  routingMode: 'bezier' | 'orthogonal';
  selectedNodeId: string | null;
  selectedNodeIds?: string[];
  selectedEdgeId: string | null;
  nodeStates: Record<string, NodeExecutionState>;
  edgeStates: Record<string, 'idle' | 'active' | 'success' | 'skipped' | 'error'>;
  isRunning: boolean;
  onSelectNode: (nodeId: string | null) => void;
  onSelectNodes?: (nodeIds: string[]) => void;
  onToggleSelectNode?: (nodeId: string) => void;
  onSelectEdge: (edgeId: string | null) => void;
  onMoveNode: (nodeId: string, x: number, y: number) => void;
  onMoveNodes?: (updates: Array<{ id: string; x: number; y: number }>, mergeKey?: string) => void;
  onConnectEdge: (
    sourceId: string,
    sourcePort: 'out' | 'true' | 'false',
    targetId: string
  ) => void;
  onDeleteEdge: (edgeId: string) => void;
  onDeleteNode: (nodeId: string) => void;
  onDeleteNodes?: (nodeIds: string[]) => void;
  onDuplicateNodes?: (
    nodeIds: string[],
    options?: { dx?: number; dy?: number; select?: boolean }
  ) => DuplicateNodesResult | void;
  onToggleDisableNode: (nodeId: string) => void;
  onToggleDisableNodes?: (nodeIds: string[]) => void;
  onAlignNodes?: (nodeIds: string[], mode: WorkflowAlignMode) => void;
  onQuickAddAfterNode: (
    sourceNodeId: string,
    sourcePort: 'out' | 'true' | 'false',
    type: WorkflowNodeType
  ) => void;
  onAutoLayout: () => void;
  onToggleRoutingMode: () => void;
  breakpoints?: readonly string[];
  onToggleBreakpoint?: (nodeId: string) => void;
  onRunFromNode?: (nodeId: string) => void;
  onOpenCommandPalette?: () => void;
  onAddNode?: (type: WorkflowNodeType) => void;
}

function getNodeIcon(type: WorkflowNodeType, size = 15) {
  switch (type) {
    case 'source_query_entities':
      return <Search size={size} />;
    case 'source_search_cad':
      return <Search size={size} />;
    case 'source_select_cad':
      return <MousePointerClick size={size} />;
    case 'source_scan_blocks':
      return <Box size={size} />;
    case 'source_fetch_layers':
      return <Layers size={size} />;
    case 'source_manual_handles':
      return <Crosshair size={size} />;
    case 'action_batch_modify':
      return <Wand2 size={size} />;
    case 'action_create_layer':
      return <Layers size={size} />;
    case 'action_colorize_blocks':
      return <Palette size={size} />;
    case 'action_highlight_blocks':
      return <Sparkles size={size} />;
    case 'action_clear_highlights':
      return <Eraser size={size} />;
    case 'action_drawing_cleanup':
      return <Eraser size={size} />;
    case 'action_purge_blocks':
      return <Trash2 size={size} />;
    case 'action_replace_blocks':
      return <Replace size={size} />;
    case 'action_transform_handles':
      return <Copy size={size} />;
    case 'action_cad_command':
      return <Terminal size={size} />;
    case 'action_cad_script':
      return <FileCode2 size={size} />;
    case 'action_distribute_polyline':
      return <Route size={size} />;
    case 'action_sync_takeoff_mleaders':
      return <Ruler size={size} />;
    case 'action_edit_attributes':
      return <Tag size={size} />;
    case 'logic_filter':
      return <Filter size={size} />;
    case 'logic_condition':
      return <GitBranch size={size} />;
    case 'logic_foreach':
      return <Repeat size={size} />;
    case 'logic_pause':
      return <PauseCircle size={size} />;
    case 'output_zoom_entities':
      return <ZoomIn size={size} />;
    case 'output_cad_table':
      return <Table2 size={size} />;
    case 'output_export_excel':
      return <FileSpreadsheet size={size} />;
    case 'output_summary_report':
      return <CheckCircle2 size={size} />;
    default:
      return <Box size={size} />;
  }
}

function categoryAccent(cat: WorkflowNodeCategory): {
  iconBg: string;
  iconText: string;
  label: string;
  minimap: string;
  rgb: string;
} {
  switch (cat) {
    case 'source':
      return {
        iconBg: 'bg-emerald-500/10',
        iconText: 'text-emerald-600 dark:text-emerald-400',
        label: 'Source',
        minimap: '#10b981',
        rgb: '16, 185, 129',
      };
    case 'action':
      return {
        iconBg: 'bg-sky-500/10',
        iconText: 'text-sky-600 dark:text-sky-400',
        label: 'Action CAD',
        minimap: '#0ea5e9',
        rgb: '14, 165, 233',
      };
    case 'logic':
      return {
        iconBg: 'bg-amber-500/10',
        iconText: 'text-amber-600 dark:text-amber-400',
        label: 'Logique',
        minimap: '#f59e0b',
        rgb: '245, 158, 11',
      };
    case 'output':
      return {
        iconBg: 'bg-violet-500/10',
        iconText: 'text-violet-600 dark:text-violet-400',
        label: 'Sortie',
        minimap: '#8b5cf6',
        rgb: '139, 92, 246',
      };
  }
}

const NODE_STATUS_META: Record<
  NodeRunStatus,
  { label: string; tone: 'idle' | 'queued' | 'running' | 'waiting' | 'success' | 'error' | 'skipped' }
> = {
  idle: { label: 'Prêt', tone: 'idle' },
  queued: { label: 'En file', tone: 'queued' },
  running: { label: 'Exéc.', tone: 'running' },
  waiting_confirm: { label: 'Attente', tone: 'waiting' },
  success: { label: 'OK', tone: 'success' },
  skipped: { label: 'Ignoré', tone: 'skipped' },
  error: { label: 'Échec', tone: 'error' },
};

function summarizeNodeConfig(node: WorkflowNode): { text: string; swatch?: string } {
  const c = node.config || {};
  switch (node.type) {
    case 'source_query_entities':
      return {
        text: `Calque: ${c.layer || 'Tous'} · Type: ${c.entityType || 'ALL'}`,
      };
    case 'source_search_cad': {
      const targetLabels: Record<string, string> = {
        all: 'Tout',
        block: 'Blocs',
        text: 'Textes',
        dimension: 'Cotations',
        mleader: 'Repères',
        hatch: 'Hachures',
        layer: 'Calque',
        polyline: 'Polylignes',
        line: 'Lignes',
        circle: 'Cercles',
        arc: 'Arcs',
        handle: 'Handle',
        entity: 'Entités',
      };
      const t = targetLabels[String(c.searchTarget || 'block')] || 'Blocs';
      const q = String(c.query || '').trim();
      const mode = c.matchMode === 'exact' ? '=' : c.matchMode === 'wildcard' ? '≈*' : 'contient';
      const extras = [
        c.layer ? `Calque:${c.layer}` : '',
        c.highlightInCad ? 'Surbrillance' : '',
        c.zoomFirst ? 'Zoom' : '',
      ].filter(Boolean);
      return {
        text: q
          ? `${t} ${mode} « ${q} »${extras.length ? ` · ${extras.join(' · ')}` : ''}`
          : `${t} (tous)${extras.length ? ` · ${extras.join(' · ')}` : ''}`,
      };
    }
    case 'source_select_cad':
      return { text: 'Sélection manuelle dans AutoCAD' };
    case 'source_scan_blocks': {
      const scopeLabel = c.scope === 'selection' ? 'Sélection AutoCAD' : 'DWG';
      const modeLabel =
        c.blockFilterMode === 'single'
          ? `Bloc ${c.blockFilterText || '?'}`
          : c.blockFilterMode === 'list'
            ? 'Liste de blocs'
            : 'Tous blocs';
      return { text: `${scopeLabel} · ${modeLabel}${c.includeXrefs && c.scope !== 'selection' ? ' + XRefs' : ''}` };
    }
    case 'source_fetch_layers':
      return {
        text: c.includeTakeoff ? `Calques + Métré (×${c.unitScale ?? 1})` : 'Liste des calques',
      };
    case 'source_manual_handles': {
      const count = String(c.handlesText || '')
        .split(/[\n,;]+/)
        .filter((s) => s.trim()).length;
      return { text: `${count} handle(s) saisi(s)` };
    }
    case 'action_batch_modify':
      return {
        text: `Calque: ${c.layer || '—'} · Couleur: ${c.color || '—'}`,
        swatch: c.color ? aciHex(c.color) : undefined,
      };
    case 'action_create_layer':
      return {
        text: `${c.layerName || 'KJL_STANDARD'} · ACI ${c.color || '7'}`,
        swatch: c.color ? aciHex(c.color) : undefined,
      };
    case 'action_colorize_blocks':
      return {
        text: `Couleur: ${c.color || '30'}${c.blockNamesText ? ` · ${c.blockNamesText}` : ' · Flux amont'}`,
        swatch: aciHex(c.color || '30'),
      };
    case 'action_highlight_blocks':
      return {
        text: `Marge ${c.paddingPercent ?? 18}% · Opacité ${c.transparency ?? 65}%`,
      };
    case 'action_clear_highlights':
      return { text: 'Supprime les halos KJL_HIGHLIGHT' };
    case 'action_drawing_cleanup': {
      const parts = [
        c.audit !== false ? 'Audit' : '',
        c.overkill !== false ? 'Overkill' : '',
        c.purge !== false ? 'Purge' : '',
      ].filter(Boolean);
      return { text: parts.join(' + ') || 'Aucune option' };
    }
    case 'action_purge_blocks':
      return { text: c.previewOnly ? 'Aperçu seul (sans purge)' : 'Purge des blocs inutilisés' };
    case 'action_replace_blocks':
      return {
        text: `Cible: ${c.targetBlockName || '(à définir)'}`,
      };
    case 'action_cad_command':
      return {
        text: `${c.command || '_.CMD'} · ${c.outputCaptureMode || 'created'}`,
      };
    case 'action_cad_script': {
      const lineCount = String(c.scriptText || '')
        .split(/\r?\n/)
        .filter((l) => l.trim()).length;
      return {
        text: `${lineCount} ligne(s) · ${c.outputCaptureMode || 'merged'}`,
      };
    }
    case 'action_distribute_polyline':
      return {
        text: `${c.blockName || 'PT'} · ${
          c.mode === 'equal_division'
            ? `${c.count ?? 10} div.`
            : c.mode === 'segment_midpoints'
              ? 'Milieux'
              : `Pas ${c.step ?? 5}`
        }`,
      };
    case 'action_sync_takeoff_mleaders':
      return {
        text: `${c.layerName || 'Tous calques'} · ×${c.unitScale ?? 1}${c.syncMLeaders !== false ? ' + MLeaders' : ''}`,
      };
    case 'action_edit_attributes':
      return {
        text: `${
          c.mode === 'set'
            ? `= ${c.value || '…'}`
            : c.mode === 'prefix_suffix'
              ? `${c.prefix || ''}*${c.suffix || ''}`
              : `Renum #${c.startNumber ?? 1}`
        } · Tag ${c.attributeTag || '1er'}`,
      };
    case 'logic_filter':
      return {
        text: `Bloc: ${c.blockPattern || '*'} · Calque: ${c.layerPattern || '*'}`,
      };
    case 'logic_condition': {
      const op =
        c.operator === 'gte'
          ? '>='
          : c.operator === 'eq'
            ? '='
            : c.operator === 'lt'
              ? '<'
              : c.operator === 'lte'
                ? '<='
                : '>';
      return { text: `Si total ${op} ${c.threshold ?? 0}` };
    }
    case 'logic_foreach':
      return {
        text: `Pour chaque ${c.iterateBy === 'block' ? 'bloc' : 'calque'}${c.filterPattern ? ` (${c.filterPattern})` : ''}`,
      };
    case 'logic_pause':
      return { text: 'Attente de confirmation opérateur' };
    case 'output_zoom_entities':
      return { text: 'Cadrage AutoCAD sur le résultat' };
    case 'output_cad_table':
      return { text: `${c.title || 'Tableau AutoCAD'}${c.includePreview ? ' · avec aperçu' : ''}` };
    case 'output_export_excel':
      return {
        text: `${c.filePrefix || 'Export'}.${c.format === 'csv' ? 'csv' : 'xlsx'}`,
      };
    case 'output_summary_report':
      return { text: String(c.title || 'Synthèse pipeline') };
    default:
      return { text: '' };
  }
}

function getPortPosition(
  node: WorkflowNode,
  port: 'in' | 'out' | 'true' | 'false'
): { x: number; y: number } {
  if (port === 'in') {
    return { x: node.x, y: node.y + 50 };
  }
  if (node.type === 'logic_condition') {
    if (port === 'true') return { x: node.x + NODE_WIDTH, y: node.y + 36 };
    if (port === 'false') return { x: node.x + NODE_WIDTH, y: node.y + 68 };
  }
  return { x: node.x + NODE_WIDTH, y: node.y + 50 };
}

function buildWirePath(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  mode: 'bezier' | 'orthogonal'
): { path: string; midX: number; midY: number } {
  if (mode === 'orthogonal') {
    const midX = x1 + (x2 - x1) / 2;
    const midY = (y1 + y2) / 2;
    if (x2 >= x1 + 32) {
      const r = Math.min(10, Math.abs(y2 - y1) / 2, Math.abs(x2 - x1) / 4);
      const dirY = y2 >= y1 ? 1 : -1;
      if (Math.abs(y2 - y1) < 2) {
        return { path: `M ${x1} ${y1} L ${x2} ${y2}`, midX, midY };
      }
      const path = [
        `M ${x1} ${y1}`,
        `L ${midX - r} ${y1}`,
        `Q ${midX} ${y1} ${midX} ${y1 + dirY * r}`,
        `L ${midX} ${y2 - dirY * r}`,
        `Q ${midX} ${y2} ${midX + r} ${y2}`,
        `L ${x2} ${y2}`,
      ].join(' ');
      return { path, midX, midY };
    }
    // Loop-back orthogonal path
    const offset = 36;
    const routeY = Math.max(y1, y2) + 84;
    const path = `M ${x1} ${y1} L ${x1 + offset} ${y1} L ${x1 + offset} ${routeY} L ${x2 - offset} ${routeY} L ${x2 - offset} ${y2} L ${x2} ${y2}`;
    return { path, midX, midY: routeY };
  }

  const dx = Math.abs(x2 - x1);
  const tension = x2 >= x1 ? Math.max(58, dx * 0.45) : Math.max(96, dx * 0.35 + 60);
  const c1x = x1 + tension;
  const c2x = x2 - tension;
  const path = `M ${x1} ${y1} C ${c1x} ${y1}, ${c2x} ${y2}, ${x2} ${y2}`;
  const midX = 0.125 * x1 + 0.375 * c1x + 0.375 * c2x + 0.125 * x2;
  const midY = 0.125 * y1 + 0.375 * y1 + 0.375 * y2 + 0.125 * y2;
  return { path, midX, midY };
}

const WorkflowGraphCanvas: React.FC<WorkflowGraphCanvasProps> = ({
  workflowId,
  nodes,
  edges,
  routingMode,
  selectedNodeId,
  selectedNodeIds,
  selectedEdgeId,
  nodeStates,
  edgeStates,
  isRunning,
  onSelectNode,
  onSelectNodes,
  onToggleSelectNode,
  onSelectEdge,
  onMoveNode,
  onMoveNodes,
  onConnectEdge,
  onDeleteEdge,
  onDeleteNode,
  onDeleteNodes,
  onDuplicateNodes,
  onToggleDisableNode,
  onToggleDisableNodes,
  onAlignNodes,
  onQuickAddAfterNode,
  onAutoLayout,
  onToggleRoutingMode,
  breakpoints = [],
  onToggleBreakpoint,
  onRunFromNode,
  onOpenCommandPalette,
  onAddNode,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [viewport, setViewport] = useState<ViewportState>({ x: 40, y: 40, zoom: 0.92 });
  const [containerSize, setContainerSize] = useState({ width: 960, height: 600 });
  const [isPanning, setIsPanning] = useState(false);
  const [toolMode, setToolMode] = useState<'pan' | 'select'>('pan');
  const [contextMenu, setContextMenu] = useState<CanvasContextMenuState | null>(null);
  const breakpointSet = useMemo(() => new Set(breakpoints), [breakpoints]);
  const [snapToGrid, setSnapToGrid] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('kjl.wf.snapToGrid');
      return saved === null ? true : saved === '1';
    } catch {
      return true;
    }
  });
  const [showMinimap, setShowMinimap] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('kjl.wf.showMinimap');
      return saved === null ? true : saved === '1';
    } catch {
      return true;
    }
  });
  const [themePopoverOpen, setThemePopoverOpen] = useState(false);
  const [themePrefs, setThemePrefs] = useState<WorkflowCanvasThemePrefs>(loadCanvasThemePrefs);
  const [appIsDark, setAppIsDark] = useState<boolean>(() => {
    try {
      return document.documentElement.classList.contains('dark');
    } catch {
      return false;
    }
  });
  const spotlightRef = useRef<HTMLDivElement>(null);
  const crosshairXRef = useRef<HTMLDivElement>(null);
  const crosshairYRef = useRef<HTMLDivElement>(null);
  const [pointerInside, setPointerInside] = useState(false);

  useEffect(() => {
    if (typeof MutationObserver === 'undefined') return;
    const html = document.documentElement;
    const syncDark = () => setAppIsDark(html.classList.contains('dark'));
    syncDark();
    const obs = new MutationObserver(syncDark);
    obs.observe(html, { attributes: true, attributeFilter: ['class'] });
    return () => obs.disconnect();
  }, []);

  const handleThemePrefsChange = useCallback((next: WorkflowCanvasThemePrefs) => {
    setThemePrefs(next);
    saveCanvasThemePrefs(next);
  }, []);

  const canvasPalette = useMemo(
    () => resolveCanvasPalette(themePrefs.themeId, appIsDark),
    [themePrefs.themeId, appIsDark]
  );
  const canvasAccent = useMemo(
    () => resolveCanvasAccent(themePrefs.accentId),
    [themePrefs.accentId]
  );

  const [alignGuides, setAlignGuides] = useState<{ x?: number; y?: number }>({});
  const [marquee, setMarquee] = useState<{
    x1: number;
    y1: number;
    x2: number;
    y2: number;
  } | null>(null);

  const effectiveSelectedIds = useMemo(
    () => (selectedNodeIds ? selectedNodeIds : selectedNodeId ? [selectedNodeId] : []),
    [selectedNodeIds, selectedNodeId]
  );
  const selectedIdSet = useMemo(() => new Set(effectiveSelectedIds), [effectiveSelectedIds]);
  const selectedIdSetRef = useRef(selectedIdSet);
  selectedIdSetRef.current = selectedIdSet;
  const effectiveSelectedIdsRef = useRef(effectiveSelectedIds);
  effectiveSelectedIdsRef.current = effectiveSelectedIds;

  const snapToGridRef = useRef(snapToGrid);
  snapToGridRef.current = snapToGrid;

  const toggleSnapToGrid = useCallback(() => {
    setSnapToGrid((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('kjl.wf.snapToGrid', next ? '1' : '0');
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, []);

  const toggleMinimap = useCallback(() => {
    setShowMinimap((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('kjl.wf.showMinimap', next ? '1' : '0');
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, []);

  const panStartRef = useRef<{
    pointerX: number;
    pointerY: number;
    vpX: number;
    vpY: number;
  } | null>(null);

  const minimapDragRef = useRef<boolean>(false);
  const minimapElRef = useRef<HTMLDivElement>(null);

  const marqueeRef = useRef<{
    startX: number;
    startY: number;
    x2: number;
    y2: number;
    additive: boolean;
    baseIds: string[];
  } | null>(null);

  const dragNodeRef = useRef<{
    anchorId: string;
    pointerStartX: number;
    pointerStartY: number;
    items: Array<{ id: string; origX: number; origY: number }>;
    mergeKey: string;
  } | null>(null);

  const [wireDraft, setWireDraft] = useState<{
    sourceId: string;
    sourcePort: 'out' | 'true' | 'false';
    x1: number;
    y1: number;
    x2: number;
    y2: number;
  } | null>(null);

  const [hoveredInputNodeId, setHoveredInputNodeId] = useState<string | null>(null);
  const [hoveredPortTip, setHoveredPortTip] = useState<{
    nodeId: string;
    portId: 'in' | 'out' | 'true' | 'false';
    x: number;
    y: number;
  } | null>(null);
  const [quickAddMenu, setQuickAddMenu] = useState<{
    sourceNodeId: string;
    sourcePort: 'out' | 'true' | 'false';
    x: number;
    y: number;
  } | null>(null);

  const nodeMap = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);
  const incomingNodeIds = useMemo(() => new Set(edges.map((e) => e.target)), [edges]);

  const toCanvasCoords = useCallback(
    (clientX: number, clientY: number) => {
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect) return { x: 0, y: 0 };
      return {
        x: (clientX - rect.left - viewport.x) / viewport.zoom,
        y: (clientY - rect.top - viewport.y) / viewport.zoom,
      };
    },
    [viewport]
  );

  const hasAutoFittedRef = useRef(false);
  const nodesRef = useRef(nodes);
  nodesRef.current = nodes;

  const fitToView = useCallback(() => {
    const el = containerRef.current;
    const currentNodes = nodesRef.current;
    if (!el || currentNodes.length === 0) {
      setViewport({ x: 40, y: 40, zoom: 0.95 });
      return;
    }
    const rect = el.getBoundingClientRect();
    if (rect.width < 40 || rect.height < 40) {
      return;
    }
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    currentNodes.forEach((n) => {
      minX = Math.min(minX, n.x);
      minY = Math.min(minY, n.y);
      maxX = Math.max(maxX, n.x + NODE_WIDTH);
      maxY = Math.max(maxY, n.y + NODE_HEIGHT);
    });
    const pad = 72;
    const width = Math.max(300, maxX - minX + pad * 2);
    const height = Math.max(220, maxY - minY + pad * 2);
    const zoom = Math.min(1.05, Math.max(0.45, Math.min(rect.width / width, rect.height / height)));
    const x = (rect.width - (maxX - minX) * zoom) / 2 - minX * zoom;
    const y = (rect.height - (maxY - minY) * zoom) / 2 - minY * zoom;
    hasAutoFittedRef.current = true;
    setViewport({ x, y, zoom });
  }, []);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const syncSize = () => {
      const r = el.getBoundingClientRect();
      if (r.width >= 40 && r.height >= 40) {
        setContainerSize({ width: r.width, height: r.height });
      }
    };
    syncSize();
    const timer = setTimeout(() => {
      syncSize();
      fitToView();
    }, 40);
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver((entries) => {
        const rect = entries[0]?.contentRect;
        if (rect && rect.width >= 40 && rect.height >= 40) {
          setContainerSize({ width: rect.width, height: rect.height });
          if (!hasAutoFittedRef.current) {
            fitToView();
          }
        }
      });
      observer.observe(el);
    }
    return () => {
      clearTimeout(timer);
      observer?.disconnect();
    };
  }, [fitToView]);

  useEffect(() => {
    if (!workflowId) return;
    hasAutoFittedRef.current = false;
    const timer = setTimeout(() => fitToView(), 40);
    return () => clearTimeout(timer);
  }, [workflowId, fitToView]);

  const viewportRef = useRef(viewport);
  viewportRef.current = viewport;
  const wireDraftRef = useRef(wireDraft);
  wireDraftRef.current = wireDraft;
  const hoveredInputRef = useRef(hoveredInputNodeId);
  hoveredInputRef.current = hoveredInputNodeId;

  // Minimap bounds
  const minimapBounds = useMemo(() => {
    if (nodes.length === 0) return { minX: 0, minY: 0, width: 1200, height: 700 };
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    nodes.forEach((n) => {
      minX = Math.min(minX, n.x - 80);
      minY = Math.min(minY, n.y - 80);
      maxX = Math.max(maxX, n.x + NODE_WIDTH + 80);
      maxY = Math.max(maxY, n.y + NODE_HEIGHT + 80);
    });
    return {
      minX,
      minY,
      width: Math.max(600, maxX - minX),
      height: Math.max(360, maxY - minY),
    };
  }, [nodes]);
  const minimapBoundsRef = useRef(minimapBounds);
  minimapBoundsRef.current = minimapBounds;

  const panToMinimapClientPoint = useCallback((clientX: number, clientY: number) => {
    const miniRect = minimapElRef.current?.getBoundingClientRect();
    const hostRect = containerRef.current?.getBoundingClientRect();
    if (!miniRect || !hostRect) return;
    const relX = Math.min(1, Math.max(0, (clientX - miniRect.left) / miniRect.width));
    const relY = Math.min(1, Math.max(0, (clientY - miniRect.top) / miniRect.height));
    const bounds = minimapBoundsRef.current;
    const targetCanvasX = bounds.minX + relX * bounds.width;
    const targetCanvasY = bounds.minY + relY * bounds.height;
    setViewport((prev) => ({
      ...prev,
      x: hostRect.width / 2 - targetCanvasX * prev.zoom,
      y: hostRect.height / 2 - targetCanvasY * prev.zoom,
    }));
  }, []);

  const focusNodeInCanvas = useCallback((nodeId: string) => {
    const host = containerRef.current;
    const hostRect = host?.getBoundingClientRect();
    const node = nodesRef.current.find((n) => n.id === nodeId);
    if (!host || !hostRect || !node) return;
    const nodeEl = host.querySelector<HTMLElement>(
      `[data-wf-node="true"][data-wf-node-id="${CSS.escape(nodeId)}"]`
    );
    const width = nodeEl?.offsetWidth || NODE_WIDTH;
    const height = nodeEl?.offsetHeight || NODE_HEIGHT;
    const centerX = node.x + width / 2;
    const centerY = node.y + height / 2;
    setViewport({
      zoom: MINIMAP_FOCUS_ZOOM,
      x: hostRect.width / 2 - centerX * MINIMAP_FOCUS_ZOOM,
      y: hostRect.height / 2 - centerY * MINIMAP_FOCUS_ZOOM,
    });
  }, []);

  useEffect(() => {
    const onPointerMove = (ev: PointerEvent) => {
      if (minimapDragRef.current) {
        panToMinimapClientPoint(ev.clientX, ev.clientY);
        return;
      }

      const pan = panStartRef.current;
      if (pan) {
        const nextX = pan.vpX + (ev.clientX - pan.pointerX);
        const nextY = pan.vpY + (ev.clientY - pan.pointerY);
        setViewport((prev) => ({
          ...prev,
          x: nextX,
          y: nextY,
        }));
        return;
      }

      const m = marqueeRef.current;
      if (m) {
        const rect = containerRef.current?.getBoundingClientRect();
        const vp = viewportRef.current;
        if (!rect) return;
        const cx = (ev.clientX - rect.left - vp.x) / vp.zoom;
        const cy = (ev.clientY - rect.top - vp.y) / vp.zoom;
        m.x2 = cx;
        m.y2 = cy;
        setMarquee({ x1: m.startX, y1: m.startY, x2: cx, y2: cy });
        const left = Math.min(m.startX, cx);
        const right = Math.max(m.startX, cx);
        const top = Math.min(m.startY, cy);
        const bottom = Math.max(m.startY, cy);
        const hitIds = nodesRef.current
          .filter(
            (n) =>
              n.x < right &&
              n.x + NODE_WIDTH > left &&
              n.y < bottom &&
              n.y + NODE_HEIGHT > top
          )
          .map((n) => n.id);
        const combined = m.additive ? [...m.baseIds, ...hitIds] : hitIds;
        if (onSelectNodes) {
          onSelectNodes(combined);
        } else if (combined.length > 0) {
          onSelectNode(combined[combined.length - 1]);
        } else {
          onSelectNode(null);
        }
        return;
      }

      const drag = dragNodeRef.current;
      if (drag) {
        const zoom = viewportRef.current.zoom || 1;
        const dx = (ev.clientX - drag.pointerStartX) / zoom;
        const dy = (ev.clientY - drag.pointerStartY) / zoom;
        const anchor = drag.items.find((it) => it.id === drag.anchorId) || drag.items[0];
        let targetAnchorX = anchor.origX + dx;
        let targetAnchorY = anchor.origY + dy;

        const doSnap = snapToGridRef.current && !ev.altKey;
        if (doSnap) {
          targetAnchorX = Math.round(targetAnchorX / 20) * 20;
          targetAnchorY = Math.round(targetAnchorY / 20) * 20;
        }

        // Smart magnetic alignment guides against non-dragged nodes
        const draggedSet = new Set(drag.items.map((it) => it.id));
        const threshold = 9;
        let guideX: number | undefined;
        let guideY: number | undefined;
        let bestDx = threshold + 1;
        let bestDy = threshold + 1;

        for (const other of nodesRef.current) {
          if (draggedSet.has(other.id)) continue;
          const xDist = Math.abs(targetAnchorX - other.x);
          if (xDist < bestDx) {
            bestDx = xDist;
            guideX = other.x;
          }
          const yDist = Math.abs(targetAnchorY - other.y);
          if (yDist < bestDy) {
            bestDy = yDist;
            guideY = other.y;
          }
        }

        if (doSnap) {
          if (guideX !== undefined) targetAnchorX = guideX;
          if (guideY !== undefined) targetAnchorY = guideY;
        }

        setAlignGuides(
          guideX !== undefined || guideY !== undefined ? { x: guideX, y: guideY } : {}
        );

        const appliedDx = targetAnchorX - anchor.origX;
        const appliedDy = targetAnchorY - anchor.origY;
        const updates = drag.items.map((it) => ({
          id: it.id,
          x: Math.max(20, Math.round(it.origX + appliedDx)),
          y: Math.max(20, Math.round(it.origY + appliedDy)),
        }));
        if (updates.length > 1 && onMoveNodes) {
          onMoveNodes(updates, drag.mergeKey);
        } else if (updates.length === 1) {
          onMoveNode(updates[0].id, updates[0].x, updates[0].y);
        }
        return;
      }

      const draft = wireDraftRef.current;
      if (draft) {
        const rect = containerRef.current?.getBoundingClientRect();
        const vp = viewportRef.current;
        if (!rect) return;
        const ptX = (ev.clientX - rect.left - vp.x) / vp.zoom;
        const ptY = (ev.clientY - rect.top - vp.y) / vp.zoom;
        setWireDraft((prev) => (prev ? { ...prev, x2: ptX, y2: ptY } : null));

        let hit: string | null = null;
        for (const n of nodesRef.current) {
          if (n.id === draft.sourceId) continue;
          const cat = getCatalogItem(n.type);
          if (!cat.hasInput) continue;
          const inPos = getPortPosition(n, 'in');
          const dist = Math.hypot(ptX - inPos.x, ptY - inPos.y);
          if (dist < 26) {
            hit = n.id;
            break;
          }
        }
        hoveredInputRef.current = hit;
        setHoveredInputNodeId(hit);
      }
    };

    const onPointerUp = () => {
      const draft = wireDraftRef.current;
      const hitTarget = hoveredInputRef.current;
      if (draft && hitTarget) {
        onConnectEdge(draft.sourceId, draft.sourcePort, hitTarget);
      }
      minimapDragRef.current = false;
      panStartRef.current = null;
      dragNodeRef.current = null;
      marqueeRef.current = null;
      wireDraftRef.current = null;
      hoveredInputRef.current = null;
      setIsPanning(false);
      setMarquee(null);
      setAlignGuides({});
      setWireDraft(null);
      setHoveredInputNodeId(null);
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
    };
  }, [onMoveNode, onMoveNodes, onConnectEdge, onSelectNode, onSelectNodes, panToMinimapClientPoint]);

  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      if (
        ev.target instanceof HTMLInputElement ||
        ev.target instanceof HTMLTextAreaElement ||
        ev.target instanceof HTMLSelectElement ||
        (ev.target instanceof HTMLElement && ev.target.isContentEditable)
      ) {
        return;
      }
      if (ev.key === 'Delete' || ev.key === 'Backspace') {
        if (selectedEdgeId) {
          ev.preventDefault();
          onDeleteEdge(selectedEdgeId);
        } else if (effectiveSelectedIdsRef.current.length > 0) {
          ev.preventDefault();
          if (onDeleteNodes) {
            onDeleteNodes(effectiveSelectedIdsRef.current);
          } else {
            onDeleteNode(effectiveSelectedIdsRef.current[0]);
          }
        }
      } else if (ev.key === 'Escape') {
        setThemePopoverOpen(false);
        setQuickAddMenu(null);
        setWireDraft(null);
        setMarquee(null);
        if (effectiveSelectedIdsRef.current.length > 1) {
          if (onSelectNodes) onSelectNodes([]);
          else onSelectNode(null);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedEdgeId, onDeleteEdge, onDeleteNode, onDeleteNodes, onSelectNode, onSelectNodes]);

  const handleWheel = (ev: React.WheelEvent<HTMLDivElement>) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const factor = ev.deltaY < 0 ? 1.09 : 0.92;
    const mouseX = ev.clientX - rect.left;
    const mouseY = ev.clientY - rect.top;
    setViewport((prev) => {
      const nextZoom = Math.min(MAX_CANVAS_ZOOM, Math.max(MIN_CANVAS_ZOOM, prev.zoom * factor));
      const scale = nextZoom / prev.zoom;
      return {
        zoom: nextZoom,
        x: mouseX - (mouseX - prev.x) * scale,
        y: mouseY - (mouseY - prev.y) * scale,
      };
    });
  };

  const handleCanvasPointerDown = (ev: React.PointerEvent<HTMLDivElement>) => {
    if (ev.button !== 0 && ev.button !== 1) return;
    setThemePopoverOpen(false);
    setQuickAddMenu(null);

    const startMarquee = ev.button === 0 && (toolMode === 'select' || ev.shiftKey);
    if (startMarquee) {
      const pt = toCanvasCoords(ev.clientX, ev.clientY);
      const additive = ev.shiftKey && toolMode === 'select';
      marqueeRef.current = {
        startX: pt.x,
        startY: pt.y,
        x2: pt.x,
        y2: pt.y,
        additive,
        baseIds: additive ? effectiveSelectedIdsRef.current : [],
      };
      setMarquee({ x1: pt.x, y1: pt.y, x2: pt.x, y2: pt.y });
      if (!additive) {
        onSelectEdge(null);
        if (onSelectNodes) onSelectNodes([]);
        else onSelectNode(null);
      }
      return;
    }

    onSelectNode(null);
    onSelectEdge(null);
    setIsPanning(true);
    panStartRef.current = {
      pointerX: ev.clientX,
      pointerY: ev.clientY,
      vpX: viewport.x,
      vpY: viewport.y,
    };
  };

  const zoomStep = (delta: number) => {
    const rect = containerRef.current?.getBoundingClientRect();
    setViewport((prev) => {
      const nextZoom = Math.min(MAX_CANVAS_ZOOM, Math.max(MIN_CANVAS_ZOOM, prev.zoom + delta));
      if (!rect) return { ...prev, zoom: nextZoom };
      const cx = rect.width / 2;
      const cy = rect.height / 2;
      const scale = nextZoom / prev.zoom;
      return {
        zoom: nextZoom,
        x: cx - (cx - prev.x) * scale,
        y: cy - (cy - prev.y) * scale,
      };
    });
  };

  const handleCanvasPointerMove = useCallback(
    (ev: React.PointerEvent<HTMLDivElement>) => {
      if (!themePrefs.cursorSpotlight && !themePrefs.crosshairGuides) return;
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const lx = ev.clientX - rect.left;
      const ly = ev.clientY - rect.top;
      if (spotlightRef.current && themePrefs.cursorSpotlight) {
        spotlightRef.current.style.transform = `translate3d(${lx - 210}px, ${ly - 210}px, 0)`;
      }
      if (crosshairXRef.current && themePrefs.crosshairGuides) {
        crosshairXRef.current.style.transform = `translate3d(0, ${ly}px, 0)`;
      }
      if (crosshairYRef.current && themePrefs.crosshairGuides) {
        crosshairYRef.current.style.transform = `translate3d(${lx}px, 0, 0)`;
      }
    },
    [themePrefs.cursorSpotlight, themePrefs.crosshairGuides]
  );

  const allSelectedDisabled =
    effectiveSelectedIds.length > 0 &&
    effectiveSelectedIds.every((id) => nodeMap.get(id)?.disabled);

  const visibleWorldRect = {
    x: -viewport.x / viewport.zoom,
    y: -viewport.y / viewport.zoom,
    width: containerSize.width / viewport.zoom,
    height: containerSize.height / viewport.zoom,
  };

  const canvasBgStyle = useMemo(
    () =>
      buildCanvasBackgroundStyle(
        themePrefs,
        canvasPalette,
        viewport,
        themePrefs.patternId !== 'blank'
      ),
    [themePrefs, canvasPalette, viewport]
  );

  return (
    <div
      ref={containerRef}
      data-wf-help="canvas-graph"
      onWheel={handleWheel}
      onPointerDown={handleCanvasPointerDown}
      onPointerMove={handleCanvasPointerMove}
      onPointerEnter={() => setPointerInside(true)}
      onPointerLeave={() => setPointerInside(false)}
      onContextMenu={(e) => {
        e.preventDefault();
        setQuickAddMenu(null);
        setContextMenu({ x: e.clientX, y: e.clientY, nodeId: null });
      }}
      className={`relative w-full h-full overflow-hidden select-none transition-colors duration-200 ${
        toolMode === 'select'
          ? 'cursor-crosshair'
          : isPanning
            ? 'cursor-grabbing'
            : 'cursor-grab'
      }`}
      style={canvasBgStyle}
    >
      {/* Interactive Cursor Spotlight */}
      {themePrefs.cursorSpotlight && (
        <div
          ref={spotlightRef}
          aria-hidden="true"
          className={`pointer-events-none absolute top-0 left-0 w-[420px] h-[420px] rounded-full transition-opacity duration-200 ${
            pointerInside ? 'opacity-100' : 'opacity-0'
          }`}
          style={{
            background: `radial-gradient(circle, rgba(${canvasAccent.rgb}, ${
              canvasPalette.isDark ? '0.13' : '0.09'
            }) 0%, transparent 68%)`,
            willChange: 'transform',
          }}
        />
      )}

      {/* Optional Vignette Depth */}
      {themePrefs.vignette && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background: `radial-gradient(ellipse at center, transparent 52%, ${canvasPalette.vignetteColor} 100%)`,
          }}
        />
      )}

      {/* Optional CAO Orthogonal Crosshair Guides */}
      {themePrefs.crosshairGuides && (
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-0 overflow-hidden transition-opacity duration-150 ${
            pointerInside ? 'opacity-100' : 'opacity-0'
          }`}
        >
          <div
            ref={crosshairXRef}
            className="absolute left-0 right-0 top-0 h-px"
            style={{
              backgroundColor: `rgba(${canvasAccent.rgb}, ${
                canvasPalette.isDark ? '0.28' : '0.22'
              })`,
              willChange: 'transform',
            }}
          />
          <div
            ref={crosshairYRef}
            className="absolute top-0 bottom-0 left-0 w-px"
            style={{
              backgroundColor: `rgba(${canvasAccent.rgb}, ${
                canvasPalette.isDark ? '0.28' : '0.22'
              })`,
              willChange: 'transform',
            }}
          />
        </div>
      )}
      {/* Transformed Stage */}
      <div
        className="absolute inset-0 origin-top-left"
        style={{
          transform: `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.zoom})`,
        }}
      >
        {/* SVG Wire Layer */}
        <svg
          className="overflow-visible pointer-events-none absolute top-0 left-0"
          width="1"
          height="1"
        >
          <defs>
            <marker
              id="kjl-arrow-idle"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="5.5"
              markerHeight="5.5"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" fill={canvasPalette.wireIdle} />
            </marker>
            <marker
              id="kjl-arrow-success"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="5.5"
              markerHeight="5.5"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" fill="#10b981" />
            </marker>
            <marker
              id="kjl-arrow-error"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="5.5"
              markerHeight="5.5"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" fill="#dc2626" />
            </marker>
          </defs>

          {edges.map((edge) => {
            const src = nodeMap.get(edge.source);
            const tgt = nodeMap.get(edge.target);
            if (!src || !tgt) return null;

            const p1 = getPortPosition(src, edge.sourcePort);
            const p2 = getPortPosition(tgt, 'in');
            const { path, midX, midY } = buildWirePath(
              p1.x,
              p1.y,
              p2.x - 4,
              p2.y,
              routingMode
            );
            const state = edgeStates[edge.id] || 'idle';
            const isSelected = selectedEdgeId === edge.id;

            let strokeColor = canvasPalette.wireIdle;
            let markerUrl = 'url(#kjl-arrow-idle)';
            let strokeWidth = 2;
            let dashArray: string | undefined;
            let opacity = 0.85;

            if (edge.sourcePort === 'false' && state === 'idle') {
              strokeColor = '#d97706';
            }

            if (state === 'active') {
              strokeColor = '#10b981';
              markerUrl = 'url(#kjl-arrow-success)';
              strokeWidth = 2.6;
              dashArray = '6 6';
              opacity = 1;
            } else if (state === 'success') {
              strokeColor = '#16a34a';
              markerUrl = 'url(#kjl-arrow-success)';
              strokeWidth = 2.4;
              opacity = 0.95;
            } else if (state === 'skipped') {
              strokeColor = canvasPalette.wireIdle;
              dashArray = '4 4';
              opacity = 0.38;
            } else if (state === 'error') {
              strokeColor = '#dc2626';
              markerUrl = 'url(#kjl-arrow-error)';
              strokeWidth = 2.4;
              opacity = 1;
            }

            if (isSelected) {
              strokeColor = '#0ea5e9';
              strokeWidth = 3;
              opacity = 1;
            }

            return (
              <g key={edge.id} className="pointer-events-auto">
                {/* Invisible wide hit-area */}
                <path
                  d={path}
                  fill="none"
                  stroke="transparent"
                  strokeWidth={16}
                  className="cursor-pointer"
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    onSelectEdge(edge.id);
                    onSelectNode(null);
                  }}
                />
                {/* Visible articulated path */}
                <path
                  d={path}
                  fill="none"
                  stroke={strokeColor}
                  strokeWidth={strokeWidth}
                  strokeDasharray={dashArray}
                  strokeOpacity={opacity}
                  markerEnd={markerUrl}
                  className={`transition-colors duration-200 ${
                    state === 'active' ? 'kjl-wire-animated' : ''
                  }`}
                />
                {/* Travelling light packet on active or freshly traversed edges */}
                {(state === 'active' || (isRunning && state === 'success')) && (
                  <circle r={4} fill="#10b981">
                    <animateMotion
                      dur={state === 'active' ? '0.85s' : '1.6s'}
                      repeatCount="indefinite"
                      path={path}
                    />
                  </circle>
                )}
                {/* Edge port tag for Condition branches */}
                {src.type === 'logic_condition' && (
                  <g transform={`translate(${midX}, ${midY})`}>
                    <rect
                      x={-16}
                      y={-10}
                      width={32}
                      height={18}
                      rx={4}
                      className="fill-white dark:fill-slate-900 stroke-slate-300 dark:stroke-slate-700"
                      strokeWidth={1}
                    />
                    <text
                      textAnchor="middle"
                      dominantBaseline="central"
                      y={-1}
                      className={`text-[9px] font-bold uppercase ${
                        edge.sourcePort === 'true'
                          ? 'fill-emerald-600 dark:fill-emerald-400'
                          : 'fill-amber-600 dark:fill-amber-400'
                      }`}
                    >
                      {edge.sourcePort === 'true' ? 'Oui' : 'Non'}
                    </text>
                  </g>
                )}
                {/* Delete edge button when selected */}
                {isSelected && (
                  <g
                    transform={`translate(${midX}, ${
                      src.type === 'logic_condition' ? midY - 22 : midY
                    })`}
                    className="cursor-pointer"
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      onDeleteEdge(edge.id);
                    }}
                  >
                    <circle
                      r={10}
                      className="fill-red-600 stroke-white dark:stroke-slate-900"
                      strokeWidth={2}
                    />
                    <path
                      d="M -3.5 -3.5 L 3.5 3.5 M 3.5 -3.5 L -3.5 3.5"
                      stroke="#ffffff"
                      strokeWidth={1.8}
                      strokeLinecap="round"
                    />
                  </g>
                )}
              </g>
            );
          })}

          {/* Draft wire while dragging from output port */}
          {wireDraft && (
            <path
              d={
                buildWirePath(
                  wireDraft.x1,
                  wireDraft.y1,
                  wireDraft.x2,
                  wireDraft.y2,
                  routingMode
                ).path
              }
              fill="none"
              stroke={hoveredInputNodeId ? '#10b981' : '#0ea5e9'}
              strokeWidth={2.5}
              strokeDasharray="6 4"
              className="kjl-wire-animated"
            />
          )}
          {/* Smart magnetic alignment guides while dragging */}
          {alignGuides.x !== undefined && (
            <line
              x1={alignGuides.x}
              y1={minimapBounds.minY - 1200}
              x2={alignGuides.x}
              y2={minimapBounds.minY + minimapBounds.height + 1200}
              stroke={canvasAccent.hex}
              strokeWidth={1.25}
              strokeDasharray="5 5"
              opacity={0.75}
            />
          )}
          {alignGuides.y !== undefined && (
            <line
              x1={minimapBounds.minX - 1200}
              y1={alignGuides.y}
              x2={minimapBounds.minX + minimapBounds.width + 1200}
              y2={alignGuides.y}
              stroke={canvasAccent.hex}
              strokeWidth={1.25}
              strokeDasharray="5 5"
              opacity={0.75}
            />
          )}

          {/* Marquee selection rectangle */}
          {marquee && (
            <rect
              x={Math.min(marquee.x1, marquee.x2)}
              y={Math.min(marquee.y1, marquee.y2)}
              width={Math.abs(marquee.x2 - marquee.x1)}
              height={Math.abs(marquee.y2 - marquee.y1)}
              fill={`rgba(${canvasAccent.rgb}, 0.12)`}
              stroke={canvasAccent.hex}
              strokeWidth={1.5}
              strokeDasharray="5 3"
              rx={4}
            />
          )}
        </svg>

        {/* Nodes Layer */}
        {nodes.map((node) => {
          const meta = getCatalogItem(node.type);
          const accent = categoryAccent(meta.category);
          const exec = nodeStates[node.id];
          const isSelected = selectedIdSet.has(node.id);
          const summary = summarizeNodeConfig(node);
          const status = exec?.status || 'idle';

          const statusMeta = NODE_STATUS_META[status];
          const effectiveState = node.disabled ? 'skipped' : status;

          return (
            <div
              key={node.id}
              onPointerDown={(e) => {
                e.stopPropagation();
                setQuickAddMenu(null);
                onSelectEdge(null);

                const isInMultiSelection =
                  selectedIdSetRef.current.has(node.id) &&
                  effectiveSelectedIdsRef.current.length > 1;

                if (e.altKey && onDuplicateNodes) {
                  e.preventDefault();
                  const sourceIds = isInMultiSelection
                    ? effectiveSelectedIdsRef.current
                    : [node.id];
                  const duplicated = onDuplicateNodes(sourceIds);
                  const clones = duplicated?.clones ?? [];
                  if (clones.length > 0) {
                    const anchorClone =
                      clones.find((c) => c.sourceId === node.id) ?? clones[0];
                    dragNodeRef.current = {
                      anchorId: anchorClone.id,
                      pointerStartX: e.clientX,
                      pointerStartY: e.clientY,
                      items: clones.map((c) => ({ id: c.id, origX: c.x, origY: c.y })),
                      mergeKey: `move:${Date.now().toString(36)}:${clones
                        .map((c) => c.id)
                        .sort()
                        .join(',')}`,
                    };
                    return;
                  }
                }

                const isMultiToggle = e.shiftKey || e.ctrlKey || e.metaKey;
                if (isMultiToggle && onToggleSelectNode) {
                  onToggleSelectNode(node.id);
                  return;
                }

                const draggingGroup = isInMultiSelection;

                if (!draggingGroup) {
                  onSelectNode(node.id);
                }

                const dragItems = draggingGroup
                  ? effectiveSelectedIdsRef.current
                      .map((id) => nodeMap.get(id))
                      .filter((n): n is WorkflowNode => Boolean(n))
                      .map((n) => ({ id: n.id, origX: n.x, origY: n.y }))
                  : [{ id: node.id, origX: node.x, origY: node.y }];

                dragNodeRef.current = {
                  anchorId: node.id,
                  pointerStartX: e.clientX,
                  pointerStartY: e.clientY,
                  items: dragItems,
                  mergeKey: `move:${Date.now().toString(36)}:${dragItems.map((i) => i.id).sort().join(',')}`,
                };
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setQuickAddMenu(null);
                onSelectNode(node.id);
                setContextMenu({ x: e.clientX, y: e.clientY, nodeId: node.id });
              }}
              style={{
                left: node.x,
                top: node.y,
                width: NODE_WIDTH,
                minHeight: NODE_HEIGHT,
                '--wf-accent-rgb': accent.rgb,
                '--wf-select-rgb': canvasAccent.rgb,
              } as React.CSSProperties}
              data-wf-node="true"
              data-wf-node-id={node.id}
              data-theme={canvasPalette.isDark ? 'dark' : 'light'}
              data-state={effectiveState}
              data-selected={isSelected ? 'true' : 'false'}
              data-disabled={node.disabled ? 'true' : 'false'}
              className={`kjl-wf-node group absolute rounded-2xl ${canvasPalette.nodeSurfaceClass}`}
            >
              <span className="kjl-wf-node__aura" aria-hidden="true" />
              <span className="kjl-wf-node__beam" aria-hidden="true" />

              {/* Breakpoint indicator */}
              {breakpointSet.has(node.id) && (
                <span title="Point d’arrêt actif (F9)" className="kjl-wf-node__breakpoint">
                  <span />
                </span>
              )}

              {/* Input Port (left) */}
              {meta.hasInput && (
                <div
                  onMouseEnter={() =>
                    setHoveredPortTip({
                      nodeId: node.id,
                      portId: 'in',
                      x: node.x,
                      y: node.y + 50,
                    })
                  }
                  onMouseLeave={() =>
                    setHoveredPortTip((curr) =>
                      curr?.nodeId === node.id && curr?.portId === 'in' ? null : curr
                    )
                  }
                  style={
                    {
                      top: 50,
                      '--wf-port-rgb':
                        hoveredInputNodeId === node.id || incomingNodeIds.has(node.id)
                          ? '16, 185, 129'
                          : '148, 163, 184',
                    } as React.CSSProperties
                  }
                  className={`kjl-wf-port absolute -left-2 -translate-y-1/2 cursor-help ${
                    hoveredInputNodeId === node.id ? 'kjl-wf-port--hot scale-125' : ''
                  }`}
                />
              )}

              {/* Output Ports (right) */}
              {meta.outputs.map((port) => {
                const topY =
                  node.type === 'logic_condition'
                    ? port.id === 'true'
                      ? 36
                      : 68
                    : 50;
                const portRgb = port.id === 'false' ? '245, 158, 11' : '16, 185, 129';

                return (
                  <div
                    key={port.id}
                    style={{ top: topY }}
                    className="absolute -right-2 -translate-y-1/2 flex items-center"
                  >
                    {node.type === 'logic_condition' && (
                      <span
                        className="mr-3 text-[9px] font-bold uppercase tracking-wide pointer-events-none"
                        style={{
                          color:
                            port.id === 'true'
                              ? canvasPalette.isDark
                                ? '#34d399'
                                : '#047857'
                              : canvasPalette.isDark
                                ? '#fbbf24'
                                : '#b45309',
                        }}
                      >
                        {port.label}
                      </span>
                    )}
                    <button
                      type="button"
                      onMouseEnter={() => {
                        const p = getPortPosition(node, port.id);
                        setHoveredPortTip({
                          nodeId: node.id,
                          portId: port.id,
                          x: p.x,
                          y: p.y,
                        });
                      }}
                      onMouseLeave={() =>
                        setHoveredPortTip((curr) =>
                          curr?.nodeId === node.id && curr?.portId === port.id ? null : curr
                        )
                      }
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        setHoveredPortTip(null);
                        const p = getPortPosition(node, port.id);
                        setWireDraft({
                          sourceId: node.id,
                          sourcePort: port.id,
                          x1: p.x,
                          y1: p.y,
                          x2: p.x + 24,
                          y2: p.y,
                        });
                      }}
                      style={{ '--wf-port-rgb': portRgb } as React.CSSProperties}
                      className="kjl-wf-port cursor-crosshair hover:scale-125"
                    />
                    <button
                      type="button"
                      title="Ajouter une étape connectée"
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        setHoveredPortTip(null);
                        const p = getPortPosition(node, port.id);
                        setQuickAddMenu({
                          sourceNodeId: node.id,
                          sourcePort: port.id,
                          x: p.x + 18,
                          y: p.y - 16,
                        });
                      }}
                      className="kjl-wf-add-btn ml-1 opacity-0 group-hover:opacity-100"
                    >
                      <Plus size={11} />
                    </button>
                  </div>
                );
              })}

              {/* Floating Quick Actions Dock */}
              <div
                className={`kjl-wf-node__actions absolute -top-9 right-2 z-30 flex items-center gap-0.5 p-1 rounded-xl border transition-all duration-200 ${
                  isSelected
                    ? 'opacity-100 translate-y-0 pointer-events-auto'
                    : 'opacity-0 translate-y-1 pointer-events-none group-hover:opacity-100 group-hover:translate-y-0 group-hover:pointer-events-auto'
                }`}
              >
                <button
                  type="button"
                  title={node.disabled ? 'Réactiver cette étape' : 'Désactiver cette étape'}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    onToggleDisableNode(node.id);
                  }}
                  className="kjl-wf-node__action"
                >
                  {node.disabled ? <EyeOff size={12} /> : <Eye size={12} />}
                </button>
                <button
                  type="button"
                  title="Supprimer ce nœud"
                  data-danger="true"
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    onDeleteNode(node.id);
                  }}
                  className="kjl-wf-node__action"
                >
                  <Trash2 size={12} />
                </button>
              </div>

              {/* Node Content */}
              <div className="relative z-10 px-3 pb-3 pt-2.5 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      className={`kjl-wf-node__icon w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${accent.iconText}`}
                    >
                      {status === 'running' ? (
                        <Loader2 size={15} className="animate-spin" />
                      ) : (
                        getNodeIcon(node.type, 15)
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className={`text-[12.5px] leading-tight font-semibold truncate ${canvasPalette.nodeTitleClass}`}>
                        {node.label}
                      </p>
                      <p className={`mt-0.5 text-[9px] font-semibold uppercase tracking-[0.09em] truncate ${canvasPalette.nodeSubtleClass}`}>
                        {accent.label}
                        {node.disabled ? ' · Désactivé' : ''}
                      </p>
                    </div>
                  </div>

                  <span
                    className="kjl-wf-status-pill shrink-0"
                    data-tone={node.disabled ? 'skipped' : statusMeta.tone}
                  >
                    <span className="kjl-wf-status-dot" />
                    {node.disabled ? 'Désactivé' : statusMeta.label}
                  </span>
                </div>

                {/* Config Summary */}
                <div
                  className={`kjl-wf-node__well flex items-center gap-1.5 text-[11px] rounded-xl px-2.5 py-1.5 border ${
                    canvasPalette.isDark
                      ? 'text-slate-300 border-white/10'
                      : 'text-slate-600 border-slate-200/70'
                  }`}
                >
                  {summary.swatch && (
                    <span
                      className="w-2.5 h-2.5 rounded-sm border border-slate-400/50 shrink-0"
                      style={{ backgroundColor: summary.swatch }}
                    />
                  )}
                  <span className="truncate font-mono text-[10.5px]">{summary.text}</span>
                </div>

                {/* Execution Telemetry Row */}
                <div className={`flex items-center justify-between gap-2 text-[10.5px] font-mono tabular-nums pt-1.5 border-t ${canvasPalette.nodeDividerClass}`}>
                  <span
                    className="kjl-wf-node__status-text flex items-center gap-1.5 truncate"
                    data-tone={node.disabled ? 'skipped' : statusMeta.tone}
                  >
                    {status === 'success' && <CheckCircle2 size={11} className="shrink-0" />}
                    {status === 'error' && <XCircle size={11} className="shrink-0" />}
                    {status === 'waiting_confirm' && <PauseCircle size={11} className="shrink-0" />}
                    {(status === 'idle' || status === 'queued' || status === 'running' || status === 'skipped') && (
                      <span className="kjl-wf-node__led" />
                    )}
                    {status === 'idle' && 'Prêt'}
                    {status === 'queued' && 'En file'}
                    {status === 'running' && 'Exécution…'}
                    {status === 'waiting_confirm' && 'Validation requise'}
                    {status === 'skipped' && 'Ignoré'}
                    {status === 'error' && 'Échec'}
                    {status === 'success' &&
                      (typeof exec?.processedCount === 'number'
                        ? `${exec.processedCount} élém.`
                        : 'Terminé')}
                  </span>

                  <span className="kjl-wf-node__duration shrink-0">
                    {typeof exec?.durationMs === 'number' ? `${exec.durationMs} ms` : '—'}
                  </span>
                </div>

                {/* Real-time native AutoCAD chain execution strip */}
                {exec?.nativeSteps && exec.nativeSteps.length > 0 && (() => {
                  const doneCount = exec.nativeSteps.filter((st) => st.status === 'success').length;
                  const totalCount = exec.nativeSteps.length;
                  const pct = Math.round((doneCount / Math.max(1, totalCount)) * 100);
                  return (
                    <div className="pt-1.5 border-t border-slate-100 dark:border-slate-800/80 space-y-1">
                      <div className="flex items-center justify-between gap-1 text-[9.5px] font-mono">
                        <span className="text-slate-500 dark:text-slate-400 truncate">
                          {status === 'running' && exec.activeCommand
                            ? `↳ ${exec.activeCommand}`
                            : 'Chaîne native'}
                        </span>
                        <span className="text-slate-400 dark:text-slate-500 tabular-nums shrink-0">
                          {doneCount}/{totalCount}
                        </span>
                      </div>
                      <div className="h-1 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div
                          className={`h-full transition-all duration-200 ${
                            exec.nativeSteps.some((st) => st.status === 'error')
                              ? 'bg-amber-500'
                              : status === 'running'
                                ? 'bg-sky-500'
                                : 'bg-emerald-500'
                          }`}
                          style={{ width: `${Math.max(status === 'running' ? 12 : 0, pct)}%` }}
                        />
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {exec.nativeSteps.map((st) => (
                          <span
                            key={st.id}
                            title={`${st.label}${st.detail ? ` — ${st.detail}` : ''}${typeof st.durationMs === 'number' ? ` (${st.durationMs} ms)` : ''}`}
                            className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[9px] font-mono border ${
                              st.status === 'success'
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/70'
                                : st.status === 'error'
                                  ? 'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/40 dark:text-red-300 dark:border-red-800/70'
                                  : st.status === 'running'
                                    ? 'bg-sky-50 text-sky-700 border-sky-300 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-700'
                                    : 'bg-slate-50 text-slate-400 border-slate-200 dark:bg-slate-900 dark:text-slate-500 dark:border-slate-800'
                            }`}
                          >
                            {st.status === 'running' && <Loader2 size={8} className="animate-spin shrink-0" />}
                            {st.status === 'success' && <CheckCircle2 size={8} className="shrink-0" />}
                            {st.status === 'error' && <XCircle size={8} className="shrink-0" />}
                            <span>{st.command}</span>
                          </span>
                        ))}
                      </div>
                    </div>
                  );
                })()}
              </div>
            </div>
          );
        })}

        {/* Floating Quick-Add Menu beside Output Port */}
        {quickAddMenu && (
          <div
            onPointerDown={(e) => e.stopPropagation()}
            onWheel={(e) => e.stopPropagation()}
            style={{ left: quickAddMenu.x, top: quickAddMenu.y }}
            className="absolute z-40 w-64 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-2xl overflow-hidden"
          >
            <div className="px-3 py-2 bg-slate-50 dark:bg-slate-950 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                Chaîner une étape
              </span>
              <button
                type="button"
                onClick={() => setQuickAddMenu(null)}
                className="text-xs text-slate-400 hover:text-slate-600"
              >
                ×
              </button>
            </div>
            <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/60">
              {WORKFLOW_NODE_CATALOG.filter((item) => item.hasInput).map((item) => {
                const acc = categoryAccent(item.category);
                return (
                  <button
                    key={item.type}
                    type="button"
                    onClick={() => {
                      onQuickAddAfterNode(
                        quickAddMenu.sourceNodeId,
                        quickAddMenu.sourcePort,
                        item.type
                      );
                      setQuickAddMenu(null);
                    }}
                    className="w-full px-3 py-2 text-left flex items-center gap-2.5 hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors"
                  >
                    <span
                      className={`w-6 h-6 rounded-md flex items-center justify-center shrink-0 ${acc.iconBg} ${acc.iconText}`}
                    >
                      {getNodeIcon(item.type, 13)}
                    </span>
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-slate-800 dark:text-slate-100 truncate">
                        {item.label}
                      </p>
                      <p className="text-[10px] text-slate-400 truncate">{item.shortDesc}</p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}
        {/* Live Port Flow-Contract Tooltip (Option 3) */}
        {hoveredPortTip && !wireDraft && !quickAddMenu && (() => {
          const hoveredNode = nodeMap.get(hoveredPortTip.nodeId);
          if (!hoveredNode) return null;
          const contract = NODE_FLOW_CONTRACTS[hoveredNode.type];
          const isInput = hoveredPortTip.portId === 'in';
          const isConnectedIn = incomingNodeIds.has(hoveredNode.id);
          const portLabel =
            hoveredPortTip.portId === 'in'
              ? 'Port d’entrée'
              : hoveredPortTip.portId === 'true'
                ? 'Port Sortie · Oui'
                : hoveredPortTip.portId === 'false'
                  ? 'Port Sortie · Non'
                  : 'Port de sortie';

          return (
            <div
              style={{
                left: isInput ? hoveredPortTip.x - 246 : hoveredPortTip.x + 16,
                top: hoveredPortTip.y - 26,
              }}
              className="pointer-events-none absolute z-40 w-60 bg-slate-900 dark:bg-slate-800 text-white border border-slate-700 rounded-xl shadow-2xl p-2.5 space-y-1"
            >
              <p className="text-[10.5px] font-semibold text-emerald-400">
                {portLabel} · {hoveredNode.label}
              </p>
              <p className="text-[11px] text-slate-200 leading-snug">
                {isInput ? contract.inputs : contract.outputs}
              </p>
              {isInput && !isConnectedIn && (
                <p className="text-[10px] text-amber-300 leading-snug">
                  Non connecté — tirez un fil depuis une étape amont.
                </p>
              )}
              {!isInput && (
                <p className="text-[10px] font-mono text-slate-400">
                  Glisser → relier · + → chaîner
                </p>
              )}
            </div>
          );
        })()}
      </div>

      {/* Empty Canvas State */}
      {nodes.length === 0 && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
          <div className="text-center max-w-sm px-6 py-5 rounded-2xl bg-white/90 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 shadow-sm">
            <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
              Canevas de workflow vide
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Ajoutez un nœud Source depuis la palette à gauche ou chargez un modèle CAD prêt à l’emploi.
            </p>
          </div>
        </div>
      )}

      {/* Floating Multi-Selection Action Bar */}
      <WorkflowSelectionBar
        count={effectiveSelectedIds.length}
        allDisabled={allSelectedDisabled}
        onAlign={(mode) => onAlignNodes?.(effectiveSelectedIds, mode)}
        onToggleDisable={() => {
          if (onToggleDisableNodes) onToggleDisableNodes(effectiveSelectedIds);
          else effectiveSelectedIds.forEach((id) => onToggleDisableNode(id));
        }}
        onDuplicate={() => onDuplicateNodes?.(effectiveSelectedIds)}
        onDelete={() => {
          if (onDeleteNodes) onDeleteNodes(effectiveSelectedIds);
          else effectiveSelectedIds.forEach((id) => onDeleteNode(id));
        }}
        onClear={() => {
          if (onSelectNodes) onSelectNodes([]);
          else onSelectNode(null);
        }}
      />

      <WorkflowThemePopover
        open={themePopoverOpen}
        prefs={themePrefs}
        onChange={handleThemePrefsChange}
        onClose={() => setThemePopoverOpen(false)}
      />

      {/* Bottom-Left Canvas Controls */}
      <div
        data-wf-help="canvas-controls"
        onPointerDown={(e) => e.stopPropagation()}
        className="absolute bottom-4 left-4 flex items-center gap-1 bg-white/95 dark:bg-slate-900/95 backdrop-blur border border-slate-200 dark:border-slate-800 rounded-xl p-1 shadow-sm flex-wrap max-w-[calc(100%-13rem)]"
      >
        <div className="flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={() => setToolMode('pan')}
            title="Mode déplacement (Main) — maintenez Maj pour sélectionner"
            className={`p-1.5 rounded-md transition-colors ${
              toolMode === 'pan'
                ? 'bg-white dark:bg-slate-800 text-emerald-600 dark:text-emerald-400 shadow-sm'
                : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <Hand size={13} />
          </button>
          <button
            type="button"
            onClick={() => setToolMode('select')}
            title="Mode sélection par cadre (Marquee)"
            className={`p-1.5 rounded-md transition-colors ${
              toolMode === 'select'
                ? 'bg-white dark:bg-slate-800 text-emerald-600 dark:text-emerald-400 shadow-sm'
                : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <BoxSelect size={13} />
          </button>
        </div>
        <button
          type="button"
          onClick={toggleSnapToGrid}
          aria-pressed={snapToGrid}
          title={
            snapToGrid
              ? 'Magnétisme activé (maintenir Alt pour désactiver temporairement)'
              : 'Activer le magnétisme et les guides d’alignement'
          }
          className={`px-2 py-1.5 rounded-lg text-[11px] font-medium flex items-center gap-1 whitespace-nowrap transition-colors ${
            snapToGrid
              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
              : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          <Magnet size={13} />
          Aimant
        </button>
        <button
          type="button"
          onClick={() => setThemePopoverOpen((open) => !open)}
          aria-expanded={themePopoverOpen}
          data-wf-theme-toggle="true"
          data-wf-help="canvas-style"
          title="Choisir un thème et un motif de fond"
          className={`px-2 py-1.5 rounded-lg text-[11px] font-medium flex items-center gap-1 whitespace-nowrap transition-colors ${
            themePopoverOpen
              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
              : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          <Palette size={13} />
          Thème
        </button>
        <div className="w-px h-4 bg-slate-200 dark:bg-slate-800 mx-0.5" />
        <button
          type="button"
          onClick={() => zoomStep(-0.12)}
          title="Dézoomer"
          className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
        >
          <Minus size={14} />
        </button>
        <span className="px-1 text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-300 w-11 text-center">
          {Math.round(viewport.zoom * 100)}%
        </span>
        <button
          type="button"
          onClick={() => zoomStep(0.12)}
          title="Zoomer"
          className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
        >
          <Plus size={14} />
        </button>
        <div className="w-px h-4 bg-slate-200 dark:bg-slate-800 mx-0.5" />
        <button
          type="button"
          onClick={fitToView}
          title="Ajuster à la vue"
          className="px-2 py-1.5 rounded-lg text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1.5 whitespace-nowrap transition-colors"
        >
          <Maximize2 size={13} />
          Ajuster
        </button>
        <button
          type="button"
          onClick={() => {
            onAutoLayout();
            setTimeout(() => fitToView(), 50);
          }}
          title="Réorganiser automatiquement les nœuds"
          className="px-2 py-1.5 rounded-lg text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1.5 whitespace-nowrap transition-colors"
        >
          <Network size={13} />
          Organiser
        </button>
        <button
          type="button"
          onClick={onToggleRoutingMode}
          title="Basculer entre fils courbes et tracé orthogonal"
          className="px-2 py-1.5 rounded-lg text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1.5 whitespace-nowrap transition-colors"
        >
          <Spline size={13} />
          {routingMode === 'bezier' ? 'Courbe' : 'Ortho'}
        </button>
        <button
          type="button"
          onClick={toggleMinimap}
          aria-pressed={showMinimap}
          title={showMinimap ? 'Masquer la mini-carte' : 'Afficher la mini-carte'}
          className={`hidden md:flex p-1.5 rounded-lg transition-colors ${
            showMinimap
              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
              : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          <MapIcon size={13} />
        </button>
        <div className="w-px h-4 bg-slate-200 dark:bg-slate-800 mx-0.5" />
        <button
          type="button"
          data-wf-theme-toggle="true"
          onClick={() => setThemePopoverOpen((prev) => !prev)}
          aria-pressed={themePopoverOpen}
          title="Thèmes et motifs de fond du canevas"
          className={`px-2 py-1.5 rounded-lg text-[11px] font-medium flex items-center gap-1 whitespace-nowrap transition-colors ${
            themePopoverOpen
              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
              : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          <Palette size={13} />
          <span className="hidden sm:inline">Thème</span>
        </button>
      </div>

      <WorkflowThemePopover
        open={themePopoverOpen}
        prefs={themePrefs}
        onChange={handleThemePrefsChange}
        onClose={() => setThemePopoverOpen(false)}
      />

      {/* Bottom-Right Interactive Mini-Map */}
      {nodes.length > 0 && showMinimap && (
        <div
          ref={minimapElRef}
          data-wf-help="minimap"
          onPointerDown={(e) => {
            e.stopPropagation();
            minimapDragRef.current = true;
            panToMinimapClientPoint(e.clientX, e.clientY);
          }}
          title="Mini-carte — cliquer ou glisser pour naviguer"
          style={{ backgroundColor: canvasPalette.bg }}
          className="hidden md:flex flex-col absolute bottom-4 right-4 w-48 h-32 backdrop-blur border border-slate-400/30 rounded-xl shadow-md overflow-hidden cursor-pointer opacity-95"
        >
          <div
            onPointerDown={(e) => e.stopPropagation()}
            className="shrink-0 h-6 px-2 flex items-center gap-1.5 border-b select-none"
            style={{
              borderColor: canvasPalette.isDark ? 'rgba(148, 163, 184, 0.16)' : 'rgba(15, 23, 42, 0.08)',
              backgroundColor: canvasPalette.isDark ? 'rgba(15, 23, 42, 0.42)' : 'rgba(255, 255, 255, 0.6)',
              color: canvasPalette.isDark ? 'rgba(226, 232, 240, 0.72)' : 'rgba(30, 41, 59, 0.68)',
            }}
          >
            <MapIcon size={10} className="shrink-0" style={{ color: canvasAccent.hex }} />
            <span className="text-[9.5px] font-semibold uppercase tracking-[0.08em] truncate">
              Mini-carte
            </span>
          </div>
          <svg
            viewBox={`${minimapBounds.minX} ${minimapBounds.minY} ${minimapBounds.width} ${minimapBounds.height}`}
            className="flex-1 min-h-0 w-full"
          >
            {edges.map((e) => {
              const s = nodeMap.get(e.source);
              const t = nodeMap.get(e.target);
              if (!s || !t) return null;
              return (
                <line
                  key={e.id}
                  x1={s.x + NODE_WIDTH}
                  y1={s.y + 50}
                  x2={t.x}
                  y2={t.y + 50}
                  stroke={canvasPalette.wireIdle}
                  strokeWidth={6}
                  strokeOpacity={0.5}
                />
              );
            })}
            {nodes.map((n) => {
              const cat = getCatalogItem(n.type).category;
              const status = nodeStates[n.id]?.status;
              const isSel = selectedIdSet.has(n.id);
              const fill =
                status === 'error'
                  ? '#dc2626'
                  : status === 'success'
                    ? '#16a34a'
                    : categoryAccent(cat).minimap;
              return (
                <rect
                  key={n.id}
                  x={n.x}
                  y={n.y}
                  width={NODE_WIDTH}
                  height={NODE_HEIGHT}
                  rx={16}
                  fill={fill}
                  fillOpacity={isSel ? 1 : 0.72}
                  stroke={isSel ? canvasAccent.hex : 'none'}
                  strokeWidth={isSel ? 22 : 0}
                  style={{ cursor: 'pointer' }}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    onSelectEdge(null);
                    onSelectNode(n.id);
                    focusNodeInCanvas(n.id);
                  }}
                >
                  <title>{n.label} — cliquer pour centrer à 200 %</title>
                </rect>
              );
            })}
            {/* Live viewport frame */}
            <rect
              x={visibleWorldRect.x}
              y={visibleWorldRect.y}
              width={visibleWorldRect.width}
              height={visibleWorldRect.height}
              fill={`rgba(${canvasAccent.rgb}, 0.10)`}
              stroke={canvasAccent.hex}
              strokeWidth={Math.max(8, minimapBounds.width * 0.01)}
              strokeOpacity={0.85}
              rx={12}
              pointerEvents="none"
            />
          </svg>
        </div>
      )}

      <WorkflowContextMenu
        menu={contextMenu}
        nodeLabel={contextMenu?.nodeId ? nodeMap.get(contextMenu.nodeId)?.label : undefined}
        nodeDisabled={contextMenu?.nodeId ? Boolean(nodeMap.get(contextMenu.nodeId)?.disabled) : false}
        hasBreakpoint={contextMenu?.nodeId ? breakpointSet.has(contextMenu.nodeId) : false}
        onClose={() => setContextMenu(null)}
        onRunFromNode={onRunFromNode}
        onToggleBreakpoint={onToggleBreakpoint}
        onDuplicateNode={(id) => onDuplicateNodes?.([id])}
        onToggleDisableNode={onToggleDisableNode}
        onDeleteNode={onDeleteNode}
        onOpenCommandPalette={onOpenCommandPalette}
        onAddNode={onAddNode}
        onFitView={fitToView}
        onAutoLayout={() => {
          onAutoLayout();
          setTimeout(() => fitToView(), 50);
        }}
      />
    </div>
  );
};

export default WorkflowGraphCanvas;
