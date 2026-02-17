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
  source?: string;
}

interface DuplicateGroup {
  hash: string;
  items: Asset[];
}

interface OutdatedAsset {
  name: string;
  current_version: string;
  library_version: string;
  count: number;
  id: string;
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
  const [duplicateGroups, setDuplicateGroups] = useState<DuplicateGroup[]>([]);
  const [outdatedAssets, setOutdatedAssets] = useState<OutdatedAsset[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [isSmartSearch, setIsSmartSearch] = useState(false);
  const [aiResultIds, setAiResultIds] = useState<string[] | null>(null);
  
  const [selectedAsset, setSelectedAsset] = useState<Asset | null>(null);
  const [hoveredAsset, setHoveredAsset] = useState<Asset | null>(null);
  const [viewMode, setViewMode] = useState<'grid' | 'table' | 'history' | 'duplicates' | 'versions'>('grid');
  const [activeCollection, setActiveCollection] = useState<string | null>(null);
  
  // Local Explorer States
  const [explorerPath, setExplorerPath] = useState<string | null>(null);
  const [explorerHistory, setExplorerHistory] = useState<string[]>([]);
  const [localAssets, setLocalAssets] = useState<Asset[]>([]);

  // AI Tagging State
  const [isTagging, setIsTagging] = useState(false);
  // Fix: Added missing state variable for collection creation
  const [isCreatingCollection, setIsCreatingCollection] = useState(false);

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

  // Gemini: Analyze Geometry to Generate Tags
  const handleGenerateAITags = async () => {
    if (!selectedAsset || isTagging) return;
    setIsTagging(true);
    try {
      // 1. Fetch geometry data
      const geometry = await CADService.getAssetGeometry(selectedAsset.id || 'local');
      
      // 2. Query Gemini
      const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
      const response = await ai.models.generateContent({
        model: "gemini-3-flash-preview",
        contents: `Analyze this CAD block geometry and name. 
        Name: ${selectedAsset.name}
        Vertex Count: ${geometry.points.length}
        Edge Count: ${geometry.edges.length}
        Sample Coordinates: ${JSON.stringify(geometry.points.slice(0, 5))}
        
        Task: Provide a short descriptive classification and 4-6 relevant tags (material, usage, style).
        Return as JSON.`,
        config: {
          systemInstruction: "You are a specialized CAD analyst tool.",
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              description: { type: Type.STRING },
              tags: { type: Type.ARRAY, items: { type: Type.STRING } }
            },
            required: ["description", "tags"]
          }
        }
      });

      const result = JSON.parse(response.text || '{"description": "", "tags": []}');
      
      // 3. Update asset in state
      const updatedTags = Array.from(new Set([...(selectedAsset.tags || []), ...result.tags]));
      const updatedAsset = { ...selectedAsset, tags: updatedTags, attributes: { ...selectedAsset.attributes, "AI Description": result.description } };
      
      setAssets(prev => prev.map(a => a.id === selectedAsset.id ? updatedAsset : a));
      setLocalAssets(prev => prev.map(a => a.id === selectedAsset.id ? updatedAsset : a));
      setSelectedAsset(updatedAsset);

    } catch (e) {
      console.error("AI Tagging Error:", e);
    } finally {
      setIsTagging(false);
    }
  };

  // Gemini Smart Search Integration
  const runSmartSearch = async () => {
    if (!searchQuery.trim()) {
      setAiResultIds(null);
      return;
    }
    setLoading(true);
    try {
      const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
      const currentContext = [...assets, ...localAssets].map(a => ({
        id: a.id,
        name: a.name,
        tags: a.tags || [],
        attributes: a.attributes
      }));

      const response = await ai.models.generateContent({
        model: "gemini-3-flash-preview",
        contents: `Given the user query "${searchQuery}", find the most relevant assets from this library metadata: ${JSON.stringify(currentContext)}. Focus on semantic matching of usage, material, or category even if the name doesn't match exactly.`,
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              relevantIds: {
                type: Type.ARRAY,
                items: { type: Type.STRING }
              }
            },
            required: ["relevantIds"]
          }
        }
      });

      const result = JSON.parse(response.text || '{"relevantIds": []}');
      setAiResultIds(result.relevantIds);
    } catch (e) {
      console.error("AI Search Error:", e);
    } finally {
      setLoading(false);
    }
  };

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

  const handleRunAudit = async () => {
    setLoading(true);
    setViewMode('duplicates');
    try {
      const dups = await CADService.analyzeAllDuplicates(localAssets);
      setDuplicateGroups(dups);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  const handleVersionAudit = async () => {
    setLoading(true);
    setViewMode('versions');
    try {
      const data = await CADService.runVersionAudit();
      setOutdatedAssets(data);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  const handleUpdateAsset = async (assetName: string) => {
    setLoading(true);
    const res = await CADService.updateAsset(assetName);
    if (res.success) {
      setOutdatedAssets(prev => prev.filter(a => a.name !== assetName));
    }
    setLoading(false);
  };

  const handleMerge = async (hash: string, masterId: string) => {
    const group = duplicateGroups.find(g => g.hash === hash);
    if (!group) return;
    const slaves = group.items.filter(i => i.id !== masterId).map(i => i.id);
    setLoading(true);
    const res = await CADService.mergeAssets(masterId, slaves);
    if (res.success) {
      setDuplicateGroups(prev => prev.filter(g => g.hash !== hash));
      fetchData();
    }
    setLoading(false);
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
    if (asset.id && !asset.id.startsWith('local')) {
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

  const currentAssets = explorerPath ? localAssets : assets;

  const filteredAssets = useMemo(() => {
    if (isSmartSearch && aiResultIds) {
      return [...assets, ...localAssets].filter(a => aiResultIds.includes(a.id));
    }

    let result: Asset[] = currentAssets;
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
  }, [currentAssets, searchQuery, activeCollection, collections, explorerPath, isSmartSearch, aiResultIds, assets, localAssets]);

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
              onClick={() => { setExplorerPath(null); setActiveCollection(null); setViewMode('grid'); setAiResultIds(null); }}
              className={`w-full flex items-center gap-3 p-3 rounded-xl text-xs font-bold transition-all ${!explorerPath && viewMode === 'grid' ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 shadow-lg' : 'text-slate-500 hover:bg-slate-800'}`}
            >
              <Database size={14} /> Cloud Assets
            </button>
            <button 
              onClick={handleAddLocalLibrary}
              className={`w-full flex items-center gap-3 p-3 rounded-xl text-xs font-bold transition-all ${explorerPath ? 'bg-amber-500/10 text-amber-400 border border-amber-500/20 shadow-lg' : 'text-slate-500 hover:bg-slate-800'}`}
            >
              <HardDrive size={14} /> Local Library
            </button>
            <button 
              onClick={handleVersionAudit}
              className={`w-full flex items-center gap-3 p-3 rounded-xl text-xs font-bold transition-all ${viewMode === 'versions' ? 'bg-blue-500/10 text-blue-400 border border-blue-500/20 shadow-lg' : 'text-slate-500 hover:bg-slate-800'}`}
            >
              <ShieldCheck size={14} /> Version Audit
            </button>
            <button 
              onClick={handleRunAudit}
              className={`w-full flex items-center gap-3 p-3 rounded-xl text-xs font-bold transition-all ${viewMode === 'duplicates' ? 'bg-amber-500/10 text-amber-400 border border-amber-500/20 shadow-lg' : 'text-slate-500 hover:bg-slate-800'}`}
            >
              <Fingerprint size={14} /> Audit Doublons
            </button>
            <button 
              onClick={() => { setViewMode('history'); setActiveCollection(null); setExplorerPath(null); }}
              className={`w-full flex items-center gap-3 p-3 rounded-xl text-xs font-bold transition-all ${viewMode === 'history' ? 'bg-slate-500/10 text-slate-400 border border-slate-500/20' : 'text-slate-500 hover:bg-slate-800'}`}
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
                    onClick={() => { setActiveCollection(coll); setExplorerPath(null); setViewMode('grid'); }}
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
        
        {/* Header Section for Context */}
        {explorerPath && viewMode !== 'duplicates' && viewMode !== 'versions' && (
          <div className="bg-slate-900 border border-slate-800 rounded-3xl p-4 shadow-xl flex items-center gap-4">
             <button onClick={handleGoBack} className="p-2 hover:bg-slate-800 rounded-xl text-slate-400 hover:text-white transition-all">
                <ChevronLeft size={20} />
             </button>
             <div className="flex items-center gap-2 overflow-x-auto custom-scrollbar whitespace-nowrap flex-1">
                <div className="p-2 bg-slate-950 border border-slate-800 rounded-lg text-slate-500 flex items-center gap-2">
                   <HardDrive size={14} />
                   <span className="text-[10px] font-bold">LOCAL FS</span>
                </div>
                <ChevronRight size={14} className="text-slate-700" />
                <span className="text-[11px] font-mono text-emerald-400 font-bold tracking-tight">{explorerPath}</span>
             </div>
          </div>
        )}

        <div className="flex-1 flex flex-col bg-slate-900 border border-slate-800 rounded-[2.5rem] shadow-2xl overflow-hidden relative">
          <div className="p-6 border-b border-slate-800 flex flex-wrap items-center justify-between gap-4 bg-slate-950/20">
            <div className="flex items-center gap-2 flex-1 max-w-2xl group">
              <div className="relative flex-1">
                <Search size={18} className={`absolute left-4 top-1/2 -translate-y-1/2 transition-colors ${isSmartSearch ? 'text-purple-400' : 'text-slate-500 group-focus-within:text-emerald-500'}`} />
                <input 
                  type="text" 
                  placeholder={isSmartSearch ? "Smart Search: 'Wooden tables for office'..." : "Search by name or attributes..."}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && isSmartSearch && runSmartSearch()}
                  className={`w-full bg-slate-950 border rounded-2xl py-3.5 pl-12 pr-12 text-xs font-bold text-slate-200 outline-none transition-all ${isSmartSearch ? 'border-purple-500/50 ring-1 ring-purple-500/20' : 'border-slate-800 focus:ring-1 focus:ring-emerald-500/50'}`}
                />
                {isSmartSearch && (
                   <button 
                    onClick={runSmartSearch}
                    className="absolute right-3 top-1/2 -translate-y-1/2 p-1.5 bg-purple-500 text-white rounded-lg hover:bg-purple-400 transition-colors shadow-lg"
                   >
                     <BrainCircuit size={14} />
                   </button>
                )}
              </div>
              <button 
                onClick={() => { setIsSmartSearch(!isSmartSearch); setAiResultIds(null); }}
                className={`p-3 rounded-2xl border transition-all flex items-center gap-2 group/smart ${isSmartSearch ? 'bg-purple-500/10 border-purple-500/30 text-purple-400' : 'bg-slate-950 border-slate-800 text-slate-500 hover:border-purple-500/50'}`}
                title="Semantic AI Search"
              >
                <Wand2 size={16} className={isSmartSearch ? 'animate-pulse' : 'group-hover/smart:rotate-12 transition-transform'} />
                <span className="text-[10px] font-black uppercase hidden xl:block">Smart</span>
              </button>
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
            {viewMode === 'versions' ? (
              <div className="space-y-12">
                 <div className="flex items-center justify-between border-b border-slate-800 pb-6">
                    <div className="flex items-center gap-4">
                       <div className="w-12 h-12 bg-blue-500/10 rounded-2xl flex items-center justify-center text-blue-400">
                          <ShieldCheck size={28} />
                       </div>
                       <div>
                          <h3 className="text-lg font-black text-white uppercase tracking-widest">Version Control Audit</h3>
                          <p className="text-[10px] text-slate-500 font-bold uppercase tracking-tighter">Comparing active drawing entities with library master versions</p>
                       </div>
                    </div>
                    <div className="flex items-center gap-3">
                       <div className="px-5 py-2 bg-slate-950 border border-slate-800 rounded-xl flex items-center gap-3">
                          <span className="text-[10px] font-black text-slate-500 uppercase">Updates Available</span>
                          <span className="text-lg font-black text-blue-500 mono">{outdatedAssets.length}</span>
                       </div>
                       <button 
                        onClick={async () => {
                           for(const a of outdatedAssets) await handleUpdateAsset(a.name);
                        }}
                        className="px-6 py-2.5 bg-blue-500 hover:bg-blue-400 text-white rounded-xl text-[10px] font-black uppercase tracking-widest transition-all shadow-xl shadow-blue-500/10"
                       >
                          Update All
                       </button>
                    </div>
                 </div>

                 {outdatedAssets.length > 0 ? (
                   <div className="grid grid-cols-1 gap-4">
                      {outdatedAssets.map((asset, idx) => (
                        <div key={idx} className="bg-slate-950/40 border border-slate-800 rounded-3xl p-6 flex items-center justify-between group hover:border-blue-500/30 transition-all">
                           <div className="flex items-center gap-6">
                              <div className="w-14 h-14 bg-slate-900 rounded-2xl border border-slate-800 flex items-center justify-center text-slate-500 group-hover:text-blue-400 transition-all">
                                 <Box size={28} />
                              </div>
                              <div>
                                 <h4 className="text-md font-black text-white uppercase tracking-tight mb-1">{asset.name}</h4>
                                 <div className="flex items-center gap-3">
                                    <span className="text-[9px] font-black text-slate-500 uppercase">Instances: {asset.count}</span>
                                    <div className="flex items-center gap-2 px-3 py-1 bg-slate-900 border border-slate-800 rounded-full">
                                       <span className="text-[9px] font-mono text-slate-400">{asset.current_version}</span>
                                       <ArrowRight size={10} className="text-blue-500" />
                                       <span className="text-[9px] font-mono text-blue-400 font-bold">{asset.library_version}</span>
                                    </div>
                                 </div>
                              </div>
                           </div>
                           <button 
                            onClick={() => handleUpdateAsset(asset.name)}
                            className="px-6 py-2.5 bg-slate-900 hover:bg-blue-500 border border-slate-800 hover:border-blue-400 text-slate-400 hover:text-white rounded-xl text-[10px] font-black uppercase tracking-widest transition-all active:scale-95"
                           >
                              Replace with Library v{asset.library_version}
                           </button>
                        </div>
                      ))}
                   </div>
                 ) : (
                   <div className="py-32 flex flex-col items-center justify-center text-center opacity-20">
                      <CheckCircle2 size={64} className="mb-6 text-emerald-500" />
                      <h4 className="text-xl font-black text-white uppercase tracking-widest">Drawing Fully Synced</h4>
                      <p className="text-sm font-bold text-slate-400 mt-2 uppercase tracking-widest">All referenced assets are up to date.</p>
                   </div>
                 )}
              </div>
            ) : viewMode === 'duplicates' ? (
              <div className="space-y-12">
                 <div className="flex items-center justify-between border-b border-slate-800 pb-6">
                    <div className="flex items-center gap-4">
                       <div className="w-12 h-12 bg-amber-500/10 rounded-2xl flex items-center justify-center text-amber-500">
                          <Fingerprint size={28} />
                       </div>
                       <div>
                          <h3 className="text-lg font-black text-white uppercase tracking-widest">Audit des Doublons</h3>
                          <p className="text-[10px] text-slate-500 font-bold uppercase tracking-tighter">Cross-Library Hash Matching (Cloud & Local FS)</p>
                       </div>
                    </div>
                    <div className="flex items-center gap-3">
                       <div className="px-5 py-2 bg-slate-950 border border-slate-800 rounded-xl flex items-center gap-3">
                          <span className="text-[10px] font-black text-slate-500 uppercase">Collisions</span>
                          <span className="text-lg font-black text-amber-500 mono">{duplicateGroups.length}</span>
                       </div>
                       <button className="px-6 py-2.5 bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all shadow-xl shadow-emerald-500/10">
                          Merge All Suggested
                       </button>
                    </div>
                 </div>

                 {duplicateGroups.length > 0 ? (
                   <div className="space-y-10">
                      {duplicateGroups.map((group, idx) => (
                        <div key={idx} className="bg-slate-950/40 border border-slate-800 rounded-[2.5rem] overflow-hidden shadow-xl animate-in fade-in slide-in-from-bottom-4 transition-all hover:border-amber-500/30 group/group">
                           <div className="p-6 bg-slate-950 border-b border-slate-800 flex items-center justify-between">
                              <div className="flex items-center gap-4">
                                 <div className="px-3 py-1 bg-amber-500 text-slate-950 rounded-full text-[9px] font-black uppercase tracking-tighter shadow-lg">Binary Duplicate</div>
                                 <span className="text-[10px] font-mono text-slate-500 uppercase tracking-widest">Sig: {group.hash}</span>
                              </div>
                              <div className="flex gap-2">
                                 <button className="px-4 py-1.5 bg-slate-900 border border-slate-800 hover:border-blue-500/50 text-slate-400 hover:text-blue-400 rounded-xl text-[9px] font-black uppercase tracking-widest transition-all">
                                    <GitBranch size={12} className="inline mr-2" /> Track as Fork
                                 </button>
                              </div>
                           </div>
                           
                           <div className="p-6 grid grid-cols-1 md:grid-cols-2 gap-4">
                              {group.items.map((item) => (
                                <div key={item.id} className="p-5 bg-slate-900/50 border border-slate-800 rounded-3xl flex items-center justify-between group/item hover:bg-slate-900 transition-all">
                                   <div className="flex items-center gap-4 overflow-hidden">
                                      <div className="w-12 h-12 bg-slate-950 rounded-xl flex items-center justify-center text-slate-600 group-hover/item:text-emerald-500 transition-all shrink-0">
                                         {getFileIcon(item)}
                                      </div>
                                      <div className="overflow-hidden">
                                         <h5 className="text-sm font-black text-slate-200 uppercase tracking-tight truncate">{item.name}</h5>
                                         <div className="flex items-center gap-2 mt-1">
                                            <span className={`px-1.5 py-0.5 rounded text-[8px] font-black uppercase ${item.source === 'Cloud' ? 'bg-blue-500/10 text-blue-400' : 'bg-amber-500/10 text-amber-400'}`}>{item.source}</span>
                                            <span className="text-[9px] text-slate-500 mono truncate">{item.path}</span>
                                         </div>
                                      </div>
                                   </div>
                                   <div className="flex gap-2 opacity-0 group-hover/item:opacity-100 transition-opacity shrink-0">
                                      <button 
                                        onClick={() => handleMerge(group.hash, item.id)}
                                        className="px-4 py-2 bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded-xl text-[9px] font-black uppercase tracking-widest transition-all shadow-lg active:scale-95"
                                      >
                                         <GitMerge size={12} className="inline mr-1" /> Use this
                                      </button>
                                      <button className="p-2 bg-slate-800 hover:bg-red-500/20 text-slate-500 hover:text-red-400 rounded-xl transition-all"><Trash2 size={14}/></button>
                                   </div>
                                </div>
                              ))}
                           </div>
                        </div>
                      ))}
                   </div>
                 ) : (
                   <div className="py-32 flex flex-col items-center justify-center text-center opacity-20">
                      <CheckCircle2 size={64} className="mb-6 text-emerald-500" />
                      <h4 className="text-xl font-black text-white uppercase tracking-widest">No Duplicates Found</h4>
                      <p className="text-sm font-bold text-slate-400 mt-2 uppercase tracking-widest">Library is clean and indexed.</p>
                   </div>
                 )}
              </div>
            ) : viewMode === 'history' ? (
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
                      <th className="px-6 py-4 border-b border-slate-800">Élément</th>
                      <th className="px-6 py-4 border-b border-slate-800">Catégorie</th>
                      <th className="px-6 py-4 border-b border-slate-800 text-center">Modifié</th>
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
                            {asset.isFolder ? 'DOSSIER' : asset.category}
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
                        <div className="flex items-center justify-between mb-1">
                           <h5 className="text-[11px] font-black text-slate-200 truncate uppercase tracking-tight group-hover:text-emerald-400 transition-colors">{asset.name}</h5>
                           {asset.version && (
                              <span className="text-[8px] font-mono bg-slate-800 text-slate-400 px-1.5 py-0.5 rounded border border-slate-700">v{asset.version}</span>
                           )}
                        </div>
                        <div className="flex items-center justify-between">
                           <p className="text-[9px] font-bold text-slate-600 uppercase truncate">{asset.isFolder ? 'DOSSIER' : asset.category || 'FICHIER'}</p>
                           <span className="text-[8px] font-mono text-slate-500">{asset.size}</span>
                        </div>
                        
                        {/* Display AI Tags summary */}
                        {asset.tags && asset.tags.length > 0 && (
                          <div className="flex flex-wrap gap-1 mt-2">
                             {asset.tags.slice(0, 3).map(t => (
                               <span key={t} className="text-[7px] px-1 py-0.5 bg-emerald-500/10 text-emerald-500 rounded font-bold uppercase tracking-tight truncate max-w-[60px]">{t}</span>
                             ))}
                          </div>
                        )}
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
              <h3 className="text-xs font-black text-slate-100 uppercase tracking-widest flex items-center gap-2"><Tag size={14} /> Inspecteur Smart</h3>
              <button onClick={() => setSelectedAsset(null)} className="text-slate-500 hover:text-white transition-colors"><X size={20} /></button>
            </div>
            
            <div className="flex-1 overflow-auto p-8 space-y-8 custom-scrollbar">
              {/* Visualizer si Géométrie */}
              {canPreview(selectedAsset) ? (
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                      <h4 className="text-[10px] font-black text-slate-500 uppercase tracking-widest flex items-center gap-2">
                        <Monitor size={12} className="text-emerald-500" /> Aperçu Géométrique
                      </h4>
                      <button 
                        onClick={handleGenerateAITags}
                        disabled={isTagging}
                        className="flex items-center gap-2 px-3 py-1.5 bg-purple-500/10 hover:bg-purple-500 text-purple-400 hover:text-white border border-purple-500/30 rounded-xl text-[9px] font-black uppercase transition-all shadow-lg active:scale-95 disabled:opacity-50"
                      >
                         {isTagging ? <RefreshCw size={10} className="animate-spin" /> : <Sparkles size={10} />}
                         AI Tagging
                      </button>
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

              {/* Tags Section */}
              <div className="space-y-4">
                <div className="flex items-center justify-between px-1">
                   <div className="flex items-center gap-2">
                      <Bookmark size={14} className="text-emerald-500" />
                      <h4 className="text-[10px] font-black text-slate-500 uppercase tracking-widest">Classification</h4>
                   </div>
                </div>
                <div className="flex flex-wrap gap-2">
                   {selectedAsset.tags && selectedAsset.tags.length > 0 ? (
                      selectedAsset.tags.map(tag => (
                        <span key={tag} className="px-3 py-1 bg-slate-950 border border-slate-800 rounded-full text-[10px] font-bold text-slate-300 flex items-center gap-2 group hover:border-emerald-500/30 transition-all">
                           <Tag size={8} className="text-emerald-500" />
                           {tag}
                        </span>
                      ))
                   ) : (
                      <p className="text-[10px] text-slate-600 italic px-2">No tags available. Run AI Tagging to classify.</p>
                   )}
                </div>
              </div>

              {/* Propriétés */}
              <div className="space-y-4">
                <div className="flex items-center gap-2 mb-2">
                   <Info size={14} className="text-emerald-500" />
                   <h4 className="text-[10px] font-black text-slate-500 uppercase tracking-widest">Métadonnées BIM</h4>
                </div>
                <div className="grid grid-cols-1 gap-2">
                   <div className="p-3 bg-slate-950 border border-slate-800 rounded-xl flex justify-between items-center group hover:border-emerald-500/30 transition-all">
                      <span className="text-[10px] font-black text-slate-600 uppercase tracking-tighter">Chemin</span>
                      <span className="text-[11px] font-mono text-slate-200 truncate pl-4">{selectedAsset.path}</span>
                   </div>
                   <div className="p-3 bg-slate-950 border border-slate-800 rounded-xl flex justify-between items-center group hover:border-emerald-500/30 transition-all">
                      <span className="text-[10px] font-black text-slate-600 uppercase tracking-tighter">Hash ID</span>
                      <span className="text-[11px] font-mono text-amber-500 truncate pl-4">{selectedAsset.hash || 'N/A'}</span>
                   </div>
                   <div className="p-3 bg-slate-950 border border-slate-800 rounded-xl flex justify-between items-center group hover:border-emerald-500/30 transition-all">
                      <span className="text-[10px] font-black text-slate-600 uppercase tracking-tighter">Version</span>
                      <span className="text-[11px] font-mono text-blue-400 font-bold truncate pl-4">{selectedAsset.version || '1.0'}</span>
                   </div>
                   {selectedAsset.attributes && Object.entries(selectedAsset.attributes).map(([key, val]) => (
                     <div key={key} className="p-4 bg-slate-950 border border-slate-800 rounded-xl flex flex-col gap-1 group hover:border-emerald-500/30 transition-all">
                        <span className="text-[9px] font-black text-slate-600 uppercase tracking-widest">{key}</span>
                        <span className="text-[11px] font-bold text-slate-200 leading-tight">{val}</span>
                     </div>
                   ))}
                </div>
              </div>
            </div>

            <div className="p-8 bg-slate-950 border-t border-slate-800">
               {selectedAsset.category === 'CAD' || (selectedAsset.id && !selectedAsset.id.startsWith('local')) ? (
                 <button 
                  onClick={() => handleInsert(selectedAsset)}
                  disabled={loading}
                  className="w-full py-4 bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded-2xl font-black text-xs uppercase tracking-[0.2em] shadow-xl transition-all flex items-center justify-center gap-2 active:scale-95"
                 >
                    {loading ? <RefreshCw size={16} className="animate-spin" /> : <ArrowRight size={16} />}
                    INSÉRER DANS AutoCAD
                 </button>
               ) : (
                 <button 
                  className="w-full py-4 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-2xl font-black text-xs uppercase tracking-[0.2em] border border-slate-700 transition-all flex items-center justify-center gap-2"
                 >
                    <HardDriveDownload size={16} />
                    OUVRIR FICHIER
                 </button>
               )}
            </div>
          </>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center p-12 text-center opacity-20">
             <Sparkles size={40} className="text-slate-500 mb-4" />
             <p className="text-[10px] font-black text-slate-500 uppercase tracking-widest">Sélectionnez un élément pour voir les détails</p>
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
                <Eye size={12} /> Aperçu Live
              </span>
           </div>
           <AssetVisualizer assetId={hoveredAsset.id || 'local'} autoRotateInit={true} />
        </div>
      )}
    </div>
  );
};

export default LibraryView;