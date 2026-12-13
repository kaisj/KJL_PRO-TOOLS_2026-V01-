import React from 'react';
import { Layers, Plus } from 'lucide-react';
import { WORKFLOW_NODE_CATALOG } from '../workflowTemplates';
import type { WorkflowNodeCategory, WorkflowNodeType } from '../workflowTypes';

const CATEGORY_GROUPS: Array<{ id: WorkflowNodeCategory; label: string }> = [
  { id: 'source', label: 'Sources & Lecture' },
  { id: 'action', label: 'Actions AutoCAD' },
  { id: 'logic', label: 'Logique & Contrôle' },
  { id: 'output', label: 'Sorties & Livrables' },
];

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
  return (
    <aside
      data-wf-help="palette"
      className="w-60 shrink-0 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 flex flex-col overflow-hidden"
    >
      <div className="px-3 py-2.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
        <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
          Blocs de traitement
        </span>
        <button
          type="button"
          onClick={onRefreshContext}
          disabled={isRefreshingContext}
          title="Synchroniser calques et blocs du DWG"
          className="text-[11px] text-emerald-600 dark:text-emerald-400 hover:underline flex items-center gap-1 disabled:opacity-50"
        >
          <Layers size={11} />
          Sync DWG
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-4">
        {CATEGORY_GROUPS.map((group) => {
          const items = WORKFLOW_NODE_CATALOG.filter((c) => c.category === group.id);
          return (
            <div key={group.id} className="space-y-1.5">
              <p className="text-[11px] font-semibold text-slate-400 dark:text-slate-500 px-1">
                {group.label}
              </p>
              <div className="space-y-1">
                {items.map((item) => (
                  <button
                    key={item.type}
                    type="button"
                    onClick={() => onAddNode(item.type)}
                    title={item.shortDesc}
                    className="w-full px-2.5 py-2 rounded-lg border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 hover:border-emerald-500 hover:bg-emerald-500/5 text-left flex items-center justify-between gap-2 transition-colors group"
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
            </div>
          );
        })}
      </div>
    </aside>
  );
};
