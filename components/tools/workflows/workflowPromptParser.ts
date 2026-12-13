import type { WorkflowDefinition } from './workflowTypes';
import { hybridPromptEngine } from './prompt/HybridPromptEngine';
import type {
  DistilledWorkflowStep,
  PromptIntentKind,
  PromptMappingRule,
} from './prompt/promptMappingTypes';
import type {
  AiNlParseResponse,
  AiNlParseStep,
  BuildWorkflowFromPromptOptions,
  PromptChipStatus,
  PromptResolutionSource,
  WorkflowPromptChip,
  WorkflowPromptPreview,
} from './prompt/types';

export type {
  PromptMappingRule,
  DistilledWorkflowStep,
  PromptIntentKind,
  PromptChipStatus,
  PromptResolutionSource,
  WorkflowPromptChip,
  WorkflowPromptPreview,
  BuildWorkflowFromPromptOptions,
  AiNlParseStep,
  AiNlParseResponse,
};

export { hybridPromptEngine };

export function buildWorkflowFromPrompt(
  options: BuildWorkflowFromPromptOptions
): WorkflowPromptPreview {
  return hybridPromptEngine.buildLocalPreview(options);
}

export function buildPreviewFromAiResponse(
  prompt: string,
  aiRes: AiNlParseResponse,
  options: { addValidationBeforeDestructive?: boolean } = {}
): WorkflowPromptPreview {
  return hybridPromptEngine.buildPreviewFromAiResponse(prompt, aiRes, options);
}

export function checkAiWorkflowStatus(): Promise<{ available: boolean; model?: string }> {
  return hybridPromptEngine.checkAiStatus();
}

export function requestAiWorkflowParse(payload: {
  prompt: string;
  activeFile?: string;
  availableLayers?: string[];
  availableBlocks?: string[];
  addValidationBeforeDestructive?: boolean;
}): Promise<AiNlParseResponse> {
  return hybridPromptEngine.requestAiParse(payload);
}

export function appendWorkflowIntoExisting(
  existing: WorkflowDefinition,
  snippet: WorkflowDefinition
): WorkflowDefinition {
  return hybridPromptEngine.appendIntoExisting(existing, snippet);
}
