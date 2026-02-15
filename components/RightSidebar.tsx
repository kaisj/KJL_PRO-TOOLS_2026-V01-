
import React from 'react';
import { Terminal, SlidersHorizontal, GripVertical } from 'lucide-react';

interface RightSidebarProps {
  onToggleLogs: () => void;
  onToggleConfig: () => void;
  logsActive: boolean;
}

const RightSidebar: React.FC<RightSidebarProps> = ({ onToggleLogs, onToggleConfig, logsActive }) => {
  return (
    <aside className="w-16 bg-slate-950 border-l border-slate-900 flex flex-col items-center py-6 z-20">
      {/* Bouton Journal */}
      <button 
        onClick={onToggleLogs}
        className={`p-3 rounded-xl transition-all group mb-4 ${
          logsActive ? 'bg-emerald-500/10 text-emerald-400 shadow-[0_0_15px_rgba(16,185,129,0.1)]' : 'text-slate-500 hover:text-slate-200 hover:bg-slate-900'
        }`}
        title="Journal des opérations"
      >
        <Terminal size={20} className={logsActive ? 'animate-pulse' : ''} />
      </button>

      {/* Bouton Config */}
      <button 
        onClick={onToggleConfig}
        className="p-3 text-slate-500 hover:text-emerald-400 hover:bg-slate-900 rounded-xl transition-all group"
        title="Paramètres rapides"
      >
        <SlidersHorizontal size={20} />
      </button>

      {/* Séparateur Central */}
      <div className="flex-1 w-[1px] bg-slate-900 my-6 relative">
         <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 text-slate-800 rotate-90">
            <GripVertical size={14} />
         </div>
      </div>

      {/* Label Console Ready */}
      <div className="mt-auto px-2 py-4 flex flex-col items-center gap-1 opacity-40 group hover:opacity-100 transition-opacity">
        <div className="w-1.5 h-1.5 rounded-full bg-emerald-500 shadow-[0_0_8px_emerald]" />
        <p className="text-[9px] font-black tracking-[0.2em] text-slate-500 mono text-center whitespace-pre uppercase leading-tight">
          CONSOLE{"\n"}READY
        </p>
      </div>
    </aside>
  );
};

export default RightSidebar;
