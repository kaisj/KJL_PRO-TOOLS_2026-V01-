import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CircleDot,
  Database,
  Eye,
  EyeOff,
  HelpCircle,
  Loader2,
  Plus,
  Sliders,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import type { SelectableBlockItem } from '../BlockNameSelector';
import type { SelectableLayerItem } from '../LayerComboSelector';
import { ActionAutomationInspector } from './inspector/ActionAutomationInspector';
import { ActionCadInspector } from './inspector/ActionCadInspector';
import {
  INSPECTOR_INPUT_CLASS,
  type InspectorSectionProps,
} from './inspector/InspectorShared';
import { LogicAndOutputInspector } from './inspector/LogicAndOutputInspector';
import { SourceNodeInspector } from './inspector/SourceNodeInspector';
import { WorkflowPortDataInspector } from './ui/WorkflowPortDataInspector';
import { NODE_FLOW_CONTRACTS } from './workflowHelpData';
import { getCatalogItem } from './workflowTemplates';
import { NodeExecutionState, WorkflowNode, WorkflowNodeType } from './workflowTypes';

interface WorkflowInspectorProps {
  node: WorkflowNode | null;
  execState?: NodeExecutionState;
  drawingLayers: SelectableLayerItem[];
  drawingBlocks: SelectableBlockItem[];
  linetypes: string[];
  isRefreshingContext: boolean;
  onRefreshLayers: () => void;
  onRefreshBlocks: () => void;
  onUpdateNode: (nodeId: string, patch: Partial<WorkflowNode>) => void;
  onUpdateConfig: (nodeId: string, configPatch: Record<string, unknown>) => void;
  onDeleteNode: (nodeId: string) => void;
  onQuickChainNext?: (sourceNodeId: string, nextType: WorkflowNodeType) => void;
  hasBreakpoint?: boolean;
  onToggleBreakpoint?: (nodeId: string) => void;
  onOpenDxfExplorer?: (initialEntity?: string) => void;
  onClose: () => void;
}

const INSPECTOR_SECTION_REGISTRY: Record<
  WorkflowNodeType,
  React.ComponentType<InspectorSectionProps>
> = {
  source_query_entities: SourceNodeInspector,
  source_search_cad: SourceNodeInspector,
  source_select_cad: SourceNodeInspector,
  source_scan_blocks: SourceNodeInspector,
  source_fetch_layers: SourceNodeInspector,
  source_manual_handles: SourceNodeInspector,
  action_create_layer: ActionCadInspector,
  action_batch_modify: ActionCadInspector,
  action_colorize_blocks: ActionCadInspector,
  action_highlight_blocks: ActionCadInspector,
  action_clear_highlights: ActionCadInspector,
  action_drawing_cleanup: ActionCadInspector,
  action_purge_blocks: ActionCadInspector,
  action_replace_blocks: ActionCadInspector,
  action_transform_handles: ActionCadInspector,
  action_cad_command: ActionAutomationInspector,
  action_cad_script: ActionAutomationInspector,
  action_distribute_polyline: ActionAutomationInspector,
  action_sync_takeoff_mleaders: ActionAutomationInspector,
  action_edit_attributes: ActionAutomationInspector,
  logic_filter: LogicAndOutputInspector,
  logic_condition: LogicAndOutputInspector,
  logic_foreach: LogicAndOutputInspector,
  logic_pause: LogicAndOutputInspector,
  output_zoom_entities: LogicAndOutputInspector,
  output_cad_table: LogicAndOutputInspector,
  output_export_excel: LogicAndOutputInspector,
  output_summary_report: LogicAndOutputInspector,
};

