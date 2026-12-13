import { defaultNodeDescriptorRegistry } from '../registry/NodeDescriptorRegistry';
import type { PromptIntentOption } from './promptMappingTypes';

export const PROMPT_INTENT_OPTIONS: PromptIntentOption[] =
  defaultNodeDescriptorRegistry.getPromptIntentOptions(true);
