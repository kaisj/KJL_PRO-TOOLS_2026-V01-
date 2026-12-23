import React from 'react';
import { Layers, Loader2, MapPin, RefreshCw, Trash2, Link2 } from 'lucide-react';

export interface LayerTakeoffRow {
  layer: string;
  colorIndex: number;
  visible: boolean;
  isFrozen: boolean;
  entityCount: number;
  curveCount: number;
  closedCount: number;
  hatchCount: number;
  linearLength: number;
  curveArea: number;
  hatchArea: number;
  effectiveArea: number;
  linkedLeaders: string[];
}

interface PolylineTakeoffPanelProps {
  rows: LayerTakeoffRow[];
  isLoading: boolean;
  unitScale: number;
  onUnitScaleChange: (scale: number) => void;
  precision: number;
  mleaderScale: number;
  onMleaderScaleChange: (scale: number) => void;
  mleaderLayer: string;
  onMleaderLayerChange: (layer: string) => void;
  selectedMleaderStyle: string;
  mleaderStyles: string[];
  onSelectedMleaderStyleChange: (style: string) => void;
  showLength: boolean;
  onShowLengthChange: (val: boolean) => void;
  showArea: boolean;
  onShowAreaChange: (val: boolean) => void;
  areaMode: 'auto' | 'curves' | 'hatch' | 'sum';
  onAreaModeChange: (mode: 'auto' | 'curves' | 'hatch' | 'sum') => void;
  onScanLayers: () => void;
  onPlaceMLeader: (layerName: string) => void;
  onSyncAllMLeaders: () => void;
  onDeleteAllMLeaders: () => void;
}

