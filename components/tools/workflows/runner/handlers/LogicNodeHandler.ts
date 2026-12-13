import type { WorkflowNode, WorkflowNodeType, WorkflowPayload } from '../../workflowTypes';
import { decorateNodeStrategy } from '../NodeHandlerDecorators';
import { createLogicNodeStrategies } from '../strategies/LogicNodeStrategies';
import type { INodeHandler, NodeExecutionResult, RunWorkflowCallbacks } from '../types';

export class LogicNodeHandler implements INodeHandler {
  public readonly supportedTypes: readonly WorkflowNodeType[];
  private readonly handlers = new Map<WorkflowNodeType, INodeHandler>();

  constructor() {
    const strategies = createLogicNodeStrategies();
    this.supportedTypes = strategies.map((s) => s.nodeType);
    strategies.forEach((s) => this.handlers.set(s.nodeType, decorateNodeStrategy(s)));
  }

  public execute(
    node: WorkflowNode,
    input: WorkflowPayload,
    callbacks: RunWorkflowCallbacks
  ): Promise<NodeExecutionResult> {
    const handler = this.handlers.get(node.type);
    if (!handler) {
      throw new Error(`Type logique non géré : ${node.type}`);
    }
    return handler.execute(node, input, callbacks);
  }
}
