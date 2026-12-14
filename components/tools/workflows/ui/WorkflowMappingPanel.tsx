import React, { useRef } from 'react';
import { PROMPT_INTENT_OPTIONS } from '../prompt/promptIntentOptions';
import type { PromptMappingRule } from '../prompt/promptMappingTypes';
import type { PromptIntentOption } from '../prompt/promptMappingTypes';

interface WorkflowMappingPanelProps {
  promptMappings: PromptMappingRule[];
  selectedUnknownSegment: string | null;
  onClearSelectedUnknown: () => void;
  onAssignUnknownSegment: (segment: string, option: PromptIntentOption) => void;
  onSaveCurrentAsMacro: () => void;
  onAddEmptyRule: () => void;
  onUpdateRule: (index: number, nextRule: PromptMappingRule) => void;
  onDeleteRule: (ruleId: string) => void;
  onExportMappings: () => void;
  onImportMappings: (ev: React.ChangeEvent<HTMLInputElement>) => void;
}

export const WorkflowMappingPanel: React.FC<WorkflowMappingPanelProps> = ({
  promptMappings,
  selectedUnknownSegment,
  onClearSelectedUnknown,
  onAssignUnknownSegment,
  onSaveCurrentAsMacro,
  onAddEmptyRule,
  onUpdateRule,
  onDeleteRule,
  onExportMappings,
  onImportMappings,
}) => {
  const mappingFileInputRef = useRef<HTMLInputElement>(null);

  return (
    <div className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-white/90 dark:bg-slate-950/60 p-3 space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div>
          <p className="text-[11px] font-semibold text-slate-800 dark:text-slate-100">
            Mémoire & Mapping v2 (auto-apprentissage local par distillation)
          </p>
          <p className="text-[10px] text-slate-500">
            Les règles mémorisées (manuelles ou distillées depuis l’IA) résolvent vos prochaines
            commandes en moins de 5 ms sans appel externe.
          </p>
        </div>
        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            onClick={onSaveCurrentAsMacro}
            title="Enregistre le graphe actuel comme macro apprise associée au texte ci-dessus"
            className="px-2 py-1 rounded-md border border-sky-300 dark:border-sky-800 text-[10px] text-sky-700 dark:text-sky-300 hover:bg-sky-50 dark:hover:bg-sky-950/40"
          >
            + Mémoriser graphe
          </button>
          <button
            type="button"
            onClick={onAddEmptyRule}
            className="px-2 py-1 rounded-md border border-emerald-300 dark:border-emerald-800 text-[10px] text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/40"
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

      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 p-2 space-y-2">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <p className="text-[10px] text-slate-600 dark:text-slate-300">
            Segment sélectionné :{' '}
            <span className="font-semibold text-slate-800 dark:text-slate-100">
              {selectedUnknownSegment || 'Aucun (clique un chip rouge "Non reconnu")'}
            </span>
          </p>
          {selectedUnknownSegment && (
            <button
              type="button"
              onClick={onClearSelectedUnknown}
              className="text-[10px] text-slate-400 hover:text-slate-600"
            >
              Effacer
            </button>
          )}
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
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded px-2 py-1 text-[10px] min-w-[280px]"
            disabled={!selectedUnknownSegment}
          >
            <option value="">Assigner → (choisir une action)</option>
            {PROMPT_INTENT_OPTIONS.filter((o) => o.value !== 'macro_pipeline').map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
          <span className="text-[10px] text-slate-400">
            Astuce : tu peux ensuite ajuster les mots-clés ou la config JSON ci-dessous.
          </span>
        </div>
      </div>

      <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
        {promptMappings.length === 0 && (
          <p className="text-[10px] text-slate-400">
            Aucune règle personnalisée. Utilisez l’IA Hybride ou cliquez un segment non reconnu pour
            démarrer l’apprentissage progressif.
          </p>
        )}
        {promptMappings.map((m, idx) => {
          const isMacro = m.scope === 'workflow' && Array.isArray(m.steps) && m.steps.length > 0;
          const sourceLabel =
            m.source === 'distilled_ai'
              ? 'Distillé IA'
              : m.source === 'workflow_macro'
                ? 'Macro'
                : m.source === 'user_corrected'
                  ? 'Corrigé'
                  : 'Manuel';
          return (
            <div key={m.id} className="grid grid-cols-12 gap-2 items-center">
              <input
                value={m.keywords}
                onChange={(e) => onUpdateRule(idx, { ...m, keywords: e.target.value })}
                placeholder="mots-clés ou phrase signature"
                className="col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded px-2 py-1 text-[10px]"
              />
              {isMacro ? (
                <div className="col-span-5 px-2 py-1 rounded border border-sky-200 dark:border-sky-900 bg-sky-50/50 dark:bg-sky-950/30 text-[10px] text-sky-700 dark:text-sky-300 truncate">
                  {sourceLabel} · {m.steps!.length} étape(s) (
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
                    className="col-span-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded px-2 py-1 text-[10px]"
                  >
                    {PROMPT_INTENT_OPTIONS.filter((o) => o.value !== 'macro_pipeline').map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  <input
                    value={m.configJson || ''}
                    onChange={(e) => onUpdateRule(idx, { ...m, configJson: e.target.value })}
                    placeholder="config JSON"
                    className="col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded px-2 py-1 text-[10px] font-mono"
                  />
                </>
              )}
              <span
                className="col-span-1 text-[10px] font-mono text-slate-400 text-right tabular-nums"
                title={`Succès: ${m.successCount || 0} / Utilisations: ${m.usageCount || 0}`}
              >
                ×{m.usageCount || 0}
              </span>
              <label className="col-span-1 text-[10px] inline-flex items-center gap-1">
                <input
                  type="checkbox"
                  checked={m.enabled !== false}
                  onChange={(e) => onUpdateRule(idx, { ...m, enabled: e.target.checked })}
                />
                Actif
              </label>
              <button
                type="button"
                onClick={() => onDeleteRule(m.id)}
                className="col-span-1 text-[10px] text-rose-500 hover:underline text-right"
              >
                Suppr.
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
};
