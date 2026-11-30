
import React, { useEffect, useState } from 'react';
import { Terminal, SlidersHorizontal, GripVertical } from 'lucide-react';
import { CADHeartbeat, HeartbeatState } from '../bridge';

interface RightSidebarProps {
  onToggleLogs: () => void;
  onToggleConfig: () => void;
  logsActive: boolean;
  configActive: boolean;
}

const RightSidebar: React.FC<RightSidebarProps> = ({ onToggleLogs, onToggleConfig, logsActive, configActive }) => {
  const [heartbeat, setHeartbeat] = useState<HeartbeatState>(CADHeartbeat.getState());

  useEffect(() => CADHeartbeat.subscribe(setHeartbeat), []);

  const consoleStatus = heartbeat.connected
    ? { label: 'CONNECTÉ', dot: 'bg-emerald-500', text: 'text-emerald-500' }
    : heartbeat.status === 'reconnecting'
      ? { label: 'RECONNEXION', dot: 'bg-amber-500', text: 'text-amber-500' }
      : heartbeat.status === 'error'
        ? { label: 'ERREUR', dot: 'bg-red-500', text: 'text-red-500' }
        : { label: 'DÉCONNECTÉ', dot: 'bg-red-500', text: 'text-red-500' };

  return (
    <aside className="w-16 bg-white dark:bg-slate-950 border-l border-slate-200 dark:border-slate-900 flex flex-col items-center py-6 z-20">
      {/* Bouton Journal */}
      <button 
        onClick={onToggleLogs}
        className={`p-3 rounded-xl transition-all group mb-4 ${
          logsActive ? 'bg-emerald-500/10 text-emerald-500 dark:text-emerald-400 shadow-[0_0_15px_rgba(16,185,129,0.1)]' : 'text-slate-500 hover:text-slate-900 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-900'
        }`}
        title="Journal des opérations"
      >
        <Terminal size={20} className={logsActive ? 'animate-pulse' : ''} />
      </button>

      {/* Bouton Config */}
      <button 
        onClick={onToggleConfig}
        className={`p-3 rounded-xl transition-all group ${
          configActive ? 'bg-emerald-500/10 text-emerald-500 dark:text-emerald-400 shadow-[0_0_15px_rgba(16,185,129,0.1)]' : 'text-slate-500 hover:text-slate-900 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-900'
        }`}
        title="Paramètres rapides"
      >
        <SlidersHorizontal size={20} className={configActive ? 'animate-pulse' : ''} />
      </button>

      {/* Séparateur Central */}
      <div className="flex-1 w-[1px] bg-slate-200 dark:bg-slate-900 my-6 relative">
         <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 text-slate-400 dark:text-slate-800 rotate-90">
            <GripVertical size={14} />
         </div>
      </div>

      {/* État réel de la console (watchdog) */}
      <div className="mt-auto px-2 py-4 flex flex-col items-center gap-1 opacity-40 group hover:opacity-100 transition-opacity" title={heartbeat.error ?? undefined}>
        <div className={`w-1.5 h-1.5 rounded-full ${consoleStatus.dot}`} />
        <p className={`text-[9px] font-black tracking-[0.2em] ${consoleStatus.text} text-center whitespace-pre uppercase leading-tight`}>
          CONSOLE{"\n"}{consoleStatus.label}
        </p>
      </div>
    </aside>
  );
};

export default RightSidebar;
