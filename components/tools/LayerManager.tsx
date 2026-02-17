import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { 
  Eye, EyeOff, Lock, Unlock, Zap, Printer, 
  Palette, Save, Search, RefreshCw, Snowflake, 
  Trash2, Plus, Filter, CheckSquare, Square,
  MoreVertical, ShieldAlert, Loader2, ListFilter,
  FileSpreadsheet, Download, Info, Type, Settings2,
  X, Check, HelpCircle, Library,
  ChevronUp, ChevronDown, ArrowUpDown
} from 'lucide-react';
import { CADService } from '../../bridge';
import { LayerData } from '../../types';

// Utility for colors
const hexToRgb = (hex: string) => {
  const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
  return result ? { r: parseInt(result[1], 16), g: parseInt(result[2], 16), b: parseInt(result[3], 16) } : { r: 255, g: 255, b: 255 };
};

const ACI_STANDARDS = [
  { id: 1, hex: '#FF0000' }, { id: 2, hex: '#FFFF00' }, { id: 3, hex: '#00FF00' },
  { id: 4, hex: '#00FFFF' }, { id: 5, hex: '#0000FF' }, { id: 6, hex: '#FF00FF' },
  { id: 7, hex: '#FFFFFF' }, { id: 8, hex: '#808080' }, { id: 9, hex: '#C0C0C0' },
];

