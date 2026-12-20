import type React from 'react';

export type WorkflowCanvasThemeId =
  | 'system'
  | 'autocad_dark'
  | 'blueprint'
  | 'drafting_paper'
  | 'graphite'
  | 'nordic_mist';

export type WorkflowCanvasPatternId =
  | 'dots'
  | 'grid'
  | 'blueprint_grid'
  | 'crosshairs'
  | 'isometric'
  | 'blank';

export type WorkflowCanvasAccentId = 'emerald' | 'sky' | 'amber' | 'violet';

export interface WorkflowCanvasThemePrefs {
  themeId: WorkflowCanvasThemeId;
  patternId: WorkflowCanvasPatternId;
  accentId: WorkflowCanvasAccentId;
  gridScale: number; // 0.5 | 1 | 1.5 | 2
  patternOpacity: number; // 0.25 .. 1.35
  cursorSpotlight: boolean;
  crosshairGuides: boolean;
  vignette: boolean;
}

export const DEFAULT_CANVAS_THEME_PREFS: WorkflowCanvasThemePrefs = {
  themeId: 'system',
  patternId: 'dots',
  accentId: 'emerald',
  gridScale: 1,
  patternOpacity: 1,
  cursorSpotlight: true,
  crosshairGuides: false,
  vignette: false,
};

export const CANVAS_THEME_STORAGE_KEY = 'kjl.wf.canvasTheme';

export interface ResolvedCanvasPalette {
  id: WorkflowCanvasThemeId;
  label: string;
  description: string;
  isDark: boolean;
  bg: string;
  gridMinor: string; // rgba prefix without alpha closing or hex + helper
  gridMinorRgb: string;
  gridMinorAlpha: number;
  gridMajorRgb: string;
  gridMajorAlpha: number;
  wireIdle: string;
  vignetteColor: string;
  nodeSurfaceClass: string;
  nodeBorderIdleClass: string;
  nodeTitleClass: string;
  nodeSubtleClass: string;
  nodeDividerClass: string;
  previewBg: string;
  previewNodeBg: string;
  previewLine: string;
}

export interface CanvasThemePreset {
  id: WorkflowCanvasThemeId;
  label: string;
  description: string;
  mode: 'auto' | 'dark' | 'light';
  light: Omit<ResolvedCanvasPalette, 'id' | 'label' | 'description' | 'isDark'>;
  dark: Omit<ResolvedCanvasPalette, 'id' | 'label' | 'description' | 'isDark'>;
}

