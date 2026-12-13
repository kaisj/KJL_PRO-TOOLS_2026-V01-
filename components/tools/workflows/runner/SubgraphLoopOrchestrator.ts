import type {
  WorkflowEdge,
  WorkflowNode,
  WorkflowPayload,
} from '../workflowTypes';
import { PayloadUtils } from './PayloadHelpers';
import type { NodeExecutionResult, ResolvedRunCallbacks } from './types';

export type SingleNodeExecutor = (
  node: WorkflowNode,
  input: WorkflowPayload,
  callbacks: ResolvedRunCallbacks
) => Promise<NodeExecutionResult>;

export interface LoopOrchestrationContext {
  node: WorkflowNode;
  nodeId: string;
  inputPayload: WorkflowPayload;
  startedAt: number;
  order: string[];
  nodeMap: Map<string, WorkflowNode>;
  outgoing: Map<string, WorkflowEdge[]>;
  incoming: Map<string, WorkflowEdge[]>;
  outputs: Map<string, WorkflowPayload>;
  edgeState: Map<string, 'success' | 'skipped' | 'error'>;
  loopHandledNodes: Set<string>;
  callbacks: ResolvedRunCallbacks;
  nextLogId: (prefix: string) => string;
  executeSingleNode: SingleNodeExecutor;
}

export class SubgraphLoopOrchestrator {
  private computeLoopBodyIds(
    rootId: string,
    outgoing: Map<string, WorkflowEdge[]>,
    incoming: Map<string, WorkflowEdge[]>
  ): Set<string> {
    const reachable = new Set<string>();
    const bfs: string[] = (outgoing.get(rootId) || []).map((e) => e.target);
    while (bfs.length > 0) {
      const nextId = bfs.shift()!;
      if (nextId === rootId || reachable.has(nextId)) continue;
      reachable.add(nextId);
      for (const e of outgoing.get(nextId) || []) {
        bfs.push(e.target);
      }
    }

    const loopBodyIds = new Set<string>(reachable);
    let changed = true;
    while (changed) {
      changed = false;
      for (const candId of Array.from(loopBodyIds)) {
        const candIn = incoming.get(candId) || [];
        const hasExternalIn = candIn.some(
          (e) => e.source !== rootId && !loopBodyIds.has(e.source)
        );
        if (hasExternalIn) {
          loopBodyIds.delete(candId);
          changed = true;
        }
      }
    }
    return loopBodyIds;
  }

