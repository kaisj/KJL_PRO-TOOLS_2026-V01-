import React, { useEffect, useState } from 'react';
import { 
  Zap, ArrowRight,
  Target, Cpu, Layers, Stethoscope
} from 'lucide-react';
import { ToolType } from '../../types';
import { NAV_ITEMS } from '../../constants';
import { CADHeartbeat, HeartbeatState } from '../../bridge';
import CadBridgeDiagnosticsModal from '../CadBridgeDiagnosticsModal';

interface DashboardProps {
  onNavigate: (tool: ToolType) => void;
}

const Dashboard: React.FC<DashboardProps> = ({ onNavigate }) => {
  const [heartbeat, setHeartbeat] = useState<HeartbeatState>(CADHeartbeat.getState());
  const [showDiagnostics, setShowDiagnostics] = useState(false);

  useEffect(() => CADHeartbeat.subscribe(setHeartbeat), []);

  const engineLabel = heartbeat.connected
    ? 'CONNECTÉ'
    : heartbeat.status === 'reconnecting'
      ? 'RECONNEXION'
      : 'DÉCONNECTÉ';
  const engineClass = heartbeat.connected ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-500';

  return (
    <div className="space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-1000">
      
      {/* Welcome & Stats */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-gradient-to-br from-emerald-50 dark:from-emerald-500/20 to-white dark:to-slate-900 border border-emerald-200 dark:border-emerald-500/20 rounded-[2.5rem] p-10 flex flex-col justify-between relative overflow-hidden group shadow-xl dark:shadow-2xl transition-all">
          <div className="absolute top-0 right-0 p-12 text-emerald-500/5 group-hover:scale-110 transition-transform duration-1000">
             <Target size={240} />
          </div>
          <div className="relative z-10">
            <h2 className="text-4xl font-black text-slate-900 dark:text-white mb-4 leading-tight">Welcome to <br/><span className="text-emerald-600 dark:text-emerald-400 underline decoration-emerald-500/30">KJL Pro 2026</span></h2>
            <p className="text-slate-600 dark:text-slate-400 text-sm max-w-sm leading-relaxed mb-8 font-medium">
              Suite d'outils avancés pour l'automatisation CAD, la gestion de blocs et l'extraction de géométrie complexe.
            </p>
          </div>
          <div className="flex gap-4 relative z-10">
            <button 
              onClick={() => onNavigate('polyline')}
              className="bg-emerald-500 hover:bg-emerald-600 dark:hover:bg-emerald-400 text-white dark:text-slate-950 px-8 py-4 rounded-2xl font-black text-xs uppercase tracking-widest flex items-center gap-3 transition-all shadow-xl shadow-emerald-500/20"
            >
              Start New Extraction <ArrowRight size={16} />
            </button>

          </div>
        </div>

        <div className="grid grid-cols-1 gap-4">
          <button
            type="button"
            onClick={() => setShowDiagnostics(true)}
            className="w-full text-left bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-emerald-400/60 dark:hover:border-emerald-500/50 rounded-[2rem] p-6 shadow-md dark:shadow-xl flex items-center justify-between transition-colors group"
            title="Ouvrir le diagnostic Bridge CAD"
          >
            <div className="flex flex-col min-w-0">
              <span className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase mb-1">Engine Status</span>
              <span className={`text-lg font-black flex items-center gap-2 ${engineClass}`}>
                <Cpu size={18} /> {engineLabel}
              </span>
              <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 group-hover:text-emerald-600 dark:group-hover:text-emerald-400 mt-1 transition-colors">
                Diagnostic port 5055 &amp; bundles →
              </span>
            </div>
            <div className="w-12 h-12 shrink-0 bg-emerald-50 dark:bg-emerald-500/10 group-hover:bg-emerald-100 dark:group-hover:bg-emerald-500/20 rounded-xl flex items-center justify-center text-emerald-600 dark:text-emerald-400 transition-colors">
              <Stethoscope size={22} />
            </div>
          </button>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-[2rem] p-6 shadow-md dark:shadow-xl flex items-center justify-between">
            <div className="flex flex-col">
              <span className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase mb-1">Default Precision</span>
              <span className="text-lg font-black text-slate-800 dark:text-slate-200">0.000 (mm) — défaut</span>
            </div>
            <div className="w-12 h-12 bg-slate-100 dark:bg-slate-800 rounded-xl flex items-center justify-center text-slate-400 dark:text-slate-500">
              <Target size={24} />
            </div>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-[2rem] p-6 shadow-md dark:shadow-xl flex items-center justify-between">
            <div className="flex flex-col">
              <span className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase mb-1">Active Layers</span>
              <span className="text-sm font-black text-slate-800 dark:text-slate-200">Scanner dans Calques</span>
            </div>
            <div className="w-12 h-12 bg-slate-100 dark:bg-slate-800 rounded-xl flex items-center justify-center text-slate-400 dark:text-slate-500">
              <Layers size={24} />
            </div>
          </div>
        </div>
      </div>

      {/* Tool Cards Grid */}
      <div className="space-y-6">
        <div className="flex items-center justify-between px-2">
          <h3 className="text-sm font-black text-slate-800 dark:text-slate-100 uppercase tracking-widest flex items-center gap-3">
            <Zap size={16} className="text-emerald-500" /> AVAILABLE TOOLSET
          </h3>
          <span className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase">{NAV_ITEMS.length} modules disponibles</span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {NAV_ITEMS.map((item) => (
            <button
              key={item.id}
              onClick={() => onNavigate(item.id)}
              className="group bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-emerald-400/50 dark:hover:border-emerald-500/50 rounded-3xl p-6 text-left transition-all hover:translate-y-[-4px] hover:shadow-xl dark:hover:shadow-2xl shadow-md dark:shadow-lg relative overflow-hidden"
            >
              <div className="absolute top-0 right-0 w-24 h-24 bg-emerald-500/5 rounded-full -mr-8 -mt-8 group-hover:scale-125 transition-transform duration-500" />
              
              <div className="mb-6 p-3 bg-slate-50 dark:bg-slate-950 border border-slate-100 dark:border-slate-800 rounded-2xl w-fit text-slate-400 dark:text-slate-500 group-hover:text-emerald-600 dark:group-hover:text-emerald-400 group-hover:border-emerald-200 dark:group-hover:border-emerald-500/20 transition-all">
                {item.icon}
              </div>
              
              <h4 className="text-sm font-black text-slate-800 dark:text-slate-100 mb-2 uppercase tracking-wide group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition-colors">
                {item.label}
              </h4>
              <p className="text-[11px] text-slate-500 dark:text-slate-500 leading-relaxed font-medium">
                {item.description}
              </p>
              
              <div className="mt-6 flex items-center gap-2 opacity-0 group-hover:opacity-100 text-emerald-600 dark:text-emerald-500 transition-all text-[9px] font-black uppercase tracking-widest translate-x-[-10px] group-hover:translate-x-0">
                Launch Module <ArrowRight size={12} />
              </div>
            </button>
          ))}
        </div>
      </div>
      <CadBridgeDiagnosticsModal
        isOpen={showDiagnostics}
        onClose={() => setShowDiagnostics(false)}
      />
    </div>
  );
};

export default Dashboard;