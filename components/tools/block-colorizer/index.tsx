import React, { useState } from 'react';
import { Flame, Palette, Radar } from 'lucide-react';
import ColorizerPanel from './ColorizerPanel';
import HeatmapPanel from './HeatmapPanel';
import XRayPanel from './XRayPanel';

type ColorizerTab = 'color' | 'xray' | 'heatmap';

interface BlockColorizerProps {
  activeFile: string;
  isConnected: boolean;
}

const tabs: Array<{ id: ColorizerTab; label: string; icon: React.ReactNode }> = [
  { id: 'color', label: 'Colorizer', icon: <Palette size={16} /> },
  { id: 'xray', label: 'X-Ray', icon: <Radar size={16} /> },
  { id: 'heatmap', label: 'Heatmap', icon: <Flame size={16} /> },
];

const BlockColorizer: React.FC<BlockColorizerProps> = ({ activeFile, isConnected }) => {
  const [activeTab, setActiveTab] = useState<ColorizerTab>('color');

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="max-w-2xl text-sm leading-relaxed text-slate-500 dark:text-slate-400">
            Coloration des insertions, inspection des blocs imbriqués et visualisation de la densité du dessin — via le bridge AutoCAD intégré.
          </p>
        </div>
        <div className={`rounded-full border px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider ${
          isConnected
            ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
            : 'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300'
        }`}>
          {isConnected ? activeFile || 'AutoCAD connecté' : 'AutoCAD déconnecté'}
        </div>
      </div>

      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3 dark:border-slate-800">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold transition-colors ${
              activeTab === tab.id
                ? 'bg-emerald-500 text-white shadow-sm dark:text-slate-950'
                : 'text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white'
            }`}
          >
            {tab.icon}
            {tab.label}
          </button>
        ))}
      </div>

      {activeTab === 'color' && <ColorizerPanel activeFile={activeFile} isConnected={isConnected} />}
      {activeTab === 'xray' && <XRayPanel isConnected={isConnected} />}
      {activeTab === 'heatmap' && <HeatmapPanel isConnected={isConnected} />}
    </div>
  );
};

export default BlockColorizer;
