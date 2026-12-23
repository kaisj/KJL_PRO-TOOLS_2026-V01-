import React, { useMemo, useRef, useState } from 'react';
import {
  Brain,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  CornerDownLeft,
  Loader2,
  Save,
  Sparkles,
  Terminal,
  Wand2,
} from 'lucide-react';
import type { SelectableBlockItem } from '../../BlockNameSelector';
import type { SelectableLayerItem } from '../../LayerComboSelector';
import { compileSearchNodeToNativeChain } from '../prompt/CadNativeChainCompiler';
import type { PromptIntentOption, PromptMappingRule } from '../prompt/promptMappingTypes';
import type { WorkflowPromptPreview } from '../workflowPromptParser';
import { CAD_COMMAND_PRESETS } from '../workflowTemplates';
import { WorkflowMappingPanel } from './WorkflowMappingPanel';

const PROMPT_EXAMPLES: Array<{ label: string; prompt: string }> = [
  {
    label: 'Chercher & Coloriser',
    prompt: 'chercher bloc "pt " et coloriser en rouge',
  },
  {
    label: 'Chercher & Encadrer',
    prompt: 'chercher bloc "*door*" et encadrer les',
  },
  {
    label: '_QSELECT + _COLOR',
    prompt: 'chercher bloc "*door*" avec _QSELECT et _COLOR rouge',
  },
  {
    label: 'LISP Cotations',
    prompt: 'chercher cotations en LISP et coloriser en vert',
  },
  {
    label: 'Coords Blocs → Excel',
    prompt: 'exporter les coordonnées des blocs "PT*" vers excel',
  },
  {
    label: 'Reconstruction 2D',
    prompt: 'sélection courante, aplatir en 2d, joindre polylignes, overkill puis zoom étendu',
  },
  {
    label: 'Livraison DWG',
    prompt: 'audit, purge regapps, hachures arrière, textes devant, regenerer puis enregistrer dwg',
  },
  {
    label: 'Calepinage + Renum.',
    prompt: 'requête polylignes, calepiner tous les 5m bloc "PT", renuméroter attributs préfixe "P-"',
  },
  {
    label: 'Conditionnel (si/sinon)',
    prompt: 'scanner les blocs, si > 0 alors surbrillance sinon bilan',
  },
  {
    label: 'BURST + Purge',
    prompt: 'requête blocs, validation, eclater blocs burst, purge blocs inutilisés',
  },
];

const QUICK_COLOR_SUGGESTIONS = [
  'vert',
  'rouge',
  'bleu',
  'jaune',
  'orange',
  'cyan',
  'magenta',
  'blanc',
];

interface AutocompleteContext {
  kind: 'layer' | 'block' | 'color' | 'command';
  query: string;
  replaceStart: number;
  replaceEnd: number;
  items: Array<{ value: string; meta?: string }>;
}

