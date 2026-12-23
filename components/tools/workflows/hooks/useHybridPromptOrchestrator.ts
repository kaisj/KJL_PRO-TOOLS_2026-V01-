import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { SelectableBlockItem } from '../../BlockNameSelector';
import type { SelectableLayerItem } from '../../LayerComboSelector';
import { defaultBrowserStorage } from '../ports/IStorageProvider';
import {
  NATIVE_CAD_TRAINING_PACKS,
  buildRuleFromTrainingPack,
} from '../prompt/nativeCadTrainingPack';
import { promptMappingRepository } from '../prompt/PromptMappingRepository';
import type { PromptIntentOption, PromptMappingRule } from '../prompt/promptMappingTypes';
import { WorkflowGraphBuilder } from '../prompt/WorkflowGraphBuilder';
import { hybridPromptEngine, type WorkflowPromptPreview } from '../workflowPromptParser';
import type { WorkflowDefinition } from '../workflowTypes';

function readBoolPref(key: string, defaultValue: boolean): boolean {
  const val = defaultBrowserStorage.getItem(key);
  return val === null ? defaultValue : val === '1';
}

function writeBoolPref(key: string, value: boolean): void {
  defaultBrowserStorage.setItem(key, value ? '1' : '0');
}

export interface UseHybridPromptOrchestratorOptions {
  activeFile: string;
  drawingLayers: SelectableLayerItem[];
  drawingBlocks: SelectableBlockItem[];
  getCurrentWorkflow: () => WorkflowDefinition;
  onReplaceWorkflow: (next: WorkflowDefinition) => void;
  onInsertWorkflow: (next: WorkflowDefinition, selectNodeId: string | null) => void;
  onSaveGeneratedWorkflow?: (workflow: WorkflowDefinition) => void;
  onEnableDryRun: () => void;
  addToast: (msg: string, type?: 'success' | 'error' | 'warning' | 'info') => void;
}

