import React, { useEffect, useState } from 'react';
import { Check, Palette, X } from 'lucide-react';
import CadColorPalette, { CadColorPreview } from './CadColorPalette';

export interface CadColorPickerModalProps {
  isOpen: boolean;
  value: string;
  title?: string;
  allowByLayerByBlock?: boolean;
  allowRgb?: boolean;
  onSelect: (nextColor: string) => void;
  onClose: () => void;
}

const CadColorPickerModal: React.FC<CadColorPickerModalProps> = ({
  isOpen,
  value,
  title = 'Sélectionner une couleur AutoCAD',
  allowByLayerByBlock = true,
  allowRgb = true,
  onSelect,
  onClose,
}) => {
  const [draft, setDraft] = useState<string>(value || 'ByLayer');

  useEffect(() => {
    if (!isOpen) return;
    setDraft((value || 'ByLayer').trim());
  }, [isOpen, value]);

  useEffect(() => {
    if (!isOpen) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleQuickConfirm = (nextColor: string) => {
    setDraft(nextColor);
    onSelect(nextColor);
    onClose();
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

        {/* Centralized AutoCAD Palette Body */}
        <div className="p-5">
          <CadColorPalette
            value={draft}
            onChange={setDraft}
            onQuickConfirm={handleQuickConfirm}
            allowByLayerByBlock={allowByLayerByBlock}
            allowRgb={allowRgb}
          />
        </div>

        {/* Footer Preview & Confirm */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40">
          <CadColorPreview value={draft} previousValue={value} />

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
