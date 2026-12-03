import React, { useEffect, useId, useState } from 'react';
import { Pipette } from 'lucide-react';

interface RgbColorPickerProps {
  color: string;
  onChange: (color: string) => void;
  onError: (message: string) => void;
  compact?: boolean;
}

interface HsvColor {
  hue: number;
  saturation: number;
  value: number;
}

type EyeDropperWindow = Window & {
  EyeDropper?: new () => { open: () => Promise<{ sRGBHex: string }> };
};

const hexToHsv = (hex: string): HsvColor => {
  const red = Number.parseInt(hex.slice(1, 3), 16) / 255;
  const green = Number.parseInt(hex.slice(3, 5), 16) / 255;
  const blue = Number.parseInt(hex.slice(5, 7), 16) / 255;
  const max = Math.max(red, green, blue);
  const min = Math.min(red, green, blue);
  const difference = max - min;

  let hue = 0;
  if (difference !== 0) {
    if (max === red) hue = 60 * (((green - blue) / difference) % 6);
    else if (max === green) hue = 60 * ((blue - red) / difference + 2);
    else hue = 60 * ((red - green) / difference + 4);
  }

  return {
    hue: (hue + 360) % 360,
    saturation: max === 0 ? 0 : (difference / max) * 100,
    value: max * 100,
  };
};

const hsvToHex = ({ hue, saturation, value }: HsvColor): string => {
  const chroma = (value / 100) * (saturation / 100);
  const hueSection = hue / 60;
  const secondary = chroma * (1 - Math.abs((hueSection % 2) - 1));
  const offset = value / 100 - chroma;
  const channels = hueSection < 1
    ? [chroma, secondary, 0]
    : hueSection < 2
      ? [secondary, chroma, 0]
      : hueSection < 3
        ? [0, chroma, secondary]
        : hueSection < 4
          ? [0, secondary, chroma]
          : hueSection < 5
            ? [secondary, 0, chroma]
            : [chroma, 0, secondary];

  return `#${channels.map((channel) => Math.round((channel + offset) * 255).toString(16).padStart(2, '0')).join('')}`;
};

