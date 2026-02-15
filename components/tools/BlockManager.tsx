
import React, { useState, useEffect, useMemo } from 'react';
import { 
  Package, Download, Edit3, Trash2, FolderSync, Box, Search, Filter, RefreshCw, Loader2, 
  X, CheckCircle2, AlertTriangle, FileDown, ChevronRight, Info, Layers, Settings2, 
  CheckSquare, Square, Copy, Zap, LayoutGrid, List, ArrowUpDown, ChevronUp, ChevronDown, 
  ExternalLink, MousePointer2, Paintbrush, FileText, Crosshair, GripVertical, Hash
} from 'lucide-react';
import { CADService } from '../../bridge';
import CoordinateLabeler from './CoordinateLabeler';
import BlockCounterTool from './BlockCounterTool';

interface BlockDefinition {
  name: string;
  type: 'Static' | 'Dynamic';
  count: number;
  isUsed: boolean;
  isXRef: boolean;
  path: string;
}

type SortKey = 'name' | 'type' | 'count' | 'path';

const BlockManager: React.FC = () => {
  const [blocks, setBlocks] = useState<BlockDefinition[]>([]);
  const [loading, setLoading] = useState(false);
  const [isProLoading, setIsProLoading] = useState(false);
  const [viewMode, setViewMode] = useState<'grid' | 'table'>('grid');
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState('All');
  const [isPurging, setIsPurging] = useState(false);
  
  // Selection State
  const [selectedBlockNames, setSelectedBlockNames] = useState<string[]>([]);
  
  // Pro Toolbar Visibility
  const [showProToolbox, setShowProToolbox] = useState(false);
  const [activeProTool, setActiveProTool] = useState<'xyxyz' | 'counter' | 'colorize' | 'modify' | null>(null);

  // Sorting State
  const [sortConfig, setSortConfig] = useState<{ key: SortKey; order: 'asc' | 'desc' | null }>({ key: 'name', order: 'asc' });

  // WBlock Settings
  const [exportPath, setExportPath] = useState('C:/KJL_Library/Blocks/');
  const [includeXRefs, setIncludeXRefs] = useState(false);
  const [purgeOnExport, setPurgeOnExport] = useState(true);

  // Rename Modal State
  const [renamingBlock, setRenamingBlock] = useState<BlockDefinition | null>(null);
  const [newName, setNewName] = useState('');
  const [isRenaming, setIsRenaming] = useState(false);

  // Batch State
  const [isBatching, setIsBatching] = useState(false);

  const fetchBlocks = async () => {
    setLoading(true);
    try {
      const data = await CADService.scanBlockDefinitions();
      setBlocks(data);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchBlocks();
  }, []);

  const handleProAudit = async () => {
    setShowProToolbox(!showProToolbox);
  };

  const handlePurge = async () => {
    if (!window.confirm("This will remove all unused block definitions from the drawing. Proceed?")) return;
    setIsPurging(true);
    try {
      const res = await CADService.purgeUnusedBlocks();
      if (res.success) {
        alert(`Successfully purged ${res.purgedCount} unused blocks.`);
        fetchBlocks();
      }
    } catch (e) {
      console.error(e);
    } finally {
      setIsPurging(false);
    }
  };

  const handleRename = async () => {
    if (!renamingBlock || !newName.trim()) return;
    setIsRenaming(true);
    try {
      const res = await CADService.renameBlock(renamingBlock.name, newName.trim());
      if (res.success) {
        setBlocks(prev => prev.map(b => b.name === renamingBlock.name ? { ...b, name: newName.trim() } : b));
        setRenamingBlock(null);
        setNewName('');
      }
    } catch (e) {
      console.error(e);
    } finally {
      setIsRenaming(false);
    }
  };

  const handleWBlock = async (blockName: string) => {
    setLoading(true);
    try {
      const res = await CADService.exportWBlock(blockName, exportPath, { includeXRefs, purgeOnExport });
      if (res.success) {
        alert(`WBlock "${blockName}" exported successfully.`);
      }
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  const toggleSort = (key: SortKey) => {
    setSortConfig(prev => {
      if (prev.key === key) {
        if (prev.order === 'asc') return { key, order: 'desc' };
        if (prev.order === 'desc') return { key, order: null };
        return { key, order: 'asc' };
      }
      return { key, order: 'asc' };
    });
  };

  const getSortIcon = (key: SortKey) => {
    if (sortConfig.key !== key || !sortConfig.order) {
      return <ArrowUpDown size={12} className="opacity-20 group-hover:opacity-100" />;
    }
    return sortConfig.order === 'asc' ? <ChevronUp size={12} /> : <ChevronDown size={12} />;
  };

  const filteredAndSortedBlocks = useMemo(() => {
    let result = blocks.filter(b => {
      const matchesSearch = b.name.toLowerCase().includes(searchQuery.toLowerCase());
      const matchesType = typeFilter === 'All' || 
                         (typeFilter === 'Dynamic' && b.type === 'Dynamic') ||
                         (typeFilter === 'Static' && b.type === 'Static') ||
                         (typeFilter === 'XRef' && b.isXRef);
      return matchesSearch && matchesType;
    });

    if (sortConfig.order) {
      result.sort((a, b) => {
        const valA = a[sortConfig.key];
        const valB = b[sortConfig.key];
        
        let comparison = 0;
        if (typeof valA === 'string' && typeof valB === 'string') {
          comparison = valA.localeCompare(valB);
        } else {
          comparison = (valA as number) - (valB as number);
        }
        
        return sortConfig.order === 'asc' ? comparison : -comparison;
      });
    }

    return result;
  }, [blocks, searchQuery, typeFilter, sortConfig]);

  const toggleSelect = (name: string) => {
    setSelectedBlockNames(prev => 
      prev.includes(name) ? prev.filter(n => n !== name) : [...prev, name]
    );
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-4 gap-6 h-[calc(100vh-160px)] animate-in fade-in slide-in-from-bottom-2 duration-500 relative">
      
      {/* Tools View Overlays */}
      {activeProTool === 'xyxyz' && <CoordinateLabeler onClose={() => setActiveProTool(null)} />}
      {activeProTool === 'counter' && <BlockCounterTool onClose={() => setActiveProTool(null)} />}

      {/* Floating PRO Toolbox (From BlockTab.py logic) */}
      {showProToolbox && (
        <div className="fixed right-10 top-1/2 -translate-y-1/2 z-[100] flex flex-col gap-2 p-2 bg-slate-900/80 backdrop-blur-xl border border-slate-800 rounded-2xl shadow-2xl animate-in slide-in-from-right-4 duration-300">
           <div className="px-3 py-1 flex items-center justify-center text-slate-600 border-b border-slate-800 pb-2 mb-1"><GripVertical size={14} /></div>
           <button onClick={() => { setActiveProTool('xyxyz'); setShowProToolbox(false); }} className="w-12 h-12 flex items-center justify-center bg-slate-950 hover:bg-emerald-500/20 text-slate-500 hover:text-emerald-400 rounded-xl transition-all shadow-lg group relative" title="XY-XYZ Coordinate Labeler">
              <Crosshair size={22} />
              <div className="absolute left-[-110px] top-1/2 -translate-y-1/2 px-3 py-1.5 bg-slate-900 border border-slate-800 rounded-lg opacity-0 group-hover:opacity-100 transition-opacity text-[9px] font-black uppercase pointer-events-none tracking-widest text-emerald-400">XY-XYZ Tool</div>
           </button>
           <button onClick={() => { setActiveProTool('counter'); setShowProToolbox(false); }} className="w-12 h-12 flex items-center justify-center bg-slate-950 hover:bg-amber-500/20 text-slate-500 hover:text-amber-400 rounded-xl transition-all shadow-lg group relative" title="Block Counter App">
              <Hash size={22} />
              <div className="absolute left-[-110px] top-1/2 -translate-y-1/2 px-3 py-1.5 bg-slate-900 border border-slate-800 rounded-lg opacity-0 group-hover:opacity-100 transition-opacity text-[9px] font-black uppercase pointer-events-none tracking-widest text-amber-400">Block Counter</div>
           </button>
           <button className="w-12 h-12 flex items-center justify-center bg-slate-950 hover:bg-blue-500/20 text-slate-500 hover:text-blue-400 rounded-xl transition-all shadow-lg group relative" title="Colorize Blocks">
              <Paintbrush size={22} />
           </button>
           <button className="w-12 h-12 flex items-center justify-center bg-slate-950 hover:bg-purple-500/20 text-slate-500 hover:text-purple-400 rounded-xl transition-all shadow-lg group relative" title="Modify Definitions">
              <Settings2 size={22} />
           </button>
           <div className="border-t border-slate-800 mt-1 pt-2">
             <button onClick={() => setShowProToolbox(false)} className="w-12 h-12 flex items-center justify-center bg-slate-950 hover:bg-red-500/20 text-slate-600 hover:text-red-400 rounded-xl transition-all"><X size={18} /></button>
           </div>
        </div>
      )}

      {/* Rename Modal */}
      {renamingBlock && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md animate-in fade-in">
          <div className="bg-slate-900 border border-slate-800 rounded-3xl p-8 w-full max-w-md shadow-2xl space-y-6">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-black text-white uppercase tracking-widest">Rename Block</h3>
              <button onClick={() => setRenamingBlock(null)} className="text-slate-500 hover:text-white"><X size={20}/></button>
            </div>
            <div className="space-y-4">
              <div className="p-4 bg-slate-950 rounded-2xl border border-slate-800">
                <p className="text-[10px] font-bold text-slate-500 uppercase mb-1">Current Name</p>
                <p className="text-sm font-bold text-slate-300 truncate">{renamingBlock.name}</p>
              </div>
              <div className="space-y-1.5">
                <label className="text-[10px] font-bold text-slate-500 uppercase px-1">New Name</label>
                <input 
                  type="text" 
                  value={newName} 
                  onChange={(e) => setNewName(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-2xl px-5 py-3 text-sm font-bold text-emerald-400 outline-none focus:ring-1 focus:ring-emerald-500"
                  placeholder="Enter new name..."
                  autoFocus
                />
              </div>
            </div>
            <div className="flex gap-3">
              <button 
                onClick={handleRename}
                disabled={isRenaming || !newName.trim()}
                className="flex-1 bg-emerald-500 hover:bg-emerald-400 text-slate-950 py-3.5 rounded-2xl font-black text-xs uppercase tracking-widest shadow-xl transition-all disabled:opacity-50"
              >
                {isRenaming ? <Loader2 className="animate-spin mx-auto" size={18} /> : 'Confirm Rename'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Sidebar: Config & Stats */}
      <div className="lg:col-span-1 space-y-6 overflow-y-auto pr-2 custom-scrollbar">
        
        {/* EXPORT WBLOCK (PAR LOT) */}
        <section className="bg-slate-900 border border-emerald-500/20 rounded-[2rem] p-6 shadow-xl space-y-6 bg-gradient-to-br from-emerald-500/[0.03] to-transparent relative overflow-hidden">
          <div className="absolute top-0 right-0 p-4 opacity-5 pointer-events-none">
             <Copy size={60} className="text-emerald-500" />
          </div>
          <div className="flex items-center gap-3 border-b border-slate-800 pb-4">
            <CheckSquare size={18} className="text-emerald-500" />
            <h4 className="text-[10px] font-black text-slate-100 uppercase tracking-widest">WBLOCK (PAR LOT)</h4>
          </div>
          
          <div className="space-y-4">
             <div className="flex items-center justify-between px-2">
                <span className="text-[11px] font-bold text-slate-500 uppercase">Selection</span>
                <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${selectedBlockNames.length > 0 ? 'bg-emerald-500 text-slate-950 shadow-[0_0_10px_rgba(16,185,129,0.5)]' : 'bg-slate-800 text-slate-500'}`}>
                  {selectedBlockNames.length} SELECTED
                </span>
             </div>

             <div className="grid grid-cols-2 gap-2">
                <button onClick={() => setSelectedBlockNames(filteredAndSortedBlocks.map(b => b.name))} className="py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-[9px] font-black uppercase tracking-widest border border-slate-700 transition-all">SELECT ALL</button>
                <button onClick={() => setSelectedBlockNames([])} className="py-2 bg-slate-950 hover:bg-slate-900 text-slate-500 rounded-xl text-[9px] font-black uppercase tracking-widest border border-slate-800 transition-all">CLEAR ALL</button>
             </div>

             <button 
               onClick={async () => {
                 if (selectedBlockNames.length === 0) return;
                 setIsBatching(true);
                 await CADService.batchExportWBlocks(selectedBlockNames, exportPath, { includeXRefs, purgeOnExport });
                 setIsBatching(false);
                 setSelectedBlockNames([]);
               }}
               disabled={selectedBlockNames.length === 0 || isBatching}
               className="w-full py-4 bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded-2xl font-black text-xs uppercase tracking-[0.2em] shadow-xl transition-all flex items-center justify-center gap-2 group disabled:opacity-50"
             >
               {isBatching ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />}
               EXPORT {selectedBlockNames.length} BLOCKS
             </button>
          </div>
        </section>

        <section className="bg-slate-900 border border-slate-800 rounded-[2rem] p-6 shadow-xl space-y-6">
          <div className="flex items-center gap-3 border-b border-slate-800 pb-4">
            <Settings2 size={18} className="text-emerald-500" />
            <h4 className="text-[10px] font-black text-slate-100 uppercase tracking-widest">WBlock Global Settings</h4>
          </div>
          
          <div className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-[10px] font-bold text-slate-500 uppercase px-1">Export Library Path</label>
              <div className="flex gap-2">
                <input type="text" value={exportPath} onChange={(e) => setExportPath(e.target.value)} className="flex-1 bg-slate-950 border border-slate-800 rounded-xl px-4 py-2 text-xs font-mono text-slate-400 outline-none" />
                <button className="p-2.5 bg-slate-800 hover:bg-slate-700 rounded-xl border border-slate-700"><FolderSync size={16} /></button>
              </div>
            </div>
          </div>
        </section>

        <section className="bg-slate-900 border border-slate-800 rounded-[2rem] p-6 shadow-xl">
           <div className="flex items-center justify-between mb-6">
              <h4 className="text-[10px] font-black text-slate-500 uppercase tracking-widest">Global Audit</h4>
              <button onClick={handlePurge} disabled={isPurging} className="px-3 py-1 bg-red-500/10 hover:bg-red-500 text-red-500 hover:text-white border border-red-500/20 rounded-lg text-[9px] font-black uppercase transition-all">
                {isPurging ? 'PURGING...' : 'PURGE UNUSED'}
              </button>
           </div>
           
           <div className="grid grid-cols-2 gap-3">
              <div className="p-4 bg-slate-950 rounded-2xl border border-slate-800 flex flex-col items-center">
                 <span className="text-[9px] font-bold text-slate-500 uppercase mb-1">Definitions</span>
                 <span className="text-xl font-black text-slate-200 mono">{blocks.length}</span>
              </div>
              <div className="p-4 bg-slate-950 rounded-2xl border border-slate-800 flex flex-col items-center">
                 <span className="text-[9px] font-bold text-slate-500 uppercase mb-1">Total Qty</span>
                 <span className="text-xl font-black text-emerald-400 mono">{blocks.reduce((acc, b) => acc + b.count, 0)}</span>
              </div>
           </div>
        </section>
      </div>

      {/* Main Area: Grid/Table View */}
      <div className="lg:col-span-3 flex flex-col bg-slate-900 border border-slate-800 rounded-[2.5rem] shadow-2xl overflow-hidden">
        
        {/* Toolbar */}
        <div className="p-6 border-b border-slate-800 flex flex-wrap items-center justify-between gap-4 bg-slate-950/20">
           <div className="flex items-center gap-4 flex-1 max-w-xl">
              <div className="relative flex-1 group">
                <Search size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-500 group-focus-within:text-emerald-500 transition-colors" />
                <input 
                  type="text" 
                  placeholder="Filter by name..." 
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-2xl py-3 pl-12 pr-4 text-xs font-bold text-slate-200 outline-none focus:ring-1 focus:ring-emerald-500/50 transition-all"
                />
              </div>
              
              <div className="flex bg-slate-950 border border-slate-800 rounded-2xl p-1">
                 <button onClick={() => setViewMode('grid')} className={`p-2 rounded-xl transition-all ${viewMode === 'grid' ? 'bg-emerald-500 text-slate-950 shadow-lg' : 'text-slate-500 hover:text-slate-300'}`} title="Grid View"><LayoutGrid size={16} /></button>
                 <button onClick={() => setViewMode('table')} className={`p-2 rounded-xl transition-all ${viewMode === 'table' ? 'bg-emerald-500 text-slate-950 shadow-lg' : 'text-slate-500 hover:text-slate-300'}`} title="Table View"><List size={16} /></button>
              </div>
           </div>

           <div className="flex items-center gap-3">
              <button 
                onClick={handleProAudit}
                className={`px-6 py-3 rounded-2xl font-black text-[10px] uppercase tracking-widest flex items-center gap-2 transition-all shadow-xl shadow-emerald-500/10 active:scale-95 border ${showProToolbox ? 'bg-amber-500 text-slate-950 border-amber-400' : 'bg-gradient-to-r from-slate-900 to-slate-800 text-amber-500 border-slate-700 hover:border-amber-500/50'}`}
              >
                <Zap size={16} className={showProToolbox ? 'fill-current' : ''} />
                Block PRO!
              </button>
              <button onClick={fetchBlocks} disabled={loading} className="p-3 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-2xl border border-slate-700 transition-all">
                {loading ? <Loader2 size={16} className="animate-spin" /> : <RefreshCw size={16} />}
              </button>
           </div>
        </div>

        {/* Content Area */}
        <div className="flex-1 overflow-auto p-8 custom-scrollbar">
          {filteredAndSortedBlocks.length > 0 ? (
            viewMode === 'grid' ? (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-6">
                {filteredAndSortedBlocks.map((block, i) => {
                  const isSelected = selectedBlockNames.includes(block.name);
                  return (
                    <div 
                      key={i} 
                      onClick={() => toggleSelect(block.name)}
                      className={`bg-slate-950 border rounded-[2rem] p-6 group transition-all flex flex-col shadow-lg cursor-pointer relative overflow-hidden ${
                        isSelected ? 'border-emerald-500 bg-emerald-500/[0.05] ring-1 ring-emerald-500/20' : 'border-slate-800 hover:border-emerald-500/30 hover:bg-emerald-500/[0.02]'
                      }`}
                    >
                      <div className="absolute top-4 left-4 z-10">
                         {isSelected ? <CheckSquare size={18} className="text-emerald-500" /> : <Square size={18} className="text-slate-700 transition-colors" />}
                      </div>
                      <div className="flex items-start justify-between mb-6 pl-8">
                        <div className="relative">
                          <div className={`w-14 h-14 bg-slate-900 rounded-2xl border flex items-center justify-center transition-all shadow-inner ${isSelected ? 'border-emerald-500 text-emerald-500' : 'border-slate-800 text-slate-600 group-hover:text-emerald-400 group-hover:border-emerald-500/30'}`}>
                            <Box size={28} />
                          </div>
                          <div className="absolute -bottom-1 -right-1 px-1.5 py-0.5 bg-slate-800 rounded-md border border-slate-700 text-[9px] font-black text-white mono">{block.count}</div>
                        </div>
                        <div className={`px-2 py-0.5 rounded-md text-[8px] font-black uppercase tracking-tighter ${block.isXRef ? 'bg-blue-500/10 text-blue-400 border border-blue-500/20' : block.type === 'Dynamic' ? 'bg-amber-500/10 text-amber-500 border border-amber-500/20' : 'bg-slate-800/50 text-slate-500 border border-slate-700'}`}>
                          {block.isXRef ? 'XRef' : block.type}
                        </div>
                      </div>
                      <div className="flex-1 mb-6 pl-8">
                        <h5 className={`text-sm font-black mb-1 truncate transition-colors uppercase tracking-tight ${isSelected ? 'text-emerald-400' : 'text-slate-100 group-hover:text-emerald-400'}`}>{block.name}</h5>
                        <p className="text-[8px] font-mono text-slate-500 truncate">{block.path === 'Internal' ? 'IN-DRAWING' : block.path}</p>
                      </div>
                      <div className="grid grid-cols-2 gap-2 pt-4 border-t border-slate-800/50">
                         <button onClick={(e) => { e.stopPropagation(); setRenamingBlock(block); setNewName(block.name); }} className="flex items-center justify-center gap-2 py-2.5 bg-slate-900 hover:bg-slate-800 text-slate-400 hover:text-white rounded-xl text-[9px] font-black uppercase tracking-widest transition-all"><Edit3 size={14} /> Rename</button>
                         <button onClick={(e) => { e.stopPropagation(); handleWBlock(block.name); }} className="flex items-center justify-center gap-2 py-2.5 bg-slate-900 hover:bg-emerald-500/20 text-slate-400 hover:text-emerald-400 rounded-xl text-[9px] font-black uppercase tracking-widest transition-all"><FileDown size={14} /> WBlock</button>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="bg-slate-950 border border-slate-800 rounded-3xl overflow-hidden shadow-2xl">
                <table className="w-full text-left border-separate border-spacing-0">
                  <thead className="bg-slate-900/50 sticky top-0 z-10 backdrop-blur-lg">
                    <tr className="text-[10px] font-black text-slate-500 uppercase tracking-widest">
                      <th className="px-6 py-5 border-b border-slate-800 cursor-pointer group hover:bg-slate-900 transition-colors" onClick={() => toggleSort('name')}><div className="flex items-center gap-2">NOM {getSortIcon('name')}</div></th>
                      <th className="px-6 py-5 border-b border-slate-800 cursor-pointer group hover:bg-slate-900 transition-colors" onClick={() => toggleSort('type')}><div className="flex items-center gap-2">TYPE {getSortIcon('type')}</div></th>
                      <th className="px-6 py-5 border-b border-slate-800 cursor-pointer group hover:bg-slate-900 transition-colors text-center" onClick={() => toggleSort('count')}><div className="flex items-center justify-center gap-2">QTÉ {getSortIcon('count')}</div></th>
                      <th className="px-6 py-5 border-b border-slate-800 cursor-pointer group hover:bg-slate-900 transition-colors" onClick={() => toggleSort('path')}><div className="flex items-center gap-2">CHEMIN (XREF) {getSortIcon('path')}</div></th>
                      <th className="px-6 py-5 border-b border-slate-800 text-right">ACTIONS</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/30">
                    {filteredAndSortedBlocks.map((block, i) => (
                      <tr key={i} className="group hover:bg-emerald-500/[0.03] transition-colors">
                        <td className="px-6 py-4">
                          <div className="flex items-center gap-3">
                            <div className={`p-2 rounded-lg bg-slate-900 border ${block.isXRef ? 'border-blue-500/30 text-blue-400' : 'border-slate-800 text-slate-500'}`}><Box size={14} /></div>
                            <span className="text-sm font-bold text-slate-200 group-hover:text-emerald-400 transition-colors">{block.name}</span>
                          </div>
                        </td>
                        <td className="px-6 py-4">
                          <span className={`px-2 py-0.5 rounded text-[8px] font-black uppercase tracking-widest ${block.isXRef ? 'bg-blue-500/10 text-blue-400' : block.type === 'Dynamic' ? 'bg-amber-500/10 text-amber-500' : 'bg-slate-800 text-slate-500'}`}>{block.isXRef ? 'XRef' : block.type}</span>
                        </td>
                        <td className="px-6 py-4 text-center">
                          <span className="text-xs font-black text-emerald-400 mono">{block.count}</span>
                        </td>
                        <td className="px-6 py-4">
                          <div className="flex items-center gap-2 text-slate-500 italic max-w-xs">
                             {block.isXRef ? <ExternalLink size={12} className="text-blue-500 shrink-0" /> : <CheckCircle2 size={12} className="text-emerald-500 shrink-0" />}
                             <span className="text-[10px] truncate mono tracking-tighter">{block.path === 'Internal' ? 'Internal Definition' : block.path}</span>
                          </div>
                        </td>
                        <td className="px-6 py-4 text-right">
                          <div className="flex items-center justify-end gap-2">
                            <button onClick={() => { setRenamingBlock(block); setNewName(block.name); }} className="px-4 py-2 bg-slate-900 hover:bg-emerald-500 text-slate-400 hover:text-slate-950 rounded-xl text-[9px] font-black uppercase tracking-widest transition-all border border-slate-800">Renommer bloc</button>
                            <button onClick={() => handleWBlock(block.name)} className="p-2 bg-slate-900 hover:bg-slate-800 text-slate-500 hover:text-emerald-400 rounded-xl border border-slate-800 transition-all"><FileDown size={14} /></button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          ) : (
            <div className="h-full flex flex-col items-center justify-center text-slate-700 gap-4">
              <Package size={40} className="opacity-20" />
              <div className="text-center">
                <p className="text-sm font-black uppercase tracking-widest">No Definitions Found</p>
                <p className="text-[10px] font-bold mt-1 opacity-50 uppercase">Adjust search or filters</p>
              </div>
            </div>
          )}
        </div>

        {/* Footer Info */}
        <div className="p-4 bg-slate-950/50 border-t border-slate-800 flex items-center justify-between px-8">
           <div className="flex items-center gap-4">
              <div className="flex items-center gap-2">
                <div className="w-2 h-2 rounded-full bg-emerald-500" />
                <span className="text-[9px] font-black text-slate-500 uppercase tracking-widest">Database Synced</span>
              </div>
              <div className="h-4 w-[1px] bg-slate-800" />
              <div className="flex items-center gap-2">
                <span className="text-[9px] font-black text-slate-500 uppercase tracking-widest">Active File:</span>
                <span className="text-[9px] font-bold text-slate-300">JK_Docking_Station.dwg</span>
              </div>
           </div>
           
           <div className="text-[9px] font-black text-slate-600 uppercase tracking-widest">
              KJL CAD Automation Suite v2.0
           </div>
        </div>
      </div>
    </div>
  );
};

export default BlockManager;
