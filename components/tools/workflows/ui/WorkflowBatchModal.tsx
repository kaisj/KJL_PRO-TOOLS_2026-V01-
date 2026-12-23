import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileText,
  Loader2,
  PauseCircle,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Square,
  X,
  XCircle,
} from 'lucide-react';
import { CADService, type OpenDrawing } from '../../../../bridge';
import type {
  WorkflowBatchState,
  WorkflowBatchTargetInput,
  WorkflowBatchTargetResult,
  WorkflowBatchTargetStatus,
  WorkflowNode,
} from '../workflowTypes';

interface WorkflowBatchModalProps {
  open: boolean;
  workflowName: string;
  workflowNodeCount: number;
  canModifyDrawing: boolean;
  dryRun: boolean;
  isConnected: boolean;
  isRunning: boolean;
  batchState: WorkflowBatchState | null;
  pendingPause: { node: WorkflowNode; docName?: string } | null;
  onResolvePause: (ok: boolean) => void;
  onRun: (
    targets: WorkflowBatchTargetInput[],
    options: { continueOnError: boolean; restoreInitialDocument: boolean }
  ) => void;
  onStop: () => void;
  onRestoreTarget: (targetId: string) => void;
  onClose: () => void;
}

const STATUS_META: Record<
  WorkflowBatchTargetStatus,
  { label: string; className: string }
> = {
  pending: {
    label: 'En attente',
    className: 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
  },
  activating: {
    label: 'Activation…',
    className: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800',
  },
  backup: {
    label: 'Sauvegarde…',
    className: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800',
  },
  running: {
    label: 'Exécution…',
    className: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800',
  },
  success: {
    label: 'Réussi',
    className: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800',
  },
  error: {
    label: 'Erreur',
    className: 'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/40 dark:text-red-300 dark:border-red-800',
  },
  aborted: {
    label: 'Arrêté',
    className: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800',
  },
  skipped: {
    label: 'Ignoré',
    className: 'bg-slate-100 text-slate-500 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700',
  },
};

const isBusyStatus = (s: WorkflowBatchTargetStatus) =>
  s === 'activating' || s === 'backup' || s === 'running';

const docKey = (d: { name: string; path?: string }) => (d.path || d.name).toLowerCase();

