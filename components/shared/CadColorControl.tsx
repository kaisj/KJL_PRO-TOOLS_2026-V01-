import React from 'react';
import {
  ACI_STANDARD_PRESETS,
  aciHex,
  formatCadColorLabel,
} from '../../utils/blockHighlightColors';
import { useColorManager } from './ColorManagerContext';

export interface CadColorControlProps {
  value: string;
  onChange: (nextColor: string) => void;
  variant?: 'full' | 'compact' | 'badge';
  title?: string;
  allowByLayerByBlock?: boolean;
  allowRgb?: boolean;
  allowEmptyOption?: boolean;
  emptyFallbackOnInput?: string;
  badgeLabel?: string;
  disabled?: boolean;
  className?: string;
}

const CadColorControl: React.FC<CadColorControlProps> = ({
  value,
  onChange,
  variant = 'full',
  title = 'Sélectionner une couleur AutoCAD',
  allowByLayerByBlock = true,
  allowRgb = true,
  allowEmptyOption = false,
  emptyFallbackOnInput = 'ByLayer',
  badgeLabel,
  disabled = false,
  className = '',
}) => {
  const { openColorPicker } = useColorManager();

  const presets = React.useMemo(() => {
    const base = allowByLayerByBlock
      ? ACI_STANDARD_PRESETS
      : ACI_STANDARD_PRESETS.filter((p) => p.value !== 'ByLayer' && p.value !== 'ByBlock');
    if (allowEmptyOption) {
      return [{ value: '', label: 'Ne pas modifier', hex: 'transparent' }, ...base];
    }
    return base;
  }, [allowByLayerByBlock, allowEmptyOption]);

  const handleOpenPicker = () => {
    if (disabled) return;
    openColorPicker({
      value: value || (allowByLayerByBlock ? 'ByLayer' : '7'),
      title,
      allowByLayerByBlock,
      allowRgb,
      onSelect: onChange,
    });
  };

  const swatchBackground =
    allowEmptyOption && !value ? 'transparent' : aciHex(value || 'ByLayer');

  if (variant === 'badge') {
    const displayLabel =
      badgeLabel ?? (allowEmptyOption && !value ? 'Auto' : value || 'ByLayer');
    return (
      <button
        type="button"
        disabled={disabled}
        onClick={handleOpenPicker}
        title="Cliquer sur la couleur pour ouvrir la palette ACI / RGB"
        className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 hover:border-emerald-500 text-xs font-mono transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${className}`}
      >
        <span
          className="w-3.5 h-3.5 rounded-sm border border-slate-300 dark:border-slate-700 inline-block shrink-0"
          style={{ backgroundColor: swatchBackground }}
        />
        <span className="truncate">{displayLabel}</span>
      </button>
    );
  }

  if (variant === 'compact') {
    return (
      <div className={`inline-flex items-center gap-1.5 ${className}`}>
        <button
          type="button"
          disabled={disabled}
          onClick={handleOpenPicker}
          title="Cliquer sur la couleur pour ouvrir la palette ACI / RGB"
          aria-label="Ouvrir la palette de sélection de couleur"
          className="w-6 h-6 rounded-md border border-slate-300 dark:border-slate-700 hover:border-emerald-500 hover:scale-105 transition-all shrink-0 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer shadow-sm"
          style={{ backgroundColor: swatchBackground }}
        />
        <input
          type="text"
          disabled={disabled}
          value={value === 'ByLayer' || value === 'ByBlock' ? '' : value}
          onChange={(e) => {
            const val = e.target.value.trim();
            onChange(val || emptyFallbackOnInput);
          }}
          placeholder="ACI"
          title={
            allowRgb
              ? 'Code couleur ACI (1-255) ou #RRGGBB'
              : 'Code couleur ACI (1-255)'
          }
          className="w-16 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg px-1.5 py-1 text-xs font-mono tabular-nums text-center text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-500 disabled:opacity-50"
        />
      </div>
    );
  }

  const isPresetValue = presets.some((p) => p.value === value);

  return (
    <div className={`flex items-center gap-1.5 ${className}`}>
      <button
        type="button"
        disabled={disabled}
        onClick={handleOpenPicker}
        title="Cliquer sur la couleur pour ouvrir la palette ACI / RGB"
        aria-label="Ouvrir la palette de sélection de couleur"
        className="w-7 h-7 rounded-lg border-2 border-slate-300 dark:border-slate-700 hover:border-emerald-500 hover:scale-105 transition-all shrink-0 shadow-sm disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
        style={{ backgroundColor: swatchBackground }}
      />
      <select
        disabled={disabled}
        value={isPresetValue ? value : 'custom'}
        onChange={(e) => {
          if (e.target.value === '__palette__') {
            handleOpenPicker();
            return;
          }
          if (e.target.value !== 'custom') onChange(e.target.value);
        }}
        className="flex-1 min-w-0 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-2.5 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-500 disabled:opacity-50"
      >
        {presets.map((p) => (
          <option key={p.value || 'empty'} value={p.value}>
            {p.label}
          </option>
        ))}
        {value && !isPresetValue && (
          <option value="custom">{formatCadColorLabel(value)}</option>
        )}
        <option value="__palette__">
          {allowRgb ? 'Palette ACI / RGB…' : 'Palette ACI…'}
        </option>
      </select>
      <input
        type="text"
        disabled={disabled}
        value={value === 'ByLayer' || value === 'ByBlock' ? '' : value}
        onChange={(e) => {
          const val = e.target.value.trim();
          onChange(val || emptyFallbackOnInput);
        }}
        placeholder="ACI"
        title={
          allowRgb
            ? 'Code couleur ACI (1-255), #RRGGBB ou vide'
            : 'Code couleur ACI (1-255)'
        }
        className="w-16 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-2 py-2 text-xs font-mono tabular-nums text-center text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-500 disabled:opacity-50"
      />
    </div>
  );
};

export default CadColorControl;
