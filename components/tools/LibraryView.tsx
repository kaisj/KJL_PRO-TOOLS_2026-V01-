
import React, { useState, useEffect, useMemo } from 'react';
import { 
  Search, Grid, List as ListIcon, Star, Filter, Folder, 
  ChevronRight, HardDrive, Box, Info, AlertTriangle, 
  Trash2, ShieldCheck, Tag, Fingerprint, Database,
  ArrowRight, Layers, FileCode, RefreshCw, Briefcase,
  History, Plus, User, Clock, CheckCircle2, Bookmark
} from 'lucide-react';
import { CADService } from '../../bridge';

interface Asset {
  id: string;
  name: string;
  path: string;
  hash: string;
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
  const [collections, setCollections] = useState<Record<string, string[]>>({});
  const [history, setHistory] = useState<InsertionLog[]>([]);
  const [duplicateIds, setDuplicateIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedAsset, setSelectedAsset] = useState<Asset | null>(null);
  const [viewMode, setViewMode] = useState<'grid' | 'table' | 'history'>('grid');
  const [activeCollection, setActiveCollection] = useState<string | null>(null);
  const [showOnlyDuplicates, setShowOnlyDuplicates] = useState(false);

  const fetchData = async () => {
    setLoading(true);
    try {
      const [assetsData, collData, histData] = await Promise.all([
        CADService.getLibraryAssets(),
        CADService.getCollections(),
        CADService.getInsertionHistory()
      ]);
      setAssets(assetsData);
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

  const handleCreateCollection = async () => {
    const name = prompt("Nom de la nouvelle collection / projet :");
    if (name) {
      const updated = await CADService.createCollection(name);
      setCollections(prev => ({ ...prev, ...updated }));
    }
  };

  const handleAddToCollection = async (collName: string) => {
    if (!selectedAsset) return;
    await CADService.addToCollection(collName, selectedAsset.id);
    setCollections(prev => {
      const existing = prev[collName] || [];
      if (!existing.includes(selectedAsset.id)) {
        return { ...prev, [collName]: [...existing, selectedAsset.id] };
      }
      return prev;
    });
  };

  const handleInsert = async () => {
    if (!selectedAsset) return;
    setLoading(true);
    await CADService.logInsertion(selectedAsset.name);
    // Rafraîchir l'historique localement
    const hist = await CADService.getInsertionHistory();
    setHistory(hist);
    setLoading(false);
    alert(`Insertion de ${selectedAsset.name} déclenchée dans AutoCAD.`);
  };

  const runAudit = async () => {
    setLoading(true);
    const dups = await CADService.analyzeDuplicates();
    setDuplicateIds(dups);
    setLoading(false);
  };

  const filteredAssets = useMemo(() => {
    let result: Asset[] = assets;

    if (showOnlyDuplicates) {
      result = result.filter(a => duplicateIds.includes(a.id));
    }

    if (activeCollection) {
      const assetIds = collections[activeCollection] || [];
      result = result.filter(a => assetIds.includes(a.id));
    }

    if (searchQuery.trim()) {
      const query = searchQuery.toLowerCase();
      if (query.includes(':')) {
        const [key, val] = query.split(':').map(s => s.trim());
        result = result.filter(a => 
          Object.entries(a.attributes).some(([attrKey, attrVal]) => 
            attrKey.toLowerCase().includes(key) && (attrVal as string).toLowerCase().includes(val)
          )
        );
      } else {
        result = result.filter(a => 
          a.name.toLowerCase().includes(query) || 
          Object.values(a.attributes).some(v => (v as string).toLowerCase().includes(query))
        );
      }
    }

    return result;
  }, [assets, searchQuery, showOnlyDuplicates, duplicateIds, activeCollection, collections]);

  return (
    <div className="flex h-full gap-6 animate-in fade-in slide-in-from-bottom-2 duration-500">
      
      {/* Sidebar de navigation */}
      <div className="w-64 bg-slate-900 border border-slate-800 rounded-3xl overflow-hidden flex flex-col shadow-xl">
        <div className="p-5 border-b border-slate-800 bg-slate-950/20">
          <span className="text-[10px] font-black text-slate-500 uppercase tracking-widest">Smart Library</span>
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
              onClick={() => { setShowOnlyDuplicates(true); setViewMode('grid'); if (duplicateIds.length === 0) runAudit(); }}
              className={`w-full flex items-center gap-3 p-3 rounded-xl text-xs font-bold transition-all ${showOnlyDuplicates ? 'bg-amber-500/10 text-amber-400 border border-amber-500/20' : 'text-slate-500 hover:bg-slate-800'}`}
            >
              <Fingerprint size={14} /> Audit Doublons
            </button>
          </div>

          <div className="pt-6 border-t border-slate-800 space-y-4">
             <div className="flex items-center justify-between px-2">
                <h4 className="text-[9px] font-black text-slate-600 uppercase tracking-widest">Collections / Projets</h4>
                <button onClick={handleCreateCollection} className="text-slate-500 hover:text-emerald-400"><Plus size={14} /></button>
             </div>
             <div className="space-y-1">
                {Object.keys(collections).map(coll => (
                  <div 
                    key={coll} 
                    onClick={() => { setActiveCollection(coll); setShowOnlyDuplicates(false); setViewMode('grid'); }}
                    className={`flex items-center gap-2 p-2.5 rounded-xl text-[11px] font-medium cursor-pointer group transition-all ${activeCollection === coll ? 'bg-emerald-500/10 text-emerald-400' : 'text-slate-400 hover:bg-slate-800'}`}
                  >
                    <Briefcase size={14} className={activeCollection === coll ? 'text-emerald-500' : 'group-hover:text-emerald-500'} />
                    <span className="truncate">{coll}</span>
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
      <div className="flex-1 flex flex-col bg-slate-900 border border-slate-800 rounded-[2.5rem] shadow-2xl overflow-hidden">
        <div className="p-6 border-b border-slate-800 flex flex-wrap items-center justify-between gap-4 bg-slate-950/20">
          <div className="relative flex-1 max-w-xl group">
            <Search size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-500 group-focus-within:text-emerald-500 transition-colors" />
            <input 
              type="text" 
              placeholder="Chercher (ex: 'fournisseur:ikea')..." 
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full bg-slate-950 border border-slate-800 rounded-2xl py-3 pl-12 pr-4 text-xs font-bold text-slate-200 outline-none focus:ring-1 focus:ring-emerald-500/50 transition-all placeholder:text-slate-700"
            />
          </div>
          
          <div className="flex items-center gap-3">
             <div className="flex bg-slate-950 border border-slate-800 rounded-xl p-1">
                <button onClick={() => setViewMode('grid')} className={`p-2 rounded-lg transition-all ${viewMode === 'grid' ? 'bg-emerald-500 text-slate-950' : 'text-slate-500 hover:text-slate-300'}`}><Grid size={16} /></button>
                <button onClick={() => setViewMode('table')} className={`p-2 rounded-lg transition-all ${viewMode === 'table' ? 'bg-emerald-500 text-slate-950' : 'text-slate-500 hover:text-slate-300'}`}><ListIcon size={16} /></button>
             </div>
             <button onClick={fetchData} className="p-2.5 bg-slate-800 hover:bg-slate-700 rounded-xl border border-slate-700 text-slate-400">
                <RefreshCw size={18} className={loading ? 'animate-spin' : ''} />
             </button>
          </div>
        </div>

        <div className="flex-1 overflow-auto p-8 custom-scrollbar">
          {viewMode === 'history' ? (
             <div className="space-y-4 max-w-3xl mx-auto">
                <h3 className="text-sm font-black text-white uppercase tracking-widest mb-6 flex items-center gap-2"><History size={20} className="text-blue-500" /> Historique d'Utilisation Récent</h3>
                {history.map((item) => (
                   <div key={item.id} className="p-5 bg-slate-950/40 border border-slate-800 rounded-[1.5rem] flex items-center justify-between group hover:border-blue-500/30 transition-all">
                      <div className="flex items-center gap-4">
                         <div className="w-12 h-12 bg-blue-500/10 rounded-xl flex items-center justify-center text-blue-400 group-hover:scale-110 transition-transform">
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
                      <button className="px-4 py-2 bg-slate-900 hover:bg-blue-500 text-slate-400 hover:text-white rounded-xl text-[10px] font-black uppercase tracking-widest transition-all">Ré-insérer</button>
                   </div>
                ))}
             </div>
          ) : filteredAssets.length > 0 ? (
            viewMode === 'grid' ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
                {filteredAssets.map(asset => {
                  const isDup = duplicateIds.includes(asset.id);
                  const isSelected = selectedAsset?.id === asset.id;
                  return (
                    <div 
                      key={asset.id} 
                      onClick={() => setSelectedAsset(asset)}
                      className={`group relative bg-slate-950 border rounded-3xl p-4 transition-all hover:translate-y-[-4px] cursor-pointer overflow-hidden ${
                        isSelected ? 'border-emerald-500 bg-emerald-500/[0.03]' : 
                        isDup ? 'border-amber-500/30' : 'border-slate-800'
                      }`}
                    >
                      <div className="aspect-square bg-slate-900 rounded-2xl mb-4 flex items-center justify-center relative group-hover:bg-slate-800 transition-colors">
                        <Box size={40} className={`transition-all ${isSelected ? 'text-emerald-400 scale-110' : 'text-slate-700'}`} />
                        {isDup && <div className="absolute top-2 right-2 px-2 py-0.5 bg-amber-500 text-slate-950 rounded text-[8px] font-black">DOUBLON</div>}
                      </div>
                      <div className="space-y-1 px-1">
                        <h5 className="text-[11px] font-black text-slate-200 truncate uppercase tracking-tight">{asset.name}</h5>
                        <p className="text-[9px] font-bold text-slate-600 truncate uppercase">{asset.path}</p>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="bg-slate-950 border border-slate-800 rounded-3xl overflow-hidden shadow-2xl">
                 <table className="w-full text-left border-separate border-spacing-0">
                    <thead className="bg-slate-900/50 sticky top-0 z-10 backdrop-blur-lg text-[10px] font-black text-slate-500 uppercase tracking-widest">
                       <tr>
                          <th className="px-6 py-4 border-b border-slate-800">Nom Asset</th>
                          <th className="px-6 py-4 border-b border-slate-800">Catégorie</th>
                          <th className="px-6 py-4 border-b border-slate-800">Métadonnées</th>
                          <th className="px-6 py-4 border-b border-slate-800 text-right">Actions</th>
                       </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/30">
                       {filteredAssets.map(asset => (
                         <tr key={asset.id} onClick={() => setSelectedAsset(asset)} className={`group hover:bg-emerald-500/[0.03] transition-colors cursor-pointer ${selectedAsset?.id === asset.id ? 'bg-emerald-500/[0.05]' : ''}`}>
                            <td className="px-6 py-4"><span className="text-sm font-bold text-slate-200 uppercase">{asset.name}</span></td>
                            <td className="px-6 py-4 text-[10px] font-bold text-slate-500 uppercase">{asset.path.split('/')[0]}</td>
                            <td className="px-6 py-4">
                               <div className="flex gap-1">
                                  {Object.keys(asset.attributes).map(k => (
                                    <span key={k} className="px-1.5 py-0.5 bg-slate-900 border border-slate-800 rounded text-[8px] font-bold text-slate-400 uppercase tracking-tighter">{k}</span>
                                  ))}
                               </div>
                            </td>
                            <td className="px-6 py-4 text-right">
                               <button className="p-2 text-slate-600 hover:text-emerald-400"><ArrowRight size={16} /></button>
                            </td>
                         </tr>
                       ))}
                    </tbody>
                 </table>
              </div>
            )
          ) : (
            <div className="h-full flex flex-col items-center justify-center text-slate-800 opacity-20">
               <Database size={64} className="mb-4" />
               <p className="text-xs font-black uppercase tracking-widest">Aucun asset trouvé dans ce contexte</p>
            </div>
          )}
        </div>
      </div>

      {/* Panneau Inspecteur Smart (Droite) */}
      <div className={`w-80 bg-slate-900 border border-slate-800 rounded-[2.5rem] flex flex-col shadow-2xl transition-all duration-500 ${selectedAsset ? 'translate-x-0 opacity-100' : 'translate-x-12 opacity-0 pointer-events-none'}`}>
        {selectedAsset ? (
          <>
            <div className="p-8 border-b border-slate-800 flex items-center justify-between bg-slate-950/20">
              <h3 className="text-xs font-black text-slate-100 uppercase tracking-widest flex items-center gap-2"><Tag size={14} /> Inspecteur</h3>
              <button onClick={() => setSelectedAsset(null)} className="text-slate-500 hover:text-white transition-colors"><Trash2 size={16} /></button>
            </div>
            
            <div className="flex-1 overflow-auto p-8 space-y-8 custom-scrollbar">
              <div className="aspect-video bg-slate-950 rounded-2xl border border-slate-800 flex items-center justify-center relative overflow-hidden group">
                 <Box size={40} className="text-emerald-500/20 group-hover:scale-110 transition-transform" />
                 <div className="absolute bottom-2 right-2 px-2 py-0.5 bg-slate-900/80 text-[8px] font-black text-slate-500 rounded uppercase">Aperçu 2D/3D</div>
              </div>

              <div className="space-y-4">
                 <h4 className="text-[10px] font-black text-slate-500 uppercase tracking-widest border-b border-slate-800 pb-2 flex items-center justify-between">
                    Collections du Projet
                    <Bookmark size={12} className="text-emerald-500" />
                 </h4>
                 <div className="space-y-2">
                    {Object.keys(collections).map(coll => {
                       const inColl = collections[coll].includes(selectedAsset.id);
                       return (
                         <button 
                           key={coll}
                           onClick={() => handleAddToCollection(coll)}
                           className={`w-full flex items-center justify-between p-3 rounded-xl text-[10px] font-black uppercase tracking-tight transition-all border ${inColl ? 'bg-emerald-500 text-slate-950 border-emerald-400' : 'bg-slate-950 text-slate-500 border-slate-800 hover:border-slate-700'}`}
                         >
                           {coll}
                           {inColl ? <CheckCircle2 size={14} /> : <Plus size={14} />}
                         </button>
                       );
                    })}
                 </div>
              </div>

              <div className="space-y-4">
                <h4 className="text-[10px] font-black text-slate-500 uppercase tracking-widest border-b border-slate-800 pb-2">Attributs de Bloc</h4>
                <div className="grid grid-cols-1 gap-2">
                   {Object.entries(selectedAsset.attributes).map(([key, val]) => (
                     <div key={key} className="p-3 bg-slate-950 border border-slate-800 rounded-xl flex justify-between items-center hover:border-emerald-500/30 transition-all">
                        <span className="text-[10px] font-black text-slate-600 uppercase tracking-tighter">{key}</span>
                        <span className="text-[11px] font-bold text-slate-200 truncate pl-4">{val}</span>
                     </div>
                   ))}
                </div>
              </div>
            </div>

            <div className="p-8 bg-slate-950 border-t border-slate-800 space-y-3">
               <button 
                onClick={handleInsert}
                disabled={loading}
                className="w-full py-4 bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded-2xl font-black text-xs uppercase tracking-[0.2em] shadow-xl transition-all flex items-center justify-center gap-2"
               >
                  {loading ? <RefreshCw size={16} className="animate-spin" /> : <ArrowRight size={16} />}
                  INSÉRER DANS LE CAD
               </button>
            </div>
          </>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center p-12 text-center opacity-20">
             <Info size={40} className="text-slate-500 mb-4" />
             <p className="text-[10px] font-black text-slate-500 uppercase tracking-widest leading-relaxed">Détails de l'asset collaboratif</p>
          </div>
        )}
      </div>
    </div>
  );
};

export default LibraryView;