export const WorkflowBatchModal: React.FC<WorkflowBatchModalProps> = ({
  open,
  workflowName,
  workflowNodeCount,
  canModifyDrawing,
  dryRun,
  isConnected,
  isRunning,
  batchState,
  pendingPause,
  onResolvePause,
  onRun,
  onStop,
  onRestoreTarget,
  onClose,
}) => {
  const [docs, setDocs] = useState<OpenDrawing[]>([]);
  const [docsLoading, setDocsLoading] = useState(false);
  const [docsError, setDocsError] = useState<string | null>(null);
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  const [manualTargets, setManualTargets] = useState<Array<{ name: string; path?: string; is_active?: boolean }>>([]);
  const [manualInput, setManualInput] = useState('');
  const [search, setSearch] = useState('');
  const [continueOnError, setContinueOnError] = useState(true);
  const [restoreInitialDocument, setRestoreInitialDocument] = useState(true);
  const [showSelection, setShowSelection] = useState(true);

  const loadDocuments = useCallback(async (silent = false) => {
    if (!silent) setDocsLoading(true);
    setDocsError(null);
    try {
      const res = await CADService.getOpenDocuments();
      const list: OpenDrawing[] = Array.isArray(res) ? res : [];
      setDocs(list);
      setSelectedKeys(new Set(list.map((d) => docKey(d))));
    } catch (err: unknown) {
      setDocsError(err instanceof Error ? err.message : 'Impossible de lire les dessins ouverts.');
      setDocs([]);
    } finally {
      setDocsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setSearch('');
    setManualInput('');
    void loadDocuments();
  }, [open, loadDocuments]);

  useEffect(() => {
    if (batchState) {
      setShowSelection(false);
    }
  }, [batchState?.startedAt]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const filteredDocs = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return docs;
    return docs.filter(
      (d) => d.name.toLowerCase().includes(q) || (d.path || '').toLowerCase().includes(q)
    );
  }, [docs, search]);

  const selectedTargets: WorkflowBatchTargetInput[] = useMemo(() => {
    const fromDocs = docs
      .filter((d) => selectedKeys.has(docKey(d)))
      .map((d) => ({ name: d.name, path: d.path || '', is_active: Boolean(d.is_active) }));
    const fromManual = manualTargets.map((m) => ({ ...m }));
    return [...fromDocs, ...fromManual];
  }, [docs, selectedKeys, manualTargets]);

  const toggleDoc = (d: OpenDrawing) => {
    const key = docKey(d);
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const toggleAll = () => {
    if (selectedKeys.size === docs.length && docs.length > 0) {
      setSelectedKeys(new Set());
    } else {
      setSelectedKeys(new Set(docs.map((d) => docKey(d))));
    }
  };

  const addManualTarget = () => {
    const name = manualInput.trim();
    if (!name) return;
    if (manualTargets.some((m) => m.name.toLowerCase() === name.toLowerCase())) {
      setManualInput('');
      return;
    }
    if (docs.some((d) => d.name.toLowerCase() === name.toLowerCase())) {
      setSelectedKeys((prev) => new Set(prev).add(docKey({ name, path: docs.find((d) => d.name.toLowerCase() === name.toLowerCase())?.path })));
      setManualInput('');
      return;
    }
    setManualTargets((prev) => [...prev, { name }]);
    setManualInput('');
  };

  const runningBatch = batchState?.status === 'running';
  const targets: WorkflowBatchTargetResult[] = batchState?.targets || [];
  const finishedCount = targets.filter((t) => !isBusyStatus(t.status) && t.status !== 'pending').length;
  const okCount = targets.filter((t) => t.status === 'success').length;
  const errCount = targets.filter((t) => t.status === 'error').length;
  const progressPct = targets.length > 0 ? Math.round((finishedCount / targets.length) * 100) : 0;

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-[2px] flex items-center justify-center p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-sky-500/15 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
              <FileText size={18} />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-slate-800 dark:text-slate-100 truncate">
                Exécution en lot multi-DWG
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                « {workflowName || 'Workflow'} » · {workflowNodeCount} étape(s) · mode{' '}
                {dryRun ? 'Simulation' : 'AutoCAD Réel'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X size={16} />
          </button>
        </div>

        {pendingPause && (
          <div className="px-5 py-3 bg-amber-50 dark:bg-amber-950/50 border-b border-amber-200 dark:border-amber-800 flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2.5 min-w-0">
              <PauseCircle size={18} className="text-amber-600 dark:text-amber-400 shrink-0" />
              <div className="min-w-0">
                <p className="text-xs font-semibold text-amber-900 dark:text-amber-100">
                  Validation requise{pendingPause.docName ? ` — ${pendingPause.docName}` : ''} :{' '}
                  {pendingPause.node.label}
                </p>
                <p className="text-[11px] text-amber-700 dark:text-amber-300 truncate">
                  {String(pendingPause.node.config.prompt ?? '')}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => onResolvePause(false)}
                className="px-3 py-1.5 rounded-lg border border-amber-300 dark:border-amber-700 text-xs font-medium text-amber-800 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/40"
              >
                Arrêter
              </button>
              <button
                type="button"
                onClick={() => onResolvePause(true)}
                className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold"
              >
                Continuer
              </button>
            </div>
          </div>
        )}

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {showSelection && !runningBatch ? (
            <>
              <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950/40 px-4 py-3 text-[11.5px] leading-relaxed text-slate-600 dark:text-slate-300">
                Le workflow est exécuté successivement sur chaque dessin <strong>déjà ouvert</strong> dans
                AutoCAD (un onglet par dessin). Chaque dessin est activé automatiquement.
                {dryRun
                  ? ' En mode Simulation, aucun dessin n’est activé ni modifié : le pipeline est simulé pour chaque cible.'
                  : canModifyDrawing
                    ? ' Ce workflow peut modifier le dessin : un point de restauration est créé automatiquement pour chaque fichier avant exécution.'
                    : ' Ce workflow ne modifie pas le dessin (lecture/export uniquement).'}
                {!dryRun && ' Pensez à inclure une commande d’enregistrement (ex. QSAVE) dans le workflow si vous voulez sauvegarder les modifications.'}
              </div>

              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Dessins ouverts ({docs.length})
                </p>
                <div className="flex items-center gap-2">
                  <div className="relative">
                    <Search size={12} className="absolute left-2 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Filtrer…"
                      className="pl-6 pr-2 py-1 w-36 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-700 dark:text-slate-200 focus:outline-none focus:border-sky-500"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => void loadDocuments()}
                    disabled={docsLoading}
                    className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-600 dark:text-slate-300 hover:border-sky-500 inline-flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <RefreshCw size={12} className={docsLoading ? 'animate-spin' : ''} />
                    Actualiser
                  </button>
                </div>
              </div>

              {docsError && (
                <div className="rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 px-3 py-2 text-[11.5px] text-amber-800 dark:text-amber-200 flex items-start gap-2">
                  <AlertTriangle size={13} className="mt-0.5 shrink-0" />
                  <span>
                    Impossible de récupérer la liste des dessins ouverts ({docsError}). Vous pouvez
                    ajouter des noms de dessins manuellement ci-dessous (utile en Simulation).
                  </span>
                </div>
              )}

              <div className="rounded-xl border border-slate-200 dark:border-slate-700 divide-y divide-slate-100 dark:divide-slate-800 max-h-56 overflow-y-auto">
                {docsLoading && docs.length === 0 ? (
                  <div className="px-4 py-4 text-xs text-slate-400 flex items-center gap-2">
                    <Loader2 size={13} className="animate-spin" />
                    Lecture des dessins ouverts dans AutoCAD…
                  </div>
                ) : docs.length === 0 ? (
                  <div className="px-4 py-4 text-xs text-slate-400">
                    {isConnected
                      ? 'Aucun dessin ouvert détecté dans AutoCAD.'
                      : 'AutoCAD hors ligne — la liste des dessins ouverts est indisponible.'}
                  </div>
                ) : (
                  <>
                    {filteredDocs.length > 0 && (
                      <div className="px-3 py-1.5 bg-slate-50 dark:bg-slate-950/40 flex items-center justify-between">
                        <button
                          type="button"
                          onClick={toggleAll}
                          className="text-[11px] font-medium text-sky-600 dark:text-sky-400 hover:underline"
                        >
                          {selectedKeys.size === docs.length ? 'Tout désélectionner' : 'Tout sélectionner'}
                        </button>
                        <span className="text-[10.5px] text-slate-400">
                          {selectedKeys.size}/{docs.length} sélectionné(s)
                        </span>
                      </div>
                    )}
                    {filteredDocs.map((d) => {
                      const key = docKey(d);
                      const checked = selectedKeys.has(key);
                      return (
                        <label
                          key={key}
                          className="px-3 py-2 flex items-center gap-2.5 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-950/40"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleDoc(d)}
                            className="accent-sky-600"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-medium text-slate-700 dark:text-slate-200 truncate">
                                {d.name}
                              </span>
                              {d.is_active && (
                                <span className="px-1.5 py-0.5 rounded text-[9.5px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800 shrink-0">
                                  Actif
                                </span>
                              )}
                            </div>
                            {d.path && (
                              <p className="text-[10.5px] font-mono text-slate-400 truncate">{d.path}</p>
                            )}
                          </div>
                        </label>
                      );
                    })}
                  </>
                )}

                {manualTargets.length > 0 && (
                  <div className="px-3 py-1.5 bg-slate-50 dark:bg-slate-950/40 text-[10.5px] uppercase tracking-wide text-slate-400">
                    Ajouts manuels
                  </div>
                )}
                {manualTargets.map((m) => (
                  <div key={m.name} className="px-3 py-2 flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-slate-700 dark:text-slate-200 truncate">
                      {m.name}
                    </span>
                    <button
                      type="button"
                      onClick={() => setManualTargets((prev) => prev.filter((x) => x.name !== m.name))}
                      className="text-[11px] text-slate-400 hover:text-red-500"
                    >
                      Retirer
                    </button>
                  </div>
                ))}
              </div>

              <div className="flex items-center gap-2">
                <input
                  value={manualInput}
                  onChange={(e) => setManualInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addManualTarget();
                    }
                  }}
                  placeholder="Ajouter un nom de dessin (ex. Plan_02.dwg)…"
                  className="flex-1 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-700 dark:text-slate-200 focus:outline-none focus:border-sky-500"
                />
                <button
                  type="button"
                  onClick={addManualTarget}
                  disabled={!manualInput.trim()}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-medium text-slate-600 dark:text-slate-300 hover:border-sky-500 disabled:opacity-40"
                >
                  Ajouter
                </button>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-3 space-y-2">
                <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={continueOnError}
                    onChange={(e) => setContinueOnError(e.target.checked)}
                    className="accent-sky-600"
                  />
                  Continuer le lot si un dessin échoue
                </label>
                <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={restoreInitialDocument}
                    onChange={(e) => setRestoreInitialDocument(e.target.checked)}
                    className="accent-sky-600"
                  />
                  Revenir au dessin initialement actif à la fin du lot
                </label>
              </div>
            </>
          ) : batchState ? (
            <>
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div className="flex items-center gap-2 text-xs">
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10.5px] font-semibold border ${
                      batchState.status === 'running'
                        ? 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800'
                        : batchState.status === 'done'
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800'
                          : 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800'
                    }`}
                  >
                    {batchState.status === 'running'
                      ? 'Lot en cours'
                      : batchState.status === 'done'
                        ? 'Lot terminé'
                        : 'Lot arrêté'}
                  </span>
                  <span className="text-slate-500 dark:text-slate-400">
                    {finishedCount}/{targets.length} dessin(s) · {okCount} réussi(s)
                    {errCount > 0 ? ` · ${errCount} en erreur` : ''}
                  </span>
                </div>
                {!runningBatch && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowSelection(true);
                      void loadDocuments(true);
                    }}
                    disabled={isRunning}
                    className="text-[11px] font-medium text-sky-600 dark:text-sky-400 hover:underline disabled:opacity-40"
                  >
                    Nouveau lot…
                  </button>
                )}
              </div>

              <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                <div
                  className={`h-full transition-all duration-300 ${
                    errCount > 0 ? 'bg-amber-500' : 'bg-emerald-500'
                  }`}
                  style={{ width: `${Math.max(progressPct, runningBatch ? 4 : 0)}%` }}
                />
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-700 divide-y divide-slate-100 dark:divide-slate-800 max-h-72 overflow-y-auto">
                {targets.map((t, idx) => {
                  const meta = STATUS_META[t.status];
                  const busy = isBusyStatus(t.status);
                  return (
                    <div key={t.id} className="px-3 py-2.5 flex items-start gap-3">
                      <span className="mt-0.5 text-[10.5px] font-mono text-slate-400 w-4 shrink-0 text-right">
                        {idx + 1}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">
                            {t.name}
                          </span>
                          {t.isActive && (
                            <span className="px-1.5 py-0.5 rounded text-[9px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800">
                              Actif au départ
                            </span>
                          )}
                          <span
                            className={`px-1.5 py-0.5 rounded text-[9.5px] font-medium border inline-flex items-center gap-1 ${meta.className}`}
                          >
                            {busy && <Loader2 size={9} className="animate-spin" />}
                            {t.status === 'success' && <CheckCircle2 size={9} />}
                            {t.status === 'error' && <XCircle size={9} />}
                            {meta.label}
                          </span>
                        </div>
                        {t.message && (
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                            {t.message}
                          </p>
                        )}
                        {t.error && (
                          <p className="text-[11px] text-red-600 dark:text-red-400 mt-0.5 break-words">
                            {t.error}
                          </p>
                        )}
                        {t.backupWarning && (
                          <p className="text-[11px] text-amber-600 dark:text-amber-400 mt-0.5 flex items-start gap-1">
                            <AlertTriangle size={11} className="mt-0.5 shrink-0" />
                            <span className="break-words">{t.backupWarning}</span>
                          </p>
                        )}
                        {t.path && (
                          <p className="text-[10px] font-mono text-slate-400 truncate mt-0.5">{t.path}</p>
                        )}
                      </div>
                      <div className="flex flex-col items-end gap-1 shrink-0">
                        {typeof t.durationMs === 'number' && (
                          <span className="font-mono tabular-nums text-[10.5px] text-slate-400">
                            {t.durationMs} ms
                          </span>
                        )}
                        {t.status === 'success' && t.total > 0 && (
                          <span className="font-mono tabular-nums text-[10px] text-slate-400">
                            {t.done}/{t.total} étapes
                          </span>
                        )}
                        {t.restorePoint && (
                          <button
                            type="button"
                            onClick={() => onRestoreTarget(t.id)}
                            disabled={t.restoring || t.restored}
                            title={`Remettre « ${t.name} » dans l’état d’avant le lot`}
                            className="px-2 py-0.5 rounded-lg border border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 text-[10.5px] font-medium inline-flex items-center gap-1 hover:bg-emerald-100 dark:hover:bg-emerald-900/40 disabled:opacity-50"
                          >
                            {t.restored ? <CheckCircle2 size={10} /> : <ShieldCheck size={10} className={t.restoring ? 'animate-pulse' : ''} />}
                            {t.restored ? 'Restauré' : t.restoring ? 'Restauration…' : 'Restaurer'}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {(!dryRun && canModifyDrawing) && (
                <p className="text-[11px] text-slate-500 dark:text-slate-400 flex items-start gap-1.5">
                  <RotateCcw size={12} className="mt-0.5 shrink-0" />
                  <span>
                    En cas de restauration d’un DWG ouvert dans AutoCAD : fermez-le sans enregistrer
                    puis rouvrez-le pour voir la version restaurée.
                  </span>
                </p>
              )}
            </>
          ) : null}
        </div>

        <div className="px-5 py-3 bg-slate-50 dark:bg-slate-950 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
            {showSelection && !runningBatch
              ? `${selectedTargets.length} dessin(s) sélectionné(s)`
              : runningBatch
                ? 'Le lot continue même si vous fermez cette fenêtre.'
                : 'Le journal détaillé reste disponible dans le panneau inférieur.'}
          </p>
          <div className="flex items-center gap-2 shrink-0">
            {runningBatch ? (
              <button
                type="button"
                onClick={onStop}
                className="px-3.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Square size={12} />
                Arrêter le lot
              </button>
            ) : showSelection ? (
              <>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-3.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  Annuler
                </button>
                <button
                  type="button"
                  disabled={selectedTargets.length === 0 || workflowNodeCount === 0 || isRunning}
                  onClick={() =>
                    onRun(selectedTargets, {
                      continueOnError,
                      restoreInitialDocument,
                    })
                  }
                  title={
                    workflowNodeCount === 0
                      ? 'Le workflow ne contient aucune étape.'
                      : undefined
                  }
                  className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <Play size={12} />
                  Lancer sur {selectedTargets.length} dessin(s)
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-3.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  Fermer
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowSelection(true);
                    void loadDocuments(true);
                  }}
                  disabled={isRunning}
                  className="px-3.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-40"
                >
                  <Play size={12} />
                  Relancer un lot
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
