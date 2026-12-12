import React, { useEffect, useState } from 'react';
import { NAV_ITEMS } from '../constants';
import { ToolType } from '../types';
import { ChevronLeft, ChevronRight, LayoutGrid } from 'lucide-react';
import { CADHeartbeat, HeartbeatState } from '../bridge';

interface SidebarProps {
  activeTool: ToolType;
  onNavigate: (tool: ToolType) => void;
}

const SIDEBAR_COLLAPSED_STORAGE_KEY = 'kjl_sidebar_collapsed';

const Sidebar: React.FC<SidebarProps> = ({ activeTool, onNavigate }) => {
  const [heartbeat, setHeartbeat] = useState<HeartbeatState>(CADHeartbeat.getState());
  const [isCollapsed, setIsCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });

  useEffect(() => CADHeartbeat.subscribe(setHeartbeat), []);

  const toggleCollapsed = () => {
    setIsCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SIDEBAR_COLLAPSED_STORAGE_KEY, String(next));
      } catch {
        // Ignore storage quota / private mode errors
      }
      return next;
    });
  };

  const status = heartbeat.connected
    ? { label: 'CONNECTÉ', dot: 'bg-emerald-500', text: 'text-emerald-600 dark:text-emerald-400', pulse: false }
    : heartbeat.status === 'reconnecting'
      ? { label: 'RECONNEXION', dot: 'bg-amber-500', text: 'text-amber-600 dark:text-amber-400', pulse: true }
      : heartbeat.status === 'error'
        ? { label: 'ERREUR', dot: 'bg-red-500', text: 'text-red-500', pulse: false }
        : { label: 'DÉCONNECTÉ', dot: 'bg-red-500', text: 'text-red-500', pulse: false };

  return (
    <aside
      aria-label="Navigation principale"
      className={`shrink-0 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 flex flex-col transition-[width] duration-200 ease-out ${
        isCollapsed ? 'w-[72px]' : 'w-64'
      }`}
    >
      {/* Brand + Collapse Toggle */}
      <div
        className={`flex items-center border-b border-slate-100 dark:border-slate-800/70 ${
          isCollapsed ? 'flex-col gap-2.5 px-2 py-4' : 'justify-between gap-2 px-5 py-5'
        }`}
      >
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 shrink-0 bg-emerald-500 rounded-xl flex items-center justify-center text-white dark:text-slate-900 shadow-lg shadow-emerald-500/20">
            <span className="text-xl font-bold">K</span>
          </div>
          {!isCollapsed && (
            <div className="min-w-0">
              <h1 className="text-sm font-bold text-slate-900 dark:text-slate-100 tracking-tight truncate">
                PROCAD TOOLS
              </h1>
              <p className="text-[10px] text-slate-500 font-medium truncate">
                VERSION 2026 V01
              </p>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={toggleCollapsed}
          aria-expanded={!isCollapsed}
          aria-label={isCollapsed ? 'Déplier le menu latéral' : 'Réduire le menu latéral'}
          title={isCollapsed ? 'Déplier le menu latéral' : 'Réduire le menu latéral'}
          className={`shrink-0 flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/70 text-slate-500 dark:text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-400 hover:border-emerald-500/50 transition-colors ${
            isCollapsed ? 'w-10 h-7' : 'w-7 h-7'
          }`}
        >
          {isCollapsed ? <ChevronRight size={15} /> : <ChevronLeft size={15} />}
        </button>
      </div>

      {/* Navigation Items */}
      <nav className={`flex-1 py-4 space-y-1 overflow-y-auto ${isCollapsed ? 'px-2' : 'px-4'}`}>
        {NAV_ITEMS.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => onNavigate(item.id)}
            title={isCollapsed ? item.label : undefined}
            aria-label={item.label}
            className={`w-full flex items-center rounded-xl transition-all group relative ${
              isCollapsed ? 'justify-center px-2 py-3' : 'gap-3 p-3'
            } ${
              activeTool === item.id
                ? 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <span
              className={`shrink-0 ${
                activeTool === item.id
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-slate-400 dark:text-slate-500 group-hover:text-slate-700 dark:group-hover:text-slate-300'
              }`}
            >
              {item.icon}
            </span>
            {!isCollapsed && (
              <div className="text-left min-w-0">
                <p className="text-xs font-semibold truncate">{item.label}</p>
              </div>
            )}

            {activeTool === item.id && (
              <div className="absolute left-0 top-1/2 -translate-y-1/2 w-1 h-6 bg-emerald-500 rounded-r-full shadow-[0_0_10px_emerald]" />
            )}
          </button>
        ))}
      </nav>

      {/* Footer Status + Main Menu */}
      <div
        className={`border-t border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/50 ${
          isCollapsed ? 'p-2 space-y-2.5 flex flex-col items-center' : 'p-4 space-y-4'
        }`}
      >
        {isCollapsed ? (
          <div
            title={`Workspace Status : ${status.label}${!heartbeat.connected && heartbeat.error ? ` — ${heartbeat.error}` : ''}`}
            className="w-11 h-10 bg-white dark:bg-slate-950/50 rounded-xl border border-slate-200 dark:border-slate-800 flex items-center justify-center"
          >
            <div className={`w-2.5 h-2.5 rounded-full ${status.dot} ${status.pulse ? 'animate-pulse' : ''}`} />
          </div>
        ) : (
          <div className="p-4 bg-white dark:bg-slate-950/50 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm">
            <p className="text-[10px] uppercase font-bold text-slate-400 dark:text-slate-500 mb-2 tracking-widest">
              Workspace Status
            </p>
            <div className="flex items-center gap-2">
              <div className={`w-2 h-2 rounded-full ${status.dot} ${status.pulse ? 'animate-pulse' : ''}`} />
              <span className={`text-[11px] font-black uppercase ${status.text}`}>{status.label}</span>
            </div>
            {!heartbeat.connected && (
              <p
                className="mt-2 text-[10px] leading-snug text-slate-500 dark:text-slate-400 break-words"
                title={heartbeat.error ?? undefined}
              >
                {heartbeat.error || 'Aucune information du watchdog.'}
              </p>
            )}
          </div>
        )}

        <button
          type="button"
          onClick={() => onNavigate('dashboard')}
          title={isCollapsed ? 'Menu Principal' : undefined}
          aria-label="Menu Principal"
          className={`flex items-center justify-center border transition-all group shadow-md active:scale-95 ${
            isCollapsed ? 'w-11 h-11 rounded-xl' : 'w-full gap-3 p-4 rounded-2xl'
          } ${
            activeTool === 'dashboard'
              ? 'bg-emerald-500 text-white dark:text-slate-950 border-emerald-400'
              : 'bg-white dark:bg-slate-800 hover:bg-emerald-50 dark:hover:bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-slate-200 dark:border-slate-700 hover:border-emerald-400'
          }`}
        >
          <LayoutGrid size={18} className="group-hover:rotate-90 transition-transform duration-500 shrink-0" />
          {!isCollapsed && (
            <span className="text-[11px] font-black uppercase tracking-widest whitespace-nowrap">
              Menu Principal
            </span>
          )}
        </button>
      </div>
    </aside>
  );
};

export default Sidebar;