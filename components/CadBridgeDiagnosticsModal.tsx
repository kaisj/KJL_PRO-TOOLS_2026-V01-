import React, { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Activity,
  AlertTriangle,
  Check,
  CheckCircle2,
  ClipboardCopy,
  FolderSearch,
  Loader2,
  Play,
  RefreshCw,
  ShieldAlert,
  X,
  XCircle,
} from 'lucide-react';
import { CADService } from '../bridge';
import type {
  CadBridgeBundleInfo,
  CadBridgeCheckStatus,
  CadBridgeDiagnosticsResponse,
} from '../bridge';
import { getErrorMessage } from '../utils/errors';

interface CadBridgeDiagnosticsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

interface SelfTestResult {
  success: boolean;
  passed?: number;
  failed?: number;
  warnings?: number;
  skipped?: number;
  steps?: Array<{ name: string; status: string; message?: string; details?: string }>;
}

const formatTimestamp = (iso?: string): string => {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleTimeString('fr-FR', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
};

const renderCheckIcon = (status: CadBridgeCheckStatus) => {
  switch (status) {
    case 'pass':
      return <CheckCircle2 size={16} className="text-emerald-600 dark:text-emerald-400 shrink-0" />;
    case 'warn':
      return <AlertTriangle size={16} className="text-amber-600 dark:text-amber-400 shrink-0" />;
    case 'fail':
      return <XCircle size={16} className="text-red-600 dark:text-red-400 shrink-0" />;
    default:
      return <Activity size={16} className="text-slate-500 dark:text-slate-400 shrink-0" />;
  }
};

const bundleStatusMeta = (status: CadBridgeBundleInfo['status']) => {
  switch (status) {
    case 'conflict':
      return {
        label: 'CONFLIT',
        className: 'text-red-600 dark:text-red-400',
        rowClass: 'bg-red-50/70 dark:bg-red-950/25',
      };
    case 'warning':
      return {
        label: 'ATTENTION',
        className: 'text-amber-600 dark:text-amber-400',
        rowClass: 'bg-amber-50/60 dark:bg-amber-950/20',
      };
    case 'primary':
      return {
        label: 'PRINCIPAL',
        className: 'text-emerald-600 dark:text-emerald-400',
        rowClass: '',
      };
    default:
      return {
        label: 'OK',
        className: 'text-slate-500 dark:text-slate-400',
        rowClass: '',
      };
  }
};

const buildTextReport = (report: CadBridgeDiagnosticsResponse): string => {
  const lines: string[] = [
    `KJL Pro Tools 2026 — Diagnostic Bridge CAD (${formatTimestamp(report.timestamp)})`,
    `Plateforme : ${report.platform} | État global : ${report.overallStatus.toUpperCase()}`,
    '',
    '=== Synthèse ===',
    ...report.checks.map((c) => `[${c.status.toUpperCase()}] ${c.label} : ${c.detail} (${c.hint})`),
    '',
    '=== Port 5055 ===',
    `URL : ${report.portProbe.url}`,
    `Joignable : ${report.portProbe.reachable ? 'Oui' : 'Non'} | HTTP : ${report.portProbe.httpStatus ?? '—'} | Latence : ${report.portProbe.latencyMs} ms`,
    `Jeton local présent : ${report.portProbe.tokenPresent ? 'Oui' : 'Non'}`,
  ];
  if (report.portProbe.error) lines.push(`Erreur : ${report.portProbe.error}`);

  lines.push(
    '',
    '=== Plugin .NET ===',
    `AutoCAD actif : ${report.plugin.cadRunning ? 'Oui' : 'Non'} | Plugin chargé : ${report.plugin.loaded ? 'Oui' : 'Non'}`,
    `État : ${report.plugin.cadState} | Port : ${report.plugin.activePort} | PID : ${report.plugin.activePid || '—'}`,
    `Dessin actif : ${report.plugin.activeDocument || '—'} | Version : ${report.plugin.autocadVersion || '—'}`,
  );

  lines.push('', '=== Bundles AutoCAD ===');
  if (!report.bundleScan.platformSupported) {
    lines.push(report.bundleScan.message || 'Scan non disponible hors Windows.');
  } else if (report.bundleScan.bundles.length === 0) {
    lines.push('Aucun bundle .bundle détecté.');
  } else {
    for (const b of report.bundleScan.bundles) {
      lines.push(`[${b.status.toUpperCase()}] ${b.folderName} (${b.source}) — ${b.reason}`);
    }
  }

  if (report.recommendations.length > 0) {
    lines.push('', '=== Actions recommandées ===');
    for (const rec of report.recommendations) {
      lines.push(`- [${rec.severity.toUpperCase()}] ${rec.title} : ${rec.action}`);
    }
  }
  return lines.join('\n');
};

const CadBridgeDiagnosticsModal: React.FC<CadBridgeDiagnosticsModalProps> = ({
  isOpen,
  onClose,
}) => {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<CadBridgeDiagnosticsResponse | null>(null);
  const [selfTestLoading, setSelfTestLoading] = useState(false);
  const [selfTestError, setSelfTestError] = useState<string | null>(null);
  const [selfTestResult, setSelfTestResult] = useState<SelfTestResult | null>(null);
  const [copied, setCopied] = useState(false);

  const runDiagnostics = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await CADService.getBridgeDiagnostics();
      setReport(data);
    } catch (err) {
      setError(getErrorMessage(err, 'Impossible d’exécuter le diagnostic du bridge CAD.'));
    } finally {
      setLoading(false);
    }
  }, []);

  const runFullSelfTest = useCallback(async () => {
    setSelfTestLoading(true);
    setSelfTestError(null);
    try {
      const data = await CADService.runConnectionTest();
      setSelfTestResult(data);
    } catch (err) {
      setSelfTestError(getErrorMessage(err, 'Le test de connexion complet a échoué.'));
    } finally {
      setSelfTestLoading(false);
    }
  }, []);

  const copyReport = useCallback(async () => {
    if (!report) return;
    try {
      await navigator.clipboard.writeText(buildTextReport(report));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }, [report]);

  useEffect(() => {
    if (!isOpen) return;
    runDiagnostics();
    setSelfTestResult(null);
    setSelfTestError(null);
    setCopied(false);
  }, [isOpen, runDiagnostics]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen || typeof document === 'undefined') return null;

  const overallMeta = !report
    ? {
        label: loading ? 'Analyse en cours…' : 'En attente',
        textClass: 'text-slate-600 dark:text-slate-400',
        icon: <Activity size={20} className="text-slate-500 dark:text-slate-400" />,
      }
    : report.overallStatus === 'healthy'
    ? {
        label: 'Bridge opérationnel',
        textClass: 'text-emerald-600 dark:text-emerald-400',
        icon: <CheckCircle2 size={20} className="text-emerald-600 dark:text-emerald-400" />,
      }
    : report.overallStatus === 'warning'
    ? {
        label: 'Attention requise',
        textClass: 'text-amber-600 dark:text-amber-400',
        icon: <AlertTriangle size={20} className="text-amber-600 dark:text-amber-400" />,
      }
    : {
        label:
          report.bundleScan.conflictCount > 0
            ? 'Conflit détecté'
            : 'Bridge hors ligne ou erreur',
        textClass: 'text-red-600 dark:text-red-400',
        icon: <ShieldAlert size={20} className="text-red-600 dark:text-red-400" />,
      };

  return createPortal(
    <div
      className="fixed inset-0 z-[10000] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm"
      onClick={onClose}
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="cad-bridge-diagnostics-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-4xl max-h-[88vh] flex flex-col rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden text-slate-900 dark:text-slate-100"
      >
        {/* Top Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 border-b border-slate-200 dark:border-slate-800 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="shrink-0">{overallMeta.icon}</div>
            <div className="min-w-0">
              <h2
                id="cad-bridge-diagnostics-title"
                className="text-base font-bold tracking-tight text-slate-900 dark:text-slate-100 truncate"
              >
                Diagnostic Bridge CAD
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2 flex-wrap">
                <span className={`font-semibold ${overallMeta.textClass}`}>
                  {overallMeta.label}
                </span>
                {report && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      {formatTimestamp(report.timestamp)}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{report.platform}</span>
                  </>
                )}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={runFullSelfTest}
              disabled={selfTestLoading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              {selfTestLoading ? (
                <Loader2 size={13} className="animate-spin" />
              ) : (
                <Play size={13} />
              )}
              Test complet
            </button>
            <button
              type="button"
              onClick={copyReport}
              disabled={!report}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              {copied ? (
                <Check size={13} className="text-emerald-600 dark:text-emerald-400" />
              ) : (
                <ClipboardCopy size={13} />
              )}
              {copied ? 'Copié' : 'Copier'}
            </button>
            <button
              type="button"
              onClick={runDiagnostics}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-white dark:text-slate-950 bg-emerald-600 hover:bg-emerald-700 dark:bg-emerald-500 dark:hover:bg-emerald-400 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
              Relancer
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fermer le diagnostic"
              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
          {error && (
            <div className="flex items-start gap-3 p-4 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/60 text-sm text-red-700 dark:text-red-300">
              <XCircle size={18} className="shrink-0 mt-0.5" />
              <div className="flex-1 min-w-0">
                <p className="font-semibold">Erreur de diagnostic</p>
                <p className="text-xs mt-0.5 break-words">{error}</p>
              </div>
              <button
                type="button"
                onClick={runDiagnostics}
                className="text-xs font-semibold underline shrink-0"
              >
                Réessayer
              </button>
            </div>
          )}

          {loading && !report && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {[0, 1, 2, 3].map((idx) => (
                  <div
                    key={idx}
                    className="h-20 rounded-xl bg-slate-100 dark:bg-slate-800/70 animate-pulse"
                  />
                ))}
              </div>
              <div className="h-28 rounded-xl bg-slate-100 dark:bg-slate-800/70 animate-pulse" />
              <div className="h-36 rounded-xl bg-slate-100 dark:bg-slate-800/70 animate-pulse" />
            </div>
          )}

          {report && (
            <>
              {/* 1. Summary Check Strip */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                {report.checks.map((check) => (
                  <div key={check.id} className="p-4 flex flex-col gap-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 truncate">
                        {check.label}
                      </span>
                      {renderCheckIcon(check.status)}
                    </div>
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 tabular-nums leading-snug">
                      {check.detail}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate" title={check.hint}>
                      {check.hint}
                    </p>
                  </div>
                ))}
              </div>

              {/* 2. Actionable Recommendations */}
              {report.recommendations.length > 0 && (
                <section className="space-y-2.5">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Actions recommandées
                  </h3>
                  <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                    {report.recommendations.map((rec, i) => (
                      <div
                        key={`${rec.title}-${i}`}
                        className={`p-3.5 flex items-start gap-3 ${
                          rec.severity === 'error'
                            ? 'bg-red-50/70 dark:bg-red-950/25'
                            : rec.severity === 'warn'
                            ? 'bg-amber-50/60 dark:bg-amber-950/20'
                            : 'bg-slate-50/70 dark:bg-slate-800/40'
                        }`}
                      >
                        {rec.severity === 'error' ? (
                          <ShieldAlert
                            size={16}
                            className="text-red-600 dark:text-red-400 shrink-0 mt-0.5"
                          />
                        ) : rec.severity === 'warn' ? (
                          <AlertTriangle
                            size={16}
                            className="text-amber-600 dark:text-amber-400 shrink-0 mt-0.5"
                          />
                        ) : (
                          <Activity
                            size={16}
                            className="text-slate-500 dark:text-slate-400 shrink-0 mt-0.5"
                          />
                        )}
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                            {rec.title}
                          </p>
                          <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5 leading-relaxed">
                            {rec.action}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* 3. Port 5055 & .NET Plugin Details */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-1 border-t border-slate-200 dark:border-slate-800">
                <section className="space-y-2.5 pt-4">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Port 5055 &amp; Transport local
                  </h3>
                  <dl className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                    <div className="py-2 flex items-center justify-between gap-4">
                      <dt className="text-slate-500 dark:text-slate-400">Endpoint</dt>
                      <dd className="font-mono text-slate-900 dark:text-slate-100 tabular-nums">
                        {report.portProbe.url}/cad/state
                      </dd>
                    </div>
                    <div className="py-2 flex items-center justify-between gap-4">
                      <dt className="text-slate-500 dark:text-slate-400">Réponse HTTP</dt>
                      <dd className="font-mono text-slate-900 dark:text-slate-100 tabular-nums">
                        {report.portProbe.reachable
                          ? `${report.portProbe.httpStatus ?? 200} · ${report.portProbe.latencyMs.toFixed(1)} ms`
                          : `Injoignable (${report.portProbe.latencyMs.toFixed(1)} ms)`}
                      </dd>
                    </div>
                    <div className="py-2 flex items-center justify-between gap-4">
                      <dt className="text-slate-500 dark:text-slate-400">Jeton local</dt>
                      <dd
                        className={`font-semibold ${
                          report.portProbe.tokenPresent
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {report.portProbe.tokenPresent
                          ? `Présent (bridge_token_${report.portProbe.port}.txt)`
                          : 'Absent'}
                      </dd>
                    </div>
                    {report.activePortProbe && (
                      <div className="py-2 flex items-center justify-between gap-4">
                        <dt className="text-slate-500 dark:text-slate-400">
                          Port actif ({report.activePortProbe.port})
                        </dt>
                        <dd className="font-mono text-slate-900 dark:text-slate-100 tabular-nums">
                          {report.activePortProbe.reachable
                            ? `HTTP ${report.activePortProbe.httpStatus ?? 200} · ${report.activePortProbe.latencyMs.toFixed(1)} ms`
                            : 'Injoignable'}
                        </dd>
                      </div>
                    )}
                    <div className="py-2 flex items-center justify-between gap-4">
                      <dt className="text-slate-500 dark:text-slate-400">
                        Instances détectées (5055–5070)
                      </dt>
                      <dd className="font-mono text-slate-900 dark:text-slate-100 tabular-nums">
                        {report.instances.length > 0
                          ? report.instances.map((i) => `:${i.port}`).join(', ')
                          : '0'}
                      </dd>
                    </div>
                  </dl>
                  {report.portProbe.error && (
                    <p className="text-xs text-slate-500 dark:text-slate-400 font-mono break-words pt-1">
                      Détail : {report.portProbe.error}
                    </p>
                  )}
                </section>

                <section className="space-y-2.5 pt-4">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Plugin .NET (KJLProToolsBridge)
                  </h3>
                  <dl className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                    <div className="py-2 flex items-center justify-between gap-4">
                      <dt className="text-slate-500 dark:text-slate-400">Statut</dt>
                      <dd
                        className={`font-semibold ${
                          report.plugin.loaded
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {report.plugin.loaded
                          ? `Chargé (${report.plugin.cadState})`
                          : 'Non chargé'}
                      </dd>
                    </div>
                    <div className="py-2 flex items-center justify-between gap-4">
                      <dt className="text-slate-500 dark:text-slate-400">PID / Port actif</dt>
                      <dd className="font-mono text-slate-900 dark:text-slate-100 tabular-nums">
                        {report.plugin.activePid || '—'} · :{report.plugin.activePort}
                      </dd>
                    </div>
                    <div className="py-2 flex items-center justify-between gap-4">
                      <dt className="text-slate-500 dark:text-slate-400">Version AutoCAD</dt>
                      <dd className="font-mono text-slate-900 dark:text-slate-100">
                        {report.plugin.autocadVersion || '—'}
                      </dd>
                    </div>
                    <div className="py-2 flex items-center justify-between gap-4">
                      <dt className="text-slate-500 dark:text-slate-400">Dessin actif</dt>
                      <dd
                        className="font-medium text-slate-900 dark:text-slate-100 truncate max-w-[220px]"
                        title={report.plugin.documentPath || report.plugin.activeDocument}
                      >
                        {report.plugin.activeDocument || '—'}
                      </dd>
                    </div>
                    <div className="py-2 flex items-center justify-between gap-4">
                      <dt className="text-slate-500 dark:text-slate-400">Commandes actives</dt>
                      <dd className="font-mono text-slate-900 dark:text-slate-100 truncate max-w-[220px]">
                        {report.plugin.activeCommands.length > 0
                          ? report.plugin.activeCommands.join(', ')
                          : report.plugin.isSaving
                          ? 'Enregistrement…'
                          : 'Aucune'}
                      </dd>
                    </div>
                  </dl>
                  {report.plugin.watchdogError && (
                    <p className="text-xs text-amber-700 dark:text-amber-400 break-words pt-1">
                      Watchdog : {report.plugin.watchdogError}
                    </p>
                  )}
                </section>
              </div>

              {/* 4. AutoCAD Bundles & Conflict Detection */}
              <section className="space-y-3 pt-4 border-t border-slate-200 dark:border-slate-800">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-2">
                    <FolderSearch size={14} />
                    Bundles AutoCAD &amp; détection de conflits
                  </h3>
                  {report.bundleScan.platformSupported && (
                    <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {report.bundleScan.totalCount} bundle(s) ·{' '}
                      <span
                        className={
                          report.bundleScan.conflictCount > 0
                            ? 'text-red-600 dark:text-red-400 font-semibold'
                            : ''
                        }
                      >
                        {report.bundleScan.conflictCount} conflit(s)
                      </span>
                    </span>
                  )}
                </div>

                {!report.bundleScan.platformSupported ? (
                  <p className="text-xs text-slate-600 dark:text-slate-400 py-3 px-4 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800">
                    {report.bundleScan.message ||
                      'Le scan des dossiers Autodesk ApplicationPlugins est actif uniquement sous Windows.'}{' '}
                    Sur votre poste Windows, il détecte automatiquement{' '}
                    <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                      KJL_plan_dashboard.bundle
                    </span>
                    , les doublons{' '}
                    <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                      KJLProTools*.bundle
                    </span>{' '}
                    et tout autre plugin KJL concurrent.
                  </p>
                ) : (
                  <>
                    <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 space-y-1">
                      {report.bundleScan.scannedDirs.map((dir) => (
                        <div key={dir.path} className="flex items-center justify-between gap-2">
                          <span className="truncate" title={dir.path}>
                            [{dir.source}] {dir.path}
                          </span>
                          <span className="shrink-0 tabular-nums">
                            {dir.exists ? `${dir.bundleCount} bundle(s)` : 'Absent'}
                          </span>
                        </div>
                      ))}
                    </div>

                    {report.bundleScan.bundles.length === 0 ? (
                      <p className="text-xs text-slate-500 dark:text-slate-400 py-4 text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
                        Aucun dossier <span className="font-mono">.bundle</span> détecté dans
                        ApplicationPlugins. Exécutez{' '}
                        <span className="font-mono font-semibold">npm run deploy:plugin</span> pour
                        installer KJLProToolsBridge.
                      </p>
                    ) : (
                      <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead>
                            <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                              <th className="py-2.5 px-3 font-semibold">Bundle</th>
                              <th className="py-2.5 px-3 font-semibold">Statut</th>
                              <th className="py-2.5 px-3 font-semibold">Version / Séries</th>
                              <th className="py-2.5 px-3 font-semibold">DLL / Startup</th>
                              <th className="py-2.5 px-3 font-semibold">Diagnostic</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                            {report.bundleScan.bundles.map((bundle) => {
                              const meta = bundleStatusMeta(bundle.status);
                              return (
                                <tr key={`${bundle.source}-${bundle.path}`} className={meta.rowClass}>
                                  <td className="py-2.5 px-3 align-top">
                                    <p className="font-mono font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                                      {bundle.folderName}
                                    </p>
                                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                      {bundle.source}
                                    </p>
                                  </td>
                                  <td className="py-2.5 px-3 align-top whitespace-nowrap">
                                    <span className={`font-bold tracking-wide ${meta.className}`}>
                                      {meta.label}
                                    </span>
                                  </td>
                                  <td className="py-2.5 px-3 align-top font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                                    <div>{bundle.appVersion || '—'}</div>
                                    {bundle.seriesRanges.length > 0 && (
                                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                        {bundle.seriesRanges.join(', ')}
                                      </div>
                                    )}
                                  </td>
                                  <td className="py-2.5 px-3 align-top text-slate-600 dark:text-slate-300 whitespace-nowrap">
                                    <div className="tabular-nums">
                                      {bundle.hasDll ? `${bundle.dlls.length} DLL` : 'Aucune DLL'}
                                    </div>
                                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                      {bundle.loadOnStartup ? 'Auto-load' : 'Manuel'}
                                    </div>
                                  </td>
                                  <td className="py-2.5 px-3 align-top text-slate-600 dark:text-slate-300 leading-relaxed min-w-[200px]">
                                    {bundle.reason}
                                    {bundle.parseError && (
                                      <p className="text-[11px] text-amber-600 dark:text-amber-400 mt-0.5">
                                        XML : {bundle.parseError}
                                      </p>
                                    )}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </>
                )}
              </section>

              {/* 5. Optional On-Demand Self-Test Results */}
              {(selfTestError || selfTestResult) && (
                <section className="space-y-2.5 pt-4 border-t border-slate-200 dark:border-slate-800">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Résultat du test de connexion complet
                    </h3>
                    {selfTestResult && (
                      <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {selfTestResult.passed ?? 0} OK · {selfTestResult.failed ?? 0} échec ·{' '}
                        {selfTestResult.warnings ?? 0} alerte · {selfTestResult.skipped ?? 0} ignoré
                      </span>
                    )}
                  </div>

                  {selfTestError ? (
                    <p className="text-xs text-red-600 dark:text-red-400">{selfTestError}</p>
                  ) : (
                    selfTestResult?.steps && (
                      <div className="divide-y divide-slate-100 dark:divide-slate-800/80 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden text-xs">
                        {selfTestResult.steps.map((step, i) => {
                          const s = step.status.toUpperCase();
                          const color =
                            s === 'PASS'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : s === 'FAIL'
                              ? 'text-red-600 dark:text-red-400'
                              : s === 'WARN'
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-slate-500 dark:text-slate-400';
                          return (
                            <div
                              key={`${step.name}-${i}`}
                              className="py-2 px-3 flex items-start justify-between gap-4"
                            >
                              <div className="min-w-0">
                                <span className="font-semibold text-slate-900 dark:text-slate-100">
                                  {step.name}
                                </span>
                                {step.message && (
                                  <span className="text-slate-500 dark:text-slate-400">
                                    {' '}
                                    — {step.message}
                                  </span>
                                )}
                              </div>
                              <span className={`font-mono font-bold shrink-0 ${color}`}>{s}</span>
                            </div>
                          );
                        })}
                      </div>
                    )
                  )}
                </section>
              )}
            </>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
};

export default CadBridgeDiagnosticsModal;
