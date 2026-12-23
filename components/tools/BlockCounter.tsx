import { getErrorMessage, getErrorName } from '../../utils/errors';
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
  Activity,
  Paintbrush,
  Eraser,
  Palette,
  X,
  Tag,
  Link2,
  Table as TableIcon
} from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, ResponsiveContainer, Cell } from 'recharts';
import { CADService, CADHeartbeat } from '../../bridge';
import ColorizerPanel from './block-colorizer/ColorizerPanel';
import BlockLabelerPanel from './BlockLabelerPanel';
import { aciHex } from '../../utils/blockHighlightColors';
import { useToast } from '../ToastContext';
import { readCachedJSON, writeCachedJSON } from '../../utils/localCache';
import { workspaceStore } from '../../utils/workspaceStore';
import { matchesWildcard } from '../../utils/wildcardMatch';
import BlockThumbnail from '../BlockThumbnail';
import { invalidateBlockPreviewMemory } from '../../utils/blockPreviewLoader';
import {
  CadTableCoordinatesInput,
  CadTableInsertionReceipt,
  CadTablePlacementMode,
  CadTablePlacementSelector,
  CadTableReceiptBanner,
  formatReceiptCoords,
  parseCadCoordinatesInput,
} from './CadTablePlacementControls';

type SortKey = 'name' | 'count' | 'type';
type SortOrder = 'asc' | 'desc' | null;
type ScanSource = 'fresh' | 'cache' | 'none';

interface BlockRow {
  name: string;
  displayName?: string;
  count: number;
  type: 'Static' | 'Dynamic';
  isXRef?: boolean;
  isXrefContent?: boolean;
  xrefName?: string;
}

