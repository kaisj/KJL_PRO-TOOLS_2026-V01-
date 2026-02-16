import React, { useState, useEffect, useMemo } from 'react';
import { 
  Search, Grid, List as ListIcon, Star, Filter, Folder, 
  ChevronRight, HardDrive, Box, Info, AlertTriangle, 
  Trash2, ShieldCheck, Tag, Fingerprint, Database,
  ArrowRight, Layers, FileCode, RefreshCw, Briefcase,
  History, Plus, User, Clock, CheckCircle2, Bookmark,
  GitMerge, ArrowLeftRight, Sparkles, TrendingUp, ArrowUpCircle,
  FolderPlus, Check, X, FileText, Monitor
} from 'lucide-react';
import { CADService } from '../../bridge';
import AssetVisualizer from './AssetVisualizer';

interface Asset {
  id: string;
  name: string;
  path: string;
  hash: string;
  version: string;
  tags: string[];
  usage_count: number;
  isFavorite: boolean;
  updateAvailable?: boolean;
  attributes: Record<string, string>;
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
  const [viewMode, setViewMode] = useState<'grid' | 'table' | 'history'>('grid');
  const [activeCollection, setActiveCollection] = useState<string | null>(null);
  const [showOnlyDuplicates, setShowOnlyDuplicates] = useState(false);
  
  // State pour création de collection
  const [isCreatingCollection, setIsCreatingCollection] = useState(false);
  const [newCollectionName, setNewCollectionName] = useState('');
  const [isAddingToColl, setIsAddingToColl] = useState(false);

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

  const handleToggleFavorite = async (assetId: string) => {
    const isFav = await CADService.toggleFavorite(assetId);
    setAssets(prev => prev.map(a => a.id === assetId ? { ...a, isFavorite: isFav } : a));
  };

  const handleInsert = async (asset: Asset) => {
    setLoading(true);
    await CADService.logInsertion(asset.name);
    const newSuggestions = await CADService.getContextualSuggestions(asset.id);
    setSuggestions(newSuggestions);
    const [hist, freq] = await Promise.all([
      CADService.getInsertionHistory(),
      CADService.getFrequentAssets()
    ]);
    setHistory(hist);
    setFrequentAssets(freq);
    setLoading(false);
    console.log(`Insertion de ${asset.name} (v${asset.version}) déclenchée.`);
  };

