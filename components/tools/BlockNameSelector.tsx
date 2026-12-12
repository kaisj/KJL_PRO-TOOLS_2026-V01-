import React, { useState, useRef, useEffect, useMemo } from 'react';
import { ChevronDown, RefreshCw, Search, Box } from 'lucide-react';
import { matchesWildcard } from '../../utils/wildcardMatch';

export interface SelectableBlockItem {
  name: string;
  count?: number;
  type?: 'Static' | 'Dynamic' | string;
}

interface BlockNameSelectorProps {
  value: string;
  onChange: (nextName: string) => void;
  blocks: SelectableBlockItem[];
  onRefresh: () => void;
  isRefreshing?: boolean;
  placeholder?: string;
  refreshTitle?: string;
  inputClassName?: string;
}

const BlockNameSelector: React.FC<BlockNameSelectorProps> = ({
  value,
  onChange,
  blocks,
  onRefresh,
  isRefreshing = false,
  placeholder = 'Nom du bloc...',
  refreshTitle = 'Scanner les blocs du dessin (Block Counter)',
  inputClassName = '',
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [filterByInput, setFilterByInput] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onOutsideClick = (ev: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(ev.target as Node)) {
        setIsOpen(false);
        setFilterByInput(false);
      }
    };
    document.addEventListener('mousedown', onOutsideClick);
    return () => document.removeEventListener('mousedown', onOutsideClick);
  }, []);

  const filteredBlocks = useMemo(() => {
    const q = filterByInput ? value.trim() : '';
    if (!q) return blocks;
    return blocks.filter((b) =>
      matchesWildcard(b.name, q, { multiPattern: true, allowOrKeyword: true })
    );
  }, [blocks, value, filterByInput]);

  return (
    <div ref={containerRef} className="relative flex gap-1.5">
      <div className="relative flex-1 min-w-0">
        <input
          value={value}
          onFocus={() => {
            setFilterByInput(value.includes('*') || value.includes('?') || /[,;|]|\s+ou\s+/i.test(value));
            setIsOpen(true);
          }}
          onChange={(e) => {
            onChange(e.target.value);
            setFilterByInput(true);
            setIsOpen(true);
          }}
          className={`${inputClassName} pr-8`}
          placeholder={placeholder}
        />
        <button
          type="button"
          onClick={() => {
            setFilterByInput(false);
            setIsOpen((prev) => !prev);
          }}
          aria-label="Afficher la liste des blocs"
          className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-emerald-500 transition-colors rounded"
        >
          <ChevronDown size={14} className={`transition-transform ${isOpen ? 'rotate-180' : ''}`} />
        </button>

        {isOpen && (
          <div className="absolute left-0 right-0 mt-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl z-50 overflow-hidden min-w-[260px]">
            <div className="px-3 py-2 bg-slate-50 dark:bg-slate-950/70 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                <Search size={11} className="text-emerald-500" />
                <span className="tabular-nums">
                  {filteredBlocks.length} bloc{filteredBlocks.length > 1 ? 's' : ''} du dessin
                </span>
              </div>
              {filterByInput && value.trim() ? (
                <button
                  type="button"
                  onClick={() => setFilterByInput(false)}
                  className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400 hover:underline"
                >
                  Tout voir
                </button>
              ) : (
                <span className="text-[10px] font-mono text-slate-400">
                  *xx* · , ; ou
                </span>
              )}
            </div>

            {filteredBlocks.length > 0 ? (
              <div className="max-h-60 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/60">
                {filteredBlocks.map((b) => {
                  const isSelected = b.name === value;
                  return (
                    <button
                      key={b.name}
                      type="button"
                      onClick={() => {
                        onChange(b.name);
                        setIsOpen(false);
                        setFilterByInput(false);
                      }}
                      title={b.name}
                      className={`w-full px-3 py-2 text-left flex items-center justify-between gap-2 transition-colors ${
                        isSelected
                          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/70 text-slate-800 dark:text-slate-200'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        <Box size={12} className="shrink-0 text-emerald-500/80" />
                        <span className="text-[11px] font-mono font-semibold truncate">
                          {b.name}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {typeof b.count === 'number' && (
                          <span className="text-[10px] font-mono font-black text-emerald-600 dark:text-emerald-400 px-1.5 py-0.5 rounded bg-emerald-500/10">
                            {b.count}
                          </span>
                        )}
                        {b.type && (
                          <span
                            className={`text-[8px] font-black uppercase px-1.5 py-0.5 rounded ${
                              b.type === 'Dynamic'
                                ? 'bg-cyan-500/15 text-cyan-600 dark:text-cyan-400'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            {b.type === 'Dynamic' ? 'DYN' : 'STATIC'}
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="px-3 py-4 text-center space-y-1.5">
                <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  {blocks.length === 0
                    ? 'Aucun bloc scanné pour ce dessin.'
                    : `Aucun bloc correspondant à « ${value} ».`}
                </p>
                {blocks.length === 0 && (
                  <button
                    type="button"
                    onClick={onRefresh}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-[10px] font-black uppercase hover:bg-emerald-500 hover:text-white transition-all"
                  >
                    <RefreshCw size={11} className={isRefreshing ? 'animate-spin' : ''} />
                    Scanner les blocs
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      <button
        type="button"
        onClick={onRefresh}
        disabled={isRefreshing}
        className="p-2 bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl hover:text-emerald-500 hover:border-emerald-500 transition-all disabled:opacity-50 shrink-0"
        title={refreshTitle}
      >
        <RefreshCw size={15} className={isRefreshing ? 'animate-spin text-emerald-500' : ''} />
      </button>
    </div>
  );
};

export default BlockNameSelector;
