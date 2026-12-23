import React, { useCallback, useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Layers, Plus, Search, Shapes, X } from 'lucide-react';
import { CAD_ENTITY_CATALOG } from '../cadEntities';
import { WORKFLOW_NODE_CATALOG } from '../workflowTemplates';
import type { WorkflowNodeCategory, WorkflowNodeType } from '../workflowTypes';

const CATEGORY_GROUPS: Array<{
  id: WorkflowNodeCategory;
  label: string;
  dotClass: string;
}> = [
  { id: 'source', label: 'Sources & Lecture', dotClass: 'bg-emerald-500' },
  { id: 'action', label: 'Actions AutoCAD', dotClass: 'bg-sky-500' },
  { id: 'logic', label: 'Logique & Contrôle', dotClass: 'bg-amber-500' },
  { id: 'output', label: 'Sorties & Livrables', dotClass: 'bg-violet-500' },
];

const STORAGE_KEY = 'kjl.wf.palette.collapsed';

interface CollapsedState {
  panel: boolean;
  groups: Partial<Record<WorkflowNodeCategory, boolean>>;
}

function loadCollapsedState(): CollapsedState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { panel: false, groups: {} };
    const parsed = JSON.parse(raw);
    return {
      panel: Boolean(parsed?.panel),
      groups: parsed?.groups && typeof parsed.groups === 'object' ? parsed.groups : {},
    };
  } catch {
    return { panel: false, groups: {} };
  }
}

function saveCollapsedState(state: CollapsedState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage errors
  }
}

interface WorkflowNodePaletteProps {
  isRefreshingContext: boolean;
  onRefreshContext: () => void;
  onAddNode: (type: WorkflowNodeType) => void;
  onOpenDxfExplorer?: () => void;
}

