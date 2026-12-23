import { CADService } from '../../../../bridge';
import { resolveConfigVariables } from '../editor/WorkflowVariables';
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
import {
  decorateNodeStrategy,
  type INodeStrategy,
} from './NodeHandlerDecorators';
import { PayloadUtils } from './PayloadHelpers';
import { SubgraphLoopOrchestrator } from './SubgraphLoopOrchestrator';
import { WorkflowEventBus } from './WorkflowEventBus';
import { createActionAutomationStrategies } from './strategies/ActionAutomationStrategies';
import { createActionCadStrategies } from './strategies/ActionCadStrategies';
import { createLogicNodeStrategies } from './strategies/LogicNodeStrategies';
import { createOutputNodeStrategies } from './strategies/OutputNodeStrategies';
import { createSourceNodeStrategies } from './strategies/SourceNodeStrategies';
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
  loopOrchestrator?: SubgraphLoopOrchestrator;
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

  public registerStrategy(strategy: INodeStrategy): void {
    this.register(decorateNodeStrategy(strategy));
  }

  public resolve(type: WorkflowNodeType): INodeHandler | undefined {
    return this.handlers.get(type);
  }

  public static createDefault(
    cadGateway: ICadGateway = CADService,
    spreadsheetExporter?: ISpreadsheetExporter
  ): NodeHandlerRegistry {
    const registry = new NodeHandlerRegistry();
    const allStrategies: INodeStrategy[] = [
      ...createSourceNodeStrategies(cadGateway),
      ...createLogicNodeStrategies(),
      ...createActionCadStrategies(cadGateway),
      ...createActionAutomationStrategies(cadGateway),
      ...createOutputNodeStrategies(cadGateway, spreadsheetExporter),
    ];
    allStrategies.forEach((strategy) => registry.registerStrategy(strategy));
    return registry;
  }
}

export class WorkflowExecutionEngine {
  private readonly registry: NodeHandlerRegistry;
  private readonly defaultEventBus?: WorkflowEventBus;
  private readonly loopOrchestrator: SubgraphLoopOrchestrator;