export function useHybridPromptOrchestrator({
  activeFile,
  drawingLayers,
  drawingBlocks,
  getCurrentWorkflow,
  onReplaceWorkflow,
  onInsertWorkflow,
  onSaveGeneratedWorkflow,
  onEnableDryRun,
  addToast,
}: UseHybridPromptOrchestratorOptions) {
  const [promptBarCollapsed, setPromptBarCollapsed] = useState<boolean>(() =>
    readBoolPref('kjl_wf_prompt_bar_collapsed_v1', false)
  );
  const [promptText, setPromptText] = useState('');
  const [promptPreview, setPromptPreview] = useState<WorkflowPromptPreview | null>(null);
  const [promptAddValidation, setPromptAddValidation] = useState(true);
  const [promptModeSimulation, setPromptModeSimulation] = useState(false);
  const [livePreviewEnabled, setLivePreviewEnabled] = useState<boolean>(() =>
    readBoolPref('kjl_wf_live_nlp_v1', true)
  );
  const [promptAutoAi, setPromptAutoAi] = useState<boolean>(() =>
    readBoolPref('kjl_wf_auto_ai_v1', true)
  );
  const [autoDistill, setAutoDistill] = useState<boolean>(() =>
    readBoolPref('kjl_wf_auto_distill_v1', true)
  );
  const [aiAvailable, setAiAvailable] = useState<boolean | null>(null);
  const [aiModel, setAiModel] = useState<string | undefined>(undefined);
  const [isAiResolving, setIsAiResolving] = useState(false);
  const [aiErrorMessage, setAiErrorMessage] = useState<string | null>(null);
  const [showPromptMapping, setShowPromptMapping] = useState(false);
  const [selectedUnknownSegment, setSelectedUnknownSegment] = useState<string | null>(null);
  const [promptMappings, setPromptMappings] = useState<PromptMappingRule[]>(() =>
    promptMappingRepository.loadAll()
  );
  const activeMatchedRuleIdsRef = useRef<string[]>([]);

  const layerNames = useMemo(() => drawingLayers.map((l) => l.name), [drawingLayers]);
  const blockNames = useMemo(() => drawingBlocks.map((b) => b.name), [drawingBlocks]);

  useEffect(() => {
    let cancelled = false;
    hybridPromptEngine.checkAiStatus().then((st) => {
      if (!cancelled) {
        setAiAvailable(st.available);
        setAiModel(st.model);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const persistPromptMappings = useCallback((next: PromptMappingRule[]) => {
    setPromptMappings(next);
    promptMappingRepository.saveAll(next);
  }, []);

  const recordActiveRuleSuccess = useCallback(() => {
    if (activeMatchedRuleIdsRef.current.length === 0) return;
    setPromptMappings((curr) => {
      const updated = promptMappingRepository.recordRuleUsage(
        curr,
        activeMatchedRuleIdsRef.current,
        true
      );
      promptMappingRepository.saveAll(updated);
      return updated;
    });
  }, []);

  const buildLocalPreviewForText = useCallback(
    (text: string): WorkflowPromptPreview =>
      hybridPromptEngine.buildLocalPreview({
        prompt: text,
        addValidationBeforeDestructive: promptAddValidation,
        currentWorkflow: getCurrentWorkflow(),
        customMappings: promptMappings.map((m) => ({ ...m, enabled: m.enabled !== false })),
        availableLayers: layerNames,
        availableBlocks: blockNames,
      }),
    [promptAddValidation, getCurrentWorkflow, promptMappings, layerNames, blockNames]
  );

  // Real-time debounced local NLP preview while typing (<2ms, zero external API calls)
  useEffect(() => {
    if (!livePreviewEnabled || promptBarCollapsed) return;
    const trimmed = promptText.trim();
    if (trimmed.length < 3) {
      if (!trimmed) setPromptPreview(null);
      return;
    }
    const timer = window.setTimeout(() => {
      setPromptPreview((curr) => {
        if (curr && curr.sourceMode === 'hybrid_ai' && curr.prompt === trimmed) {
          return curr;
        }
        return buildLocalPreviewForText(trimmed);
      });
    }, 180);
    return () => window.clearTimeout(timer);
  }, [promptText, livePreviewEnabled, promptBarCollapsed, buildLocalPreviewForText]);

  const runStage2AiResolution = useCallback(
    async (trimmedPrompt: string): Promise<WorkflowPromptPreview | null> => {
      setIsAiResolving(true);
      setAiErrorMessage(null);
      try {
        const aiRes = await hybridPromptEngine.requestAiParse({
          prompt: trimmedPrompt,
          activeFile,
          availableLayers: layerNames,
          availableBlocks: blockNames,
          addValidationBeforeDestructive: promptAddValidation,
        });
        setAiAvailable(true);
        const aiPreview = hybridPromptEngine.buildPreviewFromAiResponse(trimmedPrompt, aiRes, {
          addValidationBeforeDestructive: promptAddValidation,
        });
        setPromptPreview(aiPreview);
        return aiPreview;
      } catch (err: unknown) {
        setAiErrorMessage(err instanceof Error ? err.message : String(err));
        return null;
      } finally {
        setIsAiResolving(false);
      }
    },
    [activeFile, layerNames, blockNames, promptAddValidation]
  );

  const distillPreviewOrWorkflow = useCallback(
    (
      promptStr: string,
      targetWorkflow: WorkflowDefinition,
      options?: {
        keywords?: string;
        source?: 'distilled_ai' | 'workflow_macro' | 'user_corrected';
        confidence?: number;
        silent?: boolean;
      }
    ) => {
      const cleanPrompt = promptStr.trim();
      if (!cleanPrompt || targetWorkflow.nodes.length === 0) return;
      const { mappings: nextMappings, isUpdate } = promptMappingRepository.distillWorkflowRule(
        promptMappings,
        {
          prompt: cleanPrompt,
          keywords: options?.keywords || cleanPrompt,
          workflow: targetWorkflow,
          source: options?.source || 'workflow_macro',
          confidence: options?.confidence ?? 0.92,
        }
      );
      persistPromptMappings(nextMappings);
      if (!options?.silent) {
        addToast(
          isUpdate
            ? `Règle mémorisée mise à jour (« ${cleanPrompt.slice(0, 40)} »).`
            : `Pipeline mémorisé en règle locale (« ${cleanPrompt.slice(0, 40)} »).`,
          'success'
        );
      }
    },
    [promptMappings, persistPromptMappings, addToast]
  );

  const previewPrompt = useCallback(
    async (forceAi = false) => {
      const trimmed = promptText.trim();
      if (!trimmed) {
        addToast('Saisissez une commande de workflow à analyser.', 'warning');
        return;
      }
      setAiErrorMessage(null);
      const localPreview = buildLocalPreviewForText(trimmed);
      setPromptPreview(localPreview);

      const shouldCallAi =
        forceAi || (promptAutoAi && localPreview.needsAiFallback && aiAvailable !== false);
      if (shouldCallAi) {
        const aiPreview = await runStage2AiResolution(trimmed);
        if (aiPreview) {
          addToast(
            `Analyse Hybride IA réussie (${aiPreview.workflow.nodes.length} étape(s) · ${Math.round(aiPreview.confidence * 100)}%).`,
            'success'
          );
          return;
        }
        if (forceAi) {
          addToast('Résolution IA indisponible — aperçu local conservé.', 'warning');
          return;
        }
      }

      if (localPreview.warnings.length > 0) {
        addToast(
          `Aperçu généré avec ${localPreview.warnings.length} avertissement(s).`,
          'warning'
        );
      } else {
        addToast(
          localPreview.sourceMode === 'local_learned'
            ? 'Aperçu résolu instantanément depuis la mémoire apprise.'
            : 'Aperçu du workflow généré.',
          'success'
        );
      }
    },
    [
      promptText,
      buildLocalPreviewForText,
      promptAutoAi,
      aiAvailable,
      runStage2AiResolution,
      addToast,
    ]
  );

  const renamePreviewWorkflow = useCallback((name: string) => {
    setPromptPreview((prev) =>
      prev ? { ...prev, workflow: { ...prev.workflow, name } } : prev
    );
  }, []);

  const applyGeneratedWorkflow = useCallback(
    async (mode: 'replace' | 'insert', options?: { saveAsTemplate?: boolean }) => {
      const trimmed = promptText.trim();
      if (!trimmed) {
        addToast('Saisissez une commande de workflow.', 'warning');
        return;
      }

      let preview: WorkflowPromptPreview | null =
        promptPreview && promptPreview.prompt === trimmed ? promptPreview : null;

      if (!preview) {
        const localPreview = buildLocalPreviewForText(trimmed);
        preview = localPreview;
        if (promptAutoAi && localPreview.needsAiFallback && aiAvailable !== false) {
          const aiPreview = await runStage2AiResolution(trimmed);
          if (aiPreview) preview = aiPreview;
        }
      } else if (
        preview.sourceMode !== 'hybrid_ai' &&
        promptAutoAi &&
        preview.needsAiFallback &&
        aiAvailable !== false
      ) {
        const aiPreview = await runStage2AiResolution(trimmed);
        if (aiPreview) preview = aiPreview;
      }

      if (!preview.workflow.name.trim()) {
        preview = {
          ...preview,
          workflow: { ...preview.workflow, name: 'Nouveau workflow' },
        };
      }
      setPromptPreview(preview);
      activeMatchedRuleIdsRef.current = preview.matchedRuleIds;

      if (preview.matchedRuleIds.length > 0) {
        persistPromptMappings(
          promptMappingRepository.recordRuleUsage(promptMappings, preview.matchedRuleIds, true)
        );
      }

      if (mode === 'replace') {
        onReplaceWorkflow(preview.workflow);
      } else {
        const merged = hybridPromptEngine.appendIntoExisting(
          getCurrentWorkflow(),
          preview.workflow
        );
        const insertedId =
          merged.nodes[merged.nodes.length - preview.workflow.nodes.length]?.id || null;
        onInsertWorkflow(merged, insertedId);
      }

      const saveAsTemplate = mode === 'replace' && Boolean(options?.saveAsTemplate);
      if (saveAsTemplate) {
        onSaveGeneratedWorkflow?.(preview.workflow);
      }

      if (autoDistill && preview.sourceMode === 'hybrid_ai' && preview.workflow.nodes.length > 0) {
        distillPreviewOrWorkflow(trimmed, preview.workflow, {
          keywords: preview.aiMetadata?.distillationKeywords || trimmed,
          source: 'distilled_ai',
          confidence: preview.confidence,
          silent: true,
        });
      }

      if (promptModeSimulation) onEnableDryRun();
      addToast(
        mode === 'replace'
          ? saveAsTemplate
            ? `Workflow « ${preview.workflow.name.trim()} » généré et enregistré dans vos modèles.`
            : preview.sourceMode === 'hybrid_ai'
              ? 'Workflow généré via IA et mémorisé pour la suite.'
              : 'Workflow généré depuis la commande.'
          : 'Workflow généré et inséré dans le graphe.',
        'success'
      );
    },
    [
      promptText,
      promptPreview,
      buildLocalPreviewForText,
      promptAutoAi,
      aiAvailable,
      runStage2AiResolution,
      persistPromptMappings,
      promptMappings,
      onReplaceWorkflow,
      getCurrentWorkflow,
      onInsertWorkflow,
      onSaveGeneratedWorkflow,
      autoDistill,
      distillPreviewOrWorkflow,
      promptModeSimulation,
      onEnableDryRun,
      addToast,
    ]
  );

  const toggleCollapsed = useCallback(() => {
    setPromptBarCollapsed((prev) => {
      const next = !prev;
      writeBoolPref('kjl_wf_prompt_bar_collapsed_v1', next);
      return next;
    });
  }, []);

  const toggleLivePreview = useCallback((checked: boolean) => {
    setLivePreviewEnabled(checked);
    writeBoolPref('kjl_wf_live_nlp_v1', checked);
  }, []);

  const toggleAutoAi = useCallback((checked: boolean) => {
    setPromptAutoAi(checked);
    writeBoolPref('kjl_wf_auto_ai_v1', checked);
  }, []);

  const toggleAutoDistill = useCallback((checked: boolean) => {
    setAutoDistill(checked);
    writeBoolPref('kjl_wf_auto_distill_v1', checked);
  }, []);

  const selectExample = useCallback(
    (ex: string) => {
      setPromptText(ex);
      setAiErrorMessage(null);
      setPromptPreview(buildLocalPreviewForText(ex));
    },
    [buildLocalPreviewForText]
  );

  const selectUnknownSegment = useCallback(
    (raw: string) => {
      setShowPromptMapping(true);
      setSelectedUnknownSegment(raw);
      addToast(
        `Segment non reconnu sélectionné: "${raw}". Choisis une action dans Mémoire & Mapping.`,
        'info'
      );
    },
    [addToast]
  );

  const assignUnknownSegment = useCallback(
    (segment: string, opt: PromptIntentOption) => {
      const next = [
        promptMappingRepository.createEmpty({
          keywords: segment,
          intent: opt.value,
          nodeType: opt.nodeType,
          configJson: opt.configJson || '',
          source: 'user_corrected',
          scope: 'segment',
        }),
        ...promptMappings,
      ];
      persistPromptMappings(next);
      addToast(`Règle apprise: "${segment}" → ${opt.label}`, 'success');
      setSelectedUnknownSegment(null);
      if (promptText.trim()) {
        setPromptPreview(
          hybridPromptEngine.buildLocalPreview({
            prompt: promptText.trim(),
            addValidationBeforeDestructive: promptAddValidation,
            currentWorkflow: getCurrentWorkflow(),
            customMappings: next.map((m) => ({ ...m, enabled: m.enabled !== false })),
            availableLayers: layerNames,
            availableBlocks: blockNames,
          })
        );
      }
    },
    [
      promptMappings,
      persistPromptMappings,
      addToast,
      promptText,
      promptAddValidation,
      getCurrentWorkflow,
      layerNames,
      blockNames,
    ]
  );

  const exportMappings = useCallback(
    (downloadFn: (filename: string, jsonText: string) => void) => {
      downloadFn(
        `kjl_workflow_mappings_${new Date().toISOString().slice(0, 10)}.json`,
        promptMappingRepository.exportJson(promptMappings)
      );
    },
    [promptMappings]
  );

  const importMappings = useCallback(
    (ev: React.ChangeEvent<HTMLInputElement>) => {
      const file = ev.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const res = promptMappingRepository.importJson(
            String(reader.result || ''),
            promptMappings
          );
          persistPromptMappings(res.mappings);
          addToast(
            `Import terminé : ${res.added} règle(s) ajoutée(s)${res.skipped ? `, ${res.skipped} ignorée(s)` : ''}.`,
            'success'
          );
        } catch (err: unknown) {
          addToast(
            `Import Mapping impossible : ${err instanceof Error ? err.message : String(err)}`,
            'error'
          );
        }
      };
      reader.readAsText(file);
      ev.target.value = '';
    },
    [promptMappings, persistPromptMappings, addToast]
  );

  const saveTrainedActionChain = useCallback(
    (rule: PromptMappingRule, loadToCanvas = false) => {
      const { mappings: nextMappings } = promptMappingRepository.upsertTrainingRules(
        promptMappings,
        [rule]
      );
      persistPromptMappings(nextMappings);
      const triggerPreview = rule.keywords.split('|')[0]?.trim() || rule.keywords;
      setPromptText(triggerPreview);
      setPromptPreview(
        hybridPromptEngine.buildLocalPreview({
          prompt: triggerPreview,
          addValidationBeforeDestructive: promptAddValidation,
          currentWorkflow: getCurrentWorkflow(),
          customMappings: nextMappings.map((m) => ({ ...m, enabled: m.enabled !== false })),
          availableLayers: layerNames,
          availableBlocks: blockNames,
        })
      );
      if (loadToCanvas && rule.steps && rule.steps.length > 0) {
        const builder = new WorkflowGraphBuilder();
        const built = builder.buildFromStepsList(triggerPreview, rule.steps, {
          workflowName: rule.description || triggerPreview,
          addValidationBeforeDestructive: promptAddValidation,
        });
        onReplaceWorkflow(built.workflow);
      }
      addToast(
        loadToCanvas
          ? `Chaîne AutoCAD entraînée et chargée sur le graphe (« ${triggerPreview} »).`
          : `Chaîne AutoCAD mémorisée dans le NLP (« ${triggerPreview} »).`,
        'success'
      );
    },
    [
      promptMappings,
      persistPromptMappings,
      promptAddValidation,
      getCurrentWorkflow,
      layerNames,
      blockNames,
      onReplaceWorkflow,
      addToast,
    ]
  );

  const installNativeTrainingPacks = useCallback(
    (packIds?: string[]) => {
      const specs = packIds
        ? NATIVE_CAD_TRAINING_PACKS.filter((p) => packIds.includes(p.id))
        : NATIVE_CAD_TRAINING_PACKS;
      if (specs.length === 0) return;
      const incoming = specs.map((spec) => buildRuleFromTrainingPack(spec));
      const { mappings: nextMappings, added, updated } =
        promptMappingRepository.upsertTrainingRules(promptMappings, incoming);
      persistPromptMappings(nextMappings);
      addToast(
        `Packs AutoCAD entraînés : ${added} ajoutée(s)${updated ? `, ${updated} mise(s) à jour` : ''}.`,
        'success'
      );
    },
    [promptMappings, persistPromptMappings, addToast]
  );

  const testRuleInPrompt = useCallback(
    (rule: PromptMappingRule) => {
      const trigger = rule.keywords.split(/[|;]/)[0]?.trim() || rule.keywords.trim();
      if (!trigger) return;
      setPromptText(trigger);
      setAiErrorMessage(null);
      setPromptPreview(buildLocalPreviewForText(trigger));
    },
    [buildLocalPreviewForText]
  );

  const loadRuleToCanvas = useCallback(
    (rule: PromptMappingRule) => {
      if (!rule.steps || rule.steps.length === 0) return;
      const trigger = rule.keywords.split(/[|;]/)[0]?.trim() || 'Chaîne apprise';
      const builder = new WorkflowGraphBuilder();
      const built = builder.buildFromStepsList(trigger, rule.steps, {
        workflowName: rule.description || trigger,
        addValidationBeforeDestructive: promptAddValidation,
      });
      onReplaceWorkflow(built.workflow);
      addToast(`Chaîne chargée sur le graphe (${built.workflow.nodes.length} étapes).`, 'success');
    },
    [promptAddValidation, onReplaceWorkflow, addToast]
  );

  return {
    promptBarCollapsed,
    promptText,
    setPromptText,
    promptPreview,
    setPromptPreview,
    promptAddValidation,
    setPromptAddValidation,
    promptModeSimulation,
    setPromptModeSimulation,
    livePreviewEnabled,
    toggleLivePreview,
    promptAutoAi,
    autoDistill,
    aiStatus: { available: aiAvailable, model: aiModel },
    isAiResolving,
    aiErrorMessage,
    setAiErrorMessage,
    showPromptMapping,
    setShowPromptMapping,
    selectedUnknownSegment,
    setSelectedUnknownSegment,
    promptMappings,
    persistPromptMappings,
    recordActiveRuleSuccess,
    distillPreviewOrWorkflow,
    saveTrainedActionChain,
    installNativeTrainingPacks,
    testRuleInPrompt,
    loadRuleToCanvas,
    previewPrompt,
    applyGeneratedWorkflow,
    renamePreviewWorkflow,
    toggleCollapsed,
    toggleAutoAi,
    toggleAutoDistill,
    selectExample,
    selectUnknownSegment,
    assignUnknownSegment,
    exportMappings,
    importMappings,
  };
}
