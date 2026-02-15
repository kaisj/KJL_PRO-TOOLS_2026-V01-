
import React, { useState } from 'react';
import { Eye, EyeOff, Lock, Unlock, Zap, Printer, Palette, Save } from 'lucide-react';

const LayerManager: React.FC = () => {
  const [layers, setLayers] = useState([
    { name: '0', color: '#FFFFFF', linetype: 'Continuous', visible: true, locked: false, plottable: true },
    { name: 'GEX_AXE', color: '#FF0000', linetype: 'DASHED', visible: true, locked: true, plottable: true },
    { name: 'WALLS', color: '#00FF00', linetype: 'Continuous', visible: true, locked: false, plottable: true },
    { name: 'TEXTE', color: '#00FFFF', linetype: 'Continuous', visible: false, locked: false, plottable: false },
    { name: 'DEFPOINTS', color: '#FF00FF', linetype: 'Continuous', visible: true, locked: false, plottable: false },
  ]);

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-3xl shadow-xl flex flex-col h-full max-h-[70vh] overflow-hidden">
      <div className="p-6 border-b border-slate-800 flex items-center justify-between bg-slate-950/20">
        <div className="flex items-center gap-6">
          <h3 className="font-bold text-slate-100 uppercase text-xs tracking-widest">Drawing Layers</h3>
          <div className="h-6 w-[1px] bg-slate-800" />
          <div className="flex items-center gap-3">
             <button className="px-3 py-1 bg-emerald-500/10 text-emerald-500 border border-emerald-500/20 rounded-lg text-[10px] font-bold hover:bg-emerald-500/20 transition-all">ALL VISIBLE</button>
             <button className="px-3 py-1 bg-red-500/10 text-red-500 border border-red-500/20 rounded-lg text-[10px] font-bold hover:bg-red-500/20 transition-all">LOCK ALL</button>
          </div>
        </div>
        <button className="flex items-center gap-2 px-5 py-2.5 bg-emerald-500 text-slate-950 rounded-2xl text-xs font-bold hover:bg-emerald-400 transition-all shadow-lg shadow-emerald-500/10">
          <Save size={16} />
          SAVE STATE
        </button>
      </div>

      <div className="flex-1 overflow-auto">
        <table className="w-full text-left">
          <thead>
            <tr className="bg-slate-950/50 text-[10px] font-bold text-slate-500 uppercase tracking-wider sticky top-0">
              <th className="px-6 py-4">Name</th>
              <th className="px-6 py-4">Color</th>
              <th className="px-6 py-4">Linetype</th>
              <th className="px-6 py-4 text-center">Visibility</th>
              <th className="px-6 py-4 text-center">Lock</th>
              <th className="px-6 py-4 text-center">Plot</th>
              <th className="px-6 py-4 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/30">
            {layers.map((layer, i) => (
              <tr key={i} className="hover:bg-slate-800/30 group">
                <td className="px-6 py-4">
                  <div className="flex items-center gap-3">
                    <Zap size={14} className={layer.visible ? 'text-yellow-400 fill-yellow-400' : 'text-slate-600'} />
                    <span className="text-sm font-bold text-slate-200">{layer.name}</span>
                  </div>
                </td>
                <td className="px-6 py-4">
                  <div className="flex items-center gap-2">
                    <div className="w-4 h-4 rounded-sm shadow-inner" style={{ backgroundColor: layer.color }} />
                    <span className="text-[10px] text-slate-500 font-mono">{layer.color}</span>
                  </div>
                </td>
                <td className="px-6 py-4 text-xs font-medium text-slate-400">{layer.linetype}</td>
                <td className="px-6 py-4 text-center">
                  <button className={`p-2 rounded-lg transition-all ${layer.visible ? 'text-emerald-400 hover:bg-emerald-400/10' : 'text-slate-600 hover:bg-slate-600/10'}`}>
                    {layer.visible ? <Eye size={18} /> : <EyeOff size={18} />}
                  </button>
                </td>
                <td className="px-6 py-4 text-center">
                  <button className={`p-2 rounded-lg transition-all ${layer.locked ? 'text-amber-400 hover:bg-amber-400/10' : 'text-slate-600 hover:bg-slate-600/10'}`}>
                    {layer.locked ? <Lock size={18} /> : <Unlock size={18} />}
                  </button>
                </td>
                <td className="px-6 py-4 text-center">
                  <button className={`p-2 rounded-lg transition-all ${layer.plottable ? 'text-slate-300 hover:bg-slate-300/10' : 'text-slate-600 hover:bg-slate-600/10'}`}>
                    <Printer size={18} />
                  </button>
                </td>
                <td className="px-6 py-4 text-right">
                  <button className="text-[10px] font-bold text-emerald-500 opacity-0 group-hover:opacity-100 transition-all hover:underline">PROPERTIES</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export default LayerManager;
