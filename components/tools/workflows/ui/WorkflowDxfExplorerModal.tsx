import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Filter,
  Plus,
  Search,
  Shapes,
  Sparkles,
  Terminal,
  X,
} from 'lucide-react';
import BlockNameSelector, { type SelectableBlockItem } from '../../BlockNameSelector';
import LayerComboSelector, { type SelectableLayerItem } from '../../LayerComboSelector';
import {
  buildEntityLispSnippet,
  CAD_ENTITY_CATALOG,
  CAD_ENTITY_CATEGORIES,
  entityTypeToDxf,
  entityTypeToQSelectName,
  getCadEntityDetails,
  getEntityDefaultSearchTarget,
} from '../cadEntities';
import type { WorkflowNode, WorkflowNodeType } from '../workflowTypes';
import { DxfEntityGlyph } from './DxfEntityGlyph';

export const COMPATIBLE_DXF_NODE_TYPES = new Set<WorkflowNodeType>([
  'source_query_entities',
  'source_search_cad',
  'source_select_cad',
  'logic_filter',
]);

export interface DxfExplorerApplyPayload {
  entityType: string;
  label: string;
  layer: string;
  pattern: string;
  maxResults: number;
  nativeColor: string;
  searchTarget: string;
}

interface WorkflowDxfExplorerModalProps {
  open: boolean;
  initialEntity?: string;
  activeNode?: WorkflowNode | null;
  drawingLayers: SelectableLayerItem[];
  drawingBlocks: SelectableBlockItem[];
  isRefreshingContext: boolean;
  onRefreshLayers: () => void;
  onRefreshBlocks: () => void;
  onApplyToActiveNode?: (payload: DxfExplorerApplyPayload) => void;
  onCreateNode: (type: 'source_query_entities' | 'source_search_cad', payload: DxfExplorerApplyPayload) => void;
  onTestPrompt?: (prompt: string) => void;
  onClose: () => void;
}

const ACI_PRESETS = [
  { code: '1', label: 'Rouge', swatch: 'bg-red-500' },
  { code: '2', label: 'Jaune', swatch: 'bg-amber-400' },
  { code: '3', label: 'Vert', swatch: 'bg-emerald-500' },
  { code: '4', label: 'Cyan', swatch: 'bg-cyan-400' },
  { code: '5', label: 'Bleu', swatch: 'bg-blue-500' },
  { code: '6', label: 'Magenta', swatch: 'bg-fuchsia-500' },
];

