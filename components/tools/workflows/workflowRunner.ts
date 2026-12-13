import {
  defaultWorkflowEngine,
  defaultWorkflowReverter,
  NodeHandlerRegistry,
  WorkflowExecutionEngine,
  WorkflowReverter,
  type WorkflowEngineDependencies,
} from './runner/WorkflowRunner';
import {
  DryRunSimulationDecorator,
  ExecutionGuardDecorator,
  decorateNodeStrategy,
  type INodeStrategy,
} from './runner/NodeHandlerDecorators';
import { SubgraphLoopOrchestrator } from './runner/SubgraphLoopOrchestrator';
import { WorkflowEventBus, type WorkflowEdgeStatus } from './runner/WorkflowEventBus';
import type {
  RunWorkflowCallbacks,
  WorkflowSimulationContext,
} from './runner/types';
import type { WorkflowDefinition, WorkflowRevertRecord } from './workflowTypes';

export type {
  RunWorkflowCallbacks,
  WorkflowSimulationContext,
  WorkflowEngineDependencies,
  WorkflowEdgeStatus,
  INodeStrategy,
};
export {
  NodeHandlerRegistry,
  WorkflowExecutionEngine,
  WorkflowReverter,
  WorkflowEventBus,
  SubgraphLoopOrchestrator,
  DryRunSimulationDecorator,
  ExecutionGuardDecorator,
  decorateNodeStrategy,
};

export async function runWorkflowPipeline(
  workflow: WorkflowDefinition,
  callbacks: RunWorkflowCallbacks = {}
): Promise<{ success: boolean; aborted: boolean }> {
  return defaultWorkflowEngine.run(workflow, callbacks);
}

export async function revertWorkflowChanges(
  records: WorkflowRevertRecord[]
): Promise<number> {
  return defaultWorkflowReverter.revert(records);
}
