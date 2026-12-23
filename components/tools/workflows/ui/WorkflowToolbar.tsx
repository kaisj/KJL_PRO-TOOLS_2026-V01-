import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Braces,
  CheckCircle2,
  ChevronDown,
  Command,
  Copy,
  CopyPlus,
  Download,
  FileCode2,
  FilePlus2,
  FolderOpen,
  GitBranch,
  Info,
  Layers,
  Maximize2,
  Minimize2,
  PanelLeftClose,
  PanelLeftOpen,
  Play,
  Plus,
  Radio,
  Redo2,
  Save,
  Search,
  Shapes,
  Square,
  Star,
  Trash2,
  Undo2,
  Upload,
} from 'lucide-react';
import { WorkflowHelpButton } from '../WorkflowHelpSystem';
import { CAD_ENTITY_CATALOG } from '../cadEntities';
import type { WorkflowHealthReport } from '../editor/WorkflowHealthAnalyzer';
import { WORKFLOW_TEMPLATES } from '../workflowTemplates';
import type { WorkflowDefinition } from '../workflowTypes';

interface WorkflowToolbarProps {
  workflow: WorkflowDefinition;
  savedWorkflows: WorkflowDefinition[];
  activeFile: string;
  showPalette: boolean;
  isFullscreen?: boolean;
  dryRun: boolean;
  isRunning: boolean;
  inspectHelpActive: boolean;
  tourActive: boolean;
  canUndo?: boolean;
  canRedo?: boolean;
  undoLabel?: string;
  redoLabel?: string;
  onUndo?: () => void;
  onRedo?: () => void;
  onTogglePalette: () => void;
  onRenameWorkflow: (name: string) => void;
  onLoadWorkflow: (def: WorkflowDefinition) => void;
  onNewBlankWorkflow: () => void;
  onInsertIntoCanvas: (def: WorkflowDefinition) => void;
  onTogglePinSaved: (id: string) => void;
  onDeleteSaved: (id: string) => void;
  onSaveCurrent: () => void;
  onOpenSaveAs: (source: WorkflowDefinition, appendCopySuffix: boolean) => void;
  onImportJson: (ev: React.ChangeEvent<HTMLInputElement>) => void;
  onExportJson: () => void;
  onSetDryRun: (dryRun: boolean) => void;
  onRunPipeline: () => void;
  onStopPipeline: () => void;
  onOpenBatchModal?: () => void;
  onOpenMacroRecorder?: () => void;
  onToggleInspectHelp: () => void;
  onStartTour: () => void;
  onToggleFullscreen?: () => void;
  healthReport?: WorkflowHealthReport;
  healthOpen?: boolean;
  onToggleHealth?: () => void;
  onCloseHealth?: () => void;
  onFocusNode?: (nodeId: string) => void;
  onOpenCommandPalette?: () => void;
  onExportLisp?: () => void;
  variableCount?: number;
  onOpenVariables?: () => void;
  onOpenDxfExplorer?: () => void;
  simStepDelayMs?: number;
  onChangeSimStepDelayMs?: (ms: number) => void;
}

