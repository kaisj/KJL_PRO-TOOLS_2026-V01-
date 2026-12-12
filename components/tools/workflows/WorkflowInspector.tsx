import React, { useState } from 'react';
import {
  AlertTriangle,
  Eye,
  EyeOff,
  HelpCircle,
  Plus,
  Sliders,
  Trash2,
  X,
} from 'lucide-react';
import CadColorControl from '../../shared/CadColorControl';
import BlockNameSelector, { SelectableBlockItem } from '../BlockNameSelector';
import LayerComboSelector, { SelectableLayerItem } from '../LayerComboSelector';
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
  onUpdateConfig: (nodeId: string, configPatch: Record<string, any>) => void;
  onDeleteNode: (nodeId: string) => void;
  onQuickChainNext?: (sourceNodeId: string, nextType: WorkflowNodeType) => void;
  onClose: () => void;
}

const VALID_AUTOCAD_LINEWEIGHTS: Array<{ value: string; label: string }> = [
  { value: '', label: 'Ne pas modifier' },
  { value: 'ByLayer', label: 'DuCalque (ByLayer)' },
  { value: 'ByBlock', label: 'DuBloc (ByBlock)' },
  { value: 'ByLineWeightDefault', label: 'Par défaut AutoCAD' },
  { value: 'LineWeight005', label: '0.05 mm' },
  { value: 'LineWeight013', label: '0.13 mm' },
  { value: 'LineWeight018', label: '0.18 mm' },
  { value: 'LineWeight025', label: '0.25 mm' },
  { value: 'LineWeight035', label: '0.35 mm' },
  { value: 'LineWeight050', label: '0.50 mm' },
  { value: 'LineWeight070', label: '0.70 mm' },
  { value: 'LineWeight100', label: '1.00 mm' },
];

const ENTITY_TYPE_FILTERS: Array<{ value: string; label: string }> = [
  { value: 'ALL', label: 'Tous les objets' },
  { value: 'POLYLINE', label: 'Polylignes' },
  { value: 'LINE', label: 'Lignes' },
  { value: 'CIRCLE', label: 'Cercles' },
  { value: 'ARC', label: 'Arcs' },
  { value: 'BLOCK', label: 'Blocs' },
  { value: 'TEXT', label: 'Textes / MText' },
  { value: 'HATCH', label: 'Hachures' },
  { value: 'DIMENSION', label: 'Cotations' },
  { value: 'MLEADER', label: 'Repères (MLeader)' },
];

