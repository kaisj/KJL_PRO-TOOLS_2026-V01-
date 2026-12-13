import React, { useEffect, useState } from 'react';
import {
  ACI_GRAY_INDICES,
  ACI_HEX,
  ACI_MATRIX_BOTTOM_OFFSETS,
  ACI_MATRIX_TOP_OFFSETS,
  ACI_STANDARD_INDICES,
  aciHex,
  aciToRgbTuple,
  formatCadColorLabel,
  getCadColorRgbDescription,
  isHexColor,
  parseAciIndex,
} from '../../utils/blockHighlightColors';
import { useColorManager } from './ColorManagerContext';
import RgbColorPicker from './RgbColorPicker';
import { useToast } from '../ToastContext';

export interface CadColorPreviewProps {
  value: string;
  previousValue?: string;
}

export const CadColorPreview: React.FC<CadColorPreviewProps> = ({ value, previousValue }) => {
  const rgbText = getCadColorRgbDescription(value);

  return (
    <div className="flex items-center gap-3">
      <div className="relative flex items-center">
        <span
          className="w-9 h-9 rounded-lg border border-slate-300 dark:border-slate-700 shadow-inner"
          style={{ backgroundColor: aciHex(value) }}
        />
        {previousValue && previousValue !== value && (
          <span
            className="w-4 h-4 rounded border border-slate-300 dark:border-slate-700 -ml-2 mt-4 shadow"
            style={{ backgroundColor: aciHex(previousValue) }}
            title={`Couleur précédente : ${formatCadColorLabel(previousValue)}`}
          />
        )}
      </div>
      <div>
        <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
          {formatCadColorLabel(value)}
        </div>
        {rgbText && (
          <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
            RGB : {rgbText}
          </div>
        )}
      </div>
    </div>
  );
};

export interface CadColorPaletteProps {
  value: string;
  onChange: (nextColor: string) => void;
  onQuickConfirm?: (nextColor: string) => void;
  allowByLayerByBlock?: boolean;
  allowRgb?: boolean;
  showInlinePreview?: boolean;
  previousValue?: string;
  className?: string;
}