const WorkflowInspector: React.FC<WorkflowInspectorProps> = ({
  node,
  execState,
  drawingLayers,
  drawingBlocks,
  linetypes,
  isRefreshingContext,
  onRefreshLayers,
  onRefreshBlocks,
  onUpdateNode,
  onUpdateConfig,
  onDeleteNode,
  onQuickChainNext,
  hasBreakpoint = false,
  onToggleBreakpoint,
  onOpenDxfExplorer,
  onClose,
}) => {
  const [showFlowHelp, setShowFlowHelp] = useState(false);
  const [showDataInspector, setShowDataInspector] = useState(false);

  if (!node) return null;

  const meta = getCatalogItem(node.type);
  const contract = NODE_FLOW_CONTRACTS[node.type];
  const cfg = node.config || {};
  const setCfg = (key: string, value: unknown) => onUpdateConfig(node.id, { [key]: value });
  const SectionComponent = INSPECTOR_SECTION_REGISTRY[node.type];

  return (
    <aside
      data-wf-help="inspector"
      className="w-80 xl:w-96 shrink-0 bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 flex flex-col h-full overflow-hidden"
    >
      {/* Header */}
      <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Sliders size={15} className="text-emerald-500 shrink-0" />
          <div className="min-w-0">
            <h3 className="text-xs font-semibold text-slate-900 dark:text-white truncate">
              Inspecteur d’étape
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {meta.label}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1">
          {onToggleBreakpoint && (
            <button
              type="button"
              onClick={() => onToggleBreakpoint(node.id)}
              title={hasBreakpoint ? 'Retirer le point d’arrêt (F9)' : 'Poser un point d’arrêt (F9)'}
              className={`p-1.5 rounded-lg transition-colors ${
                hasBreakpoint
                  ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                  : 'text-slate-400 hover:text-rose-500 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <CircleDot size={15} />
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowFlowHelp((p) => !p)}
            title="Afficher le contrat Entrée → Sortie et les enchaînements conseillés"
            className={`p-1.5 rounded-lg transition-colors ${
              showFlowHelp
                ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                : 'text-slate-400 hover:text-emerald-600 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <HelpCircle size={15} />
          </button>
          <button
            type="button"
            onClick={onClose}
            title="Fermer l’inspecteur"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X size={15} />
          </button>
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto p-4 space-y-5">
        {showFlowHelp && contract && (
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-emerald-500/30 space-y-2 text-[11px]">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                Contrat de flux · {meta.label}
              </span>
              <button
                type="button"
                onClick={() => setShowFlowHelp(false)}
                className="text-slate-400 hover:text-slate-600"
              >
                ×
              </button>
            </div>
            <p className="text-slate-600 dark:text-slate-300">
              <span className="font-semibold text-slate-800 dark:text-slate-100">Entrée : </span>
              {contract.inputs}
            </p>
            <p className="text-slate-600 dark:text-slate-300">
              <span className="font-semibold text-slate-800 dark:text-slate-100">Action : </span>
              {contract.operation}
            </p>
            <p className="text-slate-600 dark:text-slate-300">
              <span className="font-semibold text-slate-800 dark:text-slate-100">Sortie : </span>
              {contract.outputs}
            </p>
            <p className="text-slate-500 dark:text-slate-400 pt-1 border-t border-slate-200/70 dark:border-slate-800">
              <span className="font-semibold text-slate-700 dark:text-slate-200">Conseil : </span>
              {contract.tip}
            </p>
            {onQuickChainNext && contract.recommendedNext.length > 0 && (
              <div className="pt-1.5 space-y-1">
                <span className="block text-[10px] font-semibold text-slate-500">
                  Enchaînements recommandés :
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {contract.recommendedNext.map((nextType) => {
                    const nextMeta = getCatalogItem(nextType);
                    return (
                      <button
                        key={nextType}
                        type="button"
                        onClick={() => onQuickChainNext(node.id, nextType)}
                        className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-emerald-500 text-[10.5px] font-medium text-slate-700 dark:text-slate-200 flex items-center gap-1 transition-colors"
                      >
                        <Plus size={11} className="text-emerald-500" />
                        {nextMeta.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {/* General Identity */}
        <div className="space-y-3">
          <div>
            <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
              Nom de l’étape
            </label>
            <input
              value={node.label}
              onChange={(e) => onUpdateNode(node.id, { label: e.target.value })}
              className={INSPECTOR_INPUT_CLASS}
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => onUpdateNode(node.id, { disabled: !node.disabled })}
              className={`px-3 py-2 rounded-xl border text-xs font-medium flex items-center justify-center gap-1.5 transition-colors ${
                node.disabled
                  ? 'border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/30 text-amber-700 dark:text-amber-300'
                  : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300'
              }`}
            >
              {node.disabled ? <EyeOff size={13} /> : <Eye size={13} />}
              {node.disabled ? 'Désactivée' : 'Activée'}
            </button>

            <select
              value={node.onError || 'stop'}
              onChange={(e) =>
                onUpdateNode(node.id, {
                  onError: e.target.value === 'continue' ? 'continue' : 'stop',
                })
              }
              title="Comportement si une erreur survient"
              className={INSPECTOR_INPUT_CLASS}
            >
              <option value="stop">Erreur : Arrêter</option>
              <option value="continue">Erreur : Continuer</option>
            </select>
          </div>
        </div>

        {/* Domain Parameter Section */}
        <div className="border-t border-slate-100 dark:border-slate-800 pt-4 space-y-3">
          <p className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
            Paramètres CAD
          </p>
          {SectionComponent && (
            <SectionComponent
              node={node}
              cfg={cfg}
              setCfg={setCfg}
              onUpdateConfig={onUpdateConfig}
              drawingLayers={drawingLayers}
              drawingBlocks={drawingBlocks}
              linetypes={linetypes}
              isRefreshingContext={isRefreshingContext}
              onRefreshLayers={onRefreshLayers}
              onRefreshBlocks={onRefreshBlocks}
              onOpenDxfExplorer={onOpenDxfExplorer}
            />
          )}
        </div>

        {/* Last Execution Output Preview */}
        {execState && execState.status !== 'idle' && (
          <div className="border-t border-slate-100 dark:border-slate-800 pt-4 space-y-2">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-semibold text-slate-700 dark:text-slate-300">
                Dernier résultat
              </span>
              <span className="font-mono tabular-nums text-slate-400">
                {typeof execState.durationMs === 'number' ? `${execState.durationMs} ms` : ''}
              </span>
            </div>

            {execState.error ? (
              <div className="p-2.5 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 text-xs text-red-700 dark:text-red-300 flex items-start gap-2">
                <AlertTriangle size={14} className="shrink-0 mt-0.5" />
                <span className="break-words">{execState.error}</span>
              </div>
            ) : (
              <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300 space-y-1.5">
                <p>{execState.message || 'Exécuté'}</p>
                {execState.output && (
                  <div className="space-y-1.5">
                    <p className="font-mono tabular-nums text-[10.5px] text-slate-400">
                      Handles: {execState.output.handles.length} · Blocs:{' '}
                      {execState.output.blockNames.length} · Calques:{' '}
                      {execState.output.layers.length}
                    </p>
                    <button
                      type="button"
                      onClick={() => setShowDataInspector(true)}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-emerald-500 text-[11px] font-medium text-emerald-700 dark:text-emerald-300 flex items-center justify-center gap-1.5 transition-colors"
                    >
                      <Database size={12} />
                      Inspecter les données (Table / JSON / CSV)
                    </button>
                  </div>
                )}
                {execState.nativeSteps && execState.nativeSteps.length > 0 && (
                  <div className="pt-2 mt-1 border-t border-slate-200 dark:border-slate-800 space-y-1">
                    <div className="flex items-center justify-between text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                      <span>Exécution chaîne native</span>
                      <span className="font-mono tabular-nums">
                        {execState.nativeSteps.filter((st) => st.status === 'success').length}/
                        {execState.nativeSteps.length}
                      </span>
                    </div>
                    {execState.nativeSteps.map((st) => (
                      <div
                        key={st.id}
                        className="flex items-start justify-between gap-2 text-[10px] font-mono"
                      >
                        <span className="flex items-start gap-1.5 min-w-0">
                          {st.status === 'success' && (
                            <CheckCircle2 size={11} className="text-emerald-500 shrink-0 mt-0.5" />
                          )}
                          {st.status === 'running' && (
                            <Loader2 size={11} className="text-sky-500 animate-spin shrink-0 mt-0.5" />
                          )}
                          {st.status === 'error' && (
                            <XCircle size={11} className="text-red-500 shrink-0 mt-0.5" />
                          )}
                          {st.status === 'pending' && (
                            <span className="w-2.5 h-2.5 rounded-full border border-slate-400 shrink-0 mt-0.5" />
                          )}
                          <span className="min-w-0">
                            <span className="font-semibold text-slate-700 dark:text-slate-200">
                              {st.command}
                            </span>{' '}
                            <span className="text-slate-500 dark:text-slate-400">{st.label}</span>
                            {st.detail ? (
                              <span className="block text-[9.5px] text-slate-400 truncate">
                                {st.detail}
                              </span>
                            ) : null}
                          </span>
                        </span>
                        <span className="text-slate-400 tabular-nums shrink-0">
                          {typeof st.durationMs === 'number' ? `${st.durationMs} ms` : '—'}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Footer */}
      <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between">
        <span className="text-[11px] font-mono text-slate-400 truncate">{node.id}</span>
        <button
          type="button"
          onClick={() => onDeleteNode(node.id)}
          className="px-2.5 py-1.5 rounded-lg text-xs font-medium text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 flex items-center gap-1.5 transition-colors"
        >
          <Trash2 size={13} />
          Supprimer
        </button>
      </div>

      <WorkflowPortDataInspector
        open={showDataInspector}
        nodeLabel={node.label}
        payload={execState?.output || null}
        onClose={() => setShowDataInspector(false)}
      />
    </aside>
  );
};

export default WorkflowInspector;
