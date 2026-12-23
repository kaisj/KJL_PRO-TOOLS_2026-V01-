import { getErrorMessage } from '../../utils/errors';
import React, { useState } from 'react';
import { CheckCircle2, Crosshair, LocateFixed, MapPin, Navigation, ZoomIn, X, Loader2 } from 'lucide-react';
import { CADService } from '../../bridge';

export type CadTablePlacementMode = 'interactive' | 'coordinates' | 'view_center';

export interface CadTableCoordinatesInput {
  x: string;
  y: string;
  z: string;
}

export interface CadTableInsertionReceipt {
  handle?: string;
  rowCount?: number;
  layer?: string;
  space?: string;
  title?: string;
  placementMode?: string;
  insertionPoint?: { x: number; y: number; z: number };
  insertedAt?: string;
}

export function parseCadCoordinatesInput(
  coords: CadTableCoordinatesInput
): { valid: boolean; point?: { x: number; y: number; z: number }; error?: string } {
  const x = Number(String(coords.x).replace(',', '.').trim());
  const y = Number(String(coords.y).replace(',', '.').trim());
  const zRaw = String(coords.z ?? '').replace(',', '.').trim();
  const z = zRaw === '' ? 0 : Number(zRaw);

  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
    return {
      valid: false,
      error: 'Veuillez saisir des coordonnées numériques valides (X et Y obligatoires).',
    };
  }
  return { valid: true, point: { x, y, z } };
}

export function formatReceiptCoords(pt?: { x: number; y: number; z: number }): string {
  if (!pt || !Number.isFinite(pt.x) || !Number.isFinite(pt.y)) return '—';
  const fmt = (v: number) => Number(v).toFixed(2);
  return `X=${fmt(pt.x)}  Y=${fmt(pt.y)}  Z=${fmt(Number.isFinite(pt.z) ? pt.z : 0)}`;
}

interface PlacementSelectorProps {
  mode: CadTablePlacementMode;
  onModeChange: (mode: CadTablePlacementMode) => void;
  coords: CadTableCoordinatesInput;
  onCoordsChange: (coords: CadTableCoordinatesInput) => void;
  zoomAfterInsert: boolean;
  onZoomAfterInsertChange: (zoom: boolean) => void;
  compact?: boolean;
}