interface WorkflowPromptBarProps {
  promptText: string;
  promptBarCollapsed: boolean;
  promptAddValidation: boolean;
  promptModeSimulation: boolean;
  livePreviewEnabled: boolean;
  promptAutoAi: boolean;
  autoDistill: boolean;
  aiStatus: { available: boolean | null; model?: string };
  isAiResolving: boolean;
  aiErrorMessage: string | null;
  promptPreview: WorkflowPromptPreview | null;
  showPromptMapping: boolean;
  promptMappings: PromptMappingRule[];
  selectedUnknownSegment: string | null;
  drawingLayers?: SelectableLayerItem[];
  drawingBlocks?: SelectableBlockItem[];
  onChangePromptText: (text: string) => void;
  onToggleCollapsed: () => void;
  onChangeAddValidation: (checked: boolean) => void;
  onChangeModeSimulation: (checked: boolean) => void;
  onToggleLivePreview: (checked: boolean) => void;
  onToggleAutoAi: (checked: boolean) => void;
  onToggleAutoDistill: (checked: boolean) => void;
  onPreviewPrompt: (forceAi: boolean) => void;
  onApplyPrompt: (mode: 'replace' | 'insert', options?: { saveAsTemplate?: boolean }) => void;
  onRenamePreviewWorkflow: (name: string) => void;
  onSelectExample: (example: string) => void;
  onToggleShowMapping: () => void;
  onDismissAiError: () => void;
  onDismissPreview: () => void;
  onDistillPreview: (preview: WorkflowPromptPreview) => void;
  onSelectNodeId: (nodeId: string) => void;
  onSelectUnknownSegment: (segment: string) => void;
  onClearUnknownSegment: () => void;
  onAssignUnknownSegment: (segment: string, opt: PromptIntentOption) => void;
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

export const WorkflowPromptBar: React.FC<WorkflowPromptBarProps> = ({
  promptText,
  promptBarCollapsed,
  promptAddValidation,
  promptModeSimulation,
  livePreviewEnabled,
  promptAutoAi,
  autoDistill,
  aiStatus,
  isAiResolving,
  aiErrorMessage,
  promptPreview,
  showPromptMapping,
  promptMappings,
  selectedUnknownSegment,
  drawingLayers = [],
  drawingBlocks = [],
  onChangePromptText,
  onToggleCollapsed,
  onChangeAddValidation,
  onChangeModeSimulation,
  onToggleLivePreview,
  onToggleAutoAi,
  onToggleAutoDistill,
  onPreviewPrompt,
  onApplyPrompt,
  onRenamePreviewWorkflow,
  onSelectExample,
  onToggleShowMapping,
  onDismissAiError,
  onDismissPreview,
  onDistillPreview,
  onSelectNodeId,
  onSelectUnknownSegment,
  onClearUnknownSegment,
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
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [cursorPos, setCursorPos] = useState(0);
  const [activeSuggestionIdx, setActiveSuggestionIdx] = useState(0);
  const [isInputFocused, setIsInputFocused] = useState(false);
  const [copiedLisp, setCopiedLisp] = useState(false);

  const previewNativeChain = useMemo(() => {
    if (!promptPreview) return null;
    const searchNode = promptPreview.workflow.nodes.find((n) => n.type === 'source_search_cad');
    if (!searchNode) return null;
    const downstreamNodes = promptPreview.workflow.nodes.filter((n) => n.id !== searchNode.id);
    return compileSearchNodeToNativeChain(searchNode.config || {}, { downstreamNodes });
  }, [promptPreview]);

  const handleCopyPreviewLisp = async () => {
    if (!previewNativeChain) return;
    try {
      await navigator.clipboard?.writeText(previewNativeChain.lispScript);
      setCopiedLisp(true);
      window.setTimeout(() => setCopiedLisp(false), 1600);
    } catch {
      // Clipboard may be restricted
    }
  };

  const autocomplete = useMemo<AutocompleteContext | null>(() => {
    if (!isInputFocused) return null;
    const beforeCursor = promptText.slice(0, cursorPos);

    const layerMatch = beforeCursor.match(
      /(?:^|\s)(?:calque|layer)\s+"?([A-Za-z0-9_*?.-]*)$/i
    );
    if (layerMatch && drawingLayers.length > 0) {
      const q = layerMatch[1].toLowerCase();
      const items = drawingLayers
        .filter((l) => !q || l.name.toLowerCase().includes(q))
        .slice(0, 7)
        .map((l) => ({ value: l.name, meta: 'Calque' }));
      if (items.length > 0) {
        return {
          kind: 'layer',
          query: layerMatch[1],
          replaceStart: cursorPos - layerMatch[1].length,
          replaceEnd: cursorPos,
          items,
        };
      }
    }

    const blockMatch = beforeCursor.match(
      /(?:^|\s)(?:blocs?|blocks?|@)\s*"?([A-Za-z0-9_*?.-]*)$/i
    );
    if (blockMatch && drawingBlocks.length > 0) {
      const q = blockMatch[1].toLowerCase();
      const items = drawingBlocks
        .filter((b) => !q || b.name.toLowerCase().includes(q))
        .slice(0, 7)
        .map((b) => ({
          value: b.name,
          meta: typeof b.count === 'number' ? `${b.count}×` : 'Bloc',
        }));
      if (items.length > 0) {
        return {
          kind: 'block',
          query: blockMatch[1],
          replaceStart: cursorPos - blockMatch[1].length,
          replaceEnd: cursorPos,
          items,
        };
      }
    }

    const colorMatch = beforeCursor.match(/(?:^|\s)(?:couleur|color|en)\s+([a-z]*)$/i);
    if (colorMatch) {
      const q = colorMatch[1].toLowerCase();
      const items = QUICK_COLOR_SUGGESTIONS.filter((c) => c.startsWith(q))
        .slice(0, 6)
        .map((c) => ({ value: c, meta: 'Couleur' }));
      if (items.length > 0 && (q.length > 0 || /\b(?:couleur|color)\s+$/i.test(beforeCursor))) {
        return {
          kind: 'color',
          query: colorMatch[1],
          replaceStart: cursorPos - colorMatch[1].length,
          replaceEnd: cursorPos,
          items,
        };
      }
    }

    const cmdMatch = beforeCursor.match(/(?:^|[,;>\s])(_\.?-?[A-Za-z0-9-]*)$/);
    if (cmdMatch) {
      const q = cmdMatch[1].toLowerCase();
      const items = CAD_COMMAND_PRESETS.filter(
        (p) =>
          p.command.toLowerCase().includes(q) ||
          p.label.toLowerCase().includes(q) ||
          (p.aliases || []).some((a) => a.toLowerCase().includes(q))
      )
        .slice(0, 7)
        .map((p) => ({ value: p.command, meta: p.category || 'AutoCAD' }));
      if (items.length > 0) {
        return {
          kind: 'command',
          query: cmdMatch[1],
          replaceStart: cursorPos - cmdMatch[1].length,
          replaceEnd: cursorPos,
          items,
        };
      }
    }

    return null;
  }, [isInputFocused, promptText, cursorPos, drawingLayers, drawingBlocks]);

  const applyAutocompleteItem = (itemValue: string) => {
    if (!autocomplete) return;
    const needsQuotes = /\s/.test(itemValue) && autocomplete.kind !== 'color';
    const insertion = needsQuotes ? `"${itemValue}"` : itemValue;
    const before = promptText.slice(0, autocomplete.replaceStart);
    const after = promptText.slice(autocomplete.replaceEnd);
    const needsTrailingQuote =
      before.endsWith('"') && !insertion.startsWith('"') && !after.startsWith('"');
    const nextText = `${before}${insertion}${needsTrailingQuote ? '"' : ''} ${after.trimStart()}`;
    onChangePromptText(nextText);
    const nextCursor =
      before.length + insertion.length + (needsTrailingQuote ? 2 : 1);
    setActiveSuggestionIdx(0);
    window.requestAnimationFrame(() => {
      if (textareaRef.current) {
        textareaRef.current.focus();
        textareaRef.current.setSelectionRange(nextCursor, nextCursor);
        setCursorPos(nextCursor);
      }
    });
  };

  return (
    <div
      className={`shrink-0 border-b border-slate-200 dark:border-slate-800 bg-gradient-to-r from-emerald-50/70 via-white to-white dark:from-emerald-950/20 dark:via-slate-900 dark:to-slate-900 px-4 transition-all ${
        promptBarCollapsed ? 'py-1.5' : 'py-2.5'
      }`}
    >
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2 min-w-0 flex-wrap">
            <button
              type="button"
              onClick={onToggleCollapsed}
              className="flex items-center gap-2 min-w-0 text-left group"
              title={
                promptBarCollapsed
                  ? 'Déplier le panneau Commande workflow'
                  : 'Réduire le panneau Commande workflow'
              }
            >
              <Sparkles size={14} className="text-emerald-500 shrink-0" />
              <p className="text-xs font-semibold text-slate-800 dark:text-slate-100 group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition-colors">
                Commande workflow (NLP → graphe)
              </p>
              {promptBarCollapsed ? (
                promptText.trim() ? (
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[320px] hidden sm:inline">
                    — {promptText.trim()}
                  </span>
                ) : (
                  <span className="text-[11px] text-slate-400 hidden md:inline">
                    (replié · cliquer pour écrire une commande)
                  </span>
                )
              ) : null}
            </button>

            {!promptBarCollapsed && (
              <span
                className={`px-1.5 py-0.5 rounded text-[10px] font-medium border ${
                  aiStatus.available
                    ? 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800'
                    : 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800'
                }`}
                title={
                  aiStatus.available
                    ? `Moteur Hybride : NLP local instantané + Gemini (${aiStatus.model || 'prêt'})`
                    : 'Moteur NLP local déterministe actif (contexte DWG + règles apprises)'
                }
              >
                {aiStatus.available ? 'NLP Local + IA Gemini' : 'NLP Local'}
              </span>
            )}
          </div>

          <div className="flex items-center gap-3 text-[11px] text-slate-600 dark:text-slate-300 shrink-0 flex-wrap">
            {!promptBarCollapsed && (
              <>
                <label
                  className="inline-flex items-center gap-1.5 cursor-pointer"
                  title="Analyse la commande localement en temps réel pendant la frappe"
                >
                  <input
                    type="checkbox"
                    checked={livePreviewEnabled}
                    onChange={(e) => onToggleLivePreview(e.target.checked)}
                  />
                  Aperçu direct
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={promptAddValidation}
                    onChange={(e) => onChangeAddValidation(e.target.checked)}
                  />
                  Validation risquée
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={promptModeSimulation}
                    onChange={(e) => onChangeModeSimulation(e.target.checked)}
                  />
                  Simulation
                </label>
                <label
                  className="inline-flex items-center gap-1.5 cursor-pointer"
                  title="Active le fallback Gemini serveur si le moteur local ne reconnaît pas toute la commande"
                >
                  <input
                    type="checkbox"
                    checked={promptAutoAi}
                    onChange={(e) => onToggleAutoAi(e.target.checked)}
                  />
                  Hybride IA
                </label>
                <label
                  className="inline-flex items-center gap-1.5 cursor-pointer"
                  title="Mémorise automatiquement les commandes résolues par l’IA en règles locales réutilisables"
                >
                  <input
                    type="checkbox"
                    checked={autoDistill}
                    onChange={(e) => onToggleAutoDistill(e.target.checked)}
                  />
                  Auto-apprentissage
                </label>
              </>
            )}
            <button
              type="button"
              onClick={onToggleCollapsed}
              aria-expanded={!promptBarCollapsed}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-emerald-500 text-[11px] font-medium text-slate-600 dark:text-slate-300 transition-colors"
              title={
                promptBarCollapsed ? 'Déplier Commande workflow' : 'Réduire Commande workflow'
              }
            >
              {promptBarCollapsed ? (
                <>
                  <ChevronDown size={13} />
                  <span className="hidden sm:inline">Déplier</span>
                </>
              ) : (
                <>
                  <ChevronUp size={13} />
                  <span className="hidden sm:inline">Réduire</span>
                </>
              )}
            </button>
          </div>
        </div>

        {!promptBarCollapsed && (
          <>
            <div className="flex items-stretch gap-2 relative">
              <div className="flex-1 min-w-0 relative">
                <textarea
                  ref={textareaRef}
                  value={promptText}
                  onFocus={() => setIsInputFocused(true)}
                  onBlur={() => {
                    window.setTimeout(() => setIsInputFocused(false), 140);
                  }}
                  onClick={(e) => setCursorPos(e.currentTarget.selectionStart || 0)}
                  onKeyUp={(e) => setCursorPos(e.currentTarget.selectionStart || 0)}
                  onChange={(e) => {
                    onChangePromptText(e.target.value);
                    setCursorPos(e.target.selectionStart || 0);
                    setActiveSuggestionIdx(0);
                  }}
                  onKeyDown={(e) => {
                    if (autocomplete && autocomplete.items.length > 0) {
                      if (e.key === 'ArrowDown') {
                        e.preventDefault();
                        setActiveSuggestionIdx((i) => (i + 1) % autocomplete.items.length);
                        return;
                      }
                      if (e.key === 'ArrowUp') {
                        e.preventDefault();
                        setActiveSuggestionIdx(
                          (i) => (i - 1 + autocomplete.items.length) % autocomplete.items.length
                        );
                        return;
                      }
                      if (e.key === 'Tab') {
                        e.preventDefault();
                        const chosen =
                          autocomplete.items[activeSuggestionIdx] || autocomplete.items[0];
                        if (chosen) applyAutocompleteItem(chosen.value);
                        return;
                      }
                    }
                    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                      e.preventDefault();
                      onApplyPrompt('replace');
                    }
                  }}
                  rows={2}
                  placeholder={
                    'Ex: chercher bloc "pt " et coloriser en rouge · chercher bloc "*door*" et encadrer les · exporter les coordonnées des blocs "PT*" vers excel'
                  }
                  className="w-full bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-500 resize-y"
                />

                {autocomplete && autocomplete.items.length > 0 && (
                  <div className="mt-1 flex items-center gap-1.5 flex-wrap px-2 py-1.5 rounded-lg border border-emerald-200 dark:border-emerald-900 bg-white/95 dark:bg-slate-900/95 shadow-sm">
                    <span className="text-[10px] font-medium text-emerald-700 dark:text-emerald-300">
                      {autocomplete.kind === 'layer'
                        ? 'Calques DWG :'
                        : autocomplete.kind === 'block'
                          ? 'Blocs DWG :'
                          : autocomplete.kind === 'command'
                            ? 'Commandes AutoCAD :'
                            : 'Couleurs :'}
                    </span>
                    {autocomplete.items.map((item, idx) => (
                      <button
                        key={`${autocomplete.kind}-${item.value}`}
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          applyAutocompleteItem(item.value);
                        }}
                        className={`px-2 py-0.5 rounded text-[10px] border transition-colors ${
                          idx === activeSuggestionIdx
                            ? 'bg-emerald-600 text-white border-emerald-600'
                            : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-emerald-500'
                        }`}
                      >
                        {item.value}
                        {item.meta ? (
                          <span className="ml-1 opacity-75 text-[9px]">({item.meta})</span>
                        ) : null}
                      </button>
                    ))}
                    <span className="text-[9px] text-slate-400 ml-auto">Tab pour insérer</span>
                  </div>
                )}
              </div>

              <div className="flex flex-col gap-2 shrink-0">
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => onPreviewPrompt(false)}
                    disabled={isAiResolving}
                    className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-emerald-500 text-xs font-medium text-slate-700 dark:text-slate-200 disabled:opacity-50"
                  >
                    Aperçu
                  </button>
                  <button
                    type="button"
                    onClick={() => onPreviewPrompt(true)}
                    disabled={isAiResolving}
                    title={
                      aiStatus.available === false
                        ? 'Clé Gemini serveur non configurée (vérification serveur possible)'
                        : 'Analyser directement avec Gemini (serveur) pour les phrases complexes'
                    }
                    className="px-2.5 py-1.5 rounded-lg border border-sky-300 dark:border-sky-800 bg-sky-50/70 dark:bg-sky-950/40 hover:border-sky-500 text-xs font-medium text-sky-700 dark:text-sky-300 flex items-center gap-1.5 disabled:opacity-50"
                  >
                    {isAiResolving ? <Loader2 size={13} className="animate-spin" /> : <Brain size={13} />}
                    IA
                  </button>
                </div>
                <div className="flex gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={() => onApplyPrompt('insert')}
                    disabled={isAiResolving}
                    className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-emerald-500 text-xs font-medium text-slate-700 dark:text-slate-200 disabled:opacity-50"
                  >
                    Insérer
                  </button>
                  <button
                    type="button"
                    onClick={() => onApplyPrompt('replace')}
                    disabled={isAiResolving}
                    title="Générer le graphe (Ctrl+Entrée)"
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <CornerDownLeft size={13} /> Générer
                  </button>
                  <button
                    type="button"
                    onClick={() => onApplyPrompt('replace', { saveAsTemplate: true })}
                    disabled={isAiResolving}
                    title="Générer le graphe et l’enregistrer dans vos modèles"
                    className="px-2.5 py-1.5 rounded-lg border border-sky-300 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/40 hover:border-sky-500 text-xs font-medium text-sky-700 dark:text-sky-300 flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <Save size={12} /> Générer + modèle
                  </button>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[10px] text-slate-400">Exemples:</span>
              <button
                type="button"
                onClick={onToggleShowMapping}
                className="px-2 py-1 rounded-md border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 hover:border-emerald-400 text-[10px] text-emerald-700 dark:text-emerald-300 flex items-center gap-1"
              >
                <Wand2 size={11} />
                {showPromptMapping
                  ? `Masquer Entraînement (${promptMappings.length})`
                  : `Entraîner & Mémoire (${promptMappings.length})`}
              </button>
              {PROMPT_EXAMPLES.map((ex) => (
                <button
                  key={ex.label}
                  type="button"
                  onClick={() => onSelectExample(ex.prompt)}
                  className="px-2 py-1 rounded-md border border-slate-200 dark:border-slate-800 bg-white/80 dark:bg-slate-950/50 hover:border-emerald-400 text-[10px] text-slate-600 dark:text-slate-300"
                  title={ex.prompt}
                >
                  {ex.label}
                </button>
              ))}
            </div>

            {showPromptMapping && (
              <WorkflowMappingPanel
                promptText={promptText}
                promptPreview={promptPreview}
                promptMappings={promptMappings}
                selectedUnknownSegment={selectedUnknownSegment}
                onClearSelectedUnknown={onClearUnknownSegment}
                onAssignUnknownSegment={onAssignUnknownSegment}
                onSaveCurrentAsMacro={onSaveCurrentAsMacro}
                onSaveTrainedActionChain={onSaveTrainedActionChain}
                onInstallNativePacks={onInstallNativePacks}
                onTestRuleInPrompt={onTestRuleInPrompt}
                onLoadRuleToCanvas={onLoadRuleToCanvas}
                onAddEmptyRule={onAddEmptyRule}
                onUpdateRule={onUpdateRule}
                onDeleteRule={onDeleteRule}
                onExportMappings={onExportMappings}
                onImportMappings={onImportMappings}
              />
            )}

            {(promptPreview || aiErrorMessage) && (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white/80 dark:bg-slate-950/50 p-2.5 space-y-2">
                {aiErrorMessage && (
                  <div className="text-[11px] text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-lg px-2.5 py-1.5 flex items-center justify-between gap-2">
                    <span>{aiErrorMessage}</span>
                    <button
                      type="button"
                      onClick={onDismissAiError}
                      className="text-[10px] underline shrink-0"
                    >
                      Fermer
                    </button>
                  </div>
                )}

                {promptPreview && (
                  <>
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-2 flex-wrap">
                        <p className="text-[11px] font-medium text-slate-700 dark:text-slate-200">
                          Analyse NLP: {promptPreview.workflow.nodes.length} nœud(s) ·{' '}
                          {promptPreview.recognizedCount} intention(s)
                        </p>
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-medium border ${
                            promptPreview.sourceMode === 'hybrid_ai'
                              ? 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800'
                              : promptPreview.sourceMode === 'local_learned'
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800'
                                : promptPreview.sourceMode === 'local_fuzzy'
                                  ? 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800'
                                  : 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
                          }`}
                        >
                          {promptPreview.sourceMode === 'hybrid_ai'
                            ? `Hybride IA · ${Math.round(promptPreview.confidence * 100)}%`
                            : promptPreview.sourceMode === 'local_learned'
                              ? `Mémoire apprise · ${Math.round(promptPreview.confidence * 100)}%`
                              : promptPreview.sourceMode === 'local_fuzzy'
                                ? `Local tolérant · ${Math.round(promptPreview.confidence * 100)}%`
                                : `NLP Local · ${Math.round(promptPreview.confidence * 100)}%`}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        {promptPreview.workflow.nodes.length > 0 && (
                          <button
                            type="button"
                            onClick={() => onDistillPreview(promptPreview)}
                            className="text-[10px] text-sky-600 dark:text-sky-400 hover:underline font-medium"
                          >
                            Mémoriser en règle locale
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={onDismissPreview}
                          className="text-[10px] text-slate-400 hover:text-slate-600"
                        >
                          Masquer
                        </button>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <label
                        htmlFor="wf-prompt-workflow-title"
                        className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 whitespace-nowrap"
                      >
                        Titre du workflow
                      </label>
                      <input
                        id="wf-prompt-workflow-title"
                        value={promptPreview.workflow.name}
                        onChange={(e) => onRenamePreviewWorkflow(e.target.value)}
                        placeholder="Ex : Blocs *pt* · Vert · Tableau coordonnées"
                        title="Titre déduit de votre demande — modifiable avant de générer et d’enregistrer"
                        className="flex-1 min-w-0 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1 text-[11px] font-semibold text-slate-800 dark:text-slate-100 focus:outline-none focus:border-emerald-500"
                      />
                    </div>

                    {promptPreview.aiMetadata?.reasoning && (
                      <p className="text-[10.5px] text-slate-500 dark:text-slate-400 italic">
                        {promptPreview.aiMetadata.reasoning}
                      </p>
                    )}

                    <div className="flex flex-wrap gap-1.5">
                      {promptPreview.chips.map((chip, idx) => (
                        <button
                          key={`${chip.label}-${idx}`}
                          type="button"
                          onClick={() => {
                            if (chip.nodeId) {
                              onSelectNodeId(chip.nodeId);
                              return;
                            }
                            if (chip.status === 'unknown') {
                              const raw = (chip.detail || chip.label)
                                .replace(/^Non reconnu\s*:\s*/i, '')
                                .trim();
                              onSelectUnknownSegment(raw);
                            }
                          }}
                          className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md border text-[10px] transition-colors ${
                            chip.status === 'ok'
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/30 dark:text-emerald-300 dark:border-emerald-800 hover:border-emerald-400'
                              : chip.status === 'warning'
                                ? 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/30 dark:text-amber-300 dark:border-amber-800 hover:border-amber-400'
                                : 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/30 dark:text-rose-300 dark:border-rose-800 hover:border-rose-400'
                          }`}
                          title={
                            chip.status === 'unknown'
                              ? 'Cliquer pour assigner une action dans Mémoire & Mapping'
                              : chip.detail || chip.label
                          }
                        >
                          {chip.branchTag && (
                            <span
                              className={`px-1 rounded text-[9px] font-bold uppercase ${
                                chip.branchTag === 'oui'
                                  ? 'bg-emerald-600 text-white'
                                  : 'bg-amber-600 text-white'
                              }`}
                            >
                              {chip.branchTag}
                            </span>
                          )}
                          <span className="font-medium">{chip.label}</span>
                          {chip.extractedParams && chip.extractedParams.length > 0 && (
                            <span className="text-[9px] opacity-80 border-l border-current/25 pl-1.5">
                              {chip.extractedParams.join(' · ')}
                            </span>
                          )}
                        </button>
                      ))}
                    </div>
                    {previewNativeChain && (
                      <div className="rounded-lg border border-sky-200/80 dark:border-sky-900/70 bg-sky-50/50 dark:bg-sky-950/25 px-2.5 py-2 flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                          <Terminal size={12} className="text-sky-600 dark:text-sky-400 shrink-0" />
                          <span className="text-[10px] font-semibold text-sky-800 dark:text-sky-200">
                            Chaîne native :
                          </span>
                          {previewNativeChain.summaryBadges.map((b) => (
                            <span
                              key={b}
                              className="px-1.5 py-0.5 rounded bg-white/80 dark:bg-slate-900 border border-sky-200 dark:border-sky-800 text-[9.5px] font-mono text-sky-700 dark:text-sky-300"
                            >
                              {b}
                            </span>
                          ))}
                          <span className="text-[9.5px] font-mono text-slate-500 dark:text-slate-400 truncate max-w-[300px]">
                            {previewNativeChain.ssgetFilter}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={handleCopyPreviewLisp}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-sky-300 dark:border-sky-800 bg-white dark:bg-slate-900 hover:border-sky-500 text-[10px] font-medium text-sky-700 dark:text-sky-300 shrink-0"
                        >
                          {copiedLisp ? (
                            <Check size={10} className="text-emerald-500" />
                          ) : (
                            <Copy size={10} />
                          )}
                          {copiedLisp ? 'LISP copié' : 'Copier LISP'}
                        </button>
                      </div>
                    )}
                    {promptPreview.warnings.length > 0 && (
                      <div className="text-[10px] text-amber-700 dark:text-amber-300 space-y-0.5">
                        {promptPreview.warnings.slice(0, 4).map((w, i) => (
                          <div key={i}>• {w}</div>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};
