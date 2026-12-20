import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Command,
  Download,
  FileCode2,
  FolderOpen,
  LayoutGrid,
  Maximize2,
  Play,
  Plus,
  Redo2,
  RotateCcw,
  Save,
  Search,
  Shapes,
  Sparkles,
  Square,
  Terminal,
  Undo2,
  X,
} from 'lucide-react';
import { WORKFLOW_NODE_CATALOG, WORKFLOW_TEMPLATES } from '../workflowTemplates';
import type { WorkflowDefinition, WorkflowNodeType } from '../workflowTypes';

export interface CommandPaletteItem {
  id: string;
  group: string;
  label: string;
  hint?: string;
  shortcut?: string;
  icon: React.ReactNode;
  run: () => void;
}

interface WorkflowCommandPaletteProps {
  open: boolean;
  savedWorkflows: WorkflowDefinition[];
  isRunning: boolean;
  dryRun: boolean;
  isFullscreen: boolean;
  canUndo: boolean;
  canRedo: boolean;
  onClose: () => void;
  onRunPipeline: () => void;
  onStopPipeline: () => void;
  onSetDryRun: (dryRun: boolean) => void;
  onAutoLayout: () => void;
  onToggleRoutingMode: () => void;
  onTogglePalette: () => void;
  onToggleFullscreen: () => void;
  onToggleLogs: () => void;
  onOpenHealth: () => void;
  onSaveCurrent: () => void;
  onExportJson: () => void;
  onExportLisp: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onAddNode: (type: WorkflowNodeType) => void;
  onLoadWorkflow: (def: WorkflowDefinition) => void;
  onFocusPrompt: () => void;
  onOpenDxfExplorer?: () => void;
}

