import {
  defaultWorkflowEngine,
  defaultWorkflowReverter,
  NodeHandlerRegistry,
  WorkflowExecutionEngine,
  WorkflowReverter,
} from './runner/WorkflowRunner';
import type {
  RunWorkflowCallbacks,
  WorkflowSimulationContext,
} from './runner/types';
import type { WorkflowDefinition, WorkflowRevertRecord } from './workflowTypes';

export type { RunWorkflowCallbacks, WorkflowSimulationContext };
export { NodeHandlerRegistry, WorkflowExecutionEngine, WorkflowReverter };

export async function runWorkflowPipeline(
  workflow: WorkflowDefinition,
  callbacks: RunWorkflowCallbacks
): Promise<{ success: boolean; aborted: boolean }> {
  return defaultWorkflowEngine.run(workflow, callbacks);
}

export async function revertWorkflowChanges(
  records: WorkflowRevertRecord[]
): Promise<number> {
  return defaultWorkflowReverter.revert(records);
}
