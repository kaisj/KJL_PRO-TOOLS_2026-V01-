import { createWorkflowNode } from '../workflowTemplates';
import type { WorkflowDefinition, WorkflowEdge, WorkflowNode } from '../workflowTypes';
import { LocalIntentClassifier } from './LocalIntentClassifier';
import type { DistilledWorkflowStep } from './promptMappingTypes';
import type { SlotExtractionContext } from './SlotExtractor';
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

interface TaggedClause {
  text: string;
  branchRole: 'main' | 'cond' | 'true' | 'false';
}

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

  private expandConditionalClauses(segments: string[]): TaggedClause[] {
    const out: TaggedClause[] = [];
    for (const seg of segments) {
      // Match patterns like "si > 0 alors coloriser vert sinon bilan" or "si > 0 coloriser vert sinon bilan"
      const condMatch = seg.match(
        /^\s*(?:si|if)\s+(.+?)\s+(?:alors|then|,)\s+(.+?)(?:\s+(?:sinon|else|autrement)\s+(.+))?$/i
      );
      if (condMatch) {
        const condExpr = condMatch[1].trim();
        const trueExpr = condMatch[2].trim();
        const falseExpr = condMatch[3]?.trim();
        out.push({ text: `si ${condExpr}`, branchRole: 'cond' });
        for (const tSub of this.normalizer.splitPrompt(trueExpr)) {
          out.push({ text: tSub, branchRole: 'true' });
        }
        if (falseExpr) {
          for (const fSub of this.normalizer.splitPrompt(falseExpr)) {
            out.push({ text: fSub, branchRole: 'false' });
          }
        }
        continue;
      }

      const sinonOnly = seg.match(/^\s*(?:sinon|else|autrement)\s+(.+)$/i);
      if (sinonOnly) {
        for (const fSub of this.normalizer.splitPrompt(sinonOnly[1])) {
          out.push({ text: fSub, branchRole: 'false' });
        }
        continue;
      }

      out.push({ text: seg, branchRole: 'main' });
    }
    return out;
  }

  public buildLocalPreview(options: BuildWorkflowFromPromptOptions): WorkflowPromptPreview {
    const prompt = options.prompt.trim();
    const normalizedPrompt = this.normalizer.normalize(prompt);
    const context: SlotExtractionContext = {
      availableLayers: options.availableLayers,
      availableBlocks: options.availableBlocks,
    };

    // Stage 1A: Full-workflow learned / distilled rule lookup (with slot re-injection)
    const matchedWorkflowRule = this.classifier.matchFullWorkflowRule(
      prompt,
      options.customMappings
    );
    if (matchedWorkflowRule && matchedWorkflowRule.steps) {
      const parameterizedSteps = this.classifier.applySlotsToDistilledSteps(
        matchedWorkflowRule.steps,
        prompt,
        context
      );
      const built = this.graphBuilder.buildFromStepsList(prompt, parameterizedSteps, {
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

    // Stage 1B: Segment-by-segment + multi-intent clause + conditional branching NLP
    const rawSegments = this.normalizer.mergeSegments(this.normalizer.splitPrompt(prompt));
    const taggedClauses = this.expandConditionalClauses(rawSegments);
    const segments = taggedClauses.map((c) => c.text);

    const chips: WorkflowPromptChip[] = [];
    const warnings: string[] = [];
    const unknownSegments: string[] = [];
    const matchedRuleIds: string[] = [];
    const nodes: WorkflowNode[] = [];
    const customEdges: WorkflowEdge[] = [];
    const stamp = Date.now().toString(36);

    let prevIntent: IntentMatch | undefined;
    let recognizedCount = 0;
    let usedFuzzy = false;
    let usedLearned = false;
    let scoreSum = 0;

    let lastMainNode: WorkflowNode | null = null;
    let activeConditionNode: WorkflowNode | null = null;
    let lastTrueNode: WorkflowNode | null = null;
    let lastFalseNode: WorkflowNode | null = null;

    let workingClauses = [...taggedClauses];
    const first = workingClauses[0]?.text || '';
    if (this.graphBuilder.shouldPrependImplicitSelect(first)) {
      workingClauses = [{ text: 'selection autocad', branchRole: 'main' }, ...workingClauses];
      warnings.push('Source implicite ajoutée : "Sélection AutoCAD" (à ajuster si besoin).');
    }

    const connectNewNode = (node: WorkflowNode, role: TaggedClause['branchRole']) => {
      if (role === 'false' && activeConditionNode) {
        const src = lastFalseNode || activeConditionNode;
        customEdges.push({
          id: `e_nlp_f_${nodes.length}_${stamp}`,
          source: src.id,
          sourcePort: lastFalseNode ? 'out' : 'false',
          target: node.id,
          targetPort: 'in',
        });
        lastFalseNode = node;
      } else if (role === 'true' && activeConditionNode) {
        const src = lastTrueNode || activeConditionNode;
        customEdges.push({
          id: `e_nlp_t_${nodes.length}_${stamp}`,
          source: src.id,
          sourcePort: lastTrueNode ? 'out' : 'true',
          target: node.id,
          targetPort: 'in',
        });
        lastTrueNode = node;
      } else {
        const prevAnchor = lastMainNode || (nodes.length >= 2 ? nodes[nodes.length - 2] : null);
        if (prevAnchor && prevAnchor.id !== node.id) {
          customEdges.push({
            id: `e_nlp_m_${nodes.length}_${stamp}`,
            source: prevAnchor.id,
            sourcePort: prevAnchor.type === 'logic_condition' ? 'true' : 'out',
            target: node.id,
            targetPort: 'in',
          });
        }
        if (node.type === 'logic_condition') {
          activeConditionNode = node;
          lastTrueNode = null;
          lastFalseNode = null;
        } else {
          lastMainNode = node;
        }
      }
    };

    for (const clause of workingClauses) {
      const resolvedList = this.classifier.resolveSegmentIntents(
        clause.text,
        prevIntent,
        options.customMappings,
        context
      );

      if (resolvedList.length === 0) {
        unknownSegments.push(clause.text);
        chips.push({
          label: `Non reconnu: ${clause.text}`,
          status: 'unknown',
          detail: clause.text,
        });
        warnings.push(`Étape non reconnue: "${clause.text}"`);
        continue;
      }

      for (const best of resolvedList) {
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
            connectNewNode(pauseNode, clause.branchRole);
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
          !best.params.layerPattern &&
          !best.params.minBlockCount
        ) {
          chips.push({
            label: `Ignoré : ${clause.text}`,
            status: 'warning',
            detail: 'Filtre redondant',
          });
          continue;
        }

        if (node.type.startsWith('source_')) {
          const dup = nodes.find((n) => {
            if (n.type !== node.type) return false;
            if (node.type === 'source_search_cad') {
              return (
                String(n.config?.query || '').trim().toLowerCase() ===
                  String(node.config?.query || '').trim().toLowerCase() &&
                String(n.config?.searchTarget || '') === String(node.config?.searchTarget || '') &&
                String(n.config?.layer || '').trim().toLowerCase() ===
                  String(node.config?.layer || '').trim().toLowerCase()
              );
            }
            return true;
          });
          if (dup) {
            chips.push({
              label: `${best.label} (déjà présent)`,
              status: 'warning',
              nodeId: dup.id,
            });
            prevIntent = best;
            continue;
          }
        }

        // Domain enrichment: prepend implicit query source when starting directly with polyline/attribute/modify actions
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
          connectNewNode(autoSrc, 'main');
          chips.push({
            label: `Source implicite: ${autoSrc.label}`,
            status: 'warning',
            nodeId: autoSrc.id,
          });
          warnings.push(`Source implicite ajoutée : "${autoSrc.label}".`);
        }

        nodes.push(node);
        connectNewNode(node, clause.branchRole);
        recognizedCount++;
        scoreSum += Math.min(100, best.score);

        const branchTag =
          clause.branchRole === 'true'
            ? ('oui' as const)
            : clause.branchRole === 'false'
              ? ('non' as const)
              : undefined;

        chips.push({
          label: best.label,
          status: warning || best.fuzzy ? 'warning' : 'ok',
          nodeId: node.id,
          extractedParams: best.slotBadges && best.slotBadges.length > 0 ? best.slotBadges : undefined,
          branchTag,
          detail: warning || (best.fuzzy ? 'Correspondance approximative (à vérifier)' : undefined),
        });
        if (warning) warnings.push(warning);

        const norm = this.normalizer.normalize(clause.text);
        if (
          best.kind === 'source_select' &&
          /\bbloc|blocks\b/.test(norm) &&
          (this.normalizer.extractQuoted(clause.text).length > 0 || /"|'|\*/.test(clause.text))
        ) {
          const pattern =
            this.normalizer.extractQuoted(clause.text)[0] ||
            this.normalizer.extractPatterns(clause.text)[0] ||
            '';
          const filterNode = createWorkflowNode('logic_filter', 40, 80);
          filterNode.config = {
            ...filterNode.config,
            entityType: 'BLOCK',
            blockPattern: pattern,
          };
          if (pattern) filterNode.label = `Filtrer blocs (${pattern})`;
          nodes.push(filterNode);
          connectNewNode(filterNode, clause.branchRole);
          recognizedCount++;
          chips.push({
            label: `Filtrer blocs`,
            status: pattern ? 'ok' : 'warning',
            nodeId: filterNode.id,
            extractedParams: pattern ? [`Bloc: ${pattern}`] : undefined,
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
    }

    const hasExplicitBranching =
      customEdges.some((e) => e.sourcePort === 'true' || e.sourcePort === 'false');
    const { workflow, chips: chipsWithIds } = this.graphBuilder.finalizeGraphWithEdges(
      prompt,
      nodes,
      chips,
      warnings,
      hasExplicitBranching ? customEdges : null
    );

    const totalChecked = Math.max(1, workingClauses.length);
    const coverageRatio = Math.min(1, recognizedCount / totalChecked);
    const avgScore = recognizedCount > 0 ? scoreSum / recognizedCount / 100 : 0.25;
    let confidence = Math.min(
      0.98,
      Math.max(0.15, (coverageRatio * 0.55 + avgScore * 0.45) * (usedFuzzy ? 0.85 : 1))
    );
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
