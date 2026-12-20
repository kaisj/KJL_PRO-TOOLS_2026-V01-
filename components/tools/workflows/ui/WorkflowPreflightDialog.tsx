import React from 'react';
import { AlertTriangle, CheckCircle2, CircleX, ShieldCheck, X } from 'lucide-react';
import type { WorkflowPreflightReport } from '../workflowValidation';

interface WorkflowPreflightDialogProps {
  report: WorkflowPreflightReport;
  isDryRun: boolean;
  pendingRun: boolean;
  onClose: () => void;
  onRun: () => void;
  onSelectNode: (nodeId: string) => void;
}

export const WorkflowPreflightDialog: React.FC<WorkflowPreflightDialogProps> = ({
  report,
  isDryRun,
  pendingRun,
  onClose,
  onRun,
  onSelectNode,
}) => {
  const errors = report.issues.filter((issue) => issue.severity === 'error');
  const warnings = report.issues.filter((issue) => issue.severity === 'warning');
  const infos = report.issues.filter((issue) => issue.severity === 'info');

  const renderGroup = (
    title: string,
    issues: typeof report.issues,
    tone: 'error' | 'warning' | 'info'
  ) => {
    if (issues.length === 0) return null;
    const toneClass = tone === 'error'
      ? 'border-red-200 bg-red-50 text-red-900 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-200'
      : tone === 'warning'
        ? 'border-amber-200 bg-amber-50 text-amber-950 dark:border-amber-900/60 dark:bg-amber-950/25 dark:text-amber-100'
        : 'border-sky-200 bg-sky-50 text-sky-950 dark:border-sky-900/60 dark:bg-sky-950/25 dark:text-sky-100';

    return (
      <section className="space-y-1.5" key={title}>
        <h3 className="text-xs font-semibold text-slate-600 dark:text-slate-300">
          {title} ({issues.length})
        </h3>
        <ul className="space-y-1.5">
          {issues.map((issue, index) => (
            <li key={`${issue.code}-${issue.nodeId || 'workflow'}-${index}`}>
              <div className={`rounded-lg border px-3 py-2 text-xs ${toneClass}`}>
                {issue.nodeId ? (
                  <button
                    type="button"
                    className="font-semibold underline decoration-dotted underline-offset-2"
                    onClick={() => onSelectNode(issue.nodeId!)}
                  >
                    {issue.nodeLabel || 'Étape'}
                  </button>
                ) : null}
                <p className={issue.nodeId ? 'mt-1' : ''}>{issue.message}</p>
              </div>
            </li>
          ))}
        </ul>
      </section>
    );
  };

  return (
    <div
      className="fixed inset-0 z-[260] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="workflow-preflight-title"
        className="flex max-h-[min(84vh,760px)] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900"
      >
        <header className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="flex items-start gap-3">
            <span className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
              report.errorCount > 0
                ? 'bg-red-100 text-red-600 dark:bg-red-950/60 dark:text-red-300'
                : report.warningCount > 0
                  ? 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                  : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
            }`}>
              {report.errorCount > 0 ? <CircleX size={19} /> : report.warningCount > 0 ? <AlertTriangle size={19} /> : <ShieldCheck size={19} />}
            </span>
            <div>
              <h2 id="workflow-preflight-title" className="text-base font-bold text-slate-900 dark:text-white">
                Vérification avant {pendingRun ? (isDryRun ? 'simulation' : 'exécution') : 'lancement'}
              </h2>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {report.errorCount > 0
                  ? 'Corrige les erreurs de structure avant de lancer ce workflow.'
                  : report.warningCount > 0
                    ? 'Relis les avertissements. Les actions risquées seront confirmées avant de toucher le DWG.'
                    : report.riskyNodeCount > 0
                      ? 'La structure est cohérente. Les étapes à risque sont listées et demanderont une confirmation avant exécution réelle.'
                      : 'La structure du workflow est cohérente.'}
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label="Fermer" className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-white">
            <X size={17} />
          </button>
        </header>

        <div className="grid grid-cols-3 gap-2 border-b border-slate-100 px-5 py-3 dark:border-slate-800">
          <div className="rounded-lg bg-red-50 px-3 py-2 dark:bg-red-950/30">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-red-600 dark:text-red-300">Erreurs</p>
            <p className="mt-0.5 text-lg font-bold tabular-nums text-red-700 dark:text-red-200">{report.errorCount}</p>
          </div>
          <div className="rounded-lg bg-amber-50 px-3 py-2 dark:bg-amber-950/30">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-amber-700 dark:text-amber-300">Avertissements</p>
            <p className="mt-0.5 text-lg font-bold tabular-nums text-amber-800 dark:text-amber-200">{report.warningCount}</p>
          </div>
          <div className="rounded-lg bg-sky-50 px-3 py-2 dark:bg-sky-950/30">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-sky-700 dark:text-sky-300">Actions à risque</p>
            <p className="mt-0.5 text-lg font-bold tabular-nums text-sky-800 dark:text-sky-200">{report.riskyNodeCount}</p>
          </div>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {report.issues.length === 0 ? (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/25 dark:text-emerald-200">
              <CheckCircle2 size={17} /> Aucune anomalie détectée.
            </div>
          ) : (
            <>
              {renderGroup('À corriger', errors, 'error')}
              {renderGroup('À vérifier', warnings, 'warning')}
              {renderGroup('Informations', infos, 'info')}
            </>
          )}
          {pendingRun && report.canRun && !isDryRun && report.riskyNodeCount > 0 && (
            <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] leading-relaxed text-slate-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300">
              Cette confirmation concerne le lancement du pipeline complet. Les nœuds « Validation Manuelle » resteront actifs et demanderont une validation supplémentaire à leur étape.
            </p>
          )}
          {pendingRun && !report.canRun && (
            <p className="text-xs font-medium text-red-700 dark:text-red-300">Le lancement est bloqué jusqu’à correction des erreurs.</p>
          )}
        </div>

        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3 dark:border-slate-800 dark:bg-slate-950/70">
          <button type="button" onClick={onClose} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-white dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800">
            {pendingRun ? 'Annuler' : 'Fermer'}
          </button>
          {pendingRun && report.canRun && (
            <button
              type="button"
              onClick={onRun}
              className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold text-white shadow-sm ${
                isDryRun ? 'bg-amber-600 hover:bg-amber-500' : 'bg-emerald-600 hover:bg-emerald-500'
              }`}
            >
              <ShieldCheck size={14} />
              {isDryRun ? 'Continuer la simulation' : 'Confirmer et exécuter'}
            </button>
          )}
        </footer>
      </section>
    </div>
  );
};