  constructor(depsOrRegistry?: NodeHandlerRegistry | WorkflowEngineDependencies) {
    if (depsOrRegistry instanceof NodeHandlerRegistry) {
      this.registry = depsOrRegistry;
      this.loopOrchestrator = new SubgraphLoopOrchestrator();
    } else if (depsOrRegistry) {
      this.defaultEventBus = depsOrRegistry.eventBus;
      this.loopOrchestrator =
        depsOrRegistry.loopOrchestrator ?? new SubgraphLoopOrchestrator();
      this.registry =
        depsOrRegistry.registry ??
        NodeHandlerRegistry.createDefault(
          depsOrRegistry.cadGateway ?? CADService,
          depsOrRegistry.spreadsheetExporter
        );
    } else {
      this.registry = NodeHandlerRegistry.createDefault();
      this.loopOrchestrator = new SubgraphLoopOrchestrator();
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
      breakpoints: raw.breakpoints || [],
      startFromNodeId: raw.startFromNodeId,
      simStepDelayMs: Math.max(0, Math.min(2000, Number(raw.simStepDelayMs) || 0)),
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
      onBreakpointRequest: raw.onBreakpointRequest,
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
    const workflowVars = workflow.variables || [];

    // If startFromNodeId is specified, restrict execution to that node and its downstream subgraph
    let allowedSet: Set<string> | null = null;
    if (callbacks.startFromNodeId && nodeMap.has(callbacks.startFromNodeId)) {
      allowedSet = new Set<string>([callbacks.startFromNodeId]);
      const queue = [callbacks.startFromNodeId];
      while (queue.length > 0) {
        const curr = queue.shift()!;
        for (const e of outgoing.get(curr) || []) {
          if (!allowedSet.has(e.target)) {
            allowedSet.add(e.target);
            queue.push(e.target);
          }
        }
      }
    }

    const outputs = new Map<string, WorkflowPayload>();
    const edgeState = new Map<string, 'success' | 'skipped' | 'error'>();
    const loopHandledNodes = new Set<string>();
    const breakpointSet = new Set<string>(callbacks.breakpoints);
    let stepMode = false;
    let hasFatalError = false;
    let aborted = false;
    let logSeq = 0;
    const nextLogId = (prefix: string) => `${prefix}_${Date.now()}_${++logSeq}`;

    for (const nodeId of order) {
      if (loopHandledNodes.has(nodeId)) continue;

      if (allowedSet && !allowedSet.has(nodeId)) {
        callbacks.onNodeState(nodeId, {
          nodeId,
          status: 'skipped',
          message: 'Ignoré (hors sous-graphe ciblé)',
        });
        continue;
      }

      if (callbacks.signal.aborted || hasFatalError) {
        aborted = callbacks.signal.aborted;
        callbacks.onNodeState(nodeId, { nodeId, status: 'skipped', message: 'Non exécuté' });
        for (const e of outgoing.get(nodeId) || []) {
          edgeState.set(e.id, 'skipped');
          callbacks.onEdgeState(e.id, 'skipped');
        }
        continue;
      }

      const rawNode = nodeMap.get(nodeId)!;
      const inEdges = incoming.get(nodeId) || [];
      const activeSourceEdges = inEdges.filter((e) =>
        allowedSet && !allowedSet.has(e.source) ? false : edgeState.get(e.id) === 'success'
      );

      if (inEdges.length > 0 && nodeId !== callbacks.startFromNodeId) {
        if (activeSourceEdges.length === 0) {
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

      const node = rawNode;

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
        activeSourceEdges.map((e) => outputs.get(e.source) || PayloadUtils.empty())
      );

      // Pause on breakpoint or step-by-step mode before executing the node
      const shouldDebugPause =
        Boolean(callbacks.onBreakpointRequest) &&
        (stepMode || breakpointSet.has(nodeId));
      if (shouldDebugPause && callbacks.onBreakpointRequest) {
        const reason = stepMode && !breakpointSet.has(nodeId) ? 'step' : 'breakpoint';
        callbacks.onNodeState(nodeId, {
          nodeId,
          status: 'waiting_confirm',
          message: reason === 'breakpoint' ? 'Pause sur point d’arrêt' : 'Pause pas à pas',
        });
        const action = await callbacks.onBreakpointRequest(node, inputPayload, reason);
        if (action === 'stop' || callbacks.signal.aborted) {
          aborted = true;
          callbacks.onNodeState(nodeId, {
            nodeId,
            status: 'skipped',
            message: 'Arrêté au point d’arrêt',
          });
          continue;
        }
        stepMode = action === 'step';
      }

      // Resolve ${var} / {{var}} references cleanly without mutating saved workflow config
      const resolvedVars = resolveConfigVariables(node.config || {}, workflowVars);
      const effectiveNode: WorkflowNode =
        resolvedVars.config !== node.config
          ? { ...node, config: resolvedVars.config }
          : node;

      const startedAt = performance.now();
      callbacks.onNodeState(nodeId, {
        nodeId,
        status: node.type === 'logic_pause' && !callbacks.dryRun ? 'waiting_confirm' : 'running',
        startedAt,
      });

      for (const e of activeSourceEdges) {
        callbacks.onEdgeState(e.id, 'active');
      }

      if (callbacks.dryRun && callbacks.simStepDelayMs > 0) {
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, callbacks.simStepDelayMs);
          const onAbort = () => {
            clearTimeout(timer);
            resolve();
          };
          callbacks.signal.addEventListener('abort', onAbort, { once: true });
        });
        if (callbacks.signal.aborted) {
          aborted = true;
          callbacks.onNodeState(nodeId, { nodeId, status: 'skipped', message: 'Arrêté' });
          continue;
        }
      }

      if (node.type === 'logic_foreach') {
        const loopResult = await this.loopOrchestrator.execute({
          node: effectiveNode,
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
          executeSingleNode: (n, inp, cb) => this.executeSingleNode(n, inp, cb),
        });
        if (loopResult.hasFatalError) hasFatalError = true;
        if (loopResult.aborted) aborted = true;
        continue;
      }

      try {
        const res = await this.executeSingleNode(effectiveNode, inputPayload, callbacks);
        const durationMs = Math.round(performance.now() - startedAt);
        outputs.set(nodeId, res.output);

        for (const e of activeSourceEdges) {
          callbacks.onEdgeState(e.id, 'success');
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
          ...(res.nativeSteps ? { nativeSteps: res.nativeSteps } : {}),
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
