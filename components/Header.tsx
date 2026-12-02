import React, { useState, useRef, useEffect } from 'react';
import { RefreshCw, FileText, ChevronDown, Search, Sun, Moon, Check } from 'lucide-react';
import type { OpenDrawing } from '../bridge';

interface HeaderProps {
  isConnected: boolean;
  activeFile: string;
  availableDrawings: OpenDrawing[];
  onFileChange: (file: string) => void;
  onReconnect: () => void;
  isDarkMode: boolean;
  toggleTheme: () => void;
}

const Header: React.FC<HeaderProps> = ({
  isConnected,
  activeFile,
  availableDrawings,
  onFileChange,
  onReconnect,
  isDarkMode,
  toggleTheme
}) => {
  const [showDropdown, setShowDropdown] = useState(false);
  const [search, setSearch] = useState('');
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setShowDropdown(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const filteredDrawings = availableDrawings.filter(name =>
    name.name.toLowerCase().includes(search.trim().toLowerCase())
      || name.path.toLowerCase().includes(search.trim().toLowerCase())
  );

  return (
    <header className="h-20 bg-white dark:bg-slate-950 border-b border-slate-200 dark:border-slate-900 px-8 flex items-center justify-between sticky top-0 z-[50] transition-colors">
      <div className="flex items-center gap-8 flex-1">
        <div className="relative group max-w-md w-full hidden lg:block">
          <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 dark:text-slate-500" size={18} />
          <input
            type="text"
            placeholder="Filtrer les dessins ouverts..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl py-2.5 pl-12 pr-4 text-sm text-slate-700 dark:text-slate-300 focus:outline-none focus:ring-2 focus:ring-emerald-500/50 transition-all"
          />
        </div>

        <div className="flex items-center gap-3 relative" ref={dropdownRef}>
          <div className="bg-slate-100 dark:bg-slate-900 p-2 rounded-lg text-slate-500 dark:text-slate-400">
            <FileText size={18} />
          </div>
          <div className="flex flex-col">
            <p className="text-[10px] text-slate-500 dark:text-slate-500 font-bold uppercase tracking-wider">Active Project</p>
            <button
              onClick={() => setShowDropdown(!showDropdown)}
              className="flex items-center gap-2 cursor-pointer text-slate-800 dark:text-slate-200 hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors focus:outline-none"
            >
              <span className="text-sm font-semibold">{activeFile || 'Aucun dessin actif'}</span>
              <ChevronDown size={14} className={`transition-transform duration-200 ${showDropdown ? 'rotate-180 text-emerald-500' : ''}`} />
            </button>
          </div>

          {showDropdown && (
            <div className="absolute top-14 left-0 w-64 bg-white/95 dark:bg-slate-950/95 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl p-3 z-[9999] backdrop-blur-xl animate-in fade-in slide-in-from-top-2 duration-150 font-sans">
              <p className="text-[8px] font-black tracking-widest text-slate-500 uppercase px-3 py-2 border-b border-slate-200 dark:border-slate-800/60 mb-1">DESSINS OUVERTS DANS AUTOCAD</p>
              <div className="space-y-0.5">
                {!isConnected && (
                  <p className="px-3 py-2 text-[10px] font-bold text-rose-400">AutoCAD hors ligne : aucun dessin réel disponible.</p>
                )}
                {isConnected && filteredDrawings.length === 0 && (
                  <p className="px-3 py-2 text-[10px] font-bold text-slate-400">Aucun dessin ouvert ou aucun résultat.</p>
                )}
                {isConnected && filteredDrawings.map((dwg) => {
                  const isActive = dwg.is_active;
                  return (
                    <button
                      key={dwg.path || dwg.name}
                      onClick={() => {
                        onFileChange(dwg.path || dwg.name);
                        setShowDropdown(false);
                      }}
                      className={`w-full text-left px-3 py-2.5 rounded-xl text-xs font-semibold flex items-center justify-between transition-all ${
                        isActive
                          ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/25'
                          : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-white border border-transparent'
                      }`}
                    >
                      <span className="truncate" title={dwg.path || dwg.name}>{dwg.name}</span>
                      {isActive && <Check size={14} className="text-emerald-400 shrink-0" />}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="flex items-center gap-4">
        <button
          onClick={toggleTheme}
          className="p-2.5 rounded-xl bg-slate-100 dark:bg-slate-900 text-slate-500 dark:text-slate-400 hover:text-emerald-500 dark:hover:text-emerald-400 border border-slate-200 dark:border-slate-800 transition-all"
          title={isDarkMode ? "Passer au mode clair" : "Passer au mode sombre"}
        >
          {isDarkMode ? <Sun size={18} /> : <Moon size={18} />}
        </button>

        <div className="h-10 w-[1px] bg-slate-200 dark:bg-slate-800 mx-2" />

        <div className={`flex items-center gap-4 px-4 py-2 rounded-2xl border transition-all duration-500 bg-white dark:bg-slate-900/40 ${
          !isConnected
            ? 'border-red-500/30 animate-border-pulse-red'
            : !activeFile
              ? 'border-orange-500/30 dark:shadow-orange-500/10 shadow-md'
              : 'border-emerald-500/30 dark:shadow-emerald-500/15 shadow-md'
        }`}>
          <div className="text-right hidden sm:block">
            <p className="text-[8px] text-slate-400 dark:text-slate-500 font-extrabold uppercase tracking-widest leading-none mb-1">Status</p>
            <p className={`text-xs font-black uppercase tracking-wider transition-all duration-500 ${
              !isConnected
                ? 'text-red-500 animate-neon-pulse-red'
                : !activeFile
                  ? 'text-orange-500 glow-neon-orange'
                  : 'text-emerald-500 glow-neon-green'
            }`}>
              {!isConnected
                ? 'AUTOCAD HORS LIGNE'
                : !activeFile
                  ? 'ABSENCE DE DOCUMENT'
                  : 'AUTOCAD PRÊT'}
            </p>
          </div>
          <button
            onClick={onReconnect}
            className={`p-2 rounded-xl transition-all border duration-500 ${
              !isConnected
                ? 'bg-red-500 border-red-400 text-white animate-pulse shadow-lg shadow-red-500/20'
                : !activeFile
                  ? 'bg-orange-500/10 border-orange-500/30 text-orange-500 hover:bg-orange-500/20'
                  : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-500 hover:bg-emerald-500/20'
            }`}
            title="Actualiser la connexion réelle à AutoCAD"
          >
            <RefreshCw size={14} className={!isConnected ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>
    </header>
  );
};

export default Header;
