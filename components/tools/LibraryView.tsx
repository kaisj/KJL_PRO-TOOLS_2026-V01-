
import React, { useState, useEffect, useMemo } from 'react';
import { 
  Search, Grid, List as ListIcon, Star, Filter, Folder, 
  ChevronRight, HardDrive, Box, Info, AlertTriangle, 
  Trash2, ShieldCheck, Tag, Fingerprint, Database,
  ArrowRight, Layers, FileCode, RefreshCw
} from 'lucide-react';
import { CADService } from '../../bridge';

interface Asset {
  id: string;
  name: string;
  path: string;
  hash: string;
  attributes: Record<string, string>;
}

const LibraryView: React.FC = () => {
  const [assets, setAssets] = useState<Asset[]>([]);
  const [duplicateIds, setDuplicateIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedAsset, setSelectedAsset] = useState<Asset | null>(null);
  const [showOnlyDuplicates, setShowOnlyDuplicates] = useState(false);
  const [viewMode, setViewMode] = useState<'grid' | 'table'>('grid');

  const fetchData = async () => {
    setLoading(true);
    try {
      const data = await CADService.getLibraryAssets();
      setAssets(data);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const runAudit = async () => {
    setLoading(true);
    const dups = await CADService.analyzeDuplicates();
    setDuplicateIds(dups);
    setLoading(false);
  };

  const filteredAssets = useMemo(() => {
    // Explicitly typing result as Asset[] ensures 'a' in filter callbacks is not unknown
    let result: Asset[] = assets;

    // Filtrage par doublons
    if (showOnlyDuplicates) {
      result = result.filter(a => duplicateIds.includes(a.id));
    }

    // Recherche sémantique (Nom + Attributs)
    if (searchQuery.trim()) {
      const query = searchQuery.toLowerCase();
      
      // Support de la syntaxe clé:valeur
      if (query.includes(':')) {
        const [key, val] = query.split(':').map(s => s.trim());
        result = result.filter(a => {
           // Type assertion for attrVal as string to prevent 'unknown' errors
           return Object.entries(a.attributes).some(([attrKey, attrVal]) => 
             attrKey.toLowerCase().includes(key) && (attrVal as string).toLowerCase().includes(val)
           );
        });
      } else {
        result = result.filter(a => {
          const nameMatch = a.name.toLowerCase().includes(query);
          // Type assertion for v as string to prevent 'unknown' errors
          const attrMatch = Object.values(a.attributes).some(v => (v as string).toLowerCase().includes(query));
          return nameMatch || attrMatch;
        });
      }
    }

    return result;
  }, [assets, searchQuery, showOnlyDuplicates, duplicateIds]);

  return (
    <div className="flex h-full gap-6 animate-in fade-in slide-in-from-bottom-2 duration-500">
      
      {/* Sidebar de navigation / Filtres Intelligents */}
      <div className="w-64 bg-slate-900 border border-slate-800 rounded-3xl overflow-hidden flex flex-col shadow-xl">
        <div className="p-5 border-b border-slate-800 bg-slate-950/20">
          <span className="text-[10px] font-black text-slate-500 uppercase tracking-widest">Smart Filters</span>
        </div>
        
        <div className="flex-1 overflow-auto p-4 space-y-6">
          <div className="space-y-2">
            <button 
              onClick={() => setShowOnlyDuplicates(false)}
              className={`w-full flex items-center gap-3 p-3 rounded-xl text-xs font-bold transition-all ${!showOnlyDuplicates ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20' : 'text-slate-500 hover:bg-slate-800'}`}
            >
              <Database size={14} /> Tous les Assets
            </button>
            <button 
              onClick={() => { setShowOnlyDuplicates(true); if (duplicateIds.length === 0) runAudit(); }}
              className={`w-full flex items-center gap-3 p-3 rounded-xl text-xs font-bold transition-all ${showOnlyDuplicates ? 'bg-amber-500/10 text-amber-400 border border-amber-500/20' : 'text-slate-500 hover:bg-slate-800'}`}
            >
              <Fingerprint size={14} /> Doublons ({duplicateIds.length / 2 || '?'})
            </button>
            <button className="w-full flex items-center gap-3 p-3 text-slate-500 hover:bg-slate-800 rounded-xl text-xs font-bold transition-all">
              <Star size={14} /> Favoris
            </button>
          </div>

          <div className="pt-6 border-t border-slate-800 space-y-4">
             <h4 className="text-[9px] font-black text-slate-600 uppercase tracking-widest px-2">Bibliothèques</h4>
             <div className="space-y-1">
                {['ARCHITECTURE', 'ÉLECTRICITÉ', 'MOBILIER'].map(cat => (
                  <div key={cat} className="flex items-center gap-2 p-2.5 text-slate-400 hover:bg-slate-800 rounded-xl text-[11px] font-medium cursor-pointer group transition-all">
                    <Folder size={14} className="group-hover:text-emerald-500" />
                    {cat}
                  </div>
                ))}
             </div>
          </div>
        </div>

        <div className="p-4 bg-slate-950 border-t border-slate-800">
           <button 
            onClick={runAudit}
            className="w-full py-3 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-[10px] font-black uppercase tracking-widest border border-slate-700 transition-all flex items-center justify-center gap-2"
           >
             <ShieldCheck size={14} /> Lancer Audit
           </button>
        </div>
      </div>

      {/* Zone Centrale : Liste des assets */}
      <div className="flex-1 flex flex-col bg-slate-900 border border-slate-800 rounded-[2.5rem] shadow-2xl overflow-hidden">
        <div className="p-6 border-b border-slate-800 flex flex-wrap items-center justify-between gap-4 bg-slate-950/20">
          <div className="relative flex-1 max-w-xl group">
            <Search size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-500 group-focus-within:text-emerald-500 transition-colors" />
            <input 
              type="text" 
              placeholder="Chercher (ex: 'fournisseur:ikea' ou 'chaise')..." 
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full bg-slate-950 border border-slate-800 rounded-2xl py-3 pl-12 pr-4 text-xs font-bold text-slate-200 outline-none focus:ring-1 focus:ring-emerald-500/50 transition-all placeholder:text-slate-700"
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
          {filteredAssets.length > 0 ? (
            viewMode === 'grid' ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 gap-6">
                {filteredAssets.map(asset => {
                  const isDup = duplicateIds.includes(asset.id);
                  const isSelected = selectedAsset?.id === asset.id;
                  return (
                    <div 
                      key={asset.id} 
                      onClick={() => setSelectedAsset(asset)}
                      className={`group relative bg-slate-950 border rounded-3xl p-4 transition-all hover:translate-y-[-4px] cursor-pointer overflow-hidden ${
                        isSelected ? 'border-emerald-500 bg-emerald-500/[0.03] ring-1 ring-emerald-500/20' : 
                        isDup ? 'border-amber-500/30 hover:border-amber-500/60' : 'border-slate-800 hover:border-emerald-500/40'
                      }`}
                    >
                      <div className="aspect-square bg-slate-900 rounded-2xl mb-4 flex items-center justify-center relative group-hover:bg-slate-800 transition-colors">
                        <Box size={48} className={`transition-all ${isSelected ? 'text-emerald-400' : 'text-slate-700 group-hover:text-emerald-500/50'}`} />
                        {isDup && (
                          <div className="absolute top-2 right-2 px-2 py-0.5 bg-amber-500 text-slate-950 rounded text-[8px] font-black uppercase tracking-tighter shadow-lg">
                            DOUBLON
                          </div>
                        )}
                        <div className="absolute inset-0 bg-emerald-500/10 opacity-0 group-hover:opacity-100 transition-all flex items-center justify-center">
                          <button className="bg-emerald-500 text-slate-950 px-4 py-2 rounded-xl text-[10px] font-black shadow-xl uppercase tracking-widest">Insérer</button>
                        </div>
                      </div>
                      <div className="space-y-1">
                        <h5 className="text-[11px] font-black text-slate-200 truncate group-hover:text-emerald-400 transition-colors">{asset.name}</h5>
                        <p className="text-[9px] font-bold text-slate-600 uppercase tracking-widest truncate">{asset.path}</p>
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
                          <th className="px-6 py-4 border-b border-slate-800">Nom</th>
                          <th className="px-6 py-4 border-b border-slate-800">Catégorie</th>
                          <th className="px-6 py-4 border-b border-slate-800">Attributs</th>
                          <th className="px-6 py-4 border-b border-slate-800 text-right">Actions</th>
                       </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/30">
                       {filteredAssets.map(asset => (
                         <tr key={asset.id} onClick={() => setSelectedAsset(asset)} className={`group hover:bg-emerald-500/[0.03] transition-colors cursor-pointer ${selectedAsset?.id === asset.id ? 'bg-emerald-500/[0.05]' : ''}`}>
                            <td className="px-6 py-4">
                               <div className="flex items-center gap-3">
                                  <Box size={14} className={duplicateIds.includes(asset.id) ? 'text-amber-500' : 'text-slate-600'} />
                                  <span className="text-sm font-bold text-slate-200">{asset.name}</span>
                               </div>
                            </td>
                            <td className="px-6 py-4 text-[10px] font-bold text-slate-500 uppercase">{asset.path.split('/')[0]}</td>
                            <td className="px-6 py-4">
                               <div className="flex gap-1">
                                  {Object.keys(asset.attributes).slice(0, 2).map(k => (
                                    <span key={k} className="px-1.5 py-0.5 bg-slate-900 border border-slate-800 rounded text-[8px] font-bold text-slate-400 uppercase tracking-tighter">{k}</span>
                                  ))}
                                  {Object.keys(asset.attributes).length > 2 && <span className="text-[8px] text-slate-600">+{Object.keys(asset.attributes).length - 2}</span>}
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
               <p className="text-xs font-black uppercase tracking-widest">Aucun asset trouvé</p>
            </div>
          )}
        </div>
      </div>

      {/* Panneau de Métadonnées (Détails de l'asset sélectionné) */}
      <div className={`w-80 bg-slate-900 border border-slate-800 rounded-[2.5rem] flex flex-col shadow-2xl transition-all duration-500 ${selectedAsset ? 'translate-x-0 opacity-100' : 'translate-x-12 opacity-0 pointer-events-none'}`}>
        {selectedAsset ? (
          <>
            <div className="p-8 border-b border-slate-800 flex items-center justify-between bg-slate-950/20">
              <h3 className="text-xs font-black text-slate-100 uppercase tracking-widest">Inspecteur Smart</h3>
              <button onClick={() => setSelectedAsset(null)} className="text-slate-500 hover:text-white transition-colors"><Trash2 size={16} /></button>
            </div>
            
            <div className="flex-1 overflow-auto p-8 space-y-8 custom-scrollbar">
              <div className="aspect-video bg-slate-950 rounded-2xl border border-slate-800 flex items-center justify-center relative overflow-hidden group">
                 <Box size={40} className="text-emerald-500/20 group-hover:scale-110 transition-transform" />
                 <div className="absolute bottom-2 right-2 px-2 py-0.5 bg-slate-900/80 text-[8px] font-black text-slate-500 rounded uppercase">Aperçu DWG</div>
              </div>

              <div className="space-y-4">
                <div className="flex items-center gap-2 mb-2">
                   <Tag size={14} className="text-emerald-500" />
                   <h4 className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Attributs de Bloc</h4>
                </div>
                <div className="grid grid-cols-1 gap-2">
                   {Object.entries(selectedAsset.attributes).map(([key, val]) => (
                     <div key={key} className="p-3 bg-slate-950 border border-slate-800 rounded-xl flex justify-between items-center group hover:border-emerald-500/30 transition-all">
                        <span className="text-[10px] font-black text-slate-500 uppercase tracking-tighter">{key}</span>
                        <span className="text-[11px] font-bold text-slate-200">{val}</span>
                     </div>
                   ))}
                </div>
              </div>

              <div className="space-y-4">
                <div className="flex items-center gap-2 mb-2">
                   <Info size={14} className="text-emerald-500" />
                   <h4 className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Analyse Technique</h4>
                </div>
                <div className="space-y-3">
                   <div className="flex items-center justify-between px-1">
                      <span className="text-[10px] font-bold text-slate-600 uppercase">Géométrie Hash</span>
                      <span className="text-[9px] font-mono text-slate-400">{selectedAsset.hash}</span>
                   </div>
                   <div className="flex items-center justify-between px-1">
                      <span className="text-[10px] font-bold text-slate-600 uppercase">État Audit</span>
                      {duplicateIds.includes(selectedAsset.id) ? (
                        <span className="flex items-center gap-1 text-[9px] font-black text-amber-500 uppercase"><AlertTriangle size={10} /> Doublon Trouvé</span>
                      ) : (
                        <span className="flex items-center gap-1 text-[9px] font-black text-emerald-500 uppercase"><ShieldCheck size={10} /> Fichier Unique</span>
                      )}
                   </div>
                </div>
              </div>
            </div>

            <div className="p-8 bg-slate-950 border-t border-slate-800 space-y-3">
               <button className="w-full py-4 bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded-2xl font-black text-xs uppercase tracking-[0.2em] shadow-xl transition-all">
                  INSÉRER DANS LE CAD
               </button>
               <button className="w-full py-3 bg-slate-900 hover:bg-slate-800 text-slate-400 rounded-xl text-[10px] font-black uppercase tracking-widest border border-slate-800 transition-all">
                  Ouvrir Source DWG
               </button>
            </div>
          </>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center p-12 text-center">
             <Info size={32} className="text-slate-800 mb-4" />
             <p className="text-[10px] font-black text-slate-600 uppercase tracking-widest leading-relaxed">Sélectionnez un bloc pour inspecter ses métadonnées intelligentes</p>
          </div>
        )}
      </div>
    </div>
  );
};

export default LibraryView;