export const CANVAS_THEME_PRESETS: CanvasThemePreset[] = [
  {
    id: 'system',
    label: 'Ardoise Studio',
    description: 'Synchronisé avec le thème de l’application',
    mode: 'auto',
    light: {
      bg: '#f8fafc',
      gridMinor: 'rgba(100, 116, 139, 0.26)',
      gridMinorRgb: '100, 116, 139',
      gridMinorAlpha: 0.26,
      gridMajorRgb: '71, 85, 105',
      gridMajorAlpha: 0.22,
      wireIdle: '#94a3b8',
      vignetteColor: 'rgba(15, 23, 42, 0.08)',
      nodeSurfaceClass: 'bg-white text-slate-900',
      nodeBorderIdleClass: 'border-slate-200 hover:border-slate-300',
      nodeTitleClass: 'text-slate-900',
      nodeSubtleClass: 'text-slate-500',
      nodeDividerClass: 'border-slate-100',
      previewBg: '#f8fafc',
      previewNodeBg: '#ffffff',
      previewLine: 'rgba(100,116,139,0.35)',
    },
    dark: {
      bg: '#020617',
      gridMinor: 'rgba(148, 163, 184, 0.28)',
      gridMinorRgb: '148, 163, 184',
      gridMinorAlpha: 0.28,
      gridMajorRgb: '148, 163, 184',
      gridMajorAlpha: 0.22,
      wireIdle: '#64748b',
      vignetteColor: 'rgba(0, 0, 0, 0.42)',
      nodeSurfaceClass: 'bg-slate-900 text-slate-100',
      nodeBorderIdleClass: 'border-slate-800 hover:border-slate-700',
      nodeTitleClass: 'text-slate-100',
      nodeSubtleClass: 'text-slate-400',
      nodeDividerClass: 'border-slate-800',
      previewBg: '#020617',
      previewNodeBg: '#0f172a',
      previewLine: 'rgba(148,163,184,0.32)',
    },
  },
  {
    id: 'autocad_dark',
    label: 'Noir AutoCAD',
    description: 'Espace objet classique à fort contraste',
    mode: 'dark',
    light: {
      bg: '#1c2128',
      gridMinor: 'rgba(139, 148, 158, 0.22)',
      gridMinorRgb: '139, 148, 158',
      gridMinorAlpha: 0.22,
      gridMajorRgb: '177, 186, 196',
      gridMajorAlpha: 0.24,
      wireIdle: '#7d8590',
      vignetteColor: 'rgba(0, 0, 0, 0.45)',
      nodeSurfaceClass: 'bg-[#252b34] text-slate-100',
      nodeBorderIdleClass: 'border-[#3a424d] hover:border-[#4c5664]',
      nodeTitleClass: 'text-slate-100',
      nodeSubtleClass: 'text-slate-400',
      nodeDividerClass: 'border-[#343c47]',
      previewBg: '#1c2128',
      previewNodeBg: '#2b323c',
      previewLine: 'rgba(177,186,196,0.3)',
    },
    dark: {
      bg: '#1c2128',
      gridMinor: 'rgba(139, 148, 158, 0.22)',
      gridMinorRgb: '139, 148, 158',
      gridMinorAlpha: 0.22,
      gridMajorRgb: '177, 186, 196',
      gridMajorAlpha: 0.24,
      wireIdle: '#7d8590',
      vignetteColor: 'rgba(0, 0, 0, 0.45)',
      nodeSurfaceClass: 'bg-[#252b34] text-slate-100',
      nodeBorderIdleClass: 'border-[#3a424d] hover:border-[#4c5664]',
      nodeTitleClass: 'text-slate-100',
      nodeSubtleClass: 'text-slate-400',
      nodeDividerClass: 'border-[#343c47]',
      previewBg: '#1c2128',
      previewNodeBg: '#2b323c',
      previewLine: 'rgba(177,186,196,0.3)',
    },
  },
  {
    id: 'blueprint',
    label: 'Plan Bleu',
    description: 'Esprit bureau d’études & tirage cyanotype',
    mode: 'dark',
    light: {
      bg: '#0f2742',
      gridMinor: 'rgba(186, 230, 253, 0.16)',
      gridMinorRgb: '186, 230, 253',
      gridMinorAlpha: 0.16,
      gridMajorRgb: '224, 242, 254',
      gridMajorAlpha: 0.24,
      wireIdle: '#7dd3fc',
      vignetteColor: 'rgba(4, 15, 30, 0.5)',
      nodeSurfaceClass: 'bg-[#133252] text-sky-50',
      nodeBorderIdleClass: 'border-sky-300/25 hover:border-sky-300/45',
      nodeTitleClass: 'text-sky-50',
      nodeSubtleClass: 'text-sky-200/75',
      nodeDividerClass: 'border-sky-300/15',
      previewBg: '#0f2742',
      previewNodeBg: '#183c61',
      previewLine: 'rgba(186,230,253,0.35)',
    },
    dark: {
      bg: '#0f2742',
      gridMinor: 'rgba(186, 230, 253, 0.16)',
      gridMinorRgb: '186, 230, 253',
      gridMinorAlpha: 0.16,
      gridMajorRgb: '224, 242, 254',
      gridMajorAlpha: 0.24,
      wireIdle: '#7dd3fc',
      vignetteColor: 'rgba(4, 15, 30, 0.5)',
      nodeSurfaceClass: 'bg-[#133252] text-sky-50',
      nodeBorderIdleClass: 'border-sky-300/25 hover:border-sky-300/45',
      nodeTitleClass: 'text-sky-50',
      nodeSubtleClass: 'text-sky-200/75',
      nodeDividerClass: 'border-sky-300/15',
      previewBg: '#0f2742',
      previewNodeBg: '#183c61',
      previewLine: 'rgba(186,230,253,0.35)',
    },
  },
  {
    id: 'graphite',
    label: 'Graphite Mat',
    description: 'Gris carbone doux pour longues sessions',
    mode: 'dark',
    light: {
      bg: '#18191d',
      gridMinor: 'rgba(212, 212, 216, 0.16)',
      gridMinorRgb: '212, 212, 216',
      gridMinorAlpha: 0.16,
      gridMajorRgb: '244, 244, 245',
      gridMajorAlpha: 0.18,
      wireIdle: '#71717a',
      vignetteColor: 'rgba(0, 0, 0, 0.48)',
      nodeSurfaceClass: 'bg-[#22242a] text-zinc-100',
      nodeBorderIdleClass: 'border-zinc-700/80 hover:border-zinc-600',
      nodeTitleClass: 'text-zinc-100',
      nodeSubtleClass: 'text-zinc-400',
      nodeDividerClass: 'border-zinc-800',
      previewBg: '#18191d',
      previewNodeBg: '#272930',
      previewLine: 'rgba(212,212,216,0.28)',
    },
    dark: {
      bg: '#18191d',
      gridMinor: 'rgba(212, 212, 216, 0.16)',
      gridMinorRgb: '212, 212, 216',
      gridMinorAlpha: 0.16,
      gridMajorRgb: '244, 244, 245',
      gridMajorAlpha: 0.18,
      wireIdle: '#71717a',
      vignetteColor: 'rgba(0, 0, 0, 0.48)',
      nodeSurfaceClass: 'bg-[#22242a] text-zinc-100',
      nodeBorderIdleClass: 'border-zinc-700/80 hover:border-zinc-600',
      nodeTitleClass: 'text-zinc-100',
      nodeSubtleClass: 'text-zinc-400',
      nodeDividerClass: 'border-zinc-800',
      previewBg: '#18191d',
      previewNodeBg: '#272930',
      previewLine: 'rgba(212,212,216,0.28)',
    },
  },
  {
    id: 'drafting_paper',
    label: 'Papier Millimétré',
    description: 'Table à dessin claire haute lisibilité',
    mode: 'light',
    light: {
      bg: '#f2f5f2',
      gridMinor: 'rgba(16, 92, 68, 0.15)',
      gridMinorRgb: '16, 92, 68',
      gridMinorAlpha: 0.15,
      gridMajorRgb: '16, 92, 68',
      gridMajorAlpha: 0.24,
      wireIdle: '#64748b',
      vignetteColor: 'rgba(15, 40, 30, 0.08)',
      nodeSurfaceClass: 'bg-white text-slate-900',
      nodeBorderIdleClass: 'border-emerald-900/15 hover:border-emerald-800/35',
      nodeTitleClass: 'text-slate-900',
      nodeSubtleClass: 'text-slate-500',
      nodeDividerClass: 'border-slate-100',
      previewBg: '#f2f5f2',
      previewNodeBg: '#ffffff',
      previewLine: 'rgba(16,92,68,0.28)',
    },
    dark: {
      bg: '#f2f5f2',
      gridMinor: 'rgba(16, 92, 68, 0.15)',
      gridMinorRgb: '16, 92, 68',
      gridMinorAlpha: 0.15,
      gridMajorRgb: '16, 92, 68',
      gridMajorAlpha: 0.24,
      wireIdle: '#64748b',
      vignetteColor: 'rgba(15, 40, 30, 0.08)',
      nodeSurfaceClass: 'bg-white text-slate-900',
      nodeBorderIdleClass: 'border-emerald-900/15 hover:border-emerald-800/35',
      nodeTitleClass: 'text-slate-900',
      nodeSubtleClass: 'text-slate-500',
      nodeDividerClass: 'border-slate-100',
      previewBg: '#f2f5f2',
      previewNodeBg: '#ffffff',
      previewLine: 'rgba(16,92,68,0.28)',
    },
  },
  {
    id: 'nordic_mist',
    label: 'Brume Nordique',
    description: 'Surface claire froide pour présentations',
    mode: 'light',
    light: {
      bg: '#eef2f6',
      gridMinor: 'rgba(51, 65, 85, 0.16)',
      gridMinorRgb: '51, 65, 85',
      gridMinorAlpha: 0.16,
      gridMajorRgb: '30, 41, 59',
      gridMajorAlpha: 0.2,
      wireIdle: '#64748b',
      vignetteColor: 'rgba(15, 23, 42, 0.07)',
      nodeSurfaceClass: 'bg-white text-slate-900',
      nodeBorderIdleClass: 'border-slate-300/80 hover:border-slate-400',
      nodeTitleClass: 'text-slate-900',
      nodeSubtleClass: 'text-slate-500',
      nodeDividerClass: 'border-slate-100',
      previewBg: '#eef2f6',
      previewNodeBg: '#ffffff',
      previewLine: 'rgba(51,65,85,0.26)',
    },
    dark: {
      bg: '#eef2f6',
      gridMinor: 'rgba(51, 65, 85, 0.16)',
      gridMinorRgb: '51, 65, 85',
      gridMinorAlpha: 0.16,
      gridMajorRgb: '30, 41, 59',
      gridMajorAlpha: 0.2,
      wireIdle: '#64748b',
      vignetteColor: 'rgba(15, 23, 42, 0.07)',
      nodeSurfaceClass: 'bg-white text-slate-900',
      nodeBorderIdleClass: 'border-slate-300/80 hover:border-slate-400',
      nodeTitleClass: 'text-slate-900',
      nodeSubtleClass: 'text-slate-500',
      nodeDividerClass: 'border-slate-100',
      previewBg: '#eef2f6',
      previewNodeBg: '#ffffff',
      previewLine: 'rgba(51,65,85,0.26)',
    },
  },
];

