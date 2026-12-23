import React from 'react';
import { CircleDot, Play, SkipForward, Square } from 'lucide-react';
import type { WorkflowNode, WorkflowPayload } from '../workflowTypes';

interface WorkflowStepDebuggerBarProps {
  node: WorkflowNode;
  input: WorkflowPayload;
  reason: 'breakpoint' | 'step';
  onContinue: () => void;
  onStepNext: () => void;
  onStop: () => void;
}

export const WorkflowStepDebuggerBar: React.FC<WorkflowStepDebuggerBarProps> = ({
  node,
  input,
  reason,
  onContinue,
  onStepNext,
  onStop,
}) => {
  return (
    <div className="shrink-0 bg-rose-50 dark:bg-rose-950/45 border-b border-rose-200 dark:border-rose-800/80 px-4 py-2 flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-2.5 min-w-0">
        <CircleDot size={17} className="text-rose-600 dark:text-rose-400 shrink-0 animate-pulse" />
        <div className="min-w-0">
          <p className="text-xs font-semibold text-rose-900 dark:text-rose-100 truncate">
            {reason === 'breakpoint' ? 'Point d’arrêt atteint' : 'Mode pas à pas'} · {node.label}
          </p>
          <p className="text-[10.5px] font-mono text-rose-700 dark:text-rose-300 truncate">
            Entrée : {input.handles.length} handle(s) · {input.entities.length} entité(s) · {input.summaryRows.length} ligne(s)
          </p>
        </div>
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={onStepNext}
          className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-rose-300 dark:border-rose-700 text-xs font-medium text-rose-800 dark:text-rose-200 hover:bg-rose-100 dark:hover:bg-rose-900/40 flex items-center gap-1"
        >
          <SkipForward size={13} />
          Pas suivant
        </button>
        <button
          type="button"
          onClick={onContinue}
          className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1"
        >
          <Play size={13} />
          Continuer
        </button>
        <button
          type="button"
          onClick={onStop}
          className="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold flex items-center gap-1"
        >
          <Square size={12} />
          Arrêter
        </button>
      </div>
    </div>
  );
};
