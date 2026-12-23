import React from 'react';
import { Shapes } from 'lucide-react';
import { CAD_ENTITY_CATEGORIES } from '../cadEntities';
import {
  INSPECTOR_INPUT_CLASS,
  type InspectorSectionProps,
} from './InspectorShared';

export const LogicAndOutputInspector: React.FC<InspectorSectionProps> = ({
  node,
  cfg,
  setCfg,
  onUpdateConfig,
  onOpenDxfExplorer,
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
            <div className="flex items-center justify-between gap-2 mb-1">
              <label className="text-[11px] text-slate-500">Type d’entité DXF</label>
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

    case 'output_cad_table': {
      const pMode = String(cfg.placementMode || 'interactive');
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
            <label className="block text-[11px] text-slate-500 mb-1">
              Positionnement dans AutoCAD
            </label>
            <select
              value={pMode}
              onChange={(e) => setCfg('placementMode', e.target.value)}
              className={INSPECTOR_INPUT_CLASS}
            >
              <option value="interactive">Cliquer manuellement dans AutoCAD</option>
              <option value="coordinates">Coordonnées fixes (X, Y, Z)</option>
              <option value="view_center">Centre de la vue active</option>
            </select>
          </div>
          {pMode === 'coordinates' && (
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">X</label>
                <input
                  type="number"
                  step="any"
                  value={typeof cfg.insertX === 'number' ? cfg.insertX : 0}
                  onChange={(e) => setCfg('insertX', Number(e.target.value))}
                  className={INSPECTOR_INPUT_CLASS}
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">Y</label>
                <input
                  type="number"
                  step="any"
                  value={typeof cfg.insertY === 'number' ? cfg.insertY : 0}
                  onChange={(e) => setCfg('insertY', Number(e.target.value))}
                  className={INSPECTOR_INPUT_CLASS}
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">Z</label>
                <input
                  type="number"
                  step="any"
                  value={typeof cfg.insertZ === 'number' ? cfg.insertZ : 0}
                  onChange={(e) => setCfg('insertZ', Number(e.target.value))}
                  className={INSPECTOR_INPUT_CLASS}
                />
              </div>
            </div>
          )}
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">Calque AutoCAD</label>
              <input
                value={String(cfg.layer || 'KJL_TABLEAUX')}
                onChange={(e) => setCfg('layer', e.target.value)}
                className={INSPECTOR_INPUT_CLASS}
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">Hauteur texte</label>
              <input
                type="number"
                min={0.1}
                max={1000}
                step={0.5}
                value={Number(cfg.textHeight) || 2.5}
                onChange={(e) => setCfg('textHeight', Math.max(0.1, Number(e.target.value) || 2.5))}
                className={INSPECTOR_INPUT_CLASS}
              />
            </div>
          </div>
          <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
            <input
              type="checkbox"
              checked={Boolean(cfg.zoomAfterInsert)}
              onChange={(e) => setCfg('zoomAfterInsert', e.target.checked)}
            />
            Zoomer sur le tableau après insertion
          </label>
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
          <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
            <input
              type="checkbox"
              checked={Boolean(cfg.includePreview)}
              onChange={(e) => setCfg('includePreview', e.target.checked)}
            />
            Colonne « Aperçu » avec miniature du bloc (métré de blocs)
          </label>
          {Boolean(cfg.includePreview) && (
            <>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">
                  En-tête colonne Aperçu
                </label>
                <input
                  value={String(cfg.headerPreview || 'Aperçu')}
                  onChange={(e) => setCfg('headerPreview', e.target.value)}
                  className={INSPECTOR_INPUT_CLASS}
                />
              </div>
              <p className="text-[10px] text-slate-400">
                Insère la définition native de chaque bloc dans la 1ʳᵉ colonne (plugin AutoCAD à jour requis). Les colonnes Nom, Quantité et Type suivent.
              </p>
            </>
          )}
        </>
      );
    }

    case 'output_export_excel':
      return (
        <>
          <div>
            <label className="block text-[11px] text-slate-500 mb-1">Profil d’export (quoi exporter)</label>
            <select
              value={String(cfg.exportProfile || 'auto')}
              onChange={(e) => {
                const v = e.target.value;
                const patch: Record<string, unknown> = { exportProfile: v };
                if (v === 'coordinates') {
                  patch.columnsPreset = cfg.columnsPreset && cfg.columnsPreset !== 'auto' ? cfg.columnsPreset : 'coordinates';
                  patch.dataSource = cfg.dataSource && cfg.dataSource !== 'auto' ? cfg.dataSource : 'auto';
                  patch.includeCoordinates = true;
                  patch.enrichCoordinates = cfg.enrichCoordinates !== false;
                  if (!cfg.filePrefix || cfg.filePrefix === 'KJL_Workflow_Export') patch.filePrefix = 'KJL_Coordonnees_Blocs';
                } else if (v === 'quantities') {
                  patch.columnsPreset = cfg.columnsPreset && cfg.columnsPreset !== 'auto' ? cfg.columnsPreset : 'quantities';
                  patch.groupBy = String(cfg.groupBy || 'blockName');
                  patch.onlyBlocks = cfg.onlyBlocks ?? true;
                  if (!cfg.filePrefix || cfg.filePrefix === 'KJL_Workflow_Export') patch.filePrefix = 'KJL_Quantitatif';
                } else if (v === 'custom') {
                  patch.columnsPreset = 'custom';
                }
                onUpdateConfig(node.id, patch);
              }}
              className={INSPECTOR_INPUT_CLASS}
            >
              <option value="auto">Auto (selon le flux)</option>
              <option value="coordinates">Coordonnées (blocs &amp; points X/Y/Z)</option>
              <option value="quantities">Quantitatif (regroupé / comptage)</option>
              <option value="custom">Personnalisé (colonnes)</option>
            </select>
          </div>

          <div>
            <label className="block text-[11px] text-slate-500 mb-1">Source des données</label>
            <select
              value={String(cfg.dataSource || 'auto')}
              onChange={(e) => setCfg('dataSource', e.target.value)}
              className={INSPECTOR_INPUT_CLASS}
            >
              <option value="auto">Auto (priorité aux résultats du flux)</option>
              <option value="entities">Entités du flux (handles/propriétés)</option>
              <option value="summaryRows">Lignes de synthèse du flux</option>
              <option value="blocks">Inventaire blocs (scan blocs)</option>
              <option value="layers">Calques / métrés</option>
              <option value="handles">Handles uniquement</option>
            </select>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">Format</label>
            <select
              value={String(cfg.format || 'xlsx')}
              onChange={(e) => setCfg('format', e.target.value)}
              className={INSPECTOR_INPUT_CLASS}
            >
                <option value="xlsx">Excel (.xlsx)</option>
                <option value="csv">CSV (.csv)</option>
            </select>
          </div>
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">Colonnes</label>
              <select
                value={String(cfg.columnsPreset || 'auto')}
                onChange={(e) => setCfg('columnsPreset', e.target.value)}
                className={INSPECTOR_INPUT_CLASS}
              >
                <option value="auto">Auto</option>
                <option value="coordinates">Coordonnées (X/Y/Z)</option>
                <option value="quantities">Quantitatif</option>
                <option value="entities">Propriétés entités</option>
                <option value="blocks">Inventaire blocs</option>
                <option value="layers">Calques</option>
                <option value="custom">Personnalisé</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-[11px] text-slate-500 mb-1">Préfixe du fichier</label>
            <input
              value={String(cfg.filePrefix || 'KJL_Workflow_Export')}
              onChange={(e) => setCfg('filePrefix', e.target.value)}
              className={`${INSPECTOR_INPUT_CLASS} font-mono`}
            />
          </div>

          <div>
            <label className="block text-[11px] text-slate-500 mb-1">Regrouper / Quantifier par (optionnel)</label>
            <select
              value={String(cfg.groupBy || '')}
              onChange={(e) => setCfg('groupBy', e.target.value)}
              className={INSPECTOR_INPUT_CLASS}
            >
              <option value="">Aucun (liste détaillée)</option>
              <option value="blockName">Nom de bloc</option>
              <option value="layer">Calque</option>
              <option value="entityType">Type d’entité</option>
              <option value="name">Nom (générique)</option>
            </select>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={cfg.includeCoordinates !== false}
                onChange={(e) => setCfg('includeCoordinates', e.target.checked)}
              />
              Inclure X/Y/Z
            </label>
            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={cfg.enrichCoordinates !== false}
                onChange={(e) => setCfg('enrichCoordinates', e.target.checked)}
              />
              Enrichir coords (CAD)
            </label>
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(cfg.onlyBlocks)}
              onChange={(e) => setCfg('onlyBlocks', e.target.checked)}
            />
            Limiter aux blocs (points de base)
          </label>

          {String(cfg.columnsPreset || 'auto') === 'custom' && (
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">Colonnes personnalisées (CSV)</label>
              <input
                value={String(cfg.customColumns || '')}
                onChange={(e) => setCfg('customColumns', e.target.value)}
                placeholder="Ex: Handle,Bloc,Calque,X,Y,Z,Quantite"
                className={`${INSPECTOR_INPUT_CLASS} font-mono`}
              />
              <p className="mt-1 text-[10px] text-slate-400">
                Astuce : utilise des noms simples (Handle, Bloc, Calque, X, Y, Z, Quantite...) ou les clés brutes du flux.
              </p>
            </div>
          )}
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