export const CANVAS_PATTERN_OPTIONS: Array<{
  id: WorkflowCanvasPatternId;
  label: string;
}> = [
  { id: 'dots', label: 'Points' },
  { id: 'grid', label: 'Quadrillage' },
  { id: 'blueprint_grid', label: 'Millimétré' },
  { id: 'crosshairs', label: 'Réticules' },
  { id: 'isometric', label: 'Isométrique' },
  { id: 'blank', label: 'Uni' },
];

export const CANVAS_ACCENT_OPTIONS: Array<{
  id: WorkflowCanvasAccentId;
  label: string;
  hex: string;
  rgb: string;
  swatchClass: string;
}> = [
  { id: 'emerald', label: 'Émeraude', hex: '#10b981', rgb: '16, 185, 129', swatchClass: 'bg-emerald-500' },
  { id: 'sky', label: 'Azur', hex: '#0ea5e9', rgb: '14, 165, 233', swatchClass: 'bg-sky-500' },
  { id: 'amber', label: 'Ambre', hex: '#f59e0b', rgb: '245, 158, 11', swatchClass: 'bg-amber-500' },
  { id: 'violet', label: 'Indigo', hex: '#6366f1', rgb: '99, 102, 241', swatchClass: 'bg-indigo-500' },
];

export function resolveCanvasAccent(id: WorkflowCanvasAccentId) {
  return CANVAS_ACCENT_OPTIONS.find((a) => a.id === id) || CANVAS_ACCENT_OPTIONS[0];
}

