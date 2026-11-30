import React, { useEffect, useState } from 'react';
import { X, SlidersHorizontal, Moon, Sun, Bell, Shield, Database } from 'lucide-react';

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

interface QuickSettingsDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  isDarkMode: boolean;
  toggleTheme: () => void;
}

const QuickSettingsDrawer: React.FC<QuickSettingsDrawerProps> = ({ isOpen, onClose, isDarkMode, toggleTheme }) => {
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

  if (!isOpen) return null;

  return (
    <div className="absolute right-16 top-0 bottom-0 w-80 bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 shadow-2xl z-30 animate-in slide-in-from-right duration-300 flex flex-col">
      <div className="p-5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50 dark:bg-slate-950/40">
        <div className="flex items-center gap-2">
          <SlidersHorizontal size={16} className="text-emerald-500" />
          <h3 className="text-xs font-black text-slate-900 dark:text-white uppercase tracking-widest">Paramètres Rapides</h3>
        </div>
        <button onClick={onClose} className="p-2 text-slate-500 hover:text-slate-900 dark:hover:text-white transition-colors">
          <X size={18} />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-6 space-y-6 custom-scrollbar">
        {/* Apparence */}
        <div className="space-y-3">
          <h4 className="text-[10px] font-black text-slate-500 uppercase tracking-widest">Apparence</h4>
          <div className="bg-slate-50 dark:bg-slate-950/50 border border-slate-200 dark:border-slate-800/50 rounded-2xl p-2 flex gap-2">
            <button 
              onClick={() => !isDarkMode && toggleTheme()}
              className={`flex-1 flex items-center justify-center gap-2 py-2 rounded-xl text-xs font-bold transition-all ${!isDarkMode ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-md' : 'text-slate-500 hover:text-slate-700 dark:hover:text-slate-300'}`}
            >
              <Sun size={14} /> Clair
            </button>
            <button 
              onClick={() => isDarkMode && toggleTheme()}
              className={`flex-1 flex items-center justify-center gap-2 py-2 rounded-xl text-xs font-bold transition-all ${isDarkMode ? 'bg-slate-800 text-white shadow-md' : 'text-slate-500 hover:text-slate-700 dark:hover:text-slate-300'}`}
            >
              <Moon size={14} /> Sombre
            </button>
          </div>
        </div>

        {/* Système */}
        <div className="space-y-3">
          <h4 className="text-[10px] font-black text-slate-500 uppercase tracking-widest">Système</h4>
          <p className="text-[10px] text-slate-400 dark:text-slate-500">
            Préférences locales du navigateur, non synchronisées avec le backend.
          </p>
          
          <div className="space-y-2">
            <div className="flex items-center justify-between p-3 bg-slate-50 dark:bg-slate-950/50 border border-slate-200 dark:border-slate-800/50 rounded-xl">
              <div className="flex items-center gap-3">
                <Bell size={16} className="text-slate-400" />
                <span className="text-xs font-bold text-slate-700 dark:text-slate-300">Notifications</span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={prefs.notifications}
                aria-label="Notifications"
                onClick={() => toggle('notifications')}
                className={`w-8 h-4 rounded-full relative transition-colors focus:outline-none focus:ring-2 focus:ring-emerald-500/50 ${prefs.notifications ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-700'}`}
              >
                <div className={`absolute top-0.5 w-3 h-3 rounded-full shadow-sm transition-all ${prefs.notifications ? 'right-1 bg-white' : 'left-1 bg-white dark:bg-slate-400'}`}></div>
              </button>
            </div>

            <div className="flex items-center justify-between p-3 bg-slate-50 dark:bg-slate-950/50 border border-slate-200 dark:border-slate-800/50 rounded-xl">
              <div className="flex items-center gap-3">
                <Database size={16} className="text-slate-400" />
                <span className="text-xs font-bold text-slate-700 dark:text-slate-300">Auto-Save</span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={prefs.autoSave}
                aria-label="Auto-Save"
                onClick={() => toggle('autoSave')}
                className={`w-8 h-4 rounded-full relative transition-colors focus:outline-none focus:ring-2 focus:ring-emerald-500/50 ${prefs.autoSave ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-700'}`}
              >
                <div className={`absolute top-0.5 w-3 h-3 rounded-full shadow-sm transition-all ${prefs.autoSave ? 'right-1 bg-white' : 'left-1 bg-white dark:bg-slate-400'}`}></div>
              </button>
            </div>

            <div className="flex items-center justify-between p-3 bg-slate-50 dark:bg-slate-950/50 border border-slate-200 dark:border-slate-800/50 rounded-xl">
              <div className="flex items-center gap-3">
                <Shield size={16} className="text-slate-400" />
                <span className="text-xs font-bold text-slate-700 dark:text-slate-300">Mode Sécurisé</span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={prefs.safeMode}
                aria-label="Mode Sécurisé"
                onClick={() => toggle('safeMode')}
                className={`w-8 h-4 rounded-full relative transition-colors focus:outline-none focus:ring-2 focus:ring-emerald-500/50 ${prefs.safeMode ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-700'}`}
              >
                <div className={`absolute top-0.5 w-3 h-3 rounded-full shadow-sm transition-all ${prefs.safeMode ? 'right-1 bg-white' : 'left-1 bg-white dark:bg-slate-400'}`}></div>
              </button>
            </div>
          </div>
        </div>
        
        {/* Performance */}
        <div className="space-y-3">
          <h4 className="text-[10px] font-black text-slate-500 uppercase tracking-widest">Performance</h4>
          <div className="p-4 bg-slate-50 dark:bg-slate-950/50 border border-slate-200 dark:border-slate-800/50 rounded-xl space-y-3">
            <div>
              <div className="flex justify-between text-[10px] font-bold mb-1.5">
                <span className="text-slate-500 dark:text-slate-400">Utilisation Mémoire</span>
                <span className="text-slate-500 dark:text-slate-400">—</span>
              </div>
            </div>
            <div>
              <div className="flex justify-between text-[10px] font-bold mb-1.5">
                <span className="text-slate-500 dark:text-slate-400">Charge CPU</span>
                <span className="text-slate-500 dark:text-slate-400">—</span>
              </div>
            </div>
            <p className="text-[10px] text-slate-400 dark:text-slate-500">
              Métriques non mesurées : aucune sonde backend.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};

export default QuickSettingsDrawer;