export const WorkflowNodePalette: React.FC<WorkflowNodePaletteProps> = ({
  isRefreshingContext,
  onRefreshContext,
  onAddNode,
  onOpenDxfExplorer,
}) => {
  const [collapsed, setCollapsed] = useState<CollapsedState>(loadCollapsedState);
  const [search, setSearch] = useState('');

  const normalizedSearch = useMemo(
    () =>
      search
        .trim()
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, ''),
    [search]
  );

  const filteredGroups = useMemo(() => {
    return CATEGORY_GROUPS.map((group) => {
      const allItems = WORKFLOW_NODE_CATALOG.filter((c) => c.category === group.id);
      if (!normalizedSearch) return { group, items: allItems, total: allItems.length };
      const items = allItems.filter((item) => {
        const haystack = `${item.label} ${item.shortDesc} ${item.type}`
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '');
        return haystack.includes(normalizedSearch);
      });
      return { group, items, total: allItems.length };
    });
  }, [normalizedSearch]);

  const hasSearchResults = filteredGroups.some((entry) => entry.items.length > 0);

  const updateCollapsed = useCallback((updater: (prev: CollapsedState) => CollapsedState) => {
    setCollapsed((prev) => {
      const next = updater(prev);
      saveCollapsedState(next);
      return next;
    });
  }, []);

  const togglePanel = useCallback(() => {
    updateCollapsed((prev) => ({ ...prev, panel: !prev.panel }));
  }, [updateCollapsed]);

  const toggleGroup = useCallback(
    (id: WorkflowNodeCategory) => {
      updateCollapsed((prev) => ({
        ...prev,
        groups: { ...prev.groups, [id]: !prev.groups[id] },
      }));
    },
    [updateCollapsed]
  );

  return (
    <aside
      data-wf-help="palette"
      className="w-60 shrink-0 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 flex flex-col overflow-hidden"
    >
      <div className="px-2.5 py-2 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={togglePanel}
          aria-expanded={!collapsed.panel}
          title={collapsed.panel ? 'Déplier les blocs de traitement' : 'Réduire les blocs de traitement'}
          className="flex items-center gap-1.5 min-w-0 flex-1 text-left py-0.5 px-1 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
        >
          {collapsed.panel ? (
            <ChevronRight size={14} className="shrink-0 text-slate-400" />
          ) : (
            <ChevronDown size={14} className="shrink-0 text-slate-400" />
          )}
          <span className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">
            Blocs de traitement
          </span>
        </button>
        <button
          type="button"
          onClick={onRefreshContext}
          disabled={isRefreshingContext}
          title="Synchroniser calques et blocs du DWG"
          className="text-[11px] text-emerald-600 dark:text-emerald-400 hover:underline flex items-center gap-1 disabled:opacity-50 shrink-0"
        >
          <Layers size={11} />
          Sync DWG
        </button>
      </div>

      {!collapsed.panel && (
        <>
          <div className="shrink-0 px-2.5 py-2 border-b border-slate-100 dark:border-slate-800">
            <div className="relative">
              <Search
                size={12}
                className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-slate-400"
              />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Rechercher un bloc..."
                aria-label="Rechercher un bloc de traitement"
                className="w-full pl-7 pr-7 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950/60 text-xs text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-emerald-500 focus:border-emerald-500"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  title="Effacer la recherche"
                  aria-label="Effacer la recherche"
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 p-0.5 rounded text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                >
                  <X size={12} />
                </button>
              )}
            </div>
          </div>
          <div className="flex-1 overflow-y-auto p-2.5 space-y-2">
            {!hasSearchResults && (
              <p className="text-[11px] text-slate-400 text-center py-4">
                Aucun bloc trouvé pour « {search.trim()} ».
              </p>
            )}
            {filteredGroups.map(({ group, items, total }) => {
              if (normalizedSearch && items.length === 0) return null;
              const isGroupCollapsed = !normalizedSearch && Boolean(collapsed.groups[group.id]);
              return (
                <section
                  key={group.id}
                  className="rounded-xl border border-slate-200/70 dark:border-slate-800/80 bg-slate-50/40 dark:bg-slate-950/30 overflow-hidden"
                >
                  <button
                    type="button"
                    onClick={() => toggleGroup(group.id)}
                    aria-expanded={!isGroupCollapsed}
                    className="w-full px-2.5 py-2 flex items-center justify-between gap-2 text-left hover:bg-slate-100/80 dark:hover:bg-slate-800/50 transition-colors"
                  >
                    <span className="flex items-center gap-1.5 min-w-0">
                      {isGroupCollapsed ? (
                        <ChevronRight size={13} className="shrink-0 text-slate-400" />
                      ) : (
                        <ChevronDown size={13} className="shrink-0 text-slate-400" />
                      )}
                      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${group.dotClass}`} />
                      <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 truncate">
                        {group.label}
                      </span>
                    </span>
                    <span className="text-[10px] font-mono tabular-nums text-slate-400 shrink-0">
                      {normalizedSearch ? `${items.length}/${total}` : items.length}
                    </span>
                  </button>

                  {!isGroupCollapsed && (
                    <div className="px-1.5 pb-1.5 space-y-1">
                      {items.map((item) => (
                        <button
                          key={item.type}
                          type="button"
                          onClick={() => onAddNode(item.type)}
                          title={item.shortDesc}
                          className="w-full px-2.5 py-2 rounded-lg border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-950/70 hover:border-emerald-500 hover:bg-emerald-500/5 text-left flex items-center justify-between gap-2 transition-colors group"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate">
                              {item.label}
                            </p>
                            <p className="text-[10px] text-slate-400 truncate">{item.shortDesc}</p>
                          </div>
                          <Plus
                            size={13}
                            className="shrink-0 text-slate-400 group-hover:text-emerald-500"
                          />
                        </button>
                      ))}
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        </>
      )}

      {onOpenDxfExplorer && (
        <div className="shrink-0 p-2 border-t border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40">
          <button
            type="button"
            onClick={onOpenDxfExplorer}
            className="w-full px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-emerald-500 text-xs font-medium text-slate-700 dark:text-slate-200 flex items-center justify-between gap-2 transition-colors"
          >
            <span className="flex items-center gap-1.5 min-w-0">
              <Shapes size={13} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span className="truncate">Bibliothèque DXF</span>
            </span>
            <span className="text-[10.5px] font-mono tabular-nums text-slate-400 shrink-0">
              {CAD_ENTITY_CATALOG.length}
            </span>
          </button>
        </div>
      )}
    </aside>
  );
};
