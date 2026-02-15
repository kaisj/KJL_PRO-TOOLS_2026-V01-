
import React from 'react';
import { 
  Square, Eye, Hash, Layers, Box, Library, 
  Maximize2, Settings, Zap, ArrowRight,
  Target, Info, RefreshCw, Cpu
} from 'lucide-react';
import { ToolType } from '../../types';
import { NAV_ITEMS } from '../../constants';

interface DashboardProps {
  onNavigate: (tool: ToolType) => void;
}

const Dashboard: React.FC<DashboardProps> = ({ onNavigate }) => {
  return (
    <div className="space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-1000">
      
      {/* Welcome & Stats */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-gradient-to-br from-emerald-500/20 to-slate-900 border border-emerald-500/20 rounded-[2.5rem] p-10 flex flex-col justify-between relative overflow-hidden group shadow-2xl">
          <div className="absolute top-0 right-0 p-12 text-emerald-500/5 group-hover:scale-110 transition-transform duration-1000">
             <Target size={240} />
          </div>
          <div className="relative z-10">
            <h2 className="text-4xl font-black text-white mb-4 leading-tight">Welcome to <br/><span className="text-emerald-400 underline decoration-emerald-500/30">KJL Pro 2026</span></h2>
            <p className="text-slate-400 text-sm max-w-sm leading-relaxed mb-8">
              Suite d'outils avancés pour l'automatisation CAD, la gestion de blocs et l'extraction de géométrie complexe.
            </p>
          </div>
          <div className="flex gap-4 relative z-10">
            <button 
              onClick={() => onNavigate('polyline')}
              className="bg-emerald-500 hover:bg-emerald-400 text-slate-950 px-8 py-4 rounded-2xl font-black text-xs uppercase tracking-widest flex items-center gap-3 transition-all shadow-xl shadow-emerald-500/20"
            >
              Start New Extraction <ArrowRight size={16} />
            </button>
            <button className="bg-slate-950/50 hover:bg-slate-950 text-slate-200 px-8 py-4 rounded-2xl font-black text-xs uppercase tracking-widest border border-slate-800 transition-all">
              Documentation
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4">
          <div className="bg-slate-900 border border-slate-800 rounded-[2rem] p-6 shadow-xl flex items-center justify-between">
            <div className="flex flex-col">
              <span className="text-[10px] font-black text-slate-500 uppercase mb-1">Engine Status</span>
              <span className="text-lg font-black text-emerald-400 flex items-center gap-2">
                <Cpu size={18} /> ONLINE
              </span>
            </div>
            <div className="w-12 h-12 bg-emerald-500/10 rounded-xl flex items-center justify-center text-emerald-500">
              <RefreshCw size={24} />
            </div>
          </div>
          <div className="bg-slate-900 border border-slate-800 rounded-[2rem] p-6 shadow-xl flex items-center justify-between">
            <div className="flex flex-col">
              <span className="text-[10px] font-black text-slate-500 uppercase mb-1">Precision Settings</span>
              <span className="text-lg font-black text-slate-200">0.000 (mm)</span>
            </div>
            <div className="w-12 h-12 bg-slate-800 rounded-xl flex items-center justify-center text-slate-500">
              <Target size={24} />
            </div>
          </div>
          <div className="bg-slate-900 border border-slate-800 rounded-[2rem] p-6 shadow-xl flex items-center justify-between">
            <div className="flex flex-col">
              <span className="text-[10px] font-black text-slate-500 uppercase mb-1">Active Layers</span>
              <span className="text-lg font-black text-slate-200">12 Layers</span>
            </div>
            <div className="w-12 h-12 bg-slate-800 rounded-xl flex items-center justify-center text-slate-500">
              <Layers size={24} />
            </div>
          </div>
        </div>
      </div>

      {/* Tool Cards Grid */}
      <div className="space-y-6">
        <div className="flex items-center justify-between px-2">
          <h3 className="text-sm font-black text-slate-100 uppercase tracking-widest flex items-center gap-3">
            <Zap size={16} className="text-emerald-500" /> AVAILABLE TOOLSET
          </h3>
          <span className="text-[10px] font-bold text-slate-500 uppercase">8 Advanced Modules Installed</span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {NAV_ITEMS.map((item) => (
            <button
              key={item.id}
              onClick={() => onNavigate(item.id)}
              className="group bg-slate-900 border border-slate-800 hover:border-emerald-500/50 rounded-3xl p-6 text-left transition-all hover:translate-y-[-4px] hover:shadow-2xl shadow-lg relative overflow-hidden"
            >
              <div className="absolute top-0 right-0 w-24 h-24 bg-emerald-500/5 rounded-full -mr-8 -mt-8 group-hover:scale-125 transition-transform duration-500" />
              
              <div className="mb-6 p-3 bg-slate-950 border border-slate-800 rounded-2xl w-fit text-slate-500 group-hover:text-emerald-400 group-hover:border-emerald-500/20 transition-all">
                {item.icon}
              </div>
              
              <h4 className="text-sm font-black text-slate-100 mb-2 uppercase tracking-wide group-hover:text-emerald-400 transition-colors">
                {item.label}
              </h4>
              <p className="text-[11px] text-slate-500 leading-relaxed font-medium">
                {item.description}
              </p>
              
              <div className="mt-6 flex items-center gap-2 text-emerald-500/0 group-hover:text-emerald-500 transition-all text-[9px] font-black uppercase tracking-widest">
                Launch Module <ArrowRight size={12} />
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* Footer Info */}
      <div className="bg-slate-900/40 border border-slate-800/50 rounded-3xl p-6 flex flex-wrap items-center justify-between gap-6">
        <div className="flex items-center gap-4">
          <div className="w-10 h-10 rounded-full bg-slate-800 flex items-center justify-center text-slate-400">
            <Info size={18} />
          </div>
          <div>
            <p className="text-xs font-bold text-slate-200">Release Notes 2026.1</p>
            <p className="text-[10px] text-slate-500 uppercase tracking-widest">Improved snap algorithms & VEO Video support</p>
          </div>
        </div>
        <div className="flex gap-2">
          <div className="px-4 py-2 bg-slate-950 border border-slate-800 rounded-xl text-[10px] font-bold text-slate-400">VER: 1.0.42-STABLE</div>
          <div className="px-4 py-2 bg-emerald-500/10 border border-emerald-500/20 rounded-xl text-[10px] font-bold text-emerald-500 uppercase">PRO LICENSE</div>
        </div>
      </div>

    </div>
  );
};

export default Dashboard;