export const WorkflowCommandPalette: React.FC<WorkflowCommandPaletteProps> = ({
  open,
  savedWorkflows,
  isRunning,
  dryRun,
  isFullscreen,
  canUndo,
  canRedo,
  onClose,
  onRunPipeline,
  onStopPipeline,
  onSetDryRun,
  onAutoLayout,
  onToggleRoutingMode,
  onTogglePalette,
  onToggleFullscreen,
  onToggleLogs,
  onOpenHealth,
  onSaveCurrent,
  onExportJson,
  onExportLisp,
  onUndo,
  onRedo,
  onAddNode,
  onLoadWorkflow,
  onFocusPrompt,
  onOpenDxfExplorer,
}) => {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActiveIndex(0);
    window.requestAnimationFrame(() => inputRef.current?.focus());
  }, [open]);

  const items = useMemo<CommandPaletteItem[]>(() => {
    const base: CommandPaletteItem[] = [
      {
        id: 'run_toggle',
        group: 'Exécution',
        label: isRunning
          ? 'Arrêter le pipeline'
          : dryRun
            ? 'Simuler le pipeline'
            : 'Exécuter dans AutoCAD',
        hint: isRunning ? 'Stop' : dryRun ? 'Simulation sûre' : 'Mode réel',
        icon: isRunning ? <Square size={14} className="text-red-500" /> : <Play size={14} className="text-emerald-500" />,
        run: () => (isRunning ? onStopPipeline() : onRunPipeline()),
      },
      {
        id: 'switch_mode',
        group: 'Exécution',
        label: dryRun ? 'Passer en mode AutoCAD Réel' : 'Passer en mode Simulation',
        icon: <RotateCcw size={14} className="text-amber-500" />,
        run: () => onSetDryRun(!dryRun),
      },
      {
        id: 'health_audit',
        group: 'Qualité & Diagnostic',
        label: 'Ouvrir l’audit pré-vol du graphe',
        hint: 'Cycles, orphelins, actions sensibles',
        icon: <Activity size={14} className="text-sky-500" />,
        run: onOpenHealth,
      },
      {
        id: 'focus_nlp',
        group: 'Navigation',
        label: 'Écrire une commande NLP',
        hint: 'Chercher, LISP, _QSELECT, _FIND…',
        icon: <Sparkles size={14} className="text-emerald-500" />,
        run: onFocusPrompt,
      },
      ...(onOpenDxfExplorer
        ? [
            {
              id: 'open_dxf_explorer',
              group: 'Navigation',
              label: 'Explorer la bibliothèque d’entités DXF',
              hint: '26 familles géométriques, codes DXF, LISP & config',
              icon: <Shapes size={14} className="text-emerald-500" />,
              run: onOpenDxfExplorer,
            },
          ]
        : []),
      {
        id: 'auto_layout',
        group: 'Édition du graphe',
        label: 'Réorganiser automatiquement (Auto-Layout)',
        shortcut: 'Ctrl+L',
        icon: <LayoutGrid size={14} className="text-slate-400" />,
        run: onAutoLayout,
      },
      {
        id: 'toggle_routing',
        group: 'Édition du graphe',
        label: 'Basculer le tracé des liens (Bézier / Orthogonal)',
        icon: <Command size={14} className="text-slate-400" />,
        run: onToggleRoutingMode,
      },
      ...(canUndo
        ? [
            {
              id: 'undo',
              group: 'Édition du graphe',
              label: 'Annuler la dernière action',
              shortcut: 'Ctrl+Z',
              icon: <Undo2 size={14} className="text-slate-400" />,
              run: onUndo,
            },
          ]
        : []),
      ...(canRedo
        ? [
            {
              id: 'redo',
              group: 'Édition du graphe',
              label: 'Rétablir l’action annulée',
              shortcut: 'Ctrl+Y',
              icon: <Redo2 size={14} className="text-slate-400" />,
              run: onRedo,
            },
          ]
        : []),
      {
        id: 'toggle_palette',
        group: 'Navigation',
        label: 'Afficher / masquer la palette de nœuds',
        icon: <Plus size={14} className="text-slate-400" />,
        run: onTogglePalette,
      },
      {
        id: 'toggle_logs',
        group: 'Navigation',
        label: 'Ouvrir / fermer le journal d’exécution',
        icon: <Terminal size={14} className="text-slate-400" />,
        run: onToggleLogs,
      },
      {
        id: 'toggle_fullscreen',
        group: 'Navigation',
        label: isFullscreen ? 'Quitter le plein écran' : 'Passer en plein écran',
        shortcut: 'Échap',
        icon: <Maximize2 size={14} className="text-slate-400" />,
        run: onToggleFullscreen,
      },
      {
        id: 'save_current',
        group: 'Fichier & Export',
        label: 'Sauvegarder le pipeline actif',
        icon: <Save size={14} className="text-emerald-500" />,
        run: onSaveCurrent,
      },
      {
        id: 'export_lisp',
        group: 'Fichier & Export',
        label: 'Exporter le pipeline en AutoLISP (.lsp)',
        hint: 'Prêt pour _APPLOAD dans AutoCAD',
        icon: <FileCode2 size={14} className="text-sky-500" />,
        run: onExportLisp,
      },
      {
        id: 'export_json',
        group: 'Fichier & Export',
        label: 'Exporter le pipeline en JSON (.kjlflow.json)',
        icon: <Download size={14} className="text-slate-400" />,
        run: onExportJson,
      },
    ];

    const addNodeItems: CommandPaletteItem[] = WORKFLOW_NODE_CATALOG.map((item) => ({
      id: `add_${item.type}`,
      group: 'Ajouter un nœud',
      label: `Ajouter : ${item.label}`,
      hint: item.shortDesc,
      icon: <Plus size={13} className="text-emerald-500" />,
      run: () => onAddNode(item.type),
    }));

    const savedItems: CommandPaletteItem[] = savedWorkflows.map((sw) => ({
      id: `saved_${sw.id}`,
      group: 'Mes pipelines',
      label: sw.name,
      hint: `${sw.nodes.length} étapes`,
      icon: <FolderOpen size={13} className="text-amber-500" />,
      run: () => onLoadWorkflow(sw),
    }));

    const templateItems: CommandPaletteItem[] = WORKFLOW_TEMPLATES.map((tpl) => ({
      id: `tpl_${tpl.id}`,
      group: 'Modèles prêts à l’emploi',
      label: tpl.name,
      hint: `${tpl.category || 'Général'} · ${tpl.nodes.length} nœuds`,
      icon: <FolderOpen size={13} className="text-sky-500" />,
      run: () => onLoadWorkflow(tpl),
    }));

    return [...base, ...addNodeItems, ...savedItems, ...templateItems];
  }, [
    isRunning,
    dryRun,
    isFullscreen,
    canUndo,
    canRedo,
    savedWorkflows,
    onRunPipeline,
    onStopPipeline,
    onSetDryRun,
    onOpenHealth,
    onFocusPrompt,
    onAutoLayout,
    onToggleRoutingMode,
    onUndo,
    onRedo,
    onTogglePalette,
    onToggleLogs,
    onToggleFullscreen,
    onSaveCurrent,
    onExportLisp,
    onExportJson,
    onAddNode,
    onLoadWorkflow,
    onOpenDxfExplorer,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items.slice(0, 36);
    return items
      .filter(
        (it) =>
          it.label.toLowerCase().includes(q) ||
          it.group.toLowerCase().includes(q) ||
          (it.hint || '').toLowerCase().includes(q)
      )
      .slice(0, 40);
  }, [items, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  if (!open) return null;

  const grouped = new Map<string, Array<{ item: CommandPaletteItem; flatIdx: number }>>();
  filtered.forEach((item, flatIdx) => {
    const arr = grouped.get(item.group) || [];
    arr.push({ item, flatIdx });
    grouped.set(item.group, arr);
  });

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((i) => (filtered.length > 0 ? (i + 1) % filtered.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((i) =>
        filtered.length > 0 ? (i - 1 + filtered.length) % filtered.length : 0
      );
    } else if (e.key === 'Enter' && filtered[activeIndex]) {
      e.preventDefault();
      const target = filtered[activeIndex];
      onClose();
      target.run();
    }
  };

  return (
    <div
      className="fixed inset-0 z-[220] bg-slate-950/55 backdrop-blur-[2px] flex items-start justify-center pt-[12vh] px-4"
      onMouseDown={onClose}
    >
      <div
        role="dialog"
        aria-label="Palette de commandes Workflows Studio"
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
        className="w-full max-w-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl overflow-hidden"
      >
        <div className="px-3.5 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2.5">
          <Search size={15} className="text-slate-400 shrink-0" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Rechercher une action, un nœud, un modèle, LISP, audit…"
            className="flex-1 bg-transparent text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X size={14} />
          </button>
        </div>

        <div className="max-h-[55vh] overflow-y-auto p-1.5 space-y-2">
          {filtered.length === 0 ? (
            <p className="px-3 py-6 text-center text-xs text-slate-400">
              Aucun résultat pour « {query} ».
            </p>
          ) : (
            Array.from(grouped.entries()).map(([group, entries]) => (
              <div key={group}>
                <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500">
                  {group}
                </div>
                <div className="space-y-0.5">
                  {entries.map(({ item, flatIdx }) => {
                    const isActive = flatIdx === activeIndex;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onMouseEnter={() => setActiveIndex(flatIdx)}
                        onClick={() => {
                          onClose();
                          item.run();
                        }}
                        className={`w-full px-2.5 py-2 rounded-xl flex items-center justify-between gap-3 text-left transition-colors ${
                          isActive
                            ? 'bg-emerald-500/12 text-emerald-900 dark:text-emerald-100'
                            : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/70'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="shrink-0">{item.icon}</span>
                          <div className="min-w-0">
                            <p className="text-xs font-medium truncate">{item.label}</p>
                            {item.hint && (
                              <p className="text-[10px] text-slate-400 dark:text-slate-500 truncate">
                                {item.hint}
                              </p>
                            )}
                          </div>
                        </div>
                        {item.shortcut && (
                          <kbd className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[10px] font-mono text-slate-500 shrink-0">
                            {item.shortcut}
                          </kbd>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))
          )}
        </div>

        <div className="px-3.5 py-2 border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 flex items-center justify-between text-[10px] text-slate-400">
          <span>↑↓ naviguer · Entrée exécuter · Échap fermer</span>
          <span className="font-mono">Ctrl+K</span>
        </div>
      </div>
    </div>
  );
};