export const CadTablePlacementSelector: React.FC<PlacementSelectorProps> = ({
  mode,
  onModeChange,
  coords,
  onCoordsChange,
  zoomAfterInsert,
  onZoomAfterInsertChange,
  compact = false,
}) => {
  const modes: Array<{
    id: CadTablePlacementMode;
    label: string;
    hint: string;
    icon: React.ReactNode;
  }> = [
    {
      id: 'interactive',
      label: 'Cliquer AutoCAD',
      hint: 'AutoCAD passe au premier plan et vous cliquez le point exact.',
      icon: <Crosshair size={13} />,
    },
    {
      id: 'coordinates',
      label: 'Coordonnées X/Y',
      hint: 'Insérer directement aux coordonnées X, Y, Z ci-dessous.',
      icon: <MapPin size={13} />,
    },
    {
      id: 'view_center',
      label: 'Centre vue',
      hint: 'Placer automatiquement au centre de la vue active.',
      icon: <LocateFixed size={13} />,
    },
  ];

  const activeHint = modes.find((m) => m.id === mode)?.hint;

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[9px] font-black uppercase tracking-widest text-slate-500 dark:text-slate-400">
          Position d&apos;insertion dans AutoCAD
        </span>
        <label className="inline-flex items-center gap-1.5 cursor-pointer text-[10px] font-bold text-slate-600 dark:text-slate-300">
          <input
            type="checkbox"
            checked={zoomAfterInsert}
            onChange={(e) => onZoomAfterInsertChange(e.target.checked)}
            className="accent-emerald-500 w-3.5 h-3.5"
          />
          Zoomer après insertion
        </label>
      </div>

      <div className="grid grid-cols-3 gap-1.5">
        {modes.map((m) => {
          const active = mode === m.id;
          return (
            <button
              key={m.id}
              type="button"
              onClick={() => onModeChange(m.id)}
              className={`${
                compact ? 'py-2 px-2' : 'py-2.5 px-2.5'
              } rounded-xl border text-[10px] font-black uppercase tracking-wide flex items-center justify-center gap-1.5 transition-all ${
                active
                  ? 'bg-emerald-500/15 border-emerald-500 text-emerald-700 dark:text-emerald-300 shadow-sm'
                  : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 hover:border-emerald-500/40'
              }`}
            >
              {m.icon}
              <span className="truncate">{m.label}</span>
            </button>
          );
        })}
      </div>

      {activeHint && (
        <p className="text-[10px] text-slate-500 dark:text-slate-400">{activeHint}</p>
      )}

      {mode === 'coordinates' && (
        <div className="grid grid-cols-3 gap-2 pt-0.5">
          {(['x', 'y', 'z'] as const).map((axis) => (
            <div key={axis} className="space-y-1">
              <label className="block text-[9px] font-black uppercase text-slate-500 px-1">
                {axis.toUpperCase()} {axis === 'z' ? '(opt.)' : ''}
              </label>
              <input
                type="number"
                step="any"
                value={coords[axis]}
                onChange={(e) =>
                  onCoordsChange({
                    ...coords,
                    [axis]: e.target.value,
                  })
                }
                placeholder="0.00"
                className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-2.5 py-1.5 text-xs font-mono font-bold text-slate-800 dark:text-slate-200 outline-none focus:ring-1 focus:ring-emerald-500/50"
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

interface ReceiptBannerProps {
  receipt: CadTableInsertionReceipt | null;
  onDismiss: () => void;
  onZoomError?: (msg: string) => void;
}

export const CadTableReceiptBanner: React.FC<ReceiptBannerProps> = ({
  receipt,
  onDismiss,
  onZoomError,
}) => {
  const [isZooming, setIsZooming] = useState(false);

  if (!receipt) return null;

  const handleZoom = async () => {
    if (!receipt.handle || isZooming) return;
    setIsZooming(true);
    try {
      const res = await CADService.zoomEntity({
        handle: receipt.handle,
        bringToFront: true,
        layoutName: receipt.space && receipt.space !== 'Model' ? receipt.space : undefined,
      });
      if (!res?.success) {
        onZoomError?.(res?.error || 'Impossible de zoomer sur le tableau.');
      }
    } catch (e) {
      onZoomError?.(getErrorMessage(e));
    } finally {
      setIsZooming(false);
    }
  };

  return (
    <div className="rounded-2xl border border-emerald-500/40 bg-emerald-500/10 p-3.5 text-xs space-y-2 animate-in fade-in duration-200">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-300 font-black uppercase text-[10px] tracking-wider">
          <CheckCircle2 size={15} className="shrink-0" />
          <span>Tableau confirmé dans AutoCAD</span>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Fermer la confirmation"
          className="rounded-lg p-0.5 text-emerald-700/70 dark:text-emerald-300/70 hover:bg-emerald-500/20"
        >
          <X size={14} />
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1 text-[11px] text-slate-700 dark:text-slate-200">
        {receipt.handle && (
          <div className="font-mono">
            <span className="text-slate-500 dark:text-slate-400">Handle :</span>{' '}
            <span className="font-bold">#{receipt.handle}</span>
          </div>
        )}
        {receipt.layer && (
          <div>
            <span className="text-slate-500 dark:text-slate-400">Calque :</span>{' '}
            <span className="font-bold">{receipt.layer}</span>
          </div>
        )}
        {receipt.space && (
          <div>
            <span className="text-slate-500 dark:text-slate-400">Espace :</span>{' '}
            <span className="font-bold">{receipt.space}</span>
          </div>
        )}
        {typeof receipt.rowCount === 'number' && (
          <div>
            <span className="text-slate-500 dark:text-slate-400">Lignes :</span>{' '}
            <span className="font-bold">{receipt.rowCount}</span>
          </div>
        )}
        {receipt.insertionPoint && (
          <div className="sm:col-span-2 font-mono flex items-center gap-1.5">
            <Navigation size={11} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>{formatReceiptCoords(receipt.insertionPoint)}</span>
          </div>
        )}
      </div>

      {receipt.handle && (
        <div className="pt-1 flex justify-end">
          <button
            type="button"
            onClick={handleZoom}
            disabled={isZooming}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-[10px] uppercase tracking-wider transition-all disabled:opacity-50"
          >
            {isZooming ? <Loader2 size={12} className="animate-spin" /> : <ZoomIn size={12} />}
            Centrer / Zoomer dans AutoCAD
          </button>
        </div>
      )}
    </div>
  );
};
