import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Play,
  Radio,
  RotateCcw,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { CADService } from '../../../../bridge';
import {
  buildMacroRowFromCommand,
  recordedCommandKey,
  type MacroRecordedRow,
} from '../editor/MacroRecorderMapping';

type RecorderPhase = 'idle' | 'recording' | 'review';

interface WorkflowMacroRecorderModalProps {
  open: boolean;
  isConnected: boolean;
  existingNodeCount: number;
  onGenerate: (
    rows: MacroRecordedRow[],
    options: { mode: 'replace' | 'insert'; addPause: boolean }
  ) => void;
  onClose: () => void;
}

const POLL_INTERVAL_MS = 1000;
const MAX_ROWS = 250;

const formatElapsed = (ms: number) => {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const mm = String(Math.floor(totalSec / 60)).padStart(2, '0');
  const ss = String(totalSec % 60).padStart(2, '0');
  return `${mm}:${ss}`;
};

const formatRowTime = (timestampMs?: number) => {
  if (typeof timestampMs !== 'number') return '';
  try {
    return new Date(timestampMs).toLocaleTimeString('fr-FR', { hour12: false });
  } catch {
    return '';
  }
};

export const WorkflowMacroRecorderModal: React.FC<WorkflowMacroRecorderModalProps> = ({
  open,
  isConnected,
  existingNodeCount,
  onGenerate,
  onClose,
}) => {
  const [phase, setPhase] = useState<RecorderPhase>('idle');
  const [rows, setRows] = useState<MacroRecordedRow[]>([]);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [captureError, setCaptureError] = useState<string | null>(null);
  const [isStarting, setIsStarting] = useState(false);
  const [mode, setMode] = useState<'replace' | 'insert'>('replace');
  const [addPause, setAddPause] = useState(false);

  const rowsRef = useRef<MacroRecordedRow[]>([]);
  const seenRef = useRef<Set<string>>(new Set());
  const pollBusyRef = useRef(false);
  const startedAtRef = useRef(0);
  const pollTimerRef = useRef<number | null>(null);
  const tickTimerRef = useRef<number | null>(null);

  const applyRows = useCallback(
    (updater: (prev: MacroRecordedRow[]) => MacroRecordedRow[]) => {
      const next = updater(rowsRef.current);
      rowsRef.current = next;
      setRows(next);
    },
    []
  );

  const stopTimers = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    if (tickTimerRef.current !== null) {
      window.clearInterval(tickTimerRef.current);
      tickTimerRef.current = null;
    }
  }, []);

  const resetAll = useCallback(() => {
    stopTimers();
    setPhase('idle');
    setRows([]);
    rowsRef.current = [];
    setElapsedMs(0);
    setCaptureError(null);
    setIsStarting(false);
    setMode('replace');
    setAddPause(false);
    seenRef.current = new Set();
    pollBusyRef.current = false;
  }, [stopTimers]);

  useEffect(() => {
    if (open) {
      resetAll();
    } else {
      stopTimers();
    }
  }, [open, resetAll, stopTimers]);

  useEffect(() => () => stopTimers(), [stopTimers]);

  const pollRecent = useCallback(async () => {
    if (pollBusyRef.current) return;
    pollBusyRef.current = true;
    try {
      const res = await CADService.getRecentCommands();
      const list = Array.isArray(res?.commands) ? res.commands : [];
      const sorted = [...list].sort((a, b) => {
        const ta = typeof a.timestampMs === 'number' ? a.timestampMs : 0;
        const tb = typeof b.timestampMs === 'number' ? b.timestampMs : 0;
        return ta - tb;
      });
      const baseStart = startedAtRef.current;
      const fresh: MacroRecordedRow[] = [];
      for (const entry of sorted) {
        if (!entry || typeof entry.command !== 'string') continue;
        const key = recordedCommandKey(entry);
        if (seenRef.current.has(key)) continue;
        if (typeof entry.timestampMs === 'number' && entry.timestampMs < baseStart) {
          seenRef.current.add(key);
          continue;
        }
        seenRef.current.add(key);
        const row = buildMacroRowFromCommand(entry, rowsRef.current.length + fresh.length);
        if (row) fresh.push(row);
      }
      if (fresh.length > 0) {
        applyRows((prev) => [...prev, ...fresh].slice(0, MAX_ROWS));
      }
      setCaptureError(null);
    } catch (err: unknown) {
      setCaptureError(
        err instanceof Error ? err.message : 'Pont AutoCAD injoignable ou historique indisponible.'
      );
    } finally {
      pollBusyRef.current = false;
    }
  }, [applyRows]);

  const startRecording = async () => {
    if (phase === 'recording' || isStarting) return;
    setIsStarting(true);
    setCaptureError(null);
    setAddPause(false);
    applyRows(() => []);
    seenRef.current = new Set();
    startedAtRef.current = Date.now();
    setElapsedMs(0);
    try {
      const res = await CADService.getRecentCommands();
      const list = Array.isArray(res?.commands) ? res.commands : [];
      list.forEach((entry) => {
        if (entry && typeof entry.timestampMs === 'number' && entry.timestampMs < startedAtRef.current) {
          seenRef.current.add(recordedCommandKey(entry));
        }
      });
    } catch {
      // Le polling signalera l'état de la connexion
    }
    setIsStarting(false);
    setPhase('recording');
    tickTimerRef.current = window.setInterval(
      () => setElapsedMs(Date.now() - startedAtRef.current),
      250
    );
    pollTimerRef.current = window.setInterval(() => {
      void pollRecent();
    }, POLL_INTERVAL_MS);
    void pollRecent();
  };

  const stopRecording = () => {
    if (phase !== 'recording') return;
    stopTimers();
    setElapsedMs(Date.now() - startedAtRef.current);
    void pollRecent();
    setPhase('review');
    if (rowsRef.current.some((r) => r.include && r.risk === 'destructive')) {
      setAddPause(true);
    }
  };

  const restartRecording = () => {
    stopTimers();
    void startRecording();
  };

  const handleClose = () => {
    resetAll();
    onClose();
  };

  const includedRows = useMemo(
    () => rows.filter((r) => r.include && r.command.trim()),
    [rows]
  );
  const needsArgsCount = useMemo(
    () => includedRows.filter((r) => r.needsArgs).length,
    [includedRows]
  );
  const destructiveCount = useMemo(
    () => includedRows.filter((r) => r.risk === 'destructive').length,
    [includedRows]
  );
  const hasExistingGraph = existingNodeCount > 0;

  const handleGenerate = () => {
    if (includedRows.length === 0) return;
    onGenerate(includedRows, {
      mode: hasExistingGraph ? mode : 'replace',
      addPause,
    });
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-[2px] flex items-center justify-center p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && phase !== 'recording') handleClose();
      }}
    >
      <div className="w-full max-w-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-red-500/15 text-red-600 dark:text-red-400 flex items-center justify-center shrink-0">
              <Radio size={18} />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-slate-800 dark:text-slate-100 truncate">
                Enregistreur de macro → workflow
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                Capturez les commandes exécutées dans AutoCAD et transformez-les en étapes de workflow.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Fermer"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X size={16} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {phase === 'idle' && (
            <>
              <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950/40 px-4 py-3 text-[11.5px] leading-relaxed text-slate-600 dark:text-slate-300 space-y-1.5">
                <p>
                  <strong>1.</strong> Cliquez sur <strong>Démarrer l’enregistrement</strong>, puis
                  retournez dans AutoCAD et effectuez vos commandes normalement (ligne de commande,
                  ruban, outils).
                </p>
                <p>
                  <strong>2.</strong> Revenez ici et cliquez sur <strong>Arrêter</strong> : chaque
                  commande captée devient une étape <em>Commande AutoCAD</em> que vous pouvez
                  ajuster avant de générer le workflow.
                </p>
                <p className="text-amber-700 dark:text-amber-300">
                  ⚠ Seul le <strong>nom</strong> des commandes est capté (pas les réponses aux
                  invites : sélection, coordonnées…). Quand une recette connue correspond (ex.
                  QSAVE, AUDIT, -PURGE, ZOOM), ses arguments sont préremplis.
                </p>
              </div>

              {!isConnected && (
                <div className="rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 px-3 py-2 text-[11.5px] text-amber-800 dark:text-amber-200 flex items-start gap-2">
                  <AlertTriangle size={13} className="mt-0.5 shrink-0" />
                  <span>
                    AutoCAD est signalé hors ligne : l’historique des commandes risque d’être
                    inaccessible. La capture pourra reprendre dès que le pont sera reconnecté.
                  </span>
                </div>
              )}

              <p className="text-[11px] text-slate-400">
                L’enregistrement ne modifie pas le dessin : il lit uniquement l’historique récent
                des commandes du plugin (25 dernières commandes). Fermer cette fenêtre arrête
                l’enregistrement.
              </p>
            </>
          )}

          {(phase === 'recording' || phase === 'review') && (
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div className="flex items-center gap-2.5">
                {phase === 'recording' ? (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 text-[11px] font-semibold">
                    <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />
                    REC {formatElapsed(elapsedMs)}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-[11px] font-semibold">
                    <CheckCircle2 size={12} />
                    Enregistrement terminé
                  </span>
                )}
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  {rows.length} commande(s) captée(s)
                </span>
              </div>
              {phase === 'recording' && (
                <button
                  type="button"
                  onClick={stopRecording}
                  className="px-3.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <Square size={12} />
                  Arrêter l’enregistrement
                </button>
              )}
            </div>
          )}

          {captureError && phase !== 'idle' && (
            <div className="rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 px-3 py-2 text-[11px] text-amber-800 dark:text-amber-200 flex items-start gap-2">
              <AlertTriangle size={13} className="mt-0.5 shrink-0" />
              <span>
                Dernier relevé impossible : {captureError}
                {phase === 'recording' ? ' — nouvel essai automatique chaque seconde.' : ''}
              </span>
            </div>
          )}

          {phase === 'recording' && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-700 divide-y divide-slate-100 dark:divide-slate-800 max-h-64 overflow-y-auto">
              {rows.length === 0 ? (
                <div className="px-4 py-6 text-xs text-slate-400 text-center">
                  En attente de commandes… Exécutez des commandes dans AutoCAD (ex. QSAVE, ZOOM,
                  -PURGE, AUDIT).
                </div>
              ) : (
                rows.map((row, idx) => (
                  <div key={row.id} className="px-3 py-2 flex items-center gap-2.5 text-xs">
                    <span className="text-[10.5px] font-mono text-slate-400 w-5 text-right shrink-0">
                      {idx + 1}
                    </span>
                    <span className="font-mono font-semibold text-slate-800 dark:text-slate-100 truncate">
                      {row.rawCommand}
                    </span>
                    {row.presetLabel && (
                      <span className="px-1.5 py-0.5 rounded text-[9.5px] bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800 shrink-0">
                        recette
                      </span>
                    )}
                    <span className="ml-auto text-[10.5px] text-slate-400 shrink-0 truncate max-w-[36%]">
                      {[row.document, row.layer, formatRowTime(row.timestampMs)]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </div>
                ))
              )}
            </div>
          )}

          {phase === 'review' && (
            <>
              {rows.length === 0 ? (
                <div className="rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-6 text-center space-y-1.5">
                  <p className="text-xs font-medium text-slate-700 dark:text-slate-200">
                    Aucune commande AutoCAD captée pendant l’enregistrement.
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Vérifiez qu’AutoCAD est connecté et que des commandes ont bien été exécutées
                    entre le démarrage et l’arrêt, puis réessayez.
                  </p>
                </div>
              ) : (
                <>
                  <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950/40 px-4 py-2.5 text-[11px] text-slate-600 dark:text-slate-300 flex items-center justify-between gap-2 flex-wrap">
                    <span>
                      <strong>{includedRows.length}</strong> étape(s) incluse(s) sur {rows.length}
                      {needsArgsCount > 0 ? ` · ${needsArgsCount} à compléter` : ''}
                      {destructiveCount > 0 ? ` · ${destructiveCount} destructive(s)` : ''}
                    </span>
                    <button
                      type="button"
                      onClick={restartRecording}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-sky-600 dark:text-sky-400 hover:underline"
                    >
                      <RotateCcw size={11} />
                      Recommencer
                    </button>
                  </div>

                  <div className="rounded-xl border border-slate-200 dark:border-slate-700 divide-y divide-slate-100 dark:divide-slate-800 max-h-72 overflow-y-auto">
                    {rows.map((row, idx) => (
                      <div
                        key={row.id}
                        className={`px-3 py-2.5 flex items-start gap-2.5 ${
                          row.include ? '' : 'opacity-50'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={row.include}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            applyRows((prev) =>
                              prev.map((r) => (r.id === row.id ? { ...r, include: checked } : r))
                            );
                          }}
                          className="mt-1 accent-emerald-600"
                          title="Inclure cette commande dans le workflow"
                        />
                        <span className="mt-1 text-[10.5px] font-mono text-slate-400 w-4 text-right shrink-0">
                          {idx + 1}
                        </span>
                        <div className="min-w-0 flex-1 space-y-1.5">
                          <div className="flex items-center gap-2 flex-wrap">
                            <input
                              value={row.command}
                              onChange={(e) => {
                                const val = e.target.value;
                                applyRows((prev) =>
                                  prev.map((r) =>
                                    r.id === row.id
                                      ? { ...r, command: val, presetId: 'custom' }
                                      : r
                                  )
                                );
                              }}
                              className="w-40 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-[11.5px] font-mono text-slate-800 dark:text-slate-100 focus:outline-none focus:border-emerald-500"
                              placeholder="_.COMMANDE"
                            />
                            {row.risk === 'destructive' && (
                              <span className="px-1.5 py-0.5 rounded text-[9.5px] font-medium bg-red-50 text-red-700 border border-red-200 dark:bg-red-950/40 dark:text-red-300 dark:border-red-800">
                                Destructif
                              </span>
                            )}
                            {row.risk === 'interactive' && (
                              <span className="px-1.5 py-0.5 rounded text-[9.5px] font-medium bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800">
                                Interactif
                              </span>
                            )}
                            {row.needsArgs && (
                              <span className="px-1.5 py-0.5 rounded text-[9.5px] font-medium bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800">
                                Arguments non captés
                              </span>
                            )}
                            {row.presetLabel && (
                              <span className="text-[10px] text-slate-400 truncate">
                                {row.presetLabel}
                              </span>
                            )}
                          </div>
                          <textarea
                            rows={2}
                            value={row.argsText}
                            onChange={(e) => {
                              const val = e.target.value;
                              applyRows((prev) =>
                                prev.map((r) =>
                                  r.id === row.id
                                    ? { ...r, argsText: val, presetId: 'custom' }
                                    : r
                                )
                              );
                            }}
                            placeholder="Réponses aux invites AutoCAD (1 ligne = 1 réponse, <ENTER> pour valider)"
                            className="w-full px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-[11px] font-mono text-slate-700 dark:text-slate-200 focus:outline-none focus:border-emerald-500 resize-y"
                          />
                          <p className="text-[10px] text-slate-400 truncate">
                            Captée : <span className="font-mono">{row.rawCommand}</span>
                            {row.document ? ` · ${row.document}` : ''}
                            {row.layer ? ` · calque ${row.layer}` : ''}
                            {typeof row.timestampMs === 'number'
                              ? ` · ${formatRowTime(row.timestampMs)}`
                              : ''}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => applyRows((prev) => prev.filter((r) => r.id !== row.id))}
                          title="Retirer cette commande"
                          className="mt-1 p-1 rounded text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    ))}
                  </div>

                  <div className="rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-3 space-y-2.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                        Destination :
                      </span>
                      <label className="flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-200 cursor-pointer">
                        <input
                          type="radio"
                          name="macro-destination"
                          checked={!hasExistingGraph || mode === 'replace'}
                          disabled={!hasExistingGraph}
                          onChange={() => setMode('replace')}
                          className="accent-emerald-600"
                        />
                        Remplacer le graphe actuel
                      </label>
                      <label
                        className={`flex items-center gap-1.5 text-xs cursor-pointer ${
                          hasExistingGraph
                            ? 'text-slate-700 dark:text-slate-200'
                            : 'text-slate-400 cursor-not-allowed'
                        }`}
                      >
                        <input
                          type="radio"
                          name="macro-destination"
                          checked={hasExistingGraph && mode === 'insert'}
                          disabled={!hasExistingGraph}
                          onChange={() => setMode('insert')}
                          className="accent-emerald-600"
                        />
                        Ajouter à la suite du graphe ({existingNodeCount} étape(s))
                      </label>
                    </div>
                    <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={addPause}
                        onChange={(e) => setAddPause(e.target.checked)}
                        className="accent-emerald-600"
                      />
                      Ajouter une Validation manuelle avant la macro
                      {destructiveCount > 0 ? ' (recommandé : commandes destructives)' : ''}
                    </label>
                  </div>
                </>
              )}
            </>
          )}
        </div>

        <div className="px-5 py-3 bg-slate-50 dark:bg-slate-950 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
            {phase === 'idle'
              ? 'La génération ne lance aucune exécution AutoCAD.'
              : phase === 'recording'
                ? 'Effectuez vos commandes dans AutoCAD, puis arrêtez l’enregistrement.'
                : 'Le workflow généré reste un brouillon éditable : testez-le en Simulation.'}
          </p>
          <div className="flex items-center gap-2 shrink-0">
            {phase === 'idle' && (
              <>
                <button
                  type="button"
                  onClick={handleClose}
                  className="px-3.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  Fermer
                </button>
                <button
                  type="button"
                  onClick={() => void startRecording()}
                  disabled={isStarting}
                  className="px-3.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
                >
                  {isStarting ? (
                    <Loader2 size={12} className="animate-spin" />
                  ) : (
                    <Radio size={12} />
                  )}
                  {isStarting ? 'Démarrage…' : 'Démarrer l’enregistrement'}
                </button>
              </>
            )}
            {phase === 'recording' && (
              <button
                type="button"
                onClick={stopRecording}
                className="px-3.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Square size={12} />
                Arrêter
              </button>
            )}
            {phase === 'review' && (
              <>
                <button
                  type="button"
                  onClick={handleClose}
                  className="px-3.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  Annuler
                </button>
                <button
                  type="button"
                  onClick={handleGenerate}
                  disabled={includedRows.length === 0}
                  className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <Play size={12} />
                  Générer le workflow ({includedRows.length + (addPause && includedRows.length > 0 ? 1 : 0)} étape(s))
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
