import React from 'react';
import {
  AlignCenterHorizontal,
  AlignStartHorizontal,
  AlignStartVertical,
  Copy,
  Eye,
  EyeOff,
  Trash2,
  X,
} from 'lucide-react';
import type { WorkflowAlignMode } from '../hooks/useWorkflowEditor';

interface WorkflowSelectionBarProps {
  count: number;
  allDisabled: boolean;
  onAlign: (mode: WorkflowAlignMode) => void;
  onToggleDisable: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onClear: () => void;
}

export const WorkflowSelectionBar: React.FC<WorkflowSelectionBarProps> = ({
  count,
  allDisabled,
  onAlign,
  onToggleDisable,
  onDuplicate,
  onDelete,
  onClear,
}) => {
  if (count < 2) return null;

  return (
    <div
      data-wf-selection-bar="true"
      onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
      className="absolute top-3 left-1/2 -translate-x-1/2 z-30 flex items-center gap-1 bg-white/95 dark:bg-slate-900/95 backdrop-blur border border-emerald-500/40 rounded-xl px-2 py-1.5 shadow-xl"
    >
      <span className="px-2 text-[11px] font-mono font-semibold text-emerald-700 dark:text-emerald-300 tabular-nums whitespace-nowrap">
        {count} sélectionnés
      </span>

      <div className="w-px h-4 bg-slate-200 dark:bg-slate-700 mx-0.5" />

      <button
        type="button"
        onClick={() => onAlign('left')}
        title="Aligner à gauche"
        className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
      >
        <AlignStartVertical size={14} />
      </button>
      <button
        type="button"
        onClick={() => onAlign('top')}
        title="Aligner en haut"
        className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
      >
        <AlignStartHorizontal size={14} />
      </button>
      <button
        type="button"
        onClick={() => onAlign('center_y')}
        title="Centrer verticalement sur la sélection"
        className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
      >
        <AlignCenterHorizontal size={14} />
      </button>
      {count >= 3 && (
        <button
          type="button"
          onClick={() => onAlign('distribute_x')}
          title="Répartir horizontalement"
          className="px-2 py-1 rounded-lg text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap transition-colors"
        >
          Répartir
        </button>
      )}

      <div className="w-px h-4 bg-slate-200 dark:bg-slate-700 mx-0.5" />

      <button
        type="button"
        onClick={onToggleDisable}
        title={allDisabled ? 'Réactiver la sélection' : 'Désactiver la sélection'}
        className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
      >
        {allDisabled ? <Eye size={14} /> : <EyeOff size={14} />}
      </button>
      <button
        type="button"
        onClick={onDuplicate}
        title="Dupliquer la sélection (Ctrl+D)"
        className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-sky-50 dark:hover:bg-sky-950/40 hover:text-sky-600 dark:hover:text-sky-400 transition-colors"
      >
        <Copy size={14} />
      </button>
      <button
        type="button"
        onClick={onDelete}
        title="Supprimer la sélection (Suppr)"
        className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-red-50 dark:hover:bg-red-950/40 hover:text-red-600 dark:hover:text-red-400 transition-colors"
      >
        <Trash2 size={14} />
      </button>

      <div className="w-px h-4 bg-slate-200 dark:bg-slate-700 mx-0.5" />

      <button
        type="button"
        onClick={onClear}
        title="Désélectionner (Échap)"
        className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
      >
        <X size={13} />
      </button>
    </div>
  );
};