const INCLUDE_XREFS_STORAGE_KEY = 'kjl.blockCounter.includeXrefs';
const readIncludeXrefsPreference = (): boolean => {
  try {
    return localStorage.getItem(INCLUDE_XREFS_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
};

interface HighlightInfo {
  names: string[];
  framed: number;
  colors: Record<string, number>;
  skipped: number;
  hatchCreated: number;
  hatchSkipped: number;
  truncated: boolean;
  unmanagedExisting: number;
  errors: string[];
  layer: string;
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
    const displayName = typeof row.displayName === 'string' && row.displayName.trim() ? row.displayName.trim() : undefined;
    const isXRef = Boolean(row.isXRef ?? row.isXref);
    const isXrefContent = Boolean(row.isXrefContent);
    const xrefName = typeof row.xrefName === 'string' && row.xrefName.trim() ? row.xrefName.trim() : undefined;
    const existing = byName.get(name);
    if (existing) existing.count += count;
    else {
      byName.set(name, {
        name,
        displayName,
        count,
        type,
        isXRef,
        isXrefContent,
        xrefName,
      });
    }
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
  const [lastScanDocument, setLastScanDocument] = useState('');
  const [selectedBlockNames, setSelectedBlockNames] = useState<string[]>([]);
  const [isHighlighting, setIsHighlighting] = useState(false);
  const [isColorizerOpen, setIsColorizerOpen] = useState(false);
  const [labelTargetName, setLabelTargetName] = useState<string | null>(null);
  const [highlightInfo, setHighlightInfo] = useState<HighlightInfo | null>(null);
  const [paddingPercent, setPaddingPercent] = useState(5);
  const [transparency, setTransparency] = useState(65);
  const [fillHatch, setFillHatch] = useState(true);
  const [connected, setConnected] = useState(CADHeartbeat.getState().connected);
  const [includeXrefs, setIncludeXrefs] = useState<boolean>(readIncludeXrefsPreference);
  const [isCadTableOpen, setIsCadTableOpen] = useState(false);
  const [isCreatingCadTable, setIsCreatingCadTable] = useState(false);
  const [cadTableTitle, setCadTableTitle] = useState('Rapport de Comptage de Blocs');
  const [cadTableLayer, setCadTableLayer] = useState('KJL_TABLEAUX');
  const [cadTableTextHeight, setCadTableTextHeight] = useState(2.5);
  const [cadTablePlacementMode, setCadTablePlacementMode] = useState<CadTablePlacementMode>('interactive');
  const [cadTableCoords, setCadTableCoords] = useState<CadTableCoordinatesInput>({ x: '0', y: '0', z: '0' });
  const [cadTableZoomAfterInsert, setCadTableZoomAfterInsert] = useState(false);
  const [cadTableReceipt, setCadTableReceipt] = useState<CadTableInsertionReceipt | null>(null);
  const progressTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const scanStartedAt = useRef<number>(0);
  const [liveElapsedMs, setLiveElapsedMs] = useState<number>(0);

  const cacheKey = useMemo(
    () => `kjl_opt_block_list_${activeFile || 'default'}${includeXrefs ? '_xref' : ''}`,
    [activeFile, includeXrefs]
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

  const handleScan = async (overrideIncludeXrefs?: boolean) => {
    const activeIncludeXrefs = overrideIncludeXrefs ?? includeXrefs;
    if (!activeFile) {
      addToast('Aucun dessin AutoCAD actif à analyser.', 'info');
      return;
    }
    invalidateBlockPreviewMemory();
    stopProgressPolling();
    setIsScanning(true);
    setScanError(null);
    setScanProgress({ processed: 0, total: 0 });
    setLiveElapsedMs(0);
    scanStartedAt.current = performance.now();
    setScanStep(
      activeIncludeXrefs
        ? "Lecture des insertions (fichier mère + XRef) depuis AutoCAD..."
        : "Lecture des insertions réelles depuis AutoCAD..."
    );
    const start = performance.now();

    // /api/scan_status is served without COM access, so it stays responsive
    // while the scan occupies the AutoCAD worker.
    progressTimer.current = setInterval(() => {
      setLiveElapsedMs(Math.round(performance.now() - scanStartedAt.current));
      CADService.getScanStatus()
        .then((status) => {
          if (status && typeof status.processed === 'number') {
            setScanProgress({ processed: status.processed, total: status.total || 0 });
          }
        })
        .catch(() => {
          // Progress is best-effort; the scan result itself carries errors.
        });
    }, 1000);

    try {
      const result = await CADService.scanBlocks({ includeXrefs: activeIncludeXrefs });
      const rows = normalizeRows(result);
      if (!Array.isArray(result)) {
        throw new Error("réponse inattendue du serveur AutoCAD");
      }
      setData(rows);
      setSelectedBlockNames((current) => current.filter((name) => rows.some((item) => item.name === name)));
      setLastScanDocument(activeFile);
      if (!activeIncludeXrefs) {
        workspaceStore.updateSection('blockCounter', rows, activeFile);
      }
      const targetCacheKey = `kjl_opt_block_list_${activeFile || 'default'}${activeIncludeXrefs ? '_xref' : ''}`;
      const write = writeCachedJSON(targetCacheKey, rows);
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
    } catch (e) {
      const message = getErrorMessage(e);
      // Keep the last real results on screen; never replace them with mocks.
      setScanError(message);
      setLastScanType('none');
      setLastScanDocument('');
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
    setLastScanDocument('');
    setSelectedBlockNames([]);
    setScanTimeMs(0);
    addToast(
      `Cache local chargé (${cached.length} blocs) — données non synchronisées avec AutoCAD.`,
      "info"
    );
  };

  // Auto-restore saved block inventory for the active CAD drawing (from disk workspace or cache)
  useEffect(() => {
    stopProgressPolling();
    setScanError(null);
    setLastScanDocument('');
    setSelectedBlockNames([]);
    setHighlightInfo(null);
    setIsScanning(false);
    setScanTimeMs(0);

    const wsState = workspaceStore.getState();
    const wsRows =
      !includeXrefs && (!activeFile || wsState.cadFileName === activeFile)
        ? workspaceStore.getSection('blockCounter')
        : undefined;
    const restored = normalizeRows(wsRows ?? readCachedBlocks(cacheKey));
    if (restored.length > 0) {
      setData(restored);
      setLastScanType('cache');
    } else {
      setData([]);
      setLastScanType('none');
    }
  }, [activeFile, cacheKey, includeXrefs]);

  const handleToggleIncludeXrefs = () => {
    const next = !includeXrefs;
    setIncludeXrefs(next);
    setHighlightInfo(null);
    setSelectedBlockNames([]);
    try {
      localStorage.setItem(INCLUDE_XREFS_STORAGE_KEY, next ? '1' : '0');
    } catch {
      // Storage unavailable
    }
    if (connected && activeFile && !isScanning) {
      void handleScan(next);
    }
  };

  // Listen to explicit workspace Open / New / Disk-load events
  useEffect(() => {
    const onWorkspaceLoaded = (ev: Event) => {
      const detail = (ev as CustomEvent).detail;
      if (!detail) return;
      const rows = normalizeRows(detail.sections?.blockCounter);
      setScanError(null);
      setLastScanDocument('');
      setSelectedBlockNames([]);
      setHighlightInfo(null);
      setScanTimeMs(0);
      if (rows.length > 0) {
        setData(rows);
        setLastScanType('cache');
      } else {
        setData([]);
        setLastScanType('none');
      }
    };
    const onWorkspaceCleared = () => {
      stopProgressPolling();
      setData([]);
      setScanError(null);
      setLastScanType('none');
      setLastScanDocument('');
      setSelectedBlockNames([]);
      setHighlightInfo(null);
      setIsScanning(false);
      setScanTimeMs(0);
    };
    window.addEventListener('kjl-workspace-loaded', onWorkspaceLoaded);
    window.addEventListener('kjl-workspace-cleared', onWorkspaceCleared);
    return () => {
      window.removeEventListener('kjl-workspace-loaded', onWorkspaceLoaded);
      window.removeEventListener('kjl-workspace-cleared', onWorkspaceCleared);
    };
  }, []);

  const filteredAndSortedData = useMemo(() => {
    let result = [...data];
    if (searchQuery.trim()) {
      const q = searchQuery.trim();
      result = result.filter(
        (item) => matchesWildcard(item.displayName || item.name, q) || matchesWildcard(item.name, q)
      );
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
    } catch (e) {
      if (getErrorName(e) === 'AbortError') {
        addToast("Export annulé : aucun fichier enregistré.", "info");
        return;
      }
      addToast(`Export XLSX impossible : ${getErrorMessage(e)}`, "error");
    } finally {
      setIsExporting(false);
    }
  };

  const handleInsertCadTable = async () => {
    if (filteredAndSortedData.length === 0 || isCreatingCadTable) return;
    if (!connected) {
      addToast('Connectez AutoCAD pour insérer le tableau dans le dessin actif.', 'error');
      return;
    }

    let parsedPoint: { x: number; y: number; z: number } | undefined;
    if (cadTablePlacementMode === 'coordinates') {
      const parsed = parseCadCoordinatesInput(cadTableCoords);
      if (!parsed.valid || !parsed.point) {
        addToast(parsed.error || 'Coordonnées invalides.', 'error');
        return;
      }
      parsedPoint = parsed.point;
    }

    setIsCreatingCadTable(true);
    if (cadTablePlacementMode === 'interactive') {
      addToast("AutoCAD passe au premier plan : cliquez le point d'insertion du tableau.", 'info');
    }

    try {
      const rowsPayload = filteredAndSortedData.map((row) => ({
        name: row.displayName || row.name,
        count: row.count,
        type: row.type,
      }));
      const res = await CADService.createCADTable(rowsPayload, {
        title: cadTableTitle.trim() || 'Rapport de Comptage de Blocs',
        headerName: 'Nom du Bloc',
        headerCount: 'Quantité',
        headerType: 'Type',
        layer: cadTableLayer.trim() || 'KJL_TABLEAUX',
        textHeight: Number.isFinite(cadTableTextHeight) && cadTableTextHeight >= 0.1 ? cadTableTextHeight : 2.5,
        placementMode: cadTablePlacementMode,
        interactivePlacement: cadTablePlacementMode === 'interactive',
        zoomAfterInsert: cadTableZoomAfterInsert,
        expectedDocument: activeFile || undefined,
        ...(parsedPoint ? { insertionPoint: parsedPoint } : {}),
      });

      if (res?.cancelled) {
        addToast('Insertion du tableau annulée dans AutoCAD.', 'info');
      } else if (res?.success) {
        const receipt: CadTableInsertionReceipt = {
          handle: res.handle,
          rowCount: res.rowCount ?? rowsPayload.length,
          layer: res.layer || cadTableLayer,
          space: res.space,
          title: res.title || cadTableTitle,
          placementMode: res.placementMode || cadTablePlacementMode,
          insertionPoint: res.insertionPoint || parsedPoint,
        };
        setCadTableReceipt(receipt);
        addToast(
          `Tableau AutoCAD inséré${res.handle ? ` (#${res.handle})` : ''} · ${formatReceiptCoords(receipt.insertionPoint)}`,
          'success'
        );
      } else {
        addToast(`Création du tableau impossible : ${res?.error || 'erreur AutoCAD'}`, 'error');
      }
    } catch (e) {
      addToast(`Création du tableau impossible : ${getErrorMessage(e)}`, 'error');
    } finally {
      setIsCreatingCadTable(false);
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
    .slice(0, 8)
    .map((item) => ({
      ...item,
      chartLabel: item.isXrefContent
        ? `${item.displayName || item.name} [${item.xrefName || 'XRef'}]`
        : item.name,
    }));

  const filteredNames = filteredAndSortedData.map((item) => item.name);
  const allFilteredSelected =
    filteredNames.length > 0 && filteredNames.every((name) => selectedBlockNames.includes(name));
  const writableSelectedBlockNames = useMemo(
    () => selectedBlockNames.filter((name) => !data.find((item) => item.name === name)?.isXrefContent),
    [selectedBlockNames, data]
  );
  const selectedSingleRow =
    selectedBlockNames.length === 1
      ? data.find((item) => item.name === selectedBlockNames[0]) || null
      : null;
  const canHighlight =
    connected &&
    !isScanning &&
    !isHighlighting &&
    lastScanType === 'fresh' &&
    lastScanDocument === activeFile &&
    Boolean(activeFile);
  const canColorize = canHighlight && writableSelectedBlockNames.length > 0;

  const toggleFilteredSelection = (checked: boolean) => {
    const filteredNameSet = new Set(filteredNames);
    setSelectedBlockNames((current) => {
      if (checked) return [...new Set([...current, ...filteredNames])];
      return current.filter((name) => !filteredNameSet.has(name));
    });
  };

  const handleHighlight = async (mode: 'filtered' | 'selected') => {
    if (!canHighlight) {
      addToast(
        'Effectuez un scan AutoCAD récent du dessin actif avant de lancer la mise en évidence.',
        'error'
      );
      return;
    }

    const names = mode === 'filtered'
      ? filteredNames
      : selectedBlockNames.filter((name) => data.some((item) => item.name === name));
    if (names.length === 0) {
      addToast(
        mode === 'filtered'
          ? 'Aucun type de bloc ne correspond aux filtres actuels.'
          : 'Sélectionnez au moins une ligne de bloc.',
        'info'
      );
      return;
    }

    setIsHighlighting(true);
    try {
      const result = await CADService.highlightBlocks(names, {
        expectedDocument: activeFile,
        paddingPercent,
        transparency,
        fillHatch
      });
      if (!result?.success) {
        throw new Error(result?.error || 'Réponse inattendue du bridge AutoCAD.');
      }

      const nextInfo: HighlightInfo = {
        names,
        framed: Number(result.framed) || 0,
        colors: result.colors || {},
        skipped: Number(result.skipped) || 0,
        hatchCreated: Number(result.hatchCreated) || 0,
        hatchSkipped: Number(result.hatchSkipped) || 0,
        truncated: Boolean(result.truncated),
        unmanagedExisting: Number(result.unmanagedExisting) || 0,
        errors: Array.isArray(result.errors) ? result.errors : [],
        layer: String(result.layer || '')
      };
      setHighlightInfo(nextInfo);

      const partial = nextInfo.skipped > 0 || nextInfo.hatchSkipped > 0 || nextInfo.truncated;
      const partialDetails = [
        nextInfo.skipped > 0 ? `${nextInfo.skipped} occurrence(s) ignorée(s)` : '',
        nextInfo.hatchSkipped > 0 ? `${nextInfo.hatchSkipped} hachure(s) non créée(s)` : '',
        nextInfo.truncated ? 'limite de cadres atteinte' : ''
      ].filter(Boolean).join(' · ');
      addToast(
        `${nextInfo.framed} occurrence(s) encadrée(s) pour ${names.length} type(s) de bloc.` +
          (partial ? ` ${partialDetails}.` : ''),
        partial ? 'error' : 'success'
      );
      if (nextInfo.unmanagedExisting > 0) {
        addToast(
          `${nextInfo.unmanagedExisting} ancienne(s) entité(s) non identifiée(s) sur le calque ont été préservées.`,
          'info'
        );
      }
    } catch (e) {
      addToast(`Mise en évidence impossible : ${getErrorMessage(e)}`, 'error');
    } finally {
      setIsHighlighting(false);
    }
  };

  const handleClearHighlights = async () => {
    if (!connected || !activeFile || isHighlighting) return;
    setIsHighlighting(true);
    try {
      const result = await CADService.clearBlockHighlights(activeFile);
      if (!result?.success) {
        throw new Error(result?.error || 'Réponse inattendue du bridge AutoCAD.');
      }
      setHighlightInfo(null);
      addToast(`${Number(result.removed) || 0} entité(s) de mise en évidence effacée(s).`, 'info');
      if (Number(result.unmanaged) > 0) {
        addToast(
          `${result.unmanaged} entité(s) non marquée(s) sur le calque ont été préservées.`,
          'info'
        );
      }
      if (Array.isArray(result.errors) && result.errors.length > 0) {
        addToast(`Effacement partiel : ${result.errors[0]}`, 'error');
      }
    } catch (e) {
      addToast(`Effacement impossible : ${getErrorMessage(e)}`, 'error');
    } finally {
      setIsHighlighting(false);
    }
  };

  const sourceLabel =
    lastScanType === 'fresh' ? 'AUTOCAD' : lastScanType === 'cache' ? 'CACHE LOCAL' : '—';

  return (
    <div className="space-y-6 animate-in fade-in duration-500">
      {labelTargetName && (
        <BlockLabelerPanel
          blockName={labelTargetName}
          activeFile={activeFile}
          onClose={() => setLabelTargetName(null)}
        />
      )}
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
                  <div className="h-1.5 mt-1.5 w-full bg-slate-200 dark:bg-slate-950/10 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-slate-400 dark:bg-slate-950/70 transition-all duration-500"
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
              onClick={() => {
                void handleScan();
              }}
              disabled={isScanning || !activeFile}
              className="bg-slate-100 dark:bg-slate-950 hover:bg-slate-200 dark:hover:bg-slate-900 text-slate-900 dark:text-white p-3.5 rounded-2xl hover:scale-105 active:scale-95 transition-all shadow-xl disabled:opacity-50 shrink-0"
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
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleToggleIncludeXrefs}
                aria-pressed={includeXrefs}
                disabled={isScanning}
                title="Activer ou désactiver le scan des références externes (XRef)"
                className={`px-3 py-1.5 rounded-lg text-[9px] font-black uppercase tracking-wider inline-flex items-center gap-1.5 transition-colors disabled:opacity-40 ${
                  includeXrefs
                    ? 'bg-slate-950 text-amber-300 shadow'
                    : 'bg-slate-950/10 text-slate-950 hover:bg-slate-950/20'
                }`}
              >
                <Link2 size={11} />
                XRef : {includeXrefs ? 'Activé' : 'Désactivé'}
              </button>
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
            className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-2xl py-3.5 pl-14 pr-11 text-sm font-bold text-slate-800 dark:text-slate-200 outline-none focus:ring-1 focus:ring-emerald-500/50 transition-all"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Effacer la recherche"
              className="absolute right-3.5 top-1/2 -translate-y-1/2 rounded-lg p-1 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200 transition-colors"
            >
              <X size={16} />
            </button>
          )}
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
          className="px-6 py-3.5 bg-emerald-500 hover:bg-emerald-600 dark:hover:bg-emerald-400 text-white dark:text-slate-950 rounded-2xl font-black text-[11px] uppercase tracking-widest transition-all shadow-xl active:scale-95 flex items-center gap-2.5 w-full md:w-auto justify-center disabled:opacity-50"
        >
          {isExporting ? <Loader2 size={18} className="animate-spin" /> : <FileSpreadsheet size={18} />}
          {isExporting ? "Préparation XLSX..." : "Export XLSX"}
        </button>
        <button
          type="button"
          onClick={() => setIsCadTableOpen((open) => !open)}
          disabled={filteredAndSortedData.length === 0}
          aria-expanded={isCadTableOpen}
          title="Configurer et insérer le tableau récapitulatif directement dans AutoCAD"
          className={`px-6 py-3.5 rounded-2xl font-black text-[11px] uppercase tracking-widest transition-all shadow-xl active:scale-95 flex items-center gap-2.5 w-full md:w-auto justify-center border disabled:opacity-50 ${
            isCadTableOpen
              ? 'bg-slate-900 dark:bg-emerald-500/20 text-white dark:text-emerald-300 border-emerald-500'
              : 'bg-white dark:bg-slate-950 text-slate-800 dark:text-emerald-400 border-emerald-500/40 hover:border-emerald-500'
          }`}
        >
          <TableIcon size={18} />
          Tableau AutoCAD
        </button>
      </div>

      {isCadTableOpen && (
        <div className="bg-white dark:bg-slate-900 border border-emerald-500/30 rounded-3xl p-5 shadow-xl space-y-4 animate-in fade-in duration-200">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400 text-xs font-black uppercase tracking-wider">
              <TableIcon size={16} />
              <span>Insertion Tableau Récapitulatif dans AutoCAD ({filteredAndSortedData.length} ligne(s))</span>
            </div>
            <button
              type="button"
              onClick={() => setIsCadTableOpen(false)}
              aria-label="Fermer les options Tableau AutoCAD"
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X size={16} />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <div className="md:col-span-2 space-y-1">
              <label className="block text-[9px] font-black uppercase text-slate-500 px-1">Titre du tableau</label>
              <input
                value={cadTableTitle}
                onChange={(e) => setCadTableTitle(e.target.value)}
                className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 dark:text-slate-200"
              />
            </div>
            <div className="space-y-1">
              <label className="block text-[9px] font-black uppercase text-slate-500 px-1">Calque AutoCAD</label>
              <input
                value={cadTableLayer}
                onChange={(e) => setCadTableLayer(e.target.value)}
                className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 dark:text-slate-200"
              />
            </div>
            <div className="space-y-1">
              <label className="block text-[9px] font-black uppercase text-slate-500 px-1">Hauteur Texte</label>
              <input
                type="number"
                min="0.1"
                max="1000"
                step="0.5"
                value={cadTableTextHeight}
                onChange={(e) => setCadTableTextHeight(Math.max(0.1, Number(e.target.value) || 2.5))}
                className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs font-mono font-bold text-slate-800 dark:text-slate-200"
              />
            </div>
          </div>

          <CadTablePlacementSelector
            mode={cadTablePlacementMode}
            onModeChange={setCadTablePlacementMode}
            coords={cadTableCoords}
            onCoordsChange={setCadTableCoords}
            zoomAfterInsert={cadTableZoomAfterInsert}
            onZoomAfterInsertChange={setCadTableZoomAfterInsert}
          />

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            {!connected && (
              <span className="text-[10px] font-bold text-amber-600 dark:text-amber-400">
                Connectez AutoCAD pour insérer le tableau.
              </span>
            )}
            <button
              type="button"
              onClick={handleInsertCadTable}
              disabled={!connected || isCreatingCadTable || filteredAndSortedData.length === 0}
              className="ml-auto px-6 py-3 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-[11px] uppercase tracking-widest transition-all shadow-lg flex items-center gap-2 disabled:opacity-40"
            >
              {isCreatingCadTable ? <Loader2 size={15} className="animate-spin" /> : <TableIcon size={15} />}
              {cadTablePlacementMode === 'interactive'
                ? 'Choisir le point dans AutoCAD & Insérer'
                : cadTablePlacementMode === 'coordinates'
                  ? 'Insérer aux coordonnées'
                  : 'Insérer au centre de la vue'}
            </button>
          </div>

          <CadTableReceiptBanner
            receipt={cadTableReceipt}
            onDismiss={() => setCadTableReceipt(null)}
            onZoomError={(msg) => addToast(msg, 'error')}
          />
        </div>
      )}

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 flex flex-col gap-4 shadow-lg">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 text-xs font-black uppercase tracking-wider text-slate-700 dark:text-slate-200">
            <Paintbrush size={16} className="text-cyan-500" />
            Mise en évidence AutoCAD
          </div>
          <span className="text-[10px] font-bold text-slate-500">
            {selectedBlockNames.length} type(s) sélectionné(s) · {filteredNames.length} type(s) filtré(s)
          </span>
          <div className="ml-auto flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-[10px] font-bold text-slate-500">
              Marge
              <input
                type="number"
                min={0}
                max={25}
                step={1}
                value={paddingPercent}
                onChange={(event) => setPaddingPercent(Math.min(25, Math.max(0, Number(event.target.value) || 0)))}
                className="w-14 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2 py-1 text-slate-700 dark:text-slate-200"
                aria-label="Marge autour des blocs en pourcentage"
              />
              %
            </label>
            <label className="flex items-center gap-2 text-[10px] font-bold text-slate-500">
              Transparence
              <input
                type="range"
                min={40}
                max={85}
                step={5}
                value={transparency}
                onChange={(event) => setTransparency(Number(event.target.value))}
                aria-label="Transparence de la hachure"
              />
              <span className="w-8">{transparency}%</span>
            </label>
            <label className="flex items-center gap-1.5 text-[10px] font-bold text-slate-500">
              <input
                type="checkbox"
                checked={fillHatch}
                onChange={(event) => setFillHatch(event.target.checked)}
                className="accent-cyan-500"
              />
              Hachure SOLID
            </label>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => handleHighlight('filtered')}
            disabled={!canHighlight || filteredNames.length === 0}
            title="Encadrer tous les types actuellement visibles après recherche et filtres"
            className="px-4 py-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-600 text-white text-[10px] font-black uppercase tracking-wider flex items-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {isHighlighting ? <Loader2 size={14} className="animate-spin" /> : <Paintbrush size={14} />}
            {isHighlighting ? 'Mise en évidence...' : 'Encadrer les résultats filtrés'}
          </button>
          <button
            type="button"
            onClick={() => handleHighlight('selected')}
            disabled={!canHighlight || selectedBlockNames.length === 0}
            title="Encadrer les occurrences des lignes sélectionnées"
            className="px-4 py-2.5 rounded-xl bg-indigo-500 hover:bg-indigo-600 text-white text-[10px] font-black uppercase tracking-wider flex items-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {isHighlighting ? <Loader2 size={14} className="animate-spin" /> : <Paintbrush size={14} />}
            {isHighlighting ? 'Mise en évidence...' : `Encadrer la sélection (${selectedBlockNames.length})`}
          </button>
          <button
            type="button"
            onClick={() => setIsColorizerOpen((open) => !open)}
            disabled={!canColorize}
            aria-expanded={isColorizerOpen}
            title={
              selectedBlockNames.length > 0 && writableSelectedBlockNames.length === 0
                ? "Les blocs internes d'une XRef sont en lecture seule"
                : "Choisir une couleur pour les types de blocs cochés (hors XRef)"
            }
            className="px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white dark:text-slate-950 text-[10px] font-black uppercase tracking-wider flex items-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <Palette size={14} />
            Block Colorizer ({writableSelectedBlockNames.length})
          </button>
          <button
            type="button"
            onClick={() => setLabelTargetName(selectedBlockNames[0])}
            disabled={!connected || selectedBlockNames.length !== 1 || !activeFile || Boolean(selectedSingleRow?.isXrefContent)}
            title={
              selectedSingleRow?.isXrefContent
                ? "Les blocs internes d'une XRef sont en lecture seule"
                : "Créer et synchroniser les libellés pour l’unique type de bloc coché"
            }
            className="px-4 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-[10px] font-black uppercase tracking-wider flex items-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <Tag size={14} /> Libellés auto
          </button>
          <button
            type="button"
            onClick={handleClearHighlights}
            disabled={!connected || !activeFile || isHighlighting}
            title="Effacer uniquement les cadres et hachures générés par l’application dans le dessin actif"
            className="px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 text-[10px] font-black uppercase tracking-wider flex items-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {isHighlighting ? <Loader2 size={14} className="animate-spin" /> : <Eraser size={14} />}
            Effacer les mises en évidence
          </button>
          {!canHighlight && (
            <span className="self-center text-[10px] font-semibold text-amber-600 dark:text-amber-400">
              Un scan AutoCAD récent du dessin actif est requis.
            </span>
          )}
        </div>
        {highlightInfo && (
          <div className="border-t border-slate-200 dark:border-slate-800 pt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
            <span className="text-[10px] font-black uppercase text-cyan-700 dark:text-cyan-300">
              {highlightInfo.framed} cadre(s) · {highlightInfo.hatchCreated} hachure(s) · {highlightInfo.layer}
            </span>
            {highlightInfo.names.map((name) => (
              <span key={name} className="flex items-center gap-1.5 text-[10px] font-bold text-slate-600 dark:text-slate-300">
                <span
                  className="w-3 h-3 rounded-sm border border-black/10"
                  style={{ backgroundColor: aciHex(highlightInfo.colors[name]) }}
                />
                <span>{name}</span>
                <span className="text-slate-400">
                  ({data.find((item) => item.name === name)?.count ?? 0})
                </span>
              </span>
            ))}
            {highlightInfo.skipped > 0 && (
              <span className="text-[10px] font-bold text-amber-600">
                {highlightInfo.skipped} occurrence(s) ignorée(s)
              </span>
            )}
            {highlightInfo.hatchSkipped > 0 && (
              <span className="text-[10px] font-bold text-amber-600">
                {highlightInfo.hatchSkipped} hachure(s) non créée(s)
              </span>
            )}
            {highlightInfo.unmanagedExisting > 0 && (
              <span className="text-[10px] font-bold text-amber-600">
                {highlightInfo.unmanagedExisting} ancienne(s) entité(s) non marquée(s) préservée(s)
              </span>
            )}
            {highlightInfo.errors[0] && (
              <span className="text-[10px] font-semibold text-red-600" title={highlightInfo.errors[0]}>
                {highlightInfo.errors[0]}
              </span>
            )}
          </div>
        )}
      </div>

      {isColorizerOpen && (
        <div className="relative">
          <button
            type="button"
            onClick={() => setIsColorizerOpen(false)}
            aria-label="Fermer Block Colorizer"
            className="absolute right-3 top-3 z-10 rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X size={16} />
          </button>
          <ColorizerPanel
            activeFile={activeFile}
            isConnected={connected}
            targetBlockNames={writableSelectedBlockNames}
          />
        </div>
      )}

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
                  <th className="px-4 py-6 text-center">
                    <input
                      type="checkbox"
                      checked={allFilteredSelected}
                      onChange={(event) => toggleFilteredSelection(event.target.checked)}
                      aria-label="Sélectionner tous les types filtrés"
                      className="accent-cyan-500"
                    />
                  </th>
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
                    <td className="px-4 py-5 text-center">
                      <input
                        type="checkbox"
                        checked={selectedBlockNames.includes(item.name)}
                        onChange={(event) => {
                          setSelectedBlockNames((current) => event.target.checked
                            ? [...new Set([...current, item.name])]
                            : current.filter((name) => name !== item.name))
                        }}
                        aria-label={`Sélectionner ${item.name}`}
                        className="accent-cyan-500"
                      />
                    </td>
                    <td className="px-6 py-3.5">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-9 h-9 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 p-1 shrink-0">
                          <BlockThumbnail blockName={item.name} docKey={activeFile} iconSize={16} className="w-full h-full" />
                        </div>
                        <div className="min-w-0">
                          <span className="text-sm font-bold text-slate-800 dark:text-slate-200 truncate block" title={item.name}>
                            {item.displayName || item.name}
                          </span>
                          {item.isXrefContent && (
                            <span className="mt-0.5 inline-flex items-center gap-1 rounded bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wide text-amber-700 dark:text-amber-300">
                              <Link2 size={9} />
                              XREF · {item.xrefName || 'Externe'}
                            </span>
                          )}
                        </div>
                      </div>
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
                    <td colSpan={4} className="px-8 py-12 text-center text-xs font-bold text-slate-400">
                      {scanError
                        ? 'Scan impossible.'
                        : lastScanType === 'none'
                          ? 'Cliquez sur Scan pour lire le dessin actif.'
                          : 'Aucun bloc à afficher.'}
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
                    dataKey="chartLabel"
                    type="category"
                    width={110}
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