const CadColorPalette: React.FC<CadColorPaletteProps> = ({
  value,
  onChange,
  onQuickConfirm,
  allowByLayerByBlock = true,
  allowRgb = true,
  showInlinePreview = false,
  previousValue,
  className = '',
}) => {
  const { addToast } = useToast();
  const { rgb, setRgb } = useColorManager();

  const normalizedValue = (value || (allowByLayerByBlock ? 'ByLayer' : '1')).trim();
  const selectedAci = parseAciIndex(normalizedValue);

  const [tab, setTab] = useState<'aci' | 'rgb'>(() =>
    allowRgb && isHexColor(normalizedValue) ? 'rgb' : 'aci'
  );
  const [aciInput, setAciInput] = useState<string>(() =>
    selectedAci !== null ? String(selectedAci) : ''
  );

  useEffect(() => {
    if (allowRgb && isHexColor(normalizedValue)) {
      setTab('rgb');
      setRgb(normalizedValue.toLowerCase());
      setAciInput('');
      return;
    }

    if (selectedAci !== null) {
      setTab('aci');
      setAciInput((current) =>
        parseAciIndex(current) === selectedAci ? current : String(selectedAci)
      );
      return;
    }

    setTab('aci');
    if (normalizedValue.toLowerCase() === 'bylayer' || normalizedValue.toLowerCase() === 'byblock') {
      setAciInput('');
    }
  }, [allowRgb, normalizedValue, selectedAci, setRgb]);

  const handlePickAci = (aci: number, confirmImmediately = false) => {
    const str = String(aci);
    setAciInput(str);
    onChange(str);
    if (confirmImmediately && onQuickConfirm) {
      onQuickConfirm(str);
    }
  };

  const handleAciInputChange = (raw: string) => {
    setAciInput(raw);
    const parsed = parseAciIndex(raw);
    if (parsed !== null) {
      onChange(String(parsed));
    }
  };

  const handleSwitchToRgb = () => {
    setTab('rgb');
    if (isHexColor(normalizedValue)) {
      setRgb(normalizedValue.toLowerCase());
    } else if (selectedAci !== null && ACI_HEX[selectedAci]) {
      const hex = ACI_HEX[selectedAci];
      setRgb(hex.toLowerCase());
      onChange(hex.toUpperCase());
    } else {
      onChange(rgb.toUpperCase());
    }
  };

  return (
    <div className={`space-y-4 ${className}`}>
      {/* Palette Mode Switch & Inherited Presets */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1 dark:border-slate-700 dark:bg-slate-950">
          <button
            type="button"
            onClick={() => setTab('aci')}
            className={`rounded-lg px-4 py-1.5 text-xs font-bold uppercase tracking-wide transition-colors ${
              tab === 'aci'
                ? 'bg-emerald-500 text-white shadow-sm dark:text-slate-950'
                : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
            }`}
          >
            Palette ACI
          </button>
          {allowRgb && (
            <button
              type="button"
              onClick={handleSwitchToRgb}
              className={`rounded-lg px-4 py-1.5 text-xs font-bold uppercase tracking-wide transition-colors ${
                tab === 'rgb'
                  ? 'bg-emerald-500 text-white shadow-sm dark:text-slate-950'
                  : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              Couleur RGB
            </button>
          )}
        </div>

        {allowByLayerByBlock && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                onChange('ByLayer');
                setAciInput('');
                setTab('aci');
              }}
              onDoubleClick={() => onQuickConfirm?.('ByLayer')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                normalizedValue === 'ByLayer'
                  ? 'bg-emerald-500/15 border-emerald-500 text-emerald-700 dark:text-emerald-300'
                  : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-emerald-500/50'
              }`}
            >
              DuCalque
            </button>
            <button
              type="button"
              onClick={() => {
                onChange('ByBlock');
                setAciInput('');
                setTab('aci');
              }}
              onDoubleClick={() => onQuickConfirm?.('ByBlock')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                normalizedValue === 'ByBlock'
                  ? 'bg-emerald-500/15 border-emerald-500 text-emerald-700 dark:text-emerald-300'
                  : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-emerald-500/50'
              }`}
            >
              DuBloc
            </button>
          </div>
        )}
      </div>

      {/* Palette Body */}
      {tab === 'aci' ? (
        <div className="space-y-3.5">
          {/* Official AutoCAD 24 x 10 ACI Matrix (10..249) */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100/80 dark:bg-slate-950 p-2.5 space-y-1.5">
            <div className="space-y-0.5">
              {ACI_MATRIX_TOP_OFFSETS.map((offset) => (
                <div key={`top_${offset}`} className="grid grid-cols-[repeat(24,minmax(0,1fr))] gap-0.5">
                  {Array.from({ length: 24 }, (_, col) => {
                    const aci = (col + 1) * 10 + offset;
                    const hex = ACI_HEX[aci];
                    const isSel = selectedAci === aci;
                    const [r, g, b] = aciToRgbTuple(aci);
                    return (
                      <button
                        key={aci}
                        type="button"
                        onClick={() => handlePickAci(aci)}
                        onDoubleClick={() => handlePickAci(aci, true)}
                        title={`ACI #${aci} · RGB(${r}, ${g}, ${b})`}
                        aria-label={`ACI ${aci}`}
                        className={`h-4 w-full rounded-[2px] transition-transform ${
                          isSel
                            ? 'ring-2 ring-white dark:ring-white outline outline-2 outline-slate-950 scale-125 z-10'
                            : 'hover:scale-125 hover:z-10'
                        }`}
                        style={{ backgroundColor: hex }}
                      />
                    );
                  })}
                </div>
              ))}
            </div>

            <div className="h-1" />

            <div className="space-y-0.5">
              {ACI_MATRIX_BOTTOM_OFFSETS.map((offset) => (
                <div key={`bot_${offset}`} className="grid grid-cols-[repeat(24,minmax(0,1fr))] gap-0.5">
                  {Array.from({ length: 24 }, (_, col) => {
                    const aci = (col + 1) * 10 + offset;
                    const hex = ACI_HEX[aci];
                    const isSel = selectedAci === aci;
                    const [r, g, b] = aciToRgbTuple(aci);
                    return (
                      <button
                        key={aci}
                        type="button"
                        onClick={() => handlePickAci(aci)}
                        onDoubleClick={() => handlePickAci(aci, true)}
                        title={`ACI #${aci} · RGB(${r}, ${g}, ${b})`}
                        aria-label={`ACI ${aci}`}
                        className={`h-4 w-full rounded-[2px] transition-transform ${
                          isSel
                            ? 'ring-2 ring-white dark:ring-white outline outline-2 outline-slate-950 scale-125 z-10'
                            : 'hover:scale-125 hover:z-10'
                        }`}
                        style={{ backgroundColor: hex }}
                      />
                    );
                  })}
                </div>
              ))}
            </div>
          </div>

          {/* Standard 1..9 & Grays 250..255 */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-1.5">
              {ACI_STANDARD_INDICES.map((aci) => {
                const hex = ACI_HEX[aci];
                const isSel = selectedAci === aci;
                return (
                  <button
                    key={aci}
                    type="button"
                    onClick={() => handlePickAci(aci)}
                    onDoubleClick={() => handlePickAci(aci, true)}
                    title={`Standard ACI #${aci}`}
                    aria-label={`ACI ${aci}`}
                    className={`h-6 w-6 rounded transition-transform border ${
                      isSel
                        ? 'ring-2 ring-emerald-500 scale-110 border-white'
                        : 'border-slate-300 dark:border-slate-700 hover:scale-110'
                    }`}
                    style={{ backgroundColor: hex }}
                  />
                );
              })}
            </div>

            <div className="flex items-center gap-1 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-1.5">
              {ACI_GRAY_INDICES.map((aci) => {
                const hex = ACI_HEX[aci];
                const isSel = selectedAci === aci;
                return (
                  <button
                    key={aci}
                    type="button"
                    onClick={() => handlePickAci(aci)}
                    onDoubleClick={() => handlePickAci(aci, true)}
                    title={`Gris ACI #${aci}`}
                    aria-label={`ACI ${aci}`}
                    className={`h-6 w-6 rounded transition-transform border ${
                      isSel
                        ? 'ring-2 ring-emerald-500 scale-110 border-white'
                        : 'border-slate-300 dark:border-slate-700 hover:scale-110'
                    }`}
                    style={{ backgroundColor: hex }}
                  />
                );
              })}
            </div>

            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                Index ACI :
              </span>
              <input
                type="number"
                min={1}
                max={255}
                value={aciInput}
                onChange={(e) => handleAciInputChange(e.target.value)}
                placeholder="1-255"
                className="w-20 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5 text-xs font-mono tabular-nums text-center text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-500"
              />
            </div>
          </div>
        </div>
      ) : (
        <RgbColorPicker
          color={isHexColor(normalizedValue) ? normalizedValue.toLowerCase() : rgb}
          onChange={(nextHex) => {
            setRgb(nextHex);
            onChange(nextHex.toUpperCase());
          }}
          onError={(msg) => addToast(msg, 'error')}
        />
      )}

      {showInlinePreview && (
        <div className="pt-2 border-t border-slate-200 dark:border-slate-800">
          <CadColorPreview value={normalizedValue} previousValue={previousValue} />
        </div>
      )}
    </div>
  );
};

export default CadColorPalette;
