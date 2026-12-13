import type {
  NodeExecutionState,
  WorkflowDefinition,
  WorkflowEdge,
  WorkflowEntitySnapshot,
  WorkflowLogEntry,
  WorkflowNode,
  WorkflowNodeType,
  WorkflowPayload,
  WorkflowRevertRecord,
} from '../workflowTypes';

export interface WorkflowSimulationContext {
  layers?: Array<{ name: string; color?: string; linetype?: string }>;
  blocks?: Array<{ name: string; count?: number; type?: string }>;
}

export interface RunWorkflowCallbacks {
  dryRun: boolean;
  activeFile?: string;
  simulationContext?: WorkflowSimulationContext;
  signal: AbortSignal;
  onNodeState: (nodeId: string, state: NodeExecutionState) => void;
  onEdgeState: (
    edgeId: string,
    status: 'idle' | 'active' | 'success' | 'skipped' | 'error'
  ) => void;
  onLog: (entry: WorkflowLogEntry) => void;
  onPauseRequest: (node: WorkflowNode, input: WorkflowPayload) => Promise<boolean>;
  onRevertRecord: (record: WorkflowRevertRecord) => void;
}

export interface NodeExecutionResult {
  output: WorkflowPayload;
  branchTaken: 'out' | 'true' | 'false';
  message: string;
  detail?: string;
  processedCount: number;
}

export interface INodeHandler {
  readonly supportedTypes: readonly WorkflowNodeType[];
  execute(
    node: WorkflowNode,
    input: WorkflowPayload,
    callbacks: RunWorkflowCallbacks
  ): Promise<NodeExecutionResult>;
}

export type {
  WorkflowDefinition,
  WorkflowEdge,
  WorkflowEntitySnapshot,
  WorkflowLogEntry,
  WorkflowNode,
  WorkflowNodeType,
  WorkflowPayload,
  WorkflowRevertRecord,
  NodeExecutionState,
};
