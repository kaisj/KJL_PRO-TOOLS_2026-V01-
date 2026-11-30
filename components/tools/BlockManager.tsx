import React, { useState, useEffect, useMemo, useRef } from 'react';
import { 
  Package, Download, Edit3, Trash2, FolderSync, Box, Search, Filter, RefreshCw, Loader2, 
  X, CheckCircle2, AlertTriangle, FileDown, ChevronRight, Info, Layers, Settings2, 
  CheckSquare, Square, Copy, Zap, LayoutGrid, List, ArrowUpDown, ChevronUp, ChevronDown, 
  ExternalLink, MousePointer2, Paintbrush, FileText, Crosshair, Sliders, FolderOpen, Database
} from 'lucide-react';
import { CADService, CADHeartbeat } from '../../bridge';
import { Tooltip } from '../Tooltip';
import { useToast } from '../ToastContext';
import { readCachedJSON, writeCachedJSON, pruneOversizedCache } from '../../utils/localCache';

interface BlockDefinition {
  name: string;
  type: 'Static' | 'Dynamic';
  count: number;
  isUsed: boolean;
  isXRef: boolean;
  path: string;
}

// Custom high-density CAD vectors specific to block taxonomy
const getBlockPreviewSVGPath = (nameStr: string) => {
  const name = nameStr.toUpperCase();
  if (name.includes('VALVE') || name.includes('VLV') || name.includes('GATE') || name.includes('PIPE')) {
    return (
      <g strokeWidth="2.5" fill="none">
        {/* Left valve flange */}
        <polygon points="-28,-14 -28,14 0,0" stroke="currentColor" fill="rgba(16, 185, 129, 0.1)" />
        {/* Right valve flange */}
        <polygon points="28,-14 28,14 0,0" stroke="currentColor" fill="rgba(16, 185, 129, 0.1)" />
        {/* Center flow ring/body */}
        <circle cx="0" cy="0" r="6.5" stroke="currentColor" fill="currentColor" />
        {/* Top actuator handwheel / spindle detail */}
        <line x1="0" y1="0" x2="0" y2="-24" stroke="currentColor" />
        <line x1="-12" y1="-24" x2="12" y2="-24" stroke="currentColor" />
        <circle cx="-12" cy="-24" r="2" fill="currentColor" />
        <circle cx="12" cy="-24" r="2" fill="currentColor" />
      </g>
    );
  }
  if (name.includes('TREE') || name.includes('PLANT') || name.includes('VEG') || name.includes('LANDSCAPE')) {
    return (
      <g strokeWidth="2" fill="none">
        {/* Organic crown rings */}
        <circle cx="0" cy="0" r="32" stroke="currentColor" strokeDasharray="3,3" />
        <circle cx="0" cy="0" r="26" stroke="currentColor" fill="rgba(34, 197, 94, 0.05)" />
        <circle cx="0" cy="0" r="18" stroke="currentColor" />
        <circle cx="0" cy="0" r="8" stroke="currentColor" fill="rgba(34, 197, 94, 0.2)" />
        {/* Top-down branching indicators */}
        <line x1="0" y1="0" x2="0" y2="-26" stroke="currentColor" />
        <line x1="0" y1="0" x2="18" y2="18" stroke="currentColor" />
        <line x1="0" y1="0" x2="-18" y2="18" stroke="currentColor" />
        <line x1="10" y1="10" x2="22" y2="4" stroke="currentColor" strokeWidth="1" />
        <line x1="-10" y1="10" x2="-22" y2="4" stroke="currentColor" strokeWidth="1" />
      </g>
    );
  }
  if (name.includes('DOOR') || name.includes('SWING') || name.includes('ARCH') || name.includes('PORTAL')) {
    return (
      <g strokeWidth="2.5" fill="none">
        {/* Door frame jambs/walls */}
        <line x1="-30" y1="30" x2="30" y2="30" stroke="currentColor" strokeWidth="1" strokeDasharray="3,3" />
        {/* Door hinge joint point */}
        <circle cx="-30" cy="30" r="3" fill="currentColor" />
        {/* Door leaf panel swung at 90 deg */}
        <line x1="-30" y1="30" x2="-30" y2="-25" stroke="currentColor" strokeWidth="3.5" />
        {/* Elegant door leaf arc segment */}
        <path d="M -30 -25 A 55 55 0 0 1 25 30" stroke="currentColor" strokeDasharray="2,2" />
        <line x1="25" y1="28" x2="25" y2="32" stroke="currentColor" />
      </g>
    );
  }
  if (name.includes('COL') || name.includes('STRUCT') || name.includes('PILLAR') || name.includes('SUPPORT')) {
    return (
      <g strokeWidth="2" fill="none">
        {/* Column steel plate profile */}
        <rect x="-24" y="-24" width="48" height="48" stroke="currentColor" strokeWidth="2.5" fill="rgba(59, 130, 246, 0.05)" />
        {/* Foundation hatch indicators */}
        <line x1="-24" y1="-8" x2="-8" y2="-24" stroke="currentColor" opacity="0.4" strokeWidth="1" />
        <line x1="-24" y1="8" x2="8" y2="-24" stroke="currentColor" opacity="0.4" strokeWidth="1" />
        <line x1="-24" y1="24" x2="24" y2="-24" stroke="currentColor" opacity="0.4" strokeWidth="1" />
        <line x1="-8" y1="24" x2="24" y2="-8" stroke="currentColor" opacity="0.4" strokeWidth="1" />
        <line x1="8" y1="24" x2="24" y2="8" stroke="currentColor" opacity="0.4" strokeWidth="1" />
        {/* Central core anchor bolt structure */}
        <circle cx="0" cy="0" r="6" stroke="currentColor" fill="currentColor" />
        <circle cx="0" cy="0" r="14" stroke="currentColor" strokeDasharray="2,2" />
      </g>
    );
  }
  if (name.includes('CHAIR') || name.includes('DESK') || name.includes('FURNITURE') || name.includes('TABLE') || name.includes('BENCH')) {
    return (
      <g strokeWidth="2" fill="none">
        {/* Desk Outline */}
        <rect x="-35" y="-35" width="70" height="15" rx="3" stroke="currentColor" fill="rgba(168, 85, 247, 0.05)" />
        {/* Keyboard detail */}
        <rect x="-14" y="-30" width="28" height="6" rx="1" stroke="currentColor" strokeWidth="1" />
        {/* Chair back support cushion */}
        <path d="M -15,22 C -15,31 15,31 15,22" stroke="currentColor" strokeWidth="2.5" />
        {/* Ergonomic main seat rest cushion */}
        <rect x="-16" y="-6" width="32" height="24" rx="5" stroke="currentColor" strokeWidth="2.5" fill="rgba(168, 85, 247, 0.1)" />
        {/* Office arms */}
        <rect x="-21" y="-1" width="3" height="14" rx="1" stroke="currentColor" />
        <rect x="18" y="-1" width="3" height="14" rx="1" stroke="currentColor" />
      </g>
    );
  }
  if (name.includes('CAR') || name.includes('VEHICLE') || name.includes('PARK') || name.includes('AUTO') || name.includes('BUS')) {
    return (
      <g strokeWidth="2" fill="none">
        {/* Passenger vehicle body envelope */}
        <rect x="-17" y="-34" width="34" height="68" rx="7" stroke="currentColor" strokeWidth="2.5" fill="rgba(249, 115, 22, 0.05)" />
        {/* Front wrap windshield */}
        <path d="M -13,-11 L 13,-11 L 10,-3 L -10,-3 Z" stroke="currentColor" fill="rgba(249, 115, 22, 0.1)" />
        {/* Rear boot windscreen */}
        <path d="M -12,19 L 12,19 L 10,14 L -10,14 Z" stroke="currentColor" />
        {/* Wheel treads details */}
        <rect x="-20" y="-23" width="3" height="11" rx="1.5" fill="currentColor" stroke="none" />
        <rect x="17" y="-23" width="3" height="11" rx="1.5" fill="currentColor" stroke="none" />
        <rect x="-20" y="11" width="3" height="11" rx="1.5" fill="currentColor" stroke="none" />
        <rect x="17" y="11" width="3" height="11" rx="1.5" fill="currentColor" stroke="none" />
        {/* Front hood line */}
        <line x1="-17" y1="-11" x2="17" y2="-11" stroke="currentColor" strokeWidth="1" />
        <line x1="-17" y1="19" x2="17" y2="19" stroke="currentColor" strokeWidth="1" />
      </g>
    );
  }
  // Generic beautiful Engineering blueprint compass target
  return (
    <g strokeWidth="2" fill="none">
      {/* Outer technical compass circle */}
      <circle cx="0" cy="0" r="28" stroke="currentColor" />
      {/* Target internal ring */}
      <circle cx="0" cy="0" r="15" stroke="currentColor" strokeDasharray="3,1" />
      {/* Diagonal drafting crosshairs */}
      <polygon points="0,-9 9,0 0,9 -9,0" stroke="currentColor" strokeWidth="2.5" fill="rgba(6, 182, 212, 0.05)" />
      {/* Axis pointer projections */}
      <line x1="-34" y1="0" x2="34" y2="0" stroke="currentColor" strokeWidth="1" opacity="0.3" />
      <line x1="0" y1="-34" x2="0" y2="34" stroke="currentColor" strokeWidth="1" opacity="0.3" />
    </g>
  );
};

