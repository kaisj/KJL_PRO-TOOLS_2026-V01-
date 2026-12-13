import type { PromptMappingRule } from './promptMappingTypes';

const STORAGE_KEY = 'kjl_wf_prompt_mappings_v1';

export function loadPromptMappings(): PromptMappingRule[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? (parsed as PromptMappingRule[]) : [];
  } catch {
    return [];
  }
}

export function savePromptMappings(mappings: PromptMappingRule[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(mappings));
  } catch {
    // ignore storage errors (private mode/quota)
  }
}

export function createEmptyPromptMapping(partial?: Partial<PromptMappingRule>): PromptMappingRule {
  return {
    id: `map_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    keywords: '',
    intent: 'filter',
    nodeType: 'logic_filter',
    configJson: '',
    enabled: true,
    ...partial,
  };
}
