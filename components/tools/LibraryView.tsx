import React, { useState, useEffect, useMemo, useRef } from 'react';
import { 
  Search, Grid, List as ListIcon, Star, Filter, Folder, 
  ChevronRight, HardDrive, Box, Info, AlertTriangle, 
  Trash2, ShieldCheck, Tag, Fingerprint, Database,
  ArrowRight, Layers, FileCode, RefreshCw, Briefcase,
  History, Plus, User, Clock, CheckCircle2, Bookmark,
  GitMerge, ArrowLeftRight, Sparkles, TrendingUp, ArrowUpCircle,
  FolderPlus, Check, X, FileText, Monitor, Eye, 
  FileSpreadsheet, FileDigit, FileType, FileArchive, FolderOpen,
  ChevronLeft, HardDriveDownload, Rotate3d as Rotate3D
} from 'lucide-react';
import { CADService } from '../../bridge';
import AssetVisualizer from './AssetVisualizer';

interface Asset {
  id: string;
  name: string;
  path: string;
  hash?: string;
  version?: string;
  tags?: string[];
  usage_count?: number;
  isFavorite?: boolean;
  updateAvailable?: boolean;
  attributes: Record<string, string>;
  isFolder?: boolean;
  extension?: string;
  category?: string;
  size?: string;
  modified?: string;
}

interface InsertionLog {
  id: string;
  assetName: string;
  user: string;
  timestamp: string;
}

