import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Compass,
  FolderTree,
  Layers3,
  Radar,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import { CADService } from '../../../bridge';
import { useToast } from '../../ToastContext';
import { matchesWildcard } from '../../../utils/wildcardMatch';
import type { XRayNode, XRayResult } from './types';

interface XRayPanelProps {
  isConnected: boolean;
}

interface TreeEntry {
  id: string;
  node: XRayNode;
  occurrences: number;
  children: TreeEntry[];
  breadcrumb: string[];
}

function calculateStats(root: XRayNode | null): {
  totalNodes: number;
  uniqueBlocks: number;
  maxDepth: number;
} {
  if (!root) return { totalNodes: 0, uniqueBlocks: 0, maxDepth: 0 };

  let totalNodes = 0;
  let maxDepth = root.depth;
  const uniqueNames = new Set<string>();

  const visit = (node: XRayNode) => {
    totalNodes++;
    uniqueNames.add(node.name);
    maxDepth = Math.max(maxDepth, node.depth);
    for (const child of node.children) {
      visit(child);
    }
  };

  visit(root);
  return { totalNodes, uniqueBlocks: uniqueNames.size, maxDepth };
}

const nodeSignatureCache = new WeakMap<XRayNode, string>();

function getNodeSignature(node: XRayNode): string {
  const cached = nodeSignatureCache.get(node);
  if (cached !== undefined) return cached;
  const childrenSig = node.children.map((c) => getNodeSignature(c)).join('|');
  const sig = `${node.name}::${node.depth}::${node.entityCount}::${node.xref ? 1 : 0}::${node.cycle ? 1 : 0}::${node.truncated ? 1 : 0}::[${childrenSig}]`;
  nodeSignatureCache.set(node, sig);
  return sig;
}

function buildTreeEntries(
  node: XRayNode,
  groupDuplicates: boolean,
  path = '0',
  breadcrumb: string[] = [],
  occurrences = 1
): TreeEntry {
  const currentBreadcrumb = [...breadcrumb, node.name];
  let childEntries: TreeEntry[] = [];

  if (groupDuplicates) {
    const grouped = new Map<string, { node: XRayNode; count: number }>();
    for (const child of node.children) {
      const sig = getNodeSignature(child);
      const existing = grouped.get(sig);
      if (existing) {
        existing.count += 1;
      } else {
        grouped.set(sig, { node: child, count: 1 });
      }
    }
    let idx = 0;
    for (const group of grouped.values()) {
      childEntries.push(
        buildTreeEntries(
          group.node,
          true,
          `${path}.${idx}`,
          currentBreadcrumb,
          group.count
        )
      );
      idx++;
    }
  } else {
    childEntries = node.children.map((child, idx) =>
      buildTreeEntries(child, false, `${path}.${idx}`, currentBreadcrumb, 1)
    );
  }

  return {
    id: path,
    node,
    occurrences,
    children: childEntries,
    breadcrumb: currentBreadcrumb,
  };
}

function collectExpandableIds(entry: TreeEntry, maxInitialDepth?: number): string[] {
  const ids: string[] = [];
  const visit = (current: TreeEntry) => {
    if (current.children.length > 0) {
      if (maxInitialDepth === undefined || current.node.depth <= maxInitialDepth) {
        ids.push(current.id);
      }
      for (const child of current.children) {
        visit(child);
      }
    }
  };
  visit(entry);
  return ids;
}

function filterTreeEntry(entry: TreeEntry, query: string): TreeEntry | null {
  if (!query) return entry;
  const selfMatches = matchesWildcard(entry.node.name, query);
  const matchingChildren = entry.children
    .map((child) => filterTreeEntry(child, query))
    .filter((child): child is TreeEntry => child !== null);

  if (selfMatches || matchingChildren.length > 0) {
    return {
      ...entry,
      children: selfMatches && matchingChildren.length === 0 ? entry.children : matchingChildren,
    };
  }
  return null;
}

function findEntryById(entry: TreeEntry | null, id: string | null): TreeEntry | null {
  if (!entry || !id) return null;
  if (entry.id === id) return entry;
  for (const child of entry.children) {
    const found = findEntryById(child, id);
    if (found) return found;
  }
  return null;
}

