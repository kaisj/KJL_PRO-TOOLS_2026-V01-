import React, { useState, useEffect, useMemo, useRef } from 'react';
import { 
  Search, Grid, List as ListIcon, Star, Filter, Folder, 
  ChevronRight, HardDrive, Box, Info, AlertTriangle, 
  Trash2, ShieldCheck, Tag, Fingerprint, Database,
  ArrowRight, FileCode, RefreshCw, Briefcase,
  History, Plus, User, Clock, CheckCircle2, Bookmark,
  GitMerge, ArrowLeftRight, Sparkles, TrendingUp, ArrowUpCircle,
  FolderPlus, Check, X, FileText, Monitor, Eye, 
  FileSpreadsheet, FileDigit, FileType, FileArchive, FolderOpen,
  ChevronLeft, HardDriveDownload, Rotate3d as Rotate3D, GitBranch,
  Wand2, BrainCircuit, ShieldAlert, Zap, Sparkle, Brain,
  Layers
} from 'lucide-react';
import { CADService } from '../../bridge';
import AssetVisualizer from './AssetVisualizer';
import { GoogleGenAI, Type } from "@google/genai";

interface Asset {
  id: string;
  name: string;
  path: string;
  tags?: string[];
  attributes: Record<string, string>;
  isFolder?: boolean;
  extension?: string;
  category?: string;
  size?: string;
  isFavorite?: boolean;
}

const LibraryView: React.FC = () => {
  const [assets, setAssets] = useState<Asset[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedAsset, setSelectedAsset] = useState<Asset | null>(null);
  const [viewMode, setViewMode] = useState<'grid' | 'table'>('grid');

  const fetchData = async () => {
    setLoading(true);
    try {
      const data = await CADService.getLibraryAssets();
      setAssets(data);
    } catch (e) { console.error(e); }
    finally { setLoading(false); }
  };

  useEffect(() => { fetchData(); }, []);

  const filteredAssets = useMemo(() => {
    return assets.filter(a => a.name.toLowerCase().includes(searchQuery.toLowerCase()));
  }, [assets, searchQuery]);

  const getFileIcon = (asset: Asset) => {
    if (asset.isFolder) return <Folder className="text-amber-400 fill-amber-400/20" size={24} />;
    return <Box className="text-emerald-500" size={24} />;
  };

  return (
    <div className="flex h-full gap-6 animate-in fade-in duration-500">
      <div className="w-64 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl overflow-hidden flex flex-col shadow-xl shrink-0">
        <div className="p-5 border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/20">
          <span className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">KJL Navigator</span>
        </div>
        <div className="flex-1 p-4 space-y-1">
           <button className="w-full flex items-center gap-3 p-3 rounded-xl text-xs font-bold transition-all bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20"><Database size={14} /> Cloud Assets</button>
           <button className="w-full flex items-center gap-3 p-3 rounded-xl text-xs font-bold transition-all text-slate-500 hover:bg-slate-50 dark:hover:bg-slate-800"><HardDrive size={14} /> Local Lib</button>
           <button className="w-full flex items-center gap-3 p-3 rounded-xl text-xs font-bold transition-all text-slate-500 hover:bg-slate-50 dark:hover:bg-slate-800"><History size={14} /> History</button>
        </div>
      </div>

      <div className="flex-1 flex flex-col gap-6 overflow-hidden">
        <div className="flex-1 flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-[2.5rem] shadow-2xl overflow-hidden">
          <div className="p-6 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-4 bg-slate-50/50 dark:bg-slate-950/20">
            <div className="relative flex-1 max-w-2xl group">
              <Search size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 group-focus-within:text-emerald-500 transition-colors" />
              <input type="text" placeholder="Search components..." value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-2xl py-3.5 pl-12 pr-4 text-xs font-bold text-slate-800 dark:text-slate-200 outline-none focus:ring-1 focus:ring-emerald-500/50 transition-all" />
            </div>
            <div className="flex bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl p-1">
               <button onClick={() => setViewMode('grid')} className={`p-2 rounded-lg transition-all ${viewMode === 'grid' ? 'bg-emerald-500 text-white dark:text-slate-950 shadow-md' : 'text-slate-400'}`}><Grid size={16} /></button>
               <button onClick={() => setViewMode('table')} className={`p-2 rounded-lg transition-all ${viewMode === 'table' ? 'bg-emerald-500 text-white dark:text-slate-950 shadow-md' : 'text-slate-400'}`}><ListIcon size={16} /></button>
            </div>
          </div>

          <div className="flex-1 overflow-auto p-8 custom-scrollbar">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
               {filteredAssets.map(asset => (
                 <div key={asset.id} onClick={() => setSelectedAsset(asset)} className={`group bg-white dark:bg-slate-950 border rounded-3xl p-5 transition-all hover:translate-y-[-4px] cursor-pointer shadow-sm ${selectedAsset?.id === asset.id ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-500/[0.03]' : 'border-slate-200 dark:border-slate-800 hover:border-emerald-500/30'}`}>
                   <div className="aspect-square bg-slate-50 dark:bg-slate-900 rounded-2xl mb-4 flex items-center justify-center relative shadow-inner">
                      {getFileIcon(asset)}
                   </div>
                   <div>
                      <h5 className="text-[11px] font-black text-slate-800 dark:text-slate-200 truncate uppercase tracking-tight group-hover:text-emerald-600 transition-colors">{asset.name}</h5>
                      <p className="text-[9px] font-bold text-slate-400 uppercase tracking-tighter mt-1">{asset.category || 'Asset'}</p>
                   </div>
                 </div>
               ))}
            </div>
          </div>
        </div>
      </div>

      {selectedAsset && (
        <div className="w-80 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-[2.5rem] flex flex-col shadow-2xl animate-in slide-in-from-right-8 duration-500">
           <div className="p-8 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-xs font-black text-slate-800 dark:text-slate-100 uppercase tracking-widest">Inspector</h3>
              <button onClick={() => setSelectedAsset(null)} className="text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors"><X size={20} /></button>
           </div>
           <div className="flex-1 p-8 space-y-6">
              <div className="aspect-square bg-slate-50 dark:bg-slate-950 rounded-3xl border border-slate-100 dark:border-slate-800 flex items-center justify-center shadow-inner">
                 {getFileIcon(selectedAsset)}
              </div>
              <div>
                 <h4 className="text-md font-black text-slate-900 dark:text-white uppercase mb-2">{selectedAsset.name}</h4>
                 <div className="space-y-2">
                    <div className="p-3 bg-slate-50 dark:bg-slate-950 border border-slate-100 dark:border-slate-800 rounded-xl flex justify-between items-center">
                       <span className="text-[10px] font-black text-slate-400 uppercase">Size</span>
                       <span className="text-[10px] font-bold text-slate-700 dark:text-slate-300">1.2 MB</span>
                    </div>
                 </div>
              </div>
              <button className="w-full py-4 bg-emerald-500 hover:bg-emerald-600 text-white dark:text-slate-950 rounded-2xl font-black text-xs uppercase tracking-widest shadow-xl transition-all">
                INSERT IN CAD
              </button>
           </div>
        </div>
      )}
    </div>
  );
};

export default LibraryView;