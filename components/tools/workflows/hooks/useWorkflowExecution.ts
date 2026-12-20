import { useCallback, useMemo, useRef, useState } from 'react';
import {
  revertWorkflowChanges,
  runWorkflowPipeline,
  WorkflowEventBus,
} from '../workflowRunner';
import type { SelectableBlockItem } from '../../BlockNameSelector';
import type { SelectableLayerItem } from '../../LayerComboSelector';
import type {
  NodeExecutionState,
  WorkflowDefinition,
  WorkflowLogEntry,
  WorkflowNode,
  WorkflowPayload,
  WorkflowRevertRecord,
} from '../workflowTypes';

export interface UseWorkflowExecutionOptions {
  activeFile: string;
  isConnected: boolean;
  drawingLayers: SelectableLayerItem[];
  drawingBlocks: SelectableBlockItem[];
  getSimulationContext?: () => {
    layers: SelectableLayerItem[];
    blocks: SelectableBlockItem[];
  };
  onOpenLogsDrawer: () => void;
  onRunSuccess?: () => void;
  addToast: (msg: string, type?: 'success' | 'error' | 'warning' | 'info') => void;
}

export function useWorkflowExecution({
  activeFile,
  isConnected,
  drawingLayers,
  drawingBlocks,
  getSimulationContext,
  onOpenLogsDrawer,
  onRunSuccess,
  addToast,
}: UseWorkflowExecutionOptions) {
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

  const abortControllerRef = useRef<AbortController | null>(null);

  const resetExecutionState = useCallback(() => {
    setNodeStates({});
    setEdgeStates({});
    setRunLogs([]);
    setRevertRecords([]);
  }, []);

  const resetExecutionVisuals = useCallback(() => {
    setNodeStates({});
    setEdgeStates({});
  }, []);

  const runPipeline = useCallback(
    async (workflow: WorkflowDefinition) => {
      if (workflow.nodes.length === 0 || isRunning) return;
      if (!dryRun && !isConnected) {
        addToast(
          'AutoCAD est déconnecté. Activez le mode Simulation ou connectez AutoCAD.',
          'warning'
        );
        return;
      }

      const controller = new AbortController();
      abortControllerRef.current = controller;
      setIsRunning(true);
      onOpenLogsDrawer();
      setRunLogs([]);
      setRevertRecords([]);
      resetExecutionVisuals();

      const eventBus = new WorkflowEventBus();
      const unsubNode = eventBus.on('node:state', ({ nodeId, state }) => {
        setNodeStates((prev) => ({ ...prev, [nodeId]: state }));
      });
      const unsubEdge = eventBus.on('edge:state', ({ edgeId, status }) => {
        setEdgeStates((prev) => ({ ...prev, [edgeId]: status }));
      });
      const unsubLog = eventBus.on('log:entry', (entry) => {
        setRunLogs((prev) => [...prev, entry]);
      });
      const unsubRevert = eventBus.on('revert:recorded', (rec) => {
        setRevertRecords((prev) => [...prev, rec]);
      });

      try {
        const simCtx = getSimulationContext?.() ?? {
          layers: drawingLayers,
          blocks: drawingBlocks,
        };
        const result = await runWorkflowPipeline(workflow, {
          dryRun,
          activeFile,
          simulationContext: simCtx,
          signal: controller.signal,
          eventBus,
          onPauseRequest: (node, input) =>
            new Promise<boolean>((resolve) => setPendingPause({ node, input, resolve })),
        });

        if (result.aborted) {
          addToast('Exécution du workflow arrêtée.', 'info');
        } else if (result.success) {
          onRunSuccess?.();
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
        unsubNode();
        unsubEdge();
        unsubLog();
        unsubRevert();
        setIsRunning(false);
        setPendingPause(null);
        abortControllerRef.current = null;
      }
    },
    [
      isRunning,
      dryRun,
      isConnected,
      activeFile,
      drawingLayers,
      drawingBlocks,
      getSimulationContext,
      onOpenLogsDrawer,
      onRunSuccess,
      resetExecutionVisuals,
      addToast,
    ]
  );

  const stopPipeline = useCallback(() => {
    if (pendingPause) {
      pendingPause.resolve(false);
      setPendingPause(null);
    }
    abortControllerRef.current?.abort();
  }, [pendingPause]);

  const resolvePendingPause = useCallback(
    (confirmed: boolean) => {
      if (!pendingPause) return;
      pendingPause.resolve(confirmed);
      setPendingPause(null);
    },
    [pendingPause]
  );

  const revertChanges = useCallback(async () => {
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
  }, [revertRecords, isReverting, addToast]);

  const buildStatsSummary = useCallback(
    (totalNodes: number) => {
      const vals = Object.values(nodeStates) as NodeExecutionState[];
      return {
        done: vals.filter((s) => s.status === 'success').length,
        errors: vals.filter((s) => s.status === 'error').length,
        total: totalNodes,
      };
    },
    [nodeStates]
  );

  return useMemo(
    () => ({
      dryRun,
      setDryRun,
      isRunning,
      nodeStates,
      edgeStates,
      runLogs,
      revertRecords,
      isReverting,
      pendingPause,
      resetExecutionState,
      runPipeline,
      stopPipeline,
      resolvePendingPause,
      revertChanges,
      buildStatsSummary,
    }),
    [
      dryRun,
      isRunning,
      nodeStates,
      edgeStates,
      runLogs,
      revertRecords,
      isReverting,
      pendingPause,
      resetExecutionState,
      runPipeline,
      stopPipeline,
      resolvePendingPause,
      revertChanges,
      buildStatsSummary,
    ]
  );
}
