import type {
  NativeStepFeedback,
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

import type { WorkflowEventBus, WorkflowEdgeStatus } from './WorkflowEventBus';

export interface WorkflowSimulationContext {
  layers?: Array<{ name: string; color?: string; linetype?: string }>;
  blocks?: Array<{ name: string; count?: number; type?: string }>;
}

export type BreakpointAction = 'continue' | 'step' | 'stop';

export interface RunWorkflowCallbacks {
  dryRun?: boolean;
  activeFile?: string;
  simulationContext?: WorkflowSimulationContext;
  signal?: AbortSignal;
  eventBus?: WorkflowEventBus;
  breakpoints?: readonly string[];
  startFromNodeId?: string;
  simStepDelayMs?: number;
  onNodeState?: (nodeId: string, state: NodeExecutionState) => void;
  onEdgeState?: (edgeId: string, status: WorkflowEdgeStatus) => void;
  onLog?: (entry: WorkflowLogEntry) => void;
  onPauseRequest?: (node: WorkflowNode, input: WorkflowPayload) => Promise<boolean>;
  onBreakpointRequest?: (
    node: WorkflowNode,
    input: WorkflowPayload,
    reason: 'breakpoint' | 'step'
  ) => Promise<BreakpointAction>;
  onRevertRecord?: (record: WorkflowRevertRecord) => void;
}

export interface ResolvedRunCallbacks {
  dryRun: boolean;
  activeFile?: string;
  simulationContext?: WorkflowSimulationContext;
  signal: AbortSignal;
  eventBus?: WorkflowEventBus;
  breakpoints: readonly string[];
  startFromNodeId?: string;
  simStepDelayMs: number;
  onNodeState: (nodeId: string, state: NodeExecutionState) => void;
  onEdgeState: (edgeId: string, status: WorkflowEdgeStatus) => void;
  onLog: (entry: WorkflowLogEntry) => void;
  onPauseRequest: (node: WorkflowNode, input: WorkflowPayload) => Promise<boolean>;
  onBreakpointRequest?: (
    node: WorkflowNode,
    input: WorkflowPayload,
    reason: 'breakpoint' | 'step'
  ) => Promise<BreakpointAction>;
  onRevertRecord: (record: WorkflowRevertRecord) => void;
}

export interface NodeExecutionResult {
  output: WorkflowPayload;
  branchTaken: 'out' | 'true' | 'false';
  message: string;
  detail?: string;
  processedCount: number;
  nativeSteps?: NativeStepFeedback[];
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
