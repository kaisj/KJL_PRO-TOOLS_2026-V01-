import React from 'react';
import {
  INSPECTOR_INPUT_CLASS,
  type InspectorSectionProps,
} from './InspectorShared';

export const LogicAndOutputInspector: React.FC<InspectorSectionProps> = ({
  node,
  cfg,
  setCfg,
}) => {
  switch (node.type) {
    case 'logic_filter':
      return (
        <>
          <div>
            <label className="block text-[11px] text-slate-500 mb-1">
              Filtre nom de bloc (jokers * ?, séparateurs , ; ou)
            </label>
            <input
              value={String(cfg.blockPattern || '')}
              onChange={(e) => setCfg('blockPattern', e.target.value)}
              placeholder="Ex: PT_*, *VANNE* ou *a* ou *b*"
              className={`${INSPECTOR_INPUT_CLASS} font-mono`}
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
              className={`${INSPECTOR_INPUT_CLASS} font-mono`}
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
              className={`${INSPECTOR_INPUT_CLASS} font-mono tabular-nums`}
            />
          </div>
        </>
      );

    case 'logic_condition':
      return (
        <>
          <div>
            <label className="block text-[11px] text-slate-500 mb-1">Métrique évaluée</label>
            <select
              value={String(cfg.targetMetric || 'auto')}
              onChange={(e) => setCfg('targetMetric', e.target.value)}
              className={INSPECTOR_INPUT_CLASS}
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
                className={INSPECTOR_INPUT_CLASS}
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
                className={`${INSPECTOR_INPUT_CLASS} font-mono tabular-nums`}
              />
            </div>
          </div>
        </>
      );

    case 'logic_foreach':
      return (
        <>
          <div>
            <label className="block text-[11px] text-slate-500 mb-1">Itérer par</label>
            <select
              value={String(cfg.iterateBy || 'layer')}
              onChange={(e) => setCfg('iterateBy', e.target.value)}
              className={INSPECTOR_INPUT_CLASS}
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
              className={`${INSPECTOR_INPUT_CLASS} font-mono`}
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
              className={`${INSPECTOR_INPUT_CLASS} font-mono tabular-nums`}
            />
          </div>
          <p className="text-[10.5px] text-slate-400 leading-relaxed">
            Les étapes en aval s’exécutent une fois par groupe et peuvent utiliser{' '}
            <code className="font-mono">{'{{loopItem}}'}</code> et{' '}
            <code className="font-mono">{'{{layer}}'}</code>.
          </p>
        </>
      );

    case 'logic_pause':
      return (
        <div>
          <label className="block text-[11px] text-slate-500 mb-1">
            Message affiché à l’opérateur
          </label>
          <textarea
            rows={3}
            value={String(cfg.prompt || '')}
            onChange={(e) => setCfg('prompt', e.target.value)}
            className={INSPECTOR_INPUT_CLASS}
          />
        </div>
      );

    case 'output_zoom_entities':
      return (
        <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
          <input
            type="checkbox"
            checked={cfg.bringToFront !== false}
            onChange={(e) => setCfg('bringToFront', e.target.checked)}
          />
          Mettre AutoCAD au premier plan
        </label>
      );

    case 'output_cad_table':
      return (
        <>
          <div>
            <label className="block text-[11px] text-slate-500 mb-1">
              Titre du tableau AutoCAD
            </label>
            <input
              value={String(cfg.title || 'Synthèse Workflow KJL')}
              onChange={(e) => setCfg('title', e.target.value)}
              className={INSPECTOR_INPUT_CLASS}
            />
          </div>
          <div>
            <label className="block text-[11px] text-slate-500 mb-1">En-tête Colonne 1</label>
            <input
              value={String(cfg.headerName || 'Élément / Calque')}
              onChange={(e) => setCfg('headerName', e.target.value)}
              className={INSPECTOR_INPUT_CLASS}
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">En-tête Col. 2</label>
              <input
                value={String(cfg.headerCount || 'Valeur / Qté')}
                onChange={(e) => setCfg('headerCount', e.target.value)}
                className={INSPECTOR_INPUT_CLASS}
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">En-tête Col. 3</label>
              <input
                value={String(cfg.headerType || 'Détail / Type')}
                onChange={(e) => setCfg('headerType', e.target.value)}
                className={INSPECTOR_INPUT_CLASS}
              />
            </div>
          </div>
        </>
      );

    case 'output_export_excel':
      return (
        <>
          <div>
            <label className="block text-[11px] text-slate-500 mb-1">Format d’export</label>
            <select
              value={String(cfg.format || 'xlsx')}
              onChange={(e) => setCfg('format', e.target.value)}
              className={INSPECTOR_INPUT_CLASS}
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
              className={`${INSPECTOR_INPUT_CLASS} font-mono`}
            />
          </div>
        </>
      );

    case 'output_summary_report':
      return (
        <div>
          <label className="block text-[11px] text-slate-500 mb-1">Titre du bilan</label>
          <input
            value={String(cfg.title || '')}
            onChange={(e) => setCfg('title', e.target.value)}
            className={INSPECTOR_INPUT_CLASS}
          />
        </div>
      );

    default:
      return null;
  }
};
