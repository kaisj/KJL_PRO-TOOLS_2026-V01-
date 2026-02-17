import React from 'react';
import { RefreshCw, FileText, ChevronDown, Bell, Search, Sun, Moon } from 'lucide-react';

interface HeaderProps {
  isConnected: boolean;
  activeFile: string;
  onFileChange: (file: string) => void;
  onReconnect: () => void;
  isDarkMode: boolean;
  toggleTheme: () => void;
}

const Header: React.FC<HeaderProps> = ({ 
  isConnected, 
  activeFile, 
  onFileChange, 
  onReconnect, 
  isDarkMode, 
  toggleTheme 
}) => {
  return (
    <header className="h-20 bg-white dark:bg-slate-950 border-b border-slate-200 dark:border-slate-900 px-8 flex items-center justify-between sticky top-0 z-10 transition-colors">
      <div className="flex items-center gap-8 flex-1">
        <div className="relative group max-w-md w-full hidden lg:block">
          <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 dark:text-slate-500" size={18} />
          <input 
            type="text" 
            placeholder="Search commands or files..." 
            className="w-full bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl py-2.5 pl-12 pr-4 text-sm text-slate-700 dark:text-slate-300 focus:outline-none focus:ring-2 focus:ring-emerald-500/50 transition-all"
          />
        </div>

        <div className="flex items-center gap-3">
          <div className="bg-slate-100 dark:bg-slate-900 p-2 rounded-lg text-slate-500 dark:text-slate-400">
            <FileText size={18} />
          </div>
          <div className="flex flex-col">
            <p className="text-[10px] text-slate-500 dark:text-slate-500 font-bold uppercase tracking-wider">Active Project</p>
            <div className="flex items-center gap-2 cursor-pointer hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors">
              <span className="text-sm font-semibold text-slate-800 dark:text-slate-200">{activeFile}</span>
              <ChevronDown size={14} />
            </div>
          </div>
        </div>
      </div>

      <div className="flex items-center gap-4">
        {/* Theme Toggle */}
        <button 
          onClick={toggleTheme}
          className="p-2.5 rounded-xl bg-slate-100 dark:bg-slate-900 text-slate-500 dark:text-slate-400 hover:text-emerald-500 dark:hover:text-emerald-400 border border-slate-200 dark:border-slate-800 transition-all"
          title={isDarkMode ? "Passer au mode clair" : "Passer au mode sombre"}
        >
          {isDarkMode ? <Sun size={18} /> : <Moon size={18} />}
        </button>

        <button className="relative text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-2">
          <Bell size={20} />
          <span className="absolute top-1 right-1 w-2 h-2 bg-red-500 rounded-full ring-2 ring-white dark:ring-slate-950" />
        </button>

        <div className="h-10 w-[1px] bg-slate-200 dark:bg-slate-800 mx-2" />

        <div className="flex items-center gap-4">
          <div className="text-right hidden sm:block">
            <p className="text-[10px] text-slate-500 font-bold uppercase">Status</p>
            <p className={`text-xs font-bold ${isConnected ? 'text-emerald-600 dark:text-emerald-500' : 'text-red-500'}`}>
              {isConnected ? 'AUTOCAD CONNECTED' : 'DISCONNECTED'}
            </p>
          </div>
          <button 
            onClick={onReconnect}
            className={`p-2.5 rounded-xl transition-all border ${
              isConnected 
              ? 'bg-slate-100 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 hover:text-emerald-500 dark:hover:text-emerald-400' 
              : 'bg-emerald-500 border-emerald-400 text-slate-950 animate-pulse'
            }`}
          >
            <RefreshCw size={18} className={!isConnected ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>
    </header>
  );
};

export default Header;