import React, { useState } from 'react';
import {
  AlertTriangle,
  Eye,
  EyeOff,
  HelpCircle,
  Loader2,
  Plus,
  Radio,
  Sliders,
  Trash2,
  X,
} from 'lucide-react';
import { CADService } from '../../../bridge';
import CadColorControl from '../../shared/CadColorControl';
import BlockNameSelector, { SelectableBlockItem } from '../BlockNameSelector';
import LayerComboSelector, { SelectableLayerItem } from '../LayerComboSelector';
import { NODE_FLOW_CONTRACTS } from './workflowHelpData';
import {
  CAD_COMMAND_PRESETS,
  getCatalogItem,
  MODAL_COMMAND_WARNINGS,
} from './workflowTemplates';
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
  const [recentCommands, setRecentCommands] = useState<
    Array<{ command: string; document?: string; layer?: string }>
  >([]);
  const [isListeningCommands, setIsListeningCommands] = useState(false);
  const [listenFeedback, setListenFeedback] = useState<string | null>(null);
  const [presetSearch, setPresetSearch] = useState('');

  const parsePgpAliases = (text: string) => {
    const out: Array<{ alias: string; command: string }> = [];
    for (const rawLine of text.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith(';')) continue;
      // Typical: CP, *COPY, 0 or AL, *ALIGN
      const m = line.match(/^([A-Za-z0-9$?_-]+)\s*,\s*\*?([A-Za-z0-9._-]+)/);
      if (!m) continue;
      const alias = m[1].toUpperCase();
      const command = m[2].toUpperCase();
      if (!alias || !command) continue;
      // Ignore OS command section entries that are not AutoCAD command aliases style
      if (['DEL','DIR','SH','SHELL','START','TYPE','EXPLORER','COPY','ASSOC','CLS','CMD'].includes(alias) && !line.includes('*')) continue;
      out.push({ alias, command });
    }
    // dedupe by alias
    const seen = new Set<string>();
    return out.filter((x) => (seen.has(x.alias) ? false : (seen.add(x.alias), true)));
  };

  const handleImportPgp = async (file: File) => {
    try {
      const text = await file.text();
      const aliases = parsePgpAliases(text);
      if (aliases.length === 0) {
        setListenFeedback('Aucun alias PGP d?tect? dans ce fichier.');
        return;
      }
      // Store on node config so it can be reused while editing this node.
      onUpdateConfig(node!.id, { pgpAliases: aliases, pgpAliasFileName: file.name });
      setListenFeedback(`${aliases.length} alias import?s depuis ${file.name}.`);
    } catch {
      setListenFeedback('Impossible de lire le fichier .pgp.');
    }
  };

  if (!node) return null;

  const meta = getCatalogItem(node.type);
  const contract = NODE_FLOW_CONTRACTS[node.type];
  const cfg = node.config || {};
  const setCfg = (key: string, value: any) => onUpdateConfig(node.id, { [key]: value });

  const handleListenAutoCAD = async () => {
    setIsListeningCommands(true);
    setListenFeedback(null);
    try {
      const res = await CADService.getRecentCommands();
      const list = Array.isArray(res?.commands) ? res.commands : [];
      setRecentCommands(list);
      if (list.length === 0) {
        setListenFeedback('Aucune commande récente enregistrée dans AutoCAD.');
      }
    } catch {
      setListenFeedback('AutoCAD bridge indisponible ou endpoint non déployé.');
    } finally {
      setIsListeningCommands(false);
    }
  };

  const normalizedBaseCmd = String(cfg.command || '')
    .trim()
    .replace(/^_?\./, '')
    .replace(/^_/, '')
    .toUpperCase();
  const modalWarningAlternative =
    normalizedBaseCmd && !normalizedBaseCmd.startsWith('-')
      ? MODAL_COMMAND_WARNINGS[normalizedBaseCmd]
      : undefined;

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
                  placeholder="BLOC_A, BLOC_B"
                  className={inputClass}
                />
              </div>

              <BlockNameSelector
                label="Bloc cible de remplacement"
                placeholder="Nom exact du bloc cible"
                value={String(cfg.targetBlockName || '')}
                onChange={(name) => setCfg('targetBlockName', name)}
                blocks={drawingBlocks}
                onRefreshBlocks={onRefreshBlocks}
                isRefreshing={isRefreshingContext}
              />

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
                Conserver la rotation & ?chelle
              </label>
            </>
          )}

          {node.type === 'action_transform_handles' && (
            <>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">Action</label>
                <select
                  value={String(cfg.transformMode || 'copy')}
                  onChange={(e) => setCfg('transformMode', e.target.value)}
                  className={inputClass}
                >
                  <option value="copy">Copier (dupliquer)</option>
                  <option value="move">D?placer</option>
                  <option value="mirror">Miroir</option>
                  <option value="erase">Effacer</option>
                </select>
                <p className="mt-1 text-[10px] text-slate-400">
                  Action param?trique (sans prompts AutoCAD) appliqu?e aux handles du flux.
                </p>
              </div>

              {(String(cfg.transformMode || 'copy') === 'move' || String(cfg.transformMode || 'copy') === 'copy') && (
                <>
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-1">DX</label>
                      <input type="number" value={Number(cfg.dx ?? 0)} onChange={(e) => setCfg('dx', Number(e.target.value))} className={inputClass} />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-1">DY</label>
                      <input type="number" value={Number(cfg.dy ?? 0)} onChange={(e) => setCfg('dy', Number(e.target.value))} className={inputClass} />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-1">DZ</label>
                      <input type="number" value={Number(cfg.dz ?? 0)} onChange={(e) => setCfg('dz', Number(e.target.value))} className={inputClass} />
                    </div>
                  </div>

                  {String(cfg.transformMode || 'copy') === 'copy' && (
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-1">Nombre de copies</label>
                      <input
                        type="number"
                        min={1}
                        max={200}
                        value={Number(cfg.copyCount ?? 1)}
                        onChange={(e) => setCfg('copyCount', Math.max(1, Number(e.target.value) || 1))}
                        className={inputClass}
                      />
                      <p className="mt-1 text-[10px] text-slate-400">Chaque copie est d?cal?e de DX/DY/DZ (x1, x2, ...).</p>
                    </div>
                  )}
                </>
              )}

              {String(cfg.transformMode || 'copy') === 'mirror' && (
                <>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-1">Axe P1 X</label>
                      <input type="number" value={Number(cfg.axisP1X ?? 0)} onChange={(e) => setCfg('axisP1X', Number(e.target.value))} className={inputClass} />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-1">Axe P1 Y</label>
                      <input type="number" value={Number(cfg.axisP1Y ?? 0)} onChange={(e) => setCfg('axisP1Y', Number(e.target.value))} className={inputClass} />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-1">Axe P2 X</label>
                      <input type="number" value={Number(cfg.axisP2X ?? 0)} onChange={(e) => setCfg('axisP2X', Number(e.target.value))} className={inputClass} />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-1">Axe P2 Y</label>
                      <input type="number" value={Number(cfg.axisP2Y ?? 1000)} onChange={(e) => setCfg('axisP2Y', Number(e.target.value))} className={inputClass} />
                    </div>
                  </div>
                  <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(cfg.eraseSource)}
                      onChange={(e) => setCfg('eraseSource', e.target.checked)}
                    />
                    Supprimer la source (?quivalent "Oui" ? "Effacer objets source ?")
                  </label>
                </>
              )}

              {String(cfg.transformMode || 'copy') === 'erase' && (
                <div className="p-2 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-[11px] text-amber-700 dark:text-amber-300">
                  Cette action supprimera les entit?s du flux. Utilisez une validation manuelle avant si n?cessaire.
                </div>
              )}
            </>
          )}
{node.type === 'action_cad_command' && (
            <>
              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label className="block text-[11px] text-slate-500">
                    Recette pr?te ? l'emploi (commande + sous-commandes)
                  </label>
                  <label className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:border-emerald-500 text-[10.5px] font-medium text-slate-700 dark:text-slate-200 cursor-pointer">
                    <input
                      type="file"
                      accept=".pgp,text/plain"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void handleImportPgp(f);
                        e.currentTarget.value = '';
                      }}
                    />
                    Importer .pgp
                  </label>
                </div>
                {Array.isArray(cfg.pgpAliases) && cfg.pgpAliases.length > 0 && (
                  <p className="mb-1 text-[10px] text-slate-400">
                    Alias PGP charg?s: {cfg.pgpAliases.length}{cfg.pgpAliasFileName ? ` (${String(cfg.pgpAliasFileName)})` : ''}
                  </p>
                )}
                <input
                  value={presetSearch}
                  onChange={(e) => setPresetSearch(e.target.value)}
                  placeholder="Rechercher (ex: copier, move, MI, -PURGE...)"
                  className={`${inputClass} mb-2`}
                />
                <select
                  value={String(cfg.presetId || 'custom')}
                  onChange={(e) => {
                    const preset = CAD_COMMAND_PRESETS.find((p) => p.id === e.target.value);
                    if (preset) {
                      onUpdateConfig(node.id, {
                        presetId: preset.id,
                        command: preset.command,
                        argsText: preset.argsText,
                        selectionMode: preset.selectionMode,
                        outputCaptureMode: preset.outputCaptureMode,
                      });
                    } else {
                      setCfg('presetId', 'custom');
                    }
                  }}
                  className={inputClass}
                >
                  <option value="custom">Commande personnalis?e?</option>
                  {CAD_COMMAND_PRESETS
                    .filter((p) => {
                      const q = presetSearch.trim().toLowerCase();
                      if (!q) return true;
                      const hay = [p.label, p.command, p.description, p.category || '', ...(p.aliases || [])]
                        .join(' ')
                        .toLowerCase();
                      return hay.includes(q);
                    })
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {(p.category ? `[${p.category}] ` : '') + p.label}
                      </option>
                    ))}
                </select>
                {(() => {
                  const activePreset = CAD_COMMAND_PRESETS.find((p) => p.id === cfg.presetId);
                  if (!activePreset) return null;
                  const riskLabel =
                    activePreset.risk === 'destructive'
                      ? 'Destructif'
                      : activePreset.risk === 'interactive'
                        ? 'Interactif'
                        : 'S?r';
                  const riskClass =
                    activePreset.risk === 'destructive'
                      ? 'bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-300'
                      : activePreset.risk === 'interactive'
                        ? 'bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300'
                        : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300';
                  return (
                    <div className="mt-1.5 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${riskClass}`}>{riskLabel}</span>
                        {activePreset.aliases?.length ? (
                          <span className="text-[10px] text-slate-400">
                            Alias: <span className="font-mono">{activePreset.aliases.join(', ')}</span>
                          </span>
                        ) : null}
                      </div>
                      <p className="text-[10.5px] text-slate-400">{activePreset.description}</p>
                    </div>
                  );
                })()}
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[11px] text-slate-500">Commande AutoCAD</label>
                  <button
                    type="button"
                    onClick={handleListenAutoCAD}
                    disabled={isListeningCommands}
                    title="Récupérer les dernières commandes exécutées dans AutoCAD"
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:border-emerald-500 text-[10.5px] font-medium text-slate-700 dark:text-slate-200 transition-colors disabled:opacity-50"
                  >
                    {isListeningCommands ? (
                      <Loader2 size={11} className="animate-spin" />
                    ) : (
                      <Radio size={11} className="text-emerald-500" />
                    )}
                    Écouter AutoCAD
                  </button>
                </div>
                <input
                  value={String(cfg.command || '')}
                  onChange={(e) =>
                    onUpdateConfig(node.id, { presetId: 'custom', command: e.target.value })
                  }
                  placeholder="Ex: _.EXPLODE, _.-PURGE, _.PEDIT (ou alias: CP, MI, D...)"
                  className={`${inputClass} font-mono`}
                />
                {(() => {
                  const cmd = String(cfg.command || '').trim().replace(/^\*?_?\.?/,'').toUpperCase();
                  const pgp = Array.isArray(cfg.pgpAliases) ? (cfg.pgpAliases as Array<{alias:string;command:string}>) : [];
                  const matches = pgp.filter((a) => a.alias === cmd || a.command === cmd).slice(0, 6);
                  if (matches.length === 0) return null;
                  return (
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {matches.map((m) => (
                        <button
                          key={`${m.alias}-${m.command}`}
                          type="button"
                          onClick={() => onUpdateConfig(node.id, { presetId: 'custom', command: `_.${m.command}` })}
                          className="px-1.5 py-0.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 hover:border-emerald-500 text-[10px] text-slate-600 dark:text-slate-300"
                          title={`Appliquer ${m.command} (alias ${m.alias})`}
                        >
                          <span className="font-mono">{m.alias}</span> ? <span className="font-mono">{m.command}</span>
                        </button>
                      ))}
                    </div>
                  );
                })()}
                {modalWarningAlternative && (
                  <div className="mt-1.5 p-2 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-[10.5px] text-amber-800 dark:text-amber-300 flex items-start justify-between gap-2">
                    <span>
                      Cette commande ouvre une fenêtre modale. Préférez{' '}
                      <strong className="font-mono">{modalWarningAlternative}</strong> pour
                      automatiser sans blocage.
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateConfig(node.id, {
                          presetId: 'custom',
                          command: modalWarningAlternative,
                        })
                      }
                      className="shrink-0 px-1.5 py-0.5 rounded bg-amber-600 text-white text-[10px] font-medium hover:bg-amber-700"
                    >
                      Utiliser
                    </button>
                  </div>
                )}
                {listenFeedback && (
                  <p className="mt-1 text-[10.5px] text-slate-400">{listenFeedback}</p>
                )}
                {recentCommands.length > 0 && (
                  <div className="mt-1.5 border border-slate-200 dark:border-slate-800 rounded-lg bg-slate-50 dark:bg-slate-950 p-1.5 space-y-1 max-h-28 overflow-y-auto">
                    <div className="flex items-center justify-between px-1">
                      <span className="text-[10px] font-semibold text-slate-500">
                        Commandes récentes AutoCAD
                      </span>
                      <button
                        type="button"
                        onClick={() => setRecentCommands([])}
                        className="text-[10px] text-slate-400 hover:text-slate-600"
                      >
                        Masquer
                      </button>
                    </div>
                    {recentCommands.slice(0, 10).map((item, idx) => (
                      <button
                        key={`${item.command}-${idx}`}
                        type="button"
                        onClick={() => {
                          onUpdateConfig(node.id, {
                            presetId: 'custom',
                            command: item.command,
                          });
                          setRecentCommands([]);
                        }}
                        className="w-full text-left px-2 py-1 rounded hover:bg-emerald-500/10 text-[11px] font-mono text-slate-700 dark:text-slate-200 flex items-center justify-between gap-2"
                      >
                        <span className="truncate">{item.command}</span>
                        {item.layer && (
                          <span className="text-[10px] text-slate-400 truncate">
                            {item.layer}
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <label className="block text-[11px] text-slate-500 mb-1">
                  Sous-commandes / arguments (1 ligne = 1 réponse AutoCAD)
                </label>
                <textarea
                  rows={5}
                  value={String(cfg.argsText || '')}
                  onChange={(e) =>
                    onUpdateConfig(node.id, { presetId: 'custom', argsText: e.target.value })
                  }
                  placeholder={'Ex:\nA\n*\nN\n\nOu:\nM\n<SELECTION>\n<ENTER>\nJ\n0.01\n<ENTER>'}
                  className={`${inputClass} font-mono`}
                />
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {[
                    { label: '<SELECTION>', value: '<SELECTION>' },
                    { label: '<ENTER>', value: '<ENTER>' },
                    { label: '{{layer}}', value: '{{layer}}' },
                    { label: '{{loopItem}}', value: '{{loopItem}}' },
                    { label: '{{count}}', value: '{{count}}' },
                    { label: '*', value: '*' },
                    { label: 'A', value: 'A' },
                    { label: 'Y', value: 'Y' },
                    { label: 'N', value: 'N' },
                  ].map((token) => (
                    <button
                      key={token.label}
                      type="button"
                      onClick={() => {
                        const current = String(cfg.argsText || '');
                        const sep = current.length === 0 || current.endsWith('\n') ? '' : '\n';
                        onUpdateConfig(node.id, {
                          presetId: 'custom',
                          argsText: `${current}${sep}${token.value}`,
                        });
                      }}
                      className="px-1.5 py-0.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 hover:border-emerald-500 text-[10px] font-mono text-slate-600 dark:text-slate-300"
                      title={`Ajouter ${token.label}`}
                    >
                      {token.label}
                    </button>
                  ))}
                </div>
                <p className="mt-1 text-[10px] text-slate-400">
                  Composez une commande + sous-commandes : chaque ligne est envoyée dans l&apos;ordre (ex. <code className="font-mono">-PURGE</code> → <code className="font-mono">A</code> → <code className="font-mono">*</code> → <code className="font-mono">N</code>).
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">Sélection</label>
                  <select
                    value={String(cfg.selectionMode || 'pickfirst')}
                    onChange={(e) => setCfg('selectionMode', e.target.value)}
                    className={inputClass}
                  >
                    <option value="pickfirst">PickFirst (flux amont)</option>
                    <option value="none">Aucune présélection</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">Capture sortie</label>
                  <select
                    value={String(cfg.outputCaptureMode || 'created')}
                    onChange={(e) => setCfg('outputCaptureMode', e.target.value)}
                    className={inputClass}
                  >
                    <option value="created">Objets créés</option>
                    <option value="modified">Objets modifiés</option>
                    <option value="merged">Créés + Modifiés</option>
                    <option value="upstream">Flux amont intact</option>
                  </select>
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={cfg.suppressDialogs !== false}
                  onChange={(e) => setCfg('suppressDialogs', e.target.checked)}
                />
                Mode silencieux (FILEDIA=0 / CMDDIA=0)
              </label>
              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(cfg.bringToFront)}
                  onChange={(e) => setCfg('bringToFront', e.target.checked)}
                />
                Mettre AutoCAD au premier plan
              </label>
            </>
          )}

          {node.type === 'action_cad_script' && (
            <>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">
                  Script AutoCAD / Expressions AutoLISP (1 par ligne)
                </label>
                <textarea
                  rows={6}
                  value={String(cfg.scriptText || '')}
                  onChange={(e) => setCfg('scriptText', e.target.value)}
                  placeholder={'(command "_.-LAYER" "_M" "{{loopItem}}" "")\n_.REGENALL'}
                  className={`${inputClass} font-mono`}
                />
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {['{{loopItem}}', '{{layer}}', '{{count}}', '{{firstHandle}}', '{{activeFile}}'].map(
                    (token) => (
                      <button
                        key={token}
                        type="button"
                        onClick={() => {
                          const current = String(cfg.scriptText || '');
                          setCfg('scriptText', current ? `${current}${current.endsWith('\n') || current.endsWith(' ') ? '' : ' '}${token}` : token);
                        }}
                        className="px-1.5 py-0.5 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:border-emerald-500 text-[10px] font-mono text-slate-700 dark:text-slate-300 transition-colors"
                      >
                        {token}
                      </button>
                    )
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">Sélection</label>
                  <select
                    value={String(cfg.selectionMode || 'pickfirst')}
                    onChange={(e) => setCfg('selectionMode', e.target.value)}
                    className={inputClass}
                  >
                    <option value="pickfirst">PickFirst (flux amont)</option>
                    <option value="none">Aucune présélection</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">Capture sortie</label>
                  <select
                    value={String(cfg.outputCaptureMode || 'merged')}
                    onChange={(e) => setCfg('outputCaptureMode', e.target.value)}
                    className={inputClass}
                  >
                    <option value="merged">Créés + Modifiés</option>
                    <option value="created">Objets créés</option>
                    <option value="modified">Objets modifiés</option>
                    <option value="upstream">Flux amont intact</option>
                  </select>
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={cfg.suppressDialogs !== false}
                  onChange={(e) => setCfg('suppressDialogs', e.target.checked)}
                />
                Mode silencieux (FILEDIA=0 / CMDDIA=0)
              </label>
              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(cfg.bringToFront)}
                  onChange={(e) => setCfg('bringToFront', e.target.checked)}
                />
                Mettre AutoCAD au premier plan
              </label>
            </>
          )}

          {node.type === 'action_distribute_polyline' && (
            <>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">
                  Handle polyligne (vide = 1er objet du flux)
                </label>
                <input
                  value={String(cfg.polylineHandle || '')}
                  onChange={(e) => setCfg('polylineHandle', e.target.value)}
                  placeholder="Laisser vide pour le flux amont"
                  className={`${inputClass} font-mono`}
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">Bloc à distribuer</label>
                <BlockNameSelector
                  value={String(cfg.blockName || 'PT')}
                  onChange={(v) => setCfg('blockName', v)}
                  blocks={drawingBlocks}
                  onRefresh={onRefreshBlocks}
                  isRefreshing={isRefreshingContext}
                  inputClassName={inputClass}
                  placeholder="Nom du bloc (ex: PT, LUM)"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">Calque des blocs</label>
                <LayerComboSelector
                  value={String(cfg.layer || 'KJL_CALEPINAGE')}
                  onChange={(v) => setCfg('layer', v)}
                  layers={drawingLayers}
                  onRefresh={onRefreshLayers}
                  isRefreshing={isRefreshingContext}
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">Mode</label>
                  <select
                    value={String(cfg.mode || 'fixed_step')}
                    onChange={(e) => setCfg('mode', e.target.value)}
                    className={inputClass}
                  >
                    <option value="fixed_step">Pas fixe</option>
                    <option value="equal_division">Division égale</option>
                    <option value="segment_midpoints">Milieux segments</option>
                  </select>
                </div>
                {cfg.mode === 'equal_division' ? (
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">Nombre</label>
                    <input
                      type="number"
                      min={1}
                      value={Number(cfg.count ?? 10)}
                      onChange={(e) => setCfg('count', Number(e.target.value) || 1)}
                      className={`${inputClass} font-mono tabular-nums`}
                    />
                  </div>
                ) : cfg.mode === 'segment_midpoints' ? (
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">Échelle bloc</label>
                    <input
                      type="number"
                      step="0.1"
                      value={Number(cfg.scale ?? 1)}
                      onChange={(e) => setCfg('scale', Number(e.target.value) || 1)}
                      className={`${inputClass} font-mono tabular-nums`}
                    />
                  </div>
                ) : (
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">Pas (m)</label>
                    <input
                      type="number"
                      step="0.1"
                      min={0.01}
                      value={Number(cfg.step ?? 5)}
                      onChange={(e) => setCfg('step', Number(e.target.value) || 5)}
                      className={`${inputClass} font-mono tabular-nums`}
                    />
                  </div>
                )}
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={cfg.alignTangent !== false}
                  onChange={(e) => setCfg('alignTangent', e.target.checked)}
                />
                Aligner sur la tangente de la polyligne
              </label>
              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={cfg.autoNumber !== false}
                  onChange={(e) => setCfg('autoNumber', e.target.checked)}
                />
                Numéroter automatiquement l’attribut
              </label>
              {cfg.autoNumber !== false && (
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-[10.5px] text-slate-500 mb-1">Tag</label>
                    <input
                      value={String(cfg.attrTag || 'NUM')}
                      onChange={(e) => setCfg('attrTag', e.target.value)}
                      className={`${inputClass} font-mono`}
                    />
                  </div>
                  <div>
                    <label className="block text-[10.5px] text-slate-500 mb-1">Préfixe</label>
                    <input
                      value={String(cfg.numberPrefix || '')}
                      onChange={(e) => setCfg('numberPrefix', e.target.value)}
                      placeholder="P-"
                      className={`${inputClass} font-mono`}
                    />
                  </div>
                  <div>
                    <label className="block text-[10.5px] text-slate-500 mb-1">Début</label>
                    <input
                      type="number"
                      value={Number(cfg.startNumber ?? 1)}
                      onChange={(e) => setCfg('startNumber', Number(e.target.value) || 1)}
                      className={`${inputClass} font-mono tabular-nums`}
                    />
                  </div>
                </div>
              )}
            </>
          )}

          {node.type === 'action_sync_takeoff_mleaders' && (
            <>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">
                  Filtrer un calque (optionnel, supporte * et {'{{loopItem}}'})
                </label>
                <LayerComboSelector
                  value={String(cfg.layerName || '')}
                  onChange={(v) => setCfg('layerName', v)}
                  layers={drawingLayers}
                  onRefresh={onRefreshLayers}
                  isRefreshing={isRefreshingContext}
                  allowCreate={false}
                  showNewBadge={false}
                  placeholder="Vide = tous les calques"
                />
              </div>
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
              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={cfg.syncMLeaders !== false}
                  onChange={(e) => setCfg('syncMLeaders', e.target.checked)}
                />
                Synchroniser les repères MLeader du DWG
              </label>
            </>
          )}

          {node.type === 'action_edit_attributes' && (
            <>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">Mode d’édition</label>
                <select
                  value={String(cfg.mode || 'renumber')}
                  onChange={(e) => setCfg('mode', e.target.value)}
                  className={inputClass}
                >
                  <option value="renumber">Renuméroter séquentiellement</option>
                  <option value="set">Définir une valeur fixe</option>
                  <option value="prefix_suffix">Ajouter préfixe / suffixe</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">
                  Tag d’attribut (vide = 1er attribut trouvé)
                </label>
                <input
                  value={String(cfg.attributeTag || '')}
                  onChange={(e) => setCfg('attributeTag', e.target.value)}
                  placeholder="Ex: NUM, REP, NOM"
                  className={`${inputClass} font-mono`}
                />
              </div>
              {cfg.mode === 'set' ? (
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">
                    Nouvelle valeur (supporte {'{{loopItem}}'})
                  </label>
                  <input
                    value={String(cfg.value || '')}
                    onChange={(e) => setCfg('value', e.target.value)}
                    placeholder="Ex: VALIDÉ"
                    className={inputClass}
                  />
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">Préfixe</label>
                    <input
                      value={String(cfg.prefix || '')}
                      onChange={(e) => setCfg('prefix', e.target.value)}
                      placeholder="P-"
                      className={`${inputClass} font-mono`}
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">Suffixe</label>
                    <input
                      value={String(cfg.suffix || '')}
                      onChange={(e) => setCfg('suffix', e.target.value)}
                      className={`${inputClass} font-mono`}
                    />
                  </div>
                </div>
              )}
              {(cfg.mode || 'renumber') === 'renumber' && (
                <>
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="block text-[10.5px] text-slate-500 mb-1">Départ</label>
                      <input
                        type="number"
                        value={Number(cfg.startNumber ?? 1)}
                        onChange={(e) => setCfg('startNumber', Number(e.target.value) || 1)}
                        className={`${inputClass} font-mono tabular-nums`}
                      />
                    </div>
                    <div>
                      <label className="block text-[10.5px] text-slate-500 mb-1">Incrément</label>
                      <input
                        type="number"
                        min={1}
                        value={Number(cfg.step ?? 1)}
                        onChange={(e) => setCfg('step', Number(e.target.value) || 1)}
                        className={`${inputClass} font-mono tabular-nums`}
                      />
                    </div>
                    <div>
                      <label className="block text-[10.5px] text-slate-500 mb-1">Zéros</label>
                      <input
                        type="number"
                        min={1}
                        max={6}
                        value={Number(cfg.padDigits ?? 2)}
                        onChange={(e) => setCfg('padDigits', Number(e.target.value) || 1)}
                        className={`${inputClass} font-mono tabular-nums`}
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">Tri spatial</label>
                    <select
                      value={String(cfg.sortMode || 'left_right')}
                      onChange={(e) => setCfg('sortMode', e.target.value)}
                      className={inputClass}
                    >
                      <option value="left_right">Gauche → Droite</option>
                      <option value="top_bottom">Haut → Bas</option>
                      <option value="none">Ordre du flux</option>
                    </select>
                  </div>
                </>
              )}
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

          {node.type === 'logic_foreach' && (
            <>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">Itérer par</label>
                <select
                  value={String(cfg.iterateBy || 'layer')}
                  onChange={(e) => setCfg('iterateBy', e.target.value)}
                  className={inputClass}
                >
                  <option value="layer">Chaque calque du flux</option>
                  <option value="block">Chaque nom de bloc du flux</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">
                  Filtre optionnel (jokers * ?, séparateurs , ; ou)
                </label>
                <input
                  value={String(cfg.filterPattern || '')}
                  onChange={(e) => setCfg('filterPattern', e.target.value)}
                  placeholder="Ex: *ssl_*, *vrd* ou vide = tous"
                  className={`${inputClass} font-mono`}
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">
                  Nombre max d’itérations
                </label>
                <input
                  type="number"
                  min={1}
                  max={200}
                  value={Number(cfg.maxIterations ?? 25)}
                  onChange={(e) => setCfg('maxIterations', Number(e.target.value) || 25)}
                  className={`${inputClass} font-mono tabular-nums`}
                />
              </div>
              <p className="text-[10.5px] text-slate-400 leading-relaxed">
                Les étapes en aval s’exécutent une fois par groupe et peuvent utiliser{' '}
                <code className="font-mono">{'{{loopItem}}'}</code> et{' '}
                <code className="font-mono">{'{{layer}}'}</code>.
              </p>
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

          {node.type === 'output_cad_table' && (
            <>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">
                  Titre du tableau AutoCAD
                </label>
                <input
                  value={String(cfg.title || 'Synthèse Workflow KJL')}
                  onChange={(e) => setCfg('title', e.target.value)}
                  className={inputClass}
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">En-tête Colonne 1</label>
                <input
                  value={String(cfg.headerName || 'Élément / Calque')}
                  onChange={(e) => setCfg('headerName', e.target.value)}
                  className={inputClass}
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">En-tête Col. 2</label>
                  <input
                    value={String(cfg.headerCount || 'Valeur / Qté')}
                    onChange={(e) => setCfg('headerCount', e.target.value)}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">En-tête Col. 3</label>
                  <input
                    value={String(cfg.headerType || 'Détail / Type')}
                    onChange={(e) => setCfg('headerType', e.target.value)}
                    className={inputClass}
                  />
                </div>
              </div>
            </>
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
