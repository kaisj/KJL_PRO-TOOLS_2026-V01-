import React, { useEffect, useState } from 'react';
import { NAV_ITEMS } from '../constants';
import { ToolType } from '../types';
import { LayoutGrid } from 'lucide-react';
import { CADHeartbeat, HeartbeatState } from '../bridge';

interface SidebarProps {
  activeTool: ToolType;
  onNavigate: (tool: ToolType) => void;
}

const Sidebar: React.FC<SidebarProps> = ({ activeTool, onNavigate }) => {
  const [heartbeat, setHeartbeat] = useState<HeartbeatState>(CADHeartbeat.getState());

  useEffect(() => CADHeartbeat.subscribe(setHeartbeat), []);

  const status = heartbeat.connected
    ? { label: 'CONNECTÉ', dot: 'bg-emerald-500', text: 'text-emerald-600 dark:text-emerald-400', pulse: false }
    : heartbeat.status === 'reconnecting'
      ? { label: 'RECONNEXION', dot: 'bg-amber-500', text: 'text-amber-600 dark:text-amber-400', pulse: true }
      : heartbeat.status === 'error'
        ? { label: 'ERREUR', dot: 'bg-red-500', text: 'text-red-500', pulse: false }
        : { label: 'DÉCONNECTÉ', dot: 'bg-red-500', text: 'text-red-500', pulse: false };

  return (
    <aside className="w-20 md:w-64 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 flex flex-col transition-all duration-300">
      <div className="p-6 flex items-center gap-3">
        <div className="w-10 h-10 bg-emerald-500 rounded-xl flex items-center justify-center text-white dark:text-slate-900 shadow-lg shadow-emerald-500/20">
          <span className="text-xl font-bold">K</span>
        </div>
        <div className="hidden md:block">
          <h1 className="text-sm font-bold text-slate-900 dark:text-slate-100 tracking-tight">PROCAD TOOLS</h1>
          <p className="text-[10px] text-slate-500 font-medium">VERSION 2026 V01</p>
        </div>
      </div>

      <nav className="flex-1 px-4 py-4 space-y-1 overflow-y-auto">
        {NAV_ITEMS.map((item) => (
          <button
            key={item.id}
            onClick={() => onNavigate(item.id)}
            className={`w-full flex items-center gap-3 p-3 rounded-xl transition-all group relative ${
              activeTool === item.id 
              ? 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-600 dark:text-emerald-400' 
              : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <span className={activeTool === item.id ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400 dark:text-slate-500 group-hover:text-slate-700 dark:group-hover:text-slate-300'}>
              {item.icon}
            </span>
            <div className="hidden md:block text-left">
              <p className="text-xs font-semibold">{item.label}</p>
            </div>
            
            {activeTool === item.id && (
              <div className="absolute left-0 top-1/2 -translate-y-1/2 w-1 h-6 bg-emerald-500 rounded-r-full shadow-[0_0_10px_emerald]" />
            )}
          </button>
        ))}
      </nav>

      <div className="p-4 border-t border-slate-200 dark:border-slate-800 space-y-4 bg-slate-50/50 dark:bg-slate-900/50">
        <div className="hidden md:block p-4 bg-white dark:bg-slate-950/50 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm">
          <p className="text-[10px] uppercase font-bold text-slate-400 dark:text-slate-500 mb-2 tracking-widest">Workspace Status</p>
          <div className="flex items-center gap-2">
            <div className={`w-2 h-2 rounded-full ${status.dot} ${status.pulse ? 'animate-pulse' : ''}`} />
            <span className={`text-[11px] font-black uppercase ${status.text}`}>{status.label}</span>
          </div>
          {!heartbeat.connected && (
            <p className="mt-2 text-[10px] leading-snug text-slate-500 dark:text-slate-400 break-words" title={heartbeat.error ?? undefined}>
              {heartbeat.error || 'Aucune information du watchdog.'}
            </p>
          )}
        </div>

        <button 
          onClick={() => onNavigate('dashboard')}
          className={`w-full flex items-center justify-center gap-3 p-4 rounded-2xl border transition-all group shadow-md active:scale-95 ${
            activeTool === 'dashboard'
            ? 'bg-emerald-500 text-white dark:text-slate-950 border-emerald-400'
            : 'bg-white dark:bg-slate-800 hover:bg-emerald-50 dark:hover:bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-slate-200 dark:border-slate-700 hover:border-emerald-400'
          }`}
        >
          <LayoutGrid size={18} className="group-hover:rotate-90 transition-transform duration-500" />
          <span className="hidden md:block text-[11px] font-black uppercase tracking-widest">Menu Principal</span>
        </button>
      </div>
    </aside>
  );
};

export default Sidebar;