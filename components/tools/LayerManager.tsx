
import React, { useState, useEffect, useMemo } from 'react';
import { 
  Eye, EyeOff, Lock, Unlock, Zap, Printer, 
  Palette, Save, Search, RefreshCw, Snowflake, 
  Trash2, Plus, Filter, CheckSquare, Square,
  MoreVertical, ShieldAlert, Loader2, ListFilter
} from 'lucide-react';
import { CADService } from '../../bridge';
import { LayerData } from '../../types';

const LayerManager: React.FC = () => {
  const [layers, setLayers] = useState<LayerData[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedLayers, setSelectedLayers] = useState<string[]>([]);

  const fetchLayers = async () => {
    setLoading(true);
    try {
      const data = await CADService.fetchLayers();
      // Ensure data matches our interface even if bridge sends partials
      const formattedData = data.map((l: any) => ({
        name: l.name,
        color: l.color || '#FFFFFF',
        linetype: l.linetype || 'Continuous',
        lineweight: l.lineweight || '0.25',
        isPlottable: l.isPlottable !== undefined ? l.isPlottable : true,
        isFrozen: l.isFrozen || false,
        isLocked: l.isLocked || false,
        visible: l.visible !== undefined ? l.visible : true // Some CAD systems use 'visible' or 'on'
      }));
      setLayers(formattedData);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchLayers();
  }, []);

  const filteredLayers = useMemo(() => {
    return layers.filter(l => 
      l.name.toLowerCase().includes(searchQuery.toLowerCase())
    );
  }, [layers, searchQuery]);

  const toggleSelect = (name: string) => {
    setSelectedLayers(prev => 
      prev.includes(name) ? prev.filter(n => n !== name) : [...prev, name]
    );
  };

  const toggleAll = () => {
    if (selectedLayers.length === filteredLayers.length) setSelectedLayers([]);
    else setSelectedLayers(filteredLayers.map(l => l.name));
  };

  const handleBulkAction = (action: string) => {
    console.log(`Executing ${action} on:`, selectedLayers);
    // Here you would call CADService.updateLayers(selectedLayers, action)
  };

  return (
    <div className="flex flex-col h-[calc(100vh-180px)] space-y-4 animate-in fade-in slide-in-from-bottom-2 duration-500">
      
      {/* Top Control Bar */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-center bg-slate-900 border border-slate-800 p-4 rounded-3xl shadow-xl">
        <div className="lg:col-span-4 relative group">
          <Search size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-500 group-focus-within:text-emerald-500 transition-colors" />
          <input 
            type="text" 
            placeholder="Search layer name..." 
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full bg-slate-950 border border-slate-800 rounded-2xl py-3 pl-12 pr-4 text-sm text-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 transition-all placeholder:text-slate-600"
          />
        </div>

        <div className="lg:col-span-8 flex items-center justify-end gap-3">
          <div className="flex bg-slate-950 p-1 rounded-2xl border border-slate-800">
             <button onClick={fetchLayers} className="p-2.5 text-slate-400 hover:text-emerald-400 hover:bg-emerald-400/5 rounded-xl transition-all flex items-center gap-2 text-[10px] font-black uppercase tracking-widest">
               <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
               {loading ? 'SYNCING...' : 'REFRESH'}
             </button>
             <div className="w-[1px] h-6 bg-slate-800 mx-1 self-center" />
             <button className="p-2.5 text-slate-400 hover:text-slate-200 rounded-xl transition-all flex items-center gap-2 text-[10px] font-black uppercase tracking-widest">
               <ListFilter size={14} />
               FILTER
             </button>
          </div>

          <button className="flex items-center gap-2 px-6 py-3 bg-emerald-500 text-slate-950 rounded-2xl text-[11px] font-black uppercase tracking-widest hover:bg-emerald-400 transition-all shadow-lg shadow-emerald-500/10">
            <Plus size={16} />
            New Layer
          </button>
        </div>
      </div>

      {/* Layers Table Container */}
      <div className="bg-slate-900 border border-slate-800 rounded-[2.5rem] shadow-2xl flex flex-col flex-1 overflow-hidden relative">
        <div className="overflow-auto scroll-smooth h-full">
          <table className="w-full text-left border-separate border-spacing-0">
            <thead className="sticky top-0 z-20 bg-slate-900 shadow-sm">
              <tr className="bg-slate-950/50 backdrop-blur-md">
                <th className="px-6 py-5 border-b border-slate-800">
                  <button onClick={toggleAll} className="text-slate-500 hover:text-emerald-400 transition-colors">
                    {selectedLayers.length > 0 ? <CheckSquare size={18} /> : <Square size={18} />}
                  </button>
                </th>
                <th className="px-6 py-5 border-b border-slate-800 text-[10px] font-black text-slate-500 uppercase tracking-widest">Layer Name</th>
                <th className="px-6 py-5 border-b border-slate-800 text-[10px] font-black text-slate-500 uppercase tracking-widest">Color</th>
                <th className="px-6 py-5 border-b border-slate-800 text-[10px] font-black text-slate-500 uppercase tracking-widest text-center">On</th>
                <th className="px-6 py-5 border-b border-slate-800 text-[10px] font-black text-slate-500 uppercase tracking-widest text-center">Freeze</th>
                <th className="px-6 py-5 border-b border-slate-800 text-[10px] font-black text-slate-500 uppercase tracking-widest text-center">Lock</th>
                <th className="px-6 py-5 border-b border-slate-800 text-[10px] font-black text-slate-500 uppercase tracking-widest text-center">Plot</th>
                <th className="px-6 py-5 border-b border-slate-800 text-[10px] font-black text-slate-500 uppercase tracking-widest">Lineweight</th>
                <th className="px-6 py-5 border-b border-slate-800 text-[10px] font-black text-slate-500 uppercase tracking-widest text-right">Properties</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/30">
              {filteredLayers.length > 0 ? filteredLayers.map((layer, i) => (
                <tr 
                  key={layer.name} 
                  className={`group transition-all hover:bg-emerald-500/[0.02] ${selectedLayers.includes(layer.name) ? 'bg-emerald-500/[0.04]' : ''}`}
                >
                  <td className="px-6 py-4">
                    <button 
                      onClick={() => toggleSelect(layer.name)}
                      className={`transition-colors ${selectedLayers.includes(layer.name) ? 'text-emerald-500' : 'text-slate-700 group-hover:text-slate-500'}`}
                    >
                      {selectedLayers.includes(layer.name) ? <CheckSquare size={18} /> : <Square size={18} />}
                    </button>
                  </td>
                  <td className="px-6 py-4">
                    <div className="flex items-center gap-3">
                      <Zap size={14} className={layer.isFrozen ? 'text-slate-700' : 'text-yellow-400 fill-yellow-400'} />
                      <span className={`text-sm font-black tracking-tight ${layer.isFrozen ? 'text-slate-600 italic' : 'text-slate-200'}`}>
                        {layer.name}
                      </span>
                    </div>
                  </td>
                  <td className="px-6 py-4">
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-4 rounded-sm shadow-inner ring-1 ring-slate-800" style={{ backgroundColor: layer.color }} />
                      <span className="text-[10px] text-slate-500 font-mono tracking-tighter uppercase">{layer.color}</span>
                    </div>
                  </td>
                  <td className="px-6 py-4 text-center">
                    <button className={`p-2 rounded-xl transition-all ${layer.visible !== false ? 'text-emerald-400 hover:bg-emerald-400/10' : 'text-slate-700 hover:bg-slate-700/10'}`}>
                      {layer.visible !== false ? <Eye size={18} /> : <EyeOff size={18} />}
                    </button>
                  </td>
                  <td className="px-6 py-4 text-center">
                    <button className={`p-2 rounded-xl transition-all ${layer.isFrozen ? 'text-sky-400 hover:bg-sky-400/10' : 'text-slate-700 hover:bg-slate-700/10'}`}>
                      {layer.isFrozen ? <Snowflake size={18} fill="currentColor" /> : <Zap size={18} />}
                    </button>
                  </td>
                  <td className="px-6 py-4 text-center">
                    <button className={`p-2 rounded-xl transition-all ${layer.isLocked ? 'text-amber-400 hover:bg-amber-400/10' : 'text-slate-700 hover:bg-slate-700/10'}`}>
                      {layer.isLocked ? <Lock size={18} /> : <Unlock size={18} />}
                    </button>
                  </td>
                  <td className="px-6 py-4 text-center">
                    <button className={`p-2 rounded-xl transition-all ${layer.isPlottable ? 'text-slate-400 hover:bg-slate-400/10' : 'text-red-500 hover:bg-red-500/10'}`}>
                      <Printer size={18} className={!layer.isPlottable ? 'opacity-50' : ''} />
                    </button>
                  </td>
                  <td className="px-6 py-4">
                    <span className="text-[10px] font-mono text-slate-500 font-bold tracking-tighter">{layer.lineweight} mm</span>
                  </td>
                  <td className="px-6 py-4 text-right">
                    <button className="p-2 text-slate-600 hover:text-emerald-400 hover:bg-slate-800 rounded-xl transition-all">
                      <MoreVertical size={16} />
                    </button>
                  </td>
                </tr>
              )) : (
                <tr>
                  <td colSpan={9} className="py-20 text-center">
                    {loading ? (
                      <div className="flex flex-col items-center gap-3">
                        <Loader2 size={32} className="text-emerald-500 animate-spin" />
                        <span className="text-sm font-bold text-slate-500 uppercase tracking-widest">Accessing Drawing Database...</span>
                      </div>
                    ) : (
                      <div className="flex flex-col items-center opacity-30">
                         <ShieldAlert size={48} className="mb-4" />
                         <span className="text-sm font-bold uppercase tracking-widest">No Layers Found in Current Session</span>
                      </div>
                    )}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Floating Batch Action Bar */}
        <div className={`absolute bottom-6 left-1/2 -translate-x-1/2 flex items-center gap-6 p-4 bg-slate-900 border border-emerald-500/30 rounded-[2rem] shadow-2xl transition-all duration-500 z-30 ring-4 ring-emerald-500/5 ${selectedLayers.length > 0 ? 'translate-y-0 opacity-100' : 'translate-y-32 opacity-0'}`}>
          <div className="flex items-center gap-3 px-2 border-r border-slate-800">
            <div className="w-8 h-8 bg-emerald-500 rounded-full flex items-center justify-center text-slate-950 text-xs font-black">
              {selectedLayers.length}
            </div>
            <span className="text-[10px] font-black text-slate-300 uppercase tracking-widest">Selected</span>
          </div>
          
          <div className="flex gap-2">
            <button onClick={() => handleBulkAction('freeze')} className="p-3 bg-slate-950 border border-slate-800 text-slate-400 hover:text-sky-400 hover:border-sky-500/50 rounded-2xl transition-all flex items-center gap-2 text-[10px] font-bold uppercase">
              <Snowflake size={14} /> Freeze
            </button>
            <button onClick={() => handleBulkAction('lock')} className="p-3 bg-slate-950 border border-slate-800 text-slate-400 hover:text-amber-400 hover:border-amber-500/50 rounded-2xl transition-all flex items-center gap-2 text-[10px] font-bold uppercase">
              <Lock size={14} /> Lock
            </button>
            <button onClick={() => handleBulkAction('hide')} className="p-3 bg-slate-950 border border-slate-800 text-slate-400 hover:text-emerald-400 hover:border-emerald-500/50 rounded-2xl transition-all flex items-center gap-2 text-[10px] font-bold uppercase">
              <EyeOff size={14} /> Turn Off
            </button>
            <div className="w-[1px] h-10 bg-slate-800 mx-2" />
            <button onClick={() => handleBulkAction('delete')} className="p-3 bg-red-500/10 border border-red-500/20 text-red-500 hover:bg-red-500 hover:text-slate-950 rounded-2xl transition-all flex items-center gap-2 text-[10px] font-bold uppercase">
              <Trash2 size={14} /> Delete
            </button>
          </div>
          
          <button 
            onClick={() => setSelectedLayers([])}
            className="p-3 text-slate-500 hover:text-slate-200 transition-all"
          >
            <MoreVertical size={18} className="rotate-90" />
          </button>
        </div>
      </div>

      {/* Layer Stats Footer */}
      <div className="bg-slate-900/50 border border-slate-800/50 rounded-2xl p-4 flex items-center justify-between">
         <div className="flex items-center gap-8">
            <div className="flex flex-col">
              <span className="text-[9px] font-black text-slate-500 uppercase tracking-tighter">Total Layers</span>
              <span className="text-sm font-black text-slate-200 mono">{layers.length}</span>
            </div>
            <div className="flex flex-col">
              <span className="text-[9px] font-black text-slate-500 uppercase tracking-tighter">Frozen</span>
              <span className="text-sm font-black text-sky-400 mono">{layers.filter(l => l.isFrozen).length}</span>
            </div>
            <div className="flex flex-col">
              <span className="text-[9px] font-black text-slate-500 uppercase tracking-tighter">Locked</span>
              <span className="text-sm font-black text-amber-500 mono">{layers.filter(l => l.isLocked).length}</span>
            </div>
         </div>
         <div className="flex items-center gap-3">
            <span className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">Active State:</span>
            <div className="px-4 py-1.5 bg-emerald-500/10 border border-emerald-500/20 rounded-full text-[10px] font-black text-emerald-500 uppercase tracking-widest shadow-sm">
              Standard_Arch_2026
            </div>
         </div>
      </div>

    </div>
  );
};

export default LayerManager;
