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
} from '../workflowTypes';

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

  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(
    initialWorkflow.nodes[0]?.id || null
  );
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

  const replaceWorkflowResetHistory = useCallback((def: WorkflowDefinition) => {
    const cloned = cloneWorkflowDefinition(def);
    historyRef.current.clear();
    workflowRef.current = cloned;
    setWorkflow(cloned);
    setSelectedNodeId(cloned.nodes[0]?.id || null);
    setSelectedEdgeId(null);
    setHistoryTick((t) => t + 1);
  }, []);

  const syncSavedWorkflowMeta = useCallback((saved: WorkflowDefinition) => {
    const next = cloneWorkflowDefinition(saved);
    workflowRef.current = next;
    setWorkflow(next);
  }, []);

  const undo = useCallback(() => {
    const restored = historyRef.current.undo(workflowRef.current);
    if (!restored) return false;
    workflowRef.current = restored;
    setWorkflow(restored);
    setSelectedNodeId((curr) =>
      curr && restored.nodes.some((n) => n.id === curr)
        ? curr
        : restored.nodes[0]?.id || null
    );
    setSelectedEdgeId((curr) =>
      curr && restored.edges.some((e) => e.id === curr) ? curr : null
    );
    setHistoryTick((t) => t + 1);
    return true;
  }, []);

  const redo = useCallback(() => {
    const reapplied = historyRef.current.redo(workflowRef.current);
    if (!reapplied) return false;
    workflowRef.current = reapplied;
    setWorkflow(reapplied);
    setSelectedNodeId((curr) =>
      curr && reapplied.nodes.some((n) => n.id === curr)
        ? curr
        : reapplied.nodes[0]?.id || null
    );
    setSelectedEdgeId((curr) =>
      curr && reapplied.edges.some((e) => e.id === curr) ? curr : null
    );
    setHistoryTick((t) => t + 1);
    return true;
  }, []);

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
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isActive, undo, redo]);

  const addPaletteNode = useCallback(
    (type: WorkflowNodeType) => {
      const prev = workflowRef.current;
      const offset = (prev.nodes.length % 5) * 40;
      const newNode = createWorkflowNode(type, 160 + offset, 140 + offset);
      commitChange(`Ajouter « ${newNode.label} »`, (curr) => ({
        ...curr,
        nodes: [...curr.nodes, newNode],
        updatedAt: new Date().toISOString(),
      }));
      setSelectedNodeId(newNode.id);
      setSelectedEdgeId(null);
    },
    [commitChange]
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

  const moveNode = useCallback(
    (nodeId: string, x: number, y: number) => {
      commitChange(
        'Déplacer le nœud',
        (curr) => ({
          ...curr,
          nodes: curr.nodes.map((n) => (n.id === nodeId ? { ...n, x, y } : n)),
        }),
        { mergeKey: `move:${nodeId}`, mergeWindowMs: 450 }
      );
    },
    [commitChange]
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

  const deleteNode = useCallback(
    (nodeId: string) => {
      commitChange('Supprimer le nœud', (curr) => ({
        ...curr,
        nodes: curr.nodes.filter((n) => n.id !== nodeId),
        edges: curr.edges.filter((e) => e.source !== nodeId && e.target !== nodeId),
        updatedAt: new Date().toISOString(),
      }));
      setSelectedNodeId((curr) => (curr === nodeId ? null : curr));
    },
    [commitChange]
  );

  const toggleDisableNode = useCallback(
    (nodeId: string) => {
      commitChange('Activer/Désactiver le nœud', (curr) => ({
        ...curr,
        nodes: curr.nodes.map((n) => (n.id === nodeId ? { ...n, disabled: !n.disabled } : n)),
      }));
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
    (nodeId: string, configPatch: Record<string, any>) => {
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
    selectedEdgeId,
    setSelectedNodeId,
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
    connectEdge,
    deleteEdge,
    deleteNode,
    toggleDisableNode,
    updateNode,
    updateConfig,
    renameWorkflow,
    autoLayout,
    toggleRoutingMode,
    togglePinCurrentIfMatch,
    quickChainFromInspector,
  };
}
