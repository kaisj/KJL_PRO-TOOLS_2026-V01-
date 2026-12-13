import type { WorkflowNode, WorkflowNodeType, WorkflowPayload } from '../../workflowTypes';
import { PayloadUtils } from '../PayloadHelpers';
import type { INodeHandler, NodeExecutionResult, RunWorkflowCallbacks } from '../types';

export class LogicNodeHandler implements INodeHandler {
  public readonly supportedTypes: readonly WorkflowNodeType[] = [
    'logic_filter',
    'logic_condition',
    'logic_pause',
    'logic_foreach',
  ];

  public async execute(
    node: WorkflowNode,
    input: WorkflowPayload,
    callbacks: RunWorkflowCallbacks
  ): Promise<NodeExecutionResult> {
    const cfg = node.config || {};

    switch (node.type) {
      case 'logic_filter': {
        const filtered = PayloadUtils.filterPayload(input, cfg);
        return {
          output: filtered,
          branchTaken: 'out',
          message: `${filtered.count} élément(s) conservé(s) après filtrage.`,
          processedCount: filtered.count,
        };
      }

      case 'logic_condition': {
        const res = PayloadUtils.evaluateCondition(input, cfg);
        return {
          output: input,
          branchTaken: res.passed ? 'true' : 'false',
          message: callbacks.dryRun ? `[Simulation] ${res.summary}` : res.summary,
          processedCount: res.actual,
        };
      }

      case 'logic_pause': {
        if (callbacks.dryRun) {
          return {
            output: input,
            branchTaken: 'out',
            message: '[Simulation] Validation manuelle ignorée en mode simulation.',
            processedCount: input.count,
          };
        }
        const confirmed = callbacks.onPauseRequest
          ? await callbacks.onPauseRequest(node, input)
          : false;
        if (!confirmed) {
          throw new Error('Pipeline interrompu par l’opérateur.');
        }
        return {
          output: input,
          branchTaken: 'out',
          message: `Validation opérateur confirmée (${input.count} élément(s)).`,
          processedCount: input.count,
        };
      }

      case 'logic_foreach': {
        const groups = PayloadUtils.buildLoopGroups(input, cfg);
        return {
          output: input,
          branchTaken: 'out',
          message: `${groups.length} groupe(s) identifié(s) pour l’itération (${cfg.iterateBy === 'block' ? 'par bloc' : 'par calque'}).`,
          processedCount: groups.length,
        };
      }

      default:
        throw new Error(`Type logique non géré : ${node.type}`);
    }
  }
}
