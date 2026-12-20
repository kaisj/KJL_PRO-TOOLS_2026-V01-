import React, { useEffect, useRef } from 'react';
import { Palette, RotateCcw, X } from 'lucide-react';
import {
  CANVAS_ACCENT_OPTIONS,
  CANVAS_PATTERN_OPTIONS,
  CANVAS_THEME_PRESETS,
  DEFAULT_CANVAS_THEME_PREFS,
  type WorkflowCanvasThemePrefs,
} from './workflowCanvasThemes';

interface WorkflowThemePopoverProps {
  open: boolean;
  prefs: WorkflowCanvasThemePrefs;
  onChange: (next: WorkflowCanvasThemePrefs) => void;
  onClose: () => void;
}

const SCALE_OPTIONS: Array<{ value: number; label: string }> = [
  { value: 0.75, label: 'Fin' },
  { value: 1, label: 'Normal' },
  { value: 1.5, label: 'Large' },
  { value: 2, label: 'XL' },
];

export const WorkflowThemePopover: React.FC<WorkflowThemePopoverProps> = ({
  open,
  prefs,
  onChange,
  onClose,
}) => {
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
        // Ignore clicks on the toggle button itself (handled by parent)
        const target = e.target as HTMLElement | null;
        if (target?.closest?.('[data-wf-theme-toggle="true"]')) return;
        onClose();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open, onClose]);

  if (!open) return null;

  const isCustomized =
    JSON.stringify(prefs) !== JSON.stringify(DEFAULT_CANVAS_THEME_PREFS);

  const patch = (partial: Partial<WorkflowCanvasThemePrefs>) => {
    onChange({ ...prefs, ...partial });
  };

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-label="Thèmes et fond du canevas"
      onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
      className="absolute bottom-16 left-4 z-50 w-80 max-w-[calc(100vw-2rem)] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl overflow-hidden"
    >
      {/* Header */}
      <div className="px-3.5 py-2.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 bg-slate-50/70 dark:bg-slate-950/60">
        <div className="flex items-center gap-2 min-w-0">
          <Palette size={14} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
          <span className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">
            Thème & fond du canevas
          </span>
        </div>
        <div className="flex items-center gap-1">
          {isCustomized && (
            <button
              type="button"
              onClick={() => onChange(DEFAULT_CANVAS_THEME_PREFS)}
              title="Réinitialiser l’apparence par défaut"
              className="p-1 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800"
            >
              <RotateCcw size={12} />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer le sélecteur de thème"
            className="p-1 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800"
          >
            <X size={13} />
          </button>
        </div>
      </div>

      <div className="p-3.5 space-y-4 max-h-[70vh] overflow-y-auto">
        {/* Theme presets */}
        <div className="space-y-2">
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Surface du studio
          </p>
          <div className="grid grid-cols-2 gap-1.5">
            {CANVAS_THEME_PRESETS.map((preset) => {
              const active = prefs.themeId === preset.id;
              const swatch = preset.mode === 'dark' ? preset.dark : preset.light;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => patch({ themeId: preset.id })}
                  title={preset.description}
                  className={`p-2 rounded-xl border text-left transition-colors ${
                    active
                      ? 'border-emerald-500 bg-emerald-500/8'
                      : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  <div
                    className="h-9 w-full rounded-md border border-slate-400/25 overflow-hidden relative mb-1.5"
                    style={{
                      backgroundColor: swatch.previewBg,
                      backgroundImage: `radial-gradient(circle, ${swatch.previewLine} 1px, transparent 1px)`,
                      backgroundSize: '8px 8px',
                    }}
                  >
                    <span
                      className="absolute left-2 top-2 w-6 h-3 rounded-sm border border-slate-400/30"
                      style={{ backgroundColor: swatch.previewNodeBg }}
                    />
                    <span
                      className="absolute right-2 bottom-2 w-5 h-3 rounded-sm border border-slate-400/30"
                      style={{ backgroundColor: swatch.previewNodeBg }}
                    />
                  </div>
                  <p className="text-[11px] font-medium text-slate-800 dark:text-slate-100 truncate">
                    {preset.label}
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        {/* Background pattern */}
        <div className="space-y-2 border-t border-slate-100 dark:border-slate-800 pt-3">
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Motif de fond
          </p>
          <div className="grid grid-cols-3 gap-1">
            {CANVAS_PATTERN_OPTIONS.map((opt) => {
              const active = prefs.patternId === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => patch({ patternId: opt.id })}
                  className={`px-2 py-1.5 rounded-lg text-[11px] font-medium border whitespace-nowrap transition-colors ${
                    active
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-emerald-500'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Pattern scale & opacity */}
        {prefs.patternId !== 'blank' && (
          <div className="space-y-3 border-t border-slate-100 dark:border-slate-800 pt-3">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-slate-500 dark:text-slate-400">Densité du motif</span>
                <span className="font-mono tabular-nums text-slate-400">
                  {Math.round(20 * prefs.gridScale)} px
                </span>
              </div>
              <div className="grid grid-cols-4 gap-1">
                {SCALE_OPTIONS.map((s) => (
                  <button
                    key={s.value}
                    type="button"
                    onClick={() => patch({ gridScale: s.value })}
                    className={`px-1.5 py-1 rounded-md text-[10.5px] font-medium border transition-colors ${
                      prefs.gridScale === s.value
                        ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 border-slate-900 dark:border-slate-100'
                        : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-slate-400'
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-slate-500 dark:text-slate-400">Contraste de grille</span>
                <span className="font-mono tabular-nums text-slate-400">
                  {Math.round(prefs.patternOpacity * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0.3}
                max={1.4}
                step={0.05}
                value={prefs.patternOpacity}
                onChange={(e) => patch({ patternOpacity: Number(e.target.value) })}
                className="w-full accent-emerald-600 cursor-pointer"
              />
            </div>
          </div>
        )}

        {/* Interactive accents */}
        <div className="space-y-2 border-t border-slate-100 dark:border-slate-800 pt-3">
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Couleur des guides
          </p>
          <div className="flex items-center gap-1.5">
            {CANVAS_ACCENT_OPTIONS.map((acc) => {
              const active = prefs.accentId === acc.id;
              return (
                <button
                  key={acc.id}
                  type="button"
                  onClick={() => patch({ accentId: acc.id })}
                  className={`flex-1 px-2 py-1.5 rounded-lg border text-[10.5px] font-medium flex items-center justify-center gap-1.5 transition-colors ${
                    active
                      ? 'border-slate-900 dark:border-slate-100 bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white'
                      : 'border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 hover:border-slate-400'
                  }`}
                >
                  <span className={`w-2.5 h-2.5 rounded-sm ${acc.swatchClass}`} />
                  <span className="truncate">{acc.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Interactive visual effects */}
        <div className="space-y-2 border-t border-slate-100 dark:border-slate-800 pt-3">
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Effets interactifs
          </p>
          <label className="flex items-center justify-between gap-2 text-xs text-slate-700 dark:text-slate-200 cursor-pointer">
            <span>Halo lumineux du curseur</span>
            <input
              type="checkbox"
              checked={prefs.cursorSpotlight}
              onChange={(e) => patch({ cursorSpotlight: e.target.checked })}
              className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
            />
          </label>
          <label className="flex items-center justify-between gap-2 text-xs text-slate-700 dark:text-slate-200 cursor-pointer">
            <span>Réticule orthogonal CAO</span>
            <input
              type="checkbox"
              checked={prefs.crosshairGuides}
              onChange={(e) => patch({ crosshairGuides: e.target.checked })}
              className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
            />
          </label>
          <label className="flex items-center justify-between gap-2 text-xs text-slate-700 dark:text-slate-200 cursor-pointer">
            <span>Profondeur de bordure douce</span>
            <input
              type="checkbox"
              checked={prefs.vignette}
              onChange={(e) => patch({ vignette: e.target.checked })}
              className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
            />
          </label>
        </div>
      </div>
    </div>
  );
};
