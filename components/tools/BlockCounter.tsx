import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Search,
  BarChart3,
  Filter,
  FileSpreadsheet,
  RefreshCw,
  Box,
  Loader2,
  ListFilter,
  AlertCircle,
  Target,
  Zap,
  Timer,
  Activity
} from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, ResponsiveContainer, Cell } from 'recharts';
import { CADService, CADHeartbeat } from '../../bridge';
import { useToast } from '../ToastContext';
import { readCachedJSON, writeCachedJSON } from '../../utils/localCache';

type SortKey = 'name' | 'count' | 'type';
type SortOrder = 'asc' | 'desc' | null;
type ScanSource = 'fresh' | 'cache' | 'none';

interface BlockRow {
  name: string;
  count: number;
  type: 'Static' | 'Dynamic';
}

interface BlockCounterProps {
  activeFile?: string;
}

interface SaveFileHandle {
  name: string;
  createWritable(): Promise<{
    write(data: Blob): Promise<void>;
    close(): Promise<void>;
  }>;
}

interface SaveFilePickerOptions {
  suggestedName: string;
  types: Array<{
    description: string;
    accept: Record<string, string[]>;
  }>;
}

type WindowWithSavePicker = Window & {
  showSaveFilePicker?: (options: SaveFilePickerOptions) => Promise<SaveFileHandle>;
};

function normalizeRows(value: unknown): BlockRow[] {
  if (!Array.isArray(value)) return [];
  const byName = new Map<string, BlockRow>();
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const row = item as Record<string, unknown>;
    const name = String(row.name ?? '').trim();
    const count = Number(row.count);
    if (!name || !Number.isFinite(count)) continue;
    const type = row.type === 'Dynamic' ? 'Dynamic' : 'Static';
    const existing = byName.get(name);
    if (existing) existing.count += count;
    else byName.set(name, { name, count, type });
  }
  return [...byName.values()];
}

function readCachedBlocks(cacheKey: string): BlockRow[] | null {
  const parsed = readCachedJSON<unknown>(cacheKey);
  return Array.isArray(parsed) ? normalizeRows(parsed) : null;
}

