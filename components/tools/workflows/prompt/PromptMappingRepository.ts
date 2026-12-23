import {
  defaultBrowserStorage,
  type IKeyValueStorage,
} from '../ports/IStorageProvider';
import type { WorkflowDefinition } from '../workflowTypes';
import { defaultTextNormalizer, TextNormalizer } from './TextNormalizer';
import type {
  DistilledWorkflowStep,
  PromptIntentKind,
  PromptMappingRule,
  PromptRuleSource,
} from './promptMappingTypes';

export class PromptMappingRepository {
  private readonly storageKey: string;
  private readonly storage: IKeyValueStorage;
  private readonly normalizer: TextNormalizer;

  constructor(
    storageKey: string = 'kjl_wf_prompt_mappings_v1',
    storage: IKeyValueStorage = defaultBrowserStorage,
    normalizer: TextNormalizer = defaultTextNormalizer
  ) {
    this.storageKey = storageKey;
    this.storage = storage;
    this.normalizer = normalizer;
  }

  private fixBrokenFrenchKeywords(txt: string): string {
    return txt
      .replace(/s\?lectionn\?/gi, 'sélectionné')
      .replace(/s\?lection/gi, 'sélection')
      .replace(/coordonn\?es/gi, 'coordonnées')
      .replace(/d\?placer/gi, 'déplacer')
      .replace(/requ\?te/gi, 'requête')
      .replace(/entit\?s/gi, 'entités')
      .replace(/propri\?t\?s/gi, 'propriétés')
      .replace(/r\?sum\?/gi, 'résumé')
      .replace(/m\?tr\?/gi, 'métré');
  }

  public normalizeRuleText(input: string): string {
    return this.normalizer.normalize(input);
  }

