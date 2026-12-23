import { useCallback, useMemo, useRef, useState } from 'react';
import { CADService } from '../../../../bridge';
import {
  revertWorkflowChanges,
  runWorkflowPipeline,
  WorkflowEventBus,
} from '../workflowRunner';
import type { SelectableBlockItem } from '../../BlockNameSelector';
import type { SelectableLayerItem } from '../../LayerComboSelector';
import type {
  NodeExecutionState,
  NodeRunStatus,
  WorkflowBatchState,
  WorkflowBatchTargetInput,
  WorkflowBatchTargetResult,
  WorkflowDefinition,
  WorkflowLogEntry,
  WorkflowNode,
  WorkflowPayload,
  WorkflowRestorePoint,
  WorkflowRevertRecord,
} from '../workflowTypes';

export function workflowCanModifyDrawing(workflow: WorkflowDefinition): boolean {
  return (workflow.nodes || []).some(
    (node) =>
      !node.disabled &&
      (node.type.startsWith('action_') || node.type === 'output_cad_table')
  );
}

function formatErrorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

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
  const [restorePoint, setRestorePoint] = useState<WorkflowRestorePoint | null>(null);
  const [isRestoringBackup, setIsRestoringBackup] = useState(false);
  const [pendingPause, setPendingPause] = useState<{
    node: WorkflowNode;
    input: WorkflowPayload;
    docName?: string;
    resolve: (ok: boolean) => void;
  } | null>(null);
  const [batchState, setBatchState] = useState<WorkflowBatchState | null>(null);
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
  const batchStateRef = useRef<WorkflowBatchState | null>(batchState);
  batchStateRef.current = batchState;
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
    setRestorePoint(null);
    setBatchState(null);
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
        return;
      }

      const controller = new AbortController();
      abortControllerRef.current = controller;
      setIsRunning(true);
      onOpenLogsDrawer();
      setRunLogs([]);
      setRevertRecords([]);
      setRestorePoint(null);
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
        if (!dryRun && workflowCanModifyDrawing(workflow)) {
          try {
            const backupRes = await CADService.createWorkflowBackup({
              workflowName: workflow.name || 'Workflow',
            });
            if (backupRes?.success && backupRes.backup) {
              const backup = backupRes.backup;
              setRestorePoint(backup);
              setRunLogs((prev) => [
                ...prev,
                {
                  id: `restore_point_${backup.id}`,
                  timestamp: new Date().toLocaleTimeString('fr-FR', { hour12: false }),
                  nodeId: '__restore_point__',
                  nodeLabel: 'Point de restauration',
                  status: 'success',
                  message: `Sauvegarde de « ${backup.originalName} » créée avant exécution.`,
                  detail:
                    'Bouton « Restaurer le DWG » disponible dans ce journal pour revenir à cet état.',
                },
              ]);
            } else {
              const reason = backupRes?.error || 'réponse invalide du serveur';
              addToast(`Point de restauration non créé : ${reason}`, 'warning');
              setRunLogs((prev) => [
                ...prev,
                {
                  id: `restore_point_err_${Date.now()}`,
                  timestamp: new Date().toLocaleTimeString('fr-FR', { hour12: false }),
                  nodeId: '__restore_point__',
                  nodeLabel: 'Point de restauration',
                  status: 'error',
                  message: 'Sauvegarde préalable impossible — exécution sans filet de sécurité.',
                  detail: reason,
                },
              ]);
            }
          } catch (err: unknown) {
            const reason = err instanceof Error ? err.message : String(err);
            addToast(`Point de restauration non créé : ${reason}`, 'warning');
            setRunLogs((prev) => [
              ...prev,
              {
                id: `restore_point_err_${Date.now()}`,
                timestamp: new Date().toLocaleTimeString('fr-FR', { hour12: false }),
                nodeId: '__restore_point__',
                nodeLabel: 'Point de restauration',
                status: 'error',
                message: 'Sauvegarde préalable impossible — exécution sans filet de sécurité.',
                detail: reason,
              },
            ]);
          }
        }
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

  const restoreBackup = useCallback(async () => {
    if (!restorePoint || isRestoringBackup) return;
    setIsRestoringBackup(true);
    try {
      const res = await CADService.restoreWorkflowBackup(restorePoint.id);
      if (!res?.success) {
        throw new Error(res?.error || 'Restauration refusée par le serveur.');
      }
      const warning =
        'Si le dessin est ouvert dans AutoCAD, fermez-le sans enregistrer puis rouvrez-le.';
      setRevertRecords([]);
      setRunLogs((prev) => [
        ...prev,
        {
          id: `restore_done_${Date.now()}`,
          timestamp: new Date().toLocaleTimeString('fr-FR', { hour12: false }),
          nodeId: '__restore_point__',
          nodeLabel: 'Point de restauration',
          status: 'success',
          message: `DWG « ${restorePoint.originalName} » restauré sur le disque.`,
          detail: warning,
        },
      ]);
      addToast(`DWG « ${restorePoint.originalName} » restauré. ${warning}`, 'success');
    } catch (err: unknown) {
      addToast(
        `Restauration du DWG impossible : ${err instanceof Error ? err.message : String(err)}`,
        'error'
      );
    } finally {
      setIsRestoringBackup(false);
    }
  }, [restorePoint, isRestoringBackup, addToast]);

  const runBatch = useCallback(
    async (
      workflow: WorkflowDefinition,
      targetInputs: WorkflowBatchTargetInput[],
      options?: { continueOnError?: boolean; restoreInitialDocument?: boolean }
    ) => {
      if (isRunning) return;
      if (!workflow.nodes.length || targetInputs.length === 0) return;
      if (!dryRun && !isConnected) {
        addToast(
          'AutoCAD est déconnecté : l’activation des dessins risque d’échouer. Mode Simulation conseillé.',
          'warning'
        );
      }

      const continueOnError = options?.continueOnError !== false;
      const restoreInitialDocument = options?.restoreInitialDocument !== false;

      const controller = new AbortController();
      abortControllerRef.current = controller;
      setIsRunning(true);
      onOpenLogsDrawer();
      setRunLogs([]);
      setRevertRecords([]);
      setRestorePoint(null);
      setTotalDurationMs(null);
      resetExecutionVisuals();

      const runStartedAt = performance.now();
      const results: WorkflowBatchTargetResult[] = targetInputs.map((target, index) => ({
        id: `batch_${index}_${target.path || target.name}`,
        name: target.name,
        path: target.path || '',
        isActive: Boolean(target.is_active),
        status: 'pending',
        done: 0,
        errors: 0,
        total: workflow.nodes.length,
      }));

      const syncBatch = (patch?: Partial<WorkflowBatchState>) => {
        setBatchState((prev) =>
          prev
            ? { ...prev, ...(patch || {}), targets: results.map((r) => ({ ...r })) }
            : prev
        );
      };

      const appendBatchLog = (
        docName: string,
        nodeLabel: string,
        status: NodeRunStatus,
        message: string,
        detail?: string
      ) => {
        const entry: WorkflowLogEntry = {
          id: `batch_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          timestamp: new Date().toLocaleTimeString('fr-FR', { hour12: false }),
          nodeId: '__batch__',
          nodeLabel,
          status,
          message: docName ? `${docName} · ${message}` : message,
          detail,
        };
        setRunLogs((prev) => [...prev, entry]);
      };

      setBatchState({
        workflowName: workflow.name || 'Workflow',
        dryRun,
        startedAt: Date.now(),
        status: 'running',
        continueOnError,
        targets: results.map((r) => ({ ...r })),
      });

      appendBatchLog(
        '',
        'Lot multi-DWG',
        'running' as NodeRunStatus,
        `Lot démarré sur ${results.length} dessin(s) en mode ${dryRun ? 'Simulation' : 'AutoCAD Réel'}.`
      );

      let stopped = false;
      let lastActivatedFile = '';

      try {
        for (let i = 0; i < results.length; i++) {
          const target = results[i];
          if (controller.signal.aborted) {
            stopped = true;
            break;
          }

          const targetFile = target.path || target.name;
          const targetStarted = performance.now();

          if (!dryRun) {
            target.status = 'activating';
            target.message = 'Activation du dessin dans AutoCAD…';
            syncBatch();

            try {
              const act = await CADService.activateDocument(targetFile);
              if (act && act.success === false) {
                throw new Error(act.error || `AutoCAD n’a pas activé « ${target.name} ».`);
              }
              lastActivatedFile = targetFile;
            } catch (err: unknown) {
              target.status = 'error';
              target.error = `Activation impossible : ${formatErrorMessage(err)}`;
              target.message = 'Dessin non activé dans AutoCAD.';
              target.durationMs = Math.round(performance.now() - targetStarted);
              syncBatch();
              appendBatchLog(target.name, 'Activation', 'error', target.error);
              if (!continueOnError) {
                stopped = true;
                break;
              }
              continue;
            }

            if (controller.signal.aborted) {
              stopped = true;
              break;
            }

            target.status = 'backup';
            target.message = 'Création du point de restauration…';
            syncBatch();

            if (!target.path) {
              target.backupWarning =
                'Dessin non enregistré sur le disque : aucun point de restauration possible.';
            } else {
              try {
                const backupRes = await CADService.createWorkflowBackup({
                  documentPath: target.path,
                  workflowName: workflow.name || 'Workflow',
                });
                if (backupRes?.success && backupRes.backup) {
                  target.restorePoint = backupRes.backup;
                  setRestorePoint(backupRes.backup);
                } else {
                  target.backupWarning =
                    backupRes?.error || 'Réponse invalide du serveur de sauvegarde.';
                }
              } catch (err: unknown) {
                target.backupWarning = formatErrorMessage(err);
              }
            }

            if (target.backupWarning) {
              addToast(
                `Point de restauration non créé pour « ${target.name} » : ${target.backupWarning}`,
                'warning'
              );
              appendBatchLog(
                target.name,
                'Point de restauration',
                'error',
                'Sauvegarde impossible — exécution sans filet de sécurité.',
                target.backupWarning
              );
            } else if (target.restorePoint) {
              appendBatchLog(
                target.name,
                'Point de restauration',
                'success',
                `Sauvegarde créée avant exécution (${target.name}).`
              );
            }

            if (controller.signal.aborted) {
              stopped = true;
              break;
            }
          }

          target.status = 'running';
          target.message = 'Exécution du pipeline…';
          syncBatch();
          resetExecutionVisuals();

          const eventBus = new WorkflowEventBus();
          const latestStates = new Map<string, NodeExecutionState>();
          const unsubNode = eventBus.on('node:state', ({ nodeId, state }) => {
            latestStates.set(nodeId, state);
            setNodeStates((prev) => ({ ...prev, [nodeId]: state }));
          });
          const unsubEdge = eventBus.on('edge:state', ({ edgeId, status }) => {
            setEdgeStates((prev) => ({ ...prev, [edgeId]: status }));
          });
          const unsubLog = eventBus.on('log:entry', (entry) => {
            setRunLogs((prev) => [
              ...prev,
              { ...entry, id: `${target.id}_${entry.id}`, message: `${target.name} · ${entry.message}` },
            ]);
          });
          const unsubRevert = eventBus.on('revert:recorded', () => {
            // En lot, l'annulation par entités serait ambiguë : on s'appuie sur le point de restauration par dessin.
          });

          try {
            const simCtx = getSimulationContext?.() ?? {
              layers: drawingLayers,
              blocks: drawingBlocks,
            };
            const result = await runWorkflowPipeline(workflow, {
              dryRun,
              activeFile: targetFile,
              simulationContext: simCtx,
              signal: controller.signal,
              eventBus,
              simStepDelayMs: simStepDelayRef.current,
              onPauseRequest: (node, input) =>
                new Promise<boolean>((resolve) =>
                  setPendingPause({ node, input, docName: target.name, resolve })
                ),
            });

            const states = Array.from(latestStates.values());
            target.done = states.filter((s) => s.status === 'success').length;
            target.errors = states.filter((s) => s.status === 'error').length;

            if (controller.signal.aborted || result.aborted) {
              target.status = 'aborted';
              target.message = 'Exécution arrêtée.';
              stopped = true;
            } else if (result.success) {
              target.status = 'success';
              target.message = 'Terminé sans erreur.';
            } else {
              target.status = 'error';
              target.message = 'Terminé avec erreur — consultez le journal.';
            }
          } catch (err: unknown) {
            if (controller.signal.aborted) {
              target.status = 'aborted';
              target.message = 'Exécution arrêtée.';
              stopped = true;
            } else {
              target.status = 'error';
              target.error = formatErrorMessage(err);
              target.errors = Math.max(1, target.errors);
              target.message = 'Erreur pendant l’exécution.';
            }
          } finally {
            unsubNode();
            unsubEdge();
            unsubLog();
            unsubRevert();
            setPendingPause(null);
            target.durationMs = Math.round(performance.now() - targetStarted);
            syncBatch();
          }

          if (stopped) break;
          if (target.status !== 'success' && !continueOnError) {
            stopped = true;
            break;
          }
        }

        results.forEach((r) => {
          if (r.status === 'pending') {
            r.status = 'skipped';
            r.message = 'Non exécuté (lot arrêté).';
          }
        });

        if (!dryRun && restoreInitialDocument && lastActivatedFile) {
          const original = results.find((r) => r.isActive);
          const originalFile = original ? original.path || original.name : '';
          if (
            originalFile &&
            originalFile.toLowerCase() !== lastActivatedFile.toLowerCase()
          ) {
            try {
              await CADService.activateDocument(originalFile);
            } catch {
              // Best effort: return to the originally active drawing
            }
          }
        }

        const totalMs = Math.max(1, Math.round(performance.now() - runStartedAt));
        setTotalDurationMs(totalMs);

        const okCount = results.filter((r) => r.status === 'success').length;
        const errCount = results.filter((r) => r.status === 'error').length;
        const skippedCount = results.filter((r) => r.status === 'skipped').length;
        const abortedTarget = results.some((r) => r.status === 'aborted');
        const fullyClean = okCount === results.length && !stopped;

        const entry: WorkflowRunHistoryEntry = {
          id: `batch_run_${Date.now()}`,
          workflowName: `${workflow.name || 'Workflow'} (lot ${results.length} dessins)`,
          timestamp: new Date().toLocaleTimeString('fr-FR', { hour12: false }),
          dryRun,
          status: stopped || abortedTarget ? 'aborted' : fullyClean ? 'success' : 'error',
          durationMs: totalMs,
          done: okCount,
          errors: errCount,
          total: results.length,
        };
        setRunHistory((prev) => [entry, ...prev].slice(0, 10));

        syncBatch({ status: stopped || abortedTarget ? 'aborted' : 'done', finishedAt: Date.now() });

        if (stopped || abortedTarget) {
          addToast(`Lot arrêté — ${okCount}/${results.length} dessin(s) réussi(s).`, 'info');
        } else if (errCount > 0 || skippedCount > 0) {
          addToast(
            `Lot terminé : ${okCount}/${results.length} réussi(s), ${errCount} en erreur.`,
            'warning'
          );
        } else if (fullyClean) {
          onRunSuccess?.();
          addToast(
            `Lot terminé : ${okCount}/${results.length} dessin(s) traité(s) avec succès (${totalMs} ms).`,
            'success'
          );
        }
        appendBatchLog(
          '',
          'Lot multi-DWG',
          stopped ? 'error' : 'success',
          `Lot ${stopped ? 'arrêté' : 'terminé'} : ${okCount}/${results.length} dessin(s) réussi(s)${errCount > 0 ? `, ${errCount} en erreur` : ''} (${totalMs} ms).`
        );
      } finally {
        setIsRunning(false);
        setPendingPause(null);
        abortControllerRef.current = null;
      }
    },
    [
      isRunning,
      dryRun,
      isConnected,
      drawingLayers,
      drawingBlocks,
      getSimulationContext,
      onOpenLogsDrawer,
      onRunSuccess,
      resetExecutionVisuals,
      addToast,
    ]
  );

  const restoreBatchBackup = useCallback(
    async (targetId: string) => {
      const current = batchStateRef.current;
      if (!current) return;
      if (current.targets.some((t) => t.restoring)) return;
      const target = current.targets.find((t) => t.id === targetId);
      if (!target?.restorePoint) return;

      const backup = target.restorePoint;
      const patchTarget = (patch: Partial<WorkflowBatchTargetResult>) => {
        setBatchState((prev) =>
          prev
            ? {
                ...prev,
                targets: prev.targets.map((t) => (t.id === targetId ? { ...t, ...patch } : t)),
              }
            : prev
        );
      };

      patchTarget({ restoring: true });
      try {
        const res = await CADService.restoreWorkflowBackup(backup.id);
        if (!res?.success) {
          throw new Error(res?.error || 'Restauration refusée par le serveur.');
        }
        const warning =
          'Si le dessin est ouvert dans AutoCAD, fermez-le sans enregistrer puis rouvrez-le.';
        patchTarget({ restoring: false, restored: true });
        addToast(`DWG « ${target.name} » restauré. ${warning}`, 'success');
      } catch (err: unknown) {
        patchTarget({ restoring: false });
        addToast(
          `Restauration de « ${target.name} » impossible : ${formatErrorMessage(err)}`,
          'error'
        );
      }
    },
    [addToast]
  );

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
      restorePoint,
      isRestoringBackup,
      batchState,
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
      runBatch,
      stopPipeline,
      resolvePendingPause,
      revertChanges,
      restoreBackup,
      restoreBatchBackup,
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
      restorePoint,
      isRestoringBackup,
      batchState,
      pendingPause,
      breakpoints,
      toggleBreakpoint,
      clearBreakpoints,
      pendingBreakpoint,
      resolvePendingBreakpoint,
      simStepDelayMs,
      resetExecutionState,
      runPipeline,
      runBatch,
      stopPipeline,
      resolvePendingPause,
      revertChanges,
      restoreBackup,
      restoreBatchBackup,
      buildStatsSummary,
    ]
  );
}
