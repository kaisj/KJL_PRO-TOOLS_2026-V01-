import React, { useEffect, useState } from 'react';
import { Monitor, Database, Shield, Zap } from 'lucide-react';

const PREFS_KEY = 'kjl.localPreferences';

interface LocalPreferences {
  autoSave: boolean;
  darkPreview: boolean;
  notifications: boolean;
  safeMode: boolean;
}

const DEFAULT_PREFERENCES: LocalPreferences = {
  autoSave: false,
  darkPreview: false,
  notifications: false,
  safeMode: false,
};

function loadPreferences(): LocalPreferences {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return DEFAULT_PREFERENCES;
    const parsed = JSON.parse(raw);
    return {
      autoSave: typeof parsed.autoSave === 'boolean' ? parsed.autoSave : false,
      darkPreview: typeof parsed.darkPreview === 'boolean' ? parsed.darkPreview : false,
      notifications: typeof parsed.notifications === 'boolean' ? parsed.notifications : false,
      safeMode: typeof parsed.safeMode === 'boolean' ? parsed.safeMode : false,
    };
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

const Settings: React.FC = () => {
  const [prefs, setPrefs] = useState<LocalPreferences>(loadPreferences);

  useEffect(() => {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    } catch {
      // Stockage indisponible : les préférences restent valables pour la session.
    }
  }, [prefs]);

  const toggle = (key: keyof LocalPreferences) =>
    setPrefs(prev => ({ ...prev, [key]: !prev[key] }));

  return (
    <div className="max-w-4xl space-y-6">
      <section className="bg-slate-900 border border-slate-800 rounded-3xl p-8 shadow-xl">
        <h3 className="text-lg font-bold text-white mb-2 flex items-center gap-3">
          <Monitor size={20} className="text-emerald-500" />
          General Preferences
        </h3>
        <p className="text-[10px] text-slate-500 mb-6">
          Préférences locales du navigateur, non vérifiées par le backend.
        </p>

        <div className="space-y-6">
          <div className="flex items-center justify-between p-4 bg-slate-950 border border-slate-800 rounded-2xl">
             <div>
               <p className="text-sm font-bold text-slate-200">Auto-Save State</p>
               <p className="text-xs text-slate-500">Synchronize settings across drawing sessions</p>
             </div>
             <button
               type="button"
               role="switch"
               aria-checked={prefs.autoSave}
               aria-label="Auto-Save State"
               onClick={() => toggle('autoSave')}
               className={`w-12 h-6 rounded-full relative p-1 transition-colors focus:outline-none focus:ring-2 focus:ring-emerald-500/50 ${prefs.autoSave ? 'bg-emerald-500' : 'bg-slate-800'}`}
             >
                <div className={`absolute top-1 w-4 h-4 rounded-full shadow-md transition-all ${prefs.autoSave ? 'right-1 bg-slate-900' : 'left-1 bg-slate-400'}`} />
             </button>
          </div>

          <div className="flex items-center justify-between p-4 bg-slate-950 border border-slate-800 rounded-2xl">
             <div>
               <p className="text-sm font-bold text-slate-200">Dark Mode Visualization</p>
               <p className="text-xs text-slate-500">Enable high-contrast block previews</p>
             </div>
             <button
               type="button"
               role="switch"
               aria-checked={prefs.darkPreview}
               aria-label="Dark Mode Visualization"
               onClick={() => toggle('darkPreview')}
               className={`w-12 h-6 rounded-full relative p-1 transition-colors focus:outline-none focus:ring-2 focus:ring-emerald-500/50 ${prefs.darkPreview ? 'bg-emerald-500' : 'bg-slate-800'}`}
             >
                <div className={`absolute top-1 w-4 h-4 rounded-full shadow-md transition-all ${prefs.darkPreview ? 'right-1 bg-slate-900' : 'left-1 bg-slate-400'}`} />
             </button>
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
            <div className="text-[11px] font-mono p-3 bg-slate-950 rounded-xl text-slate-500 border border-slate-800">
              Aucune source déclarée par le backend
            </div>
            <p className="text-[10px] text-slate-500 leading-relaxed">
              Aucun endpoint de lecture ou d’ajout de dossiers n’est exposé par l’API : aucun chemin n’est affiché.
            </p>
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
               <span className="text-[10px] font-black px-2 py-1 bg-slate-950 text-slate-400 rounded uppercase border border-slate-800">— non mesuré</span>
             </div>
             <div className="flex justify-between items-center">
               <span className="text-xs font-medium text-slate-300">Thread workers</span>
               <span className="text-[10px] font-black px-2 py-1 bg-slate-950 text-slate-400 rounded border border-slate-800">— non mesuré</span>
             </div>
             <p className="text-[10px] text-slate-500 leading-relaxed">
               Aucune métrique de performance n’est fournie par le backend.
             </p>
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
              <p className="text-xs text-slate-500">Statut de licence : non vérifié (aucune API backend)</p>
            </div>
         </div>
         <span className="text-[10px] font-bold uppercase tracking-widest text-slate-600">
           Vérification indisponible
         </span>
      </div>
    </div>
  );
};

export default Settings;