export const WorkflowToolbar: React.FC<WorkflowToolbarProps> = ({
  workflow,
  savedWorkflows,
  activeFile,
  showPalette,
  isFullscreen = false,
  dryRun,
  isRunning,
  inspectHelpActive,
  tourActive,
  canUndo = false,
  canRedo = false,
  undoLabel,
  redoLabel,
  onUndo,
  onRedo,
  onTogglePalette,
  onRenameWorkflow,
  onLoadWorkflow,
  onNewBlankWorkflow,
  onInsertIntoCanvas,
  onTogglePinSaved,
  onDeleteSaved,
  onSaveCurrent,
  onOpenSaveAs,
  onImportJson,
  onExportJson,
  onSetDryRun,
  onRunPipeline,
  onStopPipeline,
  onOpenBatchModal,
  onOpenMacroRecorder,
  onToggleInspectHelp,
  onStartTour,
  onToggleFullscreen,
  healthReport,
  healthOpen = false,
  onToggleHealth,
  onCloseHealth,
  onFocusNode,
  onOpenCommandPalette,
  onExportLisp,
  variableCount = 0,
  onOpenVariables,
  onOpenDxfExplorer,
  simStepDelayMs = 0,
  onChangeSimStepDelayMs,
}) => {
  const [showTemplateMenu, setShowTemplateMenu] = useState(false);
  const [menuSearch, setMenuSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const templateMenuRef = useRef<HTMLDivElement>(null);
  const healthMenuRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (templateMenuRef.current && !templateMenuRef.current.contains(e.target as Node)) {
        setShowTemplateMenu(false);
      }
      if (healthOpen && healthMenuRef.current && !healthMenuRef.current.contains(e.target as Node)) {
        onCloseHealth?.();
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, [healthOpen, onCloseHealth]);

  const templateCategories = Array.from(
    new Set(WORKFLOW_TEMPLATES.map((t) => t.category || 'Général'))
  );
  const query = menuSearch.trim().toLowerCase();
  const savedEntry = savedWorkflows.find((sw) => sw.id === workflow.id);
  const titleStatus = workflow.isTemplate
    ? 'Modèle prédéfini'
    : savedEntry
      ? 'Enregistré'
      : 'Non enregistré';

  return (
    <header className="shrink-0 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-2.5 min-w-0">
        <button
          type="button"
          onClick={onTogglePalette}
          title={showPalette ? 'Masquer la palette' : 'Afficher la palette'}
          className="p-2 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
        >
          {showPalette ? <PanelLeftClose size={15} /> : <PanelLeftOpen size={15} />}
        </button>

        {onUndo && onRedo && (
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onUndo}
              disabled={!canUndo}
              title={undoLabel ? `Annuler : ${undoLabel} (Ctrl+Z)` : 'Annuler (Ctrl+Z)'}
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35 disabled:pointer-events-none transition-colors"
            >
              <Undo2 size={14} />
            </button>
            <button
              type="button"
              onClick={onRedo}
              disabled={!canRedo}
              title={redoLabel ? `Rétablir : ${redoLabel} (Ctrl+Y)` : 'Rétablir (Ctrl+Y)'}
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35 disabled:pointer-events-none transition-colors"
            >
              <Redo2 size={14} />
            </button>
          </div>
        )}

        <div className="flex items-center gap-2 min-w-0">
          <GitBranch size={17} className="text-emerald-500 shrink-0" />
          <input
            value={workflow.name}
            onChange={(e) => onRenameWorkflow(e.target.value)}
            placeholder="Titre du workflow"
            aria-label="Titre du workflow"
            title="Titre du workflow — cliquez pour renommer"
            className="bg-transparent border border-transparent hover:border-slate-200 dark:hover:border-slate-800 focus:border-emerald-500 focus:bg-slate-50 dark:focus:bg-slate-950 rounded-lg px-2 py-1 text-sm font-semibold text-slate-900 dark:text-white focus:outline-none min-w-[200px] max-w-[320px]"
          />
          <span
            title={
              workflow.isTemplate
                ? 'Workflow chargé depuis les modèles prêts à l’emploi'
                : savedEntry
                  ? 'Workflow enregistré dans vos modèles'
                  : 'Workflow non encore enregistré dans vos modèles'
            }
            className={`hidden sm:inline-flex px-1.5 py-0.5 rounded-md border text-[9.5px] font-medium whitespace-nowrap ${
              workflow.isTemplate
                ? 'border-sky-200 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300'
                : savedEntry
                  ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300'
                  : 'border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 text-amber-700 dark:text-amber-300'
            }`}
          >
            {titleStatus}
          </span>
        </div>

        <span className="hidden xl:inline text-xs font-mono tabular-nums text-slate-400 dark:text-slate-500 whitespace-nowrap">
          {workflow.nodes.length} étapes · {workflow.edges.length} liens
          {activeFile ? ` · ${activeFile}` : ''}
        </span>
      </div>

      {/* Right Toolbar Actions */}
      <div className="flex items-center gap-2 flex-wrap">
        {/* Templates & Saved Dropdown */}
        <div ref={templateMenuRef} data-wf-help="templates" className="relative">
          <button
            type="button"
            onClick={() => setShowTemplateMenu((p) => !p)}
            className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 hover:border-emerald-500 text-xs font-medium text-slate-700 dark:text-slate-200 flex items-center gap-1.5 whitespace-nowrap transition-colors"
          >
            <FolderOpen size={14} className="text-emerald-500" />
            Modèles & Pipelines
            <ChevronDown size={13} />
          </button>

          {showTemplateMenu && (
            <div className="absolute left-0 mt-1.5 w-96 max-w-[calc(100vw-2rem)] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-2xl z-50 overflow-hidden">
              <div className="p-2.5 bg-slate-50 dark:bg-slate-950 border-b border-slate-100 dark:border-slate-800 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                    Bibliothèque & Modèles réutilisables
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      onNewBlankWorkflow();
                      setShowTemplateMenu(false);
                    }}
                    className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400 hover:underline flex items-center gap-1"
                  >
                    <FilePlus2 size={12} />
                    Nouveau vierge
                  </button>
                </div>
                <div className="relative">
                  <Search
                    size={12}
                    className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400"
                  />
                  <input
                    value={menuSearch}
                    onChange={(e) => setMenuSearch(e.target.value)}
                    placeholder="Filtrer par nom ou catégorie..."
                    className="w-full pl-7 pr-2.5 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-800 dark:text-slate-200 focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              {savedWorkflows.length > 0 && (
                <>
                  <div className="px-3 py-1.5 bg-slate-50/70 dark:bg-slate-950/70 border-b border-slate-100 dark:border-slate-800">
                    <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                      Mes modèles enregistrés ({savedWorkflows.length})
                    </span>
                  </div>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-52 overflow-y-auto">
                    {[...savedWorkflows]
                      .sort((a, b) => Number(Boolean(b.isPinned)) - Number(Boolean(a.isPinned)))
                      .filter((sw) => {
                        if (!query) return true;
                        return (
                          sw.name.toLowerCase().includes(query) ||
                          (sw.category || '').toLowerCase().includes(query) ||
                          (sw.description || '').toLowerCase().includes(query)
                        );
                      })
                      .map((sw) => (
                        <div
                          key={sw.id}
                          className="px-3 py-2 flex items-center justify-between gap-2 hover:bg-slate-50 dark:hover:bg-slate-800/60"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              onLoadWorkflow(sw);
                              setShowTemplateMenu(false);
                            }}
                            className="flex-1 min-w-0 text-left"
                          >
                            <div className="flex items-center gap-1.5">
                              {sw.isPinned && (
                                <Star size={11} className="text-amber-500 fill-amber-500 shrink-0" />
                              )}
                              <p className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">
                                {sw.name}
                              </p>
                            </div>
                            <p className="text-[10.5px] font-mono text-slate-400 truncate">
                              {sw.category || 'Personnalisé'} · {sw.nodes.length} étapes
                            </p>
                          </button>
                          <div className="flex items-center gap-0.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => onTogglePinSaved(sw.id)}
                              title={sw.isPinned ? 'Retirer des favoris' : 'Épingler en favori'}
                              className={`p-1 rounded transition-colors ${
                                sw.isPinned
                                  ? 'text-amber-500 hover:bg-amber-500/10'
                                  : 'text-slate-400 hover:text-amber-500'
                              }`}
                            >
                              <Star size={12} />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                onInsertIntoCanvas(sw);
                                setShowTemplateMenu(false);
                              }}
                              title="Réutiliser : insérer dans le graphe courant"
                              className="p-1 rounded text-slate-400 hover:text-emerald-500"
                            >
                              <Plus size={12} />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                onOpenSaveAs(sw, true);
                                setShowTemplateMenu(false);
                              }}
                              title="Dupliquer / Sauvegarder sous…"
                              className="p-1 rounded text-slate-400 hover:text-sky-500"
                            >
                              <Copy size={12} />
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteSaved(sw.id)}
                              title="Supprimer"
                              className="p-1 rounded text-slate-400 hover:text-red-500"
                            >
                              <Trash2 size={12} />
                            </button>
                          </div>
                        </div>
                      ))}
                  </div>
                </>
              )}

              <div className="px-3 py-1.5 bg-slate-50/70 dark:bg-slate-950/70 border-y border-slate-100 dark:border-slate-800 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                    Modèles prêts à l’emploi ({WORKFLOW_TEMPLATES.length})
                  </span>
                  {selectedCategory !== 'ALL' && (
                    <button
                      type="button"
                      onClick={() => setSelectedCategory('ALL')}
                      className="text-[10px] text-emerald-600 dark:text-emerald-400 hover:underline"
                    >
                      Tout afficher
                    </button>
                  )}
                </div>
                <div className="flex gap-1 flex-wrap">
                  <button
                    type="button"
                    onClick={() => setSelectedCategory('ALL')}
                    className={`px-1.5 py-0.5 rounded text-[10px] font-medium border transition-colors ${
                      selectedCategory === 'ALL'
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : 'bg-white dark:bg-slate-900 text-slate-500 border-slate-200 dark:border-slate-700 hover:border-emerald-400'
                    }`}
                  >
                    Tous
                  </button>
                  {templateCategories.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setSelectedCategory(cat)}
                      className={`px-1.5 py-0.5 rounded text-[10px] font-medium border transition-colors ${
                        selectedCategory === cat
                          ? 'bg-emerald-600 text-white border-emerald-600'
                          : 'bg-white dark:bg-slate-900 text-slate-500 border-slate-200 dark:border-slate-700 hover:border-emerald-400'
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-64 overflow-y-auto">
                {WORKFLOW_TEMPLATES.filter((tpl) => {
                  const cat = tpl.category || 'Général';
                  if (selectedCategory !== 'ALL' && cat !== selectedCategory) return false;
                  if (!query) return true;
                  return (
                    tpl.name.toLowerCase().includes(query) ||
                    cat.toLowerCase().includes(query) ||
                    (tpl.description || '').toLowerCase().includes(query)
                  );
                }).map((tpl) => (
                  <div
                    key={tpl.id}
                    className="px-3 py-2 flex items-start justify-between gap-2 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onLoadWorkflow(tpl);
                        setShowTemplateMenu(false);
                      }}
                      className="flex-1 min-w-0 text-left"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">
                          {tpl.name}
                        </span>
                        <span className="text-[10px] font-mono text-slate-400 shrink-0">
                          {tpl.nodes.length} nœuds
                        </span>
                      </div>
                      <p className="text-[10px] text-emerald-600 dark:text-emerald-400 font-medium mt-0.5">
                        {tpl.category || 'Général'}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-2">
                        {tpl.description}
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onInsertIntoCanvas(tpl);
                        setShowTemplateMenu(false);
                      }}
                      title="Insérer ce modèle dans le graphe courant"
                      className="p-1 mt-0.5 rounded text-slate-400 hover:text-emerald-500 shrink-0"
                    >
                      <Plus size={12} />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div data-wf-help="save-share" className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onSaveCurrent}
            title="Enregistrer ce workflow dans mes modèles"
            className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-emerald-500 text-xs font-medium text-slate-700 dark:text-slate-200 flex items-center gap-1.5 whitespace-nowrap transition-colors"
          >
            <Save size={13} />
            Sauvegarder
          </button>

          <button
            type="button"
            onClick={() => onOpenSaveAs(workflow, true)}
            title="Enregistrer dans mes modèles sous un nouveau nom"
            className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-sky-500 text-xs font-medium text-slate-700 dark:text-slate-200 flex items-center gap-1.5 whitespace-nowrap transition-colors"
          >
            <CopyPlus size={13} className="text-sky-500" />
            Sauvegarder sous…
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            title="Importer un fichier .kjlflow.json"
            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-emerald-500 text-slate-600 dark:text-slate-300 transition-colors"
          >
            <Upload size={14} />
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,.kjlflow.json"
            onChange={onImportJson}
            className="hidden"
          />

          <button
            type="button"
            onClick={onExportJson}
            title="Exporter en JSON (.kjlflow.json)"
            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-emerald-500 text-slate-600 dark:text-slate-300 transition-colors"
          >
            <Download size={14} />
          </button>

          {onExportLisp && (
            <button
              type="button"
              onClick={onExportLisp}
              title="Exporter le pipeline en script AutoLISP (.lsp)"
              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-sky-500 text-slate-600 dark:text-slate-300 hover:text-sky-600 dark:hover:text-sky-400 transition-colors"
            >
              <FileCode2 size={14} />
            </button>
          )}
        </div>

        {/* Pre-flight Health Audit Badge & Popover */}
        {healthReport && onToggleHealth && (
          <div ref={healthMenuRef} className="relative">
            <button
              type="button"
              onClick={onToggleHealth}
              title={`Audit pré-vol du graphe — Score ${healthReport.score}/100`}
              className={`px-2 py-1.5 rounded-lg border text-[11px] font-mono tabular-nums flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                healthReport.errors > 0
                  ? 'border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300'
                  : healthReport.warnings > 0
                    ? 'border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 text-amber-700 dark:text-amber-300'
                    : 'border-emerald-200 dark:border-emerald-800/80 bg-emerald-50/70 dark:bg-emerald-950/25 text-emerald-700 dark:text-emerald-300'
              }`}
            >
              <Activity size={13} />
              <span>{healthReport.score}</span>
              {healthReport.errors > 0 ? (
                <span className="hidden md:inline">· {healthReport.errors} err.</span>
              ) : healthReport.warnings > 0 ? (
                <span className="hidden md:inline">· {healthReport.warnings} al.</span>
              ) : null}
            </button>

            {healthOpen && (
              <div className="absolute right-0 mt-1.5 w-80 max-w-[calc(100vw-2rem)] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-2xl z-50 overflow-hidden">
                <div className="px-3 py-2 bg-slate-50 dark:bg-slate-950 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                    Audit pré-vol du pipeline
                  </span>
                  <span className="text-[11px] font-mono tabular-nums font-semibold text-slate-500">
                    {healthReport.score}/100
                  </span>
                </div>
                <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                  {healthReport.issues.length === 0 ? (
                    <div className="px-3 py-4 flex items-center gap-2 text-xs text-emerald-600 dark:text-emerald-400">
                      <CheckCircle2 size={15} />
                      <span>Aucun problème détecté. Pipeline prêt à exécuter.</span>
                    </div>
                  ) : (
                    healthReport.issues.map((issue) => (
                      <button
                        key={issue.id}
                        type="button"
                        onClick={() => {
                          if (issue.nodeId) onFocusNode?.(issue.nodeId);
                          onCloseHealth?.();
                        }}
                        className="w-full px-3 py-2.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors flex items-start gap-2"
                      >
                        {issue.severity === 'error' ? (
                          <AlertTriangle size={13} className="text-red-500 shrink-0 mt-0.5" />
                        ) : issue.severity === 'warning' ? (
                          <AlertTriangle size={13} className="text-amber-500 shrink-0 mt-0.5" />
                        ) : (
                          <Info size={13} className="text-sky-500 shrink-0 mt-0.5" />
                        )}
                        <div className="min-w-0">
                          <p className="text-[11.5px] font-medium text-slate-800 dark:text-slate-100 leading-snug">
                            {issue.message}
                          </p>
                          {issue.suggestion && (
                            <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                              {issue.suggestion}
                            </p>
                          )}
                        </div>
                      </button>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Global Variables Trigger */}
        {onOpenVariables && (
          <button
            type="button"
            onClick={onOpenVariables}
            title="Variables globales du workflow (${NOM})"
            className={`px-2 py-1.5 rounded-lg border text-[11px] font-mono flex items-center gap-1 whitespace-nowrap transition-colors ${
              variableCount > 0
                ? 'border-sky-300 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/30 text-sky-700 dark:text-sky-300'
                : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-300 hover:border-sky-500'
            }`}
          >
            <Braces size={12} />
            <span className="tabular-nums">{variableCount}</span>
          </button>
        )}

        {/* DXF Entity Library Explorer Trigger */}
        {onOpenDxfExplorer && (
          <button
            type="button"
            onClick={onOpenDxfExplorer}
            title="Explorer la bibliothèque complète d’entités DXF"
            className="px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 hover:border-emerald-500 text-slate-600 dark:text-slate-300 flex items-center gap-1 text-[11px] font-medium whitespace-nowrap transition-colors"
          >
            <Shapes size={12} className="text-emerald-600 dark:text-emerald-400" />
            <span className="hidden lg:inline">DXF</span>
            <span className="font-mono tabular-nums text-slate-400">{CAD_ENTITY_CATALOG.length}</span>
          </button>
        )}

        {/* Simulation Cadence Selector (visible only in simulation mode) */}
        {dryRun && onChangeSimStepDelayMs && (
          <select
            value={String(simStepDelayMs)}
            onChange={(e) => onChangeSimStepDelayMs(Number(e.target.value) || 0)}
            title="Cadence de simulation pas à pas"
            className="px-1.5 py-1.5 rounded-lg border border-amber-200 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/30 text-[11px] font-mono text-amber-700 dark:text-amber-300 focus:outline-none"
          >
            <option value="0">Turbo</option>
            <option value="220">2×</option>
            <option value="520">1×</option>
            <option value="900">0.5×</option>
          </select>
        )}

        {/* Command Palette Trigger */}
        {onOpenCommandPalette && (
          <button
            type="button"
            onClick={onOpenCommandPalette}
            title="Ouvrir la palette de commandes (Ctrl+K)"
            className="px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 hover:border-emerald-500 text-slate-600 dark:text-slate-300 flex items-center gap-1 text-[11px] font-mono whitespace-nowrap transition-colors"
          >
            <Command size={12} />
            <span className="hidden lg:inline">K</span>
          </button>
        )}

        {/* Dry-Run vs Real Mode Segmented Switch */}
        <div
          data-wf-help="exec-mode"
          className="flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800"
        >
          <button
            type="button"
            onClick={() => onSetDryRun(true)}
            className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
              dryRun
                ? 'bg-white dark:bg-slate-800 text-amber-600 dark:text-amber-400 shadow-sm'
                : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            Simulation
          </button>
          <button
            type="button"
            onClick={() => onSetDryRun(false)}
            className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
              !dryRun
                ? 'bg-white dark:bg-slate-800 text-emerald-600 dark:text-emerald-400 shadow-sm'
                : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            AutoCAD Réel
          </button>
        </div>

        {/* Batch multi-DWG */}
        {onOpenBatchModal && (
          <button
            type="button"
            onClick={onOpenBatchModal}
            disabled={workflow.nodes.length === 0 || isRunning}
            title="Exécuter ce workflow sur plusieurs dessins ouverts dans AutoCAD"
            className="px-3 py-1.5 rounded-lg border border-sky-300 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/30 text-sky-700 dark:text-sky-300 text-xs font-medium flex items-center gap-1.5 whitespace-nowrap hover:bg-sky-100 dark:hover:bg-sky-900/40 disabled:opacity-50 transition-colors"
          >
            <Layers size={13} />
            Lot…
          </button>
        )}

        {/* Macro recorder */}
        {onOpenMacroRecorder && (
          <button
            type="button"
            onClick={onOpenMacroRecorder}
            disabled={isRunning}
            title="Enregistrer vos commandes AutoCAD pour les transformer en workflow"
            className="px-3 py-1.5 rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300 text-xs font-medium flex items-center gap-1.5 whitespace-nowrap hover:bg-red-100 dark:hover:bg-red-900/40 disabled:opacity-50 transition-colors"
          >
            <Radio size={13} />
            Macro…
          </button>
        )}

        {/* Primary Execute / Stop CTA */}
        <div data-wf-help="run-btn">
          {isRunning ? (
            <button
              type="button"
              onClick={onStopPipeline}
              className="px-4 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors"
            >
              <Square size={13} />
              Arrêter
            </button>
          ) : (
            <button
              type="button"
              onClick={onRunPipeline}
              disabled={workflow.nodes.length === 0}
              className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shadow-sm disabled:opacity-50 transition-colors"
            >
              <Play size={13} />
              {dryRun ? 'Simuler' : 'Exécuter'}
            </button>
          )}
        </div>

        {/* Unified Interactive Help Widget */}
        <WorkflowHelpButton
          inspectHelpActive={inspectHelpActive}
          tourActive={tourActive}
          onToggleInspectHelp={onToggleInspectHelp}
          onStartTour={onStartTour}
        />

        {onToggleFullscreen && (
          <button
            type="button"
            onClick={onToggleFullscreen}
            aria-pressed={isFullscreen}
            title={
              isFullscreen
                ? 'Quitter le mode plein écran (Échap)'
                : 'Passer Workflows Studio en plein écran'
            }
            className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium flex items-center gap-1.5 whitespace-nowrap transition-colors ${
              isFullscreen
                ? 'border-emerald-500 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20'
                : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-200 hover:border-emerald-500'
            }`}
          >
            {isFullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
            <span className="hidden sm:inline">
              {isFullscreen ? 'Quitter (Échap)' : 'Plein écran'}
            </span>
          </button>
        )}
      </div>
    </header>
  );
};
