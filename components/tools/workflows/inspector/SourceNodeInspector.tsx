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
        <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
          À l’exécution, AutoCAD vous invitera à sélectionner directement les entités à
          injecter dans le pipeline.
        </p>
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