const XRayPanel: React.FC<XRayPanelProps> = ({ isConnected }) => {
  const [result, setResult] = useState<XRayResult | null>(null);
  const [selectedId, setSelectedId] = useState<string>('0');
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set(['0']));
  const [groupDuplicates, setGroupDuplicates] = useState<boolean>(true);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [isScanning, setIsScanning] = useState(false);
  const { addToast } = useToast();

  const root = result?.roots[0] ?? null;
  const { totalNodes, uniqueBlocks, maxDepth } = useMemo(() => calculateStats(root), [root]);

  const rawTree = useMemo(() => {
    if (!root) return null;
    return buildTreeEntries(root, groupDuplicates, '0', []);
  }, [root, groupDuplicates]);

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const displayedTree = useMemo(() => {
    if (!rawTree) return null;
    return filterTreeEntry(rawTree, normalizedQuery);
  }, [rawTree, normalizedQuery]);

  const selectedEntry = useMemo(() => {
    return findEntryById(rawTree, selectedId) ?? rawTree;
  }, [rawTree, selectedId]);

  const scanSelection = async () => {
    if (!isConnected) {
      addToast('Connectez AutoCAD à KJL Pro Tools avant de continuer.', 'error');
      return;
    }

    setIsScanning(true);
    setResult(null);
    setSelectedId('0');
    setSearchQuery('');
    try {
      const response = await CADService.scanBlockXRay();
      if (response?.success !== true || !Array.isArray(response.roots) || !response.roots[0]) {
        throw new Error(response?.error || 'Le bridge n’a pas renvoyé la structure du bloc.');
      }
      const scanned = response as XRayResult;
      setResult(scanned);
      const initialTree = buildTreeEntries(scanned.roots[0], groupDuplicates, '0', []);
      setExpandedIds(new Set(collectExpandableIds(initialTree, 1)));
      setSelectedId('0');
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      addToast(`Analyse X-Ray impossible : ${message}`, 'error');
    } finally {
      setIsScanning(false);
    }
  };

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const handleExpandAll = () => {
    if (!rawTree) return;
    setExpandedIds(new Set(collectExpandableIds(rawTree)));
  };

  const handleCollapseAll = () => {
    setExpandedIds(new Set(['0']));
  };

  const handleToggleGroupDuplicates = (grouped: boolean) => {
    setGroupDuplicates(grouped);
    if (root) {
      const nextTree = buildTreeEntries(root, grouped, '0', []);
      setExpandedIds(new Set(collectExpandableIds(nextTree, 1)));
      setSelectedId('0');
    }
  };

  const selectAndReveal = (targetId: string) => {
    setSelectedId(targetId);
    const parts = targetId.split('.');
    const ancestorsToOpen: string[] = [];
    for (let i = 1; i < parts.length; i++) {
      ancestorsToOpen.push(parts.slice(0, i).join('.'));
    }
    if (ancestorsToOpen.length > 0) {
      setExpandedIds((prev) => {
        const next = new Set(prev);
        for (const ancestor of ancestorsToOpen) {
          next.add(ancestor);
        }
        return next;
      });
    }
  };

  const renderTreeNode = (entry: TreeEntry, depth: number, isLastChild: boolean): React.ReactNode => {
    const hasChildren = entry.children.length > 0;
    const isExpanded = normalizedQuery.length > 0 ? true : expandedIds.has(entry.id);
    const isSelected = selectedEntry?.id === entry.id;
    const isRoot = depth === 0;
    const totalChildInstances = entry.children.reduce((acc, c) => acc + c.occurrences, 0);

    return (
      <div key={entry.id} className={`relative ${isRoot ? '' : 'pb-1'}`}>
        <div className="relative flex items-stretch">
          {!isRoot && (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute -left-4 top-0 w-4 border-l border-slate-200 dark:border-slate-700/80"
              style={{ height: isLastChild ? '21px' : '100%' }}
            />
          )}
          {!isRoot && (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute -left-4 top-[21px] h-px w-4 bg-slate-200 dark:bg-slate-700/80"
            />
          )}

          <div
            className={`group flex min-h-[42px] w-full items-center justify-between gap-3 rounded-lg border px-2.5 py-2 transition-colors ${
              isSelected
                ? 'border-cyan-500/60 bg-cyan-500/10 dark:border-cyan-400/50 dark:bg-cyan-500/15'
                : 'border-transparent hover:border-slate-200 hover:bg-slate-50 dark:hover:border-slate-800 dark:hover:bg-slate-900/80'
            }`}
          >
            <div className="flex min-w-0 flex-1 items-center gap-2">
              {hasChildren ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleExpand(entry.id);
                  }}
                  aria-label={isExpanded ? `Replier ${entry.node.name}` : `Déplier ${entry.node.name}`}
                  className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                >
                  {isExpanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                </button>
              ) : (
                <span className="flex h-6 w-6 shrink-0 items-center justify-center text-slate-300 dark:text-slate-700">
                  <span className="h-1.5 w-1.5 rounded-full bg-current" />
                </span>
              )}

              <button
                type="button"
                onClick={() => setSelectedId(entry.id)}
                className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
              >
                <span
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md ${
                    isRoot
                      ? 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300'
                      : hasChildren
                        ? 'bg-slate-100 text-cyan-700 dark:bg-slate-800 dark:text-cyan-400'
                        : 'bg-slate-100/70 text-slate-500 dark:bg-slate-800/60 dark:text-slate-400'
                  }`}
                >
                  {isRoot ? <Compass size={15} /> : <Layers3 size={14} />}
                </span>

                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2">
                    <span className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {entry.node.name}
                    </span>
                    {entry.occurrences > 1 && (
                      <span className="shrink-0 font-mono text-[11px] font-bold tabular-nums text-cyan-700 dark:text-cyan-300">
                        ×{entry.occurrences}
                      </span>
                    )}
                  </span>
                  {(entry.node.xref || entry.node.cycle || entry.node.truncated) && (
                    <span className="mt-0.5 flex flex-wrap items-center gap-2 text-[10px] font-medium">
                      {entry.node.xref && (
                        <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400">
                          <AlertTriangle size={10} /> XRef externe
                        </span>
                      )}
                      {entry.node.cycle && (
                        <span className="inline-flex items-center gap-1 text-rose-700 dark:text-rose-400">
                          <AlertTriangle size={10} /> Cycle détecté
                        </span>
                      )}
                      {entry.node.truncated && (
                        <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400">
                          <AlertTriangle size={10} /> Limite atteinte
                        </span>
                      )}
                    </span>
                  )}
                </span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => setSelectedId(entry.id)}
              className="flex shrink-0 items-center gap-2 text-right font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400"
            >
              <span>{entry.node.entityCount} ent.</span>
              {hasChildren && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-cyan-700 dark:text-cyan-300">
                    {totalChildInstances} sous-bloc{totalChildInstances > 1 ? 's' : ''}
                  </span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span className="w-10 text-right text-slate-400 dark:text-slate-500">Niv. {entry.node.depth}</span>
            </button>
          </div>
        </div>

        {hasChildren && isExpanded && (
          <div className="relative ml-7 pt-1 pl-4">
            {entry.children.map((child, idx) =>
              renderTreeNode(child, depth + 1, idx === entry.children.length - 1)
            )}
          </div>
        )}
      </div>
    );
  };

  const selectedTotalEntitiesInInspector = selectedEntry
    ? Math.max(1, selectedEntry.node.entityCount)
    : 1;

  return (
    <section className="relative space-y-5">
      {isScanning && (
        <div className="absolute inset-0 z-30 flex min-h-[420px] flex-col items-center justify-center space-y-4 rounded-2xl bg-white/90 backdrop-blur-sm dark:bg-slate-950/90">
          <div className="relative flex h-20 w-20 items-center justify-center">
            <div className="absolute inset-0 rounded-full border-2 border-cyan-500/20" />
            <div className="absolute inset-0 animate-spin rounded-full border-2 border-r-transparent border-t-cyan-500" />
            <Radar size={28} className="animate-pulse text-cyan-600 dark:text-cyan-400" />
          </div>
          <div className="text-center">
            <p className="text-xs font-bold uppercase tracking-widest text-cyan-700 dark:text-cyan-300">Analyse du modèle AutoCAD…</p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Sélectionnez un seul bloc dans AutoCAD.</p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900/80">
          <div>
            <span className="mb-1 block text-xs font-medium text-slate-500 dark:text-slate-400">Profondeur maximale</span>
            <span className="font-mono text-2xl font-bold tabular-nums text-cyan-700 dark:text-cyan-400">
              {root ? `Niv. ${maxDepth}` : '—'}
            </span>
          </div>
          <FolderTree size={24} className="text-cyan-500/30" />
        </div>

        <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900/80">
          <div>
            <span className="mb-1 block text-xs font-medium text-slate-500 dark:text-slate-400">Définitions uniques</span>
            <span className="font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
              {root ? uniqueBlocks.toLocaleString() : '—'}
            </span>
          </div>
          <Layers3 size={24} className="text-slate-400/40" />
        </div>

        <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900/80">
          <div>
            <span className="mb-1 block text-xs font-medium text-slate-500 dark:text-slate-400">Insertions dans l’arbre</span>
            <span className="font-mono text-2xl font-bold tabular-nums text-cyan-700 dark:text-cyan-400">
              {root ? totalNodes.toLocaleString() : '—'}
            </span>
          </div>
          <Activity size={24} className="text-cyan-500/30" />
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900/60">
        <div className="flex items-center gap-2.5 text-xs text-slate-600 dark:text-slate-300">
          <Radar size={16} className={isConnected ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-500'} />
          <span>
            {isConnected
              ? root
                ? `Arborescence de « ${root.name} »`
                : 'Scanner X-Ray prêt · sélectionnez un bloc AutoCAD'
              : 'AutoCAD déconnecté'}
          </span>
        </div>
        <button
          type="button"
          onClick={scanSelection}
          disabled={isScanning || !isConnected}
          className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg bg-cyan-600 px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-cyan-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isScanning ? <RefreshCw size={14} className="animate-spin" /> : <Radar size={14} />}
          {root ? 'Analyser un autre bloc' : 'Analyser un bloc'}
        </button>
      </div>

      {!root || !rawTree ? (
        <div className="flex min-h-[340px] flex-col items-center justify-center space-y-4 rounded-2xl border border-dashed border-slate-300 bg-white px-6 text-center dark:border-slate-700 dark:bg-slate-900/40">
          <FolderTree size={42} className="text-cyan-500/45" />
          <div className="max-w-md">
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">Aucune arborescence chargée</h3>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              Lancez l’analyse puis sélectionnez un bloc dans AutoCAD pour afficher sa hiérarchie complète bloc par sous-bloc.
            </p>
          </div>
          <button
            type="button"
            onClick={scanSelection}
            disabled={isScanning || !isConnected}
            className="whitespace-nowrap rounded-xl bg-cyan-600 px-5 py-2.5 text-xs font-bold text-white shadow-sm transition-colors hover:bg-cyan-700 disabled:opacity-50"
          >
            Démarrer l’X-Ray
          </button>
        </div>
      ) : (
        <>
          {result?.truncated && (
            <p className="flex items-center gap-2 rounded-xl border border-amber-300/70 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-500/20 dark:bg-amber-500/5 dark:text-amber-200">
              <AlertTriangle size={15} className="shrink-0" />
              Analyse plafonnée pour préserver AutoCAD : une limite de profondeur ou de nœuds a été atteinte.
            </p>
          )}

          <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-12">
            {/* Arborescence hiérarchique verticale (Master) */}
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900/70 xl:col-span-7">
              <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
                <div className="relative min-w-[180px] flex-1">
                  <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Filtrer un bloc ou sous-bloc…"
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-7 text-xs text-slate-800 placeholder-slate-400 outline-none transition-colors focus:border-cyan-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      aria-label="Effacer le filtre"
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                    >
                      <X size={13} />
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-700 dark:bg-slate-950">
                    <button
                      type="button"
                      onClick={() => handleToggleGroupDuplicates(true)}
                      className={`whitespace-nowrap shrink-0 rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                        groupDuplicates
                          ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-white'
                          : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                      }`}
                    >
                      Regroupé
                    </button>
                    <button
                      type="button"
                      onClick={() => handleToggleGroupDuplicates(false)}
                      className={`whitespace-nowrap shrink-0 rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                        !groupDuplicates
                          ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-white'
                          : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                      }`}
                    >
                      Occurrences
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={handleExpandAll}
                    className="whitespace-nowrap shrink-0 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                  >
                    Tout déplier
                  </button>
                  <button
                    type="button"
                    onClick={handleCollapseAll}
                    className="whitespace-nowrap shrink-0 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                  >
                    Tout replier
                  </button>
                </div>
              </div>

              <div className="max-h-[62vh] min-h-[320px] overflow-y-auto p-3">
                {displayedTree ? (
                  renderTreeNode(displayedTree, 0, true)
                ) : (
                  <div className="flex min-h-[240px] flex-col items-center justify-center text-center">
                    <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                      Aucun bloc ne correspond à « {searchQuery} »
                    </p>
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className="mt-2 text-xs font-medium text-cyan-600 hover:underline dark:text-cyan-400"
                    >
                      Réinitialiser le filtre
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Inspecteur du nœud sélectionné (Detail) */}
            {selectedEntry && (
              <aside className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900/70 xl:sticky xl:top-4 xl:col-span-5">
                <div className="border-b border-slate-100 pb-4 dark:border-slate-800">
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                    {selectedEntry.breadcrumb.map((segment, index) => (
                      <React.Fragment key={`${segment}-${index}`}>
                        {index > 0 && <span aria-hidden="true">/</span>}
                        <span
                          className={
                            index === selectedEntry.breadcrumb.length - 1
                              ? 'font-semibold text-cyan-700 dark:text-cyan-300'
                              : 'truncate max-w-[140px]'
                          }
                        >
                          {segment}
                        </span>
                      </React.Fragment>
                    ))}
                  </div>

                  <div className="mt-2 flex items-baseline justify-between gap-3">
                    <h4 className="truncate text-base font-bold text-slate-900 dark:text-slate-100">
                      {selectedEntry.node.name}
                    </h4>
                    {selectedEntry.occurrences > 1 && (
                      <span className="shrink-0 font-mono text-xs font-bold tabular-nums text-cyan-700 dark:text-cyan-300">
                        {selectedEntry.occurrences} occurrences
                      </span>
                    )}
                  </div>

                  <p className="mt-1 font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                    Niveau {selectedEntry.node.depth} · {selectedEntry.node.entityCount} entité(s) directe(s) · {selectedEntry.children.length} type(s) de sous-bloc
                  </p>
                </div>

                {selectedEntry.children.length > 0 && (
                  <div className="border-b border-slate-100 py-4 dark:border-slate-800">
                    <h5 className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                      Sous-blocs directs ({selectedEntry.children.length})
                    </h5>
                    <div className="mt-2.5 max-h-44 space-y-1 overflow-y-auto pr-1">
                      {selectedEntry.children.map((child) => (
                        <button
                          key={child.id}
                          type="button"
                          onClick={() => selectAndReveal(child.id)}
                          className="flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-slate-100 dark:hover:bg-slate-800/80"
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            <ChevronRight size={13} className="shrink-0 text-cyan-600 dark:text-cyan-400" />
                            <span className="truncate font-medium text-slate-800 dark:text-slate-100">{child.node.name}</span>
                          </span>
                          <span className="shrink-0 font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                            {child.occurrences > 1 ? `×${child.occurrences} · ` : ''}
                            {child.node.entityCount} ent.
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="grid gap-5 pt-4 sm:grid-cols-2 xl:grid-cols-1">
                  <div>
                    <h5 className="text-xs font-semibold text-slate-700 dark:text-slate-200">Types d’entités</h5>
                    {selectedEntry.node.entityTypes.length === 0 ? (
                      <p className="mt-2 text-xs text-slate-400">Aucune entité directe.</p>
                    ) : (
                      <div className="mt-2.5 space-y-2">
                        {selectedEntry.node.entityTypes.map((item) => {
                          const ratio = Math.min(100, Math.round((item.count / selectedTotalEntitiesInInspector) * 100));
                          return (
                            <div key={item.name} className="space-y-1">
                              <div className="flex items-center justify-between gap-3 text-xs">
                                <span className="truncate text-slate-600 dark:text-slate-300">{item.name}</span>
                                <span className="shrink-0 font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                                  {item.count}
                                </span>
                              </div>
                              <div className="h-1 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                                <div className="h-full rounded-full bg-cyan-500/75" style={{ width: `${ratio}%` }} />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <div className="border-t border-slate-100 pt-4 sm:border-t-0 sm:pt-0 xl:border-t xl:pt-4 dark:border-slate-800">
                    <h5 className="text-xs font-semibold text-slate-700 dark:text-slate-200">Calques principaux</h5>
                    {selectedEntry.node.layers.length === 0 ? (
                      <p className="mt-2 text-xs text-slate-400">Aucun calque détecté.</p>
                    ) : (
                      <div className="mt-2.5 space-y-1.5">
                        {selectedEntry.node.layers.map((item) => (
                          <div key={item.name} className="flex items-center justify-between gap-3 text-xs">
                            <span className="truncate text-slate-600 dark:text-slate-300">{item.name}</span>
                            <span className="shrink-0 font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                              {item.count}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </aside>
            )}
          </div>
        </>
      )}
    </section>
  );
};

export default XRayPanel;
