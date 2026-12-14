// Official 255-color AutoCAD Color Index (ACI 1-255) RGB & Hex lookup table.

const ACI_STANDARD_HEX: string[] = [
  '#FF0000', // 1 - Rouge
  '#FFFF00', // 2 - Jaune
  '#00FF00', // 3 - Vert
  '#00FFFF', // 4 - Cyan
  '#0000FF', // 5 - Bleu
  '#FF00FF', // 6 - Magenta
  '#FFFFFF', // 7 - Blanc / Noir
  '#808080', // 8 - Gris foncé
  '#C0C0C0', // 9 - Gris clair
];

const ACI_GRAY_HEX: string[] = [
  '#333333', // 250
  '#5B5B5B', // 251
  '#848484', // 252
  '#ADADAD', // 253
  '#D6D6D6', // 254
  '#FFFFFF', // 255
];

const VALUE_LEVELS = [1.0, 0.8, 0.6, 0.5, 0.3];

function hueVector(hueIdx: number): [number, number, number] {
  const sector = Math.floor(hueIdx / 4);
  const f = (hueIdx % 4) / 4;
  switch (sector) {
    case 0:
      return [1, f, 0];
    case 1:
      return [1 - f, 1, 0];
    case 2:
      return [0, 1, f];
    case 3:
      return [0, 1 - f, 1];
    case 4:
      return [f, 0, 1];
    default:
      return [1, 0, 1 - f];
  }
}

function toHexByte(v: number): string {
  return Math.max(0, Math.min(255, Math.floor(v)))
    .toString(16)
    .padStart(2, '0')
    .toUpperCase();
}

function buildAciTable(): Record<number, string> {
  const table: Record<number, string> = {};

  for (let i = 0; i < 9; i++) {
    table[i + 1] = ACI_STANDARD_HEX[i];
  }

  for (let h = 0; h < 24; h++) {
    const [hr, hg, hb] = hueVector(h);
    const baseAci = (h + 1) * 10;
    for (let offset = 0; offset < 10; offset++) {
      const level = VALUE_LEVELS[Math.floor(offset / 2)];
      const isHalfSat = offset % 2 === 1;
      const maxC = Math.floor(255 * level);
      const minC = isHalfSat ? Math.floor(maxC * 0.5) : 0;
      const span = maxC - minC;
      const r = minC + Math.floor(span * hr);
      const g = minC + Math.floor(span * hg);
      const b = minC + Math.floor(span * hb);
      table[baseAci + offset] = `#${toHexByte(r)}${toHexByte(g)}${toHexByte(b)}`;
    }
  }

  for (let i = 0; i < 6; i++) {
    table[250 + i] = ACI_GRAY_HEX[i];
  }

  return table;
}

export const ACI_HEX: Record<number, string> = buildAciTable();

export const ACI_PALETTE_255: readonly string[] = Array.from(
  { length: 255 },
  (_, idx) => ACI_HEX[idx + 1]
);

export function aciToRgbTuple(aci: number): [number, number, number] {
  const hex = ACI_HEX[aci] || '#FFFFFF';
  return [
    Number.parseInt(hex.slice(1, 3), 16),
    Number.parseInt(hex.slice(3, 5), 16),
    Number.parseInt(hex.slice(5, 7), 16),
  ];
}

export function aciHex(aci: unknown): string {
  if (typeof aci === 'string') {
    const trimmed = aci.trim();
    if (!trimmed) return '#94A3B8';
    const lower = trimmed.toLowerCase();
    if (lower === 'bylayer' || lower === 'ducalque') return '#94A3B8';
    if (lower === 'byblock' || lower === 'dubloc') return '#64748B';
    if (/^#[0-9a-f]{6}$/i.test(trimmed)) return trimmed.toUpperCase();
    if (trimmed.startsWith('rgb') || trimmed.startsWith('hsl')) return trimmed;
    const rgbMatch = trimmed.match(/^(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})$/);
    if (rgbMatch) {
      return `#${toHexByte(Number(rgbMatch[1]))}${toHexByte(Number(rgbMatch[2]))}${toHexByte(Number(rgbMatch[3]))}`;
    }
    const idx = Number.parseInt(trimmed, 10);
    if (!Number.isNaN(idx) && ACI_HEX[idx]) return ACI_HEX[idx];
  } else if (typeof aci === 'number' && Number.isFinite(aci)) {
    const idx = Math.round(aci);
    if (ACI_HEX[idx]) return ACI_HEX[idx];
  }
  return '#0EA5E9';
}

