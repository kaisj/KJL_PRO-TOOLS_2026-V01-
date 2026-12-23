import type { WorkflowNodeType } from '../workflowTypes';

export type PromptIntentKind =
  | 'source_select'
  | 'source_search'
  | 'source_query'
  | 'source_scan_blocks'
  | 'source_layers'
  | 'source_manual_handles'
  | 'filter'
  | 'condition'
  | 'foreach'
  | 'pause'
  | 'batch_modify'
  | 'create_layer'
  | 'colorize_blocks'
  | 'highlight_blocks'
  | 'clear_highlights'
  | 'transform'
  | 'cleanup'
  | 'purge_blocks'
  | 'replace_blocks'
  | 'cad_command'
  | 'cad_script'
  | 'distribute_polyline'
  | 'edit_attributes'
  | 'zoom'
  | 'export'
  | 'summary'
  | 'cad_table'
  | 'takeoff'
  | 'macro_pipeline';

export type PromptRuleSource =
  | 'manual'
  | 'distilled_ai'
  | 'user_corrected'
  | 'workflow_macro'
  | 'cad_action_chain';

export type PromptRuleScope = 'segment' | 'workflow';

export interface DistilledWorkflowStep {
  nodeType: WorkflowNodeType;
  label?: string;
  config?: Record<string, unknown>;
  sourcePort?: 'out' | 'true' | 'false';
  connectFromStepIndex?: number;
}

export interface PromptMappingRule {
  id: string;
  keywords: string; // comma/pipe separated keywords or signature
  description?: string;
  intent: PromptIntentKind;
  nodeType?: string;
  configJson?: string;
  enabled?: boolean;
  // Mapping v2 progressive learning fields
  scope?: PromptRuleScope;
  source?: PromptRuleSource;
  normalizedPrompt?: string;
  steps?: DistilledWorkflowStep[];
  confidence?: number;
  usageCount?: number;
  successCount?: number;
  createdAt?: string;
  lastUsedAt?: string;
}

export interface PromptIntentOption {
  value: PromptIntentKind;
  label: string;
  nodeType: string;
  configJson?: string;
}
