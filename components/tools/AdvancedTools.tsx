import React, { useState } from 'react';
import { Sparkles, Activity, Eraser, Ruler, Layers2, Loader2, CheckCircle, RefreshCw } from 'lucide-react';
import { CADService } from '../../bridge';
import { useToast } from '../ToastContext';

interface DrawingStats {
  drawing: string;
  entities: number;
  blocks: number;
  xrefs: Array<{ name: string; path: string }>;
}

const AdvancedTools: React.FC = () => {
  const { addToast } = useToast();
  const [isPurging, setIsPurging] = useState(false);
  const [purgeSuccess, setPurgeSuccess] = useState(false);
  const [stats, setStats] = useState<DrawingStats | null>(null);
  const [statsError, setStatsError] = useState('');
  const [isLoadingStats, setIsLoadingStats] = useState(false);

  const handleScanStats = async () => {
    setIsLoadingStats(true);
    setStatsError('');
    setStats(null);
    try {
      const data: any = await CADService.getDrawingStats();
      if (data?.error) {
        setStatsError(String(data.error));
        return;
      }
      setStats({
        drawing: typeof data?.drawing === 'string' ? data.drawing : '',
        entities: typeof data?.entities === 'number' ? data.entities : 0,
        blocks: typeof data?.blocks === 'number' ? data.blocks : 0,
        xrefs: Array.isArray(data?.xrefs) ? data.xrefs : []
      });
    } catch (err: any) {
      setStatsError(err?.message || String(err));
    } finally {
      setIsLoadingStats(false);
    }
  };

  const handlePurge = async () => {
    setIsPurging(true);
    setPurgeSuccess(false);
    try {
      const result = await CADService.runDeepPurge();
      if (result?.success === true) {
        setPurgeSuccess(true);
        setTimeout(() => setPurgeSuccess(false), 3000);
      } else {
        addToast(`Purge impossible : ${result?.error || 'réponse inattendue'}`, "error");
      }
    } catch (err: any) {
      addToast(`Purge impossible : ${err?.message || String(err)}`, "error");
    } finally {
      setIsPurging(false);
    }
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
            {statsError ? (
              <div className="text-[10px] font-bold text-rose-600 break-words">Lecture impossible : {statsError}</div>
            ) : stats?.xrefs?.length ? (
              stats.xrefs.map((xref) => (
                <div key={xref.name} className="flex items-center justify-between p-4 bg-slate-50 dark:bg-slate-950 border border-slate-100 dark:border-slate-800 rounded-2xl gap-3">
                  <div className="min-w-0">
                    <span className="text-xs font-bold text-slate-700 dark:text-slate-300 block truncate">{xref.name}</span>
                    {xref.path && <span className="text-[9px] font-mono text-slate-400 block truncate">{xref.path}</span>}
                  </div>
                  <span className="text-[10px] font-black text-emerald-600 dark:text-emerald-500 uppercase shrink-0">LOADED</span>
                </div>
              ))
            ) : (
              <div className="text-[10px] font-bold text-slate-400">
                {stats ? 'Aucune référence externe dans le dessin actif.' : 'Cliquez sur « Scanner » pour lire le dessin actif.'}
              </div>
            )}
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
          <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">Génération des cotes annotatives à partir d'une polyligne réellement sélectionnée dans AutoCAD.</p>
          <p className="text-[10px] font-bold text-slate-500 dark:text-slate-400">Utilisez l'outil « Polylignes » pour sélectionner la géométrie et insérer les cotes dans le dessin actif.</p>
        </section>

        <section className={sectionClass}>
          <div className="flex items-center gap-4 mb-6">
            <div className="w-10 h-10 bg-emerald-500/10 rounded-xl flex items-center justify-center text-emerald-600 dark:text-emerald-500">
              <Activity size={20} />
            </div>
            <h3 className="text-lg font-bold text-slate-900 dark:text-white">Drawing Statistics</h3>
            <button
              onClick={handleScanStats}
              disabled={isLoadingStats}
              className="ml-auto px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-[10px] font-bold uppercase text-slate-600 dark:text-slate-300 hover:border-emerald-500 disabled:opacity-50 flex items-center gap-2"
            >
              <RefreshCw size={13} className={isLoadingStats ? 'animate-spin' : ''} />
              {isLoadingStats ? 'Scan...' : 'Scanner'}
            </button>
          </div>
          {statsError && <div className="mb-4 text-[10px] font-bold text-rose-600 break-words">{statsError}</div>}
          {!stats && !statsError && <div className="mb-4 text-[10px] text-slate-400">Aucune lecture lancée. Utilisez le bouton Scanner.</div>}
          <div className="grid grid-cols-2 gap-4">
            <div className="p-4 bg-slate-50 dark:bg-slate-950 rounded-2xl border border-slate-100 dark:border-slate-800 text-center">
              <span className="text-[9px] font-bold text-slate-400 dark:text-slate-500 uppercase block mb-1">Entities</span>
              <span className="text-xl font-black text-emerald-600 dark:text-emerald-400 mono">{stats?.entities ?? '—'}</span>
            </div>
            <div className="p-4 bg-slate-50 dark:bg-slate-950 rounded-2xl border border-slate-100 dark:border-slate-800 text-center">
              <span className="text-[9px] font-bold text-slate-400 dark:text-slate-500 uppercase block mb-1">Block definitions</span>
              <span className="text-xl font-black text-emerald-600 dark:text-emerald-400 mono">{stats?.blocks ?? '—'}</span>
            </div>
          </div>
          {stats?.drawing && <div className="mt-4 text-[9px] font-mono text-slate-400 truncate">Dessin : {stats.drawing}</div>}
        </section>
      </div>
    </div>
  );
};

export default AdvancedTools;