const inputClass =
  'w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-500';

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
  onClose,
}) => {
  const [showFlowHelp, setShowFlowHelp] = useState(false);

  if (!node) return null;

  const meta = getCatalogItem(node.type);
  const contract = NODE_FLOW_CONTRACTS[node.type];
  const cfg = node.config || {};
  const setCfg = (key: string, value: any) => onUpdateConfig(node.id, { [key]: value });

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
              className={inputClass}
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
              className={inputClass}
            >
              <option value="stop">Erreur : Arrêter</option>
              <option value="continue">Erreur : Continuer</option>
            </select>
          </div>
        </div>

        <div className="border-t border-slate-100 dark:border-slate-800 pt-4 space-y-3">
          <p className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
            Paramètres CAD
          </p>

          {node.type === 'source_query_entities' && (
            <>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">
                  Calque cible (vide = tous)
                </label>
                <LayerComboSelector
                  value={String(cfg.layer || '')}
                  onChange={(v) => setCfg('layer', v)}
                  layers={drawingLayers}
                  onRefresh={onRefreshLayers}
                  isRefreshing={isRefreshingContext}
                  showNewBadge={false}
                  allowCreate={false}
                  placeholder="Ex: *ssl_*, *vrd ou * (tous)"
                />
                <p className="mt-1 text-[10px] text-slate-400 font-mono">
                  Jokers : *xx*, *xx, xx*, ? · Multi : *a*, *b* ou *a* ou *b*
                </p>
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">Type d’entité</label>
                <select
                  value={String(cfg.entityType || 'ALL')}
                  onChange={(e) => setCfg('entityType', e.target.value)}
                  className={inputClass}
                >
                  {ENTITY_TYPE_FILTERS.map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">
                  Nom de bloc (optionnel)
                </label>
                <BlockNameSelector
                  value={String(cfg.blockName || '')}
                  onChange={(v) => setCfg('blockName', v)}
                  blocks={drawingBlocks}
                  onRefresh={onRefreshBlocks}
                  isRefreshing={isRefreshingContext}
                  inputClassName={inputClass}
                  placeholder="Ex: *PT*, VANNE_* ou vide"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">Limite d’objets</label>
                <input
                  type="number"
                  min={1}
                  max={10000}
                  value={Number(cfg.maxResults ?? 500)}
                  onChange={(e) => setCfg('maxResults', Number(e.target.value) || 500)}
                  className={`${inputClass} font-mono tabular-nums`}
                />
              </div>
            </>
          )}

          {node.type === 'source_select_cad' && (
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              À l’exécution, AutoCAD vous invitera à sélectionner directement les entités à
              injecter dans le pipeline.
            </p>
          )}

          {node.type === 'source_scan_blocks' && (
            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(cfg.includeXrefs)}
                onChange={(e) => setCfg('includeXrefs', e.target.checked)}
                className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
              />
              Inclure les références externes (XRefs)
            </label>
          )}

          {node.type === 'source_fetch_layers' && (
            <>
              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={cfg.includeTakeoff !== false}
                  onChange={(e) => setCfg('includeTakeoff', e.target.checked)}
                  className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                />
                Calculer aussi le métré (longueurs / surfaces)
              </label>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">
                  Facteur d’échelle unité
                </label>
                <input
                  type="number"
                  step="0.001"
                  value={Number(cfg.unitScale ?? 1.0)}
                  onChange={(e) => setCfg('unitScale', Number(e.target.value) || 1)}
                  className={`${inputClass} font-mono tabular-nums`}
                />
              </div>
            </>
          )}

          {node.type === 'source_manual_handles' && (
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">
                Handles AutoCAD (un par ligne ou séparés par virgule)
              </label>
              <textarea
                rows={4}
                value={String(cfg.handlesText || '')}
                onChange={(e) => setCfg('handlesText', e.target.value)}
                placeholder="Ex: 2B4F, 2B50, 3C12"
                className={`${inputClass} font-mono`}
              />
            </div>
          )}

          {node.type === 'action_create_layer' && (
            <>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">
                  Nom du calque à créer / standardiser
                </label>
                <LayerComboSelector
                  value={String(cfg.layerName || '')}
                  onChange={(v) => setCfg('layerName', v)}
                  layers={drawingLayers}
                  onRefresh={onRefreshLayers}
                  isRefreshing={isRefreshingContext}
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">
                  Couleur du calque (ACI / RGB)
                </label>
                <CadColorControl
                  value={String(cfg.color || '3')}
                  onChange={(v) => setCfg('color', v)}
                  allowByLayerByBlock={false}
                  allowRgb={true}
                  title="Couleur du calque"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">Type de ligne</label>
                <select
                  value={String(cfg.linetype || 'Continuous')}
                  onChange={(e) => setCfg('linetype', e.target.value)}
                  className={inputClass}
                >
                  {linetypes.map((lt) => (
                    <option key={lt} value={lt}>
                      {lt}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">Épaisseur</label>
                <select
                  value={String(cfg.lineweight || 'ByLineWeightDefault')}
                  onChange={(e) => setCfg('lineweight', e.target.value)}
                  className={inputClass}
                >
                  {VALID_AUTOCAD_LINEWEIGHTS.filter((w) => w.value !== '').map((w) => (
                    <option key={w.value} value={w.value}>
                      {w.label}
                    </option>
                  ))}
                </select>
              </div>
            </>
          )}

          {node.type === 'action_batch_modify' && (
            <>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">
                  Calque de destination (vide = ne pas modifier)
                </label>
                <LayerComboSelector
                  value={String(cfg.layer || '')}
                  onChange={(v) => setCfg('layer', v)}
                  layers={drawingLayers}
                  onRefresh={onRefreshLayers}
                  isRefreshing={isRefreshingContext}
                  placeholder="Laisser vide pour conserver"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">
                  Couleur si création d’un nouveau calque
                </label>
                <CadColorControl
                  value={String(cfg.newLayerColor || '3')}
                  onChange={(v) => setCfg('newLayerColor', v)}
                  allowByLayerByBlock={false}
                  allowRgb={true}
                  title="Couleur du nouveau calque"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">
                  Couleur des entités
                </label>
                <CadColorControl
                  value={String(cfg.color || '')}
                  onChange={(v) => setCfg('color', v)}
                  allowByLayerByBlock={true}
                  allowRgb={true}
                  allowEmptyOption={true}
                  emptyFallbackOnInput=""
                  title="Couleur des entités traitées"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">Type de ligne</label>
                <select
                  value={String(cfg.linetype || '')}
                  onChange={(e) => setCfg('linetype', e.target.value)}
                  className={inputClass}
                >
                  <option value="">Ne pas modifier</option>
                  {linetypes.map((lt) => (
                    <option key={lt} value={lt}>
                      {lt}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">Épaisseur de ligne</label>
                <select
                  value={String(cfg.lineweight || '')}
                  onChange={(e) => setCfg('lineweight', e.target.value)}
                  className={inputClass}
                >
                  {VALID_AUTOCAD_LINEWEIGHTS.map((w) => (
                    <option key={w.value || 'none'} value={w.value}>
                      {w.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">
                  Échelle type de ligne (optionnel)
                </label>
                <input
                  value={String(cfg.linetypeScale || '')}
                  onChange={(e) => setCfg('linetypeScale', e.target.value)}
                  placeholder="Ex: 1.0"
                  className={`${inputClass} font-mono tabular-nums`}
                />
              </div>
            </>
          )}

          {node.type === 'action_colorize_blocks' && (
            <>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">
                  Couleur cible (ACI ou RGB)
                </label>
                <CadColorControl
                  value={String(cfg.color || '30')}
                  onChange={(v) => setCfg('color', v)}
                  allowByLayerByBlock={false}
                  allowRgb={true}
                  title="Couleur de colorisation des blocs"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">
                  Noms de blocs (vide = blocs transmis en amont)
                </label>
                <textarea
                  rows={3}
                  value={String(cfg.blockNamesText || '')}
                  onChange={(e) => setCfg('blockNamesText', e.target.value)}
                  placeholder="Laisser vide pour utiliser le flux amont"
                  className={`${inputClass} font-mono`}
                />
              </div>
            </>
          )}

          {node.type === 'action_highlight_blocks' && (
            <>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">
                  Blocs explicites (vide = flux amont)
                </label>
                <textarea
                  rows={2}
                  value={String(cfg.blockNamesText || '')}
                  onChange={(e) => setCfg('blockNamesText', e.target.value)}
                  placeholder="Laisser vide pour utiliser le flux amont"
                  className={`${inputClass} font-mono`}
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">Marge (%)</label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={Number(cfg.paddingPercent ?? 18)}
                    onChange={(e) => setCfg('paddingPercent', Number(e.target.value) || 0)}
                    className={`${inputClass} font-mono tabular-nums`}
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">Transparence (%)</label>
                  <input
                    type="number"
                    min={0}
                    max={90}
                    value={Number(cfg.transparency ?? 65)}
                    onChange={(e) => setCfg('transparency', Number(e.target.value) || 0)}
                    className={`${inputClass} font-mono tabular-nums`}
                  />
                </div>
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={cfg.fillHatch !== false}
                  onChange={(e) => setCfg('fillHatch', e.target.checked)}
                  className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                />
                Remplissage hachuré translucide
              </label>
            </>
          )}

          {node.type === 'action_drawing_cleanup' && (
            <div className="space-y-2">
              {[
                { key: 'audit', label: 'Audit d’intégrité DWG' },
                { key: 'fixErrors', label: 'Corriger automatiquement les erreurs' },
                { key: 'overkill', label: 'Overkill (doublons & segments)' },
                { key: 'purge', label: 'Purge profonde multi-passes' },
                { key: 'purgeEmpty', label: 'Supprimer les textes/entités vides' },
                { key: 'ignoreLayer', label: 'Overkill : ignorer le calque' },
                { key: 'ignoreColor', label: 'Overkill : ignorer la couleur' },
              ].map((opt) => (
                <label
                  key={opt.key}
                  className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={
                      opt.key === 'ignoreLayer' || opt.key === 'ignoreColor'
                        ? Boolean(cfg[opt.key])
                        : cfg[opt.key] !== false
                    }
                    onChange={(e) => setCfg(opt.key, e.target.checked)}
                    className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                  />
                  {opt.label}
                </label>
              ))}
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">Tolérance géométrique</label>
                <input
                  type="number"
                  step="0.0001"
                  value={Number(cfg.tolerance ?? 0.001)}
                  onChange={(e) => setCfg('tolerance', Number(e.target.value) || 0.001)}
                  className={`${inputClass} font-mono tabular-nums`}
                />
              </div>
            </div>
          )}

          {node.type === 'action_purge_blocks' && (
            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(cfg.previewOnly)}
                onChange={(e) => setCfg('previewOnly', e.target.checked)}
                className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
              />
              Mode aperçu uniquement (ne supprime aucun bloc)
            </label>
          )}

          {node.type === 'action_replace_blocks' && (
            <>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">
                  Blocs source (vide = flux amont)
                </label>
                <textarea
                  rows={2}
                  value={String(cfg.sourceBlockNamesText || '')}
                  onChange={(e) => setCfg('sourceBlockNamesText', e.target.value)}
                  placeholder="Noms séparés par virgule ou vide"
                  className={`${inputClass} font-mono`}
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">Bloc cible</label>
                <BlockNameSelector
                  value={String(cfg.targetBlockName || '')}
                  onChange={(v) => setCfg('targetBlockName', v)}
                  blocks={drawingBlocks}
                  onRefresh={onRefreshBlocks}
                  isRefreshing={isRefreshingContext}
                  inputClassName={inputClass}
                  placeholder="Sélectionner le bloc cible..."
                />
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={cfg.preserveLayer !== false}
                  onChange={(e) => setCfg('preserveLayer', e.target.checked)}
                />
                Conserver le calque existant
              </label>
              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={cfg.preserveRotation !== false}
                  onChange={(e) => setCfg('preserveRotation', e.target.checked)}
                />
                Conserver la rotation & échelle
              </label>
            </>
          )}

          {node.type === 'logic_filter' && (
            <>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">
                  Filtre nom de bloc (jokers * ?, séparateurs , ; ou)
                </label>
                <input
                  value={String(cfg.blockPattern || '')}
                  onChange={(e) => setCfg('blockPattern', e.target.value)}
                  placeholder="Ex: PT_*, *VANNE* ou *a* ou *b*"
                  className={`${inputClass} font-mono`}
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">
                  Filtre calque (jokers * ?, séparateurs , ; ou)
                </label>
                <input
                  value={String(cfg.layerPattern || '')}
                  onChange={(e) => setCfg('layerPattern', e.target.value)}
                  placeholder="Ex: *ssl_*, *elec* ou VRD_*"
                  className={`${inputClass} font-mono`}
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">
                  Occurrences minimum (blocs)
                </label>
                <input
                  type="number"
                  min={0}
                  value={Number(cfg.minBlockCount ?? 1)}
                  onChange={(e) => setCfg('minBlockCount', Number(e.target.value) || 0)}
                  className={`${inputClass} font-mono tabular-nums`}
                />
              </div>
            </>
          )}

          {node.type === 'logic_condition' && (
            <>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">Métrique évaluée</label>
                <select
                  value={String(cfg.targetMetric || 'auto')}
                  onChange={(e) => setCfg('targetMetric', e.target.value)}
                  className={inputClass}
                >
                  <option value="auto">Compteur global du flux</option>
                  <option value="handles">Nombre de handles</option>
                  <option value="blocks">Nombre de définitions de blocs</option>
                  <option value="layers">Nombre de calques</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">Opérateur</label>
                  <select
                    value={String(cfg.operator || 'gt')}
                    onChange={(e) => setCfg('operator', e.target.value)}
                    className={inputClass}
                  >
                    <option value="gt">&gt; Supérieur</option>
                    <option value="gte">&gt;= Sup./Égal</option>
                    <option value="eq">= Égal</option>
                    <option value="lt">&lt; Inférieur</option>
                    <option value="lte">&lt;= Inf./Égal</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">Seuil</label>
                  <input
                    type="number"
                    value={Number(cfg.threshold ?? 0)}
                    onChange={(e) => setCfg('threshold', Number(e.target.value) || 0)}
                    className={`${inputClass} font-mono tabular-nums`}
                  />
                </div>
              </div>
            </>
          )}

          {node.type === 'logic_pause' && (
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">
                Message affiché à l’opérateur
              </label>
              <textarea
                rows={3}
                value={String(cfg.prompt || '')}
                onChange={(e) => setCfg('prompt', e.target.value)}
                className={inputClass}
              />
            </div>
          )}

          {node.type === 'output_zoom_entities' && (
            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={cfg.bringToFront !== false}
                onChange={(e) => setCfg('bringToFront', e.target.checked)}
              />
              Mettre AutoCAD au premier plan
            </label>
          )}

          {node.type === 'output_export_excel' && (
            <>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">Format d’export</label>
                <select
                  value={String(cfg.format || 'xlsx')}
                  onChange={(e) => setCfg('format', e.target.value)}
                  className={inputClass}
                >
                  <option value="xlsx">Classeur Excel (.xlsx)</option>
                  <option value="csv">Tableau CSV (.csv)</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">Préfixe du fichier</label>
                <input
                  value={String(cfg.filePrefix || 'KJL_Workflow_Export')}
                  onChange={(e) => setCfg('filePrefix', e.target.value)}
                  className={`${inputClass} font-mono`}
                />
              </div>
            </>
          )}

          {node.type === 'output_summary_report' && (
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">Titre du bilan</label>
              <input
                value={String(cfg.title || '')}
                onChange={(e) => setCfg('title', e.target.value)}
                className={inputClass}
              />
            </div>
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
                  <p className="font-mono tabular-nums text-[10.5px] text-slate-400">
                    Handles: {execState.output.handles.length} · Blocs:{' '}
                    {execState.output.blockNames.length} · Calques:{' '}
                    {execState.output.layers.length}
                  </p>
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
    </aside>
  );
};

export default WorkflowInspector;
