import { createWorkflowNode } from '../workflowTemplates';
import type { WorkflowDefinition, WorkflowNode } from '../workflowTypes';
import { LocalIntentClassifier } from './LocalIntentClassifier';
import type { DistilledWorkflowStep } from './promptMappingTypes';
import { TextNormalizer } from './TextNormalizer';
import type {
  AiNlParseResponse,
  BuildWorkflowFromPromptOptions,
  IntentMatch,
  PromptResolutionSource,
  WorkflowPromptChip,
  WorkflowPromptPreview,
} from './types';
import { WorkflowAiClient, type AiParseRequestPayload } from './WorkflowAiClient';
import { WorkflowGraphBuilder } from './WorkflowGraphBuilder';

export class HybridPromptEngine {
  private readonly normalizer: TextNormalizer;
  private readonly classifier: LocalIntentClassifier;
  private readonly graphBuilder: WorkflowGraphBuilder;
  private readonly aiClient: WorkflowAiClient;

  constructor(
    normalizer: TextNormalizer = new TextNormalizer(),
    classifier?: LocalIntentClassifier,
    graphBuilder?: WorkflowGraphBuilder,
    aiClient: WorkflowAiClient = new WorkflowAiClient()
  ) {
    this.normalizer = normalizer;
    this.classifier = classifier ?? new LocalIntentClassifier(normalizer);
    this.graphBuilder = graphBuilder ?? new WorkflowGraphBuilder(normalizer);
    this.aiClient = aiClient;
  }

