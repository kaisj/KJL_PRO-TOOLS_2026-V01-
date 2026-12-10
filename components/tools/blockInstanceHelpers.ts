import * as XLSX from 'xlsx';

export interface BlockAttribute {
  tag: string;
  text: string;
}

export interface DynamicProperty {
  name: string;
  value: string | null;
  unitsType?: string;
  description?: string;
  readOnly?: boolean;
  show?: boolean;
  allowedValues?: string[];
}

export interface BlockInstance {
  handle: string;
  instanceKey?: string;
  layoutName?: string;
  x: number;
  y: number;
  z: number;
  layer: string;
  scaleX: number;
  scaleY: number;
  scaleZ: number;
  rotation: number;
  dynamicName?: string;
  isXref?: boolean;
  xrefName?: string;
  xrefHandleChain?: string[];
  bounds?: {
    minX: number;
    minY: number;
    minZ?: number;
    maxX: number;
    maxY: number;
    maxZ?: number;
  };
  attributes?: BlockAttribute[];
  dynamicProperties?: DynamicProperty[];
}

export type SpatialSortMode =
  | 'selection'
  | 'left_right_top_bottom'
  | 'top_bottom_left_right'
  | 'serpentine_lr'
  | 'serpentine_tb'
  | 'polyline';

export interface PolylineSortEntry {
  handle: string;
  dist: number;
  offset: number;
}

export interface ExcelDiffEntry {
  handle: string;
  layer: string;
  category: 'geometry' | 'attribute' | 'dynamic';
  field: string;
  oldValue: string;
  newValue: string;
}

export interface ParsedExcelImport {
  fileName: string;
  totalRows: number;
  matchedHandles: string[];
  unknownHandles: string[];
  payloadRows: Array<{
    handle: string;
    layer?: string;
    x?: number;
    y?: number;
    z?: number;
    rotationDegrees?: number;
    scaleX?: number;
    scaleY?: number;
    scaleZ?: number;
    attributes?: Record<string, string>;
    dynamicProperties?: Record<string, string>;
  }>;
  diffs: ExcelDiffEntry[];
}

export function orderInstancesSpatially(
  instances: BlockInstance[],
  sortMode: SpatialSortMode,
  rowTolerance: number,
  polylineOrdered: PolylineSortEntry[],
  reverseOrder: boolean
): BlockInstance[] {
  const tol = Number.isFinite(rowTolerance) && rowTolerance >= 0 ? rowTolerance : 0.5;
  let ordered: BlockInstance[];

  switch (sortMode) {
    case 'polyline': {
      const rankMap = new Map<string, number>();
      polylineOrdered.forEach((entry, idx) => {
        rankMap.set(entry.handle.toUpperCase(), idx);
      });
      ordered = [...instances].sort((a, b) => {
        const ra = rankMap.get(a.handle.toUpperCase()) ?? Number.MAX_SAFE_INTEGER;
        const rb = rankMap.get(b.handle.toUpperCase()) ?? Number.MAX_SAFE_INTEGER;
        if (ra !== rb) return ra - rb;
        return a.handle.localeCompare(b.handle);
      });
      break;
    }

    case 'left_right_top_bottom':
    case 'serpentine_lr': {
      const serpentine = sortMode === 'serpentine_lr';
      const byY = [...instances].sort((a, b) => (b.y - a.y) || (a.x - b.x));
      const rows: BlockInstance[][] = [];
      for (const item of byY) {
        if (rows.length === 0 || Math.abs(rows[rows.length - 1][0].y - item.y) > tol) {
          rows.push([item]);
        } else {
          rows[rows.length - 1].push(item);
        }
      }
      ordered = [];
      rows.forEach((row, idx) => {
        const sortedRow = [...row].sort((a, b) =>
          serpentine && idx % 2 === 1
            ? (b.x - a.x) || (b.y - a.y)
            : (a.x - b.x) || (b.y - a.y)
        );
        ordered.push(...sortedRow);
      });
      break;
    }

    case 'top_bottom_left_right':
    case 'serpentine_tb': {
      const serpentine = sortMode === 'serpentine_tb';
      const byX = [...instances].sort((a, b) => (a.x - b.x) || (b.y - a.y));
      const cols: BlockInstance[][] = [];
      for (const item of byX) {
        if (cols.length === 0 || Math.abs(cols[cols.length - 1][0].x - item.x) > tol) {
          cols.push([item]);
        } else {
          cols[cols.length - 1].push(item);
        }
      }
      ordered = [];
      cols.forEach((col, idx) => {
        const sortedCol = [...col].sort((a, b) =>
          serpentine && idx % 2 === 1
            ? (a.y - b.y) || (a.x - b.x)
            : (b.y - a.y) || (a.x - b.x)
        );
        ordered.push(...sortedCol);
      });
      break;
    }

    default:
      ordered = [...instances];
      break;
  }

  if (reverseOrder) {
    ordered.reverse();
  }
  return ordered;
}

