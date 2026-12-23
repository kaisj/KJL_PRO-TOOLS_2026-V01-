export type WorkflowNodeCategory = 'source' | 'action' | 'logic' | 'output';

export type WorkflowNodeType =
  | 'source_query_entities'
  | 'source_search_cad'
  | 'source_select_cad'
  | 'source_scan_blocks'
  | 'source_fetch_layers'
  | 'source_manual_handles'
  | 'action_batch_modify'
  | 'action_create_layer'
  | 'action_colorize_blocks'
  | 'action_highlight_blocks'
  | 'action_clear_highlights'
  | 'action_drawing_cleanup'
  | 'action_purge_blocks'
  | 'action_replace_blocks'
  | 'action_transform_handles'
  | 'action_cad_command'
  | 'action_cad_script'
  | 'action_distribute_polyline'
  | 'action_sync_takeoff_mleaders'
  | 'action_edit_attributes'
  | 'logic_condition'
  | 'logic_filter'
  | 'logic_pause'
  | 'logic_foreach'
  | 'output_zoom_entities'
  | 'output_export_excel'
  | 'output_summary_report'
  | 'output_cad_table';

export type WorkflowPortId = 'in' | 'out' | 'true' | 'false';

export interface WorkflowNode {
  id: string;
  type: WorkflowNodeType;
  label: string;
  x: number;
  y: number;
  disabled?: boolean;
  onError?: 'stop' | 'continue';
  config: Record<string, unknown>;
}

export interface WorkflowEdge {
  id: string;
  source: string;
  sourcePort: 'out' | 'true' | 'false';
  target: string;
  targetPort: 'in';
}

export type WorkflowVariableType = 'string' | 'number' | 'boolean';

export interface WorkflowVariable {
  id: string;
  name: string;
  type: WorkflowVariableType;
  value: string;
  description?: string;
}

export interface WorkflowDefinition {
  id: string;
  name: string;
  description: string;
  category?: string;
  routingMode?: 'bezier' | 'orthogonal';
  variables?: WorkflowVariable[];
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
  updatedAt: string;
  isTemplate?: boolean;
  isPinned?: boolean;
  generatedFromPrompt?: string;
  generatedAt?: string;
}

export type NodeRunStatus =
  | 'idle'
  | 'queued'
  | 'running'
  | 'waiting_confirm'
  | 'success'
  | 'skipped'
  | 'error';

export interface WorkflowEntitySnapshot extends Record<string, unknown> {
  handle: string;
  entityType?: string;
  layer?: string;
  color?: string;
  linetype?: string;
  lineweight?: string;
  linetypeScale?: number;
  blockName?: string | null;
  x?: number;
  y?: number;
  z?: number;
}

export interface WorkflowPayload {
  handles: string[];
  entities: WorkflowEntitySnapshot[];
  blockNames: string[];
  blocks: Array<Record<string, unknown>>;
  layers: Array<Record<string, unknown>>;
  cleanupReport?: Record<string, unknown> | null;
  summaryRows: Array<Record<string, unknown>>;
  count: number;
  meta: Record<string, unknown>;
}

export interface WorkflowRevertRecord {
  nodeId: string;
  nodeLabel: string;
  snapshots: WorkflowEntitySnapshot[];
  createdHandles?: string[];
}

export interface WorkflowRestorePoint {
  id: string;
  originalPath: string;
  originalName: string;
  backupFile?: string;
  workflowName?: string;
  createdAt: string;
  sizeBytes?: number;
}

export type WorkflowBatchTargetStatus =
  | 'pending'
  | 'activating'
  | 'backup'
  | 'running'
  | 'success'
  | 'error'
  | 'aborted'
  | 'skipped';

export interface WorkflowBatchTargetResult {
  id: string;
  name: string;
  path: string;
  isActive: boolean;
  status: WorkflowBatchTargetStatus;
  message?: string;
  error?: string;
  durationMs?: number;
  done: number;
  errors: number;
  total: number;
  restorePoint?: WorkflowRestorePoint | null;
  backupWarning?: string;
  restored?: boolean;
  restoring?: boolean;
}

export interface WorkflowBatchState {
  workflowName: string;
  dryRun: boolean;
  startedAt: number;
  finishedAt?: number;
  status: 'running' | 'done' | 'aborted';
  continueOnError: boolean;
  targets: WorkflowBatchTargetResult[];
}

export interface WorkflowBatchTargetInput {
  name: string;
  path?: string;
  is_active?: boolean;
}

export interface NativeStepFeedback {
  id: string;
  command: string;
  label: string;
  status: 'pending' | 'running' | 'success' | 'error' | 'skipped';
  durationMs?: number;
  detail?: string;
}

export interface NodeExecutionState {
  nodeId: string;
  status: NodeRunStatus;
  startedAt?: number;
  durationMs?: number;
  processedCount?: number;
  message?: string;
  error?: string;
  output?: WorkflowPayload;
  branchTaken?: 'out' | 'true' | 'false';
  activeCommand?: string;
  nativeSteps?: NativeStepFeedback[];
}

export interface WorkflowLogEntry {
  id: string;
  timestamp: string;
  nodeId: string;
  nodeLabel: string;
  status: NodeRunStatus;
  durationMs?: number;
  count?: number;
  message: string;
  detail?: string;
  isDryRun?: boolean;
}

export interface WorkflowCatalogItem {
  type: WorkflowNodeType;
  category: WorkflowNodeCategory;
  label: string;
  shortDesc: string;
  hasInput: boolean;
  outputs: Array<{ id: 'out' | 'true' | 'false'; label: string }>;
  defaultConfig: Record<string, unknown>;
}
