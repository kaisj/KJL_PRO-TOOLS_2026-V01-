import React, { useMemo, useState } from 'react';
import { Check, Copy, Shapes, Terminal } from 'lucide-react';
import BlockNameSelector from '../../BlockNameSelector';
import LayerComboSelector from '../../LayerComboSelector';
import { CAD_ENTITY_CATEGORIES } from '../cadEntities';
import {
  compileSearchNodeToNativeChain,
  type NativeSearchTool,
} from '../prompt/CadNativeChainCompiler';
import {
  INSPECTOR_INPUT_CLASS,
  type InspectorSectionProps,
} from './InspectorShared';

type SelectionColorFilter =
  | { mode: 'aci'; value: number }
  | { mode: 'rgb'; r: number; g: number; b: number }
  | { mode: 'bylayer' }
  | { mode: 'byblock' };

export const SourceNodeInspector: React.FC<InspectorSectionProps> = ({
  node,
  cfg,
  setCfg,
  drawingLayers,
  drawingBlocks,
  isRefreshingContext,
  onRefreshLayers,
  onRefreshBlocks,
  onOpenDxfExplorer,
}) => {
  switch (node.type) {
    case 'source_query_entities':
      return (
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
            <div className="flex items-center justify-between gap-2 mb-1">
              <label className="text-[11px] text-slate-500">Type d’entité</label>
              {onOpenDxfExplorer && (
                <button
                  type="button"
                  onClick={() => onOpenDxfExplorer(String(cfg.entityType || 'ALL'))}
                  className="inline-flex items-center gap-1 text-[10.5px] font-medium text-emerald-600 dark:text-emerald-400 hover:underline whitespace-nowrap"
                >
                  <Shapes size={11} />
                  Explorer DXF
                </button>
              )}
            </div>
            <select
              value={String(cfg.entityType || 'ALL')}
              onChange={(e) => setCfg('entityType', e.target.value)}
              className={INSPECTOR_INPUT_CLASS}
            >
              {CAD_ENTITY_CATEGORIES.map((grp) => (
                <optgroup key={grp.category} label={grp.category}>
                  {grp.items.map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.label}
                    </option>
                  ))}
                </optgroup>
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
              inputClassName={INSPECTOR_INPUT_CLASS}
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
              className={`${INSPECTOR_INPUT_CLASS} font-mono tabular-nums`}
            />
          </div>
        </>
      );

    case 'source_search_cad': {
      const target = String(cfg.searchTarget || 'block');
      const matchMode = String(cfg.matchMode || 'contains');
      const targetOptions: Array<{
        value: string;
        label: string;
        placeholder: string;
        tip: string;
      }> = [
        {
          value: 'block',
          label: 'Blocs',
          placeholder: 'Ex: pt, *door*, VANNE_* (vide = tous)',
          tip: 'Recherche par nom de bloc (accepte * et ?).',
        },
        {
          value: 'text',
          label: 'Textes / MText',
          placeholder: 'Ex: PROJET, *LOT*, ou vide = tous textes',
          tip: 'Recherche dans le contenu des Text / MText.',
        },
        {
          value: 'dimension',
          label: 'Cotations',
          placeholder: 'Ex: 2.50, ISO*, ou vide = toutes cotations',
          tip: 'Recherche par valeur, texte forcé, style ou calque de cote.',
        },
        {
          value: 'mleader',
          label: 'Repères (MLeader)',
          placeholder: 'Ex: REF*, *EU*, ou vide = tous repères',
          tip: 'Recherche dans le texte, style ou calque des repères.',
        },
        {
          value: 'hatch',
          label: 'Hachures',
          placeholder: 'Ex: ANSI31, SOLID, ou vide = toutes hachures',
          tip: 'Recherche par nom de motif ou calque de hachure.',
        },
        {
          value: 'layer',
          label: 'Calques',
          placeholder: 'Ex: VRD, *ELEC*, AXES',
          tip: 'Sélectionne tous les objets sur les calques correspondants.',
        },
        {
          value: 'polyline',
          label: 'Polylignes',
          placeholder: 'Vide = toutes polylignes (ou calque/couleur)',
          tip: 'Cible toutes les polylignes du dessin ou d’un calque.',
        },
        {
          value: 'line',
          label: 'Lignes',
          placeholder: 'Vide = toutes lignes (ou calque/couleur)',
          tip: 'Cible toutes les lignes du dessin ou d’un calque.',
        },
        {
          value: 'circle',
          label: 'Cercles',
          placeholder: 'Vide = tous cercles (ou calque/couleur)',
          tip: 'Cible tous les cercles du dessin ou d’un calque.',
        },
        {
          value: 'arc',
          label: 'Arcs',
          placeholder: 'Vide = tous arcs (ou calque/couleur)',
          tip: 'Cible tous les arcs du dessin ou d’un calque.',
        },
        {
          value: 'handle',
          label: 'Handle AutoCAD',
          placeholder: 'Ex: 2B4F, 3C*',
          tip: 'Recherche exacte ou partielle sur le handle hexadécimal.',
        },
        {
          value: 'entity',
          label: 'Type d’entité',
          placeholder: 'Vide = selon le type choisi ci-dessous',
          tip: 'Filtre libre par type d’entité AutoCAD.',
        },
        {
          value: 'all',
          label: 'Tout le dessin',
          placeholder: 'Ex: pt, *door*, VRD, PROJET…',
          tip: 'Recherche multi-champs (bloc, calque, texte, cote, hachure, handle).',
        },
      ];
      const quickTargets = [
        { value: 'block', label: 'Blocs' },
        { value: 'text', label: 'Textes' },
        { value: 'dimension', label: 'Cotations' },
        { value: 'hatch', label: 'Hachures' },
        { value: 'mleader', label: 'Repères' },
        { value: 'layer', label: 'Calques' },
        { value: 'polyline', label: 'Polylignes' },
        { value: 'all', label: 'Tout' },
      ];
      const activeMeta = targetOptions.find((o) => o.value === target) || targetOptions[0];
      const showEntityTypeSelect = target === 'entity' || target === 'layer' || target === 'all';
      return (
        <>
          <div>
            <label className="block text-[11px] text-slate-500 mb-1.5">
              Raccourcis de cible
            </label>
            <div className="flex flex-wrap gap-1">
              {quickTargets.map((qt) => (
                <button
                  key={qt.value}
                  type="button"
                  onClick={() => setCfg('searchTarget', qt.value)}
                  className={`px-2 py-1 rounded-lg border text-[10.5px] font-medium transition-colors ${
                    target === qt.value
                      ? 'bg-emerald-500/15 border-emerald-500 text-emerald-700 dark:text-emerald-300'
                      : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:border-emerald-400'
                  }`}
                >
                  {qt.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-[11px] text-slate-500 mb-1">
              Terme ou motif recherché
            </label>
            {target === 'block' ? (
              <BlockNameSelector
                value={String(cfg.query || '')}
                onChange={(v) => setCfg('query', v)}
                blocks={drawingBlocks}
                onRefresh={onRefreshBlocks}
                isRefreshing={isRefreshingContext}
                inputClassName={INSPECTOR_INPUT_CLASS}
                placeholder={activeMeta.placeholder}
              />
            ) : target === 'layer' ? (
              <LayerComboSelector
                value={String(cfg.query || '')}
                onChange={(v) => setCfg('query', v)}
                layers={drawingLayers}
                onRefresh={onRefreshLayers}
                isRefreshing={isRefreshingContext}
                showNewBadge={false}
                allowCreate={false}
                placeholder={activeMeta.placeholder}
              />
            ) : (
              <input
                type="text"
                value={String(cfg.query || '')}
                onChange={(e) => setCfg('query', e.target.value)}
                placeholder={activeMeta.placeholder}
                className={INSPECTOR_INPUT_CLASS}
              />
            )}
            <p className="mt-1 text-[10px] text-slate-400">
              {activeMeta.tip} <span className="font-mono">Jokers : *, ?</span>
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">Cible de recherche</label>
              <select
                value={target}
                onChange={(e) => setCfg('searchTarget', e.target.value)}
                className={INSPECTOR_INPUT_CLASS}
              >
                {targetOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">Mode</label>
              <select
                value={matchMode}
                onChange={(e) => setCfg('matchMode', e.target.value)}
                className={INSPECTOR_INPUT_CLASS}
              >
                <option value="contains">Contient</option>
                <option value="wildcard">Joker (* / ?)</option>
                <option value="exact">Exact</option>
              </select>
            </div>
          </div>

          {showEntityTypeSelect && (
            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <label className="text-[11px] text-slate-500">Type d’entité</label>
                {onOpenDxfExplorer && (
                  <button
                    type="button"
                    onClick={() => onOpenDxfExplorer(String(cfg.entityType || 'ALL'))}
                    className="inline-flex items-center gap-1 text-[10.5px] font-medium text-emerald-600 dark:text-emerald-400 hover:underline whitespace-nowrap"
                  >
                    <Shapes size={11} />
                    Explorer DXF
                  </button>
                )}
              </div>
              <select
                value={String(cfg.entityType || 'ALL')}
                onChange={(e) => setCfg('entityType', e.target.value)}
                className={INSPECTOR_INPUT_CLASS}
              >
                {CAD_ENTITY_CATEGORIES.map((grp) => (
                  <optgroup key={grp.category} label={grp.category}>
                    {grp.items.map((t) => (
                      <option key={t.value} value={t.value}>
                        {t.label}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </div>
          )}

          {target !== 'layer' && (
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">
                Restreindre au calque (optionnel)
              </label>
              <LayerComboSelector
                value={String(cfg.layer || '')}
                onChange={(v) => setCfg('layer', v)}
                layers={drawingLayers}
                onRefresh={onRefreshLayers}
                isRefreshing={isRefreshingContext}
                showNewBadge={false}
                allowCreate={false}
                placeholder="Vide = tous les calques"
              />
            </div>
          )}

          <div className="space-y-1.5 pt-1">
            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(cfg.caseSensitive)}
                onChange={(e) => setCfg('caseSensitive', e.target.checked)}
                className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
              />
              Respecter la casse (MAJ/min)
            </label>
            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(cfg.highlightInCad)}
                onChange={(e) => setCfg('highlightInCad', e.target.checked)}
                className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
              />
              Pré-surligner les résultats dans AutoCAD
            </label>
            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(cfg.zoomFirst)}
                onChange={(e) => setCfg('zoomFirst', e.target.checked)}
                className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
              />
              Zoomer automatiquement sur le 1er résultat
            </label>
          </div>

          <div>
            <label className="block text-[11px] text-slate-500 mb-1">Limite de résultats</label>
            <input
              type="number"
              min={1}
              max={10000}
              value={Number(cfg.maxResults ?? 500)}
              onChange={(e) => setCfg('maxResults', Number(e.target.value) || 500)}
              className={`${INSPECTOR_INPUT_CLASS} font-mono tabular-nums`}
            />
          </div>

          <SearchNativeChainPanel
            cfg={cfg}
            setCfg={setCfg}
            drawingLayers={drawingLayers}
            isRefreshingContext={isRefreshingContext}
            onRefreshLayers={onRefreshLayers}
          />
        </>
      );
    }

    case 'source_select_cad':
      return (
        <SelectCadInspector
          cfg={cfg}
          setCfg={setCfg}
          drawingLayers={drawingLayers}
          isRefreshingContext={isRefreshingContext}
          onRefreshLayers={onRefreshLayers}
        />
      );

    case 'source_scan_blocks': {
      const scope = String(cfg.scope || 'drawing');
      const filterMode = String(cfg.blockFilterMode || 'all');
      const filterText = String(cfg.blockFilterText || '');
      return (
        <>
          <div>
            <label className="block text-[11px] text-slate-500 mb-1">
              Portée du métré
            </label>
            <select
              value={scope}
              onChange={(e) => setCfg('scope', e.target.value)}
              className={INSPECTOR_INPUT_CLASS}
            >
              <option value="drawing">Tout le dessin</option>
              <option value="selection">Sélection lancée dans AutoCAD</option>
            </select>
            {scope === 'selection' && (
              <p className="mt-1 text-[10px] text-slate-400">
                AutoCAD demandera de sélectionner les blocs (ou utilise la présélection active).
              </p>
            )}
          </div>
          <div>
            <label className="block text-[11px] text-slate-500 mb-1">
              Blocs à compter
            </label>
            <select
              value={filterMode}
              onChange={(e) => {
                const nextMode = e.target.value;
                setCfg('blockFilterMode', nextMode);
                if (nextMode === 'all') setCfg('blockFilterText', '');
              }}
              className={INSPECTOR_INPUT_CLASS}
            >
              <option value="all">Tous les blocs</option>
              <option value="list">Liste de blocs</option>
              <option value="single">Un seul bloc</option>
            </select>
          </div>
          {filterMode === 'single' && (
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">
                Nom du bloc
              </label>
              <BlockNameSelector
                value={filterText}
                onChange={(v) => setCfg('blockFilterText', v)}
                blocks={drawingBlocks}
                onRefresh={onRefreshBlocks}
                isRefreshing={isRefreshingContext}
                inputClassName={INSPECTOR_INPUT_CLASS}
                placeholder="Choisir ou saisir un bloc..."
              />
            </div>
          )}
          {filterMode === 'list' && (
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">
                Liste de blocs (virgules, jokers acceptés)
              </label>
              <textarea
                rows={2}
                value={filterText}
                onChange={(e) => setCfg('blockFilterText', e.target.value)}
                placeholder="Ex: PORTE_90, FENETRE_*, PT_*"
                className={`${INSPECTOR_INPUT_CLASS} font-mono`}
              />
            </div>
          )}
          <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(cfg.includeXrefs)}
              onChange={(e) => setCfg('includeXrefs', e.target.checked)}
              className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
            />
            Inclure les références externes (XRefs)
          </label>
          {scope === 'selection' && (
            <p className="text-[10px] text-slate-400">
              Les XRefs ne sont pas incluses lors d’une sélection manuelle.
            </p>
          )}
        </>
      );
    }

    case 'source_fetch_layers':
      return (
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
              className={`${INSPECTOR_INPUT_CLASS} font-mono tabular-nums`}
            />
          </div>
        </>
      );

    case 'source_manual_handles':
      return (
        <div>
          <label className="block text-[11px] text-slate-500 mb-1">
            Handles AutoCAD (un par ligne ou séparés par virgule)
          </label>
          <textarea
            rows={4}
            value={String(cfg.handlesText || '')}
            onChange={(e) => setCfg('handlesText', e.target.value)}
            placeholder="Ex: 2B4F, 2B50, 3C12"
            className={`${INSPECTOR_INPUT_CLASS} font-mono`}
          />
        </div>
      );

    default:
      return null;
  }
};

// ==================== SearchNativeChainPanel ====================

interface SearchNativeChainPanelProps {
  cfg: Record<string, unknown>;
  setCfg: (key: string, value: unknown) => void;
  drawingLayers: Array<{ name: string }>;
  isRefreshingContext: boolean;
  onRefreshLayers: () => void;
}

const NATIVE_TOOL_OPTIONS: Array<{ id: NativeSearchTool; label: string }> = [
  { id: 'qselect', label: '_QSELECT' },
  { id: 'find', label: '_FIND' },
  { id: 'lisp', label: 'LISP' },
  { id: 'layer', label: '_LAYER' },
  { id: 'color', label: '_COLOR' },
];

const SearchNativeChainPanel: React.FC<SearchNativeChainPanelProps> = ({
  cfg,
  setCfg,
  drawingLayers,
  isRefreshingContext,
  onRefreshLayers,
}) => {
  const [copied, setCopied] = useState(false);
  const preferred: NativeSearchTool[] = Array.isArray(cfg.preferredNativeTools)
    ? cfg.preferredNativeTools
    : [];
  const executionMode = String(cfg.nativeExecutionMode || 'hybrid');

  const compiled = useMemo(() => compileSearchNodeToNativeChain(cfg), [cfg]);

  const toggleTool = (tool: NativeSearchTool) => {
    const exists = preferred.includes(tool);
    const next = exists ? preferred.filter((t) => t !== tool) : [...preferred, tool];
    setCfg('preferredNativeTools', next);
  };

  const handleCopyLisp = async () => {
    try {
      await navigator.clipboard?.writeText(compiled.lispScript);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard may be blocked in restricted iframe
    }
  };

  return (
    <div className="border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden bg-slate-50/70 dark:bg-slate-950/60">
      <div className="px-3 py-2 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
          <Terminal size={12} className="text-sky-500" />
          Chaîne native AutoCAD
        </span>
        <button
          type="button"
          onClick={handleCopyLisp}
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-sky-500 text-[10px] font-medium text-slate-600 dark:text-slate-300"
        >
          {copied ? <Check size={10} className="text-emerald-500" /> : <Copy size={10} />}
          {copied ? 'Copié' : 'Copier LISP'}
        </button>
      </div>

      <div className="p-2.5 space-y-2.5">
        <div>
          <label className="block text-[10.5px] text-slate-500 mb-1">Mode d’exécution</label>
          <select
            value={executionMode}
            onChange={(e) => setCfg('nativeExecutionMode', e.target.value)}
            className={INSPECTOR_INPUT_CLASS}
          >
            <option value="hybrid">Hybride (API + aperçu natif sûr)</option>
            <option value="native_lisp">Natif AutoLISP ((ssget) + fallback API)</option>
            <option value="api">API rapide (sans script LISP)</option>
          </select>
        </div>

        <div>
          <label className="block text-[10.5px] text-slate-500 mb-1">
            Outils natifs forcés
          </label>
          <div className="flex flex-wrap gap-1">
            {NATIVE_TOOL_OPTIONS.map((tool) => {
              const active = preferred.includes(tool.id);
              return (
                <button
                  key={tool.id}
                  type="button"
                  onClick={() => toggleTool(tool.id)}
                  className={`px-2 py-0.5 rounded border text-[10px] font-mono transition-colors ${
                    active
                      ? 'bg-sky-500/15 border-sky-500 text-sky-700 dark:text-sky-300'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 hover:border-sky-400'
                  }`}
                >
                  {tool.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-2">
          <div>
            <label className="block text-[10.5px] text-slate-500 mb-1">
              Calque cible natif (_.-LAYER, optionnel)
            </label>
            <LayerComboSelector
              value={String(cfg.nativeTargetLayer || '')}
              onChange={(v) => setCfg('nativeTargetLayer', v)}
              layers={drawingLayers}
              onRefresh={onRefreshLayers}
              isRefreshing={isRefreshingContext}
              showNewBadge={false}
              allowCreate={true}
              placeholder="Vide = ne pas déplacer de calque"
            />
          </div>
          <div>
            <label className="block text-[10.5px] text-slate-500 mb-1">
              Couleur native (_COLOR / _.CHPROP, optionnel)
            </label>
            <input
              type="text"
              value={String(cfg.nativeColor || '')}
              onChange={(e) => setCfg('nativeColor', e.target.value)}
              placeholder="Ex: 1 (rouge), 3 (vert) ou vide"
              className={`${INSPECTOR_INPUT_CLASS} font-mono`}
            />
          </div>
        </div>

        <div className="space-y-1">
          <div className="text-[10px] font-medium text-slate-500">
            Étapes compilées ({compiled.steps.length})
          </div>
          <div className="space-y-1">
            {compiled.steps.map((st, idx) => (
              <div
                key={st.id}
                className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 text-[10px] font-mono text-slate-600 dark:text-slate-300 flex items-center justify-between gap-2"
              >
                <span className="truncate">
                  {idx + 1}. {st.codePreview}
                </span>
                {st.mutating && (
                  <span className="text-[9px] text-amber-600 dark:text-amber-400 shrink-0">
                    modifie
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>

        <div>
          <div className="text-[10px] font-medium text-slate-500 mb-1">
            Script AutoLISP généré
          </div>
          <pre className="p-2 rounded-lg bg-slate-950 border border-slate-800 text-[9.5px] leading-relaxed font-mono text-emerald-300 overflow-x-auto max-h-36 whitespace-pre-wrap break-all">
            {compiled.lispScript}
          </pre>
        </div>
      </div>
    </div>
  );
};

// ==================== SelectCadInspector (V1) ====================

interface SelectCadInspectorProps {
  cfg: Record<string, unknown>;
  setCfg: (key: string, value: unknown) => void;
  drawingLayers: Array<{ name: string }>;
  isRefreshingContext: boolean;
  onRefreshLayers: () => void;
}

const SelectCadInspector: React.FC<SelectCadInspectorProps> = ({
  cfg,
  setCfg,
  drawingLayers,
  isRefreshingContext,
  onRefreshLayers,
}) => {
  const [expandedSections, setExpandedSections] = React.useState<Record<string, boolean>>({
    source: true,
    operation: true,
    filters: false,
    options: false,
  });
  const [aciDraft, setAciDraft] = React.useState('1');

  const toggleSection = (section: string) => {
    setExpandedSections((prev) => ({ ...prev, [section]: !prev[section] }));
  };

  const source = String(cfg.source || 'manual');
  const operation = String(cfg.operation || 'none');
  const filters: Record<string, unknown> =
    cfg.filters && typeof cfg.filters === 'object'
      ? (cfg.filters as Record<string, unknown>)
      : {};
  const entityTypes: string[] = Array.isArray(filters.entityTypes) ? filters.entityTypes : [];
  const layers: string[] = Array.isArray(filters.layers) ? filters.layers : [];
  const colors: SelectionColorFilter[] = Array.isArray(filters.colors)
    ? (filters.colors as SelectionColorFilter[])
    : [];

  const entityTypeOptions = [
    { value: 'ALL', label: 'Tous les types' },
    { value: 'BLOCK', label: 'Blocs / Inserts' },
    { value: 'POLYLINE', label: 'Polylignes' },
    { value: 'LINE', label: 'Lignes' },
    { value: 'CIRCLE', label: 'Cercles' },
    { value: 'ARC', label: 'Arcs' },
    { value: 'TEXT', label: 'Textes' },
    { value: 'HATCH', label: 'Hachures' },
    { value: 'DIMENSION', label: 'Cotes' },
    { value: 'MLEADER', label: 'M-Leaders' },
    { value: 'SPLINE', label: 'Splines' },
  ];

  const sourceOptions = [
    { value: 'all', label: 'Tout le dessin actif' },
    { value: 'current_view', label: 'Vue actuelle AutoCAD' },
    { value: 'current_selection', label: 'Sélection courante' },
    { value: 'zone', label: 'Zone (fenêtre/capture)' },
    { value: 'manual', label: 'Sélection manuelle' },
  ];

  const operationOptions = [
    { value: 'none', label: 'Simplement sélectionner (ne rien faire)' },
    { value: 'replace', label: 'Remplacer' },
    { value: 'add', label: 'Ajouter' },
    { value: 'remove', label: 'Retirer' },
    { value: 'invert', label: 'Inverser' },
    { value: 'clear', label: 'Effacer la sélection' },
  ];

  const updateFilters = (key: string, value: unknown) => {
    setCfg('filters', { ...filters, [key]: value });
  };

  const toggleEntityType = (type: string) => {
    const newTypes = entityTypes.includes(type)
      ? entityTypes.filter((t) => t !== type)
      : [...entityTypes, type];
    updateFilters('entityTypes', newTypes);
  };

  const toggleLayer = (layer: string) => {
    const newLayers = layers.includes(layer)
      ? layers.filter((l) => l !== layer)
      : [...layers, layer];
    updateFilters('layers', newLayers);
  };

  const addColor = (color: SelectionColorFilter) => {
    updateFilters('colors', [...colors, color]);
  };

  const removeColor = (index: number) => {
    updateFilters('colors', colors.filter((_, i) => i !== index));
  };

  return (
    <div className="space-y-3">
      {/* Section Source */}
      <div className="border border-slate-200 dark:border-slate-700 rounded-lg overflow-hidden">
        <button
          type="button"
          onClick={() => toggleSection('source')}
          className="w-full flex items-center justify-between px-3 py-2 bg-slate-50 dark:bg-slate-800/50 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
        >
          <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
            Source de sélection
          </span>
          <span className="text-slate-400">{expandedSections.source ? '▼' : '▶'}</span>
        </button>
        {expandedSections.source && (
          <div className="p-3 space-y-2">
            <select
              value={source}
              onChange={(e) => setCfg('source', e.target.value)}
              className={INSPECTOR_INPUT_CLASS}
            >
              {sourceOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            {source === 'zone' && (
              <p className="text-[10px] text-slate-500 dark:text-slate-400">
                Zone : sera définie par coordonnées ou sélection interactive (V2).
              </p>
            )}
            {source === 'manual' && (
              <p className="text-[10px] text-slate-500 dark:text-slate-400">
                AutoCAD vous invitera à sélectionner les objets.
              </p>
            )}
          </div>
        )}
      </div>

      {/* Section Opération */}
      <div className="border border-slate-200 dark:border-slate-700 rounded-lg overflow-hidden">
        <button
          type="button"
          onClick={() => toggleSection('operation')}
          className="w-full flex items-center justify-between px-3 py-2 bg-slate-50 dark:bg-slate-800/50 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
        >
          <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
            Opération sur la sélection
          </span>
          <span className="text-slate-400">{expandedSections.operation ? '▼' : '▶'}</span>
        </button>
        {expandedSections.operation && (
          <div className="p-3 space-y-2">
            <select
              value={operation}
              onChange={(e) => setCfg('operation', e.target.value)}
              className={INSPECTOR_INPUT_CLASS}
            >
              {operationOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Section Filtres */}
      <div className="border border-slate-200 dark:border-slate-700 rounded-lg overflow-hidden">
        <button
          type="button"
          onClick={() => toggleSection('filters')}
          className="w-full flex items-center justify-between px-3 py-2 bg-slate-50 dark:bg-slate-800/50 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
        >
          <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
            Filtres ({entityTypes.length + layers.length + colors.length})
          </span>
          <span className="text-slate-400">{expandedSections.filters ? '▼' : '▶'}</span>
        </button>
        {expandedSections.filters && (
          <div className="p-3 space-y-4">
            {/* Types d'entités */}
            <div>
              <label className="block text-[11px] text-slate-500 mb-2">
                Types d'entités (multi-sélection)
              </label>
              <div className="grid grid-cols-2 gap-1">
                {entityTypeOptions.map((opt) => (
                  <label
                    key={opt.value}
                    className="flex items-center gap-1 text-xs text-slate-600 dark:text-slate-400 cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={entityTypes.includes(opt.value)}
                      onChange={() => toggleEntityType(opt.value)}
                      className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                    />
                    {opt.label}
                  </label>
                ))}
              </div>
            </div>

            {/* Calques */}
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">
                Calques (multi-sélection)
              </label>
              <div className="max-h-32 overflow-y-auto border border-slate-200 dark:border-slate-700 rounded p-2 space-y-1">
                {drawingLayers.map((layer) => (
                  <label
                    key={layer.name}
                    className="flex items-center gap-1 text-xs text-slate-600 dark:text-slate-400 cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={layers.includes(layer.name)}
                      onChange={() => toggleLayer(layer.name)}
                      className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                    />
                    {layer.name}
                  </label>
                ))}
                {drawingLayers.length === 0 && (
                  <p className="text-[10px] text-slate-400">Aucun calque chargé</p>
                )}
              </div>
              <p className="mt-1 text-[10px] text-slate-400">
                Ou saisissez un pattern wildcard : *ssl_*, *vrd
              </p>
              <input
                type="text"
                placeholder="Pattern calque (ex: *ssl_*)"
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && e.currentTarget.value.trim()) {
                    const pattern = e.currentTarget.value.trim();
                    updateFilters('layers', [...layers, pattern]);
                    e.currentTarget.value = '';
                  }
                }}
                className={`${INSPECTOR_INPUT_CLASS} mt-1`}
              />
            </div>

            {/* Couleurs */}
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">
                Couleurs
              </label>
              <div className="space-y-2">
                {colors.map((color, idx) => (
                  <div
                    key={idx}
                    className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400"
                  >
                    <span className="flex-1">
                      {color.mode === 'aci' && `ACI ${color.value}`}
                      {color.mode === 'rgb' && `RGB(${color.r},${color.g},${color.b})`}
                      {color.mode === 'bylayer' && 'ByLayer'}
                      {color.mode === 'byblock' && 'ByBlock'}
                    </span>
                    <button
                      type="button"
                      onClick={() => removeColor(idx)}
                      className="text-red-500 hover:text-red-700"
                    >
                      ×
                    </button>
                  </div>
                ))}
                <div className="flex flex-wrap items-center gap-1">
                  <button
                    type="button"
                    onClick={() => addColor({ mode: 'bylayer' })}
                    className="px-2 py-1 text-[10px] bg-slate-100 dark:bg-slate-800 rounded hover:bg-slate-200 dark:hover:bg-slate-700"
                  >
                    ByLayer
                  </button>
                  <button
                    type="button"
                    onClick={() => addColor({ mode: 'byblock' })}
                    className="px-2 py-1 text-[10px] bg-slate-100 dark:bg-slate-800 rounded hover:bg-slate-200 dark:hover:bg-slate-700"
                  >
                    ByBlock
                  </button>
                  <div className="flex items-center gap-1">
                    <input
                      type="number"
                      min={1}
                      max={255}
                      value={aciDraft}
                      onChange={(e) => setAciDraft(e.target.value)}
                      aria-label="Numéro couleur ACI"
                      className="w-14 px-1.5 py-0.5 text-[10px] font-mono bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const parsed = Number.parseInt(aciDraft, 10);
                        if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 255) {
                          addColor({ mode: 'aci', value: parsed });
                        }
                      }}
                      className="px-2 py-1 text-[10px] bg-slate-100 dark:bg-slate-800 rounded hover:bg-slate-200 dark:hover:bg-slate-700"
                    >
                      + ACI
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* Limite */}
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">
                Limite d'objets
              </label>
              <input
                type="number"
                min={10}
                max={2000}
                value={Number(filters.maxResults) || 500}
                onChange={(e) => updateFilters('maxResults', Number(e.target.value) || 500)}
                className={`${INSPECTOR_INPUT_CLASS} font-mono tabular-nums`}
              />
            </div>
          </div>
        )}
      </div>

      {/* Section Options */}
      <div className="border border-slate-200 dark:border-slate-700 rounded-lg overflow-hidden">
        <button
          type="button"
          onClick={() => toggleSection('options')}
          className="w-full flex items-center justify-between px-3 py-2 bg-slate-50 dark:bg-slate-800/50 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
        >
          <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
            Options
          </span>
          <span className="text-slate-400">{expandedSections.options ? '▼' : '▶'}</span>
        </button>
        {expandedSections.options && (
          <div className="p-3 space-y-2">
            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(cfg.highlight)}
                onChange={(e) => setCfg('highlight', e.target.checked)}
                className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
              />
              Surbrillance non destructive dans AutoCAD
            </label>
            <p className="text-[10px] text-slate-400">
              Les entités sélectionnées seront temporairement colorées en rouge pour
              prévisualisation. Aucune modification du DWG.
            </p>
          </div>
        )}
      </div>
    </div>
  );
};