export const WorkflowDxfExplorerModal: React.FC<WorkflowDxfExplorerModalProps> = ({
  open,
  initialEntity,
  activeNode,
  drawingLayers,
  drawingBlocks,
  isRefreshingContext,
  onRefreshLayers,
  onRefreshBlocks,
  onApplyToActiveNode,
  onCreateNode,
  onTestPrompt,
  onClose,
}) => {
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [selectedValue, setSelectedValue] = useState<string>('BLOCK');

  // Direct configuration fields for the currently inspected geometry type
  const [layer, setLayer] = useState('');
  const [pattern, setPattern] = useState('');
  const [maxResults, setMaxResults] = useState<number>(500);
  const [nativeColor, setNativeColor] = useState('');
  const [copiedLisp, setCopiedLisp] = useState(false);

  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const requested = String(initialEntity || '').trim().toUpperCase();
    const match = CAD_ENTITY_CATALOG.find((e) => e.value === requested);
    if (match) {
      setSelectedValue(match.value);
      setSelectedCategory('ALL');
    } else if (!CAD_ENTITY_CATALOG.some((e) => e.value === selectedValue)) {
      setSelectedValue('BLOCK');
    }
    setSearch('');
    setCopiedLisp(false);

    // Pre-hydrate config fields from compatible active node when opening
    if (activeNode && COMPATIBLE_DXF_NODE_TYPES.has(activeNode.type)) {
      const cfg = activeNode.config || {};
      setLayer(String(cfg.layer || cfg.layerPattern || ''));
      setPattern(String(cfg.blockName || cfg.query || cfg.blockPattern || ''));
      const filters =
        cfg.filters && typeof cfg.filters === 'object'
          ? (cfg.filters as Record<string, unknown>)
          : {};
      const cfgMax = Number(cfg.maxResults ?? filters.maxResults);
      setMaxResults(Number.isFinite(cfgMax) && cfgMax > 0 ? cfgMax : 500);
      setNativeColor(String(cfg.nativeColor || ''));
    }

    window.requestAnimationFrame(() => searchInputRef.current?.focus());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialEntity]);

  const filteredEntities = useMemo(() => {
    const q = search
      .trim()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();

    return CAD_ENTITY_CATALOG.filter((entity) => {
      if (selectedCategory !== 'ALL' && entity.category !== selectedCategory) {
        return false;
      }
      if (!q) return true;
      const details = getCadEntityDetails(entity.value);
      const haystack = [
        entity.value,
        entity.label,
        entity.category,
        ...entity.dxf,
        ...entity.aliases,
        details.description,
        ...details.dxfGroups.map((g) => `${g.code} ${g.label}`),
      ]
        .join(' ')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [search, selectedCategory]);

  const selectedEntity = useMemo(
    () =>
      CAD_ENTITY_CATALOG.find((e) => e.value === selectedValue) ||
      filteredEntities[0] ||
      CAD_ENTITY_CATALOG[0],
    [selectedValue, filteredEntities]
  );

  const details = useMemo(() => getCadEntityDetails(selectedEntity.value), [selectedEntity.value]);

  const lispSnippet = useMemo(
    () =>
      buildEntityLispSnippet(selectedEntity.value, {
        layer,
        pattern: details.patternLabel ? pattern : '',
        color: nativeColor,
      }),
    [selectedEntity.value, layer, pattern, nativeColor, details.patternLabel]
  );

  const currentPayload = useMemo<DxfExplorerApplyPayload>(
    () => ({
      entityType: selectedEntity.value,
      label: selectedEntity.label.replace(/\s*\([^)]*\)\s*$/, ''),
      layer: layer.trim(),
      pattern: details.patternLabel ? pattern.trim() : '',
      maxResults: Math.max(1, Math.min(10000, Number(maxResults) || 500)),
      nativeColor: nativeColor.trim(),
      searchTarget: getEntityDefaultSearchTarget(selectedEntity.value),
    }),
    [selectedEntity, layer, pattern, maxResults, nativeColor, details.patternLabel]
  );

  const canApplyToActive = Boolean(
    activeNode && onApplyToActiveNode && COMPATIBLE_DXF_NODE_TYPES.has(activeNode.type)
  );

  const customPromptPreview = useMemo(() => {
    const baseName = selectedEntity.value === 'ALL'
      ? 'tout'
      : selectedEntity.label.replace(/\s*\([^)]*\)\s*$/, '').toLowerCase();
    const parts: string[] = [`chercher ${baseName}`];
    if (details.patternLabel && pattern.trim()) {
      parts.push(`"${pattern.trim()}"`);
    }
    if (layer.trim()) {
      parts.push(`sur le calque ${layer.trim()}`);
    }
    if (nativeColor.trim()) {
      const preset = ACI_PRESETS.find((c) => c.code === nativeColor.trim());
      parts.push(`et colorer en ${preset ? preset.label.toLowerCase() : `couleur ${nativeColor.trim()}`}`);
    }
    return layer.trim() || pattern.trim() || nativeColor.trim()
      ? parts.join(' ')
      : details.promptExample;
  }, [selectedEntity, details, pattern, layer, nativeColor]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        if (filteredEntities.length === 0) return;
        e.preventDefault();
        const idx = filteredEntities.findIndex((x) => x.value === selectedEntity.value);
        const delta = e.key === 'ArrowDown' ? 1 : -1;
        const nextIdx = (Math.max(0, idx) + delta + filteredEntities.length) % filteredEntities.length;
        setSelectedValue(filteredEntities[nextIdx].value);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, filteredEntities, selectedEntity.value, onClose]);

  if (!open) return null;

  const handleCopyLisp = async () => {
    try {
      await navigator.clipboard?.writeText(lispSnippet);
      setCopiedLisp(true);
      window.setTimeout(() => setCopiedLisp(false), 1500);
    } catch {
      // Clipboard blocked in sandboxed iframe
    }
  };

  const handleResetFilters = () => {
    setLayer('');
    setPattern('');
    setMaxResults(500);
    setNativeColor('');
  };

  return (
    <div
      className="fixed inset-0 z-[175] flex items-center justify-center bg-slate-950/55 backdrop-blur-[2px] p-4"
      onMouseDown={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Bibliothèque d’entités DXF"
        onMouseDown={(e) => e.stopPropagation()}
        className="w-full max-w-5xl h-[84vh] max-h-[780px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl overflow-hidden flex flex-col"
      >
        {/* Header */}
        <div className="shrink-0 px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/70 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Shapes size={18} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white leading-tight truncate">
                Bibliothèque d’entités DXF
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                {CAD_ENTITY_CATALOG.length} familles géométriques · {CAD_ENTITY_CATEGORIES.length} catégories · AutoCAD DXF
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 flex-1 sm:flex-initial justify-end">
            <div className="relative w-full sm:w-72">
              <Search
                size={14}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
              />
              <input
                ref={searchInputRef}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filtrer par nom, DXF, alias ou code…"
                className="w-full pl-8 pr-8 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-emerald-500"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  aria-label="Effacer la recherche"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                >
                  <X size={13} />
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fermer l’explorateur DXF"
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-800 dark:hover:text-slate-100 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors shrink-0"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {/* Body: 2-column master/detail */}
        <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-hidden">
          {/* Left rail: Category filter + Entity list */}
          <aside className="w-full md:w-[310px] shrink-0 border-b md:border-b-0 md:border-r border-slate-200 dark:border-slate-800 flex flex-col min-h-0 max-h-[38vh] md:max-h-none bg-slate-50/40 dark:bg-slate-950/30">
            {/* Interactive category filter buttons */}
            <div className="shrink-0 p-2.5 border-b border-slate-200/80 dark:border-slate-800 flex gap-1 overflow-x-auto md:flex-wrap">
              <button
                type="button"
                onClick={() => setSelectedCategory('ALL')}
                className={`px-2 py-1 rounded-md text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                  selectedCategory === 'ALL'
                    ? 'bg-emerald-600 text-white'
                    : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-emerald-500'
                }`}
              >
                Toutes ({CAD_ENTITY_CATALOG.length})
              </button>
              {CAD_ENTITY_CATEGORIES.filter((c) => c.category !== 'Tous').map((grp) => {
                const active = selectedCategory === grp.category;
                return (
                  <button
                    key={grp.category}
                    type="button"
                    onClick={() => setSelectedCategory(grp.category)}
                    className={`px-2 py-1 rounded-md text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                      active
                        ? 'bg-emerald-600 text-white'
                        : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-emerald-500'
                    }`}
                  >
                    {grp.category.split('&')[0].trim()} ({grp.items.length})
                  </button>
                );
              })}
            </div>

            {/* Entity list */}
            <div className="flex-1 overflow-y-auto p-1.5 space-y-0.5">
              {filteredEntities.length === 0 ? (
                <div className="px-4 py-8 text-center space-y-2">
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Aucune entité DXF ne correspond à « {search} ».
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setSearch('');
                      setSelectedCategory('ALL');
                    }}
                    className="text-xs font-medium text-emerald-600 dark:text-emerald-400 hover:underline"
                  >
                    Réinitialiser les filtres
                  </button>
                </div>
              ) : (
                filteredEntities.map((entity) => {
                  const isSelected = entity.value === selectedEntity.value;
                  const cleanTitle = entity.label.replace(/\s*\([^)]*\)\s*$/, '');
                  return (
                    <button
                      key={entity.value}
                      type="button"
                      onClick={() => setSelectedValue(entity.value)}
                      className={`w-full px-2.5 py-2 rounded-lg flex items-center gap-2.5 text-left transition-colors ${
                        isSelected
                          ? 'bg-emerald-500/12 text-slate-900 dark:text-white border border-emerald-500/40'
                          : 'border border-transparent text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/60'
                      }`}
                    >
                      <span
                        className={`w-8 h-8 rounded-md flex items-center justify-center shrink-0 border ${
                          isSelected
                            ? 'bg-white dark:bg-slate-900 border-emerald-500/50 text-emerald-600 dark:text-emerald-400'
                            : 'bg-white dark:bg-slate-900 border-slate-200/80 dark:border-slate-800 text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        <DxfEntityGlyph entityType={entity.value} size={18} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-medium truncate leading-snug">{cleanTitle}</p>
                        <p className="text-[10.5px] font-mono text-slate-400 dark:text-slate-500 truncate">
                          {entity.dxf[0]}
                          {entity.dxf.length > 1 ? ` +${entity.dxf.length - 1}` : ''}
                        </p>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </aside>

          {/* Right pane: Preview + Direct Configurator + Technical Reference */}
          <main className="flex-1 min-w-0 overflow-y-auto flex flex-col">
            {/* Blueprint preview header */}
            <div className="p-5 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center gap-4">
              <div className="w-20 h-20 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 bg-[linear-gradient(to_right,rgba(148,163,184,0.16)_1px,transparent_1px),linear-gradient(to_bottom,rgba(148,163,184,0.16)_1px,transparent_1px)] bg-[size:16px_16px] flex items-center justify-center shrink-0 text-emerald-600 dark:text-emerald-400">
                <DxfEntityGlyph entityType={selectedEntity.value} size={46} />
              </div>
              <div className="min-w-0 flex-1 space-y-1.5">
                <h3 className="text-lg font-semibold text-slate-900 dark:text-white leading-tight">
                  {selectedEntity.label.replace(/\s*\([^)]*\)\s*$/, '')}
                </h3>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11.5px] text-slate-500 dark:text-slate-400">
                  <span>{selectedEntity.category}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono text-slate-700 dark:text-slate-300">
                    {entityTypeToDxf(selectedEntity.value)}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>_QSELECT : {entityTypeToQSelectName(selectedEntity.value)}</span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed max-w-2xl">
                  {details.description}
                </p>
              </div>
            </div>

            {/* Direct configuration form */}
            <div className="p-5 border-b border-slate-200 dark:border-slate-800 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                  Configuration directe de sélection
                </h4>
                {(layer || pattern || nativeColor || maxResults !== 500) && (
                  <button
                    type="button"
                    onClick={handleResetFilters}
                    className="text-[11px] text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:underline"
                  >
                    Réinitialiser
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                    Calque cible (vide = tous)
                  </label>
                  <LayerComboSelector
                    value={layer}
                    onChange={setLayer}
                    layers={drawingLayers}
                    onRefresh={onRefreshLayers}
                    isRefreshing={isRefreshingContext}
                    showNewBadge={false}
                    allowCreate={false}
                    placeholder="Ex: *VRD*, AXES ou vide"
                  />
                </div>

                {details.patternLabel ? (
                  <div>
                    <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                      {details.patternLabel}
                    </label>
                    {selectedEntity.value === 'BLOCK' ? (
                      <BlockNameSelector
                        value={pattern}
                        onChange={setPattern}
                        blocks={drawingBlocks}
                        onRefresh={onRefreshBlocks}
                        isRefreshing={isRefreshingContext}
                        inputClassName="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-500"
                        placeholder={details.patternPlaceholder}
                      />
                    ) : (
                      <input
                        value={pattern}
                        onChange={(e) => setPattern(e.target.value)}
                        placeholder={details.patternPlaceholder}
                        className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-500"
                      />
                    )}
                  </div>
                ) : (
                  <div>
                    <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                      Limite d’entités lues
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={10000}
                      value={maxResults}
                      onChange={(e) => setMaxResults(Number(e.target.value) || 500)}
                      className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs font-mono tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                )}

                {details.patternLabel && (
                  <div>
                    <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                      Limite d’entités lues
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={10000}
                      value={maxResults}
                      onChange={(e) => setMaxResults(Number(e.target.value) || 500)}
                      className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs font-mono tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                    Couleur native ACI (optionnel)
                  </label>
                  <div className="flex items-center gap-1.5">
                    <input
                      value={nativeColor}
                      onChange={(e) => setNativeColor(e.target.value)}
                      placeholder="1–255"
                      className="w-20 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-2 text-xs font-mono tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-500"
                    />
                    <div className="flex items-center gap-1">
                      {ACI_PRESETS.map((c) => {
                        const active = nativeColor.trim() === c.code;
                        return (
                          <button
                            key={c.code}
                            type="button"
                            onClick={() => setNativeColor(active ? '' : c.code)}
                            title={`ACI ${c.code} · ${c.label}`}
                            className={`w-6 h-6 rounded-md border flex items-center justify-center transition-colors ${
                              active
                                ? 'border-slate-900 dark:border-white bg-slate-200/70 dark:bg-slate-700'
                                : 'border-slate-200 dark:border-slate-700 hover:border-slate-400'
                            }`}
                          >
                            <span className={`w-3 h-3 rounded-sm ${c.swatch}`} />
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>

              {/* Live AutoLISP Preview */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                    <Terminal size={12} className="text-sky-500" />
                    Expression AutoLISP générée
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyLisp}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:border-sky-500 transition-colors"
                  >
                    {copiedLisp ? (
                      <>
                        <Check size={12} className="text-emerald-500" />
                        Copié
                      </>
                    ) : (
                      <>
                        <Copy size={12} />
                        Copier LISP
                      </>
                    )}
                  </button>
                </div>
                <pre className="p-3 rounded-lg bg-slate-950 border border-slate-800 text-[11.5px] font-mono text-emerald-300 overflow-x-auto whitespace-pre-wrap break-all">
                  {lispSnippet}
                </pre>
              </div>

              {/* Primary interactive actions */}
              <div className="flex flex-wrap items-center gap-2 pt-1">
                {canApplyToActive && activeNode && (
                  <button
                    type="button"
                    onClick={() => {
                      onApplyToActiveNode?.(currentPayload);
                      onClose();
                    }}
                    className="px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors"
                  >
                    <Filter size={13} />
                    Appliquer à « {activeNode.label} »
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    onCreateNode('source_query_entities', currentPayload);
                    onClose();
                  }}
                  className={`px-3.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                    canApplyToActive
                      ? 'border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 hover:border-emerald-500'
                      : 'bg-emerald-600 hover:bg-emerald-500 text-white'
                  }`}
                >
                  <Plus size={13} />
                  Créer nœud Requête
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onCreateNode('source_search_cad', currentPayload);
                    onClose();
                  }}
                  className="px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 hover:border-sky-500 text-xs font-medium flex items-center gap-1.5 whitespace-nowrap transition-colors"
                >
                  <Search size={13} className="text-sky-500" />
                  Créer nœud Recherche
                </button>

                {onTestPrompt && (
                  <button
                    type="button"
                    onClick={() => {
                      onTestPrompt(customPromptPreview);
                      onClose();
                    }}
                    title={`Envoyer vers la barre NLP : « ${customPromptPreview} »`}
                    className="px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-emerald-500 text-xs font-medium flex items-center gap-1.5 whitespace-nowrap transition-colors"
                  >
                    <Sparkles size={13} className="text-emerald-500" />
                    Tester dans NLP
                  </button>
                )}
              </div>
            </div>

            {/* Technical reference: DXF Group Codes */}
            <div className="p-5 border-b border-slate-200 dark:border-slate-800 space-y-2.5">
              <h4 className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                Codes de groupe DXF
              </h4>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
                      <th className="py-1.5 pr-4 font-medium w-20">Code</th>
                      <th className="py-1.5 pr-4 font-medium">Rôle</th>
                      <th className="py-1.5 font-medium">Exemple</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                    {details.dxfGroups.map((g) => (
                      <tr key={g.code}>
                        <td className="py-2 pr-4 font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                          {g.code}
                        </td>
                        <td className="py-2 pr-4 text-slate-700 dark:text-slate-200">{g.label}</td>
                        <td className="py-2 font-mono text-slate-500 dark:text-slate-400">
                          {g.example}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Properties & NLP Aliases */}
            <div className="p-5 grid grid-cols-1 sm:grid-cols-2 gap-6">
              <div className="space-y-1.5">
                <h4 className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                  Propriétés géométriques
                </h4>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {details.properties.join(' · ')}
                </p>
              </div>
              <div className="space-y-1.5">
                <h4 className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                  Alias NLP reconnus (FR / EN)
                </h4>
                <p className="text-xs font-mono text-slate-600 dark:text-slate-300 leading-relaxed">
                  {selectedEntity.aliases.join(' · ')}
                </p>
              </div>
            </div>
          </main>
        </div>
      </div>
    </div>
  );
};
