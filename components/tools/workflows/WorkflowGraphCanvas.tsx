import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Box,
  CheckCircle2,
  Crosshair,
  Eraser,
  Eye,
  EyeOff,
  FileCode2,
  FileSpreadsheet,
  Filter,
  GitBranch,
  Layers,
  Loader2,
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
import {
  getCatalogItem,
  WORKFLOW_NODE_CATALOG,
} from './workflowTemplates';
import { NODE_FLOW_CONTRACTS } from './workflowHelpData';
import {
  NodeExecutionState,
  WorkflowEdge,
  WorkflowNode,
  WorkflowNodeCategory,
  WorkflowNodeType,
} from './workflowTypes';

export const NODE_WIDTH = 272;
export const NODE_HEIGHT = 104;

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
  selectedEdgeId: string | null;
  nodeStates: Record<string, NodeExecutionState>;
  edgeStates: Record<string, 'idle' | 'active' | 'success' | 'skipped' | 'error'>;
  isRunning: boolean;
  onSelectNode: (nodeId: string | null) => void;
  onSelectEdge: (edgeId: string | null) => void;
  onMoveNode: (nodeId: string, x: number, y: number) => void;
  onConnectEdge: (
    sourceId: string,
    sourcePort: 'out' | 'true' | 'false',
    targetId: string
  ) => void;
  onDeleteEdge: (edgeId: string) => void;
  onDeleteNode: (nodeId: string) => void;
  onToggleDisableNode: (nodeId: string) => void;
  onQuickAddAfterNode: (
    sourceNodeId: string,
    sourcePort: 'out' | 'true' | 'false',
    type: WorkflowNodeType
  ) => void;
  onAutoLayout: () => void;
  onToggleRoutingMode: () => void;
}

