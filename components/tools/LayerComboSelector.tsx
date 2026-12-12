import React, { useState, useRef, useEffect, useMemo } from 'react';
import { ChevronDown, RefreshCw, Search, Layers, Plus } from 'lucide-react';
import { aciHex } from '../../utils/blockHighlightColors';
import { hasWildcards, matchesWildcard, splitWildcardPatterns } from '../../utils/wildcardMatch';

export interface SelectableLayerItem {
  name: string;
  color?: string;
  linetype?: string;
  visible?: boolean;
  isFrozen?: boolean;
}

interface LayerComboSelectorProps {
  value: string;
  onChange: (nextLayer: string) => void;
  layers: SelectableLayerItem[];
  onRefresh?: () => void;
  isRefreshing?: boolean;
  placeholder?: string;
  inputClassName?: string;
  showNewBadge?: boolean;
  allowCreate?: boolean;
}

function resolveLayerColor(color?: string): string {
  if (!color) return '#94a3b8';
  if (color.startsWith('#') || color.startsWith('rgb') || color.startsWith('hsl')) return color;
  const idx = parseInt(color, 10);
  if (!Number.isNaN(idx)) {
    if (idx === 7) return '#94a3b8';
    return aciHex(idx);
  }
  return '#94a3b8';
}

const LayerComboSelector: React.FC<LayerComboSelectorProps> = ({
  value,
  onChange,
  layers,
  onRefresh,
  isRefreshing = false,
  placeholder = 'Nom du calque (existant ou nouveau)...',
  inputClassName = '',
  showNewBadge = true,
  allowCreate,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [filterByInput, setFilterByInput] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const canCreateNewLayer = allowCreate ?? showNewBadge;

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

  const normalizedLayers = useMemo(() => {
    const map = new Map<string, SelectableLayerItem>();
    map.set('0', { name: '0', color: '7', visible: true });
    for (const item of layers) {
      if (!item?.name) continue;
      map.set(item.name, item);
    }
    return Array.from(map.values()).sort((a, b) => {
      if (a.name === '0') return -1;
      if (b.name === '0') return 1;
      return a.name.localeCompare(b.name);
    });
  }, [layers]);

  const trimmed = value.trim();
  const isPatternExpression =
    hasWildcards(trimmed) ||
    splitWildcardPatterns(trimmed, { multiPattern: true, allowOrKeyword: true }).length > 1;

  const isExistingLayer = useMemo(
    () => normalizedLayers.some((l) => l.name.toLowerCase() === trimmed.toLowerCase()),
    [normalizedLayers, trimmed]
  );

  const filteredLayers = useMemo(() => {
    const q = filterByInput ? trimmed : '';
    if (!q) return normalizedLayers;
    return normalizedLayers.filter((l) =>
      matchesWildcard(l.name, q, { multiPattern: true, allowOrKeyword: true })
    );
  }, [normalizedLayers, trimmed, filterByInput]);

  return (
    <div ref={containerRef} className="relative space-y-1">
      <div className="flex gap-1.5">
        <div className="relative flex-1 min-w-0">
          <input
            value={value}
            onFocus={() => {
              setFilterByInput(Boolean(trimmed && isPatternExpression));
              setIsOpen(true);
            }}
            onChange={(e) => {
              onChange(e.target.value);
              setFilterByInput(true);
              setIsOpen(true);
            }}
            className={`${inputClassName || 'w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-500'} pr-8`}
            placeholder={placeholder}
          />
          <button
            type="button"
            onClick={() => {
              setFilterByInput(false);
              setIsOpen((prev) => !prev);
            }}
            aria-label="Afficher la liste des calques"
            className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-emerald-500 transition-colors rounded"
          >
            <ChevronDown size={14} className={`transition-transform ${isOpen ? 'rotate-180' : ''}`} />
          </button>

          {isOpen && (
            <div className="absolute left-0 right-0 mt-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-2xl z-50 overflow-hidden min-w-[240px]">
              <div className="px-3 py-2 bg-slate-50 dark:bg-slate-950/70 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                  <Search size={11} className="text-emerald-500" />
                  <span className="tabular-nums">
                    {filteredLayers.length} calque{filteredLayers.length > 1 ? 's' : ''}
                  </span>
                </div>
                {filterByInput && trimmed ? (
                  <button
                    type="button"
                    onClick={() => setFilterByInput(false)}
                    className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400 hover:underline whitespace-nowrap"
                  >
                    Tout voir
                  </button>
                ) : (
                  <span className="text-[10px] font-mono text-slate-400 truncate">
                    *xx* · , ; ou
                  </span>
                )}
              </div>

              <div className="max-h-52 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/60">
                {canCreateNewLayer && trimmed && !isExistingLayer && !isPatternExpression && (
                  <button
                    type="button"
                    onClick={() => {
                      onChange(trimmed);
                      setIsOpen(false);
                      setFilterByInput(false);
                    }}
                    className="w-full px-3 py-2 text-left flex items-center justify-between gap-2 bg-amber-500/10 hover:bg-amber-500/15 text-amber-700 dark:text-amber-300 transition-colors"
                  >
                    <span className="flex items-center gap-2 text-xs font-mono font-semibold truncate">
                      <Plus size={12} className="shrink-0" />
                      Utiliser « {trimmed} » (nouveau calque)
                    </span>
                  </button>
                )}

                {filteredLayers.length === 0 && (
                  <div className="px-3 py-3 text-center space-y-1">
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Aucun calque correspondant à « {trimmed} ».
                    </p>
                    {!canCreateNewLayer && (
                      <p className="text-[10px] font-mono text-slate-400">
                        Astuce : *mot*, mot*, *mot ou *a*, *b*
                      </p>
                    )}
                  </div>
                )}

                {filteredLayers.map((layer) => {
                  const isSelected = layer.name.toLowerCase() === trimmed.toLowerCase();
                  return (
                    <button
                      key={layer.name}
                      type="button"
                      onClick={() => {
                        onChange(layer.name);
                        setIsOpen(false);
                        setFilterByInput(false);
                      }}
                      className={`w-full px-3 py-2 text-left flex items-center justify-between gap-2 transition-colors ${
                        isSelected
                          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/70 text-slate-800 dark:text-slate-200'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        <span
                          className="w-2.5 h-2.5 rounded-sm border border-slate-300 dark:border-slate-700 shrink-0"
                          style={{ backgroundColor: resolveLayerColor(layer.color) }}
                        />
                        <Layers size={12} className="shrink-0 text-slate-400" />
                        <span className="text-xs font-mono truncate">{layer.name}</span>
                      </div>
                      {layer.visible === false && (
                        <span className="text-[10px] text-slate-400 shrink-0">Masqué</span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {onRefresh && (
          <button
            type="button"
            onClick={onRefresh}
            disabled={isRefreshing}
            className="p-2 bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl hover:text-emerald-500 hover:border-emerald-500 transition-all disabled:opacity-50 shrink-0"
            title="Actualiser les calques depuis AutoCAD"
          >
            <RefreshCw size={15} className={isRefreshing ? 'animate-spin text-emerald-500' : ''} />
          </button>
        )}
      </div>

      {showNewBadge && trimmed && !isExistingLayer && (
        <p className="text-[11px] text-amber-600 dark:text-amber-400 flex items-center gap-1">
          <Plus size={11} className="shrink-0" />
          Nouveau calque « {trimmed} » — créé automatiquement dans AutoCAD
        </p>
      )}
    </div>
  );
};

export default LayerComboSelector;
