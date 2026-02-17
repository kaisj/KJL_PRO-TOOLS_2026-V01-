import React from 'react';

interface ToolLayoutProps {
  title: string;
  children: React.ReactNode;
}

const ToolLayout: React.FC<ToolLayoutProps> = ({ title, children }) => {
  return (
    <div className="max-w-7xl mx-auto">
      <div className="mb-6 flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white transition-colors">{title}</h2>
          <p className="text-sm text-slate-500 dark:text-slate-500">KJL CAD Environment Management</p>
        </div>
        
        <div className="flex items-center gap-2 bg-white dark:bg-slate-900/50 p-1 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm transition-colors">
          <button className="px-4 py-1.5 text-xs font-bold rounded-lg bg-emerald-500 text-white dark:text-slate-900 shadow-lg shadow-emerald-500/20 transition-all">PROJECT MODE</button>
          <button className="px-4 py-1.5 text-xs font-bold rounded-lg text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 transition-all">BATCH MODE</button>
        </div>
      </div>
      {children}
    </div>
  );
};

export default ToolLayout;