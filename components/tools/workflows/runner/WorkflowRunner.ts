import { CADService } from '../../../../bridge';
import type { ICadGateway } from '../ports/ICadGateway';
import type { ISpreadsheetExporter } from '../ports/ISpreadsheetExporter';
import type {
  WorkflowDefinition,
  WorkflowEdge,
  WorkflowNode,
  WorkflowNodeType,
  WorkflowPayload,
  WorkflowRevertRecord,
} from '../workflowTypes';
import { PayloadUtils } from './PayloadHelpers';
import { WorkflowEventBus } from './WorkflowEventBus';
import { ActionAutomationNodeHandler } from './handlers/ActionAutomationNodeHandler';
import { ActionCadNodeHandler } from './handlers/ActionCadNodeHandler';
import { LogicNodeHandler } from './handlers/LogicNodeHandler';
import { OutputNodeHandler } from './handlers/OutputNodeHandler';
import { SourceNodeHandler } from './handlers/SourceNodeHandler';
import type {
  INodeHandler,
  NodeExecutionResult,
  ResolvedRunCallbacks,
  RunWorkflowCallbacks,
} from './types';

export interface WorkflowEngineDependencies {
  registry?: NodeHandlerRegistry;
  cadGateway?: ICadGateway;
  spreadsheetExporter?: ISpreadsheetExporter;
  eventBus?: WorkflowEventBus;
}

export class NodeHandlerRegistry {
  private readonly handlers = new Map<WorkflowNodeType, INodeHandler>();

  constructor(initialHandlers: INodeHandler[] = []) {
    initialHandlers.forEach((h) => this.register(h));
  }

  public register(handler: INodeHandler): void {
    for (const nodeType of handler.supportedTypes) {
      this.handlers.set(nodeType, handler);
    }
  }

  public resolve(type: WorkflowNodeType): INodeHandler | undefined {
    return this.handlers.get(type);
  }

  public static createDefault(
    cadGateway: ICadGateway = CADService,
    spreadsheetExporter?: ISpreadsheetExporter
  ): NodeHandlerRegistry {
    return new NodeHandlerRegistry([
      new SourceNodeHandler(cadGateway),
      new LogicNodeHandler(),
      new ActionCadNodeHandler(cadGateway),
      new ActionAutomationNodeHandler(cadGateway),
      new OutputNodeHandler(cadGateway, spreadsheetExporter),
    ]);
  }
}

export class WorkflowExecutionEngine {
  private readonly registry: NodeHandlerRegistry;
  private readonly defaultEventBus?: WorkflowEventBus;

  constructor(depsOrRegistry?: NodeHandlerRegistry | WorkflowEngineDependencies) {
    if (depsOrRegistry instanceof NodeHandlerRegistry) {
      this.registry = depsOrRegistry;
    } else if (depsOrRegistry) {
      this.defaultEventBus = depsOrRegistry.eventBus;
      this.registry =
        depsOrRegistry.registry ??
        NodeHandlerRegistry.createDefault(
          depsOrRegistry.cadGateway ?? CADService,
          depsOrRegistry.spreadsheetExporter
        );
    } else {
      this.registry = NodeHandlerRegistry.createDefault();
    }
  }

  private resolveCallbacks(raw: RunWorkflowCallbacks = {}): ResolvedRunCallbacks {
    const bus = raw.eventBus ?? this.defaultEventBus;
    return {
      dryRun: Boolean(raw.dryRun),
      activeFile: raw.activeFile,
      simulationContext: raw.simulationContext,
      signal: raw.signal ?? new AbortController().signal,
      eventBus: bus,
      onNodeState: (nodeId, state) => {
        raw.onNodeState?.(nodeId, state);
        bus?.emit('node:state', { nodeId, state });
      },
      onEdgeState: (edgeId, status) => {
        raw.onEdgeState?.(edgeId, status);
        bus?.emit('edge:state', { edgeId, status });
      },
      onLog: (entry) => {
        raw.onLog?.(entry);
        bus?.emit('log:entry', entry);
      },
      onPauseRequest: raw.onPauseRequest ?? (async () => false),
      onRevertRecord: (record) => {
        raw.onRevertRecord?.(record);
        bus?.emit('revert:recorded', record);
      },
    };
  }

  public async executeSingleNode(
    node: WorkflowNode,
    input: WorkflowPayload,
    callbacks: RunWorkflowCallbacks = {}
  ): Promise<NodeExecutionResult> {
    const handler = this.registry.resolve(node.type);
    if (!handler) {
      return {
        output: input,
        branchTaken: 'out',
        message: 'Étape ignorée (type inconnu).',
        processedCount: 0,
      };
    }
    return handler.execute(node, input, callbacks);
  }

