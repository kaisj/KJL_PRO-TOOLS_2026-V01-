import React, { useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowDown,
  ArrowUp,
  BookOpen,
  Check,
  Loader2,
  Play,
  Plus,
  Radio,
  Search,
  Sparkles,
  Terminal,
  Trash2,
} from 'lucide-react';
import { CADService } from '../../../../bridge';
import { NATIVE_CAD_TRAINING_PACKS, buildRuleFromTrainingPack } from '../prompt/nativeCadTrainingPack';
import { PROMPT_INTENT_OPTIONS } from '../prompt/promptIntentOptions';
import type {
  DistilledWorkflowStep,
  PromptIntentOption,
  PromptMappingRule,
} from '../prompt/promptMappingTypes';
import { defaultTextNormalizer } from '../prompt/TextNormalizer';
import { CAD_COMMAND_PRESETS } from '../workflowTemplates';
import type { WorkflowPromptPreview } from '../workflowPromptParser';

type MappingTab = 'rules' | 'cad_chains' | 'diagnostic';
type RuleFilter = 'all' | 'cad_action_chain' | 'workflow' | 'segment';

interface ChainStepDraft {
  id: string;
  label: string;
  presetId: string;
  command: string;
  argsText: string;
  selectionMode: 'pickfirst' | 'none';
  outputCaptureMode: 'created' | 'modified' | 'merged' | 'upstream';
}

interface WorkflowMappingPanelProps {
  promptText: string;
  promptPreview: WorkflowPromptPreview | null;
  promptMappings: PromptMappingRule[];
  selectedUnknownSegment: string | null;
  onClearSelectedUnknown: () => void;
  onAssignUnknownSegment: (segment: string, option: PromptIntentOption) => void;
  onSaveCurrentAsMacro: () => void;
  onSaveTrainedActionChain: (rule: PromptMappingRule, loadToCanvas?: boolean) => void;
  onInstallNativePacks: (packIds?: string[]) => void;
  onTestRuleInPrompt: (rule: PromptMappingRule) => void;
  onLoadRuleToCanvas: (rule: PromptMappingRule) => void;
  onAddEmptyRule: () => void;
  onUpdateRule: (index: number, nextRule: PromptMappingRule) => void;
  onDeleteRule: (ruleId: string) => void;
  onExportMappings: () => void;
  onImportMappings: (ev: React.ChangeEvent<HTMLInputElement>) => void;
}

