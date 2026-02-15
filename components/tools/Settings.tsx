
import React from 'react';
import { Monitor, Smartphone, Database, Shield, Zap } from 'lucide-react';

const Settings: React.FC = () => {
  return (
    <div className="max-w-4xl space-y-6">
      <section className="bg-slate-900 border border-slate-800 rounded-3xl p-8 shadow-xl">
        <h3 className="text-lg font-bold text-white mb-8 flex items-center gap-3">
          <Monitor size={20} className="text-emerald-500" />
          General Preferences
        </h3>
        
        <div className="space-y-6">
          <div className="flex items-center justify-between p-4 bg-slate-950 border border-slate-800 rounded-2xl">
             <div>
               <p className="text-sm font-bold text-slate-200">Auto-Save State</p>
               <p className="text-xs text-slate-500">Synchronize settings across drawing sessions</p>
             </div>
             <div className="w-12 h-6 bg-emerald-500 rounded-full relative p-1 cursor-pointer">
                <div className="absolute right-1 top-1 w-4 h-4 bg-slate-900 rounded-full shadow-md" />
             </div>
          </div>

          <div className="flex items-center justify-between p-4 bg-slate-950 border border-slate-800 rounded-2xl">
             <div>
               <p className="text-sm font-bold text-slate-200">Dark Mode Visualization</p>
               <p className="text-xs text-slate-500">Enable high-contrast block previews</p>
             </div>
             <div className="w-12 h-6 bg-slate-800 rounded-full relative p-1 cursor-pointer">
                <div className="absolute left-1 top-1 w-4 h-4 bg-slate-400 rounded-full" />
             </div>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <section className="bg-slate-900 border border-slate-800 rounded-3xl p-6 shadow-xl">
          <h4 className="text-xs font-bold text-slate-400 uppercase tracking-widest mb-6 flex items-center gap-2">
            <Database size={16} />
            Data Sources
          </h4>
          <div className="space-y-2">
            <div className="text-[11px] font-mono p-3 bg-slate-950 rounded-xl text-slate-400 border border-slate-800 truncate">_Biblio/Architecture/DWG/</div>
            <div className="text-[11px] font-mono p-3 bg-slate-950 rounded-xl text-slate-400 border border-slate-800 truncate">I:/KJL_GCX25/ACAD/</div>
            <button className="w-full py-2.5 text-[10px] font-bold text-emerald-500 bg-emerald-500/5 rounded-xl border border-emerald-500/10 hover:bg-emerald-500/10 transition-all">+ ADD FOLDER</button>
          </div>
        </section>

        <section className="bg-slate-900 border border-slate-800 rounded-3xl p-6 shadow-xl">
          <h4 className="text-xs font-bold text-slate-400 uppercase tracking-widest mb-6 flex items-center gap-2">
            <Zap size={16} />
            Performance
          </h4>
          <div className="space-y-4">
             <div className="flex justify-between items-center">
               <span className="text-xs font-medium text-slate-300">Scan intensity</span>
               <span className="text-[10px] font-black px-2 py-1 bg-emerald-500 text-slate-950 rounded uppercase">Optimized</span>
             </div>
             <div className="flex justify-between items-center">
               <span className="text-xs font-medium text-slate-300">Thread workers</span>
               <span className="text-[10px] font-black px-2 py-1 bg-slate-950 text-emerald-400 rounded border border-emerald-500/30">04</span>
             </div>
          </div>
        </section>
      </div>

      <div className="bg-emerald-500/5 border border-emerald-500/10 rounded-3xl p-6 flex items-center justify-between">
         <div className="flex items-center gap-4">
            <div className="w-12 h-12 bg-emerald-500/10 rounded-2xl flex items-center justify-center text-emerald-500">
               <Shield size={24} />
            </div>
            <div>
              <p className="text-sm font-bold text-slate-200">System Integrity</p>
              <p className="text-xs text-slate-500">Pro license active until 2027</p>
            </div>
         </div>
         <button className="bg-slate-900 text-slate-300 px-6 py-2.5 rounded-xl text-[10px] font-bold hover:text-white transition-all uppercase tracking-widest border border-slate-800">
           Check Updates
         </button>
      </div>
    </div>
  );
};

export default Settings;