  public loadAll(): PromptMappingRule[] {
    try {
      const raw = this.storage.getItem(this.storageKey);
      const parsed = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(parsed)) return [];
      let changed = false;
      const cleaned: PromptMappingRule[] = parsed
        .filter((r): r is PromptMappingRule => Boolean(r && typeof r === 'object'))
        .map((rule) => {
          const rawKw = typeof rule.keywords === 'string' ? rule.keywords : '';
          const kw = this.fixBrokenFrenchKeywords(rawKw);
          if (kw !== rawKw) changed = true;
          return {
            ...rule,
            id: rule.id || `map_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            keywords: kw,
            enabled: rule.enabled !== false,
            scope:
              rule.scope ||
              (Array.isArray(rule.steps) && rule.steps.length > 0 ? 'workflow' : 'segment'),
            source: rule.source || 'manual',
            usageCount: typeof rule.usageCount === 'number' ? rule.usageCount : 0,
            successCount: typeof rule.successCount === 'number' ? rule.successCount : 0,
          };
        });
      if (changed) {
        this.saveAll(cleaned);
      }
      return cleaned;
    } catch {
      return [];
    }
  }

  public saveAll(mappings: PromptMappingRule[]): void {
    try {
      this.storage.setItem(this.storageKey, JSON.stringify(mappings));
    } catch {
      // ignore storage quota/private mode errors
    }
  }

  public createEmpty(partial?: Partial<PromptMappingRule>): PromptMappingRule {
    return {
      id: `map_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      keywords: '',
      intent: 'filter',
      nodeType: 'logic_filter',
      configJson: '',
      enabled: true,
      scope: 'segment',
      source: 'manual',
      usageCount: 0,
      successCount: 0,
      createdAt: new Date().toISOString(),
      ...partial,
    };
  }

  public workflowToDistilledSteps(workflow: WorkflowDefinition): DistilledWorkflowStep[] {
    const indexById = new Map<string, number>();
    workflow.nodes.forEach((n, idx) => indexById.set(n.id, idx));

    return workflow.nodes.map((node, idx) => {
      const incoming = workflow.edges.find((e) => e.target === node.id);
      const fromIdx = incoming ? indexById.get(incoming.source) : undefined;
      return {
        nodeType: node.type,
        label: node.label,
        config: { ...(node.config || {}) },
        sourcePort: incoming?.sourcePort || 'out',
        connectFromStepIndex:
          typeof fromIdx === 'number' && fromIdx !== idx - 1 ? fromIdx : undefined,
      };
    });
  }

  public distillWorkflowRule(
    existing: PromptMappingRule[],
    params: {
      prompt: string;
      keywords?: string;
      workflow: WorkflowDefinition;
      source?: PromptRuleSource;
      confidence?: number;
    }
  ): { mappings: PromptMappingRule[]; rule: PromptMappingRule; isUpdate: boolean } {
    const normalizedPrompt = this.normalizeRuleText(params.prompt);
    const rawKeywords = (params.keywords || '').trim();
    const effectiveKeywords = rawKeywords || params.prompt.trim();
    const normalizedKeywords = this.normalizeRuleText(effectiveKeywords);
    const steps = this.workflowToDistilledSteps(params.workflow);
    const now = new Date().toISOString();

    const existingIdx = existing.findIndex((r) => {
      if (r.scope !== 'workflow') return false;
      const rNormPrompt = this.normalizeRuleText(r.normalizedPrompt || r.keywords);
      const rNormKw = this.normalizeRuleText(r.keywords);
      return (
        (normalizedPrompt && rNormPrompt === normalizedPrompt) ||
        (normalizedKeywords && rNormKw === normalizedKeywords)
      );
    });

    if (existingIdx >= 0) {
      const prev = existing[existingIdx];
      const updated: PromptMappingRule = {
        ...prev,
        keywords: effectiveKeywords,
        normalizedPrompt: normalizedPrompt || prev.normalizedPrompt,
        steps,
        confidence: Math.max(prev.confidence || 0.85, params.confidence || 0.9),
        source: params.source || prev.source || 'distilled_ai',
        enabled: true,
        usageCount: (prev.usageCount || 0) + 1,
        successCount: (prev.successCount || 0) + 1,
        lastUsedAt: now,
      };
      const next = [...existing];
      next[existingIdx] = updated;
      return { mappings: next, rule: updated, isUpdate: true };
    }

    const rule: PromptMappingRule = {
      id: `distill_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      keywords: effectiveKeywords,
      normalizedPrompt,
      intent: 'macro_pipeline',
      nodeType: 'macro_pipeline',
      configJson: '',
      enabled: true,
      scope: 'workflow',
      source: params.source || 'distilled_ai',
      steps,
      confidence: params.confidence ?? 0.9,
      usageCount: 1,
      successCount: 1,
      createdAt: now,
      lastUsedAt: now,
    };

    return { mappings: [rule, ...existing], rule, isUpdate: false };
  }

  public recordRuleUsage(
    existing: PromptMappingRule[],
    ruleIds: string[],
    succeeded = true
  ): PromptMappingRule[] {
    if (ruleIds.length === 0) return existing;
    const set = new Set(ruleIds);
    const now = new Date().toISOString();
    let touched = false;
    const next = existing.map((r) => {
      if (!set.has(r.id)) return r;
      touched = true;
      return {
        ...r,
        usageCount: (r.usageCount || 0) + 1,
        successCount: (r.successCount || 0) + (succeeded ? 1 : 0),
        lastUsedAt: now,
      };
    });
    return touched ? next : existing;
  }

  public exportJson(mappings: PromptMappingRule[]): string {
    return JSON.stringify(
      {
        schema: 'kjl_prompt_mappings_v2',
        exportedAt: new Date().toISOString(),
        rules: mappings,
      },
      null,
      2
    );
  }

  public importJson(
    rawJson: string,
    existing: PromptMappingRule[]
  ): { mappings: PromptMappingRule[]; added: number; skipped: number } {
    const parsed: unknown = JSON.parse(rawJson);
    const parsedRecord =
      parsed && typeof parsed === 'object' ? (parsed as { rules?: unknown }) : undefined;
    const incomingRaw: unknown[] = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsedRecord?.rules)
        ? (parsedRecord!.rules as unknown[])
        : [];
    if (!Array.isArray(incomingRaw)) {
      throw new Error('Format de règles Mapping invalide.');
    }

    const existingKeys = new Set(
      existing.map((r) => `${r.scope || 'segment'}::${this.normalizeRuleText(r.keywords)}`)
    );
    const toAdd: PromptMappingRule[] = [];
    let skipped = 0;

    for (const rawItem of incomingRaw) {
      if (!rawItem || typeof rawItem !== 'object') {
        skipped++;
        continue;
      }
      const raw = rawItem as Record<string, unknown>;
      if (!String(raw.keywords || '').trim()) {
        skipped++;
        continue;
      }
      const scope: PromptMappingRule['scope'] =
        raw.scope === 'workflow' || (Array.isArray(raw.steps) && raw.steps.length > 0)
          ? 'workflow'
          : 'segment';
      const kw = this.fixBrokenFrenchKeywords(String(raw.keywords).trim());
      const dedupKey = `${scope}::${this.normalizeRuleText(kw)}`;
      if (existingKeys.has(dedupKey)) {
        skipped++;
        continue;
      }
      existingKeys.add(dedupKey);
      toAdd.push({
        id: `imp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        keywords: kw,
        ...(raw.description ? { description: String(raw.description) } : {}),
        normalizedPrompt: raw.normalizedPrompt
          ? this.normalizeRuleText(String(raw.normalizedPrompt))
          : undefined,
        intent: (typeof raw.intent === 'string'
          ? raw.intent
          : scope === 'workflow'
            ? 'macro_pipeline'
            : 'filter') as PromptIntentKind,
        nodeType: String(raw.nodeType || 'logic_filter'),
        configJson: typeof raw.configJson === 'string' ? raw.configJson : '',
        enabled: raw.enabled !== false,
        scope,
        source: (typeof raw.source === 'string' ? raw.source : 'manual') as PromptRuleSource,
        steps: Array.isArray(raw.steps)
          ? (raw.steps as PromptMappingRule['steps'])
          : undefined,
        confidence: typeof raw.confidence === 'number' ? raw.confidence : undefined,
        usageCount: typeof raw.usageCount === 'number' ? raw.usageCount : 0,
        successCount: typeof raw.successCount === 'number' ? raw.successCount : 0,
        createdAt: String(raw.createdAt || new Date().toISOString()),
      });
    }

    return {
      mappings: [...toAdd, ...existing],
      added: toAdd.length,
      skipped,
    };
  }