  public async execute(
    ctx: LoopOrchestrationContext
  ): Promise<{ hasFatalError: boolean; aborted: boolean }> {
    const {
      node,
      nodeId,
      inputPayload,
      startedAt,
      order,
      nodeMap,
      outgoing,
      incoming,
      outputs,
      edgeState,
      loopHandledNodes,
      callbacks,
      nextLogId,
      executeSingleNode,
    } = ctx;

    const inEdges = incoming.get(nodeId) || [];
    const loopBodyIds = this.computeLoopBodyIds(nodeId, outgoing, incoming);
    const groups = PayloadUtils.buildLoopGroups(inputPayload, node.config || {});
    const loopDurationMs = Math.round(performance.now() - startedAt);
    outputs.set(nodeId, inputPayload);

    for (const e of inEdges) {
      if (edgeState.get(e.id) === 'success') {
        callbacks.onEdgeState(e.id, 'success');
      }
    }

    if (groups.length === 0) {
      callbacks.onNodeState(nodeId, {
        nodeId,
        status: 'success',
        startedAt,
        durationMs: loopDurationMs,
        processedCount: 0,
        message: 'Aucun groupe correspondant pour la boucle.',
        output: inputPayload,
      });
      callbacks.onLog({
        id: nextLogId(nodeId),
        timestamp: PayloadUtils.nowTimeLabel(),
        nodeId,
        nodeLabel: node.label,
        status: 'success',
        durationMs: loopDurationMs,
        count: 0,
        message: 'Boucle ignorée (0 groupe trouvé).',
        isDryRun: callbacks.dryRun,
      });
      for (const e of outgoing.get(nodeId) || []) {
        edgeState.set(e.id, 'skipped');
        callbacks.onEdgeState(e.id, 'skipped');
      }
      return { hasFatalError: false, aborted: false };
    }

    loopBodyIds.forEach((dId) => loopHandledNodes.add(dId));
    const subOrder = order.filter((id) => loopBodyIds.has(id));
    const subOutputsHistory = new Map<string, WorkflowPayload[]>();
    const subTotalProcessed = new Map<string, number>();
    const subRanAtLeastOnce = new Set<string>();
    const subLastSuccessEdge = new Set<string>();

    for (const e of outgoing.get(nodeId) || []) {
      edgeState.set(e.id, 'success');
      callbacks.onEdgeState(e.id, 'success');
    }

    let hasFatalError = false;
    let aborted = false;
    let completedIterations = 0;

    for (let gIdx = 0; gIdx < groups.length; gIdx++) {
      if (callbacks.signal.aborted || hasFatalError) {
        aborted = callbacks.signal.aborted;
        break;
      }
      const grp = groups[gIdx];
      const iterPayload: WorkflowPayload = {
        ...grp.payload,
        meta: {
          ...grp.payload.meta,
          loopItem: grp.key,
          loopIndex: gIdx + 1,
          loopTotal: groups.length,
        },
      };
      outputs.set(nodeId, iterPayload);

      for (const subId of subOrder) {
        for (const e of outgoing.get(subId) || []) {
          edgeState.delete(e.id);
        }
      }

      for (const subId of subOrder) {
        if (callbacks.signal.aborted || hasFatalError) {
          aborted = callbacks.signal.aborted;
          break;
        }
        const subNode = nodeMap.get(subId)!;
        const subInEdges = incoming.get(subId) || [];
        const activeSubIn = subInEdges.filter((e) => edgeState.get(e.id) === 'success');
        if (subInEdges.length > 0 && activeSubIn.length === 0) {
          for (const e of outgoing.get(subId) || []) {
            edgeState.set(e.id, 'skipped');
            callbacks.onEdgeState(e.id, 'skipped');
          }
          if (!subRanAtLeastOnce.has(subId)) {
            callbacks.onNodeState(subId, {
              nodeId: subId,
              status: 'skipped',
              message: 'Branche non empruntée',
            });
          }
          continue;
        }

        const subInput = PayloadUtils.merge(
          activeSubIn.map((e) => outputs.get(e.source) || PayloadUtils.empty())
        );

        if (subNode.disabled) {
          outputs.set(subId, subInput);
          subRanAtLeastOnce.add(subId);
          if (!subOutputsHistory.has(subId)) subOutputsHistory.set(subId, []);
          subOutputsHistory.get(subId)!.push(subInput);
          callbacks.onNodeState(subId, {
            nodeId: subId,
            status: 'skipped',
            message: 'Nœud désactivé (contourné)',
            output: subInput,
          });
          for (const e of outgoing.get(subId) || []) {
            const st = e.sourcePort === 'false' ? 'skipped' : 'success';
            edgeState.set(e.id, st);
            if (st === 'success') subLastSuccessEdge.add(e.id);
            callbacks.onEdgeState(e.id, st);
          }
          continue;
        }

        const subStarted = performance.now();
        callbacks.onNodeState(subId, {
          nodeId: subId,
          status:
            subNode.type === 'logic_pause' && !callbacks.dryRun
              ? 'waiting_confirm'
              : 'running',
          startedAt: subStarted,
        });

        try {
          const subRes = await executeSingleNode(subNode, subInput, callbacks);
          const subDuration = Math.round(performance.now() - subStarted);
          outputs.set(subId, subRes.output);
          subRanAtLeastOnce.add(subId);
          if (!subOutputsHistory.has(subId)) subOutputsHistory.set(subId, []);
          subOutputsHistory.get(subId)!.push(subRes.output);
          const accumCount = (subTotalProcessed.get(subId) || 0) + subRes.processedCount;
          subTotalProcessed.set(subId, accumCount);

          callbacks.onNodeState(subId, {
            nodeId: subId,
            status: 'success',
            startedAt: subStarted,
            durationMs: subDuration,
            processedCount: accumCount,
            message: `[${gIdx + 1}/${groups.length} · ${grp.key}] ${subRes.message}`,
            output: subRes.output,
            branchTaken: subRes.branchTaken,
          });
          callbacks.onLog({
            id: nextLogId(`${subId}_${gIdx}`),
            timestamp: PayloadUtils.nowTimeLabel(),
            nodeId: subId,
            nodeLabel: `${subNode.label} [${grp.key}]`,
            status: 'success',
            durationMs: subDuration,
            count: subRes.processedCount,
            message: subRes.message,
            isDryRun: callbacks.dryRun,
          });
          for (const e of outgoing.get(subId) || []) {
            const okBranch =
              subNode.type === 'logic_condition'
                ? e.sourcePort === subRes.branchTaken
                : e.sourcePort === 'out';
            edgeState.set(e.id, okBranch ? 'success' : 'skipped');
            if (okBranch) subLastSuccessEdge.add(e.id);
            callbacks.onEdgeState(e.id, okBranch ? 'success' : 'skipped');
          }
        } catch (subErr: unknown) {
          const subDuration = Math.round(performance.now() - subStarted);
          const errMsg = subErr instanceof Error ? subErr.message : String(subErr);
          subRanAtLeastOnce.add(subId);
          callbacks.onNodeState(subId, {
            nodeId: subId,
            status: 'error',
            startedAt: subStarted,
            durationMs: subDuration,
            error: errMsg,
            message: errMsg,
          });
          callbacks.onLog({
            id: nextLogId(`${subId}_${gIdx}`),
            timestamp: PayloadUtils.nowTimeLabel(),
            nodeId: subId,
            nodeLabel: `${subNode.label} [${grp.key}]`,
            status: 'error',
            durationMs: subDuration,
            message: errMsg,
            isDryRun: callbacks.dryRun,
          });
          if (subNode.onError === 'continue') {
            outputs.set(subId, subInput);
            if (!subOutputsHistory.has(subId)) subOutputsHistory.set(subId, []);
            subOutputsHistory.get(subId)!.push(subInput);
            for (const e of outgoing.get(subId) || []) {
              edgeState.set(e.id, 'success');
              subLastSuccessEdge.add(e.id);
              callbacks.onEdgeState(e.id, 'success');
            }
          } else {
            hasFatalError = true;
            for (const e of outgoing.get(subId) || []) {
              edgeState.set(e.id, 'error');
              callbacks.onEdgeState(e.id, 'error');
            }
            break;
          }
        }
      }
      if (callbacks.signal.aborted || hasFatalError) {
        aborted = callbacks.signal.aborted;
        break;
      }
      completedIterations++;
    }

    for (const subId of subOrder) {
      const hist = subOutputsHistory.get(subId);
      if (hist && hist.length > 0) {
        outputs.set(subId, PayloadUtils.merge(hist));
      }
      if (!subRanAtLeastOnce.has(subId) && (aborted || hasFatalError)) {
        callbacks.onNodeState(subId, {
          nodeId: subId,
          status: 'skipped',
          message: 'Non exécuté',
        });
      }
      for (const e of outgoing.get(subId) || []) {
        if (!loopBodyIds.has(e.target) && subLastSuccessEdge.has(e.id)) {
          edgeState.set(e.id, 'success');
          callbacks.onEdgeState(e.id, 'success');
        }
      }
    }

    const totalLoopMs = Math.round(performance.now() - startedAt);
    const loopStatus = hasFatalError ? 'error' : aborted ? 'skipped' : 'success';
    const loopMsg = aborted
      ? `Boucle interrompue : ${completedIterations}/${groups.length} groupe(s) traité(s).`
      : `Boucle terminée : ${completedIterations}/${groups.length} groupe(s) traité(s).`;

    callbacks.onNodeState(nodeId, {
      nodeId,
      status: loopStatus,
      startedAt,
      durationMs: totalLoopMs,
      processedCount: completedIterations,
      message: loopMsg,
      output: inputPayload,
    });
    callbacks.onLog({
      id: nextLogId(`${nodeId}_summary`),
      timestamp: PayloadUtils.nowTimeLabel(),
      nodeId,
      nodeLabel: node.label,
      status: loopStatus,
      durationMs: totalLoopMs,
      count: completedIterations,
      message: loopMsg,
      isDryRun: callbacks.dryRun,
    });

    return { hasFatalError, aborted };
  }
}