function tryParseAlphabetic(value: string): number | null {
  if (!value) return null;
  let result = 0;
  for (const ch of value) {
    const upper = ch.toUpperCase();
    if (upper < 'A' || upper > 'Z') return null;
    const digit = upper.charCodeAt(0) - 65 + 1;
    result = result * 26 + digit;
  }
  return result;
}

function toAlphabetic(value: number, lowercase: boolean): string | null {
  if (!Number.isFinite(value) || value < 1) return null;
  let n = Math.trunc(value);
  const chars: string[] = [];
  while (n > 0) {
    n--;
    chars.unshift(String.fromCharCode(65 + (n % 26)));
    n = Math.floor(n / 26);
  }
  const str = chars.join('');
  return lowercase ? str.toLowerCase() : str;
}

export function computeSequenceValues(
  format: 'numeric' | 'alphabetic' | 'alphanumeric',
  startRaw: string,
  stepRaw: string,
  prefix: string,
  suffix: string,
  count: number
): { values: string[]; error?: string } {
  const start = startRaw.trim();
  const stepNum = Number(stepRaw.trim());
  if (!start) return { values: [], error: 'La valeur de départ est requise.' };
  if (!Number.isFinite(stepNum) || stepNum === 0) {
    return { values: [], error: 'Le pas doit être un nombre différent de zéro.' };
  }

  const values: string[] = [];

  if (format === 'numeric') {
    const startNum = Number(start);
    if (!Number.isFinite(startNum)) {
      return { values: [], error: 'Le départ numérique doit être un nombre valide.' };
    }
    for (let i = 0; i < count; i++) {
      const val = Number((startNum + stepNum * i).toPrecision(12));
      values.push(`${prefix}${val}${suffix}`);
    }
    return { values };
  }

  if (!Number.isInteger(stepNum)) {
    return { values: [], error: 'Pour les formats alphabétiques, le pas doit être entier.' };
  }

  if (format === 'alphabetic') {
    const startIdx = tryParseAlphabetic(start);
    if (startIdx === null) {
      return { values: [], error: 'Le départ alphabétique doit contenir uniquement A–Z.' };
    }
    const lower = start[0] >= 'a' && start[0] <= 'z';
    for (let i = 0; i < count; i++) {
      const next = toAlphabetic(startIdx + stepNum * i, lower);
      if (next === null) return { values: [], error: 'La séquence descend sous A.' };
      values.push(`${prefix}${next}${suffix}`);
    }
    return { values };
  }

  // alphanumeric
  let digitStart = start.length;
  while (digitStart > 0 && start[digitStart - 1] >= '0' && start[digitStart - 1] <= '9') {
    digitStart--;
  }
  if (digitStart < start.length) {
    const head = start.slice(0, digitStart);
    const numStr = start.slice(digitStart);
    const numStart = Number.parseInt(numStr, 10);
    for (let i = 0; i < count; i++) {
      const val = numStart + stepNum * i;
      if (val < 0) return { values: [], error: 'La séquence alphanumérique ne peut pas être négative.' };
      const padded = String(val).padStart(numStr.length, '0');
      values.push(`${prefix}${head}${padded}${suffix}`);
    }
    return { values };
  }

  let letterStart = start.length;
  while (letterStart > 0 && /[A-Za-z]/.test(start[letterStart - 1])) {
    letterStart--;
  }
  if (letterStart < start.length) {
    const head = start.slice(0, letterStart);
    const tail = start.slice(letterStart);
    const alphaStart = tryParseAlphabetic(tail);
    if (alphaStart === null) {
      return { values: [], error: 'Modèle alphanumérique invalide.' };
    }
    const lower = tail[0] >= 'a' && tail[0] <= 'z';
    for (let i = 0; i < count; i++) {
      const next = toAlphabetic(alphaStart + stepNum * i, lower);
      if (next === null) return { values: [], error: 'La séquence descend sous A.' };
      values.push(`${prefix}${head}${next}${suffix}`);
    }
    return { values };
  }

  return { values: [], error: 'Le modèle alphanumérique doit finir par des chiffres ou lettres A–Z.' };
}

