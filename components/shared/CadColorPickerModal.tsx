import React, { useEffect, useState } from 'react';
import { Check, Palette, X } from 'lucide-react';
import {
  ACI_HEX,
  aciHex,
  aciToRgbTuple,
  formatCadColorLabel,
} from '../../utils/blockHighlightColors';
import { useColorManager } from './ColorManagerContext';
import RgbColorPicker from './RgbColorPicker';
import { useToast } from '../ToastContext';

export interface CadColorPickerModalProps {
  isOpen: boolean;
  value: string;
  title?: string;
  allowByLayerByBlock?: boolean;
  allowRgb?: boolean;
  onSelect: (nextColor: string) => void;
  onClose: () => void;
}

const TOP_OFFSETS = [8, 6, 4, 2, 0];
const BOTTOM_OFFSETS = [1, 3, 5, 7, 9];
const STANDARD_ACIS = [1, 2, 3, 4, 5, 6, 7, 8, 9];
const GRAY_ACIS = [250, 251, 252, 253, 254, 255];

const CadColorPickerModal: React.FC<CadColorPickerModalProps> = ({
  isOpen,
  value,
  title = 'Sélectionner une couleur AutoCAD',
  allowByLayerByBlock = true,
  allowRgb = true,
  onSelect,
  onClose,
}) => {
  const { addToast } = useToast();
  const { rgb, setRgb } = useColorManager();

  const [tab, setTab] = useState<'aci' | 'rgb'>('aci');
  const [draft, setDraft] = useState<string>(value || 'ByLayer');
  const [aciInput, setAciInput] = useState<string>('7');

  useEffect(() => {
    if (!isOpen) return;
    const initial = (value || 'ByLayer').trim();
    setDraft(initial);
    if (allowRgb && /^#[0-9a-f]{6}$/i.test(initial)) {
      setTab('rgb');
      setRgb(initial.toLowerCase());
      setAciInput('');
    } else {
      setTab('aci');
      const num = Number.parseInt(initial, 10);
      setAciInput(!Number.isNaN(num) && num >= 1 && num <= 255 ? String(num) : '');
    }
  }, [isOpen, value, setRgb]);

  useEffect(() => {
    if (!isOpen) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const parsedAci = Number.parseInt(draft, 10);
  const selectedAci =
    !Number.isNaN(parsedAci) && parsedAci >= 1 && parsedAci <= 255 && /^\d+$/.test(draft.trim())
      ? parsedAci
      : null;

  const selectedRgbText = (() => {
    if (draft === 'ByLayer') return 'Héritée du calque';
    if (draft === 'ByBlock') return 'Héritée du bloc';
    if (selectedAci !== null) {
      const [r, g, b] = aciToRgbTuple(selectedAci);
      return `${r}, ${g}, ${b}`;
    }
    if (/^#[0-9a-f]{6}$/i.test(draft)) {
      const r = Number.parseInt(draft.slice(1, 3), 16);
      const g = Number.parseInt(draft.slice(3, 5), 16);
      const b = Number.parseInt(draft.slice(5, 7), 16);
      return `${r}, ${g}, ${b}`;
    }
    return '';
  })();

  const handlePickAci = (aci: number, confirmImmediately = false) => {
    const str = String(aci);
    setDraft(str);
    setAciInput(str);
    if (confirmImmediately) {
      onSelect(str);
      onClose();
    }
  };

  const handleAciInputChange = (raw: string) => {
    setAciInput(raw);
    const trimmed = raw.trim();
    if (!trimmed) return;
    const num = Number.parseInt(trimmed, 10);
    if (!Number.isNaN(num) && num >= 1 && num <= 255) {
      setDraft(String(num));
    }
  };

  const handleConfirm = () => {
    onSelect(draft);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-emerald-500/10 text-emerald-500 flex items-center justify-center">
              <Palette size={17} />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">{title}</h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Index des couleurs AutoCAD (ACI 1–255) ou Couleur vraie RGB
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer la palette"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors"
          >
            <X size={16} />
          </button>
        </div>

        {/* Palette Mode Switch */}
        <div className="px-5 pt-4 flex flex-wrap items-center justify-between gap-3">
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
                onClick={() => {
                  setTab('rgb');
                  if (/^#[0-9a-f]{6}$/i.test(draft)) {
                    setRgb(draft.toLowerCase());
                  } else if (selectedAci !== null) {
                    const hex = ACI_HEX[selectedAci];
                    if (hex) {
                      setRgb(hex.toLowerCase());
                      setDraft(hex.toUpperCase());
                    }
                  } else {
                    setDraft(rgb.toUpperCase());
                  }
                }}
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
                  setDraft('ByLayer');
                  setAciInput('');
                  setTab('aci');
                }}
                onDoubleClick={() => {
                  onSelect('ByLayer');
                  onClose();
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                  draft === 'ByLayer'
                    ? 'bg-emerald-500/15 border-emerald-500 text-emerald-700 dark:text-emerald-300'
                    : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-emerald-500/50'
                }`}
              >
                DuCalque
              </button>
              <button
                type="button"
                onClick={() => {
                  setDraft('ByBlock');
                  setAciInput('');
                  setTab('aci');
                }}
                onDoubleClick={() => {
                  onSelect('ByBlock');
                  onClose();
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                  draft === 'ByBlock'
                    ? 'bg-emerald-500/15 border-emerald-500 text-emerald-700 dark:text-emerald-300'
                    : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-emerald-500/50'
                }`}
              >
                DuBloc
              </button>
            </div>
          )}
        </div>

        {/* Body */}
        <div className="p-5 space-y-4">
          {tab === 'aci' ? (
            <div className="space-y-3.5">
              {/* Official AutoCAD 24 x 10 ACI Matrix (10..249) */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100/80 dark:bg-slate-950 p-2.5 space-y-1.5">
                <div className="space-y-0.5">
                  {TOP_OFFSETS.map((offset) => (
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
                  {BOTTOM_OFFSETS.map((offset) => (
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
                  {STANDARD_ACIS.map((aci) => {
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
                  {GRAY_ACIS.map((aci) => {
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
              color={/^#[0-9a-f]{6}$/i.test(draft) ? draft.toLowerCase() : rgb}
              onChange={(nextHex) => {
                setRgb(nextHex);
                setDraft(nextHex.toUpperCase());
              }}
              onError={(msg) => addToast(msg, 'error')}
            />
          )}
        </div>

        {/* Footer Preview & Confirm */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40">
          <div className="flex items-center gap-3">
            <div className="relative flex items-center">
              <span
                className="w-9 h-9 rounded-lg border border-slate-300 dark:border-slate-700 shadow-inner"
                style={{ backgroundColor: aciHex(draft) }}
              />
              {value && value !== draft && (
                <span
                  className="w-4 h-4 rounded border border-slate-300 dark:border-slate-700 -ml-2 mt-4 shadow"
                  style={{ backgroundColor: aciHex(value) }}
                  title={`Couleur précédente : ${formatCadColorLabel(value)}`}
                />
              )}
            </div>
            <div>
              <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                {formatCadColorLabel(draft)}
              </div>
              {selectedRgbText && (
                <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                  RGB : {selectedRgbText}
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              Annuler
            </button>
            <button
              type="button"
              onClick={handleConfirm}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white dark:text-slate-950 text-xs font-bold shadow-md shadow-emerald-500/20 transition-colors"
            >
              <Check size={14} />
              Appliquer la couleur
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default CadColorPickerModal;
