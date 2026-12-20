import React, { useEffect } from 'react';
import {
  CircleDot,
  Command,
  Copy,
  Eye,
  EyeOff,
  Maximize2,
  Network,
  Play,
  Plus,
  Trash2,
} from 'lucide-react';
import { getCatalogItem } from '../workflowTemplates';
import type { WorkflowNodeType } from '../workflowTypes';

export interface CanvasContextMenuState {
  x: number;
  y: number;
  nodeId: string | null;
}

const QUICK_ADD_TYPES: WorkflowNodeType[] = [
  'source_query_entities',
  'source_search_cad',
  'logic_filter',
  'action_batch_modify',
  'output_export_excel',
];

interface WorkflowContextMenuProps {
  menu: CanvasContextMenuState | null;
  nodeLabel?: string;
  nodeDisabled?: boolean;
  hasBreakpoint?: boolean;
  onClose: () => void;
  onRunFromNode?: (nodeId: string) => void;
  onToggleBreakpoint?: (nodeId: string) => void;
  onDuplicateNode: (nodeId: string) => void;
  onToggleDisableNode: (nodeId: string) => void;
  onDeleteNode: (nodeId: string) => void;
  onOpenCommandPalette?: () => void;
  onAddNode?: (type: WorkflowNodeType) => void;
  onFitView: () => void;
  onAutoLayout: () => void;
}

export const WorkflowContextMenu: React.FC<WorkflowContextMenuProps> = ({
  menu,
  nodeLabel,
  nodeDisabled = false,
  hasBreakpoint = false,
  onClose,
  onRunFromNode,
  onToggleBreakpoint,
  onDuplicateNode,
  onToggleDisableNode,
  onDeleteNode,
  onOpenCommandPalette,
  onAddNode,
  onFitView,
  onAutoLayout,
}) => {
  useEffect(() => {
    if (!menu) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [menu, onClose]);

  if (!menu) return null;

  const left = Math.max(8, Math.min(menu.x, (typeof window !== 'undefined' ? window.innerWidth : 1200) - 240));
  const top = Math.max(8, Math.min(menu.y, (typeof window !== 'undefined' ? window.innerHeight : 800) - 310));
  const itemCls =
    'w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-[11.5px] font-medium text-slate-700 dark:text-slate-200 hover:bg-emerald-500/12 hover:text-emerald-700 dark:hover:text-emerald-200 transition-colors text-left';

  return (
    <div
      className="fixed inset-0 z-[160]"
      onClick={onClose}
      onContextMenu={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{ left, top }}
        className="fixed w-56 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl p-1.5 space-y-0.5 select-none"
      >
        {menu.nodeId ? (
          <>
            <div className="px-2.5 py-1 text-[10px] font-mono font-semibold uppercase tracking-wider text-slate-400 truncate">
              {nodeLabel || 'Nœud'}
            </div>
            {onRunFromNode && (
              <button
                type="button"
                onClick={() => {
                  onRunFromNode(menu.nodeId!);
                  onClose();
                }}
                className={itemCls}
              >
                <Play size={13} className="text-emerald-500" />
                Exécuter depuis ici
              </button>
            )}
            {onToggleBreakpoint && (
              <button
                type="button"
                onClick={() => {
                  onToggleBreakpoint(menu.nodeId!);
                  onClose();
                }}
                className={itemCls}
              >
                <CircleDot
                  size={13}
                  className={hasBreakpoint ? 'text-rose-500' : 'text-slate-400'}
                />
                {hasBreakpoint ? 'Retirer point d’arrêt' : 'Point d’arrêt'}
                <span className="ml-auto text-[9.5px] font-mono text-slate-400">F9</span>
              </button>
            )}
            <div className="my-1 border-t border-slate-100 dark:border-slate-800" />
            <button
              type="button"
              onClick={() => {
                onDuplicateNode(menu.nodeId!);
                onClose();
              }}
              className={itemCls}
            >
              <Copy size={13} className="text-slate-400" />
              Dupliquer
            </button>
            <button
              type="button"
              onClick={() => {
                onToggleDisableNode(menu.nodeId!);
                onClose();
              }}
              className={itemCls}
            >
              {nodeDisabled ? (
                <Eye size={13} className="text-emerald-500" />
              ) : (
                <EyeOff size={13} className="text-amber-500" />
              )}
              {nodeDisabled ? 'Réactiver' : 'Désactiver'}
            </button>
            <button
              type="button"
              onClick={() => {
                onDeleteNode(menu.nodeId!);
                onClose();
              }}
              className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-[11.5px] font-semibold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors text-left"
            >
              <Trash2 size={13} />
              Supprimer
            </button>
          </>
        ) : (
          <>
            {onOpenCommandPalette && (
              <button
                type="button"
                onClick={() => {
                  onOpenCommandPalette();
                  onClose();
                }}
                className={itemCls}
              >
                <Command size={13} className="text-emerald-500" />
                Palette de commandes
                <span className="ml-auto text-[9.5px] font-mono text-slate-400">Ctrl+K</span>
              </button>
            )}
            {onAddNode && (
              <>
                <div className="my-1 border-t border-slate-100 dark:border-slate-800" />
                <div className="px-2.5 py-0.5 text-[9.5px] font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1">
                  <Plus size={10} /> Ajout rapide
                </div>
                {QUICK_ADD_TYPES.map((type) => (
                  <button
                    key={type}
                    type="button"
                    onClick={() => {
                      onAddNode(type);
                      onClose();
                    }}
                    className={itemCls}
                  >
                    <span className="truncate">{getCatalogItem(type).label}</span>
                  </button>
                ))}
              </>
            )}
            <div className="my-1 border-t border-slate-100 dark:border-slate-800" />
            <button
              type="button"
              onClick={() => {
                onFitView();
                onClose();
              }}
              className={itemCls}
            >
              <Maximize2 size={13} className="text-slate-400" />
              Ajuster à l’écran
            </button>
            <button
              type="button"
              onClick={() => {
                onAutoLayout();
                onClose();
              }}
              className={itemCls}
            >
              <Network size={13} className="text-slate-400" />
              Auto-layout
              <span className="ml-auto text-[9.5px] font-mono text-slate-400">Ctrl+L</span>
            </button>
          </>
        )}
      </div>
    </div>
  );
};