const PolylineTakeoffPanel: React.FC<PolylineTakeoffPanelProps> = ({
  rows,
  isLoading,
  unitScale,
  onUnitScaleChange,
  precision,
  mleaderScale,
  onMleaderScaleChange,
  mleaderLayer,
  onMleaderLayerChange,
  selectedMleaderStyle,
  mleaderStyles,
  onSelectedMleaderStyleChange,
  showLength,
  onShowLengthChange,
  showArea,
  onShowAreaChange,
  areaMode,
  onAreaModeChange,
  onScanLayers,
  onPlaceMLeader,
  onSyncAllMLeaders,
  onDeleteAllMLeaders,
}) => {
  const inputClass =
    'w-full bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-1.5 text-xs font-mono text-slate-800 dark:text-slate-200 outline-none focus:border-emerald-500 transition-all';
  const labelClass = 'text-[9px] font-bold text-slate-500 dark:text-slate-400 uppercase px-0.5 block';

  const getDisplayedArea = (row: LayerTakeoffRow) => {
    switch (areaMode) {
      case 'curves':
        return row.curveArea;
      case 'hatch':
        return row.hatchArea;
      case 'sum':
        return row.curveArea + row.hatchArea;
      default:
        return row.effectiveArea;
    }
  };

  const totalLinked = rows.reduce((sum, r) => sum + (r.linkedLeaders?.length || 0), 0);

  return (
    <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 shadow-xl space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400">
          <Layers size={18} />
          <h3 className="font-bold text-slate-800 dark:text-slate-100 uppercase text-[10px] tracking-widest">
            Métré Dynamique par Calque
          </h3>
        </div>
        {totalLinked > 0 && (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/10 border border-emerald-500/30 text-[9px] font-black text-emerald-600 dark:text-emerald-400">
            <Link2 size={10} /> {totalLinked} lié{totalLinked > 1 ? 's' : ''}
          </span>
        )}
      </div>

      {/* Unit Scale Presets */}
      <div className="space-y-1.5">
        <span className={labelClass}>Unité du dessin (conversion vers m / m²)</span>
        <div className="grid grid-cols-3 gap-1.5">
          {[
            { label: 'Mètres (×1)', val: 1.0 },
            { label: 'cm (×0.01)', val: 0.01 },
            { label: 'mm (×0.001)', val: 0.001 },
          ].map((u) => (
            <button
              key={u.val}
              type="button"
              onClick={() => onUnitScaleChange(u.val)}
              className={`py-1.5 px-2 rounded-lg text-[10px] font-bold border transition-all ${
                Math.abs(unitScale - u.val) < 1e-6
                  ? 'bg-emerald-500 text-white dark:text-slate-950 border-emerald-500'
                  : 'bg-slate-100 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
              }`}
            >
              {u.label}
            </button>
          ))}
        </div>
      </div>

      {/* MLeader Formatting Options */}
      <div className="grid grid-cols-2 gap-2.5 pt-1">
        <div className="space-y-1">
          <label className={labelClass}>Calque MLeader</label>
          <input
            value={mleaderLayer}
            onChange={(e) => onMleaderLayerChange(e.target.value)}
            className={inputClass}
          />
        </div>
        <div className="space-y-1">
          <label className={labelClass}>Échelle MLeader</label>
          <input
            type="number"
            step="0.5"
            min="0.1"
            value={mleaderScale}
            onChange={(e) => onMleaderScaleChange(Math.max(0.1, parseFloat(e.target.value) || 1))}
            className={inputClass}
          />
        </div>
        <div className="space-y-1">
          <label className={labelClass}>Style MLeader</label>
          <select
            value={selectedMleaderStyle}
            onChange={(e) => onSelectedMleaderStyleChange(e.target.value)}
            className={inputClass}
          >
            {(mleaderStyles.length > 0 ? mleaderStyles : ['Standard']).map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1">
          <label className={labelClass}>Source Surface</label>
          <select
            value={areaMode}
            onChange={(e) =>
              onAreaModeChange(e.target.value as 'auto' | 'curves' | 'hatch' | 'sum')
            }
            className={inputClass}
          >
            <option value="auto">Auto (Contours/Hach.)</option>
            <option value="curves">Contours fermés</option>
            <option value="hatch">Hachures seules</option>
            <option value="sum">Cumul Contours+Hach.</option>
          </select>
        </div>
      </div>

      <div className="flex items-center gap-4">
        <label className="flex items-center gap-1.5 cursor-pointer">
          <input
            type="checkbox"
            checked={showLength}
            onChange={(e) => onShowLengthChange(e.target.checked)}
            className="accent-emerald-500 w-3.5 h-3.5"
          />
          <span className="text-[10px] font-bold text-slate-600 dark:text-slate-300">Linéaire (ml)</span>
        </label>
        <label className="flex items-center gap-1.5 cursor-pointer">
          <input
            type="checkbox"
            checked={showArea}
            onChange={(e) => onShowAreaChange(e.target.checked)}
            className="accent-emerald-500 w-3.5 h-3.5"
          />
          <span className="text-[10px] font-bold text-slate-600 dark:text-slate-300">Surface (m²)</span>
        </label>
      </div>

      {/* Actions */}
      <div className="flex gap-2">
        <button
          type="button"
          disabled={isLoading}
          onClick={onScanLayers}
          className="flex-1 py-2.5 px-3 bg-emerald-500 hover:bg-emerald-600 disabled:opacity-50 text-white dark:text-slate-950 font-black text-[10px] uppercase tracking-wider rounded-xl transition-all flex items-center justify-center gap-1.5"
        >
          {isLoading ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />}
          Calculer Métré
        </button>
        <button
          type="button"
          disabled={isLoading || totalLinked === 0}
          onClick={onSyncAllMLeaders}
          title="Forcer la synchronisation de tous les MLeaders liés dans AutoCAD"
          className="py-2.5 px-3 bg-slate-100 dark:bg-slate-800 hover:bg-emerald-500/15 hover:text-emerald-600 dark:hover:text-emerald-400 disabled:opacity-40 text-slate-700 dark:text-slate-200 font-black text-[10px] uppercase rounded-xl border border-slate-200 dark:border-slate-700 transition-all"
        >
          Sync ({totalLinked})
        </button>
        <button
          type="button"
          disabled={isLoading || totalLinked === 0}
          onClick={onDeleteAllMLeaders}
          title="Supprimer les MLeaders de métré liés"
          className="p-2.5 bg-red-500/10 hover:bg-red-500 text-red-600 dark:text-red-400 hover:text-white disabled:opacity-30 rounded-xl border border-red-500/20 transition-all"
        >
          <Trash2 size={14} />
        </button>
      </div>

      {/* Layer List */}
      <div className="max-h-[300px] overflow-y-auto space-y-2 pr-1 custom-scrollbar">
        {rows.length === 0 ? (
          <div className="p-4 text-center rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-dashed border-slate-200 dark:border-slate-800 text-[11px] text-slate-500">
            Cliquez sur « Calculer Métré » pour analyser linéaires et surfaces par calque dans AutoCAD.
          </div>
        ) : (
          rows.map((row) => {
            const area = getDisplayedArea(row);
            const linkedCount = row.linkedLeaders?.length || 0;
            return (
              <div
                key={row.layer}
                className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 hover:border-emerald-500/40 transition-all space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="font-bold text-xs text-slate-800 dark:text-slate-100 truncate">
                        {row.layer}
                      </span>
                      {linkedCount > 0 && (
                        <span className="text-[9px] font-black px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                          ×{linkedCount} MLeader
                        </span>
                      )}
                    </div>
                    <span className="text-[10px] text-slate-400 font-mono">
                      {row.curveCount} courbe{row.curveCount > 1 ? 's' : ''} • {row.closedCount} fermée{row.closedCount > 1 ? 's' : ''} • {row.hatchCount} hach.
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={isLoading}
                    onClick={() => onPlaceMLeader(row.layer)}
                    className="shrink-0 px-2.5 py-1.5 bg-emerald-500/10 hover:bg-emerald-500 text-emerald-600 dark:text-emerald-400 hover:text-white border border-emerald-500/30 rounded-lg text-[9px] font-black uppercase tracking-wider flex items-center gap-1 transition-all"
                    title="Cliquer flèche et point d'insertion dans AutoCAD pour poser un MLeader lié"
                  >
                    <MapPin size={11} /> MLeader
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2 pt-1 border-t border-slate-200/70 dark:border-slate-800/70 text-[11px] font-mono tabular-nums">
                  <div>
                    <span className="text-[9px] uppercase text-slate-400 block font-sans font-bold">
                      Linéaire
                    </span>
                    <span className="font-black text-slate-800 dark:text-slate-100">
                      {row.linearLength.toFixed(precision)} ml
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="text-[9px] uppercase text-slate-400 block font-sans font-bold">
                      Surface
                    </span>
                    <span className="font-black text-emerald-600 dark:text-emerald-400">
                      {area.toFixed(precision)} m²
                    </span>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </section>
  );
};

export default PolylineTakeoffPanel;