export const ACI_STANDARD_PRESETS: ReadonlyArray<{
  value: string;
  label: string;
  hex: string;
}> = [
  { value: 'ByLayer', label: 'DuCalque (ByLayer)', hex: '#94A3B8' },
  { value: 'ByBlock', label: 'DuBloc (ByBlock)', hex: '#64748B' },
  { value: '1', label: '1 · Rouge', hex: '#FF0000' },
  { value: '2', label: '2 · Jaune', hex: '#FFFF00' },
  { value: '3', label: '3 · Vert', hex: '#00FF00' },
  { value: '4', label: '4 · Cyan', hex: '#00FFFF' },
  { value: '5', label: '5 · Bleu', hex: '#0000FF' },
  { value: '6', label: '6 · Magenta', hex: '#FF00FF' },
  { value: '7', label: '7 · Blanc / Noir', hex: '#FFFFFF' },
];

export function parseCadColorToRgbTuple(color: string): [number, number, number] {
  const trimmed = (color || '').trim();
  if (/^#[0-9a-f]{6}$/i.test(trimmed)) {
    return [
      Number.parseInt(trimmed.slice(1, 3), 16),
      Number.parseInt(trimmed.slice(3, 5), 16),
      Number.parseInt(trimmed.slice(5, 7), 16),
    ];
  }
  const rgbMatch = trimmed.match(/^(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})$/);
  if (rgbMatch) {
    return [
      Math.max(0, Math.min(255, Number(rgbMatch[1]))),
      Math.max(0, Math.min(255, Number(rgbMatch[2]))),
      Math.max(0, Math.min(255, Number(rgbMatch[3]))),
    ];
  }
  const idx = Number.parseInt(trimmed, 10);
  if (!Number.isNaN(idx) && idx >= 1 && idx <= 255) {
    return aciToRgbTuple(idx);
  }
  return [255, 255, 255];
}

export const ACI_MATRIX_TOP_OFFSETS = [8, 6, 4, 2, 0] as const;
export const ACI_MATRIX_BOTTOM_OFFSETS = [1, 3, 5, 7, 9] as const;
export const ACI_STANDARD_INDICES = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const;
export const ACI_GRAY_INDICES = [250, 251, 252, 253, 254, 255] as const;

export type CadColorPayload =
  | { mode: 'aci'; aci: number }
  | { mode: 'rgb'; red: number; green: number; blue: number };

export function isHexColor(value: string): boolean {
  return /^#[0-9a-f]{6}$/i.test((value || '').trim());
}

export function parseAciIndex(value: unknown): number | null {
  if (typeof value === 'number') {
    if (!Number.isInteger(value) || value < 1 || value > 255) return null;
    return value;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!/^\d+$/.test(trimmed)) return null;
    const parsed = Number.parseInt(trimmed, 10);
    return !Number.isNaN(parsed) && parsed >= 1 && parsed <= 255 ? parsed : null;
  }
  return null;
}

export function hexToRgbTuple(hex: string): [number, number, number] | null {
  const trimmed = (hex || '').trim();
  if (!isHexColor(trimmed)) return null;
  return [
    Number.parseInt(trimmed.slice(1, 3), 16),
    Number.parseInt(trimmed.slice(3, 5), 16),
    Number.parseInt(trimmed.slice(5, 7), 16),
  ];
}

export function getCadColorRgbDescription(value: string): string {
  const trimmed = (value || '').trim();
  const lower = trimmed.toLowerCase();
  if (lower === 'bylayer' || lower === 'ducalque') return 'Héritée du calque';
  if (lower === 'byblock' || lower === 'dubloc') return 'Héritée du bloc';

  const aci = parseAciIndex(trimmed);
  if (aci !== null) {
    return aciToRgbTuple(aci).join(', ');
  }

  const rgbTuple = hexToRgbTuple(trimmed);
  if (rgbTuple) {
    return rgbTuple.join(', ');
  }

  return '';
}

