import { getErrorMessage } from '../../utils/errors';
import React, { useState } from 'react';
import {
  Sparkles,
  Activity,
  Eraser,
  Ruler,
  Layers2,
  Loader2,
  CheckCircle2,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  AlertTriangle
} from 'lucide-react';
import { CADService } from '../../bridge';
import { useToast } from '../ToastContext';
import { invalidateBlockPreviewMemory } from '../../utils/blockPreviewLoader';

interface DrawingStats {
  drawing: string;
  entities: number;
  blocks: number;
  xrefs: Array<{ name: string; path: string }>;
}

interface CleanupReport {
  document?: string;
  elapsedMs: number;
  auditRan: boolean;
  auditError?: string | null;
  emptyRemoved: number;
  verticesCleaned: number;
  duplicatesRemoved: number;
  linesMerged: number;
  lockedLayerSkipped: number;
  totalPurged: number;
  breakdown: {
    blocks: number;
    layers: number;
    styles: number;
    regApps: number;
    other: number;
  };
}

const formatDuration = (ms: number): string => {
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
};

const AdvancedTools: React.FC = () => {
  const { addToast } = useToast();

  // Drawing Clean-Up options
  const [runAudit, setRunAudit] = useState(true);
  const [fixErrors, setFixErrors] = useState(true);
  const [runOverkill, setRunOverkill] = useState(true);
  const [runPurge, setRunPurge] = useState(true);
  const [purgeEmpty, setPurgeEmpty] = useState(true);
  const [ignoreLayer, setIgnoreLayer] = useState(false);
  const [ignoreColor, setIgnoreColor] = useState(false);
  const [toleranceStr, setToleranceStr] = useState('0.001');

  const [isCleaning, setIsCleaning] = useState(false);
  const [cleanupReport, setCleanupReport] = useState<CleanupReport | null>(null);
  const [cleanupError, setCleanupError] = useState('');

  // Drawing stats
  const [stats, setStats] = useState<DrawingStats | null>(null);
  const [statsError, setStatsError] = useState('');
  const [isLoadingStats, setIsLoadingStats] = useState(false);

  const handleScanStats = async () => {
    setIsLoadingStats(true);
    setStatsError('');
    try {
      const data = await CADService.getDrawingStats();
      if (data?.error) {
        setStatsError(String(data.error));
        return;
      }
      setStats({
        drawing: typeof data?.drawing === 'string' ? data.drawing : '',
        entities: typeof data?.entities === 'number' ? data.entities : 0,
        blocks: typeof data?.blocks === 'number' ? data.blocks : 0,
        xrefs: Array.isArray(data?.xrefs) ? data.xrefs : []
      });
    } catch (err) {
      setStatsError(getErrorMessage(err));
    } finally {
      setIsLoadingStats(false);
    }
  };

  const hasAnyCleanupAction = runAudit || runOverkill || runPurge || purgeEmpty;

  const handleRunCleanup = async () => {
    if (!hasAnyCleanupAction) {
      addToast('Sélectionnez au moins une opération de nettoyage.', 'error');
      return;
    }

    const parsedTol = Number.parseFloat(toleranceStr.replace(',', '.'));
    const tolerance = Number.isFinite(parsedTol) && parsedTol > 0 ? parsedTol : 0.001;

    setIsCleaning(true);
    setCleanupError('');
    try {
      const res = await CADService.runDrawingCleanup({
        audit: runAudit,
        fixErrors,
        overkill: runOverkill,
        purge: runPurge,
        purgeEmpty,
        ignoreLayer,
        ignoreColor,
        tolerance
      });

      if (!res?.success) {
        const msg = res?.error || 'réponse inattendue';
        setCleanupError(msg);
        addToast(`Nettoyage impossible : ${msg}`, 'error');
        return;
      }

      const report: CleanupReport = {
        document: res.document,
        elapsedMs: typeof res.elapsedMs === 'number' ? res.elapsedMs : 0,
        auditRan: Boolean(res.auditRan),
        auditError: res.auditError ?? null,
        emptyRemoved: res.emptyRemoved ?? 0,
        verticesCleaned: res.verticesCleaned ?? 0,
        duplicatesRemoved: res.duplicatesRemoved ?? 0,
        linesMerged: res.linesMerged ?? 0,
        lockedLayerSkipped: res.lockedLayerSkipped ?? 0,
        totalPurged: res.totalPurged ?? res.purged ?? 0,
        breakdown: {
          blocks: res.breakdown?.blocks ?? 0,
          layers: res.breakdown?.layers ?? 0,
          styles: res.breakdown?.styles ?? 0,
          regApps: res.breakdown?.regApps ?? 0,
          other: res.breakdown?.other ?? 0
        }
      };

      setCleanupReport(report);
      invalidateBlockPreviewMemory();

      const totalFixed =
        report.totalPurged +
        report.duplicatesRemoved +
        report.linesMerged +
        report.emptyRemoved +
        report.verticesCleaned;

      addToast(
        totalFixed > 0
          ? `Nettoyage terminé : ${totalFixed} élément(s) nettoyé(s) ou purgé(s).`
          : 'Nettoyage terminé : le dessin est déjà propre.',
        'success'
      );

      void handleScanStats();
    } catch (err) {
      const msg = getErrorMessage(err);
      setCleanupError(msg);
      addToast(`Nettoyage impossible : ${msg}`, 'error');
    } finally {
      setIsCleaning(false);
    }
  };

  const sectionClass =
    'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-7 shadow-sm relative overflow-hidden transition-all';

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
      <div className="space-y-6">
        <section className={sectionClass}>
          <div className="absolute top-0 right-0 p-6 text-emerald-500/10 pointer-events-none">
            <Sparkles size={110} />
          </div>

          <div className="relative z-10">
            <div className="flex items-start gap-4 mb-6">
              <div className="w-11 h-11 bg-emerald-500/10 rounded-2xl flex items-center justify-center text-emerald-600 dark:text-emerald-400 shrink-0">
                <Eraser size={22} />
              </div>
              <div className="min-w-0">
                <h3 className="text-xl font-bold text-slate-900 dark:text-white">Drawing Clean-Up</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Nettoyage complet du fichier DWG actif : Audit d'erreurs, Overkill géométrique et Purge profonde multi-passes.
                </p>
              </div>
            </div>

            <div className="space-y-2.5 mb-5">
              {/* Audit */}
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-3.5">
                <label className="flex items-start gap-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={runAudit}
                    onChange={(e) => setRunAudit(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 dark:border-slate-700 text-emerald-600 focus:ring-emerald-500"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <ShieldCheck size={14} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
                      <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                        Audit de la base DWG (CONTRÔLE)
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      Détecte les corruptions internes AutoCAD avant et après nettoyage.
                    </p>
                  </div>
                </label>
                {runAudit && (
                  <label className="mt-2.5 pl-7 flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={fixErrors}
                      onChange={(e) => setFixErrors(e.target.checked)}
                      className="h-3.5 w-3.5 rounded border-slate-300 dark:border-slate-700 text-emerald-600 focus:ring-emerald-500"
                    />
                    <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                      Corriger automatiquement les erreurs détectées
                    </span>
                  </label>
                )}
              </div>

              {/* Overkill */}
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-3.5">
                <label className="flex items-start gap-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={runOverkill}
                    onChange={(e) => setRunOverkill(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 dark:border-slate-700 text-emerald-600 focus:ring-emerald-500"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <SlidersHorizontal size={14} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
                      <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                        Overkill géométrique (EPURER)
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      Supprime les doublons exacts, fusionne les lignes colinéaires superposées et optimise les sommets de polylignes.
                    </p>
                  </div>
                </label>

                {(runOverkill || purgeEmpty) && (
                  <div className="mt-3 pt-2.5 pl-7 border-t border-slate-200/70 dark:border-slate-800/80 flex flex-wrap items-center gap-x-5 gap-y-2">
                    <label className="flex items-center gap-2 text-[11px] font-medium text-slate-600 dark:text-slate-300">
                      <span>Tolérance</span>
                      <input
                        type="number"
                        min="0.00001"
                        step="0.001"
                        value={toleranceStr}
                        onChange={(e) => setToleranceStr(e.target.value)}
                        className="w-20 px-2 py-1 text-[11px] font-mono tabular-nums rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 focus:outline-none focus:border-emerald-500"
                      />
                    </label>
                    {runOverkill && (
                      <>
                        <label className="flex items-center gap-1.5 cursor-pointer text-[11px] text-slate-600 dark:text-slate-300">
                          <input
                            type="checkbox"
                            checked={ignoreLayer}
                            onChange={(e) => setIgnoreLayer(e.target.checked)}
                            className="h-3.5 w-3.5 rounded border-slate-300 dark:border-slate-700 text-emerald-600 focus:ring-emerald-500"
                          />
                          Ignorer calque
                        </label>
                        <label className="flex items-center gap-1.5 cursor-pointer text-[11px] text-slate-600 dark:text-slate-300">
                          <input
                            type="checkbox"
                            checked={ignoreColor}
                            onChange={(e) => setIgnoreColor(e.target.checked)}
                            className="h-3.5 w-3.5 rounded border-slate-300 dark:border-slate-700 text-emerald-600 focus:ring-emerald-500"
                          />
                          Ignorer couleur
                        </label>
                      </>
                    )}
                  </div>
                )}
              </div>

              {/* Purge profonde + Entités vides */}
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-3.5 space-y-2.5">
                <label className="flex items-start gap-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={runPurge}
                    onChange={(e) => setRunPurge(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 dark:border-slate-700 text-emerald-600 focus:ring-emerald-500"
                  />
                  <div className="min-w-0 flex-1">
                    <span className="text-xs font-bold text-slate-800 dark:text-slate-100 block">
                      Purge profonde multi-passes (PURGER)
                    </span>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      Blocs imbriqués, calques, styles (texte, cote, MLeader, tableau), types de ligne, RegApps, groupes et matériaux.
                    </p>
                  </div>
                </label>
                <label className="pl-7 flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={purgeEmpty}
                    onChange={(e) => setPurgeEmpty(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-slate-300 dark:border-slate-700 text-emerald-600 focus:ring-emerald-500"
                  />
                  <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                    Supprimer les entités vides ou de longueur nulle (textes vides, lignes/arcs nuls)
                  </span>
                </label>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                onClick={handleRunCleanup}
                disabled={isCleaning || !hasAnyCleanupAction}
                className="px-5 py-3 rounded-2xl text-xs font-black transition-all flex items-center gap-2 whitespace-nowrap shrink-0 bg-emerald-500 hover:bg-emerald-600 dark:hover:bg-emerald-400 text-white dark:text-slate-950 shadow-lg shadow-emerald-500/20 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isCleaning ? <Loader2 className="animate-spin" size={16} /> : <Eraser size={16} />}
                {isCleaning ? 'NETTOYAGE EN COURS...' : 'LANCER LE NETTOYAGE COMPLET'}
              </button>
              <span className="text-[11px] text-slate-400 dark:text-slate-500">
                Les calques verrouillés sont préservés.
              </span>
            </div>

            {cleanupError && (
              <div className="mt-4 p-3 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 text-xs font-medium text-rose-700 dark:text-rose-300 flex items-start gap-2">
                <AlertTriangle size={15} className="shrink-0 mt-0.5" />
                <span className="break-words">{cleanupError}</span>
              </div>
            )}

            {cleanupReport && (
              <div className="mt-5 pt-5 border-t border-slate-200 dark:border-slate-800 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 font-bold text-emerald-600 dark:text-emerald-400">
                    <CheckCircle2 size={15} />
                    <span>Rapport de nettoyage</span>
                    {cleanupReport.document && (
                      <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 font-normal truncate max-w-[200px]">
                        · {cleanupReport.document}
                      </span>
                    )}
                  </div>
                  <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                    {formatDuration(cleanupReport.elapsedMs)}
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800">
                    <span className="text-[10px] font-semibold text-slate-400 uppercase block">Purgés</span>
                    <span className="text-lg font-black text-emerald-600 dark:text-emerald-400 font-mono tabular-nums">
                      {cleanupReport.totalPurged}
                    </span>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800">
                    <span className="text-[10px] font-semibold text-slate-400 uppercase block">Doublons</span>
                    <span className="text-lg font-black text-slate-800 dark:text-slate-100 font-mono tabular-nums">
                      {cleanupReport.duplicatesRemoved}
                    </span>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800">
                    <span className="text-[10px] font-semibold text-slate-400 uppercase block">Lignes fusionnées</span>
                    <span className="text-lg font-black text-slate-800 dark:text-slate-100 font-mono tabular-nums">
                      {cleanupReport.linesMerged}
                    </span>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800">
                    <span className="text-[10px] font-semibold text-slate-400 uppercase block">Vides / Sommets</span>
                    <span className="text-lg font-black text-slate-800 dark:text-slate-100 font-mono tabular-nums">
                      {cleanupReport.emptyRemoved + cleanupReport.verticesCleaned}
                    </span>
                  </div>
                </div>

                <div className="text-[11px] text-slate-500 dark:text-slate-400 space-y-1 tabular-nums">
                  <div>
                    Détail purge : <span className="font-semibold text-slate-700 dark:text-slate-200">{cleanupReport.breakdown.blocks}</span> bloc(s) ·{' '}
                    <span className="font-semibold text-slate-700 dark:text-slate-200">{cleanupReport.breakdown.layers}</span> calque(s) ·{' '}
                    <span className="font-semibold text-slate-700 dark:text-slate-200">{cleanupReport.breakdown.styles}</span> style(s) ·{' '}
                    <span className="font-semibold text-slate-700 dark:text-slate-200">{cleanupReport.breakdown.regApps}</span> RegApp(s) ·{' '}
                    <span className="font-semibold text-slate-700 dark:text-slate-200">{cleanupReport.breakdown.other}</span> autre(s)
                  </div>
                  <div>
                    Géométrie : <span className="font-semibold text-slate-700 dark:text-slate-200">{cleanupReport.emptyRemoved}</span> entité(s) vide(s) ·{' '}
                    <span className="font-semibold text-slate-700 dark:text-slate-200">{cleanupReport.verticesCleaned}</span> sommet(s) redondant(s)
                    {cleanupReport.lockedLayerSkipped > 0 && (
                      <> · <span className="text-amber-600 dark:text-amber-400">{cleanupReport.lockedLayerSkipped} ignorée(s) (calque verrouillé)</span></>
                    )}
                  </div>
                  {cleanupReport.auditRan && (
                    <div className="text-emerald-600 dark:text-emerald-400 font-medium">
                      Audit DWG exécuté ({fixErrors ? 'avec correction automatique' : 'lecture seule'}).
                    </div>
                  )}
                  {cleanupReport.auditError && (
                    <div className="text-amber-600 dark:text-amber-400 font-medium">
                      Avertissement Audit : {cleanupReport.auditError}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </section>

        <section className={sectionClass}>
          <div className="flex items-center gap-4 mb-6">
            <div className="w-10 h-10 bg-blue-500/10 rounded-xl flex items-center justify-center text-blue-600 dark:text-blue-500">
              <Layers2 size={20} />
            </div>
            <h3 className="text-lg font-bold text-slate-900 dark:text-white">XRef Status</h3>
          </div>
          <div className="space-y-3">
            {statsError ? (
              <div className="text-xs font-bold text-rose-600 break-words">Lecture impossible : {statsError}</div>
            ) : stats?.xrefs?.length ? (
              stats.xrefs.map((xref) => (
                <div
                  key={xref.name}
                  className="flex items-center justify-between p-4 bg-slate-50 dark:bg-slate-950 border border-slate-100 dark:border-slate-800 rounded-2xl gap-3"
                >
                  <div className="min-w-0">
                    <span className="text-xs font-bold text-slate-700 dark:text-slate-300 block truncate">{xref.name}</span>
                    {xref.path && <span className="text-[10px] font-mono text-slate-400 block truncate">{xref.path}</span>}
                  </div>
                  <span className="text-[10px] font-black text-emerald-600 dark:text-emerald-500 uppercase shrink-0">LOADED</span>
                </div>
              ))
            ) : (
              <div className="text-xs font-medium text-slate-400">
                {stats ? 'Aucune référence externe dans le dessin actif.' : 'Cliquez sur « Scanner » pour lire le dessin actif.'}
              </div>
            )}
          </div>
        </section>
      </div>

      <div className="space-y-6">
        <section className={sectionClass}>
          <div className="flex items-center gap-4 mb-6">
            <div className="w-10 h-10 bg-amber-500/10 rounded-xl flex items-center justify-center text-amber-600 dark:text-amber-500">
              <Ruler size={20} />
            </div>
            <h3 className="text-lg font-bold text-slate-900 dark:text-white">Auto-Dimension</h3>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">
            Génération des cotes annotatives à partir d'une polyligne réellement sélectionnée dans AutoCAD.
          </p>
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Utilisez l'outil « Polylignes » pour sélectionner la géométrie et insérer les cotes dans le dessin actif.
          </p>
        </section>

        <section className={sectionClass}>
          <div className="flex items-center gap-4 mb-6">
            <div className="w-10 h-10 bg-emerald-500/10 rounded-xl flex items-center justify-center text-emerald-600 dark:text-emerald-500">
              <Activity size={20} />
            </div>
            <h3 className="text-lg font-bold text-slate-900 dark:text-white">Drawing Statistics</h3>
            <button
              onClick={handleScanStats}
              disabled={isLoadingStats}
              className="ml-auto px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-[10px] font-bold uppercase text-slate-600 dark:text-slate-300 hover:border-emerald-500 disabled:opacity-50 flex items-center gap-2 whitespace-nowrap shrink-0"
            >
              <RefreshCw size={13} className={isLoadingStats ? 'animate-spin' : ''} />
              {isLoadingStats ? 'Scan...' : 'Scanner'}
            </button>
          </div>
          {statsError && <div className="mb-4 text-xs font-bold text-rose-600 break-words">{statsError}</div>}
          {!stats && !statsError && (
            <div className="mb-4 text-xs text-slate-400">Aucune lecture lancée. Utilisez le bouton Scanner.</div>
          )}
          <div className="grid grid-cols-2 gap-4">
            <div className="p-4 bg-slate-50 dark:bg-slate-950 rounded-2xl border border-slate-100 dark:border-slate-800 text-center">
              <span className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase block mb-1">Entities</span>
              <span className="text-xl font-black text-emerald-600 dark:text-emerald-400 font-mono tabular-nums">
                {stats?.entities ?? '—'}
              </span>
            </div>
            <div className="p-4 bg-slate-50 dark:bg-slate-950 rounded-2xl border border-slate-100 dark:border-slate-800 text-center">
              <span className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase block mb-1">Block definitions</span>
              <span className="text-xl font-black text-emerald-600 dark:text-emerald-400 font-mono tabular-nums">
                {stats?.blocks ?? '—'}
              </span>
            </div>
          </div>
          {stats?.drawing && <div className="mt-4 text-[10px] font-mono text-slate-400 truncate">Dessin : {stats.drawing}</div>}
        </section>
      </div>
    </div>
  );
};

export default AdvancedTools;
