import { CADService } from '../../../../../bridge';
import type { ICadGateway } from '../../ports/ICadGateway';
import type { WorkflowNode, WorkflowNodeType, WorkflowPayload } from '../../workflowTypes';
import { decorateNodeStrategy } from '../NodeHandlerDecorators';
import { createActionAutomationStrategies } from '../strategies/ActionAutomationStrategies';
import type { INodeHandler, NodeExecutionResult, RunWorkflowCallbacks } from '../types';

export class ActionAutomationNodeHandler implements INodeHandler {
  public readonly supportedTypes: readonly WorkflowNodeType[];
  private readonly handlers = new Map<WorkflowNodeType, INodeHandler>();

  constructor(cadGateway: ICadGateway = CADService) {
    const strategies = createActionAutomationStrategies(cadGateway);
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
      throw new Error(`Action automation non gérée : ${node.type}`);
    }
    return handler.execute(node, input, callbacks);
  }
}
