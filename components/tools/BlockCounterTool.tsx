import { getErrorMessage } from '../../utils/errors';

import React, { useState, useMemo, useEffect } from 'react';
import { 
  Hash, Search, Settings2, Play, Table, 
  FileSpreadsheet, Layout, X, 
  Loader2, RefreshCw, Filter, ChevronUp, 
  ChevronDown, ArrowUpDown, CheckCircle2,
  ListFilter, Database, Download, Link2
} from 'lucide-react';
import { CADService, CADHeartbeat } from '../../bridge';
import { useToast } from '../ToastContext';
import { matchesWildcard } from '../../utils/wildcardMatch';
import {
  CadTableCoordinatesInput,
  CadTableInsertionReceipt,
  CadTablePlacementMode,
  CadTablePlacementSelector,
  CadTableReceiptBanner,
  formatReceiptCoords,
  parseCadCoordinatesInput,
} from './CadTablePlacementControls';

interface BlockCount {
  name: string;
  displayName?: string;
  count: number;
  type: string;
  isXrefContent?: boolean;
  xrefName?: string;
}

const INCLUDE_XREFS_STORAGE_KEY = 'kjl.blockCounterTool.includeXrefs';
const readIncludeXrefsPreference = (): boolean => {
  try {
    return localStorage.getItem(INCLUDE_XREFS_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
};

interface CounterSettings {
  title: string;
  headerName: string;
  headerCount: string;
  headerType: string;
  sortBy: 'name' | 'count';
  sortOrder: 'asc' | 'desc';
}

const BlockCounterTool: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { addToast } = useToast();
  const [heartbeat, setHeartbeat] = useState(CADHeartbeat.getState());
  useEffect(() => CADHeartbeat.subscribe(setHeartbeat), []);
  const [data, setData] = useState<BlockCount[]>([]);
  const [loading, setLoading] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [includeXrefs, setIncludeXrefs] = useState<boolean>(readIncludeXrefsPreference);
  const [placementMode, setPlacementMode] = useState<CadTablePlacementMode>('interactive');
  const [coordsInput, setCoordsInput] = useState<CadTableCoordinatesInput>({ x: '0', y: '0', z: '0' });
  const [tableLayer, setTableLayer] = useState('KJL_TABLEAUX');
  const [tableTextHeight, setTableTextHeight] = useState<number>(2.5);
  const [zoomAfterInsert, setZoomAfterInsert] = useState<boolean>(false);
  const [tableReceipt, setTableReceipt] = useState<CadTableInsertionReceipt | null>(null);

  const [settings, setSettings] = useState<CounterSettings>({
    title: "Rapport de Comptage de Blocs",
    headerName: "Nom du Bloc",
    headerCount: "Quantité",
    headerType: "Type",
    sortBy: 'name',
    sortOrder: 'asc'
  });

  const handleSelection = async () => {
    setLoading(true);
    try {
      const results = await CADService.runBlockCountSelection();
      setData(results);
      addToast(`Indexation par sélection terminée : ${results.length} définitions de blocs scannées.`, "success");
    } catch (e) {
      console.warn(e);
      addToast(getErrorMessage(e, "Échec du scan par sélection."), "error");
    } finally {
      setLoading(false);
    }
  };

  const handleCountAll = async (overrideIncludeXrefs?: boolean) => {
    const activeIncludeXrefs = overrideIncludeXrefs ?? includeXrefs;
    setLoading(true);
    try {
      const results = await CADService.scanBlocks({ includeXrefs: activeIncludeXrefs });
      setData(results);
      addToast(`Indexation et synchronisation globale terminées : ${results.length} blocs répertoriés !`, "success");
    } catch (e) {
      console.warn(e);
      addToast("Échec de l'indexation globale.", "error");
    } finally {
      setLoading(false);
    }
  };

  const handleToggleIncludeXrefs = () => {
    const next = !includeXrefs;
    setIncludeXrefs(next);
    try {
      localStorage.setItem(INCLUDE_XREFS_STORAGE_KEY, next ? '1' : '0');
    } catch {
      // Storage unavailable
    }
  };

  const createTableInCAD = async () => {
    if (filteredData.length === 0) return;
    let parsedPoint: { x: number; y: number; z: number } | undefined;
    if (placementMode === 'coordinates') {
      const parsed = parseCadCoordinatesInput(coordsInput);
      if (!parsed.valid || !parsed.point) {
        addToast(parsed.error || 'Coordonnées invalides.', 'error');
        return;
      }
      parsedPoint = parsed.point;
    }

    setLoading(true);
    if (placementMode === 'interactive') {
      addToast("AutoCAD passe au premier plan : cliquez le point d'insertion du tableau.", 'info');
    }
    try {
      const res = await CADService.createCADTable(filteredData, {
        ...settings,
        layer: tableLayer.trim() || 'KJL_TABLEAUX',
        textHeight: Number.isFinite(tableTextHeight) && tableTextHeight >= 0.1 ? tableTextHeight : 2.5,
        placementMode,
        interactivePlacement: placementMode === 'interactive',
        zoomAfterInsert,
        expectedDocument: heartbeat.active_document || undefined,
        ...(parsedPoint ? { insertionPoint: parsedPoint } : {}),
      });
      if (res?.cancelled) {
        addToast("Insertion du tableau annulée dans AutoCAD.", "info");
      } else if (res?.success) {
        const receipt: CadTableInsertionReceipt = {
          handle: res.handle,
          rowCount: res.rowCount ?? filteredData.length,
          layer: res.layer || tableLayer,
          space: res.space,
          title: res.title || settings.title,
          placementMode: res.placementMode || placementMode,
          insertionPoint: res.insertionPoint || parsedPoint,
        };
        setTableReceipt(receipt);
        addToast(
          `Tableau inséré dans AutoCAD${res.handle ? ` (#${res.handle})` : ''} · ${formatReceiptCoords(receipt.insertionPoint)}`,
          "success"
        );
      } else {
        addToast(res?.error || "Erreur lors de la création de la table sous AutoCAD.", "error");
      }
    } catch (e) {
      console.warn(e);
      addToast(`Erreur lors de la création de la table : ${getErrorMessage(e)}`, "error");
    } finally {
      setLoading(false);
    }
  };

  const handleExportExcel = async () => {
    setIsExporting(true);
    try {
      const res = await CADService.exportCounterExcel(filteredData, settings);
      if (res?.success) {
        addToast(`Fichier Excel exporté avec succès vers : ${res.path}`, "success");
      } else {
        addToast(`Erreur lors de l'export Excel : ${res?.error || 'réponse inattendue du serveur'}`, "error");
      }
    } catch (e) {
      console.warn(e);
      addToast(`Erreur lors de l'export Excel : ${getErrorMessage(e)}`, "error");
    } finally {
      setIsExporting(false);
    }
  };

  const handleExportTxt = () => {
    if (filteredData.length === 0) return;
    try {
      const lines = [
        settings.title,
        '',
        `${settings.headerName}\t${settings.headerCount}\t${settings.headerType}`,
        ...filteredData.map((item) => `${item.name}\t${item.count}\t${item.type}`)
      ];
      const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8;' });
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.setAttribute('download', 'block_counts.txt');
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(link.href);
      addToast(`Export TXT généré (${filteredData.length} lignes).`, "success");
    } catch (e) {
      console.warn(e);
      addToast(`Erreur lors de l'export TXT : ${getErrorMessage(e)}`, "error");
    }
  };

  const filteredData = useMemo(() => {
    let result = data.filter(
      (b) => matchesWildcard(b.displayName || b.name, searchQuery) || matchesWildcard(b.name, searchQuery)
    );
    
    result.sort((a, b) => {
      const valA = settings.sortBy === 'name' ? a.name : a.count;
      const valB = settings.sortBy === 'name' ? b.name : b.count;
      
      let comparison = 0;
      if (typeof valA === 'string' && typeof valB === 'string') {
        comparison = valA.localeCompare(valB);
      } else {
        comparison = (valA as number) - (valB as number);
      }
      
      return settings.sortOrder === 'asc' ? comparison : -comparison;
    });
    
    return result;
  }, [data, searchQuery, settings]);

  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-end p-6 bg-slate-900/20 dark:bg-slate-950/50 backdrop-blur-sm animate-in fade-in duration-300">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 w-full max-w-2xl h-full rounded-[2.5rem] shadow-2xl flex flex-col overflow-hidden animate-in slide-in-from-right-12 duration-500">
        
        {/* Header */}
        <div className="p-8 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50 dark:bg-slate-950/20">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 bg-amber-500/10 rounded-2xl flex items-center justify-center text-amber-500 shadow-inner">
              <Hash size={24} />
            </div>
            <div>
              <h2 className="text-xl font-black text-slate-900 dark:text-white uppercase tracking-widest">Block Counter PRO</h2>
              <p className="text-[10px] text-slate-500 font-bold uppercase tracking-tighter flex items-center gap-2">
                <RefreshCw size={10} className={loading ? 'animate-spin' : ''} />
                {heartbeat.connected
                  ? `Connecté à ${heartbeat.active_document || 'AutoCAD'}`
                  : `AutoCAD non connecté${heartbeat.error ? ` — ${heartbeat.error}` : ''}`}
              </p>
            </div>
          </div>
          <button onClick={onClose} className="p-2 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-full transition-colors text-slate-500 hover:text-slate-900 dark:hover:text-white">
            <X size={24} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-8 custom-scrollbar space-y-8">
          
          {/* Main Actions Panel */}
          <section className="space-y-4">
             <div className="flex items-center gap-2 mb-2">
                <Play size={14} className="text-amber-500" />
                <h4 className="text-[10px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-widest">ACTIONS</h4>
             </div>
             <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <button 
                  onClick={handleSelection}
                  disabled={loading}
                  className="py-4 bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-2xl font-black text-[10px] uppercase tracking-widest transition-all shadow-lg active:scale-95 disabled:opacity-50"
                >
                  SÉLECTIONNER
                </button>
                <button 
                  onClick={() => {
                    void handleCountAll();
                  }}
                  disabled={loading}
                  className="py-4 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-100 rounded-2xl font-black text-[10px] uppercase tracking-widest transition-all shadow-lg active:scale-95 disabled:opacity-50"
                >
                  COMPTER TOUT
                </button>
                <button
                  type="button"
                  onClick={handleToggleIncludeXrefs}
                  aria-pressed={includeXrefs}
                  disabled={loading}
                  title="Inclure les blocs contenus dans les XRef lors du comptage global"
                  className={`py-4 rounded-2xl font-black text-[10px] uppercase tracking-widest transition-all shadow-lg active:scale-95 inline-flex items-center justify-center gap-1.5 border disabled:opacity-50 ${
                    includeXrefs
                      ? 'bg-amber-500/15 border-amber-500 text-amber-700 dark:text-amber-300'
                      : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 hover:text-amber-600'
                  }`}
                >
                  <Link2 size={13} />
                  XRef : {includeXrefs ? 'OUI' : 'NON'}
                </button>
                <button 
                  onClick={() => setShowSettings(true)}
                  className="py-4 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 hover:border-amber-500/30 text-slate-500 dark:text-slate-400 hover:text-amber-600 dark:hover:text-amber-400 rounded-2xl font-black text-[10px] uppercase tracking-widest transition-all shadow-lg active:scale-95"
                >
                  PARAMÈTRES
                </button>
             </div>
          </section>

          {/* Results Table */}
          <section className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-3xl overflow-hidden flex flex-col shadow-inner min-h-[300px]">
             <div className="p-4 bg-white dark:bg-slate-900/50 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <div className="relative flex-1 max-w-xs group">
                  <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 group-focus-within:text-amber-500 transition-colors" />
                  <input 
                    type="text" 
                    placeholder="Rechercher (n*, *n, *n*)..." 
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl py-2 pl-9 pr-8 text-xs font-bold text-slate-600 dark:text-slate-300 outline-none focus:ring-1 focus:ring-amber-500/50"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      aria-label="Effacer la recherche"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-colors"
                    >
                      <X size={13} />
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-2">
                   <span className="px-2 py-0.5 bg-slate-100 dark:bg-slate-800 rounded-md text-[9px] font-black text-amber-500 mono">{filteredData.length} BLOCS</span>
                </div>
             </div>
             
             <div className="flex-1 overflow-auto custom-scrollbar">
                <table className="w-full text-left border-separate border-spacing-0">
                  <thead className="bg-white dark:bg-slate-900 sticky top-0 z-10">
                    <tr className="text-[9px] font-black text-slate-500 uppercase tracking-widest">
                      <th className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">{settings.headerName}</th>
                      <th className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 text-center">{settings.headerCount}</th>
                      <th className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">{settings.headerType}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800/30">
                    {filteredData.length > 0 ? filteredData.map((item, i) => (
                      <tr key={item.name || i} className="group hover:bg-amber-500/[0.02] transition-colors">
                        <td className="px-6 py-4 text-sm font-bold text-slate-700 dark:text-slate-200 group-hover:text-amber-600 dark:group-hover:text-amber-400">
                          <div className="flex flex-wrap items-center gap-2">
                            <span title={item.name}>{item.displayName || item.name}</span>
                            {item.isXrefContent && (
                              <span className="inline-flex items-center gap-1 rounded bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-black uppercase text-amber-700 dark:text-amber-300">
                                <Link2 size={9} />
                                XREF · {item.xrefName || 'Externe'}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-6 py-4 text-center text-xs font-black text-amber-600 dark:text-amber-400 mono">{item.count}</td>
                        <td className="px-6 py-4 text-[10px] font-bold text-slate-500 uppercase">{item.type}</td>
                      </tr>
                    )) : (
                      <tr>
                        <td colSpan={3} className="py-20 text-center opacity-20">
                          <Database size={48} className="mx-auto mb-4" />
                          <p className="text-[10px] font-black uppercase tracking-widest">No data available</p>
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
             </div>
          </section>

          {/* Exportation Panel */}
          <section className="space-y-4">
             <div className="flex items-center gap-2 mb-2">
                <Download size={14} className="text-amber-500" />
                <h4 className="text-[10px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-widest">EXPORTATION &amp; TABLEAU AUTOCAD</h4>
             </div>
             <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3">
               <CadTablePlacementSelector
                 mode={placementMode}
                 onModeChange={setPlacementMode}
                 coords={coordsInput}
                 onCoordsChange={setCoordsInput}
                 zoomAfterInsert={zoomAfterInsert}
                 onZoomAfterInsertChange={setZoomAfterInsert}
                 compact
               />
               <div className="grid grid-cols-2 gap-2.5 pt-1">
                 <div className="space-y-1">
                   <label className="block text-[9px] font-bold text-slate-500 uppercase px-1">Calque Tableau</label>
                   <input
                     value={tableLayer}
                     onChange={(e) => setTableLayer(e.target.value)}
                     className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl py-1.5 px-3 text-xs font-bold text-slate-700 dark:text-slate-200"
                   />
                 </div>
                 <div className="space-y-1">
                   <label className="block text-[9px] font-bold text-slate-500 uppercase px-1">Hauteur Texte</label>
                   <input
                     type="number"
                     min="0.1"
                     max="1000"
                     step="0.5"
                     value={tableTextHeight}
                     onChange={(e) => setTableTextHeight(Math.max(0.1, Number(e.target.value) || 2.5))}
                     className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl py-1.5 px-3 text-xs font-mono font-bold text-slate-700 dark:text-slate-200"
                   />
                 </div>
               </div>
             </div>
             <div className="grid grid-cols-3 gap-3">
                <button 
                  onClick={handleExportTxt}
                  disabled={filteredData.length === 0}
                  className="py-3 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl font-black text-[9px] uppercase tracking-widest border border-slate-200 dark:border-slate-700 transition-all flex flex-col items-center justify-center gap-2 disabled:opacity-50"
                >
                  <Download size={16} />
                  <span>Export TXT</span>
                </button>
                <button 
                  onClick={handleExportExcel}
                  disabled={isExporting || data.length === 0}
                  className="py-3 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl font-black text-[9px] uppercase tracking-widest border border-slate-200 dark:border-slate-700 transition-all flex flex-col items-center justify-center gap-2"
                >
                  {isExporting ? <Loader2 size={16} className="animate-spin" /> : <FileSpreadsheet size={16} />}
                  <span>Export Excel</span>
                </button>
                <button 
                  onClick={createTableInCAD}
                  disabled={filteredData.length === 0 || loading}
                  className="py-3 bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded-xl font-black text-[9px] uppercase tracking-widest transition-all flex flex-col items-center justify-center gap-2 shadow-xl shadow-emerald-500/10 disabled:opacity-50"
                >
                  {loading ? <Loader2 size={16} className="animate-spin" /> : <Table size={16} />}
                  <span>Tableau CAD</span>
                </button>
             </div>
             <CadTableReceiptBanner
               receipt={tableReceipt}
               onDismiss={() => setTableReceipt(null)}
               onZoomError={(msg) => addToast(msg, 'error')}
             />
          </section>

        </div>

        {/* Settings Overlay (SettingsWindow.py equivalent) */}
        {showSettings && (
          <div className="absolute inset-0 z-20 bg-white/95 dark:bg-slate-950/90 backdrop-blur-md p-8 flex flex-col animate-in fade-in duration-200">
             <div className="flex items-center justify-between mb-8">
                <h3 className="text-lg font-black text-slate-900 dark:text-white uppercase tracking-widest">PARAMÈTRES DE COMPTAGE</h3>
                <button onClick={() => setShowSettings(false)} className="text-slate-500 hover:text-slate-900 dark:hover:text-white"><X size={24}/></button>
             </div>
             
             <div className="flex-1 space-y-6">
                <div className="space-y-4 p-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl">
                   <p className="text-[10px] font-black text-amber-500 uppercase tracking-widest mb-4">En-têtes de Colonne</p>
                   <div className="grid grid-cols-1 gap-4">
                      <div className="space-y-1.5">
                        <label className="text-[9px] font-bold text-slate-500 uppercase px-1">Titre du Tableau</label>
                        <input value={settings.title} onChange={(e) => setSettings({...settings, title: e.target.value})} className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl py-2 px-4 text-xs font-bold text-slate-700 dark:text-slate-200" />
                      </div>
                      <div className="grid grid-cols-3 gap-3">
                        <div className="space-y-1.5">
                          <label className="text-[9px] font-bold text-slate-500 uppercase px-1">Nom Bloc</label>
                          <input value={settings.headerName} onChange={(e) => setSettings({...settings, headerName: e.target.value})} className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl py-2 px-4 text-xs" />
                        </div>
                        <div className="space-y-1.5">
                          <label className="text-[9px] font-bold text-slate-500 uppercase px-1">Quantité</label>
                          <input value={settings.headerCount} onChange={(e) => setSettings({...settings, headerCount: e.target.value})} className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl py-2 px-4 text-xs" />
                        </div>
                        <div className="space-y-1.5">
                          <label className="text-[9px] font-bold text-slate-500 uppercase px-1">Type</label>
                          <input value={settings.headerType} onChange={(e) => setSettings({...settings, headerType: e.target.value})} className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl py-2 px-4 text-xs" />
                        </div>
                      </div>
                   </div>
                </div>

                <div className="grid grid-cols-2 gap-6">
                   <div className="p-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl">
                      <p className="text-[10px] font-black text-amber-500 uppercase tracking-widest mb-4">Trier par</p>
                      <div className="space-y-3">
                         <button onClick={() => setSettings({...settings, sortBy: 'name'})} className={`w-full py-2.5 rounded-xl border text-[10px] font-black uppercase transition-all ${settings.sortBy === 'name' ? 'bg-amber-500 text-slate-950 border-amber-400' : 'bg-slate-50 dark:bg-slate-950 text-slate-500 border-slate-200 dark:border-slate-800'}`}>Nom</button>
                         <button onClick={() => setSettings({...settings, sortBy: 'count'})} className={`w-full py-2.5 rounded-xl border text-[10px] font-black uppercase transition-all ${settings.sortBy === 'count' ? 'bg-amber-500 text-slate-950 border-amber-400' : 'bg-slate-50 dark:bg-slate-950 text-slate-500 border-slate-200 dark:border-slate-800'}`}>Quantité</button>
                      </div>
                   </div>
                   <div className="p-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl">
                      <p className="text-[10px] font-black text-amber-500 uppercase tracking-widest mb-4">Ordre</p>
                      <div className="space-y-3">
                         <button onClick={() => setSettings({...settings, sortOrder: 'asc'})} className={`w-full py-2.5 rounded-xl border text-[10px] font-black uppercase transition-all ${settings.sortOrder === 'asc' ? 'bg-amber-500 text-slate-950 border-amber-400' : 'bg-slate-50 dark:bg-slate-950 text-slate-500 border-slate-200 dark:border-slate-800'}`}>Croissant</button>
                         <button onClick={() => setSettings({...settings, sortOrder: 'desc'})} className={`w-full py-2.5 rounded-xl border text-[10px] font-black uppercase transition-all ${settings.sortOrder === 'desc' ? 'bg-amber-500 text-slate-950 border-amber-400' : 'bg-slate-50 dark:bg-slate-950 text-slate-500 border-slate-200 dark:border-slate-800'}`}>Décroissant</button>
                      </div>
                   </div>
                </div>
             </div>

             <button 
                onClick={() => setShowSettings(false)}
                className="w-full py-5 bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-2xl font-black text-xs uppercase tracking-widest shadow-2xl transition-all active:scale-95"
             >
               Appliquer & Fermer
             </button>
          </div>
        )}

        {/* Footer */}
        <div className="p-6 bg-slate-50 dark:bg-slate-950/50 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between px-10">
           <div className="flex items-center gap-3">
              <div className={`w-2 h-2 rounded-full ${heartbeat.connected ? 'bg-amber-500 animate-pulse' : 'bg-slate-200 dark:bg-slate-700'}`} />
              <span className="text-[10px] font-black text-slate-500 uppercase tracking-widest">
                {heartbeat.connected ? `Session CAD: ${heartbeat.active_document || 'connectée'}` : 'Session CAD: non connectée'}
              </span>
           </div>
           <div className="text-[9px] font-black text-slate-600 uppercase tracking-widest">KJL Block Intelligence Engine v1.2</div>
        </div>
      </div>
    </div>
  );
};

export default BlockCounterTool;
