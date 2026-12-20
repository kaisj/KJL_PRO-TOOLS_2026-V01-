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

export interface WorkflowRunHistoryEntry {
  id: string;
  workflowName: string;
  timestamp: string;
  dryRun: boolean;
  status: 'success' | 'error' | 'aborted';
  durationMs: number;
  done: number;
  errors: number;
  total: number;
}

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
  const [breakpoints, setBreakpoints] = useState<string[]>([]);
  const [simStepDelayMs, setSimStepDelayMs] = useState<number>(0);
  const [pendingBreakpoint, setPendingBreakpoint] = useState<{
    node: WorkflowNode;
    input: WorkflowPayload;
    reason: 'breakpoint' | 'step';
    resolve: (action: 'continue' | 'step' | 'stop') => void;
  } | null>(null);
  const [runHistory, setRunHistory] = useState<WorkflowRunHistoryEntry[]>([]);
  const [totalDurationMs, setTotalDurationMs] = useState<number | null>(null);

  const abortControllerRef = useRef<AbortController | null>(null);
  const breakpointsRef = useRef<string[]>(breakpoints);
  breakpointsRef.current = breakpoints;
  const simStepDelayRef = useRef<number>(simStepDelayMs);
  simStepDelayRef.current = simStepDelayMs;

  const toggleBreakpoint = useCallback((nodeId: string) => {
    setBreakpoints((prev) =>
      prev.includes(nodeId) ? prev.filter((id) => id !== nodeId) : [...prev, nodeId]
    );
  }, []);

  const clearBreakpoints = useCallback(() => {
    setBreakpoints([]);
  }, []);

  const resetExecutionState = useCallback(() => {
    setNodeStates({});
    setEdgeStates({});
    setRunLogs([]);
    setRevertRecords([]);
    setTotalDurationMs(null);
    setPendingBreakpoint(null);
  }, []);

  const resetExecutionVisuals = useCallback(() => {
    setNodeStates({});
    setEdgeStates({});
  }, []);

  const runPipeline = useCallback(
    async (workflow: WorkflowDefinition, options?: { startFromNodeId?: string }) => {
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
      onOpenLogsDrawer();
      setRunLogs([]);
      setRevertRecords([]);
      resetExecutionVisuals();

      const eventBus = new WorkflowEventBus();
      const latestStates = new Map<string, NodeExecutionState>();
      const runStartedAt = performance.now();
      setTotalDurationMs(null);

      const unsubNode = eventBus.on('node:state', ({ nodeId, state }) => {
        latestStates.set(nodeId, state);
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
          breakpoints: breakpointsRef.current,
          startFromNodeId: options?.startFromNodeId,
          simStepDelayMs: simStepDelayRef.current,
          onPauseRequest: (node, input) =>
            new Promise<boolean>((resolve) => setPendingPause({ node, input, resolve })),
          onBreakpointRequest: (node, input, reason) =>
            new Promise<'continue' | 'step' | 'stop'>((resolve) =>
              setPendingBreakpoint({ node, input, reason, resolve })
            ),
        });

        const elapsedMs = Math.max(1, Math.round(performance.now() - runStartedAt));
        setTotalDurationMs(elapsedMs);
        const stateVals = Array.from(latestStates.values());
        const doneCount = stateVals.filter((s) => s.status === 'success').length;
        const errCount = stateVals.filter((s) => s.status === 'error').length;
        const entry: WorkflowRunHistoryEntry = {
          id: `run_${Date.now()}`,
          workflowName: workflow.name || 'Workflow',
          timestamp: new Date().toLocaleTimeString('fr-FR', { hour12: false }),
          dryRun,
          status: result.aborted ? 'aborted' : result.success ? 'success' : 'error',
          durationMs: elapsedMs,
          done: doneCount,
          errors: errCount,
          total: workflow.nodes.length,
        };
        setRunHistory((prev) => [entry, ...prev].slice(0, 10));

        if (result.aborted) {
          addToast('Exécution du workflow arrêtée.', 'info');
        } else if (result.success) {
          onRunSuccess?.();
          addToast(
            dryRun
              ? `Simulation terminée sans erreur (${elapsedMs} ms).`
              : `Pipeline AutoCAD exécuté avec succès (${elapsedMs} ms).`,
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
        setPendingBreakpoint(null);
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
    if (pendingBreakpoint) {
      pendingBreakpoint.resolve('stop');
      setPendingBreakpoint(null);
    }
    abortControllerRef.current?.abort();
  }, [pendingPause, pendingBreakpoint]);

  const resolvePendingPause = useCallback(
    (confirmed: boolean) => {
      if (!pendingPause) return;
      pendingPause.resolve(confirmed);
      setPendingPause(null);
    },
    [pendingPause]
  );

  const resolvePendingBreakpoint = useCallback(
    (action: 'continue' | 'step' | 'stop') => {
      if (!pendingBreakpoint) return;
      pendingBreakpoint.resolve(action);
      setPendingBreakpoint(null);
    },
    [pendingBreakpoint]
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
      runHistory,
      totalDurationMs,
      revertRecords,
      isReverting,
      pendingPause,
      breakpoints,
      toggleBreakpoint,
      clearBreakpoints,
      pendingBreakpoint,
      resolvePendingBreakpoint,
      simStepDelayMs,
      setSimStepDelayMs,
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
      runHistory,
      totalDurationMs,
      revertRecords,
      isReverting,
      pendingPause,
      breakpoints,
      toggleBreakpoint,
      clearBreakpoints,
      pendingBreakpoint,
      resolvePendingBreakpoint,
      simStepDelayMs,
      resetExecutionState,
      runPipeline,
      stopPipeline,
      resolvePendingPause,
      revertChanges,
      buildStatsSummary,
    ]
  );
}
