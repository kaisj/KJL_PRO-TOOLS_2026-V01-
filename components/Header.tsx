
import React from 'react';
import { RefreshCw, FileText, ChevronDown, Bell, Search } from 'lucide-react';

interface HeaderProps {
  isConnected: boolean;
  activeFile: string;
  onFileChange: (file: string) => void;
  onReconnect: () => void;
}

const Header: React.FC<HeaderProps> = ({ isConnected, activeFile, onFileChange, onReconnect }) => {
  return (
    <header className="h-20 bg-slate-950 border-b border-slate-900 px-8 flex items-center justify-between sticky top-0 z-10">
      <div className="flex items-center gap-8 flex-1">
        <div className="relative group max-w-md w-full hidden lg:block">
          <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-500" size={18} />
          <input 
            type="text" 
            placeholder="Search commands or files..." 
            className="w-full bg-slate-900 border border-slate-800 rounded-xl py-2.5 pl-12 pr-4 text-sm text-slate-300 focus:outline-none focus:ring-2 focus:ring-emerald-500/50 transition-all"
          />
        </div>

        <div className="flex items-center gap-3">
          <div className="bg-slate-900 p-2 rounded-lg text-slate-400">
            <FileText size={18} />
          </div>
          <div className="flex flex-col">
            <p className="text-[10px] text-slate-500 font-bold uppercase tracking-wider">Active Project</p>
            <div className="flex items-center gap-2 cursor-pointer hover:text-emerald-400 transition-colors">
              <span className="text-sm font-semibold">{activeFile}</span>
              <ChevronDown size={14} />
            </div>
          </div>
        </div>
      </div>

      <div className="flex items-center gap-6">
        <button className="relative text-slate-400 hover:text-slate-200">
          <Bell size={20} />
          <span className="absolute -top-1 -right-1 w-2 h-2 bg-red-500 rounded-full ring-2 ring-slate-950" />
        </button>

        <div className="h-10 w-[1px] bg-slate-800" />

        <div className="flex items-center gap-4">
          <div className="text-right hidden sm:block">
            <p className="text-[10px] text-slate-500 font-bold uppercase">Status</p>
            <p className={`text-xs font-bold ${isConnected ? 'text-emerald-500' : 'text-red-500'}`}>
              {isConnected ? 'AUTOCAD CONNECTED' : 'DISCONNECTED'}
            </p>
          </div>
          <button 
            onClick={onReconnect}
            className={`p-2.5 rounded-xl transition-all border ${
              isConnected 
              ? 'bg-slate-900 border-slate-800 text-slate-400 hover:text-emerald-400 hover:border-emerald-500/50' 
              : 'bg-emerald-500 border-emerald-400 text-slate-900 animate-pulse'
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
