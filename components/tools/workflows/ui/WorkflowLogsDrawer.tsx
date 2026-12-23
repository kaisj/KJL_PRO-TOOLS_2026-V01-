import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  History,
  RotateCcw,
  Search,
  ShieldCheck,
} from 'lucide-react';
import { exportWorkflowLogsToCsv } from '../editor/WorkflowScriptExporter';
import type { WorkflowRunHistoryEntry } from '../hooks/useWorkflowExecution';
import type {
  WorkflowLogEntry,
  WorkflowRestorePoint,
  WorkflowRevertRecord,
} from '../workflowTypes';

interface WorkflowLogsDrawerProps {
  showLogsDrawer: boolean;
  statsSummary: { done: number; errors: number; total: number };
  isConnected: boolean;
  dryRun: boolean;
  revertRecords: WorkflowRevertRecord[];
  isReverting: boolean;
  restorePoint: WorkflowRestorePoint | null;
  isRestoringBackup: boolean;
  runLogs: WorkflowLogEntry[];
  runHistory?: WorkflowRunHistoryEntry[];
  totalDurationMs?: number | null;
  onToggleDrawer: () => void;
  onRevertChanges: () => void;
  onRestoreBackup: () => void;
  onFocusNode?: (nodeId: string) => void;
}

export const WorkflowLogsDrawer: React.FC<WorkflowLogsDrawerProps> = ({
  showLogsDrawer,
  statsSummary,
  isConnected,
  dryRun,
  revertRecords,
  isReverting,
  restorePoint,
  isRestoringBackup,
  runLogs,
  runHistory = [],
  totalDurationMs = null,
  onToggleDrawer,
  onRevertChanges,
  onRestoreBackup,
  onFocusNode,
}) => {
  const [activeTab, setActiveTab] = useState<'logs' | 'history'>('logs');
  const [statusFilter, setStatusFilter] = useState<'all' | 'success' | 'error'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [copied, setCopied] = useState(false);

  const filteredLogs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return runLogs.filter((log) => {
      if (statusFilter === 'error' && log.status !== 'error') return false;
      if (statusFilter === 'success' && log.status !== 'success') return false;
      if (!q) return true;
      return (
        log.nodeLabel.toLowerCase().includes(q) ||
        log.message.toLowerCase().includes(q) ||
        (log.detail || '').toLowerCase().includes(q)
      );
    });
  }, [runLogs, statusFilter, searchQuery]);

  const progressPct =
    statsSummary.total > 0
      ? Math.round(((statsSummary.done + statsSummary.errors) / statsSummary.total) * 100)
      : 0;

  const handleCopyLogs = async () => {
    if (filteredLogs.length === 0) return;
    const text = filteredLogs
      .map(
        (l) =>
          `[${l.timestamp}] ${l.nodeLabel} (${l.status}) — ${l.message}${l.detail ? ` | ${l.detail}` : ''}`
      )
      .join('\n');
    try {
      await navigator.clipboard?.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard may be restricted
    }
  };

  const handleExportCsv = () => {
    if (runLogs.length === 0) return;
    const csv = exportWorkflowLogsToCsv(runLogs);
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `KJL_Workflow_Journal_${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div
      data-wf-help="logs-drawer"
      className="shrink-0 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800"
    >
      {/* Subtle overall progress strip */}
      {(statsSummary.done > 0 || statsSummary.errors > 0) && (
        <div className="h-0.5 w-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
          <div
            className={`h-full transition-all duration-300 ${
              statsSummary.errors > 0 ? 'bg-amber-500' : 'bg-emerald-500'
            }`}
            style={{ width: `${Math.min(100, progressPct)}%` }}
          />
        </div>
      )}

      <div className="px-4 py-2 flex items-center justify-between gap-3 flex-wrap">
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
            {typeof totalDurationMs === 'number' ? ` · ${totalDurationMs} ms` : ''}
          </span>
        </button>

        <div className="flex items-center gap-2 flex-wrap">
          {showLogsDrawer && (
            <div className="flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-[10.5px]">
              <button
                type="button"
                onClick={() => setActiveTab('logs')}
                className={`px-2 py-0.5 rounded-md font-medium transition-colors ${
                  activeTab === 'logs'
                    ? 'bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 shadow-sm'
                    : 'text-slate-500 hover:text-slate-700 dark:hover:text-slate-300'
                }`}
              >
                Journal ({runLogs.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('history')}
                className={`px-2 py-0.5 rounded-md font-medium inline-flex items-center gap-1 transition-colors ${
                  activeTab === 'history'
                    ? 'bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 shadow-sm'
                    : 'text-slate-500 hover:text-slate-700 dark:hover:text-slate-300'
                }`}
              >
                <History size={10} />
                Historique ({runHistory.length})
              </button>
            </div>
          )}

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
              Annuler ({revertRecords.length})
            </button>
          )}

          {restorePoint && (
            <button
              type="button"
              onClick={onRestoreBackup}
              disabled={isRestoringBackup}
              title={`Remettre « ${restorePoint.originalName} » dans l’état où il était avant l’exécution du workflow`}
              className="px-2.5 py-1 rounded-lg border border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 text-xs font-medium flex items-center gap-1.5 hover:bg-emerald-100 dark:hover:bg-emerald-900/40 disabled:opacity-50"
            >
              <ShieldCheck size={12} className={isRestoringBackup ? 'animate-pulse' : ''} />
              {isRestoringBackup ? 'Restauration…' : 'Restaurer le DWG'}
            </button>
          )}
        </div>
      </div>

      {showLogsDrawer && activeTab === 'logs' && (
        <>
          {runLogs.length > 0 && (
            <div className="px-4 py-1.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-1.5">
                {(['all', 'success', 'error'] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setStatusFilter(st)}
                    className={`px-2 py-0.5 rounded border text-[10px] font-medium transition-colors ${
                      statusFilter === st
                        ? st === 'error'
                          ? 'bg-red-500/15 border-red-500 text-red-700 dark:text-red-300'
                          : st === 'success'
                            ? 'bg-emerald-500/15 border-emerald-500 text-emerald-700 dark:text-emerald-300'
                            : 'bg-slate-200 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-100'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-500 hover:border-slate-300'
                    }`}
                  >
                    {st === 'all' ? 'Tous' : st === 'success' ? 'OK' : 'Erreurs'}
                  </button>
                ))}
                <div className="relative">
                  <Search size={11} className="absolute left-2 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Filtrer..."
                    className="pl-6 pr-2 py-0.5 w-36 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-[10.5px] text-slate-700 dark:text-slate-200 focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleCopyLogs}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-emerald-500 text-[10px] font-medium text-slate-600 dark:text-slate-300"
                >
                  {copied ? <Check size={10} className="text-emerald-500" /> : <Copy size={10} />}
                  {copied ? 'Copié' : 'Copier'}
                </button>
                <button
                  type="button"
                  onClick={handleExportCsv}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-emerald-500 text-[10px] font-medium text-slate-600 dark:text-slate-300"
                >
                  <Download size={10} />
                  CSV
                </button>
              </div>
            </div>
          )}

          <div className="border-t border-slate-100 dark:border-slate-800 max-h-48 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/70">
            {filteredLogs.length === 0 ? (
              <p className="px-4 py-3 text-xs text-slate-400">
                {runLogs.length === 0
                  ? 'Lancez le pipeline en mode Simulation ou AutoCAD Réel pour tracer chaque étape ici.'
                  : 'Aucune entrée ne correspond au filtre actuel.'}
              </p>
            ) : (
              filteredLogs.map((log) => {
                const canFocus = Boolean(onFocusNode) && !log.nodeId.startsWith('__');
                return (
                <div
                  key={log.id}
                  onClick={() => {
                    if (canFocus) onFocusNode?.(log.nodeId);
                  }}
                  className={`px-4 py-2 flex items-start justify-between gap-3 text-xs hover:bg-slate-50 dark:hover:bg-slate-950/50 ${
                    canFocus ? 'cursor-pointer' : ''
                  }`}
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <span className="font-mono tabular-nums text-[11px] text-slate-400 shrink-0 mt-0.5">
                      {log.timestamp}
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className={`font-semibold shrink-0 ${
                            log.status === 'error'
                              ? 'text-red-600 dark:text-red-400'
                              : 'text-emerald-600 dark:text-emerald-400'
                          }`}
                        >
                          {log.nodeLabel}
                        </span>
                        <span className="text-slate-600 dark:text-slate-300 break-words">
                          {log.message}
                        </span>
                      </div>
                      {log.detail && (
                        <p className="text-[10px] font-mono text-slate-400 truncate max-w-[60vw] mt-0.5">
                          {log.detail}
                        </p>
                      )}
                    </div>
                  </div>
                  <span className="font-mono tabular-nums text-[11px] text-slate-400 shrink-0 mt-0.5">
                    {typeof log.count === 'number' ? `${log.count} élém. · ` : ''}
                    {typeof log.durationMs === 'number' ? `${log.durationMs} ms` : ''}
                  </span>
                </div>
                );
              })
            )}
          </div>
        </>
      )}

      {showLogsDrawer && activeTab === 'history' && (
        <div className="border-t border-slate-100 dark:border-slate-800 max-h-44 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/70">
          {runHistory.length === 0 ? (
            <p className="px-4 py-3 text-xs text-slate-400">
              Aucune exécution enregistrée pendant cette session.
            </p>
          ) : (
            runHistory.map((h) => (
              <div
                key={h.id}
                className="px-4 py-2 flex items-center justify-between gap-3 text-xs"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="font-mono tabular-nums text-[11px] text-slate-400 shrink-0">
                    {h.timestamp}
                  </span>
                  <span
                    className={`px-1.5 py-0.5 rounded text-[9.5px] font-medium border shrink-0 ${
                      h.status === 'success'
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800'
                        : h.status === 'error'
                          ? 'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/40 dark:text-red-300 dark:border-red-800'
                          : 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800'
                    }`}
                  >
                    {h.dryRun ? 'Simulation' : 'Réel'} ·{' '}
                    {h.status === 'success' ? 'OK' : h.status === 'error' ? 'Erreur' : 'Arrêté'}
                  </span>
                  <span className="font-medium text-slate-700 dark:text-slate-200 truncate">
                    {h.workflowName}
                  </span>
                </div>
                <span className="font-mono tabular-nums text-[11px] text-slate-400 shrink-0">
                  {h.done}/{h.total}
                  {h.errors > 0 ? ` (${h.errors} err.)` : ''} · {h.durationMs} ms
                </span>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
};
