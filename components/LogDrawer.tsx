
import React, { useRef, useEffect, useState } from 'react';
import { X, Trash2, Clock, CheckCircle2, AlertCircle, Info, Copy, Download, AlertTriangle, Play, RefreshCw, Terminal, FileSpreadsheet } from 'lucide-react';
import { CADService } from '../bridge.ts';
import { useToast } from './ToastContext.tsx';

export interface LogEntry {
  id: string;
  timestamp: string;
  isoTimestamp?: string;
  documentName?: string;
  message: string;
  type: 'info' | 'success' | 'error' | 'warning';
  source?: 'frontend' | 'backend' | 'system' | 'ui';
  // Propriétés supplémentaires pour les logs backend CAD
  layer?: string;
  level?: string;
  metadata?: Record<string, unknown>;
}

interface LogDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  logs: LogEntry[];
  onClear: () => void;
  activeFile?: string;
}

const escapeCsvCell = (raw: unknown): string => {
  const str = raw === null || raw === undefined ? '' : String(raw);
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (/[",\r\n;]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
};

const buildCsvContent = (headers: string[], rows: unknown[][]): string => {
  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) => row.map(escapeCsvCell).join(',')),
  ];
  return `\uFEFF${lines.join('\r\n')}`;
};

const sanitizeFileSlug = (name?: string): string => {
  if (!name) return 'global';
  const base = name.split(/[/\\]/).pop() || name;
  const stem = base.replace(/\.[^/.]+$/, '');
  const slug = stem.replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40);
  return slug || 'global';
};

