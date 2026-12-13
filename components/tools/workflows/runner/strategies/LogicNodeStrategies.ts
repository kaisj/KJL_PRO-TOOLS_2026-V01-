import type { WorkflowNode, WorkflowPayload } from '../../workflowTypes';
import type { INodeStrategy } from '../NodeHandlerDecorators';
import { PayloadUtils } from '../PayloadHelpers';
import type { NodeExecutionResult, RunWorkflowCallbacks } from '../types';

export class FilterLogicStrategy implements INodeStrategy {
  public readonly nodeType = 'logic_filter' as const;

  public async executeLive(
    node: WorkflowNode,
    input: WorkflowPayload
  ): Promise<NodeExecutionResult> {
    const filtered = PayloadUtils.filterPayload(input, node.config || {});
    return {
      output: filtered,
      branchTaken: 'out',
      message: `${filtered.count} élément(s) conservé(s) après filtrage.`,
      processedCount: filtered.count,
    };
  }
}

export class ConditionLogicStrategy implements INodeStrategy {
  public readonly nodeType = 'logic_condition' as const;

  public async simulate(
    node: WorkflowNode,
    input: WorkflowPayload
  ): Promise<NodeExecutionResult> {
    const res = PayloadUtils.evaluateCondition(input, node.config || {});
    return {
      output: input,
      branchTaken: res.passed ? 'true' : 'false',
      message: `[Simulation] ${res.summary}`,
      processedCount: res.actual,
    };
  }

  public async executeLive(
    node: WorkflowNode,
    input: WorkflowPayload
  ): Promise<NodeExecutionResult> {
    const res = PayloadUtils.evaluateCondition(input, node.config || {});
    return {
      output: input,
      branchTaken: res.passed ? 'true' : 'false',
      message: res.summary,
      processedCount: res.actual,
    };
  }
}

export class PauseLogicStrategy implements INodeStrategy {
  public readonly nodeType = 'logic_pause' as const;

  public async simulate(
    _node: WorkflowNode,
    input: WorkflowPayload
  ): Promise<NodeExecutionResult> {
    return {
      output: input,
      branchTaken: 'out',
      message: '[Simulation] Validation manuelle ignorée en mode simulation.',
      processedCount: input.count,
    };
  }

  public async executeLive(
    node: WorkflowNode,
    input: WorkflowPayload,
    callbacks: RunWorkflowCallbacks
  ): Promise<NodeExecutionResult> {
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
}

export class ForEachLogicStrategy implements INodeStrategy {
  public readonly nodeType = 'logic_foreach' as const;

  public async executeLive(
    node: WorkflowNode,
    input: WorkflowPayload
  ): Promise<NodeExecutionResult> {
    const cfg = node.config || {};
    const groups = PayloadUtils.buildLoopGroups(input, cfg);
    return {
      output: input,
      branchTaken: 'out',
      message: `${groups.length} groupe(s) identifié(s) pour l’itération (${cfg.iterateBy === 'block' ? 'par bloc' : 'par calque'}).`,
      processedCount: groups.length,
    };
  }
}

export function createLogicNodeStrategies(): INodeStrategy[] {
  return [
    new FilterLogicStrategy(),
    new ConditionLogicStrategy(),
    new PauseLogicStrategy(),
    new ForEachLogicStrategy(),
  ];
}