  private computeTopologicalOrder(
    workflow: WorkflowDefinition,
    outgoing: Map<string, WorkflowEdge[]>,
    incoming: Map<string, WorkflowEdge[]>
  ): string[] {
    const inDegree = new Map<string, number>();
    workflow.nodes.forEach((n) => inDegree.set(n.id, incoming.get(n.id)!.length));
    const queue: string[] = workflow.nodes
      .filter((n) => (inDegree.get(n.id) || 0) === 0)
      .sort((a, b) => a.x - b.x || a.y - b.y)
      .map((n) => n.id);

    const order: string[] = [];
    while (queue.length > 0) {
      const id = queue.shift()!;
      order.push(id);
      for (const edge of outgoing.get(id) || []) {
        const nextDeg = (inDegree.get(edge.target) || 1) - 1;
        inDegree.set(edge.target, nextDeg);
        if (nextDeg === 0) queue.push(edge.target);
      }
    }

    workflow.nodes.forEach((n) => {
      if (!order.includes(n.id)) order.push(n.id);
    });
    return order;
  }

  public async run(
    workflow: WorkflowDefinition,
    rawCallbacks: RunWorkflowCallbacks = {}
  ): Promise<{ success: boolean; aborted: boolean }> {
    const callbacks = this.resolveCallbacks(rawCallbacks);
    const nodeMap = new Map<string, WorkflowNode>(workflow.nodes.map((n) => [n.id, n]));
    const outgoing = new Map<string, WorkflowEdge[]>();
    const incoming = new Map<string, WorkflowEdge[]>();

    workflow.nodes.forEach((n) => {
      outgoing.set(n.id, []);
      incoming.set(n.id, []);
      callbacks.onNodeState(n.id, { nodeId: n.id, status: 'queued' });
    });

    workflow.edges.forEach((e) => {
      if (nodeMap.has(e.source) && nodeMap.has(e.target)) {
        outgoing.get(e.source)!.push(e);
        incoming.get(e.target)!.push(e);
        callbacks.onEdgeState(e.id, 'idle');
      }
    });

    const order = this.computeTopologicalOrder(workflow, outgoing, incoming);
    const outputs = new Map<string, WorkflowPayload>();
    const edgeState = new Map<string, 'success' | 'skipped' | 'error'>();
    const loopHandledNodes = new Set<string>();
    let hasFatalError = false;
    let aborted = false;
    let logSeq = 0;
    const nextLogId = (prefix: string) => `${prefix}_${Date.now()}_${++logSeq}`;

    for (const nodeId of order) {
      if (loopHandledNodes.has(nodeId)) continue;

      if (callbacks.signal.aborted || hasFatalError) {
        aborted = callbacks.signal.aborted;
        callbacks.onNodeState(nodeId, { nodeId, status: 'skipped', message: 'Non exécuté' });
        for (const e of outgoing.get(nodeId) || []) {
          edgeState.set(e.id, 'skipped');
          callbacks.onEdgeState(e.id, 'skipped');
        }
        continue;
      }

      const node = nodeMap.get(nodeId)!;
      const inEdges = incoming.get(nodeId) || [];

      if (inEdges.length > 0) {
        const activeInEdges = inEdges.filter((e) => edgeState.get(e.id) === 'success');
        if (activeInEdges.length === 0) {
          callbacks.onNodeState(nodeId, {
            nodeId,
            status: 'skipped',
            message: 'Branche non empruntée',
          });
          for (const e of outgoing.get(nodeId) || []) {
            edgeState.set(e.id, 'skipped');
            callbacks.onEdgeState(e.id, 'skipped');
          }
          continue;
        }
      }

      if (node.disabled) {
        const passthrough = PayloadUtils.merge(
          inEdges
            .filter((e) => edgeState.get(e.id) === 'success')
            .map((e) => outputs.get(e.source) || PayloadUtils.empty())
        );
        outputs.set(nodeId, passthrough);
        callbacks.onNodeState(nodeId, {
          nodeId,
          status: 'skipped',
          message: 'Nœud désactivé (contourné)',
          output: passthrough,
        });
        for (const e of outgoing.get(nodeId) || []) {
          const st = e.sourcePort === 'false' ? 'skipped' : 'success';
          edgeState.set(e.id, st);
          callbacks.onEdgeState(e.id, st);
        }
        continue;
      }

      const inputPayload = PayloadUtils.merge(
        inEdges
          .filter((e) => edgeState.get(e.id) === 'success')
          .map((e) => outputs.get(e.source) || PayloadUtils.empty())
      );

      const startedAt = performance.now();
      callbacks.onNodeState(nodeId, {
        nodeId,
        status: node.type === 'logic_pause' && !callbacks.dryRun ? 'waiting_confirm' : 'running',
        startedAt,
      });

      for (const e of inEdges) {
        if (edgeState.get(e.id) === 'success') {
          callbacks.onEdgeState(e.id, 'active');
        }
      }

      if (node.type === 'logic_foreach') {
        const loopResult = await this.orchestrateForEachLoop({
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
        });
        if (loopResult.hasFatalError) hasFatalError = true;
        if (loopResult.aborted) aborted = true;
        continue;
      }

      try {
        const res = await this.executeSingleNode(node, inputPayload, callbacks);
        const durationMs = Math.round(performance.now() - startedAt);
        outputs.set(nodeId, res.output);

        for (const e of inEdges) {
          if (edgeState.get(e.id) === 'success') {
            callbacks.onEdgeState(e.id, 'success');
          }
        }

        callbacks.onNodeState(nodeId, {
          nodeId,
          status: 'success',
          startedAt,
          durationMs,
          processedCount: res.processedCount,
          message: res.message,
          output: res.output,
          branchTaken: res.branchTaken,
        });

        callbacks.onLog({
          id: nextLogId(nodeId),
          timestamp: PayloadUtils.nowTimeLabel(),
          nodeId,
          nodeLabel: node.label,
          status: 'success',
          durationMs,
          count: res.processedCount,
          message: res.message,
          detail: res.detail,
          isDryRun: callbacks.dryRun,
        });

        for (const e of outgoing.get(nodeId) || []) {
          const matchesBranch =
            node.type === 'logic_condition'
              ? e.sourcePort === res.branchTaken
              : e.sourcePort === 'out';
          edgeState.set(e.id, matchesBranch ? 'success' : 'skipped');
          callbacks.onEdgeState(e.id, matchesBranch ? 'success' : 'skipped');
        }
      } catch (err: unknown) {
        const durationMs = Math.round(performance.now() - startedAt);
        const errMsg = err instanceof Error ? err.message : String(err);

        for (const e of inEdges) {
          if (edgeState.get(e.id) === 'success') {
            callbacks.onEdgeState(e.id, 'error');
          }
        }

        callbacks.onNodeState(nodeId, {
          nodeId,
          status: 'error',
          startedAt,
          durationMs,
          error: errMsg,
          message: errMsg,
        });

        callbacks.onLog({
          id: nextLogId(nodeId),
          timestamp: PayloadUtils.nowTimeLabel(),
          nodeId,
          nodeLabel: node.label,
          status: 'error',
          durationMs,
          message: errMsg,
          isDryRun: callbacks.dryRun,
        });

        if (node.onError === 'continue') {
          outputs.set(nodeId, inputPayload);
          for (const e of outgoing.get(nodeId) || []) {
            edgeState.set(e.id, 'success');
            callbacks.onEdgeState(e.id, 'success');
          }
        } else {
          hasFatalError = true;
          for (const e of outgoing.get(nodeId) || []) {
            edgeState.set(e.id, 'error');
            callbacks.onEdgeState(e.id, 'error');
          }
        }
      }
    }

    return { success: !hasFatalError && !aborted, aborted };
  }

