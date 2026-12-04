import React from 'react';
import { Compass, Layers, Loader2, Play, Sparkles } from 'lucide-react';
import { CalepinageConfig } from '../../utils/polylineGeometry';
import BlockNameSelector, { SelectableBlockItem } from './BlockNameSelector';

interface PolylineCalepinagePanelProps {
  config: CalepinageConfig;
  onChange: (next: CalepinageConfig) => void;
  showPreviewOnCanvas: boolean;
  onTogglePreview: (val: boolean) => void;
  previewCount: number;
  totalLength: number;
  precision: number;
  blockName: string;
  onBlockNameChange: (name: string) => void;
  scannedBlocks: SelectableBlockItem[];
  onRefreshBlocks: () => void;
  isRefreshingBlocks?: boolean;
  blockScale: number;
  onBlockScaleChange: (scale: number) => void;
  layerName: string;
  onLayerNameChange: (layer: string) => void;
  attrTag: string;
  onAttrTagChange: (tag: string) => void;
  autoCreateBlock: boolean;
  onAutoCreateBlockChange: (val: boolean) => void;
  onDistribute: () => void;
  isBusy: boolean;
  hasGeometry: boolean;
}

const PolylineCalepinagePanel: React.FC<PolylineCalepinagePanelProps> = ({
  config,
  onChange,
  showPreviewOnCanvas,
  onTogglePreview,
  previewCount,
  totalLength,
  precision,
  blockName,
  onBlockNameChange,
  scannedBlocks,
  onRefreshBlocks,
  isRefreshingBlocks = false,
  blockScale,
  onBlockScaleChange,
  layerName,
  onLayerNameChange,
  attrTag,
  onAttrTagChange,
  autoCreateBlock,
  onAutoCreateBlockChange,
  onDistribute,
  isBusy,
  hasGeometry,
}) => {
  const inputClass =
    'w-full bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs font-mono text-slate-800 dark:text-slate-200 outline-none focus:border-emerald-500 transition-all';
  const labelClass = 'text-[9px] font-bold text-slate-500 dark:text-slate-400 uppercase px-0.5 block';

  const setField = <K extends keyof CalepinageConfig>(key: K, value: CalepinageConfig[K]) => {
    onChange({ ...config, [key]: value });
  };

  return (
    <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 shadow-xl space-y-5">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400">
          <Compass size={18} />
          <h3 className="font-bold text-slate-800 dark:text-slate-100 uppercase text-[10px] tracking-widest">
            Calepinage sur Polyligne
          </h3>
        </div>
        <label className="flex items-center gap-1.5 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={showPreviewOnCanvas}
            onChange={(e) => onTogglePreview(e.target.checked)}
            className="accent-emerald-500 w-3.5 h-3.5"
          />
          <span className="text-[9px] font-black uppercase text-slate-500 dark:text-slate-400">
            Aperçu Canvas
          </span>
        </label>
      </div>

      {/* Mode Selection */}
      <div className="space-y-1.5">
        <span className={labelClass}>Mode de répartition</span>
        <div className="grid grid-cols-3 gap-1.5 bg-slate-100 dark:bg-slate-950 p-1 rounded-xl border border-slate-200 dark:border-slate-800">
          {[
            { id: 'fixed_step', label: 'Pas fixe' },
            { id: 'equal_division', label: 'Division =' },
            { id: 'segment_midpoints', label: 'Milieux' },
          ].map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setField('mode', m.id as CalepinageConfig['mode'])}
              className={`py-2 px-2 rounded-lg text-[10px] font-black uppercase tracking-wider transition-all ${
                config.mode === m.id
                  ? 'bg-emerald-500 text-white dark:text-slate-950 shadow-sm'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>

      {/* Mode-specific controls */}
      {config.mode === 'fixed_step' && (
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1 col-span-2">
            <label className={labelClass}>Pas curviligne (unités DWG)</label>
            <input
              type="number"
              min="0.01"
              step="0.5"
              value={config.step}
              onChange={(e) => setField('step', Math.max(0.01, parseFloat(e.target.value) || 0.01))}
              className={inputClass}
            />
          </div>
          <div className="space-y-1">
            <label className={labelClass}>Décalage départ</label>
            <input
              type="number"
              min="0"
              step="0.5"
              value={config.startOffset}
              onChange={(e) => setField('startOffset', Math.max(0, parseFloat(e.target.value) || 0))}
              className={inputClass}
            />
          </div>
          <div className="space-y-1">
            <label className={labelClass}>Marge de fin</label>
            <input
              type="number"
              min="0"
              step="0.5"
              value={config.endMargin}
              onChange={(e) => setField('endMargin', Math.max(0, parseFloat(e.target.value) || 0))}
              className={inputClass}
            />
          </div>
          <label className="flex items-center gap-2 cursor-pointer pt-1">
            <input
              type="checkbox"
              checked={config.includeStart}
              onChange={(e) => setField('includeStart', e.target.checked)}
              className="accent-emerald-500 w-3.5 h-3.5"
            />
            <span className="text-[10px] font-bold text-slate-600 dark:text-slate-300">Origine</span>
          </label>
          <label className="flex items-center gap-2 cursor-pointer pt-1">
            <input
              type="checkbox"
              checked={config.includeEnd}
              onChange={(e) => setField('includeEnd', e.target.checked)}
              className="accent-emerald-500 w-3.5 h-3.5"
            />
            <span className="text-[10px] font-bold text-slate-600 dark:text-slate-300">Extrémité</span>
          </label>
        </div>
      )}

      {config.mode === 'equal_division' && (
        <div className="grid grid-cols-2 gap-3 items-end">
          <div className="space-y-1">
            <label className={labelClass}>Nombre de blocs</label>
            <input
              type="number"
              min="1"
              max="500"
              step="1"
              value={config.count}
              onChange={(e) =>
                setField('count', Math.max(1, Math.min(500, parseInt(e.target.value, 10) || 1)))
              }
              className={inputClass}
            />
          </div>
          <label className="flex items-center gap-2 cursor-pointer pb-2">
            <input
              type="checkbox"
              checked={config.includeStart && config.includeEnd}
              onChange={(e) =>
                onChange({
                  ...config,
                  includeStart: e.target.checked,
                  includeEnd: e.target.checked,
                })
              }
              className="accent-emerald-500 w-3.5 h-3.5"
            />
            <span className="text-[10px] font-bold text-slate-600 dark:text-slate-300">
              Aux extrémités
            </span>
          </label>
        </div>
      )}

      {config.mode === 'segment_midpoints' && (
        <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-400">
          Pose un bloc exactement au milieu curviligne de chaque segment (droite ou arc).
        </div>
      )}

      {/* Orientation & Lateral Offset */}
      <div className="border-t border-slate-100 dark:border-slate-800 pt-4 space-y-3">
        <div className="flex items-center justify-between">
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={config.alignTangent}
              onChange={(e) => setField('alignTangent', e.target.checked)}
              className="accent-emerald-500 w-4 h-4"
            />
            <span className="text-[10px] font-black uppercase text-slate-700 dark:text-slate-200">
              Orientation tangente auto
            </span>
          </label>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1">
            <label className={labelClass}>Angle sup. (°)</label>
            <input
              type="number"
              step="15"
              value={config.angleOffsetDeg}
              onChange={(e) => setField('angleOffsetDeg', parseFloat(e.target.value) || 0)}
              className={inputClass}
            />
          </div>
          <div className="space-y-1">
            <label className={labelClass}>Décalage latéral</label>
            <input
              type="number"
              step="0.25"
              value={config.lateralOffset}
              onChange={(e) => setField('lateralOffset', parseFloat(e.target.value) || 0)}
              className={inputClass}
              title="Positif = gauche du tracé, Négatif = droite du tracé"
            />
          </div>
        </div>

        <div className="flex gap-1.5">
          {[0, 90, -90, 180].map((deg) => (
            <button
              key={deg}
              type="button"
              onClick={() => setField('angleOffsetDeg', deg)}
              className={`flex-1 py-1 rounded-lg text-[9px] font-mono font-bold border transition-all ${
                config.angleOffsetDeg === deg
                  ? 'bg-emerald-500/15 border-emerald-500 text-emerald-600 dark:text-emerald-400'
                  : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-500'
              }`}
            >
              {deg > 0 ? `+${deg}°` : `${deg}°`}
            </button>
          ))}
        </div>
      </div>

      {/* Block & Numbering */}
      <div className="border-t border-slate-100 dark:border-slate-800 pt-4 space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1 col-span-2">
            <label className={labelClass}>Bloc AutoCAD</label>
            <BlockNameSelector
              value={blockName}
              onChange={onBlockNameChange}
              blocks={scannedBlocks}
              onRefresh={onRefreshBlocks}
              isRefreshing={isRefreshingBlocks}
              placeholder="Nom du bloc..."
              refreshTitle="Rafraîchir la liste des blocs (Block Counter)"
              inputClassName={inputClass}
            />
          </div>

          <div className="space-y-1">
            <label className={labelClass}>Échelle</label>
            <input
              type="number"
              step="0.1"
              min="0.01"
              value={blockScale}
              onChange={(e) => onBlockScaleChange(Math.max(0.01, parseFloat(e.target.value) || 1))}
              className={inputClass}
            />
          </div>
          <div className="space-y-1">
            <label className={labelClass}>Calque cible</label>
            <div className="relative">
              <input
                value={layerName}
                onChange={(e) => onLayerNameChange(e.target.value)}
                className={inputClass}
              />
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between pt-1">
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={config.autoNumber}
              onChange={(e) => setField('autoNumber', e.target.checked)}
              className="accent-emerald-500 w-3.5 h-3.5"
            />
            <span className="text-[10px] font-bold text-slate-600 dark:text-slate-300">
              Incrémenter attribut
            </span>
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={autoCreateBlock}
              onChange={(e) => onAutoCreateBlockChange(e.target.checked)}
              className="accent-emerald-500 w-3.5 h-3.5"
            />
            <span className="text-[10px] font-bold text-slate-600 dark:text-slate-300">
              Créer si absent
            </span>
          </label>
        </div>

        {config.autoNumber && (
          <div className="grid grid-cols-3 gap-2">
            <div className="space-y-1">
              <label className={labelClass}>Tag</label>
              <input
                value={attrTag}
                onChange={(e) => onAttrTagChange(e.target.value)}
                className={inputClass}
              />
            </div>
            <div className="space-y-1">
              <label className={labelClass}>Préfixe</label>
              <input
                value={config.numberPrefix}
                onChange={(e) => setField('numberPrefix', e.target.value)}
                placeholder="B-"
                className={inputClass}
              />
            </div>
            <div className="space-y-1">
              <label className={labelClass}>Départ</label>
              <input
                type="number"
                min="0"
                value={config.startNumber}
                onChange={(e) => setField('startNumber', Math.max(0, parseInt(e.target.value, 10) || 1))}
                className={inputClass}
              />
            </div>
          </div>
        )}
      </div>

      {/* Live Preview Summary & CTA */}
      <div className="p-3 rounded-2xl bg-emerald-500/5 border border-emerald-500/20 flex items-center justify-between text-xs">
        <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400">
          <Sparkles size={14} />
          <span className="font-bold">Points calculés</span>
        </div>
        <span className="font-mono font-black text-slate-900 dark:text-slate-100 tabular-nums">
          {previewCount} blocs / {totalLength.toFixed(precision)}
        </span>
      </div>

      <button
        type="button"
        disabled={isBusy || !hasGeometry || previewCount === 0}
        onClick={onDistribute}
        className="w-full py-3.5 bg-emerald-500 hover:bg-emerald-600 disabled:opacity-40 text-white dark:text-slate-950 font-black text-[11px] uppercase tracking-widest rounded-xl transition-all shadow-lg flex items-center justify-center gap-2"
      >
        {isBusy ? <Loader2 size={15} className="animate-spin" /> : <Play size={15} />}
        Insérer Calepinage dans AutoCAD
      </button>
    </section>
  );
};

export default PolylineCalepinagePanel;