const RgbColorPicker: React.FC<RgbColorPickerProps> = ({ color, onChange, onError, compact = false }) => {
  const hexInputId = useId();
  const [hsv, setHsv] = useState(() => hexToHsv(color));
  const [hexDraft, setHexDraft] = useState(color.toUpperCase());
  const [isPicking, setIsPicking] = useState(false);
  const eyeDropperSupported = typeof window !== 'undefined'
    && window.isSecureContext
    && typeof (window as EyeDropperWindow).EyeDropper === 'function';

  useEffect(() => {
    setHsv(hexToHsv(color));
    setHexDraft(color.toUpperCase());
  }, [color]);

  const updateHsv = (next: HsvColor) => {
    setHsv(next);
    onChange(hsvToHex(next));
  };

  const updateHueFromPointer = (event: React.PointerEvent<HTMLDivElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - bounds.left - bounds.width / 2;
    const y = event.clientY - bounds.top - bounds.height / 2;
    const hue = (Math.atan2(y, x) * 180 / Math.PI + 90 + 360) % 360;
    updateHsv({ ...hsv, hue });
  };

  const updateSaturationAndValueFromPointer = (event: React.PointerEvent<HTMLDivElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    const saturation = Math.min(100, Math.max(0, ((event.clientX - bounds.left) / bounds.width) * 100));
    const value = 100 - Math.min(100, Math.max(0, ((event.clientY - bounds.top) / bounds.height) * 100));
    updateHsv({ ...hsv, saturation, value });
  };

  const pickScreenColor = async () => {
    const EyeDropper = (window as EyeDropperWindow).EyeDropper;
    if (!EyeDropper) return;

    setIsPicking(true);
    try {
      const result = await new EyeDropper().open();
      onChange(result.sRGBHex.toLowerCase());
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) {
        onError(`Pipette indisponible : ${error instanceof Error ? error.message : String(error)}`);
      }
    } finally {
      setIsPicking(false);
    }
  };

  const updateHex = (value: string) => {
    const normalized = value.startsWith('#') ? value : `#${value}`;
    setHexDraft(normalized.toUpperCase());
    if (/^#[\da-f]{6}$/i.test(normalized)) onChange(normalized.toLowerCase());
  };

  const commitHexDraft = () => {
    if (!/^#[\da-f]{6}$/i.test(hexDraft)) setHexDraft(color.toUpperCase());
  };

  const hueIndicatorStyle = {
    left: `calc(50% + ${Math.sin(hsv.hue * Math.PI / 180) * 46}%)`,
    top: `calc(50% - ${Math.cos(hsv.hue * Math.PI / 180) * 46}%)`,
  };

  return (
    <div className={`flex flex-col items-center gap-5 rounded-2xl border border-slate-200 bg-slate-50 p-5 dark:border-slate-700 dark:bg-slate-950 ${compact ? '' : 'sm:flex-row'}`}>
      <div
        role="group"
        aria-label={`Anneau de teinte, ${Math.round(hsv.hue)} degrés`}
        tabIndex={0}
        onKeyDown={(event) => {
          if (event.target !== event.currentTarget) return;
          if (event.key === 'ArrowRight' || event.key === 'ArrowUp') updateHsv({ ...hsv, hue: (hsv.hue + 1) % 360 });
          if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') updateHsv({ ...hsv, hue: (hsv.hue + 359) % 360 });
        }}
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId);
          updateHueFromPointer(event);
        }}
        onPointerMove={(event) => {
          if (event.buttons === 1) updateHueFromPointer(event);
        }}
        className={`relative ${compact ? 'h-48 w-48' : 'h-56 w-56'} shrink-0 touch-none rounded-full outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-slate-950`}
        style={{ background: 'conic-gradient(#ff0000, #ffff00, #00ff00, #00ffff, #0000ff, #ff00ff, #ff0000)' }}
      >
        <div className={`absolute flex items-center justify-center rounded-full bg-slate-50 dark:bg-slate-950 ${compact ? 'inset-3' : 'inset-[15px]'}`}>
          <div
            role="slider"
            aria-label="Saturation et luminosité"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(hsv.saturation)}
            tabIndex={0}
            onKeyDown={(event) => {
              if (event.key === 'ArrowRight') updateHsv({ ...hsv, saturation: Math.min(100, hsv.saturation + 1) });
              if (event.key === 'ArrowLeft') updateHsv({ ...hsv, saturation: Math.max(0, hsv.saturation - 1) });
              if (event.key === 'ArrowUp') updateHsv({ ...hsv, value: Math.min(100, hsv.value + 1) });
              if (event.key === 'ArrowDown') updateHsv({ ...hsv, value: Math.max(0, hsv.value - 1) });
            }}
            onPointerDown={(event) => {
              event.stopPropagation();
              event.currentTarget.setPointerCapture(event.pointerId);
              updateSaturationAndValueFromPointer(event);
            }}
            onPointerMove={(event) => {
              event.stopPropagation();
              if (event.buttons === 1) updateSaturationAndValueFromPointer(event);
            }}
            className={`relative ${compact ? 'h-28 w-28' : 'h-32 w-32'} touch-none rounded-xl shadow-inner outline-none focus-visible:ring-2 focus-visible:ring-white`}
            style={{
              backgroundColor: `hsl(${hsv.hue} 100% 50%)`,
              backgroundImage: 'linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, transparent)',
            }}
          >
            <span
              className="absolute h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_1px_4px_rgba(0,0,0,0.65)]"
              style={{ left: `${hsv.saturation}%`, top: `${100 - hsv.value}%` }}
            />
          </div>
        </div>
        <span
          className="pointer-events-none absolute h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_1px_5px_rgba(0,0,0,0.7)]"
          style={{ ...hueIndicatorStyle, backgroundColor: `hsl(${hsv.hue} 100% 50%)` }}
        />
      </div>

      <div className={`w-full min-w-0 space-y-4 ${compact ? '' : 'sm:w-56'}`}>
        <div>
          <p className="text-sm font-bold text-slate-800 dark:text-slate-100">Choisir une couleur RGB</p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Teinte sur l’anneau, puis saturation et luminosité au centre.</p>
        </div>
        <div className="flex items-center gap-2">
          <span className="h-10 w-10 shrink-0 rounded-xl border border-slate-200 shadow-inner dark:border-slate-700" style={{ backgroundColor: color }} />
          <label className="sr-only" htmlFor={hexInputId}>Code couleur hexadécimal</label>
          <input
            id={hexInputId}
            type="text"
            value={hexDraft}
            maxLength={7}
            onChange={(event) => updateHex(event.target.value)}
            onBlur={commitHexDraft}
            onKeyDown={(event) => {
              if (event.key === 'Enter') event.currentTarget.blur();
            }}
            className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2.5 font-mono text-sm uppercase text-slate-900 outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
          />
          <label
            title="Ouvrir le sélecteur de couleur du navigateur"
            className="relative h-10 w-10 shrink-0 cursor-pointer overflow-hidden rounded-xl border border-slate-200 bg-white p-2 dark:border-slate-700 dark:bg-slate-900"
          >
            <span aria-hidden="true" className="block h-full w-full rounded-md" style={{ backgroundColor: color }} />
            <input
              type="color"
              value={color}
              onChange={(event) => onChange(event.target.value)}
              aria-label="Ouvrir le sélecteur de couleur du navigateur"
              className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
            />
          </label>
        </div>
        <button
          type="button"
          onClick={pickScreenColor}
          disabled={!eyeDropperSupported || isPicking}
          title={eyeDropperSupported ? 'Prélever une couleur à l’écran' : 'Pipette non prise en charge par ce navigateur ou contexte'}
          className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-bold text-slate-700 transition hover:border-emerald-500 hover:text-emerald-700 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:text-emerald-300"
        >
          <Pipette size={15} />
          {isPicking ? 'Sélectionnez une couleur à l’écran…' : 'Pipette · pick color'}
        </button>
        {!eyeDropperSupported && (
          <p className="text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
            La pipette écran nécessite un navigateur Chromium récent en contexte sécurisé.
          </p>
        )}
      </div>
    </div>
  );
};

export default RgbColorPicker;
