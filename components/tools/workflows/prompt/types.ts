import type { WorkflowDefinition, WorkflowNodeType } from '../workflowTypes';
import type { PromptIntentKind, PromptMappingRule } from './promptMappingTypes';

export type PromptChipStatus = 'ok' | 'warning' | 'unknown';

export type PromptResolutionSource =
  | 'local_learned'
  | 'local_rules'
  | 'local_fuzzy'
  | 'hybrid_ai';

export interface WorkflowPromptChip {
  label: string;
  status: PromptChipStatus;
  detail?: string;
  nodeId?: string;
  extractedParams?: string[];
  branchTag?: 'oui' | 'non';
}

export interface WorkflowPromptPreview {
  prompt: string;
  normalizedPrompt: string;
  segments: string[];
  workflow: WorkflowDefinition;
  chips: WorkflowPromptChip[];
  warnings: string[];
  recognizedCount: number;
  confidence: number;
  sourceMode: PromptResolutionSource;
  needsAiFallback: boolean;
  unknownSegments: string[];
  matchedRuleIds: string[];
  aiMetadata?: {
    model: string;
    reasoning: string;
    distillationKeywords: string;
  };
}

export interface BuildWorkflowFromPromptOptions {
  prompt: string;
  addValidationBeforeDestructive?: boolean;
  currentWorkflow?: WorkflowDefinition | null;
  customMappings?: PromptMappingRule[];
  availableLayers?: string[];
  availableBlocks?: string[];
}

export interface AiNlParseStep {
  nodeType: WorkflowNodeType;
  label?: string;
  sourcePort?: 'out' | 'true' | 'false';
  connectFromStepIndex?: number;
  config?: Record<string, unknown>;
}

export interface AiNlParseResponse {
  success: boolean;
  model?: string;
  workflowName?: string;
  description?: string;
  confidence?: number;
  reasoning?: string;
  distillationKeywords?: string;
  steps?: AiNlParseStep[];
  code?: string;
  error?: string;
}

export interface IntentMatch {
  kind: PromptIntentKind;
  score: number;
  params: Record<string, unknown>;
  label: string;
  warning?: string;
  fuzzy?: boolean;
  matchedRuleId?: string;
  explicitNodeType?: WorkflowNodeType;
  slotBadges?: string[];
  branchPort?: 'out' | 'true' | 'false';
}
