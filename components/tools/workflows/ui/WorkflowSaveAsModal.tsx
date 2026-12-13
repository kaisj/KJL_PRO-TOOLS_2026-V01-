import React from 'react';
import { CopyPlus, Download, Save, X } from 'lucide-react';
import type { WorkflowDefinition } from '../workflowTypes';

export interface SaveAsModalState {
  source: WorkflowDefinition;
  name: string;
  category: string;
  description: string;
  isPinned: boolean;
}

interface WorkflowSaveAsModalProps {
  modalState: SaveAsModalState;
  onChange: (updater: (prev: SaveAsModalState | null) => SaveAsModalState | null) => void;
  onClose: () => void;
  onConfirm: (alsoExportJson: boolean) => void;
}

export const WorkflowSaveAsModal: React.FC<WorkflowSaveAsModalProps> = ({
  modalState,
  onChange,
  onClose,
  onConfirm,
}) => {
  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CopyPlus size={16} className="text-sky-500" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Sauvegarder sous un nouveau pipeline
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
          >
            <X size={15} />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              Nom du pipeline réutilisable
            </label>
            <input
              autoFocus
              value={modalState.name}
              onChange={(e) =>
                onChange((prev) => (prev ? { ...prev, name: e.target.value } : null))
              }
              onKeyDown={(e) => {
                if (e.key === 'Enter') onConfirm(false);
                if (e.key === 'Escape') onClose();
              }}
              placeholder="Ex: Standardisation VRD + Purge"
              className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              Catégorie métier
            </label>
            <input
              list="kjl-workflow-categories"
              value={modalState.category}
              onChange={(e) =>
                onChange((prev) => (prev ? { ...prev, category: e.target.value } : null))
              }
              className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-500"
            />
            <datalist id="kjl-workflow-categories">
              <option value="VRD & Réseaux" />
              <option value="Électricité & Blocs" />
              <option value="Livraison & Normes" />
              <option value="Métré & Tableaux" />
              <option value="Macros AutoCAD" />
              <option value="Personnalisé" />
            </datalist>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              Description / Usage prévu
            </label>
            <textarea
              rows={2}
              value={modalState.description}
              onChange={(e) =>
                onChange((prev) => (prev ? { ...prev, description: e.target.value } : null))
              }
              placeholder="Décrivez brièvement quand réutiliser ce pipeline..."
              className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-500"
            />
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={modalState.isPinned}
              onChange={(e) =>
                onChange((prev) => (prev ? { ...prev, isPinned: e.target.checked } : null))
              }
              className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
            />
            Épingler en favori en haut de « Modèles & Pipelines »
          </label>
        </div>

        <div className="px-5 py-3.5 bg-slate-50 dark:bg-slate-950 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            Annuler
          </button>
          <button
            type="button"
            onClick={() => onConfirm(true)}
            className="px-3 py-1.5 rounded-lg border border-sky-300 dark:border-sky-700 text-xs font-medium text-sky-700 dark:text-sky-300 hover:bg-sky-50 dark:hover:bg-sky-950/40 flex items-center gap-1.5"
          >
            <Download size={13} />
            Enregistrer + JSON
          </button>
          <button
            type="button"
            onClick={() => onConfirm(false)}
            className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1.5"
          >
            <Save size={13} />
            Enregistrer
          </button>
        </div>
      </div>
    </div>
  );
};
