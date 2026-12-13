import {
  defaultWorkflowEngine,
  defaultWorkflowReverter,
  NodeHandlerRegistry,
  WorkflowExecutionEngine,
  WorkflowReverter,
  type WorkflowEngineDependencies,
} from './runner/WorkflowRunner';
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
};
export {
  NodeHandlerRegistry,
  WorkflowExecutionEngine,
  WorkflowReverter,
  WorkflowEventBus,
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