export function exportInstancesWorkbookBrowser(
  blockName: string,
  activeFile: string,
  instances: BlockInstance[],
  attributeTags: string[],
  dynamicPropNames: string[]
): string {
  const rows = instances.map((instance) => {
    const attrMap = new Map(
      (instance.attributes || []).map((a) => [a.tag.toUpperCase(), a.text ?? ''])
    );
    const dynMap = new Map(
      (instance.dynamicProperties || []).map((d) => [d.name.toLowerCase(), d.value ?? ''])
    );

    const record: Record<string, string | number> = {
      Handle: instance.handle,
      Bloc: blockName,
      Calque: instance.layer,
      X: Number(instance.x.toFixed(6)),
      Y: Number(instance.y.toFixed(6)),
      Z: Number(instance.z.toFixed(6)),
      'Rotation (degrés)': Number(((instance.rotation * 180) / Math.PI).toFixed(6)),
      'Échelle X': Number(instance.scaleX.toFixed(6)),
      'Échelle Y': Number(instance.scaleY.toFixed(6)),
      'Échelle Z': Number(instance.scaleZ.toFixed(6)),
    };

    for (const tag of attributeTags) {
      record[`ATTR:${tag}`] = attrMap.get(tag.toUpperCase()) ?? '';
    }
    for (const propName of dynamicPropNames) {
      record[`DYN:${propName}`] = dynMap.get(propName.toLowerCase()) ?? '';
    }
    return record;
  });

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(rows);
  const headers = rows.length > 0 ? Object.keys(rows[0]) : ['Handle'];
  ws['!cols'] = headers.map((header) => {
    const maxLen = rows.reduce(
      (acc, r) => Math.max(acc, String(r[header] ?? '').length),
      header.length
    );
    return { wch: Math.min(Math.max(maxLen + 3, 12), 40) };
  });
  XLSX.utils.book_append_sheet(wb, ws, 'Occurrences');

  const summarySheet = XLSX.utils.aoa_to_sheet([
    ['Dessin', activeFile],
    ['Bloc', blockName],
    ['Occurrences exportées', instances.length],
    ['Attributs (ATTR:*)', attributeTags.length],
    ['Paramètres dynamiques (DYN:*)', dynamicPropNames.length],
  ]);
  summarySheet['!cols'] = [{ wch: 28 }, { wch: 48 }];
  XLSX.utils.book_append_sheet(wb, summarySheet, 'Résumé');

  const safeName = blockName.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 60) || 'bloc';
  const fileName = `${safeName}_occurrences.xlsx`;
  XLSX.writeFile(wb, fileName);
  return fileName;
}

function normalizeCellText(val: unknown): string {
  if (val === null || val === undefined) return '';
  const text = String(val);
  // Strip openpyxl formula-escape prefix if user kept it
  if (text.startsWith("'") && text.length > 1 && ['=', '+', '-', '@'].includes(text[1])) {
    return text.slice(1);
  }
  return text;
}

function parseOptionalNumber(val: unknown): number | undefined {
  if (val === null || val === undefined || val === '') return undefined;
  if (typeof val === 'number') return Number.isFinite(val) ? val : undefined;
  const cleaned = String(val).trim().replace(',', '.');
  if (!cleaned) return undefined;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : undefined;
}