const LibraryView: React.FC = () => {
  const [assets, setAssets] = useState<Asset[]>([]);
  const [frequentAssets, setFrequentAssets] = useState<Asset[]>([]);
  const [suggestions, setSuggestions] = useState<Asset[]>([]);
  const [collections, setCollections] = useState<Record<string, string[]>>({});
  const [history, setHistory] = useState<InsertionLog[]>([]);
  const [duplicateIds, setDuplicateIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedAsset, setSelectedAsset] = useState<Asset | null>(null);
  const [hoveredAsset, setHoveredAsset] = useState<Asset | null>(null);
  const [viewMode, setViewMode] = useState<'grid' | 'table' | 'history'>('grid');
  const [activeCollection, setActiveCollection] = useState<string | null>(null);
  const [showOnlyDuplicates, setShowOnlyDuplicates] = useState(false);
  
  // Local Explorer States
  const [explorerPath, setExplorerPath] = useState<string | null>(null);
  const [explorerHistory, setExplorerHistory] = useState<string[]>([]);
  const [localAssets, setLocalAssets] = useState<Asset[]>([]);

  // UI States
  const [isCreatingCollection, setIsCreatingCollection] = useState(false);
  const [newCollectionName, setNewCollectionName] = useState('');
  const [isAddingToColl, setIsAddingToColl] = useState(false);

  const hoverTimer = useRef<any>(null);

  const fetchData = async () => {
    setLoading(true);
    try {
      const [assetsData, freqData, collData, histData] = await Promise.all([
        CADService.getLibraryAssets(),
        CADService.getFrequentAssets(),
        CADService.getCollections(),
        CADService.getInsertionHistory()
      ]);
      setAssets(assetsData);
      setFrequentAssets(freqData);
      setCollections(collData);
      setHistory(histData);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const handleAddLocalLibrary = async () => {
    const path = await CADService.browseLocalFolder();
    if (path) {
      setExplorerPath(path);
      setExplorerHistory([path]);
      fetchLocalContent(path);
    }
  };

  const fetchLocalContent = async (path: string) => {
    setLoading(true);
    try {
      const content = await CADService.getLocalLibraryContent(path);
      setLocalAssets(content);
      setSelectedAsset(null);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  const handleNavigateLocal = (asset: Asset) => {
    if (asset.isFolder) {
      const newPath = asset.path;
      setExplorerPath(newPath);
      setExplorerHistory(prev => [...prev, newPath]);
      fetchLocalContent(newPath);
    } else {
      setSelectedAsset(asset);
    }
  };

  const handleGoBack = () => {
    if (explorerHistory.length > 1) {
      const newHistory = [...explorerHistory];
      newHistory.pop();
      const lastPath = newHistory[newHistory.length - 1];
      setExplorerPath(lastPath);
      setExplorerHistory(newHistory);
      fetchLocalContent(lastPath);
    } else {
      setExplorerPath(null);
      setExplorerHistory([]);
    }
  };

  const getFileIcon = (asset: Asset) => {
    if (asset.isFolder) return <Folder className="text-amber-400 fill-amber-400/20" size={24} />;
    
    const ext = asset.extension?.toLowerCase();
    switch (ext) {
      case '.dwg': case '.dxf': return <Box className="text-emerald-500" size={24} />;
      case '.xlsx': case '.xls': case '.csv': return <FileSpreadsheet className="text-green-500" size={24} />;
      case '.docx': case '.doc': return <FileText className="text-blue-500" size={24} />;
      case '.pdf': return <FileType className="text-red-500" size={24} />;
      case '.skp': case '.obj': case '.fbx': return <Rotate3D className="text-purple-500" size={24} />;
      case '.zip': case '.rar': return <FileArchive className="text-amber-600" size={24} />;
      default: return <FileCode className="text-slate-500" size={24} />;
    }
  };

  const handleToggleFavorite = async (assetId: string) => {
    const isFav = await CADService.toggleFavorite(assetId);
    setAssets(prev => prev.map(a => a.id === assetId ? { ...a, isFavorite: isFav } : a));
  };

  const handleInsert = async (asset: Asset) => {
    setLoading(true);
    await CADService.logInsertion(asset.name);
    if (!asset.id.startsWith('local')) {
      const newSuggestions = await CADService.getContextualSuggestions(asset.id);
      setSuggestions(newSuggestions);
    }
    const [hist, freq] = await Promise.all([
      CADService.getInsertionHistory(),
      CADService.getFrequentAssets()
    ]);
    setHistory(hist);
    setFrequentAssets(freq);
    setLoading(false);
  };

  const handleCreateCollection = async () => {
    if (!newCollectionName.trim()) return;
    const res = await CADService.createCollection(newCollectionName.trim());
    if (res.success) {
      setCollections(res.collections);
      setNewCollectionName('');
      setIsCreatingCollection(false);
    }
  };

  const handleAddToCollection = async (collName: string) => {
    if (!selectedAsset) return;
    const res = await CADService.addToCollection(collName, selectedAsset.id);
    if (res.success) {
      setCollections(prev => ({
        ...prev,
        [collName]: [...(prev[collName] || []), selectedAsset.id]
      }));
      setIsAddingToColl(false);
    }
  };

  const currentAssets = explorerPath ? localAssets : assets;

  const filteredAssets = useMemo(() => {
    let result: Asset[] = currentAssets;
    if (showOnlyDuplicates) result = result.filter(a => duplicateIds.includes(a.id || ''));
    if (activeCollection && !explorerPath) {
      const ids = collections[activeCollection] || [];
      result = result.filter(a => ids.includes(a.id || ''));
    }
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      result = result.filter(a => 
        a.name.toLowerCase().includes(q) || 
        (a.tags && a.tags.some(t => t.toLowerCase().includes(q))) ||
        (a.attributes && Object.values(a.attributes).some(v => v.toLowerCase().includes(q)))
      );
    }
    return result;
  }, [currentAssets, searchQuery, showOnlyDuplicates, duplicateIds, activeCollection, collections, explorerPath]);

  const favorites = useMemo(() => assets.filter(a => a.isFavorite), [assets]);

  const handleMouseEnter = (asset: Asset) => {
    if (asset.isFolder) return;
    if (hoverTimer.current) clearTimeout(hoverTimer.current);
    hoverTimer.current = setTimeout(() => {
      setHoveredAsset(asset);
    }, 400);
  };

  const handleMouseLeave = () => {
    if (hoverTimer.current) clearTimeout(hoverTimer.current);
    setHoveredAsset(null);
  };

  const canPreview = (asset: Asset) => {
    const ext = asset.extension?.toLowerCase();
    return ext === '.dwg' || ext === '.skp' || ext === '.obj' || ext === '.fbx' || !asset.extension;
  };

  return (
    <div className="flex h-full gap-6 animate-in fade-in slide-in-from-bottom-2 duration-500 relative">
      
      {/* Sidebar de navigation */}
      <div className="w-64 bg-slate-900 border border-slate-800 rounded-3xl overflow-hidden flex flex-col shadow-xl shrink-0">
        <div className="p-5 border-b border-slate-800 bg-slate-950/20">
          <span className="text-[10px] font-black text-slate-500 uppercase tracking-widest">KJL Navigator</span>
        </div>
        
        <div className="flex-1 overflow-auto p-4 space-y-6 custom-scrollbar">
          <div className="space-y-1">
            <button 
              onClick={() => { setExplorerPath(null); setActiveCollection(null); setShowOnlyDuplicates(false); setViewMode('grid'); }}
              className={`w-full flex items-center gap-3 p-3 rounded-xl text-xs font-bold transition-all ${!explorerPath && !showOnlyDuplicates && !activeCollection && viewMode !== 'history' ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 shadow-lg' : 'text-slate-500 hover:bg-slate-800'}`}
            >
              <Database size={14} /> Cloud Assets
            </button>
            <button 
              onClick={handleAddLocalLibrary}
              className={`w-full flex items-center gap-3 p-3 rounded-xl text-xs font-bold transition-all ${explorerPath ? 'bg-amber-500/10 text-amber-400 border border-amber-500/20' : 'text-slate-500 hover:bg-slate-800'}`}
            >
              <HardDrive size={14} /> Local Library
            </button>
            <button 
              onClick={() => { setViewMode('history'); setActiveCollection(null); setExplorerPath(null); }}
              className={`w-full flex items-center gap-3 p-3 rounded-xl text-xs font-bold transition-all ${viewMode === 'history' ? 'bg-blue-500/10 text-blue-400 border border-blue-500/20' : 'text-slate-500 hover:bg-slate-800'}`}
            >
              <History size={14} /> Insertion History
            </button>
          </div>

          <div className="pt-6 border-t border-slate-800 space-y-4">
             <div className="flex items-center justify-between px-2">
                <h4 className="text-[9px] font-black text-slate-600 uppercase tracking-widest">Collections</h4>
                <button onClick={() => setIsCreatingCollection(true)} className="p-1 text-slate-500 hover:text-emerald-500 transition-colors">
                  <Plus size={14} />
                </button>
             </div>

             <div className="space-y-1">
                {Object.keys(collections).map(coll => (
                  <div 
                    key={coll} 
                    onClick={() => { setActiveCollection(coll); setExplorerPath(null); setShowOnlyDuplicates(false); setViewMode('grid'); }}
                    className={`flex items-center justify-between p-2.5 rounded-xl text-[11px] font-medium cursor-pointer group transition-all ${activeCollection === coll ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20' : 'text-slate-400 hover:bg-slate-800'}`}
                  >
                    <div className="flex items-center gap-2 truncate">
                      <Briefcase size={14} />
                      <span className="truncate">{coll}</span>
                    </div>
                  </div>
                ))}
             </div>
          </div>
        </div>
      </div>

      {/* Zone Centrale */}
      <div className="flex-1 flex flex-col gap-6 overflow-hidden">
        
        {/* Breadcrumbs / Path bar for Explorer */}
        {explorerPath && (
          <div className="bg-slate-900 border border-slate-800 rounded-3xl p-4 shadow-xl flex items-center gap-4">
             <button onClick={handleGoBack} className="p-2 hover:bg-slate-800 rounded-xl text-slate-400 hover:text-white transition-all">
                <ChevronLeft size={20} />
             </button>
             <div className="flex items-center gap-2 overflow-x-auto custom-scrollbar whitespace-nowrap">
                <div className="p-2 bg-slate-950 border border-slate-800 rounded-lg text-slate-500 flex items-center gap-2">
                   <HardDrive size={14} />
                   <span className="text-[10px] font-bold">ROOT</span>
                </div>
                <ChevronRight size={14} className="text-slate-700" />
                <span className="text-[11px] font-mono text-emerald-400 font-bold tracking-tight">{explorerPath}</span>
             </div>
          </div>
        )}

        <div className="flex-1 flex flex-col bg-slate-900 border border-slate-800 rounded-[2.5rem] shadow-2xl overflow-hidden relative">
          <div className="p-6 border-b border-slate-800 flex flex-wrap items-center justify-between gap-4 bg-slate-950/20">
            <div className="relative flex-1 max-w-xl group">
              <Search size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-500 group-focus-within:text-emerald-500 transition-colors" />
              <input 
                type="text" 
                placeholder={explorerPath ? "Filter files in current folder..." : "Search assets..."}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full bg-slate-950 border border-slate-800 rounded-2xl py-3.5 pl-12 pr-4 text-xs font-bold text-slate-200 outline-none focus:ring-1 focus:ring-emerald-500/50 transition-all"
              />
            </div>
            
            <div className="flex items-center gap-3">
               <div className="flex bg-slate-950 border border-slate-800 rounded-xl p-1">
                  <button onClick={() => setViewMode('grid')} className={`p-2 rounded-lg transition-all ${viewMode === 'grid' ? 'bg-emerald-500 text-slate-950 shadow-lg' : 'text-slate-500 hover:text-slate-300'}`}><Grid size={16} /></button>
                  <button onClick={() => setViewMode('table')} className={`p-2 rounded-lg transition-all ${viewMode === 'table' ? 'bg-emerald-500 text-slate-950 shadow-lg' : 'text-slate-500 hover:text-slate-300'}`}><ListIcon size={16} /></button>
               </div>
               <button onClick={fetchData} className="p-2.5 bg-slate-800 hover:bg-slate-700 rounded-xl border border-slate-700 text-slate-400">
                  <RefreshCw size={18} className={loading ? 'animate-spin' : ''} />
               </button>
            </div>
          </div>

          <div className="flex-1 overflow-auto p-8 custom-scrollbar">
            {viewMode === 'history' ? (
              <div className="space-y-4 max-w-3xl mx-auto">
                  <h3 className="text-sm font-black text-white uppercase tracking-widest mb-6 flex items-center gap-2"><History size={20} className="text-blue-500" /> Insertion History</h3>
                  {history.map((item) => (
                    <div key={item.id} className="p-5 bg-slate-950/40 border border-slate-800 rounded-[1.5rem] flex items-center justify-between group hover:border-blue-500/30 transition-all">
                        <div className="flex items-center gap-4">
                          <div className="w-12 h-12 bg-blue-500/10 rounded-xl flex items-center justify-center text-blue-400"><Box size={24} /></div>
                          <div>
                              <h4 className="text-sm font-black text-slate-200 uppercase tracking-tight">{item.assetName}</h4>
                              <div className="flex items-center gap-3 mt-1">
                                <span className="flex items-center gap-1 text-[9px] font-bold text-slate-500 uppercase"><User size={10} /> {item.user}</span>
                                <span className="flex items-center gap-1 text-[9px] font-bold text-slate-500 uppercase"><Clock size={10} /> {item.timestamp}</span>
                              </div>
                          </div>
                        </div>
                    </div>
                  ))}
              </div>
            ) : viewMode === 'table' ? (
              <div className="bg-slate-950 border border-slate-800 rounded-3xl overflow-hidden shadow-2xl">
                <table className="w-full text-left border-separate border-spacing-0">
                  <thead className="bg-slate-900 sticky top-0 z-10">
                    <tr className="text-[10px] font-black text-slate-500 uppercase tracking-widest">
                      <th className="px-6 py-4 border-b border-slate-800">Element</th>
                      <th className="px-6 py-4 border-b border-slate-800">Category</th>
                      <th className="px-6 py-4 border-b border-slate-800 text-center">Modified</th>
                      <th className="px-6 py-4 border-b border-slate-800 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/30">
                    {filteredAssets.map(asset => (
                      <tr 
                        key={asset.id || asset.path} 
                        onClick={() => handleNavigateLocal(asset)}
                        onMouseEnter={() => handleMouseEnter(asset)}
                        onMouseLeave={handleMouseLeave}
                        className={`group hover:bg-emerald-500/[0.03] transition-colors cursor-pointer ${selectedAsset?.path === asset.path ? 'bg-emerald-500/[0.05]' : ''}`}
                      >
                        <td className="px-6 py-4">
                          <div className="flex items-center gap-4">
                            {getFileIcon(asset)}
                            <span className="text-sm font-bold text-slate-200 group-hover:text-white uppercase tracking-tight truncate max-w-xs">{asset.name}</span>
                          </div>
                        </td>
                        <td className="px-6 py-4">
                          <span className="text-[10px] font-bold text-slate-500 uppercase tracking-tighter">
                            {asset.isFolder ? 'FOLDER' : asset.category}
                          </span>
                        </td>
                        <td className="px-6 py-4 text-center">
                          <span className="text-[10px] font-mono font-bold text-slate-600">
                            {asset.modified || '-'}
                          </span>
                        </td>
                        <td className="px-6 py-4 text-right">
                          {!asset.isFolder && (
                            <button onClick={(e) => { e.stopPropagation(); handleInsert(asset); }} className="p-2 bg-slate-900 hover:bg-emerald-500 text-slate-500 hover:text-slate-900 rounded-xl transition-all">
                              <ArrowRight size={14} />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
                {filteredAssets.map(asset => {
                  const isSelected = selectedAsset?.path === asset.path;
                  return (
                    <div 
                      key={asset.id || asset.path} 
                      onClick={() => handleNavigateLocal(asset)}
                      onMouseEnter={() => handleMouseEnter(asset)}
                      onMouseLeave={handleMouseLeave}
                      className={`group relative bg-slate-950 border rounded-3xl p-5 transition-all hover:translate-y-[-4px] cursor-pointer overflow-hidden ${
                        isSelected ? 'border-emerald-500 bg-emerald-500/[0.03]' : 'border-slate-800 hover:border-emerald-500/30'
                      }`}
                    >
                      <div className="aspect-square bg-slate-900 rounded-2xl mb-4 flex items-center justify-center relative group-hover:bg-slate-800 transition-colors overflow-hidden shadow-inner">
                        {hoveredAsset?.path === asset.path && canPreview(asset) ? (
                           <div className="w-full h-full animate-in fade-in duration-300">
                              <AssetVisualizer assetId={asset.id || 'local'} autoRotateInit={true} />
                           </div>
                        ) : (
                          <div className="transition-all transform group-hover:scale-110 duration-500">
                             {getFileIcon(asset)}
                          </div>
                        )}
                        
                        {!asset.isFolder && asset.isFavorite !== undefined && (
                          <button 
                            onClick={(e) => { e.stopPropagation(); handleToggleFavorite(asset.id!); }}
                            className={`absolute top-2 right-2 p-1.5 rounded-lg transition-all z-20 ${asset.isFavorite ? 'text-amber-500 bg-amber-500/10' : 'text-slate-700 hover:text-amber-400 hover:bg-slate-800'}`}
                          >
                            <Star size={16} className={asset.isFavorite ? 'fill-current' : ''} />
                          </button>
                        )}
                      </div>
                      <div className="space-y-1">
                        <h5 className="text-[11px] font-black text-slate-200 truncate uppercase tracking-tight group-hover:text-emerald-400 transition-colors">{asset.name}</h5>
                        <div className="flex items-center justify-between">
                           <p className="text-[9px] font-bold text-slate-600 uppercase truncate">{asset.isFolder ? 'DIR' : asset.category || 'FILE'}</p>
                           <span className="text-[8px] font-mono text-slate-500">{asset.size}</span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Inspecteur (Droite) */}
      <div className={`w-96 bg-slate-900 border border-slate-800 rounded-[2.5rem] flex flex-col shadow-2xl transition-all duration-500 shrink-0 ${selectedAsset ? 'translate-x-0 opacity-100' : 'translate-x-12 opacity-0 pointer-events-none'}`}>
        {selectedAsset ? (
          <>
            <div className="p-8 border-b border-slate-800 flex items-center justify-between bg-slate-950/20">
              <h3 className="text-xs font-black text-slate-100 uppercase tracking-widest flex items-center gap-2"><Tag size={14} /> Inspector</h3>
              <button onClick={() => setSelectedAsset(null)} className="text-slate-500 hover:text-white transition-colors"><X size={20} /></button>
            </div>
            
            <div className="flex-1 overflow-auto p-8 space-y-8 custom-scrollbar">
              {/* Visualizer if Geometry */}
              {canPreview(selectedAsset) ? (
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                      <h4 className="text-[10px] font-black text-slate-500 uppercase tracking-widest flex items-center gap-2">
                        <Monitor size={12} className="text-emerald-500" /> Geometry Preview
                      </h4>
                  </div>
                  <div className="aspect-video">
                    <AssetVisualizer assetId={selectedAsset.id || 'local'} />
                  </div>
                </div>
              ) : (
                <div className="p-12 bg-slate-950 border border-slate-800 rounded-[2rem] flex flex-col items-center justify-center gap-4 text-center">
                   <div className="p-6 bg-slate-900 rounded-3xl border border-slate-800 text-slate-600">
                      {getFileIcon(selectedAsset)}
                   </div>
                   <p className="text-[10px] font-black text-slate-500 uppercase tracking-widest leading-relaxed">Aperçu indisponible pour ce format de fichier</p>
                </div>
              )}

              {/* Collections for Cloud Assets */}
              {!selectedAsset.id?.startsWith('local') && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                      <h4 className="text-[10px] font-black text-slate-500 uppercase tracking-widest">Collections</h4>
                      <button onClick={() => setIsAddingToColl(!isAddingToColl)} className={`p-1.5 rounded-lg transition-all ${isAddingToColl ? 'bg-emerald-500 text-slate-950 shadow-lg' : 'bg-slate-800 text-slate-400 hover:text-emerald-400'}`}>
                        <FolderPlus size={14} />
                      </button>
                  </div>
                </div>
              )}

              {/* Properties */}
              <div className="space-y-4">
                <div className="flex items-center gap-2 mb-2">
                   <Bookmark size={14} className="text-emerald-500" />
                   <h4 className="text-[10px] font-black text-slate-500 uppercase tracking-widest">Metadata</h4>
                </div>
                <div className="grid grid-cols-1 gap-2">
                   <div className="p-3 bg-slate-950 border border-slate-800 rounded-xl flex justify-between items-center group hover:border-emerald-500/30 transition-all">
                      <span className="text-[10px] font-black text-slate-600 uppercase tracking-tighter">Path</span>
                      <span className="text-[11px] font-mono text-slate-200 truncate pl-4">{selectedAsset.path}</span>
                   </div>
                   {selectedAsset.attributes && Object.entries(selectedAsset.attributes).map(([key, val]) => (
                     <div key={key} className="p-3 bg-slate-950 border border-slate-800 rounded-xl flex justify-between items-center group hover:border-emerald-500/30 transition-all">
                        <span className="text-[10px] font-black text-slate-600 uppercase tracking-tighter">{key}</span>
                        <span className="text-[11px] font-bold text-slate-200 truncate pl-4">{val}</span>
                     </div>
                   ))}
                </div>
              </div>
            </div>

            <div className="p-8 bg-slate-950 border-t border-slate-800">
               {selectedAsset.category === 'CAD' || !selectedAsset.id?.startsWith('local') ? (
                 <button 
                  onClick={() => handleInsert(selectedAsset)}
                  disabled={loading}
                  className="w-full py-4 bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded-2xl font-black text-xs uppercase tracking-[0.2em] shadow-xl transition-all flex items-center justify-center gap-2 active:scale-95"
                 >
                    {loading ? <RefreshCw size={16} className="animate-spin" /> : <ArrowRight size={16} />}
                    INSERT INTO CAD
                 </button>
               ) : (
                 <button 
                  className="w-full py-4 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-2xl font-black text-xs uppercase tracking-[0.2em] border border-slate-700 transition-all flex items-center justify-center gap-2"
                 >
                    <HardDriveDownload size={16} />
                    OPEN FILE
                 </button>
               )}
            </div>
          </>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center p-12 text-center opacity-20">
             <Sparkles size={40} className="text-slate-500 mb-4" />
             <p className="text-[10px] font-black text-slate-500 uppercase tracking-widest">Select an element to view details</p>
          </div>
        )}
      </div>

      {/* Floating Hover Preview Portal */}
      {hoveredAsset && !selectedAsset && canPreview(hoveredAsset) && (
        <div 
          className="fixed pointer-events-none z-[100] animate-in zoom-in duration-300 shadow-2xl rounded-3xl overflow-hidden border border-emerald-500/30 bg-slate-950/90 backdrop-blur-xl"
          style={{ 
             width: '320px', 
             height: '240px', 
             left: 'max(64px, calc(50% - 160px))', 
             bottom: '100px'
          }}
        >
           <div className="absolute top-0 left-0 w-full p-3 flex items-center justify-between z-10 bg-gradient-to-b from-slate-950 to-transparent">
              <span className="text-[10px] font-black text-emerald-400 uppercase tracking-widest flex items-center gap-2">
                <Eye size={12} /> Live Preview
              </span>
           </div>
           <AssetVisualizer assetId={hoveredAsset.id || 'local'} autoRotateInit={true} />
        </div>
      )}
    </div>
  );
};

export default LibraryView;