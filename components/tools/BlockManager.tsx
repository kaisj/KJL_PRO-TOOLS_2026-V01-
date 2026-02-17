import React, { useState, useEffect, useMemo } from 'react';
import { 
  Package, Download, Edit3, Trash2, FolderSync, Box, Search, Filter, RefreshCw, Loader2, 
  X, CheckCircle2, AlertTriangle, FileDown, ChevronRight, Info, Layers, Settings2, 
  CheckSquare, Square, Copy, Zap, LayoutGrid, List, ArrowUpDown, ChevronUp, ChevronDown, 
  ExternalLink, MousePointer2, Paintbrush, FileText, Crosshair, GripVertical, Hash
} from 'lucide-react';
import { CADService } from '../../bridge';

interface BlockDefinition {
  name: string;
  type: 'Static' | 'Dynamic';
  count: number;
  isUsed: boolean;
  isXRef: boolean;
  path: string;
}

const BlockManager: React.FC = () => {
  const [blocks, setBlocks] = useState<BlockDefinition[]>([]);
  const [loading, setLoading] = useState(false);
  const [viewMode, setViewMode] = useState<'grid' | 'table'>('grid');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedBlockNames, setSelectedBlockNames] = useState<string[]>([]);
  const [exportPath, setExportPath] = useState('C:/KJL_Library/Blocks/');

  const fetchBlocks = async () => {
    setLoading(true);
    try { const data = await CADService.scanBlockDefinitions(); setBlocks(data); }
    catch (e) { console.error(e); }
    finally { setLoading(false); }
  };

  useEffect(() => { fetchBlocks(); }, []);

  const filteredBlocks = useMemo(() => {
    return blocks.filter(b => b.name.toLowerCase().includes(searchQuery.toLowerCase()));
  }, [blocks, searchQuery]);

  const toggleSelect = (name: string) => {
    setSelectedBlockNames(prev => prev.includes(name) ? prev.filter(n => n !== name) : [...prev, name]);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-4 gap-6 h-[calc(100vh-160px)] animate-in fade-in duration-500">
      <div className="lg:col-span-1 space-y-6 overflow-y-auto pr-2 custom-scrollbar">
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-emerald-500/20 rounded-[2rem] p-6 shadow-xl relative overflow-hidden">
          <div className="flex items-center gap-3 border-b border-slate-100 dark:border-slate-800 pb-4 mb-4">
            <CheckSquare size={18} className="text-emerald-600 dark:text-emerald-500" />
            <h4 className="text-[10px] font-black text-slate-800 dark:text-slate-100 uppercase tracking-widest">Batch WBlock</h4>
          </div>
          <div className="space-y-4">
             <div className="flex items-center justify-between px-2">
                <span className="text-[11px] font-bold text-slate-400 dark:text-slate-500 uppercase">Selection</span>
                <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${selectedBlockNames.length > 0 ? 'bg-emerald-500 text-white dark:text-slate-950 shadow-lg' : 'bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-500'}`}>
                  {selectedBlockNames.length} SELECTED
                </span>
             </div>
             <button disabled={selectedBlockNames.length === 0} className="w-full py-4 bg-emerald-500 hover:bg-emerald-600 dark:hover:bg-emerald-400 text-white dark:text-slate-950 rounded-2xl font-black text-xs uppercase tracking-widest shadow-xl transition-all disabled:opacity-50">
               EXPORT SELECTION
             </button>
          </div>
        </section>

        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-[2rem] p-6 shadow-xl">
           <div className="flex items-center justify-between mb-4">
              <h4 className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">Library Path</h4>
           </div>
           <input type="text" value={exportPath} onChange={(e) => setExportPath(e.target.value)} className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2 text-[10px] font-mono text-slate-500 outline-none" />
        </section>
      </div>

      <div className="lg:col-span-3 flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-[2.5rem] shadow-2xl overflow-hidden">
        <div className="p-6 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-4 bg-slate-50/50 dark:bg-slate-950/20">
           <div className="relative flex-1 max-w-xl group">
              <Search size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 group-focus-within:text-emerald-500 transition-colors" />
              <input type="text" placeholder="Search blocks..." value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} className="w-full bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-2xl py-3 pl-12 pr-4 text-xs font-bold text-slate-800 dark:text-slate-200 outline-none focus:ring-1 focus:ring-emerald-500/50 transition-all" />
           </div>
           <div className="flex items-center gap-2">
              <div className="flex bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl p-1">
                 <button onClick={() => setViewMode('grid')} className={`p-2 rounded-lg transition-all ${viewMode === 'grid' ? 'bg-emerald-500 text-white dark:text-slate-950 shadow-md' : 'text-slate-400 hover:text-slate-800 dark:hover:text-slate-300'}`}><LayoutGrid size={16} /></button>
                 <button onClick={() => setViewMode('table')} className={`p-2 rounded-lg transition-all ${viewMode === 'table' ? 'bg-emerald-500 text-white dark:text-slate-950 shadow-md' : 'text-slate-400 hover:text-slate-800 dark:hover:text-slate-300'}`}><List size={16} /></button>
              </div>
              <button onClick={fetchBlocks} className="p-3 bg-white dark:bg-slate-800 hover:bg-slate-50 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-sm"><RefreshCw size={16} /></button>
           </div>
        </div>

        <div className="flex-1 overflow-auto p-8 custom-scrollbar">
           <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
              {filteredBlocks.map((block, i) => {
                const isSelected = selectedBlockNames.includes(block.name);
                return (
                  <div key={i} onClick={() => toggleSelect(block.name)} className={`bg-white dark:bg-slate-950 border rounded-[2rem] p-6 group transition-all flex flex-col shadow-md cursor-pointer relative overflow-hidden ${isSelected ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-500/[0.05] ring-1 ring-emerald-500/20' : 'border-slate-200 dark:border-slate-800 hover:border-emerald-500/30'}`}>
                    <div className="absolute top-4 left-4 z-10">{isSelected ? <CheckSquare size={18} className="text-emerald-500" /> : <Square size={18} className="text-slate-200 dark:text-slate-800" />}</div>
                    <div className="flex items-start justify-between mb-6 pl-8">
                      <div className={`w-14 h-14 bg-slate-50 dark:bg-slate-900 rounded-2xl border border-slate-100 dark:border-slate-800 flex items-center justify-center text-slate-300 dark:text-slate-600 group-hover:text-emerald-500 transition-all`}>
                        <Box size={28} />
                      </div>
                      <div className="px-2 py-0.5 rounded-md text-[8px] font-black uppercase tracking-tighter bg-slate-100 dark:bg-slate-800 text-slate-500">{block.type}</div>
                    </div>
                    <div className="pl-8">
                       <h5 className="text-sm font-black text-slate-800 dark:text-slate-100 mb-1 truncate uppercase tracking-tight">{block.name}</h5>
                       <p className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400">{block.count} instances</p>
                    </div>
                  </div>
                );
              })}
           </div>
        </div>
      </div>
    </div>
  );
};

export default BlockManager;