import React from 'react';
import CadColorControl from '../../../shared/CadColorControl';
import BlockNameSelector from '../../BlockNameSelector';
import LayerComboSelector from '../../LayerComboSelector';
import {
  INSPECTOR_INPUT_CLASS,
  VALID_AUTOCAD_LINEWEIGHTS,
  type InspectorSectionProps,
} from './InspectorShared';

export const ActionCadInspector: React.FC<InspectorSectionProps> = ({
  node,
  cfg,
  setCfg,
  drawingLayers,
  drawingBlocks,
  linetypes,
  isRefreshingContext,
  onRefreshLayers,
  onRefreshBlocks,
}) => {
  switch (node.type) {
    case 'action_create_layer':
      return (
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
              className={INSPECTOR_INPUT_CLASS}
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
              className={INSPECTOR_INPUT_CLASS}
            >
              {VALID_AUTOCAD_LINEWEIGHTS.filter((w) => w.value !== '').map((w) => (
                <option key={w.value} value={w.value}>
                  {w.label}
                </option>
              ))}
            </select>
          </div>
        </>
      );

    case 'action_batch_modify':
      return (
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
              className={INSPECTOR_INPUT_CLASS}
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
              className={INSPECTOR_INPUT_CLASS}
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
              className={`${INSPECTOR_INPUT_CLASS} font-mono tabular-nums`}
            />
          </div>
        </>
      );

    case 'action_colorize_blocks':
      return (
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
              className={`${INSPECTOR_INPUT_CLASS} font-mono`}
            />
          </div>
        </>
      );

    case 'action_highlight_blocks':
      return (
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
              className={`${INSPECTOR_INPUT_CLASS} font-mono`}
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
                className={`${INSPECTOR_INPUT_CLASS} font-mono tabular-nums`}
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
                className={`${INSPECTOR_INPUT_CLASS} font-mono tabular-nums`}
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
      );

    case 'action_drawing_cleanup':
      return (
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
              className={`${INSPECTOR_INPUT_CLASS} font-mono tabular-nums`}
            />
          </div>
        </div>
      );

    case 'action_purge_blocks':
      return (
        <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
          <input
            type="checkbox"
            checked={Boolean(cfg.previewOnly)}
            onChange={(e) => setCfg('previewOnly', e.target.checked)}
            className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
          />
          Mode aperçu uniquement (ne supprime aucun bloc)
        </label>
      );

    case 'action_replace_blocks':
      return (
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
              className={INSPECTOR_INPUT_CLASS}
            />
          </div>
          <div>
            <label className="block text-[11px] text-slate-500 mb-1">
              Bloc cible de remplacement
            </label>
            <BlockNameSelector
              placeholder="Nom exact du bloc cible"
              value={String(cfg.targetBlockName || '')}
              onChange={(name) => setCfg('targetBlockName', name)}
              blocks={drawingBlocks}
              onRefresh={onRefreshBlocks}
              isRefreshing={isRefreshingContext}
              inputClassName={INSPECTOR_INPUT_CLASS}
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
      );

    case 'action_transform_handles': {
      const mode = String(cfg.transformMode || 'copy');
      return (
        <>
          <div>
            <label className="block text-[11px] text-slate-500 mb-1">Action</label>
            <select
              value={mode}
              onChange={(e) => setCfg('transformMode', e.target.value)}
              className={INSPECTOR_INPUT_CLASS}
            >
              <option value="copy">Copier (dupliquer)</option>
              <option value="move">Déplacer</option>
              <option value="mirror">Miroir</option>
              <option value="erase">Effacer</option>
            </select>
            <p className="mt-1 text-[10px] text-slate-400">
              Action paramétrique (sans prompts AutoCAD) appliquée aux handles du flux.
            </p>
          </div>

          {(mode === 'move' || mode === 'copy') && (
            <>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">DX</label>
                  <input
                    type="number"
                    value={Number(cfg.dx ?? 0)}
                    onChange={(e) => setCfg('dx', Number(e.target.value))}
                    className={INSPECTOR_INPUT_CLASS}
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">DY</label>
                  <input
                    type="number"
                    value={Number(cfg.dy ?? 0)}
                    onChange={(e) => setCfg('dy', Number(e.target.value))}
                    className={INSPECTOR_INPUT_CLASS}
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">DZ</label>
                  <input
                    type="number"
                    value={Number(cfg.dz ?? 0)}
                    onChange={(e) => setCfg('dz', Number(e.target.value))}
                    className={INSPECTOR_INPUT_CLASS}
                  />
                </div>
              </div>

              {mode === 'copy' && (
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">Nombre de copies</label>
                  <input
                    type="number"
                    min={1}
                    max={200}
                    value={Number(cfg.copyCount ?? 1)}
                    onChange={(e) => setCfg('copyCount', Math.max(1, Number(e.target.value) || 1))}
                    className={INSPECTOR_INPUT_CLASS}
                  />
                  <p className="mt-1 text-[10px] text-slate-400">
                    Chaque copie est décalée de DX/DY/DZ (x1, x2, ...).
                  </p>
                </div>
              )}
            </>
          )}

          {mode === 'mirror' && (
            <>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">Axe P1 X</label>
                  <input
                    type="number"
                    value={Number(cfg.axisP1X ?? 0)}
                    onChange={(e) => setCfg('axisP1X', Number(e.target.value))}
                    className={INSPECTOR_INPUT_CLASS}
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">Axe P1 Y</label>
                  <input
                    type="number"
                    value={Number(cfg.axisP1Y ?? 0)}
                    onChange={(e) => setCfg('axisP1Y', Number(e.target.value))}
                    className={INSPECTOR_INPUT_CLASS}
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">Axe P2 X</label>
                  <input
                    type="number"
                    value={Number(cfg.axisP2X ?? 0)}
                    onChange={(e) => setCfg('axisP2X', Number(e.target.value))}
                    className={INSPECTOR_INPUT_CLASS}
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">Axe P2 Y</label>
                  <input
                    type="number"
                    value={Number(cfg.axisP2Y ?? 1000)}
                    onChange={(e) => setCfg('axisP2Y', Number(e.target.value))}
                    className={INSPECTOR_INPUT_CLASS}
                  />
                </div>
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(cfg.eraseSource)}
                  onChange={(e) => setCfg('eraseSource', e.target.checked)}
                />
                Supprimer la source (équivalent &quot;Oui&quot; à &quot;Effacer objets source ?&quot;)
              </label>
            </>
          )}

          {mode === 'erase' && (
            <div className="p-2 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-[11px] text-amber-700 dark:text-amber-300">
              Cette action supprimera les entités du flux. Utilisez une validation manuelle avant si nécessaire.
            </div>
          )}
        </>
      );
    }

    default:
      return null;
  }
};