  private async orchestrateForEachLoop(ctx: {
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
  }): Promise<{ hasFatalError: boolean; aborted: boolean }> {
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
    } = ctx;

    const inEdges = incoming.get(nodeId) || [];
    const reachable = new Set<string>();
    const bfs: string[] = (outgoing.get(nodeId) || []).map((e) => e.target);
    while (bfs.length > 0) {
      const nextId = bfs.shift()!;
      if (nextId === nodeId || reachable.has(nextId)) continue;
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
          (e) => e.source !== nodeId && !loopBodyIds.has(e.source)
        );
        if (hasExternalIn) {
          loopBodyIds.delete(candId);
          changed = true;
        }
      }
    }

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
          const subRes = await this.executeSingleNode(subNode, subInput, callbacks);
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

export class WorkflowReverter {
  private readonly cadGateway: ICadGateway;

  constructor(cadGateway: ICadGateway = CADService) {
    this.cadGateway = cadGateway;
  }

  public async revert(records: WorkflowRevertRecord[]): Promise<number> {
    let restoredTotal = 0;
    for (let i = records.length - 1; i >= 0; i--) {
      const rec = records[i];

      const created = (rec.createdHandles || []).filter(Boolean);
      if (created.length > 0) {
        try {
          const del = await this.cadGateway.deleteHandles(created);
          restoredTotal += Number(del?.deletedCount ?? created.length);
        } catch {
          // continue; property restore may still be possible
        }
      }

      const groups = new Map<
        string,
        {
          handles: string[];
          layer?: string;
          color?: string;
          linetype?: string;
          lineweight?: string;
        }
      >();
      for (const snap of rec.snapshots) {
        if (!snap.handle) continue;
        const key = `${snap.layer || ''}||${snap.color || ''}||${snap.linetype || ''}||${snap.lineweight || ''}`;
        if (!groups.has(key)) {
          groups.set(key, {
            handles: [],
            layer: snap.layer || undefined,
            color: snap.color || undefined,
            linetype: snap.linetype || undefined,
            lineweight: snap.lineweight || undefined,
          });
        }
        groups.get(key)!.handles.push(snap.handle);
      }

      for (const g of groups.values()) {
        try {
          const res = await this.cadGateway.batchProcessObjects({
            handles: g.handles,
            layer: g.layer,
            color: g.color,
            linetype: g.linetype,
            lineweight: g.lineweight,
          });
          restoredTotal += Number(res?.updatedCount ?? g.handles.length);
        } catch {
          // ignore group failure and continue
        }
      }
    }
    return restoredTotal;
  }
}

export const defaultWorkflowEngine = new WorkflowExecutionEngine();
export const defaultWorkflowReverter = new WorkflowReverter();