export function parseImportedExcelBuffer(
  fileName: string,
  buffer: ArrayBuffer,
  instances: BlockInstance[],
  availableAttrTags: string[],
  availableDynNames: string[]
): ParsedExcelImport {
  const wb = XLSX.read(buffer, { type: 'array' });
  const sheetName = wb.SheetNames.includes('Occurrences') ? 'Occurrences' : wb.SheetNames[0];
  if (!sheetName) {
    throw new Error('Le classeur Excel ne contient aucune feuille exploitable.');
  }
  const sheet = wb.Sheets[sheetName];
  const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });
  if (rawRows.length === 0) {
    throw new Error('La feuille Excel ne contient aucune ligne de données.');
  }

  const instanceByHandle = new Map(
    instances.map((inst) => [inst.handle.trim().toUpperCase(), inst])
  );
  const attrTagMap = new Map(availableAttrTags.map((t) => [t.toUpperCase(), t]));
  const dynNameMap = new Map(availableDynNames.map((n) => [n.toLowerCase(), n]));

  const matchedHandles: string[] = [];
  const unknownHandles: string[] = [];
  const payloadRows: ParsedExcelImport['payloadRows'] = [];
  const diffs: ExcelDiffEntry[] = [];

  for (const rawRow of rawRows) {
    const colByLower = new Map<string, { originalKey: string; value: unknown }>();
    for (const [k, v] of Object.entries(rawRow)) {
      colByLower.set(k.trim().toLowerCase(), { originalKey: k.trim(), value: v });
    }

    const handle = normalizeCellText(colByLower.get('handle')?.value).trim();
    if (!handle) continue;

    const existing = instanceByHandle.get(handle.toUpperCase());
    if (!existing) {
      unknownHandles.push(handle);
      continue;
    }

    matchedHandles.push(existing.handle);
    const payload: ParsedExcelImport['payloadRows'][number] = {
      handle: existing.handle,
    };

    const layerCell = colByLower.get('calque') ?? colByLower.get('layer');
    if (layerCell) {
      const nextLayer = normalizeCellText(layerCell.value).trim();
      if (nextLayer && nextLayer !== existing.layer) {
        payload.layer = nextLayer;
        diffs.push({
          handle: existing.handle,
          layer: existing.layer,
          category: 'geometry',
          field: 'Calque',
          oldValue: existing.layer,
          newValue: nextLayer,
        });
      }
    }

    const existingRotDeg = (existing.rotation * 180) / Math.PI;
    const numericFields: Array<{
      keys: string[];
      prop: 'x' | 'y' | 'z' | 'rotationDegrees' | 'scaleX' | 'scaleY' | 'scaleZ';
      label: string;
      current: number;
    }> = [
      { keys: ['x'], prop: 'x', label: 'X', current: existing.x },
      { keys: ['y'], prop: 'y', label: 'Y', current: existing.y },
      { keys: ['z'], prop: 'z', label: 'Z', current: existing.z },
      { keys: ['rotation (degrés)', 'rotation (°)', 'rotationdegrees', 'rotation'], prop: 'rotationDegrees', label: 'Rotation °', current: existingRotDeg },
      { keys: ['échelle x', 'echelle x', 'scalex'], prop: 'scaleX', label: 'Échelle X', current: existing.scaleX },
      { keys: ['échelle y', 'echelle y', 'scaley'], prop: 'scaleY', label: 'Échelle Y', current: existing.scaleY },
      { keys: ['échelle z', 'echelle z', 'scalez'], prop: 'scaleZ', label: 'Échelle Z', current: existing.scaleZ },
    ];

    for (const nf of numericFields) {
      const found = nf.keys.map((k) => colByLower.get(k)).find(Boolean);
      if (!found) continue;
      const num = parseOptionalNumber(found.value);
      if (num === undefined) continue;
      if (Math.abs(num - nf.current) > 1e-4) {
        payload[nf.prop] = num;
        diffs.push({
          handle: existing.handle,
          layer: existing.layer,
          category: 'geometry',
          field: nf.label,
          oldValue: Number(nf.current.toFixed(4)).toString(),
          newValue: Number(num.toFixed(4)).toString(),
        });
      }
    }

    const currentAttrs = new Map(
      (existing.attributes || []).map((a) => [a.tag.toUpperCase(), a])
    );
    const currentDyns = new Map(
      (existing.dynamicProperties || []).map((d) => [d.name.toLowerCase(), d])
    );

    const attrUpdates: Record<string, string> = {};
    const dynUpdates: Record<string, string> = {};

    for (const [keyRaw, val] of Object.entries(rawRow)) {
      const key = keyRaw.trim();
      const upper = key.toUpperCase();
      const lower = key.toLowerCase();

      if (upper.startsWith('ATTR:')) {
        const tag = key.slice(5).trim();
        if (!tag) continue;
        const existingAttr = currentAttrs.get(tag.toUpperCase());
        const nextText = normalizeCellText(val);
        if (existingAttr && (existingAttr.text ?? '') !== nextText) {
          attrUpdates[existingAttr.tag] = nextText;
          diffs.push({
            handle: existing.handle,
            layer: existing.layer,
            category: 'attribute',
            field: `ATTR:${existingAttr.tag}`,
            oldValue: existingAttr.text ?? '',
            newValue: nextText,
          });
        }
      } else if (upper.startsWith('DYN:')) {
        const propName = key.slice(4).trim();
        if (!propName) continue;
        const existingDyn = currentDyns.get(propName.toLowerCase());
        const nextText = normalizeCellText(val).trim();
        if (existingDyn && !existingDyn.readOnly && (existingDyn.value ?? '') !== nextText && nextText !== '') {
          dynUpdates[existingDyn.name] = nextText;
          diffs.push({
            handle: existing.handle,
            layer: existing.layer,
            category: 'dynamic',
            field: `DYN:${existingDyn.name}`,
            oldValue: existingDyn.value ?? '',
            newValue: nextText,
          });
        }
      } else if (
        !['handle', 'bloc', 'calque', 'layer', 'x', 'y', 'z', 'rotation (degrés)', 'rotation (°)', 'rotationdegrees', 'rotation', 'échelle x', 'echelle x', 'scalex', 'échelle y', 'echelle y', 'scaley', 'échelle z', 'echelle z', 'scalez'].includes(lower)
      ) {
        const matchedAttrTag = attrTagMap.get(upper);
        const matchedDynName = dynNameMap.get(lower);
        if (matchedAttrTag) {
          const existingAttr = currentAttrs.get(upper);
          const nextText = normalizeCellText(val);
          if (existingAttr && (existingAttr.text ?? '') !== nextText) {
            attrUpdates[existingAttr.tag] = nextText;
            diffs.push({
              handle: existing.handle,
              layer: existing.layer,
              category: 'attribute',
              field: `ATTR:${existingAttr.tag}`,
              oldValue: existingAttr.text ?? '',
              newValue: nextText,
            });
          }
        } else if (matchedDynName) {
          const existingDyn = currentDyns.get(lower);
          const nextText = normalizeCellText(val).trim();
          if (existingDyn && !existingDyn.readOnly && (existingDyn.value ?? '') !== nextText && nextText !== '') {
            dynUpdates[existingDyn.name] = nextText;
            diffs.push({
              handle: existing.handle,
              layer: existing.layer,
              category: 'dynamic',
              field: `DYN:${existingDyn.name}`,
              oldValue: existingDyn.value ?? '',
              newValue: nextText,
            });
          }
        }
      }
    }

    if (Object.keys(attrUpdates).length > 0) payload.attributes = attrUpdates;
    if (Object.keys(dynUpdates).length > 0) payload.dynamicProperties = dynUpdates;

    if (
      payload.layer !== undefined
      || payload.x !== undefined
      || payload.y !== undefined
      || payload.z !== undefined
      || payload.rotationDegrees !== undefined
      || payload.scaleX !== undefined
      || payload.scaleY !== undefined
      || payload.scaleZ !== undefined
      || payload.attributes
      || payload.dynamicProperties
    ) {
      payloadRows.push(payload);
    }
  }

  return {
    fileName,
    totalRows: rawRows.length,
    matchedHandles,
    unknownHandles,
    payloadRows,
    diffs,
  };
}
