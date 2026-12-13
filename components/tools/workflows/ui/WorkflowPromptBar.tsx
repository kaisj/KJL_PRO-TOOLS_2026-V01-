import React from 'react';
import {
  Brain,
  ChevronDown,
  ChevronUp,
  CornerDownLeft,
  Loader2,
  Sparkles,
  Wand2,
} from 'lucide-react';
import type { PromptIntentOption, PromptMappingRule } from '../prompt/promptMappingTypes';
import type { WorkflowPromptPreview } from '../workflowPromptParser';
import { WorkflowMappingPanel } from './WorkflowMappingPanel';

const PROMPT_EXAMPLES = [
  'sélectionné, blocks "Pt", export coordonnées vers excel',
  'requête entités polylignes, calepiner polyligne pas 5 bloc "PT"',
  'requête blocs "PT*", renuméroter attributs préfixe "P-", coloriser vert',
  'nettoyage dwg, purger blocs, zoom',
];

interface WorkflowPromptBarProps {
  promptText: string;
  promptBarCollapsed: boolean;
  promptAddValidation: boolean;
  promptModeSimulation: boolean;
  promptAutoAi: boolean;
  autoDistill: boolean;
  isAiResolving: boolean;
  aiErrorMessage: string | null;
  promptPreview: WorkflowPromptPreview | null;
  showPromptMapping: boolean;
  promptMappings: PromptMappingRule[];
  selectedUnknownSegment: string | null;
  onChangePromptText: (text: string) => void;
  onToggleCollapsed: () => void;
  onChangeAddValidation: (checked: boolean) => void;
  onChangeModeSimulation: (checked: boolean) => void;
  onToggleAutoAi: (checked: boolean) => void;
  onToggleAutoDistill: (checked: boolean) => void;
  onPreviewPrompt: (forceAi: boolean) => void;
  onApplyPrompt: (mode: 'replace' | 'insert') => void;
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
  promptAutoAi,
  autoDistill,
  isAiResolving,
  aiErrorMessage,
  promptPreview,
  showPromptMapping,
  promptMappings,
  selectedUnknownSegment,
  onChangePromptText,
  onToggleCollapsed,
  onChangeAddValidation,
  onChangeModeSimulation,
  onToggleAutoAi,
  onToggleAutoDistill,
  onPreviewPrompt,
  onApplyPrompt,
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
  onAddEmptyRule,
  onUpdateRule,
  onDeleteRule,
  onExportMappings,
  onImportMappings,
}) => {
  return (
    <div
      className={`shrink-0 border-b border-slate-200 dark:border-slate-800 bg-gradient-to-r from-emerald-50/70 via-white to-white dark:from-emerald-950/20 dark:via-slate-900 dark:to-slate-900 px-4 transition-all ${
        promptBarCollapsed ? 'py-1.5' : 'py-2.5'
      }`}
    >
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-3 flex-wrap">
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
              Commande workflow (texte → graphe)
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
            ) : (
              <span className="text-[11px] text-slate-400 hidden md:inline">
                Ex: sélectionné, blocks &quot;Pt&quot;, export coordonnées vers excel
              </span>
            )}
          </button>

          <div className="flex items-center gap-3 text-[11px] text-slate-600 dark:text-slate-300 shrink-0 flex-wrap">
            {!promptBarCollapsed && (
              <>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={promptAddValidation}
                    onChange={(e) => onChangeAddValidation(e.target.checked)}
                  />
                  Validation avant actions risquées
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={promptModeSimulation}
                    onChange={(e) => onChangeModeSimulation(e.target.checked)}
                  />
                  Passer en simulation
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
            <div className="flex items-stretch gap-2">
              <textarea
                value={promptText}
                onChange={(e) => onChangePromptText(e.target.value)}
                onKeyDown={(e) => {
                  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                    e.preventDefault();
                    onApplyPrompt('replace');
                  }
                }}
                rows={2}
                placeholder={
                  'Tapez une suite d\'actions... ex: requête blocs "PT*", renuméroter attributs préfixe "P-", coloriser en vert, export coordonnées vers excel'
                }
                className="flex-1 min-w-0 bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-500 resize-y"
              />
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
                    title="Analyser directement avec Gemini (serveur) pour les phrases complexes"
                    className="px-2.5 py-1.5 rounded-lg border border-sky-300 dark:border-sky-800 bg-sky-50/70 dark:bg-sky-950/40 hover:border-sky-500 text-xs font-medium text-sky-700 dark:text-sky-300 flex items-center gap-1.5 disabled:opacity-50"
                  >
                    {isAiResolving ? <Loader2 size={13} className="animate-spin" /> : <Brain size={13} />}
                    IA
                  </button>
                </div>
                <div className="flex gap-2">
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
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <CornerDownLeft size={13} /> Générer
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
                  ? `Masquer Mémoire (${promptMappings.length})`
                  : `Mémoire & Mapping (${promptMappings.length})`}
              </button>
              {PROMPT_EXAMPLES.map((ex) => (
                <button
                  key={ex}
                  type="button"
                  onClick={() => onSelectExample(ex)}
                  className="px-2 py-1 rounded-md border border-slate-200 dark:border-slate-800 bg-white/80 dark:bg-slate-950/50 hover:border-emerald-400 text-[10px] text-slate-600 dark:text-slate-300"
                  title={ex}
                >
                  {ex.length > 52 ? ex.slice(0, 52) + '…' : ex}
                </button>
              ))}
            </div>

            {showPromptMapping && (
              <WorkflowMappingPanel
                promptMappings={promptMappings}
                selectedUnknownSegment={selectedUnknownSegment}
                onClearSelectedUnknown={onClearUnknownSegment}
                onAssignUnknownSegment={onAssignUnknownSegment}
                onSaveCurrentAsMacro={onSaveCurrentAsMacro}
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
                          Aperçu: {promptPreview.workflow.nodes.length} étape(s) ·{' '}
                          {promptPreview.recognizedCount} reconnue(s)
                        </p>
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-medium border ${
                            promptPreview.sourceMode === 'hybrid_ai'
                              ? 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800'
                              : promptPreview.sourceMode === 'local_learned'
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800'
                                : 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
                          }`}
                        >
                          {promptPreview.sourceMode === 'hybrid_ai'
                            ? `Hybride IA · ${Math.round(promptPreview.confidence * 100)}%`
                            : promptPreview.sourceMode === 'local_learned'
                              ? `Mémoire apprise · ${Math.round(promptPreview.confidence * 100)}%`
                              : promptPreview.sourceMode === 'local_fuzzy'
                                ? `Local approximatif · ${Math.round(promptPreview.confidence * 100)}%`
                                : `Local rapide · ${Math.round(promptPreview.confidence * 100)}%`}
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
                          className={`px-2 py-1 rounded-md border text-[10px] ${
                            chip.status === 'ok'
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/30 dark:text-emerald-300 dark:border-emerald-800'
                              : chip.status === 'warning'
                                ? 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/30 dark:text-amber-300 dark:border-amber-800'
                                : 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/30 dark:text-rose-300 dark:border-rose-800'
                          }`}
                          title={chip.detail || chip.label}
                        >
                          {chip.label}
                        </button>
                      ))}
                    </div>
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