interface BlockManagerProps {
  activeFile?: string;
}

const BlockManager: React.FC<BlockManagerProps> = ({ activeFile = '' }) => {
  const { addToast } = useToast();
  const [blocks, setBlocks] = useState<BlockDefinition[]>([]);
  const [loading, setLoading] = useState(false);
  const [isConnected, setIsConnected] = useState(CADHeartbeat.getState().connected);

  useEffect(() => CADHeartbeat.subscribe((state) => setIsConnected(state.connected)), []);

  const formatCoord = (value?: number) =>
    typeof value === 'number' && Number.isFinite(value) ? value.toFixed(2) : '—';
  const [viewMode, setViewMode] = useState<'grid' | 'table'>('grid');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedBlockNames, setSelectedBlockNames] = useState<string[]>([]);
  const [exportPath, setExportPath] = useState('C:/KJL_Library/Blocks/');

  // Custom added enhancement state controllers
  const [sidebarTab, setSidebarTab] = useState<'wblock' | 'rename' | 'inspector'>('inspector');
  
  // Batch Rename settings state
  const [renamePrefix, setRenamePrefix] = useState('');
  const [renameSuffix, setRenameSuffix] = useState('');
  const [renameFind, setRenameFind] = useState('');
  const [renameReplace, setRenameReplace] = useState('');
  const [renameCase, setRenameCase] = useState<'keep' | 'upper' | 'lower'>('keep');

  // Inspector and Coordinates persistence state
  type Point = { x: number; y: number; z: number };
  const [activeBlockName, setActiveBlockName] = useState<string | null>(null);
  // Live coordinates come from AutoCAD; only user-edited values are persisted.
  const [insertionPoints, setInsertionPoints] = useState<Record<string, Point>>({});
  const [localInsertionOverrides, setLocalInsertionOverrides] = useState<Record<string, Point>>({});
  const cacheWarningShown = useRef(false);
  const [stepSize, setStepSize] = useState<number>(1.0);

  const updateInsertionPoint = (name: string, point: Point) => {
    setInsertionPoints(prev => ({ ...prev, [name]: point }));
    setLocalInsertionOverrides(prev => ({ ...prev, [name]: point }));
  };

  const cacheKeyDefs = useMemo(() => `kjl_opt_block_defs_${activeFile || 'default'}`, [activeFile]);
  const cacheKeyInsertions = useMemo(() => `kjl_opt_block_insertions_${activeFile || 'default'}`, [activeFile]);

  const fetchBlocks = async (forceFresh = false) => {
    setLoading(true);
    if (!forceFresh) {
      const cached = readCachedJSON<BlockDefinition[]>(cacheKeyDefs);
      if (Array.isArray(cached) && cached.length > 0) {
        setBlocks(cached);
        setLoading(false);
        addToast(`Base de définitions de [${activeFile || 'default'}] chargée !`, "info");
        return;
      }
    }

    try {
      const data = await CADService.scanBlockDefinitions();
      if (Array.isArray(data)) {
        setBlocks(data);
        const write = writeCachedJSON(cacheKeyDefs, data);
        if (!write.ok) {
          addToast(`Cache des définitions non enregistré : ${write.error}`, "error");
        }
        if (forceFresh) {
          addToast(`[${activeFile || 'Dessin'}] Base de définitions CAO rafraîchie : ${data.length} blocs trouvés.`, "success");
        }
      } else {
        addToast(`Échec de la récupération des définitions : ${data?.error || 'réponse inattendue'}`, "error");
      }
    }
    catch (e: any) {
      console.error(e);
      addToast(`Échec de la récupération des définitions de blocs : ${e?.message || String(e)}`, "error");
    }
    finally { 
      setLoading(false); 
    }
  };

  useEffect(() => { 
    fetchBlocks(); 
  }, [activeFile, cacheKeyDefs]);

  // Read real insertion points from AutoCAD; only locally edited values override them.
  useEffect(() => {
    let alive = true;
    // Free space from legacy caches that stored the whole CAD insertion set.
    for (const key of pruneOversizedCache()) {
      console.warn(`[BlockManager] ancien cache volumineux supprimé : ${key}`);
    }
    const savedOverrides = readCachedJSON<Record<string, Point>>(cacheKeyInsertions) || {};
    setLocalInsertionOverrides(savedOverrides);

    CADService.getBlockInsertionPoints()
      .then((points: any) => {
        if (!alive || !points || points.error || typeof points !== 'object') return;
        setInsertionPoints({ ...points, ...savedOverrides });
      })
      .catch((err: any) => {
        console.error(err);
      });

    const firstBlock = blocks[0]?.name;
    if (firstBlock && !activeBlockName) setActiveBlockName(firstBlock);
    return () => { alive = false; };
  }, [blocks, cacheKeyInsertions]);

  // Persist ONLY local edits — never the full AutoCAD insertion dataset.
  useEffect(() => {
    if (Object.keys(localInsertionOverrides).length === 0) return;
    const write = writeCachedJSON(cacheKeyInsertions, localInsertionOverrides);
    if (!write.ok && !cacheWarningShown.current) {
      cacheWarningShown.current = true;
      addToast(`Coordonnées locales non sauvegardées : ${write.error}`, "error");
    }
  }, [localInsertionOverrides, cacheKeyInsertions, addToast]);

  const filteredBlocks = useMemo(() => {
    return (blocks || []).filter(b => b.name.toLowerCase().includes(searchQuery.toLowerCase()));
  }, [blocks, searchQuery]);

  const toggleSelect = (name: string) => {
    setSelectedBlockNames(prev => prev.includes(name) ? prev.filter(n => n !== name) : [...prev, name]);
  };

  const handleSelectAll = () => {
    setSelectedBlockNames(filteredBlocks.map(b => b.name));
  };

  const handleClearAll = () => {
    setSelectedBlockNames([]);
  };

  const handleSelectDynamicOnly = () => {
    setSelectedBlockNames(blocks.filter(b => b.type === 'Dynamic').map(b => b.name));
  };

  const handleSelectStaticOnly = () => {
    setSelectedBlockNames(blocks.filter(b => b.type === 'Static').map(b => b.name));
  };

  const handleBrowseFolder = async () => {
    try {
      const folder = await CADService.browseLocalFolder();
      if (folder) {
        setExportPath(folder);
      }
    } catch (e) {
      console.error(e);
    }
  };

  const handlePurgeUnused = async () => {
    setLoading(true);
    try {
      const res = await CADService.purgeUnusedBlocks();
      if (res && res.success) {
        addToast(`Purge des blocs inutilisés terminée : ${res.purgedCount || 0} blocs supprimés !`, "success");
        fetchBlocks();
      }
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  const handleExportBlocks = async () => {
    if (selectedBlockNames.length === 0) return;
    setLoading(true);
    try {
      const res = await CADService.batchExportWBlocks(selectedBlockNames, exportPath, {});
      if (res && res.success) {
        addToast(`${selectedBlockNames.length} blocs exportés avec succès vers ${exportPath}`, "success");
      }
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  // Switch Active Single-Block configuration in Inspector
  const handleSelectBlockCard = (name: string) => {
    setActiveBlockName(name);
    setSidebarTab('inspector');
  };

  const computeRenamed = (name: string) => {
    let next = name;
    if (renameFind) next = next.split(renameFind).join(renameReplace);
    next = `${renamePrefix}${next}${renameSuffix}`;
    if (renameCase === 'upper') next = next.toUpperCase();
    if (renameCase === 'lower') next = next.toLowerCase();
    return next;
  };

  const handleBatchRename = async () => {
    if (selectedBlockNames.length === 0) {
      addToast("Veuillez sélectionner un ou plusieurs blocs à renommer en lot.", "error");
      return;
    }

    setLoading(true);
    let renamed = 0;
    try {
      for (const oldName of selectedBlockNames) {
        const newName = computeRenamed(oldName);
        if (!newName || newName === oldName) continue;
        const res = await CADService.renameBlock(oldName, newName);
        if (res?.error || res?.success === false) {
          throw new Error(res?.error || `AutoCAD a refusé le renommage de ${oldName}`);
        }
        renamed += 1;
      }
      await fetchBlocks(true);
      setSelectedBlockNames([]);
      addToast(`${renamed} bloc(s) renommé(s) dans AutoCAD.`, "success");
      setRenamePrefix('');
      setRenameSuffix('');
      setRenameFind('');
      setRenameReplace('');
    } catch (err: any) {
      addToast(`Renommage impossible : ${err?.message || String(err)}`, "error");
    } finally {
      setLoading(false);
    }
  };

  // Modify Insertion point state dynamically
  const handleCoordChange = (axis: 'x' | 'y' | 'z', value: number) => {
    if (!activeBlockName) return;
    updateInsertionPoint(activeBlockName, {
      ...(insertionPoints[activeBlockName] || { x: 0, y: 0, z: 0 }),
      [axis]: parseFloat(value.toFixed(2)) || 0
    });
  };

  // Increment/Decrement via DPAD controller buttons
  const handleStepCoord = (axis: 'x' | 'y', direction: 'inc' | 'dec') => {
    if (!activeBlockName) return;
    const current = insertionPoints[activeBlockName] || { x: 0, y: 0, z: 0 };
    const delta = direction === 'inc' ? stepSize : -stepSize;
    handleCoordChange(axis, current[axis] + delta);
  };

  // Quick preset positioning configurations
  const handlePresetCoord = (preset: 'centroid' | 'left' | 'right' | 'offset') => {
    if (!activeBlockName) return;
    let target = { x: 0, y: 0, z: 0 };
    if (preset === 'left') target = { x: -8.00, y: 0.00, z: 0.00 };
    else if (preset === 'right') target = { x: 8.00, y: 0.00, z: 0.00 };
    else if (preset === 'offset') target = { x: 5.00, y: 5.00, z: 0.00 };
    
    updateInsertionPoint(activeBlockName, target);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 h-[calc(100vh-160px)] animate-in fade-in duration-500">
      {/* Left Tabbed Workspace Side Controls */}
      <div className="lg:col-span-4 space-y-4 overflow-y-auto pr-2 custom-scrollbar flex flex-col">
        {/* Workspace Action Tabs */}
        <div className="flex bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-[1.5rem] p-1 shrink-0">
          <Tooltip content="Inspect active block geometric and coordinates details" position="bottom" className="flex-1">
            <button 
              onClick={() => setSidebarTab('inspector')}
              className={`w-full py-2.5 text-[10px] font-black rounded-xl transition-all uppercase tracking-wider ${sidebarTab === 'inspector' ? 'bg-cyan-500 text-white dark:text-slate-950 shadow-md' : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'}`}
            >
              INSPECTOR
            </button>
          </Tooltip>
          <Tooltip content="Quickly rename multiple CAD block definitions simultaneously" position="bottom" className="flex-1">
            <button 
              onClick={() => setSidebarTab('rename')}
              className={`w-full py-2.5 text-[10px] font-black rounded-xl transition-all uppercase tracking-wider relative ${sidebarTab === 'rename' ? 'bg-amber-500 text-white dark:text-slate-950 shadow-md' : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'}`}
            >
              BATCH RENAME
              {selectedBlockNames.length > 0 && (
                <span className="absolute -top-1 right-1 bg-gradient-to-r from-amber-500 to-orange-500 text-white text-[8px] font-extrabold w-4 h-4 rounded-full flex items-center justify-center border border-white dark:border-slate-900 shadow">
                  {selectedBlockNames.length}
                </span>
              )}
            </button>
          </Tooltip>
          <Tooltip content="Export block definitions to separate dwg library files" position="bottom" className="flex-1">
            <button 
              onClick={() => setSidebarTab('wblock')}
              className={`w-full py-2.5 text-[10px] font-black rounded-xl transition-all uppercase tracking-wider ${sidebarTab === 'wblock' ? 'bg-emerald-500 text-white dark:text-slate-950 shadow-md' : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'}`}
            >
              WBLOCK
            </button>
          </Tooltip>
        </div>

        {/* Tab 1: CAD ACTIVE BLOCK INSPECTOR & THUMBNAIL PREVIEW */}
        {sidebarTab === 'inspector' && (
          <div className="space-y-4 animate-in fade-in duration-200">
            {activeBlockName ? (
              <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-[2rem] p-5 shadow-xl space-y-4">
                
                {/* Header detail */}
                <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
                  <div className="flex items-center gap-2">
                    <Crosshair size={16} className="text-cyan-500 animate-spin" strokeWidth={2.5} />
                    <span className="text-[10px] font-black text-slate-800 dark:text-slate-100 uppercase tracking-widest">APERÇU SCHÉMATIQUE DU BLOC</span>
                  </div>
                  <span className="px-2.5 py-0.5 rounded-full text-[8px] font-black bg-cyan-500/10 text-cyan-600 dark:text-cyan-400 uppercase tracking-wider">
                    {blocks.find(b => b.name === activeBlockName)?.type || 'Static'}
                  </span>
                </div>

                {/* Block Taxonomy Metadata */}
                <div>
                  <span className="text-[8px] font-black text-slate-400 uppercase tracking-widest block mb-0.5">ACTIVE BLOCK DEFINITION</span>
                  <h4 className="text-sm font-black text-slate-800 dark:text-slate-100 uppercase truncate" title={activeBlockName}>
                    {activeBlockName}
                  </h4>
                </div>

                {/* Dynamic AutoCAD Vector Canvas/Generator with Coordinate Axis Overlay */}
                <div className="relative bg-slate-950 rounded-[2rem] border-2 border-slate-900 p-5 flex flex-col items-center justify-center h-48 overflow-hidden group/canvas shadow-inner">
                  {/* AutoCAD crosshairs cursor watermark */}
                  <div className="absolute inset-x-0 top-1/2 h-px bg-slate-800/40 pointer-events-none" />
                  <div className="absolute inset-y-0 left-1/2 w-px bg-slate-800/40 pointer-events-none" />
                  
                  {/* Floating coordinate value output readout */}
                  <div className="absolute bottom-2.5 left-2.5 bg-slate-900/90 px-2.5 py-1 rounded border border-slate-800 font-mono text-[9px] text-emerald-500 flex items-center gap-1.5 shadow">
                    <span className="w-1.5 h-1.5 bg-emerald-500 rounded-full animate-ping" />
                    <span>X: {formatCoord(insertionPoints[activeBlockName]?.x)}</span>
                    <span>Y: {formatCoord(insertionPoints[activeBlockName]?.y)}</span>
                  </div>

                  <div className="absolute top-2.5 right-2.5 bg-slate-900/90 px-2 py-0.5 rounded border border-slate-800 text-[8px] font-black text-slate-400 select-none">
                    ICÔNE SCHÉMATIQUE
                  </div>
                  <div className="absolute top-2.5 left-2.5 bg-slate-900/90 px-2 py-0.5 rounded border border-slate-800 text-[8px] font-bold text-amber-400 select-none">
                    GÉOMÉTRIE CAO NON CHARGÉE
                  </div>

                  <svg viewBox="-50 -50 100 100" className="w-36 h-36 text-emerald-400 fill-none relative z-10 select-none transition-transform duration-300">
                    <pattern id="gridDots" width="8" height="8" patternUnits="userSpaceOnUse">
                      <circle cx="0" cy="0" r="0.5" fill="rgb(71, 85, 105)" opacity="0.6" />
                    </pattern>
                    <rect x="-50" y="-50" width="100" height="100" fill="url(#gridDots)" />

                    {/* Red X Axis & Green Y Axis */}
                    <line x1="-45" y1="0" x2="45" y2="0" stroke="rgba(239, 68, 68, 0.4)" strokeWidth="0.75" />
                    <line x1="0" y1="-45" x2="0" y2="45" stroke="rgba(34, 197, 94, 0.4)" strokeWidth="0.75" />

                    {/* Geometry Group: translate inversely to block coordinates so origin stays center but drawing shifts */}
                    <g transform={`translate(${-(insertionPoints[activeBlockName]?.x || 0) * 2.5}, ${(insertionPoints[activeBlockName]?.y || 0) * 2.5})`} className="transition-transform duration-200">
                      {getBlockPreviewSVGPath(activeBlockName)}
                    </g>

                    {/* Laser Cyan Insertion Target at Origin center (0,0) */}
                    <g>
                      <circle cx="0" cy="0" r="4.5" stroke="#06b6d4" strokeWidth="1.5" />
                      <circle cx="0" cy="0" r="1" fill="#06b6d4" />
                      <line x1="-7" y1="0" x2="7" y2="0" stroke="#06b6d4" strokeWidth="1" />
                      <line x1="0" y1="-7" x2="0" y2="7" stroke="#06b6d4" strokeWidth="1" />
                    </g>
                  </svg>
                </div>

                {/* Insertion Point coordinate inputs */}
                <div className="space-y-3">
                  <span className="text-[9px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest block pl-1">Coordinates (Local units)</span>
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="text-[8px] font-black text-slate-500 uppercase block text-center mb-1">X Coord</label>
                      <input 
                        type="number" 
                        step={stepSize}
                        value={(insertionPoints[activeBlockName]?.x || 0)} 
                        onChange={(e) => handleCoordChange('x', parseFloat(e.target.value))} 
                        className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl py-2 text-center text-xs font-mono font-bold text-slate-800 dark:text-slate-200 outline-none focus:ring-1 focus:ring-cyan-500/50" 
                      />
                    </div>
                    <div>
                      <label className="text-[8px] font-black text-slate-500 uppercase block text-center mb-1">Y Coord</label>
                      <input 
                        type="number" 
                        step={stepSize}
                        value={(insertionPoints[activeBlockName]?.y || 0)} 
                        onChange={(e) => handleCoordChange('y', parseFloat(e.target.value))} 
                        className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl py-2 text-center text-xs font-mono font-bold text-slate-800 dark:text-slate-200 outline-none focus:ring-1 focus:ring-cyan-500/50" 
                      />
                    </div>
                    <div>
                      <label className="text-[8px] font-black text-slate-500 uppercase block text-center mb-1">Z Coord (Ele)</label>
                      <input 
                        type="number" 
                        step={stepSize}
                        value={(insertionPoints[activeBlockName]?.z || 0)} 
                        onChange={(e) => handleCoordChange('z', parseFloat(e.target.value))} 
                        className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl py-2 text-center text-xs font-mono font-bold text-slate-800 dark:text-slate-200 outline-none focus:ring-1 focus:ring-cyan-500/50" 
                      />
                    </div>
                  </div>
                </div>

                {/* Step scale + Dpad Nudge tool */}
                <div className="flex items-center justify-between border-t border-slate-100 dark:border-slate-800 pt-3">
                  <div className="space-y-1 bg-slate-50 dark:bg-slate-950 p-2.5 rounded-2xl border border-slate-100 dark:border-slate-850">
                    <span className="text-[8px] font-black text-slate-400 uppercase block mb-1">COORDS STEP</span>
                    <div className="flex bg-slate-200 dark:bg-slate-900 border border-slate-300 dark:border-slate-800 rounded-lg p-0.5">
                      {[0.5, 1.0, 5.0].map(sz => (
                        <button
                          key={sz}
                          onClick={() => setStepSize(sz)}
                          className={`px-1.5 py-0.5 rounded text-[8px] font-black ${stepSize === sz ? 'bg-cyan-500 text-white dark:text-slate-950 shadow-sm' : 'text-slate-500'}`}
                        >
                          {sz.toFixed(1)}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Micro DPAD Controller */}
                  <div className="relative w-18 h-18 bg-slate-100 dark:bg-slate-950 rounded-full border border-slate-200 dark:border-slate-800 p-0.5 flex items-center justify-center shrink-0 shadow-md">
                    <button 
                      onClick={() => handleStepCoord('y', 'inc')}
                      className="absolute top-1 text-slate-400 hover:text-cyan-500 active:scale-95 transition-all p-0.5"
                      title="Nudge Up (+Y)"
                    >
                      <ChevronUp size={14} />
                    </button>
                    <button 
                      onClick={() => handleStepCoord('x', 'dec')}
                      className="absolute left-1 text-slate-400 hover:text-cyan-500 active:scale-95 transition-all p-0.5"
                      title="Nudge Left (-X)"
                    >
                      <ChevronRight size={14} className="rotate-180" />
                    </button>
                    <Tooltip content="Reset pivot offset back to origin (0,0)" position="top" className="col-start-2 row-start-2 justify-self-center z-10">
                      <button 
                        onClick={() => {
                          if (activeBlockName) {
                            updateInsertionPoint(activeBlockName, { x: 0, y: 0, z: 0 });
                          }
                        }}
                        className="w-5.5 h-5.5 bg-white dark:bg-slate-850 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-full flex items-center justify-center text-slate-500 hover:text-cyan-500 transition-all text-[7px] font-black border border-slate-200 dark:border-slate-700 shadow"
                      >
                        0,0
                      </button>
                    </Tooltip>
                    <button 
                      onClick={() => handleStepCoord('x', 'inc')}
                      className="absolute right-1 text-slate-400 hover:text-cyan-500 active:scale-95 transition-all p-0.5"
                      title="Nudge Right (+X)"
                    >
                      <ChevronRight size={14} />
                    </button>
                    <button 
                      onClick={() => handleStepCoord('y', 'dec')}
                      className="absolute bottom-1 text-slate-400 hover:text-cyan-500 active:scale-95 transition-all p-0.5"
                      title="Nudge Down (-Y)"
                    >
                      <ChevronDown size={14} />
                    </button>
                  </div>
                </div>

                {/* Preset Fast buttons */}
                <div className="space-y-1.5">
                  <span className="text-[8px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest pl-1 block">Origin Pivot Presets</span>
                  <div className="grid grid-cols-4 gap-1.5 text-[8px] font-black uppercase">
                    {[
                      { k: 'centroid', l: 'Centroid' },
                      { k: 'left', l: 'Left Base' },
                      { k: 'right', l: 'Right Base' },
                      { k: 'offset', l: 'Offset' }
                    ].map(pr => (
                      <button
                        key={pr.k}
                        onClick={() => handlePresetCoord(pr.k as any)}
                        className="py-1.5 bg-slate-50 dark:bg-slate-950 border border-slate-250 dark:border-slate-850 hover:border-cyan-500 hover:text-cyan-500 rounded-lg transition-all"
                      >
                        {pr.l}
                      </button>
                    ))}
                  </div>
                </div>

              </section>
            ) : (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-[2rem] p-8 shadow-xl text-center text-slate-450 space-y-2">
                <Box size={32} className="mx-auto text-slate-300 dark:text-slate-700 opacity-60 animate-bounce" />
                <h4 className="text-[10px] font-black uppercase tracking-widest">No Active Definition</h4>
                <p className="text-[9px] text-slate-500 leading-tight">
                  Select a block definition in the right main directory map to load vectors.
                </p>
              </div>
            )}
          </div>
        )}

        {/* Tab 2: BATCH RENAME */}
        {sidebarTab === 'rename' && (
          <div className="space-y-4 animate-in fade-in duration-200">
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-amber-500/20 rounded-[2rem] p-5 shadow-xl space-y-4">
              <div className="flex items-center gap-2 border-b border-slate-100 dark:border-slate-800 pb-3 mb-1">
                 <MousePointer2 size={16} className="text-amber-500" strokeWidth={2.5} />
                 <h4 className="text-[10px] font-black text-slate-800 dark:text-slate-100 uppercase tracking-widest">BATCH RENAME WORKSPACE</h4>
              </div>

              {/* Status information block */}
              <div className="bg-slate-50 dark:bg-slate-950 p-4 rounded-2xl border border-slate-200 dark:border-slate-850 space-y-1.5">
                 <span className="text-[8px] font-black text-slate-400 dark:text-slate-500 uppercase block tracking-widest">ACTIVATED TARGETS</span>
                 <p className="text-[11px] text-slate-700 dark:text-slate-300 font-bold uppercase">
                   RENAME <span className="text-amber-500 font-black">{selectedBlockNames.length}</span> SELECTED DEFINITIONS
                 </p>
                 {selectedBlockNames.length === 0 ? (
                   <div className="border border-amber-500/30 bg-amber-500/5 p-2 rounded-xl text-[9px] text-amber-600 dark:text-amber-400 leading-tight">
                     * Select blocks in the directory by checking their checkbox square anchors first.
                   </div>
                 ) : (
                   <p className="text-[9px] text-slate-450 leading-tight italic">
                     Changes affect active workspace memory, batching safe prefix & suffix rules.
                   </p>
                 )}
              </div>

              <div className="space-y-3">
                <div>
                  <label className="text-[8px] font-black text-slate-400 uppercase tracking-wider block mb-1">ADD PREFIX</label>
                  <input 
                    type="text" 
                    placeholder="e.g. DETAIL_DRW_" 
                    value={renamePrefix} 
                    onChange={e => setRenamePrefix(e.target.value)} 
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs font-mono font-bold text-slate-850 dark:text-slate-200 outline-none focus:border-amber-500" 
                  />
                </div>

                <div>
                  <label className="text-[8px] font-black text-slate-400 uppercase tracking-wider block mb-1">ADD SUFFIX</label>
                  <input 
                    type="text" 
                    placeholder="e.g. _ELEC_V1" 
                    value={renameSuffix} 
                    onChange={e => setRenameSuffix(e.target.value)} 
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs font-mono font-bold text-slate-850 dark:text-slate-200 outline-none focus:border-amber-500" 
                  />
                </div>

                <div className="border-t border-slate-100 dark:border-slate-800 pt-3 space-y-1.5">
                  <span className="text-[8px] font-black text-slate-400 uppercase block tracking-widest">TEXT REPLACEMENT FILTER</span>
                  <div className="grid grid-cols-2 gap-2">
                    <input 
                      type="text" 
                      placeholder="Find exact..." 
                      value={renameFind} 
                      onChange={e => setRenameFind(e.target.value)} 
                      className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3.5 py-2 text-xs font-bold text-slate-850 dark:text-slate-200 outline-none focus:border-amber-500" 
                    />
                    <input 
                      type="text" 
                      placeholder="Replace..." 
                      value={renameReplace} 
                      onChange={e => setRenameReplace(e.target.value)} 
                      className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3.5 py-2 text-xs font-bold text-slate-850 dark:text-slate-200 outline-none focus:border-amber-500" 
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <span className="text-[8px] font-black text-slate-400 uppercase block tracking-widest">LETTER CASE OPTION</span>
                  <div className="grid grid-cols-3 gap-1 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-0.5 rounded-xl uppercase text-[8px] font-black">
                    {[
                      { k: 'keep', l: 'Keep Case' },
                      { k: 'upper', l: 'UPPERCASE' },
                      { k: 'lower', l: 'lowercase' }
                    ].map(cs => (
                      <button
                        key={cs.k}
                        type="button"
                        onClick={() => setRenameCase(cs.k as any)}
                        className={`py-1.5 rounded-lg text-center font-extrabold ${renameCase === cs.k ? 'bg-amber-500 text-white dark:text-slate-950 shadow-sm' : 'text-slate-400'}`}
                      >
                        {cs.l}
                      </button>
                    ))}
                  </div>
                </div>

                <button 
                  onClick={handleBatchRename}
                  disabled={selectedBlockNames.length === 0}
                  className="w-full py-3.5 bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600 text-white dark:text-slate-950 rounded-2xl font-black text-xs uppercase tracking-widest shadow-lg transition-all disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                >
                  <Paintbrush size={14} /> EXECUTE BULK RENAME
                </button>
              </div>
            </section>
          </div>
        )}

        {/* Tab 3: WBLOCK EXPORT */}
        {sidebarTab === 'wblock' && (
          <div className="space-y-4 animate-in fade-in duration-200">
            {/* WBLOCK PAR LOT */}
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-emerald-500/20 rounded-[2rem] p-5 shadow-xl relative overflow-hidden">
              <div className="flex items-center gap-3 border-b border-slate-100 dark:border-slate-800 pb-3 mb-3">
                 <CheckSquare size={16} className="text-emerald-600 dark:text-emerald-500" />
                 <h4 className="text-[10px] font-black text-slate-800 dark:text-slate-100 uppercase tracking-widest">WBLOCK (PAR LOT)</h4>
                 <div className="absolute top-4 right-4 text-slate-200 dark:text-slate-800 pointer-events-none">
                   <Copy size={36} className="opacity-10" />
                 </div>
              </div>
              
              <div className="space-y-3">
                 <div className="flex items-center justify-between px-1">
                    <span className="text-[8px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-wider">SELECTION REGISTRY</span>
                    <span className="px-2 py-0.5 rounded-full text-[9px] font-black bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 uppercase">
                      {selectedBlockNames.length} SELECTED
                    </span>
                 </div>

                 {/* Select All / Clear All Buttons */}
                 <div className="grid grid-cols-2 gap-2">
                   <button 
                     onClick={handleSelectAll}
                     className="py-2 bg-slate-50 dark:bg-slate-950 hover:bg-slate-100 dark:hover:bg-slate-900 text-slate-600 dark:text-slate-300 rounded-xl border border-slate-200 dark:border-slate-800 transition-all text-[9px] font-bold uppercase tracking-wider"
                   >
                     SELECT ALL
                   </button>
                   <button 
                     onClick={handleClearAll}
                     className="py-2 bg-slate-50 dark:bg-slate-950 hover:bg-slate-100 dark:hover:bg-slate-900 text-slate-600 dark:text-slate-300 rounded-xl border border-slate-200 dark:border-slate-800 transition-all text-[9px] font-bold uppercase tracking-wider"
                   >
                     CLEAR ALL
                   </button>
                 </div>

                 {/* Filters Buttons */}
                 <div className="grid grid-cols-2 gap-2">
                   <button 
                     onClick={handleSelectDynamicOnly}
                     className="py-2 bg-amber-500/5 hover:bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20 rounded-xl transition-all text-[9px] font-bold uppercase tracking-wider"
                   >
                     DYNAMIC ONLY
                   </button>
                   <button 
                     onClick={handleSelectStaticOnly}
                     className="py-2 bg-blue-500/5 hover:bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20 rounded-xl transition-all text-[9px] font-bold uppercase tracking-wider"
                   >
                     STATIC ONLY
                   </button>
                 </div>

                 {/* Large Export Button */}
                 <button 
                   onClick={handleExportBlocks}
                   disabled={selectedBlockNames.length === 0}
                   className="w-full py-3 bg-emerald-500 hover:bg-emerald-600 dark:hover:bg-emerald-400 text-white dark:text-slate-950 rounded-2xl font-black text-xs uppercase tracking-widest shadow-md transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 animate-pulse"
                 >
                   <Download size={14} /> EXPORT {selectedBlockNames.length} BLOCKS
                 </button>
              </div>
            </section>

            {/* WBLOCK GLOBAL SETTINGS */}
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-[2rem] p-5 shadow-xl space-y-3">
               <div className="flex items-center gap-3 border-b border-slate-100 dark:border-slate-800 pb-2 mb-1">
                  <Sliders size={16} className="text-slate-600 dark:text-slate-400" />
                  <h4 className="text-[10px] font-black text-slate-800 dark:text-slate-100 uppercase tracking-widest">WBLOCK SETTINGS</h4>
               </div>
               
               <div className="space-y-1.5">
                  <label className="text-[8px] font-black text-slate-400 dark:text-slate-500 uppercase px-1">EXPORT LIBRARY PATH</label>
                  <div className="flex gap-2">
                    <input 
                      type="text" 
                      value={exportPath} 
                      onChange={(e) => setExportPath(e.target.value)} 
                      className="flex-1 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3.5 py-2 text-[10px] font-mono text-slate-600 dark:text-slate-400 outline-none" 
                    />
                    <button 
                      onClick={handleBrowseFolder}
                      className="p-2 bg-slate-100 dark:bg-slate-850 hover:bg-slate-200 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl transition-all text-slate-500 dark:text-slate-400"
                      title="Browse folder"
                    >
                      <FolderOpen size={14} />
                    </button>
                  </div>
               </div>
            </section>

            {/* Bottom Actions Audit / Purge */}
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-[2rem] p-4 shadow-md flex items-center justify-between">
               <span className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest pl-1">GLOBAL AUDIT</span>
               <button 
                 onClick={handlePurgeUnused}
                 className="px-3.5 py-1.5 bg-red-500/10 hover:bg-red-500/20 text-red-500 rounded-xl border border-red-500/20 transition-all text-[9px] font-black uppercase tracking-wider"
               >
                 PURGE UNUSED
               </button>
            </section>
          </div>
        )}
      </div>

      {/* Main Blocks Directory Content */}
      <div className="lg:col-span-8 flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-[2.5rem] shadow-2xl overflow-hidden">
        
        {/* Search header with layout selections */}
        <div className="p-6 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-4 bg-slate-50/50 dark:bg-slate-950/20">
           <div className="relative flex-1 max-w-xl group">
              <Search size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 group-focus-within:text-emerald-500 transition-colors" />
              <input 
                type="text" 
                placeholder="Filter by name..." 
                value={searchQuery} 
                onChange={(e) => setSearchQuery(e.target.value)} 
                className="w-full bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-2xl py-3 pl-12 pr-4 text-xs font-bold text-slate-800 dark:text-slate-200 outline-none focus:ring-1 focus:ring-emerald-500/50 transition-all" 
              />
           </div>
           
           <div className="flex items-center gap-3">
              {/* Layout Mode selectors */}
              <div className="flex bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl p-1">
                 <Tooltip content="Show blocks as high-density visual catalog cards" position="bottom">
                   <button 
                     onClick={() => setViewMode('grid')} 
                     className={`p-2 rounded-lg transition-all ${viewMode === 'grid' ? 'bg-emerald-500 text-white dark:text-slate-950 shadow-md' : 'text-slate-400 hover:text-slate-800 dark:hover:text-slate-300'}`}
                   >
                     <LayoutGrid size={16} />
                   </button>
                 </Tooltip>
                 <Tooltip content="Show blocks in detailed spreadsheet row format" position="bottom">
                   <button 
                     onClick={() => setViewMode('table')} 
                     className={`p-2 rounded-lg transition-all ${viewMode === 'table' ? 'bg-emerald-500 text-white dark:text-slate-950 shadow-md' : 'text-slate-400 hover:text-slate-800 dark:hover:text-slate-300'}`}
                   >
                     <List size={16} />
                   </button>
                 </Tooltip>
              </div>

              {/* Real bridge connection state */}
              <Tooltip content={isConnected ? 'Connexion active au bridge AutoCAD local' : 'Serveur AutoCAD indisponible — données locales en cache'} position="bottom">
                <div className={`px-4 py-2.5 rounded-xl font-black text-[10px] tracking-wider uppercase flex items-center gap-1.5 border ${isConnected ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-600 dark:text-emerald-400' : 'bg-red-500/10 border-red-500/30 text-red-500'}`}>
                  <Zap size={12} className={isConnected ? 'fill-emerald-500 text-emerald-500' : 'text-red-500'} /> {isConnected ? 'CAD CONNECTÉ' : 'CAD DÉCONNECTÉ'}
                </div>
              </Tooltip>

              {/* Refresh button */}
              <Tooltip content="Refresh & inspect CAD drawing database" position="bottom">
                <button 
                  onClick={() => fetchBlocks(true)} 
                  disabled={loading}
                  className="p-3 bg-white dark:bg-slate-850 hover:bg-slate-50 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl shadow-sm text-slate-500 dark:text-slate-400"
                >
                  <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
                </button>
              </Tooltip>
           </div>
        </div>

        {/* Scrollable Block Inventory Area */}
        <div className="flex-1 overflow-auto custom-scrollbar">
           {loading ? (
             <div className="flex flex-col items-center justify-center h-full text-slate-400 dark:text-slate-600 space-y-3">
               <Loader2 className="w-8 h-8 animate-spin text-emerald-500" />
               <p className="text-[10px] font-black uppercase tracking-widest">Scanning CAD drawing definitions...</p>
             </div>
           ) : filteredBlocks.length === 0 ? (
             <div className="flex flex-col items-center justify-center h-full text-slate-400 dark:text-slate-600 py-16">
               <div className="w-16 h-16 rounded-[2rem] bg-slate-50 dark:bg-slate-950 border border-slate-100 dark:border-slate-850 flex items-center justify-center mb-4 transition-all">
                 <Box size={28} className="opacity-30" />
               </div>
               <h4 className="text-xs font-black tracking-widest text-slate-400 dark:text-slate-500 uppercase mb-1">NO DEFINITIONS FOUND</h4>
               <p className="text-[10px] font-bold text-slate-500 dark:text-slate-600 uppercase tracking-tighter">ADJUST SEARCH OR FILTERS</p>
             </div>
           ) : viewMode === 'grid' ? (
             <div className="p-8 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
                {filteredBlocks.map((block, i) => {
                  const isSelected = selectedBlockNames.includes(block.name);
                  const isActive = activeBlockName === block.name;
                  const blockIP = insertionPoints[block.name];
                  return (
                    <div 
                      key={i} 
                      onClick={() => handleSelectBlockCard(block.name)} 
                      className={`bg-white dark:bg-slate-950 border rounded-[2rem] p-6 group transition-all flex flex-col shadow-md cursor-pointer relative overflow-hidden ${
                        isActive 
                          ? 'border-cyan-500 dark:border-cyan-500 ring-2 ring-cyan-500/20 bg-slate-50/50 dark:bg-slate-900/40 shadow-cyan-500/5' 
                          : isSelected 
                            ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-500/[0.05] ring-1 ring-emerald-500/20' 
                            : 'border-slate-150 dark:border-slate-800/60 hover:border-emerald-500/30 dark:hover:border-emerald-500/20'
                      }`}
                    >
                      <div className="absolute top-5 left-5 z-10" onClick={(e) => { e.stopPropagation(); toggleSelect(block.name); }}>
                        {isSelected ? (
                          <CheckSquare size={18} className="text-emerald-500 hover:scale-110 transition-transform" />
                        ) : (
                          <Square size={18} className="text-slate-200 dark:text-slate-800 hover:text-emerald-500 hover:scale-110 transition-transform" />
                        )}
                      </div>
                      <div className="flex items-start justify-between mb-4 pl-8">
                        <div className={`w-14 h-14 bg-slate-50 dark:bg-slate-900 rounded-2xl border border-slate-100 dark:border-slate-850 flex items-center justify-center text-slate-305 dark:text-slate-600 ${isActive ? 'text-cyan-500 border-cyan-500/35 bg-cyan-500/5' : 'group-hover:text-emerald-500'} transition-all`}>
                          <Box size={28} />
                        </div>
                        <div className={`px-2.5 py-0.5 rounded-full text-[8px] font-black uppercase tracking-wider ${block.type === 'Dynamic' ? 'bg-amber-500/10 text-amber-500' : 'bg-blue-500/10 text-blue-500'}`}>
                          {block.type}
                        </div>
                      </div>
                      <div className="pl-8">
                         <h5 className="text-sm font-black text-slate-800 dark:text-slate-100 mb-1 truncate uppercase tracking-tight">{block.name}</h5>
                         <div className="flex items-center justify-between text-[10px] font-bold">
                           <span className="text-emerald-600 dark:text-emerald-400">{block.count} instances</span>
                           <span className="text-slate-400 font-mono text-[9px]">IP: {blockIP ? `(${formatCoord(blockIP.x)}, ${formatCoord(blockIP.y)})` : '—'}</span>
                         </div>
                      </div>
                    </div>
                  );
                })}
             </div>
           ) : (
             /* Elegant Table View */
             <div className="p-6">
               <table className="w-full text-left border-collapse">
                 <thead>
                   <tr className="bg-slate-50 dark:bg-slate-950/20 text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">
                     <th className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 w-12 text-center">Sel</th>
                     <th className="px-6 py-4 border-b border-slate-100 dark:border-slate-800">Block Name</th>
                     <th className="px-6 py-4 border-b border-slate-100 dark:border-slate-800">Type</th>
                     <th className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 text-center">Instances Count</th>
                     <th className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 text-center">Is Used</th>
                     <th className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 text-center">Insertion Point (X,Y)</th>
                     <th className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 text-right">Path</th>
                   </tr>
                 </thead>
                 <tbody className="divide-y divide-slate-100 dark:divide-slate-800/50 text-xs">
                   {filteredBlocks.map((block, i) => {
                     const isSelected = selectedBlockNames.includes(block.name);
                     const isActive = activeBlockName === block.name;
                     const blockIP = insertionPoints[block.name];
                     return (
                       <tr 
                         key={i} 
                         onClick={() => handleSelectBlockCard(block.name)}
                         className={`group cursor-pointer transition-all hover:bg-emerald-500/[0.02] ${
                           isActive 
                             ? 'bg-cyan-500/10 dark:bg-cyan-500/5 text-cyan-600 dark:text-cyan-400 border-l-4 border-l-cyan-500 font-semibold' 
                             : isSelected 
                               ? 'bg-emerald-500/[0.01]' 
                               : ''
                         }`}
                       >
                         <td className="px-6 py-3 text-center">
                           <div className="flex justify-center" onClick={(e) => { e.stopPropagation(); toggleSelect(block.name); }}>
                             {isSelected ? <CheckSquare size={16} className="text-emerald-500" /> : <Square size={16} className="text-slate-300 dark:text-slate-700 hover:text-emerald-500 animate-in spin-in-1" />}
                           </div>
                         </td>
                         <td className="px-6 py-3 font-bold text-slate-900 dark:text-slate-100 group-hover:text-emerald-500 transition-colors uppercase">
                           {block.name}
                         </td>
                         <td className="px-6 py-3 font-semibold">
                           <span className={`px-2 py-0.5 rounded text-[9px] font-bold ${block.type === 'Dynamic' ? 'bg-amber-500/10 text-amber-500' : 'bg-blue-500/10 text-blue-500'}`}>
                             {block.type}
                           </span>
                         </td>
                         <td className="px-6 py-3 text-center font-bold text-slate-700 dark:text-slate-300">
                           {block.count}
                         </td>
                         <td className="px-6 py-3 text-center">
                           <span className={`inline-block w-2-h-2 rounded-full ${block.isUsed !== false ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-700'} w-2 h-2`} />
                         </td>
                         <td className="px-6 py-3 text-center font-mono text-[10px] text-slate-600 dark:text-slate-300">
                           {blockIP ? `(${formatCoord(blockIP.x)}, ${formatCoord(blockIP.y)})` : '—'}
                         </td>
                         <td className="px-6 py-3 text-right font-mono text-[10px] text-slate-400 dark:text-slate-500">
                           {block.path || 'Internal'}
                         </td>
                       </tr>
                     );
                   })}
                 </tbody>
               </table>
             </div>
           )}
        </div>

        {/* CAD Automation Database Sync & Info footer */}
        <div className="border-t border-slate-150 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/20 px-6 py-3.5 flex items-center justify-between text-[9px] font-black uppercase text-slate-400 dark:text-slate-500 tracking-wider">
           <div className="flex items-center gap-2">
             <span className={`w-1.5 h-1.5 rounded-full ${isConnected ? 'bg-emerald-500 animate-pulse' : 'bg-rose-500'}`} />
             <span>{isConnected ? 'PONT CAO CONNECTÉ' : 'PONT CAO DÉCONNECTÉ'}</span>
           </div>
           <div>ACTIVE FILE: {activeFile || '—'}</div>
           <div>KJL CAD AUTOMATION SUITE V2.0</div>
        </div>
      </div>
    </div>
  );
};

export default BlockManager;
