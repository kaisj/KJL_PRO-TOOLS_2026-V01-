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

  const sectionClass = "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-8 shadow-xl relative overflow-hidden transition-all";

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
      <div className="space-y-6">
        <section className={sectionClass}>
          <div className="absolute top-0 right-0 p-8 text-emerald-500/10">
            <Sparkles size={120} />
          </div>
          <div className="relative z-10">
            <div className="w-12 h-12 bg-emerald-500/10 rounded-2xl flex items-center justify-center text-emerald-600 dark:text-emerald-500 mb-6">
              <Eraser size={24} />
            </div>
            <h3 className="text-xl font-bold text-slate-900 dark:text-white mb-2">Drawing Clean-Up</h3>
            <p className="text-sm text-slate-500 dark:text-slate-400 mb-8 max-w-xs">Audit de base de données et réduction de taille de fichier intelligente.</p>
            <button 
              onClick={handlePurge}
              disabled={isPurging}
              className={`px-6 py-3 rounded-2xl text-xs font-black transition-all flex items-center gap-2 ${
                purgeSuccess ? 'bg-emerald-500 text-white dark:text-slate-950' : 'bg-emerald-500 hover:bg-emerald-600 dark:hover:bg-emerald-400 text-white dark:text-slate-950 shadow-lg shadow-emerald-500/20'
              }`}
            >
              {isPurging ? <Loader2 className="animate-spin" size={16} /> : purgeSuccess ? <CheckCircle size={16} /> : null}
              {isPurging ? 'EXECUTING...' : purgeSuccess ? 'SUCCESS' : 'EXECUTE PURGE'}
            </button>
          </div>
        </section>

        <section className={sectionClass}>
           <div className="flex items-center gap-4 mb-8">
             <div className="w-10 h-10 bg-blue-500/10 rounded-xl flex items-center justify-center text-blue-600 dark:text-blue-500">
               <Layers2 size={20} />
             </div>
             <h3 className="text-lg font-bold text-slate-900 dark:text-white">XRef Status</h3>
           </div>
           <div className="space-y-3">
             <div className="flex items-center justify-between p-4 bg-slate-50 dark:bg-slate-950 border border-slate-100 dark:border-slate-800 rounded-2xl">
               <span className="text-xs font-bold text-slate-700 dark:text-slate-300">Foundation_Plan_R1.dwg</span>
               <span className="text-[10px] font-black text-emerald-600 dark:text-emerald-500 uppercase">LOADED</span>
             </div>
           </div>
        </section>
      </div>

      <div className="space-y-6">
        <section className={sectionClass}>
          <div className="flex items-center gap-4 mb-8">
            <div className="w-10 h-10 bg-amber-500/10 rounded-xl flex items-center justify-center text-amber-600 dark:text-amber-500">
              <Ruler size={20} />
            </div>
            <h3 className="text-lg font-bold text-slate-900 dark:text-white">Auto-Dimension</h3>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mb-6">Génération automatique des cotes annotatives selon la polyligne active.</p>
          <button className="w-full bg-emerald-500 hover:bg-emerald-600 dark:hover:bg-emerald-400 text-white dark:text-slate-950 py-4 rounded-2xl font-black text-xs transition-all uppercase tracking-widest">
            LAUNCH AI DIMMING
          </button>
        </section>

        <section className={sectionClass}>
          <div className="flex items-center gap-4 mb-6">
            <div className="w-10 h-10 bg-emerald-500/10 rounded-xl flex items-center justify-center text-emerald-600 dark:text-emerald-500">
              <Activity size={20} />
            </div>
            <h3 className="text-lg font-bold text-slate-900 dark:text-white">Drawing Statistics</h3>
          </div>
          <div className="grid grid-cols-2 gap-4">
             <div className="p-4 bg-slate-50 dark:bg-slate-950 rounded-2xl border border-slate-100 dark:border-slate-800 text-center">
                <span className="text-[9px] font-bold text-slate-400 dark:text-slate-500 uppercase block mb-1">Entities</span>
                <span className="text-xl font-black text-emerald-600 dark:text-emerald-400 mono">14.2k</span>
             </div>
             <div className="p-4 bg-slate-50 dark:bg-slate-950 rounded-2xl border border-slate-100 dark:border-slate-800 text-center">
                <span className="text-[9px] font-bold text-slate-400 dark:text-slate-500 uppercase block mb-1">Db Handles</span>
                <span className="text-xl font-black text-emerald-600 dark:text-emerald-400 mono">8.1k</span>
             </div>
          </div>
        </section>
      </div>
    </div>
  );
};

export default AdvancedTools;