  public upsertTrainingRules(
    existing: PromptMappingRule[],
    incoming: PromptMappingRule[]
  ): { mappings: PromptMappingRule[]; added: number; updated: number } {
    const next = [...existing];
    let added = 0;
    let updated = 0;

    for (const rule of incoming) {
      const incomingNorm = this.normalizeRuleText(rule.normalizedPrompt || rule.keywords);
      const matchIdx = next.findIndex(
        (r) =>
          r.id === rule.id ||
          (r.scope === rule.scope &&
            this.normalizeRuleText(r.normalizedPrompt || r.keywords) === incomingNorm)
      );
      if (matchIdx >= 0) {
        const prev = next[matchIdx];
        next[matchIdx] = {
          ...prev,
          ...rule,
          id: prev.id,
          usageCount: prev.usageCount || 0,
          successCount: prev.successCount || 0,
        };
        updated++;
      } else {
        next.unshift(rule);
        added++;
      }
    }

    return { mappings: next, added, updated };
  }
}

export const promptMappingRepository = new PromptMappingRepository();

// Backward-compatible functional exports
export const normalizeRuleText = (input: string) =>
  promptMappingRepository.normalizeRuleText(input);
export const loadPromptMappings = () => promptMappingRepository.loadAll();
export const savePromptMappings = (mappings: PromptMappingRule[]) =>
  promptMappingRepository.saveAll(mappings);
export const createEmptyPromptMapping = (partial?: Partial<PromptMappingRule>) =>
  promptMappingRepository.createEmpty(partial);
export const workflowToDistilledSteps = (workflow: WorkflowDefinition) =>
  promptMappingRepository.workflowToDistilledSteps(workflow);
export const distillWorkflowRule = (
  existing: PromptMappingRule[],
  params: {
    prompt: string;
    keywords?: string;
    workflow: WorkflowDefinition;
    source?: PromptRuleSource;
    confidence?: number;
  }
) => promptMappingRepository.distillWorkflowRule(existing, params);
export const recordRuleUsage = (
  existing: PromptMappingRule[],
  ruleIds: string[],
  succeeded = true
) => promptMappingRepository.recordRuleUsage(existing, ruleIds, succeeded);
export const exportPromptMappingsJson = (mappings: PromptMappingRule[]) =>
  promptMappingRepository.exportJson(mappings);
export const importPromptMappingsJson = (
  rawJson: string,
  existing: PromptMappingRule[]
) => promptMappingRepository.importJson(rawJson, existing);