export const WorkflowMappingPanel: React.FC<WorkflowMappingPanelProps> = ({
  promptText,
  promptPreview,
  promptMappings,
  selectedUnknownSegment,
  onClearSelectedUnknown,
  onAssignUnknownSegment,
  onSaveCurrentAsMacro,
  onSaveTrainedActionChain,
  onInstallNativePacks,
  onTestRuleInPrompt,
  onLoadRuleToCanvas,
  onAddEmptyRule,
  onUpdateRule,
  onDeleteRule,
  onExportMappings,
  onImportMappings,
}) => {
  const mappingFileInputRef = useRef<HTMLInputElement>(null);
  const [activeTab, setActiveTab] = useState<MappingTab>(() =>
    selectedUnknownSegment ? 'rules' : 'rules'
  );
  const [ruleSearch, setRuleSearch] = useState('');
  const [ruleFilter, setRuleFilter] = useState<RuleFilter>('all');

  // Native AutoCAD Action Chain Trainer state
  const [chainTriggers, setChainTriggers] = useState('');
  const [chainDescription, setChainDescription] = useState('');
  const [chainSteps, setChainSteps] = useState<ChainStepDraft[]>([]);
  const [presetSearch, setPresetSearch] = useState('');
  const [selectedPresetId, setSelectedPresetId] = useState<string>(
    CAD_COMMAND_PRESETS[0]?.id || 'purge_regapps'
  );
  const [customCmd, setCustomCmd] = useState('');
  const [customArgs, setCustomArgs] = useState('');
  const [isListeningCad, setIsListeningCad] = useState(false);
  const [cadListenNote, setCadListenNote] = useState<string | null>(null);
  const [recentCadCommands, setRecentCadCommands] = useState<
    Array<{ command: string; layer?: string }>
  >([]);

  const filteredPresets = useMemo(() => {
    const q = presetSearch.trim().toLowerCase();
    if (!q) return CAD_COMMAND_PRESETS;
    return CAD_COMMAND_PRESETS.filter((p) =>
      [p.label, p.command, p.category || '', p.description, ...(p.aliases || [])]
        .join(' ')
        .toLowerCase()
        .includes(q)
    );
  }, [presetSearch]);

  const installedPackIds = useMemo(() => {
    const set = new Set<string>();
    for (const r of promptMappings) {
      if (r.id.startsWith('pack_')) set.add(r.id.slice(5));
    }
    return set;
  }, [promptMappings]);

  const filteredRules = useMemo(() => {
    const q = ruleSearch.trim().toLowerCase();
    return promptMappings
      .map((rule, idx) => ({ rule, idx }))
      .filter(({ rule }) => {
        if (ruleFilter === 'cad_action_chain' && rule.source !== 'cad_action_chain') return false;
        if (ruleFilter === 'workflow' && rule.scope !== 'workflow') return false;
        if (ruleFilter === 'segment' && rule.scope === 'workflow') return false;
        if (!q) return true;
        return [
          rule.keywords,
          rule.description || '',
          rule.intent,
          rule.source || '',
          ...(rule.steps || []).map((s) => `${s.label || ''} ${s.nodeType}`),
        ]
          .join(' ')
          .toLowerCase()
          .includes(q);
      });
  }, [promptMappings, ruleSearch, ruleFilter]);

  const diagnostic = useMemo(() => {
    const raw = promptText.trim();
    if (!raw) return null;
    const normalized = defaultTextNormalizer.normalize(raw);
    const segments = defaultTextNormalizer.mergeSegments(defaultTextNormalizer.splitPrompt(raw));
    const tokens = defaultTextNormalizer.tokenizeWords(raw);
    const stemmed = tokens.map((t) => `${t}→${defaultTextNormalizer.stemFrenchToken(t)}`);
    return { raw, normalized, segments, stemmed };
  }, [promptText]);

  const addPresetStep = (presetId: string) => {
    const preset = CAD_COMMAND_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setChainSteps((prev) => [
      ...prev,
      {
        id: `cs_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        label: preset.label,
        presetId: preset.id,
        command: preset.command,
        argsText: preset.argsText,
        selectionMode: preset.selectionMode,
        outputCaptureMode: preset.outputCaptureMode,
      },
    ]);
  };

  const addCustomStep = () => {
    const cmd = customCmd.trim();
    if (!cmd) return;
    setChainSteps((prev) => [
      ...prev,
      {
        id: `cs_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        label: `Commande ${cmd.replace(/^_+\.?/, '')}`,
        presetId: 'custom',
        command: cmd,
        argsText: customArgs,
        selectionMode: 'pickfirst',
        outputCaptureMode: 'merged',
      },
    ]);
    setCustomCmd('');
    setCustomArgs('');
  };

  const moveStep = (index: number, delta: -1 | 1) => {
    setChainSteps((prev) => {
      const target = index + delta;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      const [item] = next.splice(index, 1);
      next.splice(target, 0, item);
      return next;
    });
  };

  const handleListenCad = async () => {
    setIsListeningCad(true);
    setCadListenNote(null);
    try {
      const res = await CADService.getRecentCommands();
      const list = Array.isArray(res?.commands) ? res.commands : [];
      setRecentCadCommands(list);
      if (list.length === 0) {
        setCadListenNote('Aucune commande récente enregistrée dans AutoCAD.');
      } else {
        setCadListenNote(`${list.length} commande(s) détectée(s). Cliquez pour ajouter à la chaîne.`);
      }
    } catch {
      setCadListenNote('Bridge AutoCAD non connecté — utilisez le catalogue de commandes ci-dessous.');
    } finally {
      setIsListeningCad(false);
    }
  };

  const handleCommitChain = (loadToCanvas: boolean) => {
    const triggers = chainTriggers.trim();
    if (!triggers || chainSteps.length === 0) return;
    const steps: DistilledWorkflowStep[] = chainSteps.map((st) => ({
      nodeType: 'action_cad_command',
      label: st.label,
      config: {
        presetId: st.presetId,
        command: st.command,
        argsText: st.argsText,
        selectionMode: st.selectionMode,
        suppressDialogs: true,
        bringToFront: false,
        outputCaptureMode: st.outputCaptureMode,
        maxCaptured: 1000,
      },
    }));
    const now = new Date().toISOString();
    const rule: PromptMappingRule = {
      id: `chain_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      keywords: triggers,
      description:
        chainDescription.trim() ||
        chainSteps.map((s) => s.command.replace(/^_+\.?/, '')).join(' → '),
      normalizedPrompt: triggers.split(/[|;]/)[0]?.trim() || triggers,
      intent: 'macro_pipeline',
      nodeType: 'macro_pipeline',
      configJson: '',
      enabled: true,
      scope: 'workflow',
      source: 'cad_action_chain',
      steps,
      confidence: 0.96,
      usageCount: 0,
      successCount: 0,
      createdAt: now,
    };
    onSaveTrainedActionChain(rule, loadToCanvas);
    setChainTriggers('');
    setChainDescription('');
    setChainSteps([]);
  };

  return (
    <div className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-white/95 dark:bg-slate-950/80 p-3 space-y-3 shadow-sm">
      {/* Header + Tabs */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-900 p-0.5 rounded-lg border border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={() => setActiveTab('rules')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[10.5px] font-medium transition-colors ${
              activeTab === 'rules'
                ? 'bg-white dark:bg-slate-800 text-emerald-700 dark:text-emerald-300 shadow-sm'
                : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <BookOpen size={12} />
            Mémoire & Règles ({promptMappings.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('cad_chains')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[10.5px] font-medium transition-colors ${
              activeTab === 'cad_chains'
                ? 'bg-white dark:bg-slate-800 text-sky-700 dark:text-sky-300 shadow-sm'
                : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <Terminal size={12} />
            Chaînes Natives AutoCAD
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('diagnostic')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[10.5px] font-medium transition-colors ${
              activeTab === 'diagnostic'
                ? 'bg-white dark:bg-slate-800 text-amber-700 dark:text-amber-300 shadow-sm'
                : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <Activity size={12} />
            Diagnostic NLP
          </button>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            onClick={onSaveCurrentAsMacro}
            title="Enregistre le graphe actuel comme macro apprise associée au texte ci-dessus"
            className="px-2 py-1 rounded-md border border-sky-300 dark:border-sky-800 text-[10px] font-medium text-sky-700 dark:text-sky-300 hover:bg-sky-50 dark:hover:bg-sky-950/40"
          >
            + Mémoriser graphe
          </button>
          <button
            type="button"
            onClick={onAddEmptyRule}
            className="px-2 py-1 rounded-md border border-emerald-300 dark:border-emerald-800 text-[10px] font-medium text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/40"
          >
            + Règle simple
          </button>
          <button
            type="button"
            onClick={onExportMappings}
            className="px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-[10px] text-slate-600 dark:text-slate-300 hover:border-emerald-500"
            title="Exporter les règles apprises en JSON"
          >
            Exporter JSON
          </button>
          <button
            type="button"
            onClick={() => mappingFileInputRef.current?.click()}
            className="px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-[10px] text-slate-600 dark:text-slate-300 hover:border-emerald-500"
            title="Importer des règles depuis un fichier JSON"
          >
            Importer JSON
          </button>
          <input
            ref={mappingFileInputRef}
            type="file"
            accept=".json"
            onChange={onImportMappings}
            className="hidden"
          />
        </div>
      </div>

      {/* Quick Assign Unknown Segment Banner (always visible when an unknown chip was clicked) */}
      {selectedUnknownSegment && (
        <div className="rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50/70 dark:bg-rose-950/30 p-2 space-y-2">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <p className="text-[10.5px] text-rose-800 dark:text-rose-200">
              Apprendre le segment :{' '}
              <span className="font-semibold">« {selectedUnknownSegment} »</span>
            </p>
            <button
              type="button"
              onClick={onClearSelectedUnknown}
              className="text-[10px] text-rose-500 hover:underline"
            >
              Annuler
            </button>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <select
              value=""
              onChange={(e) => {
                if (!selectedUnknownSegment || !e.target.value) return;
                const opt = PROMPT_INTENT_OPTIONS.find((o) => o.value === e.target.value);
                if (!opt) return;
                onAssignUnknownSegment(selectedUnknownSegment, opt);
              }}
              className="bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-800 rounded px-2 py-1 text-[10px] min-w-[260px]"
            >
              <option value="">Assigner → (choisir une action)</option>
              {PROMPT_INTENT_OPTIONS.filter((o) => o.value !== 'macro_pipeline').map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => {
                setChainTriggers(selectedUnknownSegment);
                setActiveTab('cad_chains');
              }}
              className="px-2 py-1 rounded border border-sky-300 dark:border-sky-800 bg-white dark:bg-slate-900 text-[10px] text-sky-700 dark:text-sky-300 hover:border-sky-500"
            >
              Ou associer à une chaîne AutoCAD →
            </button>
          </div>
        </div>
      )}

      {/* TAB 1: RULES & MEMORY */}
      {activeTab === 'rules' && (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="relative flex-1 min-w-[200px]">
              <Search size={12} className="absolute left-2 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                value={ruleSearch}
                onChange={(e) => setRuleSearch(e.target.value)}
                placeholder="Rechercher une règle, un déclencheur ou une commande…"
                className="w-full pl-6 pr-2 py-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded text-[10px]"
              />
            </div>
            <div className="flex items-center gap-1 flex-wrap">
              {(
                [
                  { id: 'all', label: 'Toutes' },
                  { id: 'cad_action_chain', label: 'Chaînes AutoCAD' },
                  { id: 'workflow', label: 'Macros' },
                  { id: 'segment', label: 'Segments' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setRuleFilter(f.id)}
                  className={`px-2 py-0.5 rounded text-[10px] border transition-colors ${
                    ruleFilter === f.id
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-slate-50 dark:bg-slate-900 text-slate-500 border-slate-200 dark:border-slate-700 hover:border-emerald-400'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
            {filteredRules.length === 0 && (
              <div className="text-[10.5px] text-slate-400 flex items-center justify-between gap-2 flex-wrap py-2">
                <span>
                  {promptMappings.length === 0
                    ? 'Aucune règle apprise pour le moment. Chargez les packs de chaînes AutoCAD natives ou entraînez votre première macro.'
                    : 'Aucune règle ne correspond à ce filtre.'}
                </span>
                {promptMappings.length === 0 && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('cad_chains')}
                    className="px-2.5 py-1 rounded-md bg-sky-600 hover:bg-sky-700 text-white text-[10px] font-medium"
                  >
                    Ouvrir les packs AutoCAD →
                  </button>
                )}
              </div>
            )}
            {filteredRules.map(({ rule: m, idx }) => {
              const isMacro = m.scope === 'workflow' && Array.isArray(m.steps) && m.steps.length > 0;
              const sourceLabel =
                m.source === 'cad_action_chain'
                  ? 'Chaîne CAD'
                  : m.source === 'distilled_ai'
                    ? 'Distillé IA'
                    : m.source === 'workflow_macro'
                      ? 'Macro'
                      : m.source === 'user_corrected'
                        ? 'Corrigé'
                        : 'Manuel';
              return (
                <div
                  key={m.id}
                  className="grid grid-cols-12 gap-1.5 items-center py-1 px-1.5 rounded-lg border border-slate-100 dark:border-slate-800/80 bg-slate-50/40 dark:bg-slate-900/30"
                >
                  <input
                    value={m.keywords}
                    onChange={(e) => onUpdateRule(idx, { ...m, keywords: e.target.value })}
                    placeholder="mots-clés séparés par |"
                    title="Séparez plusieurs variantes par | (ex: livrer plan | pack livraison)"
                    className="col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded px-2 py-1 text-[10px]"
                  />
                  {isMacro ? (
                    <div
                      className={`col-span-4 px-2 py-1 rounded border text-[10px] truncate ${
                        m.source === 'cad_action_chain'
                          ? 'border-sky-200 dark:border-sky-900 bg-sky-50/60 dark:bg-sky-950/30 text-sky-700 dark:text-sky-300'
                          : 'border-emerald-200 dark:border-emerald-900 bg-emerald-50/60 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300'
                      }`}
                      title={m.steps!.map((s) => s.label || s.nodeType).join(' → ')}
                    >
                      <strong>{sourceLabel}</strong> · {m.steps!.length} ét. (
                      {m.steps!.map((s) => s.label || s.nodeType).join(' → ')})
                    </div>
                  ) : (
                    <>
                      <select
                        value={m.intent}
                        onChange={(e) => {
                          const opt = PROMPT_INTENT_OPTIONS.find((o) => o.value === e.target.value);
                          if (!opt) return;
                          onUpdateRule(idx, {
                            ...m,
                            intent: opt.value,
                            nodeType: opt.nodeType || m.nodeType,
                            configJson: m.configJson || opt.configJson || '',
                          });
                        }}
                        className="col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded px-1.5 py-1 text-[10px]"
                      >
                        {PROMPT_INTENT_OPTIONS.filter((o) => o.value !== 'macro_pipeline').map(
                          (opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          )
                        )}
                      </select>
                      <input
                        value={m.configJson || ''}
                        onChange={(e) => onUpdateRule(idx, { ...m, configJson: e.target.value })}
                        placeholder="JSON"
                        className="col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded px-1.5 py-1 text-[10px] font-mono"
                      />
                    </>
                  )}
                  <div className="col-span-2 flex items-center justify-end gap-1">
                    <button
                      type="button"
                      onClick={() => onTestRuleInPrompt(m)}
                      title="Tester cette règle dans la barre NLP"
                      className="p-1 rounded border border-slate-200 dark:border-slate-700 hover:border-emerald-500 text-slate-500 hover:text-emerald-600"
                    >
                      <Play size={10} />
                    </button>
                    {isMacro && (
                      <button
                        type="button"
                        onClick={() => onLoadRuleToCanvas(m)}
                        title="Charger cette chaîne sur le graphe"
                        className="px-1.5 py-0.5 rounded border border-sky-200 dark:border-sky-800 hover:bg-sky-50 dark:hover:bg-sky-950/40 text-[9.5px] text-sky-700 dark:text-sky-300"
                      >
                        Graphe
                      </button>
                    )}
                    <span
                      className="text-[9.5px] font-mono text-slate-400 tabular-nums"
                      title={`Succès: ${m.successCount || 0} / Utilisations: ${m.usageCount || 0}`}
                    >
                      ×{m.usageCount || 0}
                    </span>
                  </div>
                  <label className="col-span-1 text-[9.5px] inline-flex items-center justify-center gap-0.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={m.enabled !== false}
                      onChange={(e) => onUpdateRule(idx, { ...m, enabled: e.target.checked })}
                    />
                    On
                  </label>
                  <button
                    type="button"
                    onClick={() => onDeleteRule(m.id)}
                    className="col-span-1 flex justify-end text-rose-500 hover:text-rose-600"
                    title="Supprimer cette règle"
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 2: NATIVE AUTOCAD ACTION CHAIN TRAINER */}
      {activeTab === 'cad_chains' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
          {/* Left: Interactive Action Chain Builder */}
          <div className="lg:col-span-7 rounded-lg border border-sky-200 dark:border-sky-900 bg-sky-50/30 dark:bg-sky-950/20 p-2.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div>
                <p className="text-[11px] font-semibold text-slate-800 dark:text-slate-100">
                  Entraîneur de chaînes natives AutoCAD
                </p>
                <p className="text-[10px] text-slate-500">
                  Assemblez des commandes AutoCAD (ou capturez celles d’AutoCAD) puis associez-les à vos phrases déclencheuses.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleListenCad()}
                disabled={isListeningCad}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-emerald-500 text-[10px] font-medium text-slate-700 dark:text-slate-200 disabled:opacity-50"
              >
                {isListeningCad ? (
                  <Loader2 size={11} className="animate-spin" />
                ) : (
                  <Radio size={11} className="text-emerald-500" />
                )}
                Capturer d’AutoCAD
              </button>
            </div>

            {cadListenNote && (
              <p className="text-[10px] text-slate-500 dark:text-slate-400">{cadListenNote}</p>
            )}
            {recentCadCommands.length > 0 && (
              <div className="flex flex-wrap gap-1 max-h-16 overflow-y-auto p-1.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                {recentCadCommands.slice(0, 12).map((rc, i) => (
                  <button
                    key={`${rc.command}-${i}`}
                    type="button"
                    onClick={() =>
                      setChainSteps((prev) => [
                        ...prev,
                        {
                          id: `cs_rec_${Date.now()}_${i}`,
                          label: `AutoCAD: ${rc.command}`,
                          presetId: 'custom',
                          command: rc.command,
                          argsText: '',
                          selectionMode: 'pickfirst',
                          outputCaptureMode: 'merged',
                        },
                      ])
                    }
                    className="px-1.5 py-0.5 rounded border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 text-[10px] font-mono text-emerald-700 dark:text-emerald-300 hover:border-emerald-500"
                    title="Ajouter cette commande capturée à la chaîne"
                  >
                    + {rc.command}
                  </button>
                ))}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                value={chainTriggers}
                onChange={(e) => setChainTriggers(e.target.value)}
                placeholder="Déclencheurs (ex: finir plan | clean dwg | livrer)"
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded px-2 py-1 text-[10.5px]"
              />
              <input
                value={chainDescription}
                onChange={(e) => setChainDescription(e.target.value)}
                placeholder="Description courte (optionnel)"
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded px-2 py-1 text-[10.5px]"
              />
            </div>

            {/* Add Preset Command */}
            <div className="flex items-center gap-1.5 flex-wrap">
              <input
                value={presetSearch}
                onChange={(e) => setPresetSearch(e.target.value)}
                placeholder="Filtrer commande…"
                className="w-32 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded px-2 py-1 text-[10px]"
              />
              <select
                value={selectedPresetId}
                onChange={(e) => setSelectedPresetId(e.target.value)}
                className="flex-1 min-w-[180px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded px-2 py-1 text-[10px]"
              >
                {filteredPresets.map((p) => (
                  <option key={p.id} value={p.id}>
                    [{p.category || 'CAD'}] {p.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => addPresetStep(selectedPresetId)}
                className="px-2 py-1 rounded bg-sky-600 hover:bg-sky-700 text-white text-[10px] font-medium inline-flex items-center gap-1"
              >
                <Plus size={11} /> Étape
              </button>
            </div>

            {/* Add Custom Command */}
            <div className="flex items-center gap-1.5 flex-wrap">
              <input
                value={customCmd}
                onChange={(e) => setCustomCmd(e.target.value)}
                placeholder="Cmd perso (ex: _.-LAYER)"
                className="w-36 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded px-2 py-1 text-[10px] font-mono"
              />
              <input
                value={customArgs}
                onChange={(e) => setCustomArgs(e.target.value)}
                placeholder="Args optionnels (séparer lignes ou {{layer}})"
                className="flex-1 min-w-[150px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded px-2 py-1 text-[10px] font-mono"
              />
              <button
                type="button"
                onClick={addCustomStep}
                disabled={!customCmd.trim()}
                className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-sky-500 text-[10px] disabled:opacity-40"
              >
                + Perso
              </button>
            </div>

            {/* Current Chain Steps */}
            <div className="space-y-1 max-h-32 overflow-y-auto">
              {chainSteps.length === 0 ? (
                <p className="text-[10px] text-slate-400 italic">
                  Ajoutez 1 à N commandes AutoCAD ci-dessus pour composer la chaîne.
                </p>
              ) : (
                chainSteps.map((st, idx) => (
                  <div
                    key={st.id}
                    className="flex items-center gap-1.5 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[10px]"
                  >
                    <span className="font-mono text-slate-400 w-4">{idx + 1}.</span>
                    <span className="font-mono font-semibold text-sky-700 dark:text-sky-300">
                      {st.command}
                    </span>
                    <span className="text-slate-500 truncate flex-1">{st.label}</span>
                    <button
                      type="button"
                      onClick={() => moveStep(idx, -1)}
                      disabled={idx === 0}
                      className="p-0.5 text-slate-400 hover:text-slate-700 disabled:opacity-30"
                    >
                      <ArrowUp size={11} />
                    </button>
                    <button
                      type="button"
                      onClick={() => moveStep(idx, 1)}
                      disabled={idx === chainSteps.length - 1}
                      className="p-0.5 text-slate-400 hover:text-slate-700 disabled:opacity-30"
                    >
                      <ArrowDown size={11} />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setChainSteps((prev) => prev.filter((item) => item.id !== st.id))
                      }
                      className="p-0.5 text-rose-500 hover:text-rose-600"
                    >
                      <Trash2 size={11} />
                    </button>
                  </div>
                ))
              )}
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => handleCommitChain(false)}
                disabled={!chainTriggers.trim() || chainSteps.length === 0}
                className="px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-[10.5px] font-semibold inline-flex items-center gap-1 disabled:opacity-40"
              >
                <Sparkles size={11} /> Entraîner le NLP
              </button>
              <button
                type="button"
                onClick={() => handleCommitChain(true)}
                disabled={!chainTriggers.trim() || chainSteps.length === 0}
                className="px-2.5 py-1 rounded-md border border-sky-300 dark:border-sky-800 bg-white dark:bg-slate-900 text-sky-700 dark:text-sky-300 text-[10.5px] font-medium hover:bg-sky-50 dark:hover:bg-sky-950/40 disabled:opacity-40"
              >
                Entraîner & charger graphe
              </button>
            </div>
          </div>

          {/* Right: Curated Native AutoCAD Training Packs */}
          <div className="lg:col-span-5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40 p-2.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] font-semibold text-slate-800 dark:text-slate-100">
                Packs natifs AutoCAD ({NATIVE_CAD_TRAINING_PACKS.length})
              </p>
              <button
                type="button"
                onClick={() => onInstallNativePacks()}
                className="px-2 py-0.5 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-medium"
              >
                Tout entraîner
              </button>
            </div>
            <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
              {NATIVE_CAD_TRAINING_PACKS.map((pack) => {
                const isInstalled = installedPackIds.has(pack.id);
                return (
                  <div
                    key={pack.id}
                    className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 space-y-1"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-[10.5px] font-semibold text-slate-800 dark:text-slate-100 truncate">
                          {pack.title}
                        </p>
                        <p className="text-[9.5px] text-slate-500">{pack.description}</p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => onInstallNativePacks([pack.id])}
                          className={`px-2 py-0.5 rounded text-[9.5px] font-medium inline-flex items-center gap-1 border ${
                            isInstalled
                              ? 'border-emerald-300 text-emerald-700 dark:border-emerald-800 dark:text-emerald-300 bg-emerald-50/70 dark:bg-emerald-950/30'
                              : 'border-sky-300 text-sky-700 dark:border-sky-800 dark:text-sky-300 hover:bg-sky-50 dark:hover:bg-sky-950/30'
                          }`}
                        >
                          {isInstalled ? <Check size={10} /> : <Plus size={10} />}
                          {isInstalled ? 'Actif' : 'Apprendre'}
                        </button>
                        <button
                          type="button"
                          onClick={() => onLoadRuleToCanvas(buildRuleFromTrainingPack(pack))}
                          title="Charger directement sur le graphe"
                          className="p-1 rounded border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-emerald-600"
                        >
                          <Play size={10} />
                        </button>
                      </div>
                    </div>
                    <p className="text-[9.5px] font-mono text-slate-400 truncate">
                      « {pack.keywords.split('|')[0]?.trim()} »
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: NLP DIAGNOSTIC */}
      {activeTab === 'diagnostic' && (
        <div className="rounded-lg border border-amber-200 dark:border-amber-900/70 bg-amber-50/30 dark:bg-amber-950/15 p-2.5 space-y-2 text-[10.5px]">
          {!diagnostic ? (
            <p className="text-slate-500">
              Saisissez une phrase dans la barre de commande ci-dessus pour inspecter la normalisation, le découpage en clauses, les racines de mots (stemming) et la résolution NLP en direct.
            </p>
          ) : (
            <>
              <div>
                <span className="font-semibold text-slate-700 dark:text-slate-200">
                  Texte normalisé :
                </span>{' '}
                <code className="font-mono text-emerald-700 dark:text-emerald-300">
                  {diagnostic.normalized}
                </code>
              </div>
              <div>
                <span className="font-semibold text-slate-700 dark:text-slate-200">
                  Segments détectés ({diagnostic.segments.length}) :
                </span>
                <div className="flex flex-wrap gap-1 mt-1">
                  {diagnostic.segments.map((seg, i) => (
                    <span
                      key={`${seg}-${i}`}
                      className="px-2 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-[10px]"
                    >
                      {i + 1}. {seg}
                    </span>
                  ))}
                </div>
              </div>
              <div>
                <span className="font-semibold text-slate-700 dark:text-slate-200">
                  Racines lexicales :
                </span>
                <p className="font-mono text-[10px] text-slate-500 mt-0.5 break-words">
                  {diagnostic.stemmed.join(' · ')}
                </p>
              </div>
              {promptPreview && (
                <div className="pt-1 border-t border-amber-200/70 dark:border-amber-900/50 flex flex-wrap gap-3 text-[10px]">
                  <span>
                    Mode : <strong>{promptPreview.sourceMode}</strong>
                  </span>
                  <span>
                    Confiance : <strong>{Math.round(promptPreview.confidence * 100)}%</strong>
                  </span>
                  <span>
                    Nœuds : <strong>{promptPreview.workflow.nodes.length}</strong>
                  </span>
                  <span>
                    Fallback IA recommandé :{' '}
                    <strong>{promptPreview.needsAiFallback ? 'Oui' : 'Non'}</strong>
                  </span>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
};