const BlockCounter: React.FC<BlockCounterProps> = ({ activeFile = '' }) => {
  const { addToast } = useToast();
  const [data, setData] = useState<BlockRow[]>([]);
  const [isScanning, setIsScanning] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<string>('All');
  const [sortConfig, setSortConfig] = useState<{ key: SortKey; order: SortOrder }>({
    key: 'count',
    order: 'desc'
  });
  const [scanStep, setScanStep] = useState<string>('');
  const [scanTimeMs, setScanTimeMs] = useState<number>(0);
  const [scanProgress, setScanProgress] = useState<{ processed: number; total: number }>({ processed: 0, total: 0 });
  const [scanError, setScanError] = useState<string | null>(null);
  const [lastScanType, setLastScanType] = useState<ScanSource>('none');
  const [connected, setConnected] = useState(CADHeartbeat.getState().connected);
  const progressTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const scanStartedAt = useRef<number>(0);
  const [liveElapsedMs, setLiveElapsedMs] = useState<number>(0);

  const cacheKey = useMemo(
    () => `kjl_opt_block_list_${activeFile || 'default'}`,
    [activeFile]
  );

  const cachedCount = useMemo(
    () => readCachedBlocks(cacheKey)?.length ?? 0,
    [cacheKey, data]
  );

  useEffect(() => {
    const unsubscribe = CADHeartbeat.subscribe((state) => setConnected(state.connected));
    return () => {
      unsubscribe();
      if (progressTimer.current) {
        clearInterval(progressTimer.current);
        progressTimer.current = null;
      }
    };
  }, []);

  const stopProgressPolling = () => {
    if (progressTimer.current) {
      clearInterval(progressTimer.current);
      progressTimer.current = null;
    }
  };

  const handleScan = async () => {
    stopProgressPolling();
    setIsScanning(true);
    setScanError(null);
    setScanProgress({ processed: 0, total: 0 });
    setLiveElapsedMs(0);
    scanStartedAt.current = performance.now();
    setScanStep("Lecture des insertions réelles depuis AutoCAD...");
    const start = performance.now();

    // /api/scan_status is served without COM access, so it stays responsive
    // while the scan occupies the AutoCAD worker.
    progressTimer.current = setInterval(() => {
      setLiveElapsedMs(Math.round(performance.now() - scanStartedAt.current));
      CADService.getScanStatus()
        .then((status: any) => {
          if (status && typeof status.processed === 'number') {
            setScanProgress({ processed: status.processed, total: status.total || 0 });
          }
        })
        .catch(() => {
          // Progress is best-effort; the scan result itself carries errors.
        });
    }, 1000);

    try {
      const result = await CADService.scanBlocks();
      const rows = normalizeRows(result);
      if (!Array.isArray(result)) {
        throw new Error("réponse inattendue du serveur AutoCAD");
      }
      setData(rows);
      const write = writeCachedJSON(cacheKey, rows);
      if (!write.ok) {
        addToast(`Scan terminé mais cache local non enregistré : ${write.error}`, "error");
      }
      setLastScanType('fresh');
      const duration = Math.round(performance.now() - start);
      setScanTimeMs(duration);
      addToast(
        `[${activeFile || 'Dessin actif'}] Scan terminé en ${duration} ms (${rows.length} blocs uniques).`,
        "success"
      );
    } catch (e: any) {
      const message = e?.message || String(e);
      // Keep the last real results on screen; never replace them with mocks.
      setScanError(message);
      setLastScanType('none');
      setScanTimeMs(0);
      addToast(`Scan impossible : ${message}`, "error");
    } finally {
      stopProgressPolling();
      setIsScanning(false);
      setScanStep('');
    }
  };

  const handleLoadCache = () => {
    const cached = readCachedBlocks(cacheKey);
    if (!cached) {
      addToast("Aucun cache local pour ce dessin.", "info");
      return;
    }
    setData(cached);
    setScanError(null);
    setLastScanType('cache');
    setScanTimeMs(0);
    addToast(
      `Cache local chargé (${cached.length} blocs) — données non synchronisées avec AutoCAD.`,
      "info"
    );
  };

  // Always scan the live drawing when the tab opens or the active drawing changes.
  useEffect(() => {
    handleScan();
  }, [activeFile, cacheKey]);

  const matchesWildcard = (text: string, pattern: string) => {
    if (!pattern) return true;
    if (!pattern.includes('*') && !pattern.includes('?')) {
      return text.toLowerCase().includes(pattern.toLowerCase());
    }
    const regexPattern = pattern
      .replace(/[.+^${}()|[\]\\]/g, '\\$&')
      .replace(/\*/g, '.*')
      .replace(/\?/g, '.');
    return new RegExp(`^${regexPattern}$`, 'i').test(text);
  };

  const filteredAndSortedData = useMemo(() => {
    let result = [...data];
    if (searchQuery.trim()) {
      result = result.filter((item) => matchesWildcard(item.name, searchQuery.trim()));
    }
    if (typeFilter !== 'All') {
      result = result.filter((item) => item.type === typeFilter);
    }
    if (sortConfig.order) {
      result.sort((a, b) => {
        const valA = a[sortConfig.key];
        const valB = b[sortConfig.key];
        const comp = typeof valA === 'string'
          ? valA.localeCompare(String(valB))
          : Number(valA) - Number(valB);
        return sortConfig.order === 'asc' ? comp : -comp;
      });
    }
    return result;
  }, [data, searchQuery, typeFilter, sortConfig]);

  const handleExport = async () => {
    if (filteredAndSortedData.length === 0) return;
    setIsExporting(true);
    const safeBase = (activeFile || 'blocs').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 60);
    const filename = `${safeBase}_comptage_blocs.xlsx`;
    const savePicker = (window as WindowWithSavePicker).showSaveFilePicker;

    try {
      const fileHandle = savePicker
        ? savePicker.call(window, {
            suggestedName: filename,
            types: [{
              description: "Classeur Excel",
              accept: { "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": [".xlsx"] }
            }]
          })
        : null;

      const selectedFile = fileHandle ? await fileHandle : null;
      const workbook = await CADService.exportCounterXlsx(filteredAndSortedData, activeFile);
      if (selectedFile) {
        const writable = await selectedFile.createWritable();
        await writable.write(workbook);
        await writable.close();
        addToast(`Export XLSX enregistré : ${selectedFile.name || filename}`, "success");
      } else {
        const downloadUrl = URL.createObjectURL(workbook);
        const anchor = document.createElement('a');
        anchor.href = downloadUrl;
        anchor.download = filename;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);
        addToast(`Export XLSX téléchargé : ${filename}`, "success");
      }
    } catch (e: any) {
      if (e?.name === 'AbortError') {
        addToast("Export annulé : aucun fichier enregistré.", "info");
        return;
      }
      addToast(`Export XLSX impossible : ${e?.message || String(e)}`, "error");
    } finally {
      setIsExporting(false);
    }
  };

  const toggleSort = (key: SortKey) => {
    setSortConfig((prev) => {
      if (prev.key === key) {
        return {
          key,
          order: prev.order === 'asc' ? 'desc' : prev.order === 'desc' ? null : 'asc'
        };
      }
      return { key, order: 'asc' };
    });
  };

  const totalQty = filteredAndSortedData.reduce((acc, curr) => acc + curr.count, 0);
  const chartData = [...filteredAndSortedData]
    .sort((a, b) => b.count - a.count)
    .slice(0, 8);

  const sourceLabel =
    lastScanType === 'fresh' ? 'AUTOCAD' : lastScanType === 'cache' ? 'CACHE LOCAL' : '—';

  return (
    <div className="space-y-6 animate-in fade-in duration-500">
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-[2rem] p-6 shadow-lg relative overflow-hidden">
          <p className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest mb-1">
            Total Instances
          </p>
          <p className="text-3xl font-black text-slate-900 dark:text-white mono">{totalQty}</p>
          <Target className="absolute -bottom-4 -right-4 text-emerald-500/5" size={80} />
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-[2rem] p-6 shadow-lg relative overflow-hidden">
          <p className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest mb-1">
            Unique Blocks
          </p>
          <p className="text-3xl font-black text-emerald-600 dark:text-emerald-400 mono">
            {filteredAndSortedData.length}
          </p>
          <Box className="absolute -bottom-4 -right-4 text-emerald-500/5" size={80} />
        </div>
        <div className="md:col-span-2 bg-emerald-500 rounded-[2rem] p-6 shadow-2xl flex flex-col justify-between relative overflow-hidden group">
          <div className="flex items-start justify-between z-10 w-full">
            <div>
              <p className="text-[11px] font-black text-slate-950/60 uppercase tracking-widest mb-1.5 flex items-center gap-1.5 font-sans">
                <Zap size={12} className="text-yellow-350 fill-yellow-350" />
                SCANNER ENGINE
              </p>
              <h4 className="text-lg font-black text-slate-950 flex items-center gap-2">
                {isScanning ? (
                  <span className="animate-pulse">{scanStep || "Scan AutoCAD en cours..."}</span>
                ) : scanError ? (
                  <span className="text-red-700">ERREUR DE SCAN</span>
                ) : data.length > 0 ? (
                  <span>Indexation CAO terminée</span>
                ) : (
                  <span>En attente d'AutoCAD</span>
                )}
              </h4>
              {isScanning && (
                <div className="mt-2 max-w-md">
                  <p className="text-[10px] font-black uppercase tracking-wider text-slate-950/70">
                    {scanProgress.total > 0
                      ? `${scanProgress.processed} / ${scanProgress.total} insertions (${Math.round(scanProgress.processed / scanProgress.total * 100)} %) · ${(liveElapsedMs / 1000).toFixed(0)} s`
                      : `Connexion à AutoCAD... ${(liveElapsedMs / 1000).toFixed(0)} s`}
                  </p>
                  <div className="h-1.5 mt-1.5 w-full bg-slate-950/10 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-slate-950/70 transition-all duration-500"
                      style={{
                        width: scanProgress.total > 0
                          ? `${Math.min(100, scanProgress.processed / scanProgress.total * 100)}%`
                          : '8%'
                      }}
                    />
                  </div>
                </div>
              )}
            </div>

            <button
              onClick={handleScan}
              disabled={isScanning}
              className="bg-slate-950 hover:bg-slate-900 text-white p-3.5 rounded-2xl hover:scale-105 active:scale-95 transition-all shadow-xl disabled:opacity-50 shrink-0"
              title="Relancer le scan réel dans AutoCAD"
            >
              {isScanning ? <Loader2 size={18} className="animate-spin" /> : <RefreshCw size={18} />}
            </button>
          </div>

          <div className="mt-6 pt-3 border-t border-slate-950/10 flex flex-wrap items-center justify-between gap-3 z-10">
            <div className="text-slate-950 font-extrabold text-[10px] uppercase flex flex-wrap items-center gap-2">
              <Timer size={12} />
              <span>{scanTimeMs > 0 ? `${scanTimeMs} ms` : '—'}</span>
              <span className="opacity-40">|</span>
              <span title="Origine des données affichées">SOURCE : {sourceLabel}</span>
              <span className="opacity-40">|</span>
              <span className={connected ? 'text-emerald-800' : 'text-red-700'}>
                {connected ? 'AUTOCAD CONNECTÉ' : 'AUTOCAD DÉCONNECTÉ'}
              </span>
            </div>
            <button
              type="button"
              onClick={handleLoadCache}
              disabled={cachedCount === 0}
              className="px-3 py-1.5 rounded-lg bg-slate-950/10 text-slate-950 text-[9px] font-black uppercase tracking-wider hover:bg-slate-950/20 disabled:opacity-40"
              title="Restaurer explicitement le dernier scan enregistré localement"
            >
              Charger le cache ({cachedCount})
            </button>
          </div>

          <Activity className="absolute -bottom-6 -right-6 text-slate-950/[0.04] pointer-events-none" size={100} />
        </div>
      </div>

      {scanError && (
        <div className="flex items-start gap-3 bg-red-500/10 border border-red-500/30 text-red-600 dark:text-red-400 rounded-2xl px-5 py-4 text-xs font-bold">
          <AlertCircle size={16} className="shrink-0 mt-0.5" />
          <span>
            Scan impossible : {scanError}. Les dernières données réelles restent affichées ; le
            cache local reste disponible via « Charger le cache ».
          </span>
        </div>
      )}

      <div className="bg-white/50 dark:bg-slate-900/50 backdrop-blur-md border border-slate-200 dark:border-slate-800 rounded-[2.5rem] p-4 flex flex-col md:flex-row items-center gap-4 shadow-xl">
        <div className="relative flex-1 group w-full">
          <Search
            size={18}
            className="absolute left-5 top-1/2 -translate-y-1/2 text-slate-400 group-focus-within:text-emerald-500 transition-colors"
          />
          <input
            type="text"
            placeholder="Wildcard Search (*text*)"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-2xl py-3.5 pl-14 pr-12 text-sm font-bold text-slate-800 dark:text-slate-200 outline-none focus:ring-1 focus:ring-emerald-500/50 transition-all"
          />
        </div>
        <div className="flex items-center gap-2 px-5 py-3 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-2xl w-full md:w-auto">
          <Filter size={14} className="text-slate-400" />
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="bg-transparent text-[11px] font-black text-slate-500 dark:text-slate-400 outline-none uppercase tracking-widest cursor-pointer w-full"
          >
            <option value="All">All Types</option>
            <option value="Static">Static</option>
            <option value="Dynamic">Dynamic</option>
          </select>
        </div>
        <button
          onClick={handleExport}
          disabled={isExporting || filteredAndSortedData.length === 0}
          title="Choisir l'emplacement du classeur XLSX"
          className="px-8 py-3.5 bg-slate-900 dark:bg-emerald-500 text-white dark:text-slate-950 rounded-2xl font-black text-[11px] uppercase tracking-widest transition-all shadow-xl active:scale-95 flex items-center gap-3 w-full md:w-auto justify-center disabled:opacity-50"
        >
          {isExporting ? <Loader2 size={18} className="animate-spin" /> : <FileSpreadsheet size={18} />}
          {isExporting ? "Préparation XLSX..." : "Export XLSX"}
        </button>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <div className="xl:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-[2.5rem] overflow-hidden flex flex-col shadow-xl">
          <div className="p-6 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50/50 dark:bg-slate-950/20">
            <h3 className="text-xs font-black text-slate-800 dark:text-slate-100 uppercase tracking-widest flex items-center gap-3">
              <ListFilter size={18} className="text-emerald-500" /> Inventory
            </h3>
            <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">
              {filteredAndSortedData.length} / {data.length} blocs
            </span>
          </div>
          <div className="flex-1 overflow-auto max-h-[600px] custom-scrollbar">
            <table className="w-full text-left">
              <thead className="bg-slate-50 dark:bg-slate-950/50 sticky top-0 z-10">
                <tr className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">
                  <th className="px-8 py-6 cursor-pointer" onClick={() => toggleSort('name')}>
                    Block Name
                  </th>
                  <th className="px-8 py-6 text-center cursor-pointer" onClick={() => toggleSort('count')}>
                    Qty
                  </th>
                  <th className="px-8 py-6 cursor-pointer" onClick={() => toggleSort('type')}>
                    Type
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/30">
                {filteredAndSortedData.map((item) => (
                  <tr key={item.name} className="group hover:bg-emerald-500/[0.03] transition-colors">
                    <td className="px-8 py-5">
                      <span className="text-sm font-bold text-slate-800 dark:text-slate-200">
                        {item.name}
                      </span>
                    </td>
                    <td className="px-8 py-5 text-center">
                      <span className="text-xs font-black text-emerald-600 dark:text-emerald-400 mono">
                        {item.count}
                      </span>
                    </td>
                    <td className="px-8 py-5">
                      <span className="text-[10px] font-black uppercase text-slate-400 dark:text-slate-500">
                        {item.type}
                      </span>
                    </td>
                  </tr>
                ))}
                {filteredAndSortedData.length === 0 && !isScanning && (
                  <tr>
                    <td colSpan={3} className="px-8 py-12 text-center text-xs font-bold text-slate-400">
                      {scanError ? 'Scan impossible.' : 'Aucun bloc à afficher.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="xl:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-[2.5rem] p-8 shadow-xl flex flex-col h-[400px]">
          <h3 className="text-xs font-black text-slate-800 dark:text-slate-100 uppercase tracking-widest mb-8 flex items-center gap-2">
            <BarChart3 size={16} className="text-emerald-500" /> Stats
          </h3>
          <div className="flex-1">
            {chartData.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} layout="vertical" margin={{ left: -20 }}>
                  <XAxis type="number" hide />
                  <YAxis
                    dataKey="name"
                    type="category"
                    width={100}
                    tick={{ fill: '#64748b', fontSize: 9 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Bar dataKey="count" radius={[0, 8, 8, 0]} barSize={18}>
                    {chartData.map((item, index) => (
                      <Cell key={item.name} fill={index === 0 ? '#10b981' : '#cbd5e1'} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex items-center justify-center text-xs font-bold text-slate-400">
                Aucune donnée à graphiquer
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default BlockCounter;