const LogDrawer: React.FC<LogDrawerProps> = ({ isOpen, onClose, logs, onClear, activeFile }) => {
  const { addToast } = useToast();
  const scrollRef = useRef<HTMLDivElement>(null);
  const [isRunningTest, setIsRunningTest] = useState(false);
  const [testResult, setTestResult] = useState<any>(null);
  const [showComLogs, setShowComLogs] = useState(false);
  const [comLogs, setComLogs] = useState<LogEntry[]>([]);
  const [comLogsError, setComLogsError] = useState<string | null>(null);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [logs, isOpen, comLogs]);

  const handleFetchCOMLogs = async () => {
    setComLogsError(null);
    try {
      const res = await CADService.getCADLogs(150) as { success?: boolean; logs?: LogEntry[] };
      if (res && Array.isArray(res.logs)) {
        setComLogs(res.logs);
        setShowComLogs(true);
      }
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      setComLogsError(message);
      setShowComLogs(true);
      console.warn("Error fetching CAD COM logs:", e);
    }
  };

  const handleRunTest = async () => {
    setIsRunningTest(true);
    setTestResult(null);
    try {
      const res = await CADService.runConnectionTest() as { success: boolean; message?: string; steps?: Array<{ name: string; status: string; message?: string }> };
      setTestResult(res);
      handleFetchCOMLogs();
    } catch (e: unknown) {
      setTestResult({ success: false, message: e instanceof Error ? e.message : String(e) });
    } finally {
      setIsRunningTest(false);
    }
  };

  const triggerFileDownload = (content: string, mimeType: string, filename: string) => {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleCopy = async () => {
    const text = showComLogs
      ? comLogs
          .map((l: LogEntry) => `[${l.timestamp || ''}] [${l.layer || 'CAD'}] [${String(l.level || 'info').toUpperCase()}] ${l.message || ''}`)
          .join('\n')
      : logs
          .map((l) => `[${l.isoTimestamp || l.timestamp}] [${l.source || 'system'}] [${l.type.toUpperCase()}] ${l.message}`)
          .join('\n');
    if (!text) {
      addToast('Aucun log à copier.', 'info');
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      addToast('Journal copié dans le presse-papiers.', 'success');
    } catch {
      addToast('Impossible de copier dans le presse-papiers.', 'error');
    }
  };

  const handleDownload = () => {
    const dateStamp = new Date().toISOString().split('T')[0];
    const projectSlug = sanitizeFileSlug(activeFile);
    if (showComLogs) {
      if (comLogs.length === 0) {
        addToast('Aucun log COM à exporter.', 'info');
        return;
      }
      const text = comLogs
        .map((l: LogEntry) => `[${l.timestamp || ''}] [${l.layer || 'CAD'}] [${String(l.level || 'info').toUpperCase()}] ${l.message || ''}${l.metadata && Object.keys(l.metadata).length > 0 ? ' | ' + JSON.stringify(l.metadata) : ''}`)
        .join('\n');
      triggerFileDownload(text, 'text/plain;charset=utf-8', `kjl-com-logs-${projectSlug}-${dateStamp}.txt`);
      addToast(`Journal COM exporté (${comLogs.length} entrées).`, 'success');
      return;
    }
    if (logs.length === 0) {
      addToast('Aucun événement système à exporter.', 'info');
      return;
    }
    const text = logs
      .map((l) => `[${l.isoTimestamp || l.timestamp}] [${l.documentName || activeFile || 'global'}] [${l.source || 'system'}] [${l.type.toUpperCase()}] ${l.message}`)
      .join('\n');
    triggerFileDownload(text, 'text/plain;charset=utf-8', `kjl-logs-${projectSlug}-${dateStamp}.txt`);
    addToast(`Journal système exporté (${logs.length} entrées).`, 'success');
  };

  const handleExportCSV = () => {
    const dateStamp = new Date().toISOString().split('T')[0];
    const projectSlug = sanitizeFileSlug(activeFile);

    if (showComLogs) {
      if (comLogs.length === 0) {
        addToast('Aucun log COM à exporter en CSV.', 'info');
        return;
      }
      const headers = ['Horodatage', 'Dessin CAD', 'Couche', 'Niveau', 'Message', 'Métadonnées'];
      const rows = comLogs.map((l: LogEntry) => [
        l.timestamp || '',
        activeFile || '',
        l.layer || 'CAD',
        String(l.level || 'info').toUpperCase(),
        l.message || '',
        l.metadata && Object.keys(l.metadata).length > 0 ? JSON.stringify(l.metadata) : '',
      ]);
      const csv = buildCsvContent(headers, rows);
      triggerFileDownload(csv, 'text/csv;charset=utf-8;', `kjl-audit-com-${projectSlug}-${dateStamp}.csv`);
      addToast(`Export CSV COM téléchargé (${comLogs.length} entrées).`, 'success');
      return;
    }

    if (logs.length === 0) {
      addToast('Aucun log système à exporter en CSV.', 'info');
      return;
    }
    const headers = ['Date ISO', 'Heure locale', 'Dessin CAD', 'Source', 'Niveau', 'Message'];
    const rows = logs.map((l) => [
      l.isoTimestamp || '',
      l.timestamp,
      l.documentName || activeFile || '',
      l.source || 'system',
      l.type.toUpperCase(),
      l.message,
    ]);
    const csv = buildCsvContent(headers, rows);
    triggerFileDownload(csv, 'text/csv;charset=utf-8;', `kjl-audit-systeme-${projectSlug}-${dateStamp}.csv`);
    addToast(`Export CSV téléchargé (${logs.length} entrées).`, 'success');
  };

  if (!isOpen) return null;

  const bridgeStatus = isRunningTest
    ? 'Bridge COM : test en cours…'
    : testResult !== null
      ? testResult.success === true
        ? `Bridge COM & SendCommand : test réussi (${testResult.passed ?? 0} PASS / ${testResult.failed ?? 0} FAIL)`
        : `Bridge COM & SendCommand : test échoué${testResult.message ? ` — ${String(testResult.message)}` : ''}`
      : comLogsError
        ? `Bridge COM : ${comLogsError}`
        : 'Bridge COM : statut non testé';

  return (
    <div className="absolute right-16 top-0 bottom-0 w-[420px] bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 shadow-2xl z-30 animate-in slide-in-from-right duration-300 flex flex-col">
      <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50 dark:bg-slate-950/40">
        <div className="flex items-center gap-2">
          <Clock size={16} className="text-emerald-500" />
          <h3 className="text-xs font-black text-slate-900 dark:text-white uppercase tracking-widest">
            {showComLogs ? "Journal COM / AutoCAD" : "Journal Système"}
          </h3>
        </div>
        <div className="flex items-center gap-1">
          <button 
            onClick={() => setShowComLogs(!showComLogs)} 
            className={`p-1.5 rounded-lg text-xs font-bold flex items-center gap-1 transition-colors ${
              showComLogs ? 'bg-purple-500/20 text-purple-400' : 'text-slate-500 hover:text-purple-400'
            }`} 
            title="Basculer vers les logs COM AutoCAD"
          >
            <Terminal size={14} />
            <span className="text-[10px]">{showComLogs ? "Système" : "COM"}</span>
          </button>
          <button onClick={handleCopy} className="p-1.5 text-slate-500 hover:text-blue-500 dark:hover:text-blue-400 transition-colors" title="Copier le journal">
            <Copy size={15} />
          </button>
          <button
            onClick={handleExportCSV}
            className="px-1.5 py-1 rounded-lg text-slate-500 hover:text-emerald-600 dark:hover:text-emerald-400 hover:bg-emerald-500/10 transition-colors flex items-center gap-1"
            title="Exporter les logs d'activité au format CSV (Audit)"
          >
            <FileSpreadsheet size={14} />
            <span className="text-[10px] font-black">CSV</span>
          </button>
          <button onClick={handleDownload} className="p-1.5 text-slate-500 hover:text-emerald-500 dark:hover:text-emerald-400 transition-colors" title="Enregistrer le journal (.txt)">
            <Download size={15} />
          </button>
          <button onClick={onClear} className="p-1.5 text-slate-500 hover:text-red-500 dark:hover:text-red-400 transition-colors" title="Effacer tout">
            <Trash2 size={15} />
          </button>
          <button onClick={onClose} className="p-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-white transition-colors">
            <X size={16} />
          </button>
        </div>
      </div>

      {/* Diagnostic Banner */}
      <div className="p-3 bg-slate-100 dark:bg-slate-950/80 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Terminal size={14} className="text-blue-500" />
          <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300">Test Insertion CAD</span>
        </div>
        <div className="flex items-center gap-2">
          {showComLogs && (
            <button
              onClick={handleFetchCOMLogs}
              className="px-2 py-1 bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 text-[10px] font-bold rounded flex items-center gap-1 text-slate-600 dark:text-slate-300 transition-colors"
            >
              <RefreshCw size={11} />
              Actualiser
            </button>
          )}
          <button
            onClick={handleRunTest}
            disabled={isRunningTest}
            className="px-2.5 py-1 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-[10px] font-bold text-white rounded flex items-center gap-1 shadow-sm transition-colors"
          >
            {isRunningTest ? <RefreshCw size={11} className="animate-spin" /> : <Play size={11} />}
            Lancer Diag
          </button>
        </div>
      </div>

      {testResult && (
        <div className={`p-3 text-[11px] border-b ${
          testResult.success 
            ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300' 
            : 'bg-amber-500/10 border-amber-500/30 text-amber-700 dark:text-amber-300'
        }`}>
          <div className="flex items-center justify-between font-bold mb-1">
            <span>Diagnostic: {testResult.success ? "RÉUSSI" : "PARTIEL / ATTENTION"}</span>
            <span>{testResult.passed || 0} PASS / {testResult.failed || 0} FAIL</span>
          </div>
          {testResult.steps && (
            <div className="space-y-1 mt-1 max-h-24 overflow-y-auto custom-scrollbar">
              {testResult.steps.map((s: { name: string; status: string; message?: string }, idx: number) => (
                <div key={idx} className="flex items-center justify-between text-[10px]">
                  <span>{s.name}</span>
                  <span className={s.status === 'PASS' ? 'text-emerald-500 font-bold' : s.status === 'FAIL' ? 'text-red-500 font-bold' : 'text-slate-400'}>
                    [{s.status}]
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <div ref={scrollRef} className="flex-1 overflow-y-auto p-4 space-y-3 custom-scrollbar">
        {showComLogs ? (
          comLogsError ? (
            <div className="h-full flex flex-col items-center justify-center text-red-500 dark:text-red-400 gap-2 px-4 text-center">
              <AlertCircle size={32} />
              <p className="text-[10px] font-black uppercase tracking-widest">Impossible de charger les logs COM</p>
              <p className="text-[10px] break-words">{comLogsError}</p>
            </div>
          ) : comLogs.length > 0 ? (
            comLogs.map((log: LogEntry, idx: number) => (
              <div key={idx} className="p-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg space-y-1 font-mono text-[10px]">
                <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
                  <span>{log.timestamp}</span>
                  <span className={`px-1 py-0.2 rounded text-[9px] font-bold uppercase ${
                    log.level === 'error' ? 'bg-red-500/20 text-red-400' :
                    log.level === 'warn' ? 'bg-amber-500/20 text-amber-400' :
                    log.level === 'success' ? 'bg-emerald-500/20 text-emerald-400' :
                    log.level === 'call' ? 'bg-blue-500/20 text-blue-400' :
                    'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                  }`}>
                    {log.level}
                  </span>
                </div>
                <div className="text-slate-700 dark:text-slate-200">[{log.layer}] {log.message}</div>
                {log.metadata && Object.keys(log.metadata).length > 0 && (
                  <pre className="text-[9px] text-slate-600 dark:text-slate-400 bg-white dark:bg-slate-950 p-1.5 rounded overflow-x-auto">
                    {JSON.stringify(log.metadata, null, 2)}
                  </pre>
                )}
              </div>
            ))
          ) : (
            <div className="h-full flex flex-col items-center justify-center text-slate-400 dark:text-slate-700 opacity-50 select-none">
              <Terminal size={36} className="mb-2" />
              <p className="text-[10px] font-black uppercase tracking-widest">Aucun log COM enregistré</p>
              <button onClick={handleFetchCOMLogs} className="mt-2 text-xs text-blue-400 underline">Charger les logs</button>
            </div>
          )
        ) : (
          logs.length > 0 ? (
            logs.map((log) => (
              <div key={log.id} className="p-3 bg-slate-50 dark:bg-slate-950/50 border border-slate-200 dark:border-slate-800/50 rounded-xl space-y-1.5 group hover:border-slate-300 dark:hover:border-slate-700 transition-all">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="text-[9px] font-bold text-slate-500 mono uppercase">{log.timestamp}</span>
                    <span className={`text-[8px] px-1.5 py-0.5 rounded uppercase font-bold tracking-wider ${
                      log.source === 'frontend' ? 'bg-blue-500/10 text-blue-600 dark:text-blue-400' :
                      log.source === 'backend' ? 'bg-purple-500/10 text-purple-600 dark:text-purple-400' :
                      log.source === 'ui' ? 'bg-pink-500/10 text-pink-600 dark:text-pink-400' :
                      'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                    }`}>
                      {log.source || 'system'}
                    </span>
                  </div>
                  {log.type === 'success' && <CheckCircle2 size={12} className="text-emerald-500" />}
                  {log.type === 'error' && <AlertCircle size={12} className="text-red-500" />}
                  {log.type === 'warning' && <AlertTriangle size={12} className="text-amber-500" />}
                  {log.type === 'info' && <Info size={12} className="text-blue-500" />}
                </div>
                <p className={`text-[11px] leading-relaxed font-medium ${
                  log.type === 'success' ? 'text-emerald-600 dark:text-emerald-400' : 
                  log.type === 'error' ? 'text-red-600 dark:text-red-400' : 
                  log.type === 'warning' ? 'text-amber-600 dark:text-amber-400' : 'text-slate-700 dark:text-slate-300'
                }`}>
                  {log.message}
                </p>
              </div>
            ))
          ) : (
            <div className="h-full flex flex-col items-center justify-center text-slate-400 dark:text-slate-700 opacity-50 dark:opacity-20 select-none">
               <Clock size={40} className="mb-2" />
               <p className="text-[10px] font-black uppercase tracking-widest">Aucun événement</p>
            </div>
          )
        )}
      </div>

      <div className="p-3 bg-slate-50 dark:bg-slate-950/20 border-t border-slate-200 dark:border-slate-800 flex justify-between items-center gap-3 text-[9px] text-slate-500 font-bold uppercase tracking-wider">
         <span className="shrink-0">Moteur KJL Pro 2026</span>
         <span className="truncate text-right" title={bridgeStatus}>{bridgeStatus}</span>
      </div>
    </div>
  );
};

export default LogDrawer;