export function resolveCanvasPalette(
  themeId: WorkflowCanvasThemeId,
  appIsDark: boolean
): ResolvedCanvasPalette {
  const preset =
    CANVAS_THEME_PRESETS.find((t) => t.id === themeId) || CANVAS_THEME_PRESETS[0];
  const isDark = preset.mode === 'auto' ? appIsDark : preset.mode === 'dark';
  const base = isDark ? preset.dark : preset.light;
  return {
    id: preset.id,
    label: preset.label,
    description: preset.description,
    isDark,
    ...base,
  };
}

export function loadCanvasThemePrefs(): WorkflowCanvasThemePrefs {
  try {
    const raw = localStorage.getItem(CANVAS_THEME_STORAGE_KEY);
    const legacyThemeMap: Record<string, WorkflowCanvasThemeId> = {
      studio: 'system',
      graphite: 'autocad_dark',
      aurora: 'graphite',
      paper: 'drafting_paper',
      mint: 'nordic_mist',
    };
    const legacyPatternMap: Record<string, WorkflowCanvasPatternId> = {
      dots: 'dots',
      grid: 'grid',
      none: 'blank',
    };
    if (!raw) {
      return {
        ...DEFAULT_CANVAS_THEME_PREFS,
        patternId: legacyPatternMap[localStorage.getItem('kjl.wf.canvasPattern') || ''] || DEFAULT_CANVAS_THEME_PREFS.patternId,
      };
    }
    let parsed: any;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return {
        ...DEFAULT_CANVAS_THEME_PREFS,
        themeId: legacyThemeMap[raw] || DEFAULT_CANVAS_THEME_PREFS.themeId,
        patternId: legacyPatternMap[localStorage.getItem('kjl.wf.canvasPattern') || ''] || DEFAULT_CANVAS_THEME_PREFS.patternId,
      };
    }
    const validTheme = CANVAS_THEME_PRESETS.some((t) => t.id === parsed?.themeId);
    const validPattern = CANVAS_PATTERN_OPTIONS.some((p) => p.id === parsed?.patternId);
    const validAccent = CANVAS_ACCENT_OPTIONS.some((a) => a.id === parsed?.accentId);
    return {
      themeId: validTheme ? parsed.themeId : DEFAULT_CANVAS_THEME_PREFS.themeId,
      patternId: validPattern ? parsed.patternId : DEFAULT_CANVAS_THEME_PREFS.patternId,
      accentId: validAccent ? parsed.accentId : DEFAULT_CANVAS_THEME_PREFS.accentId,
      gridScale:
        typeof parsed?.gridScale === 'number' && parsed.gridScale >= 0.5 && parsed.gridScale <= 2
          ? parsed.gridScale
          : DEFAULT_CANVAS_THEME_PREFS.gridScale,
      patternOpacity:
        typeof parsed?.patternOpacity === 'number' &&
        parsed.patternOpacity >= 0.2 &&
        parsed.patternOpacity <= 1.4
          ? parsed.patternOpacity
          : DEFAULT_CANVAS_THEME_PREFS.patternOpacity,
      cursorSpotlight:
        typeof parsed?.cursorSpotlight === 'boolean'
          ? parsed.cursorSpotlight
          : DEFAULT_CANVAS_THEME_PREFS.cursorSpotlight,
      crosshairGuides:
        typeof parsed?.crosshairGuides === 'boolean'
          ? parsed.crosshairGuides
          : DEFAULT_CANVAS_THEME_PREFS.crosshairGuides,
      vignette:
        typeof parsed?.vignette === 'boolean'
          ? parsed.vignette
          : DEFAULT_CANVAS_THEME_PREFS.vignette,
    };
  } catch {
    return DEFAULT_CANVAS_THEME_PREFS;
  }
}

