import React from 'react';
import { AlertTriangle, ChevronDown, ChevronUp, RotateCcw } from 'lucide-react';
import type { WorkflowLogEntry, WorkflowRevertRecord } from '../workflowTypes';

interface WorkflowLogsDrawerProps {
  showLogsDrawer: boolean;
  statsSummary: { done: number; errors: number; total: number };
  isConnected: boolean;
  dryRun: boolean;
  revertRecords: WorkflowRevertRecord[];
  isReverting: boolean;
  runLogs: WorkflowLogEntry[];
  onToggleDrawer: () => void;
  onRevertChanges: () => void;
}

export const WorkflowLogsDrawer: React.FC<WorkflowLogsDrawerProps> = ({
  showLogsDrawer,
  statsSummary,
  isConnected,
  dryRun,
  revertRecords,
  isReverting,
  runLogs,
  onToggleDrawer,
  onRevertChanges,
}) => {
  return (
    <div
      data-wf-help="logs-drawer"
      className="shrink-0 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800"
    >
      <div className="px-4 py-2 flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={onToggleDrawer}
          className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-200"
        >
          {showLogsDrawer ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
          <span>Journal d’exécution</span>
          <span className="font-mono tabular-nums text-[11px] text-slate-400">
            {statsSummary.done}/{statsSummary.total} étapes
            {statsSummary.errors > 0 ? ` · ${statsSummary.errors} erreur(s)` : ''}
          </span>
        </button>

        <div className="flex items-center gap-2">
          {!isConnected && !dryRun && (
            <span className="hidden sm:inline-flex items-center gap-1 text-[11px] text-amber-600 dark:text-amber-400">
              <AlertTriangle size={12} />
              AutoCAD hors ligne
            </span>
          )}
          {revertRecords.length > 0 && (
            <button
              type="button"
              onClick={onRevertChanges}
              disabled={isReverting}
              className="px-2.5 py-1 rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/30 text-amber-700 dark:text-amber-300 text-xs font-medium flex items-center gap-1.5 hover:bg-amber-100 dark:hover:bg-amber-900/40 disabled:opacity-50"
            >
              <RotateCcw size={12} className={isReverting ? 'animate-spin' : ''} />
              Annuler les modifications ({revertRecords.length})
            </button>
          )}
        </div>
      </div>

      {showLogsDrawer && (
        <div className="border-t border-slate-100 dark:border-slate-800 max-h-44 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/70">
          {runLogs.length === 0 ? (
            <p className="px-4 py-3 text-xs text-slate-400">
              Lancez le pipeline en mode Simulation ou AutoCAD Réel pour tracer chaque étape ici.
            </p>
          ) : (
            runLogs.map((log) => (
              <div
                key={log.id}
                className="px-4 py-2 flex items-center justify-between gap-3 text-xs hover:bg-slate-50 dark:hover:bg-slate-950/50"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="font-mono tabular-nums text-[11px] text-slate-400 shrink-0">
                    {log.timestamp}
                  </span>
                  <span
                    className={`font-semibold shrink-0 ${
                      log.status === 'error'
                        ? 'text-red-600 dark:text-red-400'
                        : 'text-emerald-600 dark:text-emerald-400'
                    }`}
                  >
                    {log.nodeLabel}
                  </span>
                  <span className="text-slate-600 dark:text-slate-300 truncate">{log.message}</span>
                </div>
                <span className="font-mono tabular-nums text-[11px] text-slate-400 shrink-0">
                  {typeof log.count === 'number' ? `${log.count} élém. · ` : ''}
                  {typeof log.durationMs === 'number' ? `${log.durationMs} ms` : ''}
                </span>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
};
