import { CADService } from '../../../../../bridge';
import type { ICadGateway } from '../../ports/ICadGateway';
import {
  XlsxSpreadsheetExporter,
  type ISpreadsheetExporter,
} from '../../ports/ISpreadsheetExporter';
import type { WorkflowNode, WorkflowNodeType, WorkflowPayload } from '../../workflowTypes';
import { decorateNodeStrategy } from '../NodeHandlerDecorators';
import { createOutputNodeStrategies } from '../strategies/OutputNodeStrategies';
import type { INodeHandler, NodeExecutionResult, RunWorkflowCallbacks } from '../types';

export class OutputNodeHandler implements INodeHandler {
  public readonly supportedTypes: readonly WorkflowNodeType[];
  private readonly handlers = new Map<WorkflowNodeType, INodeHandler>();

  constructor(
    cadGateway: ICadGateway = CADService,
    spreadsheetExporter: ISpreadsheetExporter = new XlsxSpreadsheetExporter()
  ) {
    const strategies = createOutputNodeStrategies(cadGateway, spreadsheetExporter);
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
      throw new Error(`Sortie non gérée : ${node.type}`);
    }
    return handler.execute(node, input, callbacks);
  }
}
