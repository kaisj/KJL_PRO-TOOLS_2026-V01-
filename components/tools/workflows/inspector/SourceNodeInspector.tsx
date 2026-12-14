import React from 'react';
import BlockNameSelector from '../../BlockNameSelector';
import LayerComboSelector from '../../LayerComboSelector';
import {
  ENTITY_TYPE_FILTERS,
  INSPECTOR_INPUT_CLASS,
  type InspectorSectionProps,
} from './InspectorShared';

export const SourceNodeInspector: React.FC<InspectorSectionProps> = ({
  node,
  cfg,
  setCfg,
  drawingLayers,
  drawingBlocks,
  isRefreshingContext,
  onRefreshLayers,
  onRefreshBlocks,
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
            <label className="block text-[11px] text-slate-500 mb-1">Type d’entité</label>
            <select
              value={String(cfg.entityType || 'ALL')}
              onChange={(e) => setCfg('entityType', e.target.value)}
              className={INSPECTOR_INPUT_CLASS}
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

    case 'source_scan_blocks':
      return (
        <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
          <input
            type="checkbox"
            checked={Boolean(cfg.includeXrefs)}
            onChange={(e) => setCfg('includeXrefs', e.target.checked)}
            className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
          />
          Inclure les références externes (XRefs)
        </label>
      );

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

// ==================== SelectCadInspector (V1) ====================

interface SelectCadInspectorProps {
  cfg: Record<string, any>;
  setCfg: (key: string, value: any) => void;
  drawingLayers: Array<{ name: string; [key: string]: any }>;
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
  const filters = cfg.filters || {};
  const entityTypes = Array.isArray(filters.entityTypes) ? filters.entityTypes : [];
  const layers = Array.isArray(filters.layers) ? filters.layers : [];
  const colors = Array.isArray(filters.colors) ? filters.colors : [];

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

  const updateFilters = (key: string, value: any) => {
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

  const addColor = (color: any) => {
    updateFilters('colors', [...colors, color]);
  };

  const removeColor = (index: number) => {
    updateFilters('colors', colors.filter((_: any, i: number) => i !== index));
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
                {colors.map((color: any, idx: number) => (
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
                value={Number(filters.maxResults || 500)}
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