  public buildLocalPreview(options: BuildWorkflowFromPromptOptions): WorkflowPromptPreview {
    const prompt = options.prompt.trim();
    const normalizedPrompt = this.normalizer.normalize(prompt);

    // Stage 1A: Full-workflow learned / distilled rule lookup
    const matchedWorkflowRule = this.classifier.matchFullWorkflowRule(
      prompt,
      options.customMappings
    );
    if (matchedWorkflowRule && matchedWorkflowRule.steps) {
      const built = this.graphBuilder.buildFromStepsList(prompt, matchedWorkflowRule.steps, {
        addValidationBeforeDestructive: options.addValidationBeforeDestructive,
        description: `Résolu instantanément via mémoire apprise (${matchedWorkflowRule.source || 'règle'}) : ${prompt}`,
      });
      return {
        prompt,
        normalizedPrompt,
        segments: [prompt],
        workflow: built.workflow,
        chips: built.chips,
        warnings: built.warnings,
        recognizedCount: built.workflow.nodes.length,
        confidence: matchedWorkflowRule.confidence || 0.96,
        sourceMode: 'local_learned',
        needsAiFallback: false,
        unknownSegments: [],
        matchedRuleIds: [matchedWorkflowRule.id],
      };
    }

    // Stage 1B: Segment-by-segment deterministic NLP + slot extraction + fuzzy matching
    const segments = this.normalizer.mergeSegments(this.normalizer.splitPrompt(prompt));
    const chips: WorkflowPromptChip[] = [];
    const warnings: string[] = [];
    const unknownSegments: string[] = [];
    const matchedRuleIds: string[] = [];
    const nodes: WorkflowNode[] = [];
    let prevIntent: IntentMatch | undefined;
    let recognizedCount = 0;
    let usedFuzzy = false;
    let usedLearned = false;

    const first = segments[0] || '';
    let workingSegments = [...segments];
    if (this.graphBuilder.shouldPrependImplicitSelect(first)) {
      workingSegments = ['selection autocad', ...segments];
      warnings.push('Source implicite ajoutée : "Sélection AutoCAD" (à ajuster si besoin).');
    }

    for (const segment of workingSegments) {
      const best = this.classifier.pickBestIntent(segment, prevIntent, options.customMappings);
      if (!best) {
        unknownSegments.push(segment);
        chips.push({ label: `Non reconnu: ${segment}`, status: 'unknown', detail: segment });
        warnings.push(`Étape non reconnue: "${segment}"`);
        continue;
      }

      if (best.fuzzy) usedFuzzy = true;
      if (best.matchedRuleId) {
        usedLearned = true;
        matchedRuleIds.push(best.matchedRuleId);
      }

      if (options.addValidationBeforeDestructive && this.graphBuilder.isDestructiveIntent(best)) {
        const prevWasPause = nodes.length > 0 && nodes[nodes.length - 1].type === 'logic_pause';
        if (!prevWasPause) {
          const pauseNode = createWorkflowNode('logic_pause', 40, 80);
          pauseNode.label = 'Validation avant action';
          nodes.push(pauseNode);
          chips.push({
            label: 'Validation manuelle (auto)',
            status: 'warning',
            nodeId: pauseNode.id,
            detail: 'Ajoutée avant action destructive',
          });
        }
      }

      const { node, warning } = this.graphBuilder.buildNodeForIntent(best);

      if (
        best.kind === 'filter' &&
        prevIntent &&
        prevIntent.kind === 'filter' &&
        !best.params.blockPattern &&
        !best.params.layerPattern
      ) {
        chips.push({ label: `Ignoré : ${segment}`, status: 'warning', detail: 'Filtre redondant' });
        continue;
      }

      if (node.type.startsWith('source_') && nodes.some((n) => n.type === node.type)) {
        chips.push({
          label: `${best.label} (déjà présent)`,
          status: 'warning',
          nodeId: nodes.find((n) => n.type === node.type)?.id,
        });
        prevIntent = best;
        continue;
      }

      // Domain multi-step enrichment: add implicit query source when needed
      if (
        nodes.length === 0 &&
        ['action_distribute_polyline', 'action_edit_attributes', 'action_batch_modify'].includes(
          node.type
        )
      ) {
        const autoSrc = createWorkflowNode('source_query_entities', 40, 80);
        if (node.type === 'action_distribute_polyline') {
          autoSrc.config = { ...autoSrc.config, entityType: 'POLYLINE' };
          autoSrc.label = 'Requête Polylignes';
        } else if (node.type === 'action_edit_attributes') {
          autoSrc.config = { ...autoSrc.config, entityType: 'BLOCK' };
          autoSrc.label = 'Requête Blocs';
        }
        nodes.push(autoSrc);
        chips.push({
          label: `Source implicite: ${autoSrc.label}`,
          status: 'warning',
          nodeId: autoSrc.id,
        });
        warnings.push(`Source implicite ajoutée : "${autoSrc.label}".`);
      }

      nodes.push(node);
      recognizedCount++;
      const detailLabel = best.params.blockPattern ? ` "${best.params.blockPattern}"` : '';
      chips.push({
        label: best.label + detailLabel,
        status: warning || best.fuzzy ? 'warning' : 'ok',
        nodeId: node.id,
        detail: warning || (best.fuzzy ? 'Correspondance approximative (à vérifier)' : undefined),
      });
      if (warning) warnings.push(warning);

      const norm = this.normalizer.normalize(segment);
      if (
        best.kind === 'source_select' &&
        /\bbloc|blocks\b/.test(norm) &&
        (this.normalizer.extractQuoted(segment).length > 0 || /"|'|\*/.test(segment))
      ) {
        const pattern =
          this.normalizer.extractQuoted(segment)[0] ||
          this.normalizer.extractPatterns(segment)[0] ||
          '';
        const filterNode = createWorkflowNode('logic_filter', 40, 80);
        filterNode.config = {
          ...filterNode.config,
          entityType: 'BLOCK',
          blockPattern: pattern,
        };
        if (pattern) filterNode.label = `Filtrer blocs (${pattern})`;
        nodes.push(filterNode);
        recognizedCount++;
        chips.push({
          label: `Filtrer blocs${pattern ? ` "${pattern}"` : ''}`,
          status: pattern ? 'ok' : 'warning',
          nodeId: filterNode.id,
          detail: pattern ? undefined : 'Motif de bloc à préciser',
        });
        prevIntent = {
          kind: 'filter',
          score: 99,
          params: { blockPattern: pattern },
          label: 'Filtrer blocs',
        };
        continue;
      }

      prevIntent = best;
    }

    const { workflow, chips: chipsWithIds } = this.graphBuilder.finalizeSequentialGraph(
      prompt,
      nodes,
      chips,
      warnings
    );

    const totalChecked = Math.max(1, workingSegments.length);
    const ratio = recognizedCount / totalChecked;
    let confidence = Math.min(0.98, Math.max(0.15, ratio * (usedFuzzy ? 0.8 : 0.96)));
    if (unknownSegments.length > 0) {
      confidence = Math.min(confidence, 0.65);
    }
    const needsAiFallback = unknownSegments.length > 0 || confidence < 0.72;
    const sourceMode: PromptResolutionSource = usedLearned
      ? 'local_learned'
      : usedFuzzy
        ? 'local_fuzzy'
        : 'local_rules';

    return {
      prompt,
      normalizedPrompt,
      segments,
      workflow,
      chips: chipsWithIds,
      warnings,
      recognizedCount,
      confidence: Number(confidence.toFixed(2)),
      sourceMode,
      needsAiFallback,
      unknownSegments,
      matchedRuleIds: Array.from(new Set(matchedRuleIds)),
    };
  }

  public buildPreviewFromAiResponse(
    prompt: string,
    aiRes: AiNlParseResponse,
    options: { addValidationBeforeDestructive?: boolean } = {}
  ): WorkflowPromptPreview {
    const steps: DistilledWorkflowStep[] = (aiRes.steps || []).map((st) => ({
      nodeType: st.nodeType,
      label: st.label,
      config: st.config || {},
      sourcePort: st.sourcePort || 'out',
      connectFromStepIndex: st.connectFromStepIndex,
    }));

    const built = this.graphBuilder.buildFromStepsList(prompt, steps, {
      workflowName: aiRes.workflowName || 'Workflow IA (Gemini)',
      description: aiRes.description || `Généré par IA : ${prompt}`,
      addValidationBeforeDestructive: options.addValidationBeforeDestructive,
    });

    return {
      prompt,
      normalizedPrompt: this.normalizer.normalize(prompt),
      segments: steps.map((s, idx) => s.label || `${s.nodeType}#${idx + 1}`),
      workflow: built.workflow,
      chips: built.chips,
      warnings: built.warnings,
      recognizedCount: built.workflow.nodes.length,
      confidence: typeof aiRes.confidence === 'number' ? aiRes.confidence : 0.88,
      sourceMode: 'hybrid_ai',
      needsAiFallback: false,
      unknownSegments: [],
      matchedRuleIds: [],
      aiMetadata: {
        model: aiRes.model || 'gemini-4-hydrogen',
        reasoning: aiRes.reasoning || '',
        distillationKeywords: aiRes.distillationKeywords || prompt,
      },
    };
  }

  public checkAiStatus(): Promise<{ available: boolean; model?: string }> {
    return this.aiClient.checkStatus();
  }

  public requestAiParse(payload: AiParseRequestPayload): Promise<AiNlParseResponse> {
    return this.aiClient.parsePrompt(payload);
  }

  public appendIntoExisting(
    existing: WorkflowDefinition,
    snippet: WorkflowDefinition
  ): WorkflowDefinition {
    return this.graphBuilder.appendWorkflowIntoExisting(existing, snippet);
  }
}

export const hybridPromptEngine = new HybridPromptEngine();
