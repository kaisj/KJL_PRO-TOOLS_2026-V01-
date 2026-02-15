
import React from 'react';
/* Added Box to the imports from lucide-react */
import { Package, Download, Edit3, Trash2, FolderSync, Box } from 'lucide-react';

const BlockManager: React.FC = () => {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-4 gap-6 h-full">
      <div className="lg:col-span-1 space-y-6">
        <section className="bg-slate-900 border border-slate-800 rounded-3xl p-6 shadow-lg">
          <h4 className="text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-6">WBlock Export</h4>
          <div className="space-y-4">
            <div>
              <label className="text-[10px] font-bold text-slate-500 block mb-2 uppercase">Destination Path</label>
              <div className="flex gap-2">
                <input type="text" defaultValue="C:/Projects/Blocks/" className="flex-1 bg-slate-950 border border-slate-800 rounded-xl px-4 py-2 text-xs font-mono text-slate-300 outline-none" />
                <button className="p-2 bg-slate-800 rounded-xl hover:bg-slate-700 transition-all"><FolderSync size={16} /></button>
              </div>
            </div>
            
            <div className="p-4 bg-emerald-500/5 border border-emerald-500/10 rounded-2xl">
              <p className="text-[10px] font-bold text-emerald-500 uppercase mb-2">Options</p>
              <div className="space-y-2">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" className="w-3 h-3 rounded" />
                  <span className="text-[11px] text-slate-300 font-medium">Include XRefs</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" className="w-3 h-3 rounded" defaultChecked />
                  <span className="text-[11px] text-slate-300 font-medium">Purge definitions</span>
                </label>
              </div>
            </div>

            <button className="w-full bg-emerald-500 text-slate-950 py-3 rounded-2xl font-bold text-xs hover:bg-emerald-400 transition-all flex items-center justify-center gap-2">
              <Download size={16} />
              EXPORT SELECTED
            </button>
          </div>
        </section>
      </div>

      <div className="lg:col-span-3 bg-slate-900 border border-slate-800 rounded-3xl shadow-xl flex flex-col overflow-hidden">
        <div className="p-6 border-b border-slate-800 flex items-center justify-between">
           <div className="flex items-center gap-3">
             <Package size={20} className="text-emerald-400" />
             <span className="text-sm font-bold text-slate-200">BLOCK DEFINITIONS</span>
           </div>
           <div className="flex items-center gap-2">
             <button className="px-4 py-1.5 text-[10px] font-bold rounded-lg border border-red-500/50 text-red-500 hover:bg-red-500/10 transition-all">PURGE UNUSED</button>
           </div>
        </div>

        <div className="flex-1 overflow-auto p-4">
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {[1,2,3,4,5,6].map(i => (
              <div key={i} className="bg-slate-950 border border-slate-800 rounded-2xl p-4 group hover:border-emerald-500/50 transition-all">
                <div className="flex items-start justify-between mb-4">
                  <div className="w-12 h-12 bg-slate-900 rounded-xl border border-slate-800 flex items-center justify-center text-slate-600 group-hover:text-emerald-400 transition-all">
                    <Box size={24} />
                  </div>
                  <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-all">
                    <button className="p-1.5 text-slate-400 hover:text-emerald-400"><Edit3 size={14} /></button>
                    <button className="p-1.5 text-slate-400 hover:text-red-400"><Trash2 size={14} /></button>
                  </div>
                </div>
                <div>
                  <h5 className="text-sm font-bold text-slate-200 mb-1">Block_Def_{i}</h5>
                  <p className="text-[10px] text-slate-500 font-mono">ID: {Math.random().toString(36).substring(7)}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

export default BlockManager;
