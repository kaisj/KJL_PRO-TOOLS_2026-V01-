
import React, { useState } from 'react';
import { Sparkles, Activity, Eraser, Ruler, Layers2, Loader2, CheckCircle } from 'lucide-react';
import { CADService } from '../../bridge';

const AdvancedTools: React.FC = () => {
  const [isPurging, setIsPurging] = useState(false);
  const [purgeSuccess, setPurgeSuccess] = useState(false);

  const handlePurge = async () => {
    setIsPurging(true);
    const success = await CADService.runDeepPurge();
    if (success) {
      setPurgeSuccess(true);
      setTimeout(() => setPurgeSuccess(false), 3000);
    }
    setIsPurging(false);
  };

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
      <div className="space-y-6">
        <section className="bg-slate-900 border border-slate-800 rounded-3xl p-8 shadow-xl relative overflow-hidden group">
          <div className="absolute top-0 right-0 p-8 text-emerald-500/10">
            <Sparkles size={120} />
          </div>
          <div className="relative z-10">
            <div className="w-12 h-12 bg-emerald-500/10 rounded-2xl flex items-center justify-center text-emerald-500 mb-6">
              <Eraser size={24} />
            </div>
            <h3 className="text-xl font-bold text-white mb-2">Drawing Clean-Up</h3>
            <p className="text-sm text-slate-400 mb-8 max-w-xs">Run a comprehensive purge and audit to fix database errors and reduce file size.</p>
            <button 
              onClick={handlePurge}
              disabled={isPurging}
              className={`px-6 py-3 rounded-2xl text-xs font-black transition-all flex items-center gap-2 ${
                purgeSuccess ? 'bg-emerald-500 text-slate-950' : 'bg-emerald-500 hover:bg-emerald-400 text-slate-950 shadow-lg shadow-emerald-500/20'
              }`}
            >
              {isPurging ? <Loader2 className="animate-spin" size={16} /> : purgeSuccess ? <CheckCircle size={16} /> : null}
              {isPurging ? 'EXECUTING...' : purgeSuccess ? 'PURGE SUCCESSFUL' : 'EXECUTE DEEP PURGE'}
            </button>
          </div>
        </section>

        <section className="bg-slate-900 border border-slate-800 rounded-3xl p-8 shadow-xl">
           <div className="flex items-center gap-4 mb-8">
             <div className="w-10 h-10 bg-blue-500/10 rounded-xl flex items-center justify-center text-blue-500">
               <Layers2 size={20} />
             </div>
             <h3 className="text-lg font-bold text-white">XRef Link Scan</h3>
           </div>
           
           <div className="space-y-3">
             <div className="flex items-center justify-between p-4 bg-slate-950 border border-slate-800 rounded-2xl">
               <span className="text-xs font-bold text-slate-300">Foundation_Plan_R1.dwg</span>
               <span className="text-[10px] font-bold text-emerald-500">ATTACHED</span>
             </div>
             <div className="flex items-center justify-between p-4 bg-slate-950 border border-slate-800 rounded-2xl opacity-50">
               <span className="text-xs font-bold text-slate-300">HVAC_Layout.dwg</span>
               <span className="text-[10px] font-bold text-red-500">ORPHANED</span>
             </div>
           </div>
        </section>
      </div>

      <div className="space-y-6">
        <section className="bg-slate-900 border border-slate-800 rounded-3xl p-8 shadow-xl">
          <div className="flex items-center gap-4 mb-8">
            <div className="w-10 h-10 bg-amber-500/10 rounded-xl flex items-center justify-center text-amber-500">
              <Ruler size={20} />
            </div>
            <h3 className="text-lg font-bold text-white">Auto-Dimensioning</h3>
          </div>
          <div className="p-6 bg-slate-950 border border-slate-800 rounded-2xl mb-6">
            <p className="text-xs text-slate-400 italic">Select geometry in AutoCAD and the system will automatically generate annotative dimensions based on your active DimStyle.</p>
          </div>
          <button className="w-full bg-emerald-500 hover:bg-emerald-400 text-slate-950 py-4 rounded-2xl font-black text-xs transition-all uppercase">
            Start Intelligent Dimming
          </button>
        </section>

        <section className="bg-slate-900 border border-slate-800 rounded-3xl p-8 shadow-xl">
          <div className="flex items-center gap-4 mb-6">
            <div className="w-10 h-10 bg-emerald-500/10 rounded-xl flex items-center justify-center text-emerald-500">
              <Activity size={20} />
            </div>
            <h3 className="text-lg font-bold text-white">Drawing Statistics</h3>
          </div>
          <div className="grid grid-cols-2 gap-4">
             <div className="p-4 bg-slate-950 rounded-2xl border border-slate-800 text-center">
                <span className="text-[9px] font-bold text-slate-500 uppercase block mb-1">Entities</span>
                <span className="text-xl font-bold text-emerald-400 mono">14.2k</span>
             </div>
             <div className="p-4 bg-slate-950 rounded-2xl border border-slate-800 text-center">
                <span className="text-[9px] font-bold text-slate-500 uppercase block mb-1">Db Handles</span>
                <span className="text-xl font-bold text-emerald-400 mono">8.1k</span>
             </div>
          </div>
        </section>
      </div>
    </div>
  );
};

export default AdvancedTools;