export function saveCanvasThemePrefs(prefs: WorkflowCanvasThemePrefs): void {
  try {
    localStorage.setItem(CANVAS_THEME_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage errors
  }
}

function clampAlpha(a: number): string {
  return Math.max(0.03, Math.min(0.85, a)).toFixed(3);
}

/**
 * Calcule le style CSS du fond du canevas (motif synchronisé avec le zoom et le pan).
 */
export function buildCanvasBackgroundStyle(
  prefs: WorkflowCanvasThemePrefs,
  palette: ResolvedCanvasPalette,
  viewport: { x: number; y: number; zoom: number },
  showPattern: boolean
): React.CSSProperties {
  const baseStyle: React.CSSProperties = {
    backgroundColor: palette.bg,
  };

  if (!showPattern || prefs.patternId === 'blank') {
    return { ...baseStyle, backgroundImage: 'none' };
  }

  const spacing = Math.max(12, 20 * prefs.gridScale * viewport.zoom);
  const majorSpacing = spacing * 5;
  const minorAlpha = clampAlpha(palette.gridMinorAlpha * prefs.patternOpacity);
  const majorAlpha = clampAlpha(palette.gridMajorAlpha * prefs.patternOpacity);
  const minor = `rgba(${palette.gridMinorRgb}, ${minorAlpha})`;
  const major = `rgba(${palette.gridMajorRgb}, ${majorAlpha})`;
  const posX = viewport.x;
  const posY = viewport.y;

  switch (prefs.patternId) {
    case 'dots':
      return {
        ...baseStyle,
        backgroundImage: `radial-gradient(circle, ${minor} 1.1px, transparent 1.1px)`,
        backgroundSize: `${spacing}px ${spacing}px`,
        backgroundPosition: `${posX}px ${posY}px`,
      };
    case 'grid':
      return {
        ...baseStyle,
        backgroundImage: `linear-gradient(to right, ${minor} 1px, transparent 1px), linear-gradient(to bottom, ${minor} 1px, transparent 1px)`,
        backgroundSize: `${spacing}px ${spacing}px`,
        backgroundPosition: `${posX}px ${posY}px`,
      };
    case 'blueprint_grid':
      return {
        ...baseStyle,
        backgroundImage: [
          `linear-gradient(to right, ${major} 1px, transparent 1px)`,
          `linear-gradient(to bottom, ${major} 1px, transparent 1px)`,
          `linear-gradient(to right, ${minor} 1px, transparent 1px)`,
          `linear-gradient(to bottom, ${minor} 1px, transparent 1px)`,
        ].join(', '),
        backgroundSize: `${majorSpacing}px ${majorSpacing}px, ${majorSpacing}px ${majorSpacing}px, ${spacing}px ${spacing}px, ${spacing}px ${spacing}px`,
        backgroundPosition: `${posX}px ${posY}px, ${posX}px ${posY}px, ${posX}px ${posY}px, ${posX}px ${posY}px`,
      };
    case 'crosshairs': {
      const s = Math.max(24, spacing * 2);
      const half = s / 2;
      const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='${s}' height='${s}' viewBox='0 0 ${s} ${s}'><path d='M${half - 3.5} ${half}h7M${half} ${half - 3.5}v7' stroke='${minor}' stroke-width='1' stroke-linecap='round'/></svg>`;
      return {
        ...baseStyle,
        backgroundImage: `url("data:image/svg+xml,${encodeURIComponent(svg)}")`,
        backgroundSize: `${s}px ${s}px`,
        backgroundPosition: `${posX}px ${posY}px`,
      };
    }
    case 'isometric': {
      const isoW = Math.max(28, spacing * 1.8);
      const isoH = Math.round(isoW * 1.732);
      const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='${isoW}' height='${isoH}' viewBox='0 0 ${isoW} ${isoH}'><path d='M0 ${isoH / 2}L${isoW} 0M0 ${isoH}L${isoW} ${isoH / 2}M0 ${isoH / 2}L${isoW} ${isoH}M0 0L${isoW} ${isoH / 2}' stroke='${minor}' stroke-width='0.9' fill='none'/></svg>`;
      return {
        ...baseStyle,
        backgroundImage: `url("data:image/svg+xml,${encodeURIComponent(svg)}")`,
        backgroundSize: `${isoW}px ${isoH}px`,
        backgroundPosition: `${posX}px ${posY}px`,
      };
    }
    default:
      return baseStyle;
  }
}
