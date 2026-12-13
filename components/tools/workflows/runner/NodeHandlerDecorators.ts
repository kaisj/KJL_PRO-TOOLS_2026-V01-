import type { WorkflowNode, WorkflowNodeType, WorkflowPayload } from '../workflowTypes';
import type { INodeHandler, NodeExecutionResult, RunWorkflowCallbacks } from './types';

export interface INodeStrategy {
  readonly nodeType: WorkflowNodeType;
  executeLive(
    node: WorkflowNode,
    input: WorkflowPayload,
    callbacks: RunWorkflowCallbacks
  ): Promise<NodeExecutionResult>;
  simulate?(
    node: WorkflowNode,
    input: WorkflowPayload,
    callbacks: RunWorkflowCallbacks
  ): Promise<NodeExecutionResult>;
}

export class StrategyNodeHandlerAdapter implements INodeHandler {
  public readonly supportedTypes: readonly WorkflowNodeType[];
  private readonly strategy: INodeStrategy;

  constructor(strategy: INodeStrategy) {
    this.strategy = strategy;
    this.supportedTypes = [strategy.nodeType];
  }

  public execute(
    node: WorkflowNode,
    input: WorkflowPayload,
    callbacks: RunWorkflowCallbacks
  ): Promise<NodeExecutionResult> {
    return this.strategy.executeLive(node, input, callbacks);
  }

  public simulate(
    node: WorkflowNode,
    input: WorkflowPayload,
    callbacks: RunWorkflowCallbacks
  ): Promise<NodeExecutionResult> {
    if (this.strategy.simulate) {
      return this.strategy.simulate(node, input, callbacks);
    }
    return this.strategy.executeLive(node, input, callbacks);
  }
}

export class DryRunSimulationDecorator implements INodeHandler {
  public readonly supportedTypes: readonly WorkflowNodeType[];
  private readonly inner: INodeHandler;
  private readonly simulateFn?: (
    node: WorkflowNode,
    input: WorkflowPayload,
    callbacks: RunWorkflowCallbacks
  ) => Promise<NodeExecutionResult>;

  constructor(
    inner: INodeHandler,
    simulateFn?: (
      node: WorkflowNode,
      input: WorkflowPayload,
      callbacks: RunWorkflowCallbacks
    ) => Promise<NodeExecutionResult>
  ) {
    this.inner = inner;
    this.supportedTypes = inner.supportedTypes;
    this.simulateFn =
      simulateFn ??
      (inner instanceof StrategyNodeHandlerAdapter
        ? (node, input, cb) => inner.simulate(node, input, cb)
        : undefined);
  }

  public execute(
    node: WorkflowNode,
    input: WorkflowPayload,
    callbacks: RunWorkflowCallbacks
  ): Promise<NodeExecutionResult> {
    if (callbacks.dryRun && this.simulateFn) {
      return this.simulateFn(node, input, callbacks);
    }
    return this.inner.execute(node, input, callbacks);
  }
}

export class ExecutionGuardDecorator implements INodeHandler {
  public readonly supportedTypes: readonly WorkflowNodeType[];
  private readonly inner: INodeHandler;

  constructor(inner: INodeHandler) {
    this.inner = inner;
    this.supportedTypes = inner.supportedTypes;
  }

  public async execute(
    node: WorkflowNode,
    input: WorkflowPayload,
    callbacks: RunWorkflowCallbacks
  ): Promise<NodeExecutionResult> {
    if (callbacks.signal?.aborted) {
      throw new Error('Exécution annulée avant le traitement du nœud.');
    }
    return this.inner.execute(node, input, callbacks);
  }
}

export function decorateNodeStrategy(strategy: INodeStrategy): INodeHandler {
  return new ExecutionGuardDecorator(
    new DryRunSimulationDecorator(new StrategyNodeHandlerAdapter(strategy))
  );
}
