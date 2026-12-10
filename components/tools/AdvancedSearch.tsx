import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Box,
  ChevronLeft,
  ChevronRight,
  Crosshair,
  Download,
  FileText,
  Layers,
  Link2,
  Loader2,
  MapPin,
  Monitor,
  Radar,
  Ruler,
  Search,
  Table2,
  Tag,
  Type,
  X,
} from 'lucide-react';
import { CADService } from '../../bridge';
import { useToast } from '../ToastContext';
import BlockThumbnail from '../BlockThumbnail';

export type SearchCategory =
  | 'text'
  | 'mtext'
  | 'block'
  | 'attribute'
  | 'mleader'
  | 'dimension'
  | 'table'
  | 'nested';

export interface DrawingEntityBounds {
  minX: number;
  minY: number;
  minZ?: number;
  maxX: number;
  maxY: number;
  maxZ?: number;
}

export interface DrawingSearchResultItem {
  id: string;
  handle: string;
  category: SearchCategory;
  categoryLabel: string;
  matchedText: string;
  context: string;
  entityType: string;
  layer: string;
  layoutName: string;
  isModelSpace: boolean;
  x: number;
  y: number;
  z: number;
  blockName?: string | null;
  blockPreviewKey?: string | null;
  isXref?: boolean;
  xrefName?: string | null;
  xrefHandleChain?: string[] | null;
  bounds?: DrawingEntityBounds;
}

interface SearchResponse {
  success: boolean;
  query: string;
  document: string;
  totalScanned: number;
  totalMatches: number;
  truncated: boolean;
  includeXrefs?: boolean;
  xrefsScanned?: number;
  categoryCounts: Record<string, number>;
  layers: string[];
  results: DrawingSearchResultItem[];
  error?: string;
}

interface AdvancedSearchProps {
  activeFile: string;
  isConnected: boolean;
}

const CATEGORY_META: Array<{
  id: SearchCategory;
  label: string;
  icon: React.ReactNode;
}> = [
  { id: 'text', label: 'Textes', icon: <Type size={14} /> },
  { id: 'mtext', label: 'MText', icon: <FileText size={14} /> },
  { id: 'block', label: 'Blocs', icon: <Box size={14} /> },
  { id: 'attribute', label: 'Attributs', icon: <Tag size={14} /> },
  { id: 'mleader', label: 'Repères', icon: <MapPin size={14} /> },
  { id: 'dimension', label: 'Cotations', icon: <Ruler size={14} /> },
  { id: 'table', label: 'Tableaux', icon: <Table2 size={14} /> },
  { id: 'nested', label: 'Dans blocs', icon: <Radar size={14} /> },
];

function getCategoryIcon(category: SearchCategory): React.ReactNode {
  return CATEGORY_META.find((c) => c.id === category)?.icon ?? <Search size={14} />;
}

function renderHighlightedText(text: string, query: string, caseSensitive: boolean): React.ReactNode {
  const q = query.trim();
  if (!q) return text;

  const haystack = caseSensitive ? text : text.toLowerCase();
  const needle = caseSensitive ? q : q.toLowerCase();
  const parts: React.ReactNode[] = [];
  let cursor = 0;

  while (cursor < text.length) {
    const idx = haystack.indexOf(needle, cursor);
    if (idx === -1) {
      parts.push(text.slice(cursor));
      break;
    }
    if (idx > cursor) {
      parts.push(text.slice(cursor, idx));
    }
    parts.push(
      <mark
        key={`${idx}-${cursor}`}
        className="rounded-sm bg-emerald-500/20 px-0.5 font-semibold text-emerald-800 dark:bg-emerald-400/25 dark:text-emerald-200"
      >
        {text.slice(idx, idx + q.length)}
      </mark>
    );
    cursor = idx + q.length;
  }

  return parts;
}