  const handleCreateCollection = async () => {
    if (!newCollectionName.trim()) return;
    const res = await CADService.createCollection(newCollectionName.trim());
    if (res.success) {
      setCollections(res.collections);
      setNewCollectionName('');
      setIsCreatingCollection(false);
    } else {
      alert(res.error);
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

  const filteredAssets = useMemo(() => {
    let result: Asset[] = assets;
    if (showOnlyDuplicates) result = result.filter(a => duplicateIds.includes(a.id));
    if (activeCollection) {
      const ids = collections[activeCollection] || [];
      result = result.filter(a => ids.includes(a.id));
    }
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      result = result.filter(a => 
        a.name.toLowerCase().includes(q) || 
        a.tags.some(t => t.toLowerCase().includes(q)) ||
        Object.values(a.attributes).some(v => v.toLowerCase().includes(q))
      );
    }
    return result;
  }, [assets, searchQuery, showOnlyDuplicates, duplicateIds, activeCollection, collections]);

  const favorites = useMemo(() => assets.filter(a => a.isFavorite), [assets]);

  return (
    <div className="flex h-full gap-6 animate-in fade-in slide-in-from-bottom-2 duration-500">
      
      {/* Sidebar de navigation */}
      <div className="w-64 bg-slate-900 border border-slate-800 rounded-3xl overflow-hidden flex flex-col shadow-xl">
        <div className="p-5 border-b border-slate-800 bg-slate-950/20">
          <span className="text-[10px] font-black text-slate-500 uppercase tracking-widest">KJL Smart Navigator</span>
        </div>
        
        <div className="flex-1 overflow-auto p-4 space-y-6 custom-scrollbar">
          <div className="space-y-1">
            <button 
              onClick={() => { setActiveCollection(null); setShowOnlyDuplicates(false); setViewMode('grid'); }}
              className={`w-full flex items-center gap-3 p-3 rounded-xl text-xs font-bold transition-all ${!showOnlyDuplicates && !activeCollection && viewMode !== 'history' ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 shadow-lg' : 'text-slate-500 hover:bg-slate-800'}`}
            >
              <Database size={14} /> Tous les Assets
            </button>
            <button 
              onClick={() => { setViewMode('history'); setActiveCollection(null); }}
              className={`w-full flex items-center gap-3 p-3 rounded-xl text-xs font-bold transition-all ${viewMode === 'history' ? 'bg-blue-500/10 text-blue-400 border border-blue-500/20' : 'text-slate-500 hover:bg-slate-800'}`}
            >
              <History size={14} /> Historique Insertion
            </button>
            <button 
              onClick={() => { setShowOnlyDuplicates(true); setViewMode('grid'); if (duplicateIds.length === 0) CADService.analyzeDuplicates().then(setDuplicateIds); }}
              className={`w-full flex items-center gap-3 p-3 rounded-xl text-xs font-bold transition-all ${showOnlyDuplicates ? 'bg-amber-500/10 text-amber-400 border border-amber-500/20' : 'text-slate-500 hover:bg-slate-800'}`}
            >
              <Fingerprint size={14} /> Audit Doublons
            </button>
          </div>

          <div className="pt-6 border-t border-slate-800 space-y-4">
             <div className="flex items-center justify-between px-2">
                <h4 className="text-[9px] font-black text-slate-600 uppercase tracking-widest">Favoris & Collections</h4>
                <button onClick={() => setIsCreatingCollection(true)} className="p-1 text-slate-500 hover:text-emerald-500 transition-colors" title="Nouvelle Collection">
                  <Plus size={14} />
                </button>
             </div>

             {isCreatingCollection && (
               <div className="px-2 pb-2 animate-in fade-in slide-in-from-top-1">
                 <div className="flex items-center gap-2 bg-slate-950 border border-slate-800 rounded-xl p-1.5 focus-within:border-emerald-500/50 transition-all">
                    <input 
                      autoFocus
                      type="text" 
                      value={newCollectionName} 
                      onChange={(e) => setNewCollectionName(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && handleCreateCollection()}
                      placeholder="Nom..."
                      className="bg-transparent text-[11px] font-bold text-slate-300 outline-none w-full px-2"
                    />
                    <button onClick={handleCreateCollection} className="text-emerald-500 hover:text-emerald-400"><Check size={14}/></button>
                    <button onClick={() => setIsCreatingCollection(false)} className="text-slate-600 hover:text-red-400"><X size={14}/></button>
                 </div>
               </div>
             )}

             <div className="space-y-1">
                {Object.keys(collections).map(coll => (
                  <div 
                    key={coll} 
                    onClick={() => { setActiveCollection(coll); setShowOnlyDuplicates(false); setViewMode('grid'); }}
                    className={`flex items-center justify-between p-2.5 rounded-xl text-[11px] font-medium cursor-pointer group transition-all ${activeCollection === coll ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20' : 'text-slate-400 hover:bg-slate-800'}`}
                  >
                    <div className="flex items-center gap-2 truncate">
                      <Briefcase size={14} />
                      <span className="truncate">{coll}</span>
                    </div>
                    <span className="text-[9px] font-mono text-slate-600 group-hover:text-emerald-500/50">{(collections[coll] || []).length}</span>
                  </div>
                ))}
             </div>
          </div>
        </div>

        <div className="p-4 bg-slate-950 border-t border-slate-800 text-center">
           <span className="text-[9px] font-bold text-slate-700 uppercase tracking-[0.2em]">KJL Smart Engine v2.0</span>
        </div>
      </div>

      {/* Zone Centrale */}
      <div className="flex-1 flex flex-col gap-6 overflow-hidden">
        
        {/* Bandeau d'accès rapide */}
        <div className="bg-slate-900 border border-slate-800 rounded-[2.5rem] p-6 shadow-xl flex flex-col gap-4">
           <div className="flex items-center justify-between px-2">
              <h3 className="text-[10px] font-black text-slate-500 uppercase tracking-widest flex items-center gap-2">
                <TrendingUp size={12} className="text-emerald-500" /> Accès Rapides (Fréquents & Favoris)
              </h3>
           </div>
           
           <div className="flex gap-4 overflow-x-auto pb-2 custom-scrollbar">
              {frequentAssets.concat(favorites).filter((v,i,a)=>a.findIndex(t=>t.id===v.id)===i).map(asset => (
                <button 
                  key={asset.id}
                  onClick={() => setSelectedAsset(asset as Asset)}
                  className="flex items-center gap-3 px-4 py-3 bg-slate-950 border border-slate-800 rounded-2xl hover:border-emerald-500/50 transition-all shrink-0 group"
                >
                  <div className="w-8 h-8 bg-slate-900 rounded-lg flex items-center justify-center text-slate-600 group-hover:text-emerald-500">
                    <Box size={16} />
                  </div>
                  <div className="text-left">
                    <p className="text-[11px] font-black text-slate-200 uppercase truncate w-24">{asset.name}</p>
                    <p className="text-[9px] font-bold text-slate-600 uppercase tracking-tighter">v{asset.version}</p>
                  </div>
                </button>
              ))}
           </div>
        </div>

        {/* Liste des assets principale */}
        <div className="flex-1 flex flex-col bg-slate-900 border border-slate-800 rounded-[2.5rem] shadow-2xl overflow-hidden relative">
          <div className="p-6 border-b border-slate-800 flex flex-wrap items-center justify-between gap-4 bg-slate-950/20">
            <div className="relative flex-1 max-w-xl group">
              <Search size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-500 group-focus-within:text-emerald-500 transition-colors" />
              <input 
                type="text" 
                placeholder="Chercher par nom, tag ou attribut..." 
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full bg-slate-950 border border-slate-800 rounded-2xl py-3.5 pl-12 pr-4 text-xs font-bold text-slate-200 outline-none focus:ring-1 focus:ring-emerald-500/50 transition-all"
              />
            </div>
            
            <div className="flex items-center gap-3">
               <div className="flex bg-slate-950 border border-slate-800 rounded-xl p-1">
                  <button onClick={() => setViewMode('grid')} className={`p-2 rounded-lg transition-all ${viewMode === 'grid' ? 'bg-emerald-500 text-slate-950 shadow-lg' : 'text-slate-500 hover:text-slate-300'}`} title="Grille"><Grid size={16} /></button>
                  <button onClick={() => setViewMode('table')} className={`p-2 rounded-lg transition-all ${viewMode === 'table' ? 'bg-emerald-500 text-slate-950 shadow-lg' : 'text-slate-500 hover:text-slate-300'}`} title="Liste"><ListIcon size={16} /></button>
               </div>
               <button onClick={fetchData} className="p-2.5 bg-slate-800 hover:bg-slate-700 rounded-xl border border-slate-700 text-slate-400">
                  <RefreshCw size={18} className={loading ? 'animate-spin' : ''} />
               </button>
            </div>
          </div>

          <div className="flex-1 overflow-auto p-8 custom-scrollbar">
            {suggestions.length > 0 && searchQuery === '' && (
              <div className="mb-8 p-6 bg-emerald-500/5 border border-emerald-500/10 rounded-[2rem] flex flex-col gap-4 animate-in fade-in zoom-in duration-700">
                 <div className="flex items-center gap-2">
                    <Sparkles size={16} className="text-emerald-400" />
                    <h4 className="text-[10px] font-black text-emerald-400/80 uppercase tracking-[0.2em]">Suggestions Intelligentes</h4>
                 </div>
                 <div className="flex gap-4 overflow-x-auto pb-2">
                    {suggestions.map(s => (
                      <button key={s.id} onClick={() => setSelectedAsset(s)} className="bg-slate-950 border border-emerald-500/20 rounded-2xl p-4 flex flex-col items-center gap-3 hover:border-emerald-400 transition-all group shrink-0">
                         <div className="w-12 h-12 bg-slate-900 rounded-xl flex items-center justify-center text-emerald-500/40 group-hover:text-emerald-400"><Box size={24} /></div>
                         <span className="text-[10px] font-black text-slate-300 uppercase truncate w-24 text-center">{s.name}</span>
                      </button>
                    ))}
                 </div>
              </div>
            )}

            {viewMode === 'history' ? (
              <div className="space-y-4 max-w-3xl mx-auto">
                  <h3 className="text-sm font-black text-white uppercase tracking-widest mb-6 flex items-center gap-2"><History size={20} className="text-blue-500" /> Historique d'Utilisation</h3>
                  {history.map((item) => (
                    <div key={item.id} className="p-5 bg-slate-950/40 border border-slate-800 rounded-[1.5rem] flex items-center justify-between group hover:border-blue-500/30 transition-all">
                        <div className="flex items-center gap-4">
                          <div className="w-12 h-12 bg-blue-500/10 rounded-xl flex items-center justify-center text-blue-400">
                              <Box size={24} />
                          </div>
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
                      <th className="px-6 py-4 border-b border-slate-800">Asset</th>
                      <th className="px-6 py-4 border-b border-slate-800">Catégorie</th>
                      <th className="px-6 py-4 border-b border-slate-800 text-center">Version</th>
                      <th className="px-6 py-4 border-b border-slate-800">Tags</th>
                      <th className="px-6 py-4 border-b border-slate-800 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/30">
                    {filteredAssets.map(asset => (
                      <tr 
                        key={asset.id} 
                        onClick={() => setSelectedAsset(asset)}
                        className={`group hover:bg-emerald-500/[0.03] transition-colors cursor-pointer ${selectedAsset?.id === asset.id ? 'bg-emerald-500/[0.05]' : ''}`}
                      >
                        <td className="px-6 py-4">
                          <div className="flex items-center gap-3">
                            <Box size={14} className={asset.isFavorite ? 'text-amber-500' : 'text-slate-600 group-hover:text-emerald-400'} />
                            <span className="text-sm font-bold text-slate-200 group-hover:text-white uppercase tracking-tight">{asset.name}</span>
                          </div>
                        </td>
                        <td className="px-6 py-4">
                          <span className="text-[10px] font-bold text-slate-500 uppercase tracking-tighter flex items-center gap-1">
                            <Folder size={10} /> {asset.path.split('/')[0]}
                          </span>
                        </td>
                        <td className="px-6 py-4 text-center">
                          <span className={`text-[10px] font-mono font-bold ${asset.updateAvailable ? 'text-blue-400' : 'text-slate-600'}`}>
                            v{asset.version}
                          </span>
                        </td>
                        <td className="px-6 py-4">
                          <div className="flex gap-1">
                            {asset.tags.slice(0, 2).map(t => (
                              <span key={t} className="px-1.5 py-0.5 bg-slate-900 border border-slate-800 rounded text-[8px] text-slate-500 uppercase">#{t}</span>
                            ))}
                          </div>
                        </td>
                        <td className="px-6 py-4 text-right">
                          <button onClick={(e) => { e.stopPropagation(); handleInsert(asset); }} className="p-2 bg-slate-900 hover:bg-emerald-500 text-slate-500 hover:text-slate-900 rounded-xl transition-all">
                            <ArrowRight size={14} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
                {filteredAssets.map(asset => {
                  const isSelected = selectedAsset?.id === asset.id;
                  return (
                    <div 
                      key={asset.id} 
                      onClick={() => setSelectedAsset(asset)}
                      className={`group relative bg-slate-950 border rounded-3xl p-5 transition-all hover:translate-y-[-4px] cursor-pointer overflow-hidden ${
                        isSelected ? 'border-emerald-500 bg-emerald-500/[0.03]' : 'border-slate-800 hover:border-emerald-500/30'
                      }`}
                    >
                      <div className="aspect-square bg-slate-900 rounded-2xl mb-4 flex items-center justify-center relative group-hover:bg-slate-800 transition-colors">
                        <Box size={32} className={`transition-all ${isSelected ? 'text-emerald-400' : 'text-slate-700'}`} />
                        {asset.updateAvailable && (
                          <div className="absolute top-2 left-2 flex items-center gap-1.5 px-2 py-1 bg-blue-500 text-white rounded-lg shadow-xl animate-pulse">
                             <ArrowUpCircle size={12} />
                             <span className="text-[8px] font-black uppercase tracking-tighter">New Version</span>
                          </div>
                        )}
                        <button 
                          onClick={(e) => { e.stopPropagation(); handleToggleFavorite(asset.id); }}
                          className={`absolute top-2 right-2 p-1.5 rounded-lg transition-all ${asset.isFavorite ? 'text-amber-500 bg-amber-500/10' : 'text-slate-700 hover:text-amber-400 hover:bg-slate-800'}`}
                        >
                          <Star size={16} className={asset.isFavorite ? 'fill-current' : ''} />
                        </button>
                      </div>
                      <div className="space-y-1">
                        <h5 className="text-[11px] font-black text-slate-200 truncate uppercase tracking-tight group-hover:text-emerald-400 transition-colors">{asset.name}</h5>
                        <div className="flex items-center justify-between">
                           <p className="text-[9px] font-bold text-slate-600 uppercase truncate">{asset.path.split('/')[0]}</p>
                           <span className="text-[8px] font-mono text-slate-500">v{asset.version}</span>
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

      {/* Panneau Inspecteur Smart (Droite) avec Visualiseur Interactif */}
      <div className={`w-96 bg-slate-900 border border-slate-800 rounded-[2.5rem] flex flex-col shadow-2xl transition-all duration-500 ${selectedAsset ? 'translate-x-0 opacity-100' : 'translate-x-12 opacity-0 pointer-events-none'}`}>
        {selectedAsset ? (
          <>
            <div className="p-8 border-b border-slate-800 flex items-center justify-between bg-slate-950/20">
              <h3 className="text-xs font-black text-slate-100 uppercase tracking-widest flex items-center gap-2"><Tag size={14} /> Inspecteur Smart</h3>
              <button onClick={() => setSelectedAsset(null)} className="text-slate-500 hover:text-white transition-colors"><Trash2 size={16} /></button>
            </div>
            
            <div className="flex-1 overflow-auto p-8 space-y-8 custom-scrollbar">
              {/* Visualiseur Interactif (Mini-CAD) */}
              <div className="space-y-4">
                 <div className="flex items-center justify-between">
                    <h4 className="text-[10px] font-black text-slate-500 uppercase tracking-widest flex items-center gap-2">
                       <Monitor size={12} className="text-emerald-500" /> Visualiseur Interactif
                    </h4>
                    <span className="text-[8px] font-black text-slate-600 uppercase">Interactive Wireframe</span>
                 </div>
                 <AssetVisualizer assetId={selectedAsset.id} />
              </div>

              {/* ACTION COLLECTION */}
              <div className="space-y-3">
                 <div className="flex items-center justify-between">
                    <h4 className="text-[10px] font-black text-slate-500 uppercase tracking-widest">Collections</h4>
                    <button onClick={() => setIsAddingToColl(!isAddingToColl)} className={`p-1.5 rounded-lg transition-all ${isAddingToColl ? 'bg-emerald-500 text-slate-950 shadow-lg shadow-emerald-500/20' : 'bg-slate-800 text-slate-400 hover:text-emerald-400'}`}>
                      <FolderPlus size={14} />
                    </button>
                 </div>
                 
                 {isAddingToColl && (
                   <div className="space-y-2 animate-in slide-in-from-right-2 bg-slate-950 p-3 rounded-2xl border border-slate-800">
                      <p className="text-[9px] font-bold text-slate-600 uppercase mb-2">Ajouter à :</p>
                      <div className="flex flex-wrap gap-2">
                        {Object.keys(collections).map(coll => {
                          const isAlreadyIn = collections[coll].includes(selectedAsset.id);
                          return (
                            <button 
                              key={coll}
                              onClick={() => handleAddToCollection(coll)}
                              disabled={isAlreadyIn}
                              className={`px-3 py-1.5 rounded-xl text-[9px] font-black transition-all uppercase tracking-tighter border ${isAlreadyIn ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-500/50 cursor-not-allowed' : 'bg-slate-900 border-slate-800 text-slate-400 hover:border-emerald-500/50 hover:text-emerald-400'}`}
                            >
                              {coll} {isAlreadyIn && '✓'}
                            </button>
                          );
                        })}
                      </div>
                   </div>
                 )}

                 <div className="flex flex-wrap gap-2">
                    {Object.keys(collections).filter(c => collections[c].includes(selectedAsset.id)).map(c => (
                      <span key={c} className="px-2 py-1 bg-emerald-500/10 border border-emerald-500/20 text-emerald-500 text-[9px] font-black uppercase rounded-lg flex items-center gap-1">
                        <Briefcase size={10} /> {c}
                      </span>
                    ))}
                 </div>
              </div>

              <div className="space-y-4">
                <div className="flex items-center gap-2 mb-2">
                   <Bookmark size={14} className="text-emerald-500" />
                   <h4 className="text-[10px] font-black text-slate-500 uppercase tracking-widest">Métadonnées BIM</h4>
                </div>
                <div className="grid grid-cols-1 gap-2">
                   {Object.entries(selectedAsset.attributes).map(([key, val]) => (
                     <div key={key} className="p-3 bg-slate-950 border border-slate-800 rounded-xl flex justify-between items-center group hover:border-emerald-500/30 transition-all">
                        <span className="text-[10px] font-black text-slate-600 uppercase tracking-tighter">{key}</span>
                        <span className="text-[11px] font-bold text-slate-200 truncate pl-4">{val}</span>
                     </div>
                   ))}
                </div>
              </div>
            </div>

            <div className="p-8 bg-slate-950 border-t border-slate-800 space-y-3">
               <button 
                onClick={() => handleInsert(selectedAsset)}
                disabled={loading}
                className="w-full py-4 bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded-2xl font-black text-xs uppercase tracking-[0.2em] shadow-xl transition-all flex items-center justify-center gap-2"
               >
                  {loading ? <RefreshCw size={16} className="animate-spin" /> : <ArrowRight size={16} />}
                  INSÉRER DANS LE DESSIN
               </button>
            </div>
          </>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center p-12 text-center opacity-20">
             <Sparkles size={40} className="text-slate-500 mb-4" />
             <p className="text-[10px] font-black text-slate-500 uppercase tracking-widest leading-relaxed">Intelligence Asset KJL v2.0</p>
          </div>
        )}
      </div>
    </div>
  );
};

export default LibraryView;
