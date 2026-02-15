
import React, { useState, useEffect, useMemo } from 'react';
import { 
  Package, 
  Download, 
  Edit3, 
  Trash2, 
  FolderSync, 
  Box, 
  Search, 
  Filter, 
  RefreshCw, 
  Loader2, 
  X, 
  CheckCircle2, 
  AlertTriangle,
  FileDown,
  ChevronRight,
  Info,
  Layers,
  Settings2,
  CheckSquare,
  Square,
  Copy
} from 'lucide-react';
import { CADService } from '../../bridge';

interface BlockDefinition {
  name: string;
  type: 'Static' | 'Dynamic';
  isUsed: boolean;
  isXRef: boolean;
}

const BlockManager: React.FC = () => {
  const [blocks, setBlocks] = useState<BlockDefinition[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState('All');
  const [isPurging, setIsPurging] = useState(false);
  
  // Selection State
  const [selectedBlockNames, setSelectedBlockNames] = useState<string[]>([]);
  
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

  const filteredBlocks = useMemo(() => {
    return blocks.filter(b => {
      const matchesSearch = b.name.toLowerCase().includes(searchQuery.toLowerCase());
      const matchesType = typeFilter === 'All' || 
                         (typeFilter === 'Dynamic' && b.type === 'Dynamic') ||
                         (typeFilter === 'Static' && b.type === 'Static') ||
                         (typeFilter === 'XRef' && b.isXRef);
      return matchesSearch && matchesType;
    });
  }, [blocks, searchQuery, typeFilter]);

  const toggleSelect = (name: string) => {
    setSelectedBlockNames(prev => 
      prev.includes(name) ? prev.filter(n => n !== name) : [...prev, name]
    );
  };

  const selectAll = () => {
    const allNames = filteredBlocks.map(b => b.name);
    setSelectedBlockNames(allNames);
  };

  const deselectAll = () => {
    setSelectedBlockNames([]);
  };

  const handleBatchExport = async () => {
    if (selectedBlockNames.length === 0) return;
    setIsBatching(true);
    try {
      const res = await CADService.batchExportWBlocks(selectedBlockNames, exportPath, { includeXRefs, purgeOnExport });
      if (res.success) {
        alert(`Batch export complete: ${res.exportedCount} blocks saved to ${exportPath}`);
        setSelectedBlockNames([]);
      }
    } catch (e) {
      console.error(e);
    } finally {
      setIsBatching(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-4 gap-6 h-[calc(100vh-160px)] animate-in fade-in slide-in-from-bottom-2 duration-500 relative">
      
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
        
        {/* EXPORT WBLOCK (PAR LOT) - NEW CONTAINER */}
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
                <button 
                  onClick={selectAll}
                  className="py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-[9px] font-black uppercase tracking-widest border border-slate-700 transition-all"
                >
                  SELECT ALL
                </button>
                <button 
                  onClick={deselectAll}
                  className="py-2 bg-slate-950 hover:bg-slate-900 text-slate-500 rounded-xl text-[9px] font-black uppercase tracking-widest border border-slate-800 transition-all"
                >
                  CLEAR ALL
                </button>
             </div>

             <button 
               onClick={handleBatchExport}
               disabled={selectedBlockNames.length === 0 || isBatching}
               className="w-full py-4 bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded-2xl font-black text-xs uppercase tracking-[0.2em] shadow-xl shadow-emerald-500/20 transition-all flex items-center justify-center gap-2 group disabled:opacity-50 disabled:bg-slate-800 disabled:text-slate-600"
             >
               {isBatching ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} className="group-hover:translate-y-0.5 transition-transform" />}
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
              <label className="text-[10px] font-bold text-slate-500 uppercase tracking-tighter px-1">Export Library Path</label>
              <div className="flex gap-2">
                <input 
                  type="text" 
                  value={exportPath} 
                  onChange={(e) => setExportPath(e.target.value)}
                  className="flex-1 bg-slate-950 border border-slate-800 rounded-xl px-4 py-2 text-xs font-mono text-slate-400 outline-none focus:border-emerald-500/50" 
                />
                <button className="p-2.5 bg-slate-800 hover:bg-slate-700 rounded-xl transition-all border border-slate-700"><FolderSync size={16} /></button>
              </div>
            </div>
            
            <div className="p-5 bg-slate-950/50 rounded-2xl border border-slate-800 space-y-4">
              <div className="flex items-center justify-between group cursor-pointer" onClick={() => setIncludeXRefs(!includeXRefs)}>
                <span className="text-[11px] font-bold text-slate-400 group-hover:text-slate-200 transition-colors">Include XRefs</span>
                <div className={`w-10 h-5 rounded-full relative transition-all ${includeXRefs ? 'bg-emerald-500' : 'bg-slate-800'}`}>
                  <div className={`absolute top-1 w-3 h-3 bg-white rounded-full transition-all ${includeXRefs ? 'right-1' : 'left-1'}`} />
                </div>
              </div>
              <div className="flex items-center justify-between group cursor-pointer" onClick={() => setPurgeOnExport(!purgeOnExport)}>
                <span className="text-[11px] font-bold text-slate-400 group-hover:text-slate-200 transition-colors">Purge Unused</span>
                <div className={`w-10 h-5 rounded-full relative transition-all ${purgeOnExport ? 'bg-emerald-500' : 'bg-slate-800'}`}>
                  <div className={`absolute top-1 w-3 h-3 bg-white rounded-full transition-all ${purgeOnExport ? 'right-1' : 'left-1'}`} />
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="bg-slate-900 border border-slate-800 rounded-[2rem] p-6 shadow-xl">
           <div className="flex items-center justify-between mb-6">
              <h4 className="text-[10px] font-black text-slate-500 uppercase tracking-widest">Global Audit</h4>
              <button 
                onClick={handlePurge}
                disabled={isPurging}
                className="px-3 py-1 bg-red-500/10 hover:bg-red-500 text-red-500 hover:text-white border border-red-500/20 rounded-lg text-[9px] font-black uppercase transition-all"
              >
                {isPurging ? 'PURGING...' : 'PURGE UNUSED'}
              </button>
           </div>
           
           <div className="grid grid-cols-2 gap-3">
              <div className="p-4 bg-slate-950 rounded-2xl border border-slate-800 flex flex-col items-center">
                 <span className="text-[9px] font-bold text-slate-500 uppercase mb-1">Definitions</span>
                 <span className="text-xl font-black text-slate-200 mono">{blocks.length}</span>
              </div>
              <div className="p-4 bg-slate-950 rounded-2xl border border-slate-800 flex flex-col items-center">
                 <span className="text-[9px] font-bold text-slate-500 uppercase mb-1">Unused</span>
                 <span className="text-xl font-black text-red-500 mono">{blocks.filter(b => !b.isUsed).length}</span>
              </div>
           </div>
        </section>
      </div>

      {/* Main Area: Grid View */}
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
              <div className="flex items-center gap-2 px-4 py-3 bg-slate-950 border border-slate-800 rounded-2xl">
                <Filter size={14} className="text-slate-600" />
                <select 
                  value={typeFilter}
                  onChange={(e) => setTypeFilter(e.target.value)}
                  className="bg-transparent text-[11px] font-black text-slate-400 outline-none uppercase tracking-widest"
                >
                  <option value="All" className="bg-slate-900">All Blocks</option>
                  <option value="Dynamic" className="bg-slate-900">Dynamic Only</option>
                  <option value="Static" className="bg-slate-900">Static Only</option>
                  <option value="XRef" className="bg-slate-900">XRefs Only</option>
                </select>
              </div>
           </div>

           <div className="flex items-center gap-3">
              <button 
                onClick={fetchBlocks}
                disabled={loading}
                className="px-6 py-3 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-2xl font-black text-[10px] uppercase tracking-widest flex items-center gap-2 transition-all border border-slate-700"
              >
                {loading ? <Loader2 size={16} className="animate-spin" /> : <RefreshCw size={16} />}
                Refresh List
              </button>
           </div>
        </div>

        {/* Asset Grid */}
        <div className="flex-1 overflow-auto p-8 custom-scrollbar">
          {filteredBlocks.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-6">
              {filteredBlocks.map((block, i) => {
                const isSelected = selectedBlockNames.includes(block.name);
                return (
                  <div 
                    key={i} 
                    onClick={() => toggleSelect(block.name)}
                    className={`bg-slate-950 border rounded-[2rem] p-6 group transition-all flex flex-col shadow-lg cursor-pointer relative overflow-hidden ${
                      isSelected ? 'border-emerald-500 bg-emerald-500/[0.05] ring-1 ring-emerald-500/20' : 'border-slate-800 hover:border-emerald-500/30 hover:bg-emerald-500/[0.02]'
                    }`}
                  >
                    {/* Selection Indicator */}
                    <div className="absolute top-4 left-4 z-10">
                       {isSelected ? (
                         <CheckSquare size={18} className="text-emerald-500" />
                       ) : (
                         <Square size={18} className="text-slate-700 group-hover:text-slate-500 transition-colors" />
                       )}
                    </div>

                    <div className="flex items-start justify-between mb-6 pl-8">
                      <div className="relative">
                        <div className={`w-14 h-14 bg-slate-900 rounded-2xl border flex items-center justify-center transition-all shadow-inner ${
                          isSelected ? 'border-emerald-500 text-emerald-500' : 'border-slate-800 text-slate-600 group-hover:text-emerald-400 group-hover:border-emerald-500/30'
                        }`}>
                          <Box size={28} />
                        </div>
                        {!block.isUsed && (
                          <div className="absolute -top-1 -right-1 w-4 h-4 bg-red-500 rounded-full border-2 border-slate-950 flex items-center justify-center" title="Unused definition">
                            <X size={10} className="text-white" />
                          </div>
                        )}
                      </div>
                      
                      <div className="flex flex-col items-end gap-2">
                        <div className={`px-2 py-0.5 rounded-md text-[8px] font-black uppercase tracking-tighter ${
                          block.isXRef ? 'bg-blue-500/10 text-blue-400 border border-blue-500/20' : 
                          block.type === 'Dynamic' ? 'bg-amber-500/10 text-amber-500 border border-amber-500/20' : 
                          'bg-slate-800/50 text-slate-500 border border-slate-700'
                        }`}>
                          {block.isXRef ? 'XRef' : block.type}
                        </div>
                      </div>
                    </div>

                    <div className="flex-1 mb-6 pl-8">
                      <h5 className={`text-sm font-black mb-1 truncate transition-colors uppercase tracking-tight ${
                        isSelected ? 'text-emerald-400' : 'text-slate-100 group-hover:text-emerald-400'
                      }`}>{block.name}</h5>
                      <div className="flex items-center gap-2 opacity-50">
                         <Layers size={10} className="text-slate-500" />
                         <span className="text-[9px] font-bold text-slate-500 uppercase tracking-widest">Library Element</span>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2 pt-4 border-t border-slate-800/50">
                       <button 
                        onClick={(e) => { e.stopPropagation(); setRenamingBlock(block); setNewName(block.name); }}
                        className="flex items-center justify-center gap-2 py-2.5 bg-slate-900 hover:bg-slate-800 text-slate-400 hover:text-white rounded-xl text-[9px] font-black uppercase tracking-widest transition-all"
                       >
                          <Edit3 size={14} /> Rename
                       </button>
                       <button 
                        onClick={(e) => { e.stopPropagation(); handleWBlock(block.name); }}
                        className="flex items-center justify-center gap-2 py-2.5 bg-slate-900 hover:bg-emerald-500/20 text-slate-400 hover:text-emerald-400 rounded-xl text-[9px] font-black uppercase tracking-widest transition-all"
                       >
                          <FileDown size={14} /> WBlock
                       </button>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="h-full flex flex-col items-center justify-center text-slate-700 gap-4">
              <div className="w-20 h-20 bg-slate-950 rounded-full border border-slate-800 flex items-center justify-center opacity-20">
                <Package size={40} />
              </div>
              <div className="text-center">
                <p className="text-sm font-black uppercase tracking-widest">No Definitions Found</p>
                <p className="text-[10px] font-bold mt-1 opacity-50 uppercase tracking-tighter">Adjust search or filters to see results</p>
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