export function toColorizerPayloadColor(value: string): CadColorPayload | null {
  const aci = parseAciIndex(value);
  if (aci !== null) {
    return { mode: 'aci', aci };
  }

  const rgbTuple = hexToRgbTuple(value);
  if (rgbTuple) {
    const [red, green, blue] = rgbTuple;
    return { mode: 'rgb', red, green, blue };
  }

  return null;
}

export function formatCadColorLabel(value: string): string {
  const trimmed = (value || '').trim();
  if (!trimmed || trimmed.toLowerCase() === 'bylayer' || trimmed.toLowerCase() === 'ducalque') {
    return 'DuCalque (ByLayer)';
  }
  if (trimmed.toLowerCase() === 'byblock' || trimmed.toLowerCase() === 'dubloc') {
    return 'DuBloc (ByBlock)';
  }
  if (isHexColor(trimmed)) {
    return `RGB ${trimmed.toUpperCase()}`;
  }
  const idx = parseAciIndex(trimmed);
  if (idx !== null) {
    const names: Record<number, string> = {
      1: '1 · Rouge',
      2: '2 · Jaune',
      3: '3 · Vert',
      4: '4 · Cyan',
      5: '5 · Bleu',
      6: '6 · Magenta',
      7: '7 · Blanc / Noir',
      8: '8 · Gris foncé',
      9: '9 · Gris clair',
    };
    return names[idx] || `ACI #${idx}`;
  }
  return trimmed;
}

// ACI indices for standard colors (1-9)
export const ACI_STANDARD_INDICES = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const;

// ACI indices for gray colors (250-255)
export const ACI_GRAY_INDICES = [250, 251, 252, 253, 254, 255] as const;

// Matrix offsets for ACI color matrix display
export const ACI_MATRIX_TOP_OFFSETS = [0, 1, 2, 3, 4] as const;
export const ACI_MATRIX_BOTTOM_OFFSETS = [5, 6, 7, 8, 9] as const;

// Check if a value is a hex color
export function isHexColor(value: string): boolean {
  return /^#[0-9a-f]{6}$/i.test(value.trim());
}

// Parse ACI index from various formats
export function parseAciIndex(value: string): number | null {
  const trimmed = (value || '').trim();
  if (!trimmed) return null;
  
  // Handle ByLayer/ByBlock
  if (trimmed.toLowerCase() === 'bylayer' || trimmed.toLowerCase() === 'ducalque') return null;
  if (trimmed.toLowerCase() === 'byblock' || trimmed.toLowerCase() === 'dubloc') return null;
  
  // Handle hex colors
  if (isHexColor(trimmed)) return null;
  
  // Handle RGB format
  if (/^\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}$/.test(trimmed)) return null;
  
  // Parse numeric ACI index
  const idx = Number.parseInt(trimmed, 10);
  if (!Number.isNaN(idx) && idx >= 1 && idx <= 255) {
    return idx;
  }
  
  return null;
}

// Get RGB description for a CAD color
export function getCadColorRgbDescription(value: string): string {
  const trimmed = (value || '').trim();
  if (!trimmed) return '';
  
  // Handle hex colors
  if (isHexColor(trimmed)) {
    const hex = trimmed.toUpperCase();
    const r = Number.parseInt(hex.slice(1, 3), 16);
    const g = Number.parseInt(hex.slice(3, 5), 16);
    const b = Number.parseInt(hex.slice(5, 7), 16);
    return `${r}, ${g}, ${b}`;
  }
  
  // Handle RGB format
  const rgbMatch = trimmed.match(/^(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})$/);
  if (rgbMatch) {
    const r = Math.max(0, Math.min(255, Number(rgbMatch[1])));
    const g = Math.max(0, Math.min(255, Number(rgbMatch[2])));
    const b = Math.max(0, Math.min(255, Number(rgbMatch[3])));
    return `${r}, ${g}, ${b}`;
  }
  
  // Handle ACI index
  const idx = Number.parseInt(trimmed, 10);
  if (!Number.isNaN(idx) && idx >= 1 && idx <= 255) {
    const [r, g, b] = aciToRgbTuple(idx);
    return `${r}, ${g}, ${b}`;
  }
  
  return '';
}