const INCLUDE_XREFS_STORAGE_KEY = 'kjl.advancedSearch.includeXrefs';
const readIncludeXrefsPreference = (): boolean => {
  try {
    return localStorage.getItem(INCLUDE_XREFS_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
};

const AdvancedSearch: React.FC<AdvancedSearchProps> = ({ activeFile, isConnected }) => {
  const [query, setQuery] = useState('');
  const [lastQuery, setLastQuery] = useState('');
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [exactMatch, setExactMatch] = useState(false);
  const [includeNested, setIncludeNested] = useState(true);
  const [includeXrefs, setIncludeXrefs] = useState<boolean>(readIncludeXrefsPreference);
  const [spaceScope, setSpaceScope] = useState<'all' | 'model' | 'layouts'>('all');
  const [layerFilter, setLayerFilter] = useState('');
  const [bringToFront, setBringToFront] = useState(true);

  const [activeCategory, setActiveCategory] = useState<'all' | SearchCategory>('all');
  const [activeLayerChip, setActiveLayerChip] = useState<string>('all');
  const [sourceFilter, setSourceFilter] = useState<'all' | 'host' | 'xref'>('all');
  const [response, setResponse] = useState<SearchResponse | null>(null);
  const [isSearching, setIsSearching] = useState(false);
  const [zoomingId, setZoomingId] = useState<string | null>(null);
  const [selectedResultId, setSelectedResultId] = useState<string | null>(null);
  const [recentQueries, setRecentQueries] = useState<string[]>([]);

  const { addToast } = useToast();

  const runSearch = async (overrideQuery?: string, overrideIncludeXrefs?: boolean) => {
    const term = (overrideQuery ?? query).trim();
    const effectiveIncludeXrefs = overrideIncludeXrefs ?? includeXrefs;
    if (!term) {
      addToast('Saisissez un texte, un nom de bloc ou une valeur d’attribut à rechercher.', 'error');
      return;
    }
    if (!isConnected) {
      addToast('Connectez AutoCAD à KJL Pro Tools avant de lancer la recherche.', 'error');
      return;
    }

    setIsSearching(true);
    setSelectedResultId(null);
    setActiveCategory('all');
    setActiveLayerChip('all');
    setSourceFilter('all');

    const categoriesToScan: SearchCategory[] = includeNested
      ? ['text', 'mtext', 'block', 'attribute', 'mleader', 'dimension', 'table', 'nested']
      : ['text', 'mtext', 'block', 'attribute', 'mleader', 'dimension', 'table'];

    try {
      const res = (await CADService.searchDrawing({
        query: term,
        caseSensitive,
        exactMatch,
        includeXrefs: effectiveIncludeXrefs,
        spaceScope,
        layerFilter: layerFilter.trim() || undefined,
        categories: categoriesToScan,
        maxResults: 500,
      })) as SearchResponse;

      if (res?.success !== true || !Array.isArray(res.results)) {
        throw new Error(res?.error || 'Le bridge AutoCAD n’a pas renvoyé de résultats.');
      }

      setResponse(res);
      setLastQuery(term);
      setRecentQueries((prev) => [term, ...prev.filter((q) => q !== term)].slice(0, 6));

      if (res.results.length === 0) {
        addToast(`Aucune occurrence trouvée pour « ${term} ».`, 'info');
      } else {
        const xrefSuffix =
          res.includeXrefs && (res.xrefsScanned ?? 0) > 0
            ? ` (${res.xrefsScanned} XRef analysée${(res.xrefsScanned ?? 0) > 1 ? 's' : ''})`
            : '';
        addToast(
          `${res.results.length} occurrence(s) trouvée(s) dans ${res.document || 'le dessin'}${xrefSuffix}.`,
          'success'
        );
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      addToast(`Recherche impossible : ${msg}`, 'error');
    } finally {
      setIsSearching(false);
    }
  };

  const handleToggleIncludeXrefs = () => {
    const next = !includeXrefs;
    setIncludeXrefs(next);
    try {
      localStorage.setItem(INCLUDE_XREFS_STORAGE_KEY, next ? '1' : '0');
    } catch {
      // Storage unavailable
    }
    if (lastQuery && isConnected) {
      void runSearch(lastQuery, next);
    }
  };

  const filteredResults = useMemo(() => {
    if (!response?.results) return [];
    return response.results.filter((item) => {
      if (activeCategory !== 'all' && item.category !== activeCategory) return false;
      if (activeLayerChip !== 'all' && item.layer !== activeLayerChip) return false;
      if (sourceFilter === 'host' && item.isXref) return false;
      if (sourceFilter === 'xref' && !item.isXref) return false;
      return true;
    });
  }, [response, activeCategory, activeLayerChip, sourceFilter]);

  const hasXrefResults = useMemo(
    () => Boolean(response?.results?.some((item) => item.isXref)),
    [response]
  );

  const resultLayers = useMemo(() => {
    if (!response?.results) return [];
    const counts = new Map<string, number>();
    for (const item of response.results) {
      counts.set(item.layer, (counts.get(item.layer) ?? 0) + 1);
    }
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  }, [response]);

  const handleZoomToItem = async (item: DrawingSearchResultItem) => {
    setSelectedResultId(item.id);
    setZoomingId(item.id);
    try {
      const res = await CADService.zoomEntity({
        handle: item.handle,
        expectedDocument: response?.document || activeFile || undefined,
        bringToFront,
        isXref: item.isXref,
        xrefName: item.xrefName,
        xrefHandleChain: item.xrefHandleChain,
        layoutName: item.layoutName,
        bounds: item.bounds,
      });
      if (res?.success !== true) {
        throw new Error(res?.error || 'Zoom AutoCAD refusé.');
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      addToast(`Zoom impossible : ${msg}`, 'error');
    } finally {
      setZoomingId(null);
    }
  };

  const selectedIndex = useMemo(
    () => filteredResults.findIndex((item) => item.id === selectedResultId),
    [filteredResults, selectedResultId]
  );

  const stepOccurrence = (delta: -1 | 1) => {
    if (filteredResults.length === 0) return;
    const nextIndex =
      selectedIndex === -1
        ? delta > 0
          ? 0
          : filteredResults.length - 1
        : (selectedIndex + delta + filteredResults.length) % filteredResults.length;
    const target = filteredResults[nextIndex];
    if (target) {
      void handleZoomToItem(target);
    }
  };

  const handleExportCsv = () => {
    if (filteredResults.length === 0) return;
    const escapeCsv = (value: string | number) => `"${String(value ?? '').replace(/"/g, '""')}"`;
    const headers = ['Catégorie', 'Source', 'Texte trouvé', 'Contexte', 'Calque', 'Espace', 'Handle', 'X', 'Y', 'Z'];
    const lines = [
      headers.join(';'),
      ...filteredResults.map((item) =>
        [
          item.categoryLabel,
          item.isXref ? `XRef : ${item.xrefName || 'Externe'}` : 'Fichier mère',
          item.matchedText,
          item.context,
          item.layer,
          item.layoutName,
          item.handle,
          item.x,
          item.y,
          item.z,
        ]
          .map(escapeCsv)
          .join(';')
      ),
    ];
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `recherche_cad_${(lastQuery || 'export').replace(/[^a-z0-9_-]+/gi, '_')}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <section className="space-y-5">
      {/* Barre de recherche principale + critères */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void runSearch();
          }}
          className="flex flex-col gap-3 lg:flex-row"
        >
          <div className="relative flex-1">
            <Search size={18} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Texte, nom de bloc, attribut… (jokers acceptés : n*, *n, *n*)"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 py-3 pl-11 pr-10 text-sm text-slate-900 placeholder-slate-400 outline-none transition-colors focus:border-emerald-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Effacer le texte"
                className="absolute right-3 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X size={15} />
              </button>
            )}
          </div>

          <button
            type="submit"
            disabled={isSearching || !isConnected || !query.trim()}
            className="inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-emerald-600 px-6 py-3 text-xs font-bold uppercase tracking-wider text-white shadow-sm transition-colors hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isSearching ? <Loader2 size={16} className="animate-spin" /> : <Search size={16} />}
            {isSearching ? 'Analyse du dessin…' : 'Rechercher'}
          </button>
        </form>

        {/* Options de recherche */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setCaseSensitive((v) => !v)}
              className={`whitespace-nowrap shrink-0 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                caseSensitive
                  ? 'border-emerald-500 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                  : 'border-slate-200 bg-slate-50 text-slate-600 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              Aa · Casse
            </button>

            <button
              type="button"
              onClick={() => setExactMatch((v) => !v)}
              className={`whitespace-nowrap shrink-0 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                exactMatch
                  ? 'border-emerald-500 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                  : 'border-slate-200 bg-slate-50 text-slate-600 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              = Texte exact
            </button>

            <button
              type="button"
              onClick={() => setIncludeNested((v) => !v)}
              className={`whitespace-nowrap shrink-0 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                includeNested
                  ? 'border-emerald-500 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                  : 'border-slate-200 bg-slate-50 text-slate-600 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              Blocs imbriqués
            </button>

            <button
              type="button"
              onClick={handleToggleIncludeXrefs}
              aria-pressed={includeXrefs}
              title="Activer ou désactiver l'analyse des références externes (XRef) sans modifier le fichier mère"
              className={`inline-flex whitespace-nowrap shrink-0 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                includeXrefs
                  ? 'border-amber-500 bg-amber-500/15 text-amber-800 dark:text-amber-200'
                  : 'border-slate-200 bg-slate-50 text-slate-600 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <Link2 size={13} />
              Inclure XRef : {includeXrefs ? 'Activé' : 'Désactivé'}
            </button>

            <div className="flex items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-700 dark:bg-slate-950">
              {([
                { id: 'all', label: 'Tout le DWG' },
                { id: 'model', label: 'Objet (Model)' },
                { id: 'layouts', label: 'Présentations' },
              ] as const).map((scope) => (
                <button
                  key={scope.id}
                  type="button"
                  onClick={() => setSpaceScope(scope.id)}
                  className={`whitespace-nowrap shrink-0 rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
                    spaceScope === scope.id
                      ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-white'
                      : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  {scope.label}
                </button>
              ))}
            </div>

            <div className="relative flex items-center">
              <Layers size={13} className="pointer-events-none absolute left-2.5 text-slate-400" />
              <input
                type="text"
                value={layerFilter}
                onChange={(e) => setLayerFilter(e.target.value)}
                placeholder="Calque (C-*, *ANNO*)…"
                className="w-40 rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-7 text-xs text-slate-700 placeholder-slate-400 outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
              />
              {layerFilter && (
                <button
                  type="button"
                  onClick={() => setLayerFilter('')}
                  aria-label="Effacer le filtre de calque"
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-colors"
                >
                  <X size={12} />
                </button>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={() => setBringToFront((v) => !v)}
            title="Active AutoCAD au premier plan automatiquement lors d'un clic sur un résultat"
            className={`inline-flex whitespace-nowrap shrink-0 items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
              bringToFront
                ? 'border-cyan-500 bg-cyan-500/10 text-cyan-700 dark:text-cyan-300'
                : 'border-slate-200 bg-slate-50 text-slate-600 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            <Monitor size={14} />
            AutoCAD au 1er plan : {bringToFront ? 'Oui' : 'Non'}
          </button>
        </div>

        {recentQueries.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span>Récentes :</span>
            {recentQueries.map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => {
                  setQuery(item);
                  void runSearch(item);
                }}
                className="rounded-md px-2 py-0.5 font-medium text-slate-600 underline decoration-slate-300 underline-offset-2 transition-colors hover:text-emerald-600 dark:text-slate-300 dark:decoration-slate-700 dark:hover:text-emerald-400"
              >
                {item}
              </button>
            ))}
          </div>
        )}
      </div>

      {!isConnected && (
        <div className="flex items-center gap-3 rounded-xl border border-amber-300/80 bg-amber-50 px-4 py-3 text-xs text-amber-900 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-200">
          <AlertTriangle size={16} className="shrink-0" />
          <span>AutoCAD n’est pas connecté. Ouvrez un dessin dans AutoCAD pour rechercher et zoomer sur les occurrences.</span>
        </div>
      )}

      {/* État vide initial ou résultats */}
      {!response ? (
        <div className="flex min-h-[340px] flex-col items-center justify-center space-y-3 rounded-2xl border border-dashed border-slate-300 bg-white px-6 text-center dark:border-slate-800 dark:bg-slate-900/40">
          <Crosshair size={40} className="text-emerald-500/45" />
          <div className="max-w-lg">
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Recherche globale dans « {activeFile || 'le dessin actif'} »
            </h3>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              Saisissez un mot, un code équipement, un nom de bloc ou une valeur d’attribut. Cliquez ensuite sur n’importe quelle occurrence de la liste pour centrer et sélectionner l’élément automatiquement dans AutoCAD.
            </p>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {response.truncated && (
            <div className="flex items-center gap-2 rounded-xl border border-amber-300/70 bg-amber-50 px-4 py-2.5 text-xs text-amber-900 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-200">
              <AlertTriangle size={15} className="shrink-0" />
              <span>Affichage plafonné aux 500 premières occurrences. Affinez votre recherche ou filtrez par calque pour voir le reste.</span>
            </div>
          )}

          {/* En-tête résultats + filtres par catégorie */}
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                <span className="font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                  {filteredResults.length}
                </span>
                <span>
                  occurrence{filteredResults.length > 1 ? 's' : ''} affichée{filteredResults.length > 1 ? 's' : ''}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums text-slate-500">
                  {response.totalScanned.toLocaleString()} entité(s) analysée(s)
                </span>
                <span aria-hidden="true">·</span>
                <span className="truncate font-medium text-emerald-700 dark:text-emerald-400">
                  {response.document}
                </span>
                {response.includeXrefs && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1 rounded bg-amber-500/15 px-1.5 py-0.5 font-semibold text-amber-700 dark:text-amber-300">
                      <Link2 size={11} />
                      {response.xrefsScanned ?? 0} XRef
                    </span>
                  </>
                )}
              </div>

              <div className="flex items-center gap-2">
                <div className="flex items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-700 dark:bg-slate-950">
                  <button
                    type="button"
                    onClick={() => stepOccurrence(-1)}
                    disabled={filteredResults.length === 0}
                    title="Occurrence précédente (zoom AutoCAD)"
                    className="inline-flex items-center gap-1 whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-semibold text-slate-600 transition-colors hover:bg-white hover:text-slate-900 disabled:opacity-40 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
                  >
                    <ChevronLeft size={14} /> Précédent
                  </button>
                  <button
                    type="button"
                    onClick={() => stepOccurrence(1)}
                    disabled={filteredResults.length === 0}
                    title="Occurrence suivante (zoom AutoCAD)"
                    className="inline-flex items-center gap-1 whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-semibold text-slate-600 transition-colors hover:bg-white hover:text-slate-900 disabled:opacity-40 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
                  >
                    Suivant <ChevronRight size={14} />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handleExportCsv}
                  disabled={filteredResults.length === 0}
                  className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  <Download size={14} />
                  CSV
                </button>
              </div>
            </div>

            {/* Barre des catégories & calques */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 bg-slate-50/70 px-4 py-2.5 dark:border-slate-800 dark:bg-slate-950/50">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setActiveCategory('all')}
                  className={`whitespace-nowrap shrink-0 rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors ${
                    activeCategory === 'all'
                      ? 'bg-emerald-600 text-white shadow-sm'
                      : 'text-slate-600 hover:bg-slate-200/70 dark:text-slate-400 dark:hover:bg-slate-800'
                  }`}
                >
                  Tous ({response.results.length})
                </button>

                {CATEGORY_META.map((cat) => {
                  const count = response.categoryCounts?.[cat.id] ?? 0;
                  if (count === 0) return null;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setActiveCategory(cat.id)}
                      className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors ${
                        activeCategory === cat.id
                          ? 'bg-emerald-600 text-white shadow-sm'
                          : 'text-slate-600 hover:bg-slate-200/70 dark:text-slate-400 dark:hover:bg-slate-800'
                      }`}
                    >
                      {cat.icon}
                      <span>{cat.label}</span>
                      <span className="font-mono tabular-nums opacity-80">({count})</span>
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {hasXrefResults && (
                  <select
                    value={sourceFilter}
                    onChange={(e) => setSourceFilter(e.target.value as 'all' | 'host' | 'xref')}
                    aria-label="Filtrer par origine (Fichier mère ou XRef)"
                    className="rounded-lg border border-amber-300/70 bg-white px-2.5 py-1 text-xs font-medium text-amber-800 outline-none focus:border-amber-500 dark:border-amber-500/30 dark:bg-slate-900 dark:text-amber-200"
                  >
                    <option value="all">Toutes sources</option>
                    <option value="host">Fichier mère uniquement</option>
                    <option value="xref">XRef uniquement</option>
                  </select>
                )}

                {resultLayers.length > 1 && (
                  <select
                    value={activeLayerChip}
                    onChange={(e) => setActiveLayerChip(e.target.value)}
                    aria-label="Filtrer les résultats par calque"
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                  >
                    <option value="all">Tous les calques ({resultLayers.length})</option>
                    {resultLayers.map(([layerName, count]) => (
                      <option key={layerName} value={layerName}>
                        {layerName} ({count})
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </div>

            {/* Liste des occurrences cliquables */}
            {filteredResults.length === 0 ? (
              <div className="flex min-h-[220px] flex-col items-center justify-center px-6 text-center">
                <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                  Aucune occurrence trouvée pour « {lastQuery} »
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Essayez un terme plus court, désactivez « Texte exact » ou vérifiez le filtre de calque/espace.
                </p>
              </div>
            ) : (
              <div className="max-h-[58vh] divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800/80">
                {filteredResults.map((item) => {
                  const isSelected = selectedResultId === item.id;
                  const isZooming = zoomingId === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => void handleZoomToItem(item)}
                      className={`group flex w-full items-center justify-between gap-4 px-4 py-3 text-left transition-colors ${
                        isSelected
                          ? 'bg-emerald-500/10 dark:bg-emerald-500/15'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                      }`}
                    >
                      <div className="flex min-w-0 flex-1 items-start gap-3">
                        <span
                          className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg overflow-hidden ${
                            isSelected
                              ? 'bg-emerald-600/15 text-emerald-700 ring-1 ring-emerald-500/40 dark:text-emerald-300'
                              : 'bg-slate-100 text-slate-600 group-hover:bg-emerald-500/15 group-hover:text-emerald-700 dark:bg-slate-800 dark:text-slate-300 dark:group-hover:text-emerald-300'
                          }`}
                        >
                          {isZooming ? (
                            <Loader2 size={15} className="animate-spin" />
                          ) : item.blockName ? (
                            <BlockThumbnail
                              blockName={item.blockPreviewKey || item.blockName}
                              docKey={activeFile}
                              iconSize={15}
                              fallback={getCategoryIcon(item.category)}
                              className="h-full w-full p-1"
                            />
                          ) : (
                            getCategoryIcon(item.category)
                          )}
                        </span>

                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                              {renderHighlightedText(item.matchedText, lastQuery, caseSensitive)}
                            </span>
                            {item.isXref && (
                              <span className="inline-flex shrink-0 items-center gap-1 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-800 dark:text-amber-300">
                                <Link2 size={10} />
                                XREF · {item.xrefName || 'Externe'}
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                            <span className="font-medium text-slate-700 dark:text-slate-300">{item.categoryLabel}</span>
                            <span aria-hidden="true">·</span>
                            <span className="truncate">{item.context}</span>
                            <span aria-hidden="true">·</span>
                            <span>Calque : {item.layer}</span>
                            <span aria-hidden="true">·</span>
                            <span>{item.isModelSpace ? 'Espace Objet' : item.layoutName}</span>
                          </div>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-4">
                        <div className="hidden text-right font-mono text-[11px] tabular-nums text-slate-400 sm:block dark:text-slate-500">
                          <div>X {item.x.toFixed(2)} · Y {item.y.toFixed(2)}</div>
                          <div>#{item.handle}</div>
                        </div>

                        <span
                          className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                            isSelected
                              ? 'bg-emerald-600 text-white'
                              : 'bg-slate-100 text-slate-600 group-hover:bg-emerald-600 group-hover:text-white dark:bg-slate-800 dark:text-slate-300'
                          }`}
                        >
                          <Crosshair size={13} />
                          Zoomer
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
};

export default AdvancedSearch;
