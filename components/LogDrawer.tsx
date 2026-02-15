
import React from 'react';
import { X, Trash2, Clock, CheckCircle2, AlertCircle, Info } from 'lucide-react';

export interface LogEntry {
  id: string;
  timestamp: string;
  message: string;
  type: 'info' | 'success' | 'error' | 'warning';
}

interface LogDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  logs: LogEntry[];
  onClear: () => void;
}

const LogDrawer: React.FC<LogDrawerProps> = ({ isOpen, onClose, logs, onClear }) => {
  if (!isOpen) return null;

  return (
    <div className="absolute right-16 top-0 bottom-0 w-80 bg-slate-900 border-l border-slate-800 shadow-2xl z-30 animate-in slide-in-from-right duration-300 flex flex-col">
      <div className="p-5 border-b border-slate-800 flex items-center justify-between bg-slate-950/40">
        <div className="flex items-center gap-2">
          <Clock size={16} className="text-emerald-500" />
          <h3 className="text-xs font-black text-white uppercase tracking-widest">Journal Système</h3>
        </div>
        <div className="flex items-center gap-1">
          <button onClick={onClear} className="p-2 text-slate-500 hover:text-red-400 transition-colors" title="Effacer tout">
            <Trash2 size={16} />
          </button>
          <button onClick={onClose} className="p-2 text-slate-500 hover:text-white transition-colors">
            <X size={18} />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-3 custom-scrollbar">
        {logs.length > 0 ? (
          logs.slice().reverse().map((log) => (
            <div key={log.id} className="p-3 bg-slate-950/50 border border-slate-800/50 rounded-xl space-y-1 group hover:border-slate-700 transition-all">
              <div className="flex items-center justify-between">
                <span className="text-[8px] font-bold text-slate-600 mono uppercase">{log.timestamp}</span>
                {log.type === 'success' && <CheckCircle2 size={10} className="text-emerald-500" />}
                {log.type === 'error' && <AlertCircle size={10} className="text-red-500" />}
                {log.type === 'info' && <Info size={10} className="text-blue-500" />}
              </div>
              <p className={`text-[10px] leading-relaxed font-medium ${
                log.type === 'success' ? 'text-slate-300' : 
                log.type === 'error' ? 'text-red-400' : 'text-slate-400'
              }`}>
                {log.message}
              </p>
            </div>
          ))
        ) : (
          <div className="h-full flex flex-col items-center justify-center text-slate-700 opacity-20 select-none">
             <Clock size={40} className="mb-2" />
             <p className="text-[10px] font-black uppercase tracking-widest">Aucun événement</p>
          </div>
        )}
      </div>

      <div className="p-4 bg-slate-950/20 border-t border-slate-800 flex justify-center">
         <span className="text-[8px] font-bold text-slate-600 uppercase tracking-widest">Moteur KJL v2.0 - Connecté</span>
      </div>
    </div>
  );
};

export default LogDrawer;