const LayerManager: React.FC = () => {
  const [layers, setLayers] = useState<LayerData[]>([]);
  const [linetypes, setLinetypes] = useState<string[]>(['Continuous', 'Dashed', 'Hidden']);
  const [loading, setLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [sortConfig, setSortConfig] = useState<{ key: keyof LayerData; order: 'asc' | 'desc' | null }>({ key: 'name', order: 'asc' });
  const [form, setForm] = useState<LayerData>({
    name: '', color: '7', linetype: 'Continuous', lineweight: 'Default',
    description: '', isPlottable: true, isFrozen: false, isLocked: false, visible: true
  });

  const fetchLayers = async () => {
    setLoading(true);
    try { const data = await CADService.fetchLayers(); setLayers(data); }
    catch (e) { console.error(e); }
    finally { setLoading(false); }
  };

  useEffect(() => { fetchLayers(); }, []);

  const filteredAndSortedLayers = useMemo(() => {
    let result = layers.filter(l => l.name.toLowerCase().includes(searchQuery.toLowerCase()));
    if (sortConfig.order) {
      result.sort((a, b) => {
        const valA = a[sortConfig.key];
        const valB = b[sortConfig.key];
        if (typeof valA === 'string' && typeof valB === 'string') return sortConfig.order === 'asc' ? valA.localeCompare(valB) : valB.localeCompare(valA);
        return 0;
      });
    }
    return result;
  }, [layers, searchQuery, sortConfig]);

  const getColorDisplay = (color: string) => {
    if (color.startsWith('#')) return color;
    const std = ACI_STANDARDS.find(s => s.id.toString() === color);
    return std ? std.hex : '#888';
  };

  const inputClass = "w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl py-2.5 pl-10 pr-4 text-xs font-bold text-slate-800 dark:text-slate-200 outline-none focus:ring-1 focus:ring-emerald-500/50 transition-all";
  const labelClass = "text-[9px] font-black text-slate-400 dark:text-slate-500 uppercase px-1";

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 h-[calc(100vh-160px)] animate-in fade-in duration-500">
      <div className="lg:col-span-4 space-y-6 overflow-y-auto pr-2 custom-scrollbar">
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-[2rem] p-6 shadow-xl space-y-6">
          <div className="flex items-center gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
            <div className="w-8 h-8 bg-emerald-500/10 rounded-lg flex items-center justify-center text-emerald-600 dark:text-emerald-500">
              <Settings2 size={18} />
            </div>
            <h3 className="text-[10px] font-black text-slate-800 dark:text-slate-100 uppercase tracking-widest">Properties</h3>
          </div>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <label className={labelClass}>Layer Name</label>
              <div className="relative group">
                <Type size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 group-focus-within:text-emerald-500" />
                <input type="text" value={form.name} onChange={(e) => setForm({...form, name: e.target.value})} className={inputClass} placeholder="NewLayer..." />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className={labelClass}>Color</label>
                <div className="relative group">
                   <div className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 rounded-sm border border-slate-200" style={{ backgroundColor: getColorDisplay(form.color) }} />
                   <input type="text" value={form.color} readOnly className={inputClass} />
                </div>
              </div>
              <div className="space-y-1.5">
                <label className={labelClass}>Linetype</label>
                <select value={form.linetype} onChange={(e) => setForm({...form, linetype: e.target.value})} className={inputClass}>
                   <option value="Continuous">Continuous</option>
                   <option value="Dashed">Dashed</option>
                </select>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2 bg-slate-50 dark:bg-slate-950/50 p-3 rounded-2xl border border-slate-100 dark:border-slate-800">
               {[ { key: 'isPlottable', label: 'PLOT', icon: <Printer size={12} /> }, { key: 'isFrozen', label: 'FREEZE', icon: <Snowflake size={12} /> }, { key: 'isLocked', label: 'LOCK', icon: <Lock size={12} /> }, ].map((toggle) => (
                 <button key={toggle.key} onClick={() => setForm({...form, [toggle.key]: !form[toggle.key as keyof LayerData]})} className={`flex flex-col items-center justify-center gap-1.5 py-3 rounded-xl border transition-all ${form[toggle.key as keyof LayerData] ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-600 dark:text-emerald-400' : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-400 dark:text-slate-600'}`}>{toggle.icon}<span className="text-[8px] font-black tracking-widest">{toggle.label}</span></button>
               ))}
            </div>
            <button className="w-full py-4 bg-emerald-500 hover:bg-emerald-600 dark:hover:bg-emerald-400 text-white dark:text-slate-950 rounded-2xl font-black text-xs uppercase tracking-[0.2em] shadow-xl transition-all">
              ADD / UPDATE
            </button>
          </div>
        </section>

        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-[2rem] p-6 shadow-xl space-y-3">
           <button onClick={fetchLayers} className="w-full py-3 bg-slate-100 dark:bg-slate-800 hover:bg-emerald-50 text-slate-600 dark:text-slate-300 rounded-xl border border-slate-200 dark:border-slate-700 transition-all flex items-center justify-center gap-2 text-[10px] font-bold uppercase">
             <RefreshCw size={14} /> SCAN CAD
           </button>
           <button className="w-full py-3 bg-slate-100 dark:bg-slate-800 hover:bg-blue-50 text-slate-600 dark:text-slate-300 rounded-xl border border-slate-200 dark:border-slate-700 transition-all flex items-center justify-center gap-2 text-[10px] font-bold uppercase">
             <Download size={14} /> APPLY CAD
           </button>
        </section>
      </div>

      <div className="lg:col-span-8 flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-[2.5rem] shadow-2xl overflow-hidden">
        <div className="p-6 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-slate-50/50 dark:bg-slate-950/20 sticky top-0 z-20">
          <h3 className="text-sm font-black text-slate-800 dark:text-slate-100 uppercase tracking-widest">Layers Inventory</h3>
          <div className="relative group w-48">
             <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
             <input type="text" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} placeholder="Filter..." className="w-full bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl py-1.5 pl-9 pr-4 text-[11px] font-bold text-slate-800 dark:text-slate-200 outline-none" />
          </div>
        </div>
        <div className="flex-1 overflow-auto custom-scrollbar">
          <table className="w-full text-left">
            <thead className="bg-slate-50 dark:bg-slate-950/50 text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">
              <tr>
                <th className="px-6 py-4 border-b border-slate-100 dark:border-slate-800">Name</th>
                <th className="px-6 py-4 border-b border-slate-100 dark:border-slate-800">Color</th>
                <th className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 text-center">Status</th>
                <th className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 text-right">Linetype</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-50 dark:divide-slate-800/30">
              {filteredAndSortedLayers.map((layer) => (
                <tr key={layer.name} onClick={() => setForm(layer)} className="group transition-all hover:bg-emerald-500/[0.03] cursor-pointer">
                  <td className="px-6 py-4 flex items-center gap-3"><span className="text-sm font-black text-slate-800 dark:text-slate-100">{layer.name}</span></td>
                  <td className="px-6 py-4"><div className="w-6 h-3 rounded-sm shadow-inner" style={{ backgroundColor: getColorDisplay(layer.color) }} /></td>
                  <td className="px-6 py-4 text-center">{layer.isFrozen && <Snowflake size={14} className="text-blue-500 mx-auto" />}</td>
                  <td className="px-6 py-4 text-right text-[10px] font-bold text-slate-400 dark:text-slate-600 uppercase tracking-tighter">{layer.linetype}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

export default LayerManager;