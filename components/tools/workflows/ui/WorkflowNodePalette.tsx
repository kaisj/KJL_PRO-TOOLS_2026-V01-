import React, { useState } from 'react';
import { ChevronDown, ChevronRight, Layers, Plus } from 'lucide-react';
import { WORKFLOW_NODE_CATALOG } from '../workflowTemplates';
import type { WorkflowNodeCategory, WorkflowNodeType } from '../workflowTypes';

const CATEGORY_GROUPS: Array<{ id: WorkflowNodeCategory; label: string }> = [
  { id: 'source', label: 'Sources & Lecture' },
  { id: 'action', label: 'Actions AutoCAD' },
  { id: 'logic', label: 'Logique & Contrôle' },
  { id: 'output', label: 'Sorties & Livrables' },
];

const COLLAPSED_GROUPS_KEY = 'kjl.wf.palette.collapsedGroups';
const PALETTE_COLLAPSED_KEY = 'kjl.wf.palette.collapsed';

function loadCollapsedGroups(): Record<WorkflowNodeCategory, boolean> {
  const defaults: Record<WorkflowNodeCategory, boolean> = {
    source: false,
    action: false,
    logic: false,
    output: false,
  };
  try {
    const saved = JSON.parse(localStorage.getItem(COLLAPSED_GROUPS_KEY) || '{}') as Record<string, unknown>;
    for (const group of CATEGORY_GROUPS) {
      if (typeof saved[group.id] === 'boolean') defaults[group.id] = saved[group.id] as boolean;
    }
  } catch {
    // Ignore missing or invalid local preferences.
  }
  return defaults;
}

interface WorkflowNodePaletteProps {
  isRefreshingContext: boolean;
  onRefreshContext: () => void;
  onAddNode: (type: WorkflowNodeType) => void;
}

export const WorkflowNodePalette: React.FC<WorkflowNodePaletteProps> = ({
  isRefreshingContext,
  onRefreshContext,
  onAddNode,
}) => {
  const [isPaletteCollapsed, setIsPaletteCollapsed] = useState(() => {
    try {
      return localStorage.getItem(PALETTE_COLLAPSED_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [collapsedGroups, setCollapsedGroups] = useState(loadCollapsedGroups);

  const togglePalette = () => {
    setIsPaletteCollapsed((collapsed) => {
      const next = !collapsed;
      try {
        localStorage.setItem(PALETTE_COLLAPSED_KEY, next ? '1' : '0');
      } catch {
        // Ignore storage errors.
      }
      return next;
    });
  };

  const toggleGroup = (category: WorkflowNodeCategory) => {
    setCollapsedGroups((previous) => {
      const next = { ...previous, [category]: !previous[category] };
      try {
        localStorage.setItem(COLLAPSED_GROUPS_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage errors.
      }
      return next;
    });
  };

  return (
    <aside
      data-wf-help="palette"
      className="w-60 shrink-0 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 flex flex-col overflow-hidden"
    >
      <div className="px-3 py-2.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={togglePalette}
          aria-expanded={!isPaletteCollapsed}
          aria-controls="workflow-node-palette-content"
          title={isPaletteCollapsed ? 'Déplier les blocs de traitement' : 'Replier les blocs de traitement'}
          className="min-w-0 flex items-center gap-1.5 rounded-md text-left text-xs font-semibold text-slate-800 hover:text-emerald-700 dark:text-slate-100 dark:hover:text-emerald-300"
        >
          {isPaletteCollapsed ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
          <span className="truncate">Blocs de traitement</span>
        </button>
        <button
          type="button"
          onClick={onRefreshContext}
          disabled={isRefreshingContext}
          title="Synchroniser calques et blocs du DWG"
          className="shrink-0 text-[11px] text-emerald-600 dark:text-emerald-400 hover:underline flex items-center gap-1 disabled:opacity-50"
        >
          <Layers size={11} />
          Sync DWG
        </button>
      </div>

      <div
        id="workflow-node-palette-content"
        hidden={isPaletteCollapsed}
        className="flex-1 overflow-y-auto p-3 space-y-3"
      >
          {CATEGORY_GROUPS.map((group) => {
            const items = WORKFLOW_NODE_CATALOG.filter((item) => item.category === group.id);
            const isCollapsed = collapsedGroups[group.id];
            const contentId = `workflow-node-palette-${group.id}`;
            return (
              <section key={group.id} className="overflow-hidden rounded-xl border border-slate-100 bg-slate-50/50 dark:border-slate-800 dark:bg-slate-950/30">
                <button
                  type="button"
                  onClick={() => toggleGroup(group.id)}
                  aria-expanded={!isCollapsed}
                  aria-controls={contentId}
                  className="flex w-full items-center justify-between gap-2 px-2.5 py-2 text-left transition-colors hover:bg-slate-100/80 dark:hover:bg-slate-900/80"
                >
                  <span className="flex min-w-0 items-center gap-1.5">
                    {isCollapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                    <span className="truncate text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                      {group.label}
                    </span>
                  </span>
                  <span className="rounded-full bg-white px-1.5 py-0.5 text-[9px] font-semibold tabular-nums text-slate-400 dark:bg-slate-800 dark:text-slate-500">
                    {items.length}
                  </span>
                </button>

                <div id={contentId} hidden={isCollapsed} className="space-y-1 px-2 pb-2">
                    {items.map((item) => (
                      <button
                        key={item.type}
                        type="button"
                        onClick={() => onAddNode(item.type)}
                        title={item.shortDesc}
                        className="group flex w-full items-center justify-between gap-2 rounded-lg border border-slate-200/80 bg-white px-2.5 py-2 text-left transition-colors hover:border-emerald-500 hover:bg-emerald-500/5 dark:border-slate-800 dark:bg-slate-900 dark:hover:bg-emerald-500/5"
                      >
                        <span className="min-w-0">
                          <span className="block truncate text-xs font-medium text-slate-800 dark:text-slate-200">
                            {item.label}
                          </span>
                          <span className="block truncate text-[10px] text-slate-400">{item.shortDesc}</span>
                        </span>
                        <Plus size={13} className="shrink-0 text-slate-400 group-hover:text-emerald-500" />
                      </button>
                    ))}
                </div>
              </section>
            );
          })}
      </div>
    </aside>
  );
};
