import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  cloneWorkflowDefinition,
  GraphSnapshotCommand,
  WorkflowCommandHistory,
} from '../editor/WorkflowCommandHistory';
import { autoLayoutWorkflow, createWorkflowNode } from '../workflowTemplates';
import type {
  WorkflowDefinition,
  WorkflowEdge,
  WorkflowNode,
  WorkflowNodeType,
  WorkflowVariable,
} from '../workflowTypes';

export type WorkflowAlignMode = 'left' | 'top' | 'center_y' | 'distribute_x';

export interface DuplicateNodesResult {
  clones: Array<{ id: string; x: number; y: number; sourceId: string }>;
}

function makeCloneStamp(): string {
  return `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
}

function cloneNodeData<T extends WorkflowNode>(node: T): T {
  return { ...node, config: JSON.parse(JSON.stringify(node.config || {})) };
}

export interface UseWorkflowEditorOptions {
  initialWorkflow: WorkflowDefinition;
  isActive?: boolean;
}

export function useWorkflowEditor({
  initialWorkflow,
  isActive = true,
}: UseWorkflowEditorOptions) {
  const [workflow, setWorkflow] = useState<WorkflowDefinition>(() =>
    cloneWorkflowDefinition(initialWorkflow)
  );
  const workflowRef = useRef<WorkflowDefinition>(workflow);
  workflowRef.current = workflow;

  const [selectedNodeIds, setSelectedNodeIdsState] = useState<string[]>(() =>
    initialWorkflow.nodes[0]?.id ? [initialWorkflow.nodes[0].id] : []
  );
  const selectedNodeIdsRef = useRef<string[]>(selectedNodeIds);
  selectedNodeIdsRef.current = selectedNodeIds;

  const setSelectedNodeIds = useCallback((ids: string[] | ((prev: string[]) => string[])) => {
    setSelectedNodeIdsState((prev) => {
      const raw = typeof ids === 'function' ? ids(prev) : ids;
      const seen = new Set<string>();
      const unique: string[] = [];
      for (const id of raw) {
        if (!id || seen.has(id)) continue;
        seen.add(id);
        unique.push(id);
      }
      selectedNodeIdsRef.current = unique;
      return unique;
    });
  }, []);

  const setSelectedNodeId = useCallback(
    (id: string | null) => {
      setSelectedNodeIds(id ? [id] : []);
    },
    [setSelectedNodeIds]
  );

  const toggleSelectNode = useCallback(
    (id: string) => {
      setSelectedNodeIds((prev) =>
        prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
      );
    },
    [setSelectedNodeIds]
  );

  const selectAllNodes = useCallback(() => {
    setSelectedNodeIds(workflowRef.current.nodes.map((n) => n.id));
  }, [setSelectedNodeIds]);

  const clearSelection = useCallback(() => {
    setSelectedNodeIds([]);
    setSelectedEdgeId(null);
  }, [setSelectedNodeIds]);

  const selectedNodeId = selectedNodeIds.length > 0 ? selectedNodeIds[selectedNodeIds.length - 1] : null;
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);

  const historyRef = useRef<WorkflowCommandHistory>(new WorkflowCommandHistory(60));
  const [, setHistoryTick] = useState(0);

  const commitChange = useCallback(
    (
      label: string,
      updater: (prev: WorkflowDefinition) => WorkflowDefinition,
      options?: { mergeKey?: string; mergeWindowMs?: number }
    ): WorkflowDefinition => {
      const prev = workflowRef.current;
      const next = updater(prev);
      if (next === prev) return prev;
      const cmd = new GraphSnapshotCommand({
        label,
        before: prev,
        after: next,
        mergeKey: options?.mergeKey,
        mergeWindowMs: options?.mergeWindowMs,
      });
      const applied = historyRef.current.executeAndRecord(cmd, prev);
      workflowRef.current = applied;
      setWorkflow(applied);
      setHistoryTick((t) => t + 1);
      return applied;
    },
    []
  );

  const replaceWorkflowResetHistory = useCallback(
    (def: WorkflowDefinition) => {
      const cloned = cloneWorkflowDefinition(def);
      historyRef.current.clear();
      workflowRef.current = cloned;
      setWorkflow(cloned);
      setSelectedNodeIds(cloned.nodes[0]?.id ? [cloned.nodes[0].id] : []);
      setSelectedEdgeId(null);
      setHistoryTick((t) => t + 1);
    },
    [setSelectedNodeIds]
  );

  const syncSavedWorkflowMeta = useCallback((saved: WorkflowDefinition) => {
    const next = cloneWorkflowDefinition(saved);
    workflowRef.current = next;
    setWorkflow(next);
  }, []);

  const reconcileSelectionWithGraph = useCallback(
    (graph: WorkflowDefinition) => {
      const validIds = new Set(graph.nodes.map((n) => n.id));
      setSelectedNodeIds((curr) => {
        const kept = curr.filter((id) => validIds.has(id));
        if (kept.length > 0) return kept;
        return graph.nodes[0]?.id ? [graph.nodes[0].id] : [];
      });
      setSelectedEdgeId((curr) =>
        curr && graph.edges.some((e) => e.id === curr) ? curr : null
      );
    },
    [setSelectedNodeIds]
  );

  const undo = useCallback(() => {
    const restored = historyRef.current.undo(workflowRef.current);
    if (!restored) return false;
    workflowRef.current = restored;
    setWorkflow(restored);
    reconcileSelectionWithGraph(restored);
    setHistoryTick((t) => t + 1);
    return true;
  }, [reconcileSelectionWithGraph]);

  const redo = useCallback(() => {
    const reapplied = historyRef.current.redo(workflowRef.current);
    if (!reapplied) return false;
    workflowRef.current = reapplied;
    setWorkflow(reapplied);
    reconcileSelectionWithGraph(reapplied);
    setHistoryTick((t) => t + 1);
    return true;
  }, [reconcileSelectionWithGraph]);

  const cloneClipboardRef = useRef<{ nodes: WorkflowNode[]; edges: WorkflowEdge[] } | null>(
    null
  );
  const pasteCountRef = useRef(0);

  const copySelectedNodes = useCallback((): number => {
    const idSet = new Set(selectedNodeIdsRef.current);
    const curr = workflowRef.current;
    const nodes = curr.nodes.filter((n) => idSet.has(n.id)).map(cloneNodeData);
    if (nodes.length === 0) return 0;
    const edges = curr.edges
      .filter((e) => idSet.has(e.source) && idSet.has(e.target))
      .map((e) => ({ ...e }));
    cloneClipboardRef.current = { nodes, edges };
    pasteCountRef.current = 0;
    return nodes.length;
  }, []);

  const pasteNodes = useCallback((): void => {
    const clip = cloneClipboardRef.current;
    if (!clip || clip.nodes.length === 0) return;
    pasteCountRef.current += 1;
    const offset = 40 * pasteCountRef.current;
    const pastedIds: string[] = [];
    commitChange(clip.nodes.length > 1 ? `Coller ${clip.nodes.length} nœuds` : 'Coller le nœud', (curr) => {
      const stamp = makeCloneStamp();
      const idMap = new Map<string, string>();
      const clones: WorkflowNode[] = clip.nodes.map((n, idx) => {
        const nextId = `node_${stamp}_${idx}`;
        idMap.set(n.id, nextId);
        pastedIds.push(nextId);
        return {
          ...cloneNodeData(n),
          id: nextId,
          x: Math.max(20, n.x + offset),
          y: Math.max(20, n.y + offset),
        };
      });
      const clonedEdges: WorkflowEdge[] = clip.edges
        .filter((e) => idMap.has(e.source) && idMap.has(e.target))
        .map((e, idx) => ({
          ...e,
          id: `edge_${stamp}_${idx}`,
          source: idMap.get(e.source)!,
          target: idMap.get(e.target)!,
        }));
      return {
        ...curr,
        nodes: [...curr.nodes, ...clones],
        edges: [...curr.edges, ...clonedEdges],
        updatedAt: new Date().toISOString(),
      };
    });
    if (pastedIds.length > 0) {
      setSelectedNodeIds(pastedIds);
      setSelectedEdgeId(null);
    }
  }, [commitChange, setSelectedNodeIds]);

  const duplicateNodes = useCallback(
    (
      nodeIds: string[],
      options?: { dx?: number; dy?: number; select?: boolean }
    ): DuplicateNodesResult => {
      const idSet = new Set(nodeIds);
      const result: DuplicateNodesResult = { clones: [] };
      if (idSet.size === 0) return result;
      const dx = options?.dx ?? 40;
      const dy = options?.dy ?? 40;
      const shouldSelect = options?.select !== false;
      commitChange(
        idSet.size > 1 ? `Dupliquer ${idSet.size} nœuds` : 'Dupliquer le nœud',
        (curr) => {
          const sources = curr.nodes.filter((n) => idSet.has(n.id));
          if (sources.length === 0) return curr;
          const stamp = makeCloneStamp();
          const idMap = new Map<string, string>();
          const clones: WorkflowNode[] = sources.map((n, idx) => {
            const nextId = `node_${stamp}_${idx}`;
            idMap.set(n.id, nextId);
            const clone = {
              ...cloneNodeData(n),
              id: nextId,
              x: Math.max(20, n.x + dx),
              y: Math.max(20, n.y + dy),
            };
            result.clones.push({ id: nextId, x: clone.x, y: clone.y, sourceId: n.id });
            return clone;
          });
          const clonedEdges: WorkflowEdge[] = curr.edges
            .filter((e) => idMap.has(e.source) && idMap.has(e.target))
            .map((e, idx) => ({
              ...e,
              id: `edge_${stamp}_${idx}`,
              source: idMap.get(e.source)!,
              target: idMap.get(e.target)!,
            }));
          return {
            ...curr,
            nodes: [...curr.nodes, ...clones],
            edges: [...curr.edges, ...clonedEdges],
            updatedAt: new Date().toISOString(),
          };
        }
      );
      if (shouldSelect && result.clones.length > 0) {
        setSelectedNodeIds(result.clones.map((c) => c.id));
        setSelectedEdgeId(null);
      }
      return result;
    },
    [commitChange, setSelectedNodeIds]
  );

  useEffect(() => {
    if (!isActive) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) {
        return;
      }
      if (!(e.ctrlKey || e.metaKey)) return;
      const key = e.key.toLowerCase();
      if (key === 'z' && !e.shiftKey) {
        if (historyRef.current.canUndo) {
          e.preventDefault();
          undo();
        }
      } else if (key === 'y' || (key === 'z' && e.shiftKey)) {
        if (historyRef.current.canRedo) {
          e.preventDefault();
          redo();
        }
      } else if (key === 'a') {
        if (workflowRef.current.nodes.length > 0) {
          e.preventDefault();
          selectAllNodes();
        }
      } else if (key === 'd') {
        const ids = selectedNodeIdsRef.current;
        if (ids.length > 0) {
          e.preventDefault();
          duplicateNodes(ids);
        }
      } else if (key === 'c' && !e.shiftKey && !e.altKey) {
        if (copySelectedNodes() > 0) {
          e.preventDefault();
        }
      } else if (key === 'v' && !e.shiftKey && !e.altKey) {
        if (cloneClipboardRef.current && cloneClipboardRef.current.nodes.length > 0) {
          e.preventDefault();
          pasteNodes();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isActive, undo, redo, selectAllNodes, duplicateNodes, copySelectedNodes, pasteNodes]);

  const addPaletteNode = useCallback(
    (
      type: WorkflowNodeType,
      options?: { configPatch?: Record<string, unknown>; label?: string }
    ) => {
      const prev = workflowRef.current;
      const offset = (prev.nodes.length % 5) * 40;
      const baseNode = createWorkflowNode(type, 160 + offset, 140 + offset);
      const newNode: WorkflowNode = {
        ...baseNode,
        ...(options?.label ? { label: options.label } : {}),
        config: options?.configPatch
          ? { ...(baseNode.config || {}), ...options.configPatch }
          : baseNode.config,
      };
      commitChange(`Ajouter « ${newNode.label} »`, (curr) => ({
        ...curr,
        nodes: [...curr.nodes, newNode],
        updatedAt: new Date().toISOString(),
      }));
      setSelectedNodeId(newNode.id);
      setSelectedEdgeId(null);
    },
    [commitChange, setSelectedNodeId]
  );

  const quickAddAfterNode = useCallback(
    (
      sourceNodeId: string,
      sourcePort: 'out' | 'true' | 'false',
      type: WorkflowNodeType
    ) => {
      const src = workflowRef.current.nodes.find((n) => n.id === sourceNodeId);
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
      commitChange(`Chaîner « ${newNode.label} »`, (curr) => ({
        ...curr,
        nodes: [...curr.nodes, newNode],
        edges: [...curr.edges, newEdge],
        updatedAt: new Date().toISOString(),
      }));
      setSelectedNodeId(newNode.id);
    },
    [commitChange]
  );

  const moveNodes = useCallback(
    (updates: Array<{ id: string; x: number; y: number }>, mergeKey?: string) => {
      if (updates.length === 0) return;
      const posMap = new Map(updates.map((u) => [u.id, u]));
      commitChange(
        updates.length > 1 ? `Déplacer ${updates.length} nœuds` : 'Déplacer le nœud',
        (curr) => {
          let changed = false;
          const nextNodes = curr.nodes.map((n) => {
            const target = posMap.get(n.id);
            if (!target || (n.x === target.x && n.y === target.y)) return n;
            changed = true;
            return { ...n, x: target.x, y: target.y };
          });
          return changed ? { ...curr, nodes: nextNodes } : curr;
        },
        {
          mergeKey: mergeKey || `move:${updates.map((u) => u.id).sort().join(',')}`,
          mergeWindowMs: 450,
        }
      );
    },
    [commitChange]
  );

  const moveNode = useCallback(
    (nodeId: string, x: number, y: number) => {
      moveNodes([{ id: nodeId, x, y }], `move:${nodeId}`);
    },
    [moveNodes]
  );

  const connectEdge = useCallback(
    (sourceId: string, sourcePort: 'out' | 'true' | 'false', targetId: string) => {
      if (sourceId === targetId) return;
      commitChange('Connecter deux étapes', (curr) => {
        const exists = curr.edges.some(
          (e) => e.source === sourceId && e.sourcePort === sourcePort && e.target === targetId
        );
        if (exists) return curr;
        return {
          ...curr,
          edges: [
            ...curr.edges,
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
    [commitChange]
  );

  const deleteEdge = useCallback(
    (edgeId: string) => {
      commitChange('Supprimer la liaison', (curr) => ({
        ...curr,
        edges: curr.edges.filter((e) => e.id !== edgeId),
        updatedAt: new Date().toISOString(),
      }));
      setSelectedEdgeId((curr) => (curr === edgeId ? null : curr));
    },
    [commitChange]
  );

  const deleteNodes = useCallback(
    (nodeIds: string[]) => {
      const idSet = new Set(nodeIds);
      if (idSet.size === 0) return;
      commitChange(
        idSet.size > 1 ? `Supprimer ${idSet.size} nœuds` : 'Supprimer le nœud',
        (curr) => ({
          ...curr,
          nodes: curr.nodes.filter((n) => !idSet.has(n.id)),
          edges: curr.edges.filter((e) => !idSet.has(e.source) && !idSet.has(e.target)),
          updatedAt: new Date().toISOString(),
        })
      );
      setSelectedNodeIds((curr) => curr.filter((id) => !idSet.has(id)));
    },
    [commitChange, setSelectedNodeIds]
  );

  const deleteNode = useCallback(
    (nodeId: string) => {
      deleteNodes([nodeId]);
    },
    [deleteNodes]
  );

  const toggleDisableNodes = useCallback(
    (nodeIds: string[]) => {
      const idSet = new Set(nodeIds);
      if (idSet.size === 0) return;
      commitChange(
        idSet.size > 1 ? `Activer/Désactiver ${idSet.size} nœuds` : 'Activer/Désactiver le nœud',
        (curr) => {
          const targets = curr.nodes.filter((n) => idSet.has(n.id));
          if (targets.length === 0) return curr;
          const nextDisabled = targets.some((n) => !n.disabled);
          return {
            ...curr,
            nodes: curr.nodes.map((n) =>
              idSet.has(n.id) ? { ...n, disabled: nextDisabled } : n
            ),
          };
        }
      );
    },
    [commitChange]
  );

  const toggleDisableNode = useCallback(
    (nodeId: string) => {
      toggleDisableNodes([nodeId]);
    },
    [toggleDisableNodes]
  );

  const alignNodes = useCallback(
    (nodeIds: string[], mode: WorkflowAlignMode) => {
      const idSet = new Set(nodeIds);
      if (idSet.size < 2) return;
      const labels: Record<WorkflowAlignMode, string> = {
        left: 'Aligner à gauche',
        top: 'Aligner en haut',
        center_y: 'Centrer verticalement',
        distribute_x: 'Répartir horizontalement',
      };
      commitChange(labels[mode], (curr) => {
        const targets = curr.nodes.filter((n) => idSet.has(n.id));
        if (targets.length < 2) return curr;
        const posMap = new Map<string, { x: number; y: number }>();
        if (mode === 'left') {
          const minX = Math.round(Math.min(...targets.map((n) => n.x)) / 20) * 20;
          targets.forEach((n) => posMap.set(n.id, { x: Math.max(20, minX), y: n.y }));
        } else if (mode === 'top') {
          const minY = Math.round(Math.min(...targets.map((n) => n.y)) / 20) * 20;
          targets.forEach((n) => posMap.set(n.id, { x: n.x, y: Math.max(20, minY) }));
        } else if (mode === 'center_y') {
          const avgY =
            targets.reduce((sum, n) => sum + n.y, 0) / targets.length;
          const targetY = Math.max(20, Math.round(avgY / 20) * 20);
          targets.forEach((n) => posMap.set(n.id, { x: n.x, y: targetY }));
        } else if (mode === 'distribute_x' && targets.length >= 3) {
          const sorted = [...targets].sort((a, b) => a.x - b.x);
          const minX = sorted[0].x;
          const maxX = sorted[sorted.length - 1].x;
          const minSpan = (sorted.length - 1) * 320;
          const span = Math.max(maxX - minX, minSpan);
          const step = span / (sorted.length - 1);
          sorted.forEach((n, idx) => {
            posMap.set(n.id, {
              x: Math.max(20, Math.round((minX + idx * step) / 20) * 20),
              y: n.y,
            });
          });
        }
        return {
          ...curr,
          nodes: curr.nodes.map((n) => {
            const p = posMap.get(n.id);
            return p ? { ...n, x: p.x, y: p.y } : n;
          }),
          updatedAt: new Date().toISOString(),
        };
      });
    },
    [commitChange]
  );

  const updateNode = useCallback(
    (nodeId: string, patch: Partial<WorkflowNode>) => {
      commitChange(
        'Modifier le nœud',
        (curr) => ({
          ...curr,
          nodes: curr.nodes.map((n) => (n.id === nodeId ? { ...n, ...patch } : n)),
        }),
        { mergeKey: `node:${nodeId}:${Object.keys(patch).sort().join(',')}`, mergeWindowMs: 650 }
      );
    },
    [commitChange]
  );

  const updateConfig = useCallback(
    (nodeId: string, configPatch: Record<string, unknown>) => {
      commitChange(
        'Configurer le nœud',
        (curr) => ({
          ...curr,
          nodes: curr.nodes.map((n) =>
            n.id === nodeId ? { ...n, config: { ...(n.config || {}), ...configPatch } } : n
          ),
        }),
        {
          mergeKey: `cfg:${nodeId}:${Object.keys(configPatch).sort().join(',')}`,
          mergeWindowMs: 650,
        }
      );
    },
    [commitChange]
  );

  const renameWorkflow = useCallback(
    (name: string) => {
      commitChange(
        'Renommer le pipeline',
        (curr) => ({ ...curr, name }),
        { mergeKey: 'rename_workflow', mergeWindowMs: 650 }
      );
    },
    [commitChange]
  );

  const autoLayout = useCallback(() => {
    commitChange('Réorganiser le graphe', (curr) => autoLayoutWorkflow(curr));
  }, [commitChange]);

  const toggleRoutingMode = useCallback(() => {
    commitChange('Changer le mode de tracé', (curr) => ({
      ...curr,
      routingMode: curr.routingMode === 'orthogonal' ? 'bezier' : 'orthogonal',
    }));
  }, [commitChange]);

  const togglePinCurrentIfMatch = useCallback((id: string) => {
    setWorkflow((curr) => (curr.id === id ? { ...curr, isPinned: !curr.isPinned } : curr));
  }, []);

  const updateVariables = useCallback(
    (nextVariables: WorkflowVariable[]) => {
      commitChange('Modifier les variables globales', (curr) => ({
        ...curr,
        variables: nextVariables,
        updatedAt: new Date().toISOString(),
      }));
    },
    [commitChange]
  );

  const quickChainFromInspector = useCallback(
    (sourceNodeId: string, nextType: WorkflowNodeType) => {
      const src = workflowRef.current.nodes.find((n) => n.id === sourceNodeId);
      const port: 'out' | 'true' | 'false' = src?.type === 'logic_condition' ? 'true' : 'out';
      quickAddAfterNode(sourceNodeId, port, nextType);
    },
    [quickAddAfterNode]
  );

  const selectedNode = useMemo(
    () => workflow.nodes.find((n) => n.id === selectedNodeId) || null,
    [workflow.nodes, selectedNodeId]
  );

  return {
    workflow,
    selectedNode,
    selectedNodeId,
    selectedNodeIds,
    selectedEdgeId,
    setSelectedNodeId,
    setSelectedNodeIds,
    toggleSelectNode,
    selectAllNodes,
    clearSelection,
    setSelectedEdgeId,
    canUndo: historyRef.current.canUndo,
    canRedo: historyRef.current.canRedo,
    undoLabel: historyRef.current.undoLabel,
    redoLabel: historyRef.current.redoLabel,
    undo,
    redo,
    commitChange,
    replaceWorkflowResetHistory,
    syncSavedWorkflowMeta,
    addPaletteNode,
    quickAddAfterNode,
    moveNode,
    moveNodes,
    connectEdge,
    deleteEdge,
    deleteNode,
    deleteNodes,
    duplicateNodes,
    copySelectedNodes,
    pasteNodes,
    toggleDisableNode,
    toggleDisableNodes,
    alignNodes,
    updateNode,
    updateConfig,
    renameWorkflow,
    autoLayout,
    toggleRoutingMode,
    togglePinCurrentIfMatch,
    updateVariables,
    quickChainFromInspector,
  };
}