function getNodeIcon(type: WorkflowNodeType, size = 15) {
  switch (type) {
    case 'source_query_entities':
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
  topBar: string;
  iconBg: string;
  iconText: string;
  label: string;
  minimap: string;
} {
  switch (cat) {
    case 'source':
      return {
        topBar: 'bg-emerald-500',
        iconBg: 'bg-emerald-500/10',
        iconText: 'text-emerald-600 dark:text-emerald-400',
        label: 'Source',
        minimap: '#10b981',
      };
    case 'action':
      return {
        topBar: 'bg-sky-500',
        iconBg: 'bg-sky-500/10',
        iconText: 'text-sky-600 dark:text-sky-400',
        label: 'Action CAD',
        minimap: '#0ea5e9',
      };
    case 'logic':
      return {
        topBar: 'bg-amber-500',
        iconBg: 'bg-amber-500/10',
        iconText: 'text-amber-600 dark:text-amber-400',
        label: 'Logique',
        minimap: '#f59e0b',
      };
    case 'output':
      return {
        topBar: 'bg-violet-500',
        iconBg: 'bg-violet-500/10',
        iconText: 'text-violet-600 dark:text-violet-400',
        label: 'Sortie',
        minimap: '#8b5cf6',
      };
  }
}

function summarizeNodeConfig(node: WorkflowNode): { text: string; swatch?: string } {
  const c = node.config || {};
  switch (node.type) {
    case 'source_query_entities':
      return {
        text: `Calque: ${c.layer || 'Tous'} · Type: ${c.entityType || 'ALL'}`,
      };
    case 'source_select_cad':
      return { text: 'Sélection manuelle dans AutoCAD' };
    case 'source_scan_blocks':
      return { text: c.includeXrefs ? 'Blocs + XRefs du DWG' : 'Blocs hôte du DWG' };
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
      return { text: c.title || 'Tableau AutoCAD' };
    case 'output_export_excel':
      return {
        text: `${c.filePrefix || 'Export'}.${c.format === 'csv' ? 'csv' : 'xlsx'}`,
      };
    case 'output_summary_report':
      return { text: c.title || 'Synthèse pipeline' };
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
  selectedEdgeId,
  nodeStates,
  edgeStates,
  isRunning,
  onSelectNode,
  onSelectEdge,
  onMoveNode,
  onConnectEdge,
  onDeleteEdge,
  onDeleteNode,
  onToggleDisableNode,
  onQuickAddAfterNode,
  onAutoLayout,
  onToggleRoutingMode,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [viewport, setViewport] = useState<ViewportState>({ x: 40, y: 40, zoom: 0.92 });
  const [isPanning, setIsPanning] = useState(false);

  const panStartRef = useRef<{
    pointerX: number;
    pointerY: number;
    vpX: number;
    vpY: number;
  } | null>(null);

  const dragNodeRef = useRef<{
    nodeId: string;
    pointerStartX: number;
    pointerStartY: number;
    origX: number;
    origY: number;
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
    const timer = setTimeout(() => fitToView(), 40);
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver((entries) => {
        const rect = entries[0]?.contentRect;
        if (rect && rect.width >= 40 && rect.height >= 40 && !hasAutoFittedRef.current) {
          fitToView();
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

  useEffect(() => {
    const onPointerMove = (ev: PointerEvent) => {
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

      const drag = dragNodeRef.current;
      if (drag) {
        const zoom = viewportRef.current.zoom || 1;
        const dx = (ev.clientX - drag.pointerStartX) / zoom;
        const dy = (ev.clientY - drag.pointerStartY) / zoom;
        const snappedX = Math.round((drag.origX + dx) / 20) * 20;
        const snappedY = Math.round((drag.origY + dy) / 20) * 20;
        onMoveNode(drag.nodeId, Math.max(20, snappedX), Math.max(20, snappedY));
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
      panStartRef.current = null;
      dragNodeRef.current = null;
      wireDraftRef.current = null;
      hoveredInputRef.current = null;
      setIsPanning(false);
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
  }, [onMoveNode, onConnectEdge]);

  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      if (
        ev.target instanceof HTMLInputElement ||
        ev.target instanceof HTMLTextAreaElement ||
        ev.target instanceof HTMLSelectElement
      ) {
        return;
      }
      if (ev.key === 'Delete' || ev.key === 'Backspace') {
        if (selectedEdgeId) {
          ev.preventDefault();
          onDeleteEdge(selectedEdgeId);
        }
      } else if (ev.key === 'Escape') {
        setQuickAddMenu(null);
        setWireDraft(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedEdgeId, onDeleteEdge]);

  const handleWheel = (ev: React.WheelEvent<HTMLDivElement>) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const factor = ev.deltaY < 0 ? 1.09 : 0.92;
    const mouseX = ev.clientX - rect.left;
    const mouseY = ev.clientY - rect.top;
    setViewport((prev) => {
      const nextZoom = Math.min(1.65, Math.max(0.38, prev.zoom * factor));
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
    setQuickAddMenu(null);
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
      const nextZoom = Math.min(1.65, Math.max(0.38, prev.zoom + delta));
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

  // Minimap bounds
  const minimapBounds = useMemo(() => {
    if (nodes.length === 0) return { minX: 0, minY: 0, width: 1200, height: 700 };
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    nodes.forEach((n) => {
      minX = Math.min(minX, n.x - 60);
      minY = Math.min(minY, n.y - 60);
      maxX = Math.max(maxX, n.x + NODE_WIDTH + 60);
      maxY = Math.max(maxY, n.y + NODE_HEIGHT + 60);
    });
    return {
      minX,
      minY,
      width: Math.max(600, maxX - minX),
      height: Math.max(360, maxY - minY),
    };
  }, [nodes]);

  const gridSpacing = Math.max(12, 20 * viewport.zoom);

  return (
    <div
      ref={containerRef}
      data-wf-help="canvas-graph"
      onWheel={handleWheel}
      onPointerDown={handleCanvasPointerDown}
      className={`relative w-full h-full overflow-hidden select-none bg-slate-50 dark:bg-slate-950 ${
        isPanning ? 'cursor-grabbing' : 'cursor-grab'
      }`}
      style={{
        backgroundImage:
          'radial-gradient(circle, rgba(148, 163, 184, 0.35) 1px, transparent 1px)',
        backgroundSize: `${gridSpacing}px ${gridSpacing}px`,
        backgroundPosition: `${viewport.x}px ${viewport.y}px`,
      }}
    >
      {/* Transformed Stage */}
      <div
        className="absolute inset-0 origin-top-left"
        style={{
          transform: `translate3d(${viewport.x}px, ${viewport.y}px, 0) scale(${viewport.zoom})`,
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
              <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" fill="#94a3b8" />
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

            let strokeColor = '#94a3b8';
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
              strokeColor = '#94a3b8';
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
        </svg>

        {/* Nodes Layer */}
        {nodes.map((node) => {
          const meta = getCatalogItem(node.type);
          const accent = categoryAccent(meta.category);
          const exec = nodeStates[node.id];
          const isSelected = selectedNodeId === node.id;
          const summary = summarizeNodeConfig(node);
          const status = exec?.status || 'idle';

          let borderClass =
            'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700';
          if (isSelected) {
            borderClass =
              'border-emerald-500 ring-2 ring-emerald-500/20 shadow-lg';
          } else if (status === 'running' || status === 'waiting_confirm') {
            borderClass =
              'border-emerald-500 ring-2 ring-emerald-500/35 shadow-lg';
          } else if (status === 'error') {
            borderClass = 'border-red-500 ring-2 ring-red-500/20';
          } else if (status === 'success') {
            borderClass = 'border-emerald-500/60';
          }

          return (
            <div
              key={node.id}
              onPointerDown={(e) => {
                e.stopPropagation();
                setQuickAddMenu(null);
                onSelectNode(node.id);
                onSelectEdge(null);
                dragNodeRef.current = {
                  nodeId: node.id,
                  pointerStartX: e.clientX,
                  pointerStartY: e.clientY,
                  origX: node.x,
                  origY: node.y,
                };
              }}
              style={{
                left: node.x,
                top: node.y,
                width: NODE_WIDTH,
                minHeight: NODE_HEIGHT,
              }}
              className={`group absolute rounded-xl bg-white dark:bg-slate-900 border transition-shadow duration-150 shadow-sm ${borderClass} ${
                node.disabled || status === 'skipped' ? 'opacity-55' : ''
              }`}
            >
              {/* Crisp 2px top category bar */}
              <div className={`h-0.5 w-full rounded-t-xl ${accent.topBar}`} />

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
                  style={{ top: 50 }}
                  className={`absolute -left-2 -translate-y-1/2 w-3.5 h-3.5 rounded-full border-2 transition-transform cursor-help ${
                    hoveredInputNodeId === node.id
                      ? 'scale-125 bg-emerald-500 border-white dark:border-slate-900'
                      : incomingNodeIds.has(node.id)
                        ? 'bg-emerald-500/20 border-emerald-500'
                        : 'bg-white dark:bg-slate-900 border-slate-400 dark:border-slate-600'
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
                const portColor =
                  port.id === 'true'
                    ? 'border-emerald-500 hover:bg-emerald-500'
                    : port.id === 'false'
                      ? 'border-amber-500 hover:bg-amber-500'
                      : 'border-emerald-500 hover:bg-emerald-500';

                return (
                  <div
                    key={port.id}
                    style={{ top: topY }}
                    className="absolute -right-2 -translate-y-1/2 flex items-center"
                  >
                    {node.type === 'logic_condition' && (
                      <span
                        className={`mr-3 text-[9px] font-bold uppercase pointer-events-none ${
                          port.id === 'true'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-amber-600 dark:text-amber-400'
                        }`}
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
                      className={`w-3.5 h-3.5 rounded-full border-2 bg-white dark:bg-slate-900 transition-transform hover:scale-125 cursor-crosshair ${portColor}`}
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
                      className="ml-1 w-5 h-5 rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-emerald-600 hover:border-emerald-500 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity shadow-sm cursor-pointer"
                    >
                      <Plus size={11} />
                    </button>
                  </div>
                );
              })}

              {/* Node Content */}
              <div className="p-3 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${accent.iconBg} ${accent.iconText}`}
                    >
                      {status === 'running' ? (
                        <Loader2 size={15} className="animate-spin" />
                      ) : (
                        getNodeIcon(node.type, 15)
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {node.label}
                      </p>
                      <p className="text-[10px] text-slate-400 dark:text-slate-500 truncate">
                        {accent.label}
                        {node.disabled ? ' · Désactivé' : ''}
                      </p>
                    </div>
                  </div>

                  {/* Quick Hover Actions */}
                  <div
                    className={`flex items-center gap-0.5 transition-opacity ${
                      isSelected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                    }`}
                  >
                    <button
                      type="button"
                      title={node.disabled ? 'Réactiver cette étape' : 'Désactiver cette étape'}
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        onToggleDisableNode(node.id);
                      }}
                      className="p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      {node.disabled ? <EyeOff size={12} /> : <Eye size={12} />}
                    </button>
                    <button
                      type="button"
                      title="Supprimer ce nœud"
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        onDeleteNode(node.id);
                      }}
                      className="p-1 rounded text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                </div>

                {/* Config Summary */}
                <div className="flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-slate-950/70 border border-slate-100 dark:border-slate-800/80 rounded-lg px-2 py-1.5">
                  {summary.swatch && (
                    <span
                      className="w-2.5 h-2.5 rounded-sm border border-slate-300 dark:border-slate-700 shrink-0"
                      style={{ backgroundColor: summary.swatch }}
                    />
                  )}
                  <span className="truncate font-mono text-[10.5px]">{summary.text}</span>
                </div>

                {/* Unboxed Execution Telemetry Row */}
                <div className="flex items-center justify-between gap-2 text-[10.5px] font-mono tabular-nums pt-0.5 border-t border-slate-100 dark:border-slate-800/80">
                  <span
                    className={`flex items-center gap-1 truncate ${
                      status === 'success'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : status === 'error'
                          ? 'text-red-600 dark:text-red-400'
                          : status === 'running' || status === 'waiting_confirm'
                            ? 'text-sky-600 dark:text-sky-400'
                            : 'text-slate-400 dark:text-slate-500'
                    }`}
                  >
                    {status === 'success' && <CheckCircle2 size={11} className="shrink-0" />}
                    {status === 'error' && <XCircle size={11} className="shrink-0" />}
                    {status === 'waiting_confirm' && <PauseCircle size={11} className="shrink-0" />}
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

                  <span className="text-slate-400 dark:text-slate-500 shrink-0">
                    {typeof exec?.durationMs === 'number' ? `${exec.durationMs} ms` : '—'}
                  </span>
                </div>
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

      {/* Bottom-Left Canvas Controls */}
      <div
        data-wf-help="canvas-controls"
        onPointerDown={(e) => e.stopPropagation()}
        className="absolute bottom-4 left-4 flex items-center gap-1.5 bg-white/95 dark:bg-slate-900/95 backdrop-blur border border-slate-200 dark:border-slate-800 rounded-xl p-1 shadow-sm"
      >
        <button
          type="button"
          onClick={() => zoomStep(-0.12)}
          title="Dézoomer"
          className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
        >
          <Minus size={14} />
        </button>
        <span className="px-1.5 text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-300 w-12 text-center">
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
      </div>

      {/* Bottom-Right Mini-Map */}
      {nodes.length > 0 && (
        <div
          data-wf-help="minimap"
          onPointerDown={(e) => {
            e.stopPropagation();
            const rect = e.currentTarget.getBoundingClientRect();
            const relX = (e.clientX - rect.left) / rect.width;
            const relY = (e.clientY - rect.top) / rect.height;
            const targetCanvasX = minimapBounds.minX + relX * minimapBounds.width;
            const targetCanvasY = minimapBounds.minY + relY * minimapBounds.height;
            const hostRect = containerRef.current?.getBoundingClientRect();
            if (hostRect) {
              setViewport((prev) => ({
                ...prev,
                x: hostRect.width / 2 - targetCanvasX * prev.zoom,
                y: hostRect.height / 2 - targetCanvasY * prev.zoom,
              }));
            }
          }}
          title="Mini-carte — cliquer pour recentrer"
          className="hidden md:block absolute bottom-4 right-4 w-44 h-28 bg-white/90 dark:bg-slate-900/90 backdrop-blur border border-slate-200 dark:border-slate-800 rounded-xl shadow-sm overflow-hidden cursor-pointer"
        >
          <svg
            viewBox={`${minimapBounds.minX} ${minimapBounds.minY} ${minimapBounds.width} ${minimapBounds.height}`}
            className="w-full h-full"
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
                  stroke="#94a3b8"
                  strokeWidth={6}
                  strokeOpacity={0.45}
                />
              );
            })}
            {nodes.map((n) => {
              const cat = getCatalogItem(n.type).category;
              const status = nodeStates[n.id]?.status;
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
                  fillOpacity={selectedNodeId === n.id ? 1 : 0.72}
                  stroke={selectedNodeId === n.id ? '#0f172a' : 'none'}
                  strokeWidth={14}
                />
              );
            })}
          </svg>
        </div>
      )}
    </div>
  );
};

export default WorkflowGraphCanvas;
