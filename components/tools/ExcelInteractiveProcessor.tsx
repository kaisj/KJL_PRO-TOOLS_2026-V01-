import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import {
  FileSpreadsheet,
  Upload,
  Download,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  Settings2,
  Plus,
  Trash2,
  Play,
  Undo2,
  Redo2,
  Box,
  Type as TypeIcon,
  Layers,
  Crosshair,
  RefreshCw,
  CheckSquare,
  Square,
  ZoomIn,
  Sliders,
} from 'lucide-react';
import { CADService } from '../../bridge';
import { useToast } from '../ToastContext';
import { readCachedJSON, writeCachedJSON } from '../../utils/localCache';
import { workspaceStore } from '../../utils/workspaceStore';
import BlockThumbnail from '../BlockThumbnail';
import BlockNameSelector, { SelectableBlockItem } from './BlockNameSelector';
import LayerComboSelector, { SelectableLayerItem } from './LayerComboSelector';
import CadColorControl from '../shared/CadColorControl';
import * as XLSX from 'xlsx';

interface ExcelInteractiveProcessorProps {
  activeFile?: string;
  isConnected?: boolean;
  isActive?: boolean;
}

interface ParsedRow {
  id: string;
  selected: boolean;
  data: Record<string, unknown>;
  overrideBlock?: string;
  overrideText?: string;
  overrideColor?: string;
}

type ColumnRole =
  | 'x'
  | 'y'
  | 'z'
  | 'text'
  | 'block'
  | 'layer'
  | 'rotation'
  | 'scale'
  | 'color'
  | 'height';

type ColumnMapping = Record<ColumnRole, string>;

interface BlockTypeConfig {
  targetBlock: string;
  layer: string;
  color: string;
  rotation: number;
  scale: number;
}

interface RowHandleBundle {
  blockHandle?: string;
  textHandle?: string;
  pointHandle?: string;
}

interface ImplantationResult {
  imported: number;
  layersCreated: number;
  blocksCreated: number;
  textsCreated: number;
  pointsCreated: number;
  updatedCount?: number;
  deletedCount?: number;
  handles: Array<{ kind: 'Bloc' | 'Texte' | 'Point'; handle: string }>;
  errors: string[];
}

interface ImplantationSnapshot {
  rows: ParsedRow[];
  mapping: ColumnMapping;
  enableBlocks: boolean;
  enableTexts: boolean;
  enablePoints: boolean;
  blockMode: 'single' | 'multi';
  singleBlockName: string;
  uniformBlockConfig: boolean;
  blockLayer: string;
  blockNewLayerColor: string;
  blockColor: string;
  blockRotation: number;
  blockScale: number;
  useRotationColumn: boolean;
  useScaleColumn: boolean;
  useLayerColumnForBlocks: boolean;
  useColorColumnForBlocks: boolean;
  multiBlockMappings: Record<string, BlockTypeConfig>;
  textMode: 'column' | 'template';
  textColumn: string;
  textTemplate: string;
  textLayer: string;
  textNewLayerColor: string;
  textColor: string;
  textHeight: number;
  textRotation: number;
  textStyle: string;
  textAlignment: 'Left' | 'Center' | 'MiddleCenter';
  textOffsetX: number;
  textOffsetY: number;
  pointLayer: string;
  pointNewLayerColor: string;
  pointColor: string;
  cadActive: boolean;
}

interface HistoryState {
  past: ImplantationSnapshot[];
  present: ImplantationSnapshot;
  future: ImplantationSnapshot[];
}

const MAX_HISTORY = 50;

const EMPTY_MAPPING: ColumnMapping = {
  x: '',
  y: '',
  z: '',
  text: '',
  block: '',
  layer: '',
  rotation: '',
  scale: '',
  color: '',
  height: '',
};

const INITIAL_SNAPSHOT: ImplantationSnapshot = {
  rows: [],
  mapping: { ...EMPTY_MAPPING },
  enableBlocks: true,
  enableTexts: true,
  enablePoints: false,
  blockMode: 'single',
  singleBlockName: '',
  uniformBlockConfig: true,
  blockLayer: 'KJL_BLOCS',
  blockNewLayerColor: '3',
  blockColor: 'ByLayer',
  blockRotation: 0,
  blockScale: 1.0,
  useRotationColumn: true,
  useScaleColumn: true,
  useLayerColumnForBlocks: false,
  useColorColumnForBlocks: false,
  multiBlockMappings: {},
  textMode: 'column',
  textColumn: '',
  textTemplate: 'PT-{N}',
  textLayer: 'KJL_TEXTES',
  textNewLayerColor: '2',
  textColor: 'ByLayer',
  textHeight: 2.5,
  textRotation: 0,
  textStyle: 'Standard',
  textAlignment: 'MiddleCenter',
  textOffsetX: 0,
  textOffsetY: 0,
  pointLayer: 'KJL_POINTS',
  pointNewLayerColor: '1',
  pointColor: 'ByLayer',
  cadActive: false,
};

function parseCadNumber(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  let str = String(raw).trim();
  if (!str) return null;
  str = str.replace(/[\s\u00A0\u202F]+/g, '');
  // Strip optional trailing CAD measurement/angle units when the value is strictly numeric otherwise
  str = str.replace(/(?:mm|cm|dm|km|m|deg|gr|gon|°)$/i, '');
  if (!str) return null;
  if (str.includes(',') && !str.includes('.')) {
    str = str.replace(',', '.');
  } else if (str.includes(',') && str.includes('.')) {
    const lastComma = str.lastIndexOf(',');
    const lastDot = str.lastIndexOf('.');
    if (lastComma > lastDot) {
      str = str.replace(/\./g, '').replace(',', '.');
    } else {
      str = str.replace(/,/g, '');
    }
  }
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(str)) return null;
  const num = Number(str);
  return Number.isFinite(num) ? num : null;
}

function normalizeHeaderToken(header: string): string {
  return header
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function autoDetectColumnMapping(headers: string[]): ColumnMapping {
  const mapping: ColumnMapping = { ...EMPTY_MAPPING };
  const findCol = (exactCandidates: string[], partialCandidates: string[] = []): string => {
    for (const h of headers) {
      const norm = normalizeHeaderToken(h);
      if (exactCandidates.includes(norm)) return h;
    }
    for (const h of headers) {
      const norm = normalizeHeaderToken(h);
      if (partialCandidates.some((p) => norm.includes(p))) return h;
    }
    return '';
  };

  mapping.x = findCol(['x', 'est', 'east', 'easting', 'coordx', 'xcoord', 'px']);
  mapping.y = findCol(['y', 'nord', 'north', 'northing', 'coordy', 'ycoord', 'py']);
  mapping.z = findCol(['z', 'alt', 'altitude', 'elev', 'elevation', 'cote', 'pz']);
  mapping.block = findCol(
    ['bloc', 'block', 'blockname', 'symbole', 'symbol'],
    ['bloc', 'symbole', 'equipement', 'type']
  );
  mapping.text = findCol(
    ['texte', 'text', 'label', 'libelle', 'nom', 'name', 'code', 'id', 'num', 'numero', 'designation'],
    ['texte', 'libelle', 'design', 'desc', 'comment', 'matricule', 'repere']
  );
  mapping.layer = findCol(['calque', 'layer', 'layername']);
  mapping.rotation = findCol(['rotation', 'rot', 'angle', 'orient', 'orientation']);
  mapping.scale = findCol(['scale', 'echelle', 'facteur']);
  mapping.color = findCol(['color', 'couleur', 'aci']);
  mapping.height = findCol(['height', 'hauteur', 'htexte', 'textheight']);
  return mapping;
}

function parseDelimitedLine(line: string, delimiter: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      out.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out.map((s) => s.trim());
}

function parseCsvSmart(text: string): unknown[][] {
  const clean = text.replace(/^\uFEFF/, '');
  const lines = clean.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length === 0) return [];
  const sample = lines.slice(0, 5).join('\n');
  const counts = {
    ';': (sample.match(/;/g) || []).length,
    '\t': (sample.match(/\t/g) || []).length,
    ',': (sample.match(/,/g) || []).length,
  };
  let delimiter = ',';
  if (counts[';'] >= counts[','] && counts[';'] > 0) delimiter = ';';
  else if (counts['\t'] > counts[','] && counts['\t'] > counts[';']) delimiter = '\t';
  return lines.map((line) => parseDelimitedLine(line, delimiter));
}

function normalizeDrawingBlocks(raw: unknown): SelectableBlockItem[] {
  if (!Array.isArray(raw)) return [];
  const byName = new Map<string, SelectableBlockItem>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const name = String(rec.name ?? '').trim();
    if (!name || name.startsWith('*') || rec.isXrefContent) continue;
    if (!byName.has(name)) {
      byName.set(name, {
        name,
        count: typeof rec.count === 'number' ? rec.count : undefined,
        type: rec.type === 'Dynamic' ? 'Dynamic' : 'Static',
      });
    }
  }
  return Array.from(byName.values()).sort((a, b) => a.name.localeCompare(b.name));
}

function normalizeLayers(raw: unknown): SelectableLayerItem[] {
  if (!Array.isArray(raw)) return [];
  const out: SelectableLayerItem[] = [];
  for (const item of raw) {
    if (typeof item === 'string' && item.trim()) {
      out.push({ name: item.trim(), color: '7', visible: true });
    } else if (item && typeof item === 'object') {
      const rec = item as Record<string, unknown>;
      const name = String(rec.name ?? '').trim();
      if (!name) continue;
      out.push({
        name,
        color: rec.color !== undefined ? String(rec.color) : '7',
        linetype: typeof rec.linetype === 'string' ? rec.linetype : undefined,
        visible: rec.visible !== false,
        isFrozen: Boolean(rec.isFrozen),
      });
    }
  }
  return out;
}

function resolveSnapshotPreview(
  snap: ImplantationSnapshot,
  drawingBlockMap: Map<string, string>
) {
  const {
    rows,
    mapping,
    blockMode,
    singleBlockName,
    multiBlockMappings,
    uniformBlockConfig,
    useLayerColumnForBlocks,
    useColorColumnForBlocks,
    useRotationColumn,
    useScaleColumn,
    blockLayer,
    blockColor,
    blockRotation,
    blockScale,
    textMode,
    textColumn,
    textTemplate,
    textLayer,
    textHeight,
  } = snap;

  // Determine effective uniform mode for this snapshot
  let activeTargetsCount = 0;
  if (blockMode === 'single') {
    activeTargetsCount = singleBlockName.trim() ? 1 : 0;
  } else if (mapping.block) {
    const targetSet = new Set<string>();
    for (const r of rows) {
      if (!r.selected) continue;
      const rawKey = String(r.data[mapping.block] ?? '').trim() || '(Sans valeur)';
      const cfgTarget = multiBlockMappings[rawKey]?.targetBlock?.trim();
      const autoMatch =
        rawKey !== '(Sans valeur)'
          ? drawingBlockMap.get(rawKey.toLowerCase()) || rawKey
          : '';
      const resolved = cfgTarget || autoMatch;
      if (resolved) targetSet.add(resolved);
    }
    activeTargetsCount = targetSet.size;
  }
  const effectiveUniform = blockMode === 'single' || uniformBlockConfig || activeTargetsCount <= 1;

  return rows.map((row, idx) => {
    const x = mapping.x ? parseCadNumber(row.data[mapping.x]) : null;
    const y = mapping.y ? parseCadNumber(row.data[mapping.y]) : null;
    const z = mapping.z ? parseCadNumber(row.data[mapping.z]) ?? 0 : 0;
    const coordsValid = x !== null && y !== null;

    const excelTypeKey = mapping.block
      ? String(row.data[mapping.block] ?? '').trim() || '(Sans valeur)'
      : '(Sans valeur)';
    const typeCfg = multiBlockMappings[excelTypeKey];

    let resolvedBlock = '';
    if (row.overrideBlock && row.overrideBlock.trim()) {
      resolvedBlock = row.overrideBlock.trim();
    } else if (blockMode === 'single') {
      if (singleBlockName.trim()) {
        resolvedBlock = singleBlockName.trim();
      } else if (excelTypeKey !== '(Sans valeur)') {
        resolvedBlock = drawingBlockMap.get(excelTypeKey.toLowerCase()) || excelTypeKey;
      }
    } else {
      resolvedBlock = typeCfg?.targetBlock?.trim() || '';
      if (!resolvedBlock && excelTypeKey !== '(Sans valeur)') {
        resolvedBlock = drawingBlockMap.get(excelTypeKey.toLowerCase()) || excelTypeKey;
      }
    }

    const rowExcelLayer = mapping.layer ? String(row.data[mapping.layer] ?? '').trim() : '';
    const rowExcelRot = mapping.rotation ? parseCadNumber(row.data[mapping.rotation]) : null;
    const rowExcelScale = mapping.scale ? parseCadNumber(row.data[mapping.scale]) : null;
    const rowExcelColor = mapping.color ? String(row.data[mapping.color] ?? '').trim() : '';
    const rowExcelHeight = mapping.height ? parseCadNumber(row.data[mapping.height]) : null;

    const resolvedBlockLayer =
      useLayerColumnForBlocks && rowExcelLayer
        ? rowExcelLayer
        : effectiveUniform
          ? blockLayer.trim() || '0'
          : typeCfg?.layer?.trim() || blockLayer.trim() || '0';

    const resolvedBlockColor =
      row.overrideColor && row.overrideColor.trim()
        ? row.overrideColor.trim()
        : useColorColumnForBlocks && rowExcelColor
          ? rowExcelColor
          : effectiveUniform
            ? blockColor
            : typeCfg?.color || blockColor;

    const resolvedBlockRotation =
      useRotationColumn && rowExcelRot !== null
        ? rowExcelRot
        : effectiveUniform
          ? blockRotation
          : typeCfg?.rotation ?? blockRotation;

    const resolvedBlockScale =
      useScaleColumn && rowExcelScale !== null && rowExcelScale !== 0
        ? rowExcelScale
        : effectiveUniform
          ? blockScale
          : typeCfg?.scale ?? blockScale;

    let resolvedText = '';
    if (row.overrideText !== undefined) {
      resolvedText = row.overrideText.trim();
    } else if (textMode === 'column') {
      const col = textColumn || mapping.text;
      resolvedText = col ? String(row.data[col] ?? '').trim() : '';
    } else {
      const colVal =
        textColumn || mapping.text
          ? String(row.data[textColumn || mapping.text] ?? '').trim()
          : '';
      const blocVal = mapping.block ? String(row.data[mapping.block] ?? '').trim() : '';
      resolvedText = textTemplate
        .replace(/\{N\}/gi, String(idx + 1))
        .replace(/\{COL\}/gi, colVal)
        .replace(/\{TEXTE\}/gi, colVal)
        .replace(/\{BLOC\}/gi, blocVal)
        .replace(/\{X\}/gi, x !== null ? String(x) : '')
        .replace(/\{Y\}/gi, y !== null ? String(y) : '')
        .replace(/\{Z\}/gi, String(z))
        .replace(/\{COL:([^}]+)\}/gi, (_, cName) => String(row.data[cName.trim()] ?? '').trim());
    }

    const resolvedTextLayer = textLayer.trim() || '0';
    const resolvedTextHeight =
      rowExcelHeight !== null && rowExcelHeight > 0 ? rowExcelHeight : textHeight;

    return {
      row,
      index: idx,
      x,
      y,
      z,
      coordsValid,
      excelTypeKey,
      resolvedBlock,
      blockExistsInDrawing: resolvedBlock ? drawingBlockMap.has(resolvedBlock.toLowerCase()) : false,
      resolvedBlockLayer,
      resolvedBlockColor,
      resolvedBlockRotation,
      resolvedBlockScale,
      resolvedText,
      resolvedTextLayer,
      resolvedTextHeight,
    };
  });
}

function buildCadSyncPayload(
  snap: ImplantationSnapshot,
  drawingBlockMap: Map<string, string>,
  existingLayerSet: Set<string>,
  currentHandles: Record<string, RowHandleBundle>
) {
  const preview = resolveSnapshotPreview(snap, drawingBlockMap);
  const activeItems = preview.filter((i) => i.row.selected && i.coordsValid);

  const blocks = snap.enableBlocks ? activeItems.filter((i) => Boolean(i.resolvedBlock)) : [];
  const texts = snap.enableTexts ? activeItems.filter((i) => Boolean(i.resolvedText)) : [];
  const points = snap.enablePoints ? activeItems : [];

  const layersNeeded = new Map<string, string>();
  const registerLayer = (layerName: string, color: string) => {
    const clean = layerName.trim();
    if (!clean || clean === '0' || existingLayerSet.has(clean.toLowerCase())) return;
    if (!layersNeeded.has(clean)) layersNeeded.set(clean, color || '7');
  };
  for (const b of blocks) registerLayer(b.resolvedBlockLayer, snap.blockNewLayerColor);
  for (const t of texts) registerLayer(t.resolvedTextLayer, snap.textNewLayerColor);
  for (const _p of points) registerLayer(snap.pointLayer, snap.pointNewLayerColor);

  const desiredBlockIds = new Set(blocks.map((b) => b.row.id));
  const desiredTextIds = new Set(texts.map((t) => t.row.id));
  const desiredPointIds = new Set(points.map((p) => p.row.id));

  const deleteHandles: string[] = [];
  for (const [rowId, bundle] of Object.entries(currentHandles)) {
    if (bundle.blockHandle && !desiredBlockIds.has(rowId)) deleteHandles.push(bundle.blockHandle);
    if (bundle.textHandle && !desiredTextIds.has(rowId)) deleteHandles.push(bundle.textHandle);
    if (bundle.pointHandle && !desiredPointIds.has(rowId)) deleteHandles.push(bundle.pointHandle);
  }

  return {
    layers: Array.from(layersNeeded.entries()).map(([name, color]) => ({
      name,
      color: color === 'ByLayer' || color === 'ByBlock' ? '7' : color,
      linetype: 'CONTINUOUS',
      visible: true,
    })),
    deleteHandles,
    blocks: blocks.map((item) => ({
      rowId: item.row.id,
      handle: currentHandles[item.row.id]?.blockHandle || '',
      name: item.resolvedBlock,
      x: item.x!,
      y: item.y!,
      z: item.z,
      layer: item.resolvedBlockLayer,
      color: item.resolvedBlockColor,
      rotation: item.resolvedBlockRotation,
      scale: item.resolvedBlockScale,
    })),
    texts: texts.map((item) => ({
      rowId: item.row.id,
      handle: currentHandles[item.row.id]?.textHandle || '',
      text: item.resolvedText,
      x: item.x! + snap.textOffsetX,
      y: item.y! + snap.textOffsetY,
      z: item.z,
      layer: item.resolvedTextLayer,
      height: item.resolvedTextHeight,
      rotation: snap.textRotation,
      style: snap.textStyle,
      alignment: snap.textAlignment,
      color: snap.textColor,
    })),
    points: points.map((item) => ({
      rowId: item.row.id,
      handle: currentHandles[item.row.id]?.pointHandle || '',
      x: item.x!,
      y: item.y!,
      z: item.z,
      layer: snap.pointLayer.trim() || '0',
      color: snap.pointColor,
    })),
  };
}

function computeCadDigest(
  snap: ImplantationSnapshot,
  drawingBlockMap: Map<string, string>
): string {
  const preview = resolveSnapshotPreview(snap, drawingBlockMap);
  const validRows = preview
    .filter((i) => i.row.selected && i.coordsValid)
    .map((i) => ({
      id: i.row.id,
      x: i.x,
      y: i.y,
      z: i.z,
      b: snap.enableBlocks ? i.resolvedBlock : '',
      bl: snap.enableBlocks ? i.resolvedBlockLayer : '',
      bc: snap.enableBlocks ? i.resolvedBlockColor : '',
      br: snap.enableBlocks ? i.resolvedBlockRotation : 0,
      bs: snap.enableBlocks ? i.resolvedBlockScale : 1,
      t: snap.enableTexts ? i.resolvedText : '',
      tl: snap.enableTexts ? i.resolvedTextLayer : '',
      th: snap.enableTexts ? i.resolvedTextHeight : 0,
    }));
  return JSON.stringify({
    validRows,
    eb: snap.enableBlocks,
    et: snap.enableTexts,
    ep: snap.enablePoints,
    tr: snap.textRotation,
    ts: snap.textStyle,
    ta: snap.textAlignment,
    tc: snap.textColor,
    tox: snap.textOffsetX,
    toy: snap.textOffsetY,
    pl: snap.pointLayer,
    pc: snap.pointColor,
    blc: snap.blockNewLayerColor,
    tlc: snap.textNewLayerColor,
    plc: snap.pointNewLayerColor,
  });
}

function collectAllHandles(map: Record<string, RowHandleBundle>): string[] {
  const handles: string[] = [];
  for (const bundle of Object.values(map)) {
    if (bundle.blockHandle) handles.push(bundle.blockHandle);
    if (bundle.textHandle) handles.push(bundle.textHandle);
    if (bundle.pointHandle) handles.push(bundle.pointHandle);
  }
  return Array.from(new Set(handles));
}

const ExcelInteractiveProcessor: React.FC<ExcelInteractiveProcessorProps> = ({
  activeFile = '',
  isConnected = false,
  isActive = false,
}) => {
  const { addToast } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [activeTab, setActiveTab] = useState<'import' | 'export'>('import');
  const [isParsing, setIsParsing] = useState(false);
  const [isImplanting, setIsImplanting] = useState(false);
  const [isLiveUpdating, setIsLiveUpdating] = useState(false);
  const [isDeletingCad, setIsDeletingCad] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [isRefreshingBlocks, setIsRefreshingBlocks] = useState(false);
  const [isPickingCadBlock, setIsPickingCadBlock] = useState(false);
  const [isRefreshingLayers, setIsRefreshingLayers] = useState(false);

  // Source File Metadata
  const [fileName, setFileName] = useState('');
  const [workbookRef, setWorkbookRef] = useState<XLSX.WorkBook | null>(null);
  const [sheetNames, setSheetNames] = useState<string[]>([]);
  const [activeSheet, setActiveSheet] = useState('');
  const [columns, setColumns] = useState<string[]>([]);
  const [rowSearch, setRowSearch] = useState('');

  // Undo / Redo History State
  const [history, setHistory] = useState<HistoryState>({
    past: [],
    present: INITIAL_SNAPSHOT,
    future: [],
  });
  const historyRef = useRef<HistoryState>(history);
  historyRef.current = history;

  const lastCoalesceRef = useRef<{ key: string; at: number }>({ key: '', at: 0 });
  const present = history.present;

  // Live AutoCAD Handle Tracking
  const [implantedByRowId, setImplantedByRowId] = useState<Record<string, RowHandleBundle>>({});
  const implantedRef = useRef<Record<string, RowHandleBundle>>({});
  implantedRef.current = implantedByRowId;
  const [lastSyncedDigest, setLastSyncedDigest] = useState<string>('');

  // CAD Context from Existing App State (BlockManager, BlockCounter, LayerManager)
  const [drawingBlocks, setDrawingBlocks] = useState<SelectableBlockItem[]>([]);
  const [drawingLayers, setDrawingLayers] = useState<SelectableLayerItem[]>([]);
  const [textStyles, setTextStyles] = useState<string[]>(['Standard']);
  const [bmSelectedBlocks, setBmSelectedBlocks] = useState<string[]>([]);
  const [bmActiveBlock, setBmActiveBlock] = useState<string | null>(null);

  // Results & Export State
  const [lastResult, setLastResult] = useState<ImplantationResult | null>(null);
  const [exportCadType, setExportCadType] = useState<'all' | 'layers' | 'blocks' | 'coordinates'>('all');
  const [exportCadFormat, setExportCadFormat] = useState<'xlsx' | 'csv'>('xlsx');
  const [exportSheetFormat, setExportSheetFormat] = useState<'xlsx' | 'csv'>('xlsx');

  const cacheSuffix = activeFile || 'default';
  const isBusyCad = isImplanting || isLiveUpdating || isDeletingCad;

  const commitSnapshot = useCallback(
    (
      updater: (prev: ImplantationSnapshot) => ImplantationSnapshot,
      options?: { coalesceKey?: string; recordHistory?: boolean }
    ) => {
      const recordHistory = options?.recordHistory !== false;
      const coalesceKey = options?.coalesceKey || '';
      const now = Date.now();
      const canCoalesce =
        Boolean(coalesceKey) &&
        lastCoalesceRef.current.key === coalesceKey &&
        now - lastCoalesceRef.current.at < 550;

      if (coalesceKey) {
        lastCoalesceRef.current = { key: coalesceKey, at: now };
      } else {
        lastCoalesceRef.current = { key: '', at: 0 };
      }

      setHistory((prev) => {
        const nextPresent = updater(prev.present);
        if (nextPresent === prev.present) return prev;
        if (!recordHistory || canCoalesce) {
          return {
            past: prev.past,
            present: nextPresent,
            future: [],
          };
        }
        const nextPast = [...prev.past, prev.present];
        if (nextPast.length > MAX_HISTORY) {
          nextPast.shift();
        }
        return {
          past: nextPast,
          present: nextPresent,
          future: [],
        };
      });
    },
    []
  );

  // Sync BlockManager Selection & Workspace Cached Inventory
  const hydrateFromExistingCaches = useCallback(() => {
    const wsState = workspaceStore.getState();
    const matchesWs = !activeFile || wsState.cadFileName === activeFile;

    const defs =
      (matchesWs ? workspaceStore.getSection('blockDefinitions') : undefined) ??
      readCachedJSON<unknown[]>(`kjl_opt_block_defs_${cacheSuffix}`);
    const counter =
      (matchesWs ? workspaceStore.getSection('blockCounter') : undefined) ??
      readCachedJSON<unknown[]>(`kjl_opt_block_list_${cacheSuffix}`);

    const mergedBlocks = new Map<string, SelectableBlockItem>();
    for (const item of normalizeDrawingBlocks(defs)) {
      mergedBlocks.set(item.name, item);
    }
    for (const item of normalizeDrawingBlocks(counter)) {
      const existing = mergedBlocks.get(item.name);
      if (existing) {
        if (item.count !== undefined) existing.count = item.count;
      } else {
        mergedBlocks.set(item.name, item);
      }
    }
    setDrawingBlocks(Array.from(mergedBlocks.values()).sort((a, b) => a.name.localeCompare(b.name)));

    const layersData =
      (matchesWs ? workspaceStore.getSection('layers') : undefined) ??
      readCachedJSON<unknown[]>(`kjl_opt_layers_${cacheSuffix}`);
    setDrawingLayers(normalizeLayers(layersData));

    const sel = workspaceStore.getSelectedBlocks();
    setBmSelectedBlocks(sel.names);
    setBmActiveBlock(sel.activeBlock);
  }, [activeFile, cacheSuffix]);

  useEffect(() => {
    hydrateFromExistingCaches();
  }, [hydrateFromExistingCaches, isActive]);

  useEffect(() => {
    const onSelectionSync = (ev: Event) => {
      const detail = (ev as CustomEvent).detail;
      if (!detail) return;
      setBmSelectedBlocks(Array.isArray(detail.names) ? detail.names : []);
      setBmActiveBlock(detail.activeBlock || null);
    };
    const onWorkspaceLoaded = () => hydrateFromExistingCaches();
    window.addEventListener('kjl-block-selection-sync', onSelectionSync);
    window.addEventListener('kjl-workspace-loaded', onWorkspaceLoaded);
    return () => {
      window.removeEventListener('kjl-block-selection-sync', onSelectionSync);
      window.removeEventListener('kjl-workspace-loaded', onWorkspaceLoaded);
    };
  }, [hydrateFromExistingCaches]);

  // If no single block is selected yet and Block Manager has a selection or active block, prefill quietly without polluting Undo
  useEffect(() => {
    if (!present.singleBlockName) {
      const preferred =
        bmSelectedBlocks.length === 1 ? bmSelectedBlocks[0] : bmActiveBlock || '';
      if (preferred) {
        commitSnapshot(
          (prev) => (prev.singleBlockName ? prev : { ...prev, singleBlockName: preferred }),
          { recordHistory: false }
        );
      }
    }
  }, [bmSelectedBlocks, bmActiveBlock, present.singleBlockName, commitSnapshot]);

  // Load text styles when connected & tab opens
  useEffect(() => {
    if (!isActive || !isConnected) return;
    CADService.getStyles('text')
      .then((res) => {
        if (Array.isArray(res) && res.length > 0) {
          const valid = res.filter((s): s is string => typeof s === 'string' && s.trim().length > 0);
          if (valid.length > 0) setTextStyles(Array.from(new Set(valid)));
        }
      })
      .catch(() => {});
  }, [isActive, isConnected, activeFile]);

  const drawingBlockMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const b of drawingBlocks) {
      map.set(b.name.toLowerCase(), b.name);
    }
    return map;
  }, [drawingBlocks]);

  const existingLayerSet = useMemo(
    () => new Set(drawingLayers.map((l) => l.name.toLowerCase())),
    [drawingLayers]
  );

  // Live AutoCAD Refresh Functions (reusing existing endpoints)
  const refreshDrawingBlocks = async () => {
    setIsRefreshingBlocks(true);
    try {
      let raw: unknown = null;
      try {
        raw = await CADService.scanBlockDefinitions({ includeXrefs: false });
      } catch {
        raw = await CADService.scanBlocks({ includeXrefs: false });
      }
      const normalized = normalizeDrawingBlocks(raw);
      setDrawingBlocks(normalized);
      if (Array.isArray(raw) && raw.length > 0) {
        writeCachedJSON(`kjl_opt_block_defs_${cacheSuffix}`, raw);
        workspaceStore.updateSection('blockDefinitions', raw, activeFile);
      }
      addToast(`${normalized.length} bloc(s) détecté(s) dans le dessin actif.`, 'success');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      addToast(`Scan des blocs impossible : ${msg}`, 'error');
    } finally {
      setIsRefreshingBlocks(false);
    }
  };

  const refreshDrawingLayers = async () => {
    setIsRefreshingLayers(true);
    try {
      const raw = await CADService.fetchLayers();
      const normalized = normalizeLayers(raw);
      setDrawingLayers(normalized);
      if (Array.isArray(raw) && raw.length > 0) {
        writeCachedJSON(`kjl_opt_layers_${cacheSuffix}`, raw);
        workspaceStore.updateSection('layers', raw, activeFile);
      }
      addToast(`${normalized.length} calque(s) lus depuis AutoCAD.`, 'success');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      addToast(`Lecture des calques impossible : ${msg}`, 'error');
    } finally {
      setIsRefreshingLayers(false);
    }
  };

  const pickBlockInAutoCAD = async (onPicked: (blockNames: string[]) => void) => {
    setIsPickingCadBlock(true);
    try {
      const res = await CADService.runBlockCountSelection();
      const picked = normalizeDrawingBlocks(res).map((b) => b.name);
      if (picked.length === 0) {
        addToast('Aucun bloc sélectionné dans AutoCAD.', 'warning');
        return;
      }
      setDrawingBlocks((prev: SelectableBlockItem[]) => {
        const map = new Map<string, SelectableBlockItem>(prev.map((b) => [b.name, b]));
        for (const item of normalizeDrawingBlocks(res)) {
          if (!map.has(item.name)) map.set(item.name, item);
        }
        return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
      });
      onPicked(picked);
      addToast(`Bloc détecté dans AutoCAD : ${picked.join(', ')}`, 'success');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      addToast(`Sélection AutoCAD annulée ou impossible : ${msg}`, 'warning');
    } finally {
      setIsPickingCadBlock(false);
    }
  };

  // Parse Matrix -> Rows + Auto Column Mapping
  const loadMatrixIntoState = (matrix: unknown[][], sourceLabel: string) => {
    const nonEmpty = matrix.filter(
      (r) => Array.isArray(r) && r.some((cell) => cell !== null && cell !== undefined && String(cell).trim() !== '')
    );
    if (nonEmpty.length === 0) {
      addToast('La feuille sélectionnée est vide.', 'warning');
      return;
    }

    const rawHeaders = nonEmpty[0].map((h, idx) => {
      const txt = h !== null && h !== undefined ? String(h).trim() : '';
      return txt || `Colonne_${idx + 1}`;
    });
    const seen = new Map<string, number>();
    const headers = rawHeaders.map((h) => {
      const count = seen.get(h) || 0;
      seen.set(h, count + 1);
      return count > 0 ? `${h}_${count + 1}` : h;
    });

    const parsedRows: ParsedRow[] = nonEmpty.slice(1).map((r, idx) => {
      const record: Record<string, unknown> = {};
      headers.forEach((h, cIdx) => {
        record[h] = r[cIdx] !== undefined && r[cIdx] !== null ? r[cIdx] : '';
      });
      return {
        id: `row_${idx}_${Date.now()}`,
        selected: true,
        data: record,
      };
    });

    const detected = autoDetectColumnMapping(headers);
    let nextBlockMode: 'single' | 'multi' = 'single';
    let nextSingleBlock = present.singleBlockName;
    if (detected.block) {
      const distinct = new Set(
        parsedRows
          .map((r) => String(r.data[detected.block] ?? '').trim())
          .filter(Boolean)
      );
      if (distinct.size > 1) {
        nextBlockMode = 'multi';
      } else if (distinct.size === 1) {
        const only = Array.from(distinct)[0];
        nextSingleBlock = drawingBlockMap.get(only.toLowerCase()) || only;
      }
    }

    const nextPresent: ImplantationSnapshot = {
      ...present,
      rows: parsedRows,
      mapping: detected,
      blockMode: nextBlockMode,
      singleBlockName: nextSingleBlock,
      multiBlockMappings: {},
      textColumn: detected.text || '',
      textMode: detected.text ? 'column' : present.textMode,
      useLayerColumnForBlocks: Boolean(detected.layer),
      useColorColumnForBlocks: Boolean(detected.color),
      useRotationColumn: true,
      useScaleColumn: true,
      cadActive: false,
    };

    setColumns(headers);
    setHistory({ past: [], present: nextPresent, future: [] });
    setImplantedByRowId({});
    setLastSyncedDigest('');
    setLastResult(null);

    const unrecognizedXY = !detected.x || !detected.y;
    addToast(
      unrecognizedXY
        ? `${parsedRows.length} ligne(s) chargée(s). Définissez les colonnes X et Y dans le mappage.`
        : `${parsedRows.length} ligne(s) chargée(s) depuis ${sourceLabel}.`,
      unrecognizedXY ? 'warning' : 'success'
    );
  };

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFile = e.target.files?.[0];
    if (!selectedFile) return;

    setIsParsing(true);
    setFileName(selectedFile.name);
    try {
      const lower = selectedFile.name.toLowerCase();
      if (lower.endsWith('.csv') || lower.endsWith('.txt')) {
        const text = await selectedFile.text();
        const matrix = parseCsvSmart(text);
        setWorkbookRef(null);
        setSheetNames(['CSV']);
        setActiveSheet('CSV');
        loadMatrixIntoState(matrix, selectedFile.name);
      } else {
        const buffer = await selectedFile.arrayBuffer();
        const wb = XLSX.read(buffer, { type: 'array' });
        setWorkbookRef(wb);
        setSheetNames(wb.SheetNames);
        const first = wb.SheetNames[0];
        setActiveSheet(first);
        const ws = wb.Sheets[first];
        const matrix = XLSX.utils.sheet_to_json(ws, { header: 1 }) as unknown[][];
        loadMatrixIntoState(matrix, selectedFile.name);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      addToast(`Erreur de lecture du fichier : ${msg}`, 'error');
    } finally {
      setIsParsing(false);
      if (e.target) e.target.value = '';
    }
  };

  const handleSheetChange = (nextSheet: string) => {
    if (!workbookRef || !workbookRef.Sheets[nextSheet]) return;
    setActiveSheet(nextSheet);
    const matrix = XLSX.utils.sheet_to_json(workbookRef.Sheets[nextSheet], { header: 1 }) as unknown[][];
    loadMatrixIntoState(matrix, `${fileName} (${nextSheet})`);
  };

  const updateMappingField = (key: ColumnRole, val: string) => {
    commitSnapshot((prev) => {
      const nextMapping = { ...prev.mapping, [key]: val };
      const next: ImplantationSnapshot = { ...prev, mapping: nextMapping };

      if (key === 'text') {
        next.textColumn = val;
        if (val) {
          next.textMode = 'column';
          next.enableTexts = true;
        }
      } else if (key === 'block') {
        if (val) {
          next.enableBlocks = true;
          const distinct = Array.from(
            new Set<string>(
              prev.rows
                .map((r) => String(r.data[val] ?? '').trim())
                .filter(Boolean)
            )
          );
          if (distinct.length > 1) {
            next.blockMode = 'multi';
          } else if (distinct.length === 1) {
            const firstDistinct = distinct[0];
            const matched = drawingBlockMap.get(firstDistinct.toLowerCase()) || firstDistinct;
            next.singleBlockName = matched;
            next.blockMode = 'single';
          }
        }
      } else if (key === 'layer') {
        next.useLayerColumnForBlocks = Boolean(val);
      } else if (key === 'color') {
        next.useColorColumnForBlocks = Boolean(val);
      } else if (key === 'rotation') {
        next.useRotationColumn = Boolean(val);
      } else if (key === 'scale') {
        next.useScaleColumn = Boolean(val);
      }

      return next;
    });
  };

  const addManualRow = () => {
    const cols = columns.length > 0 ? columns : ['X', 'Y', 'Z', 'Texte', 'Bloc'];
    if (columns.length === 0) {
      setColumns(cols);
    }
    const emptyData: Record<string, unknown> = {};
    cols.forEach((c) => {
      emptyData[c] = '';
    });
    commitSnapshot((prev) => {
      const initMap =
        columns.length === 0
          ? { ...EMPTY_MAPPING, x: 'X', y: 'Y', z: 'Z', text: 'Texte', block: 'Bloc' }
          : prev.mapping;
      return {
        ...prev,
        mapping: initMap,
        textColumn: columns.length === 0 ? 'Texte' : prev.textColumn,
        rows: [
          ...prev.rows,
          { id: `manual_${Date.now()}_${prev.rows.length}`, selected: true, data: emptyData },
        ],
      };
    });
  };

  // Distinct block/type keys detected from mapped Excel column
  const detectedBlockTypes = useMemo(() => {
    if (!present.mapping.block) return [] as Array<{ key: string; count: number }>;
    const counts = new Map<string, number>();
    for (const r of present.rows) {
      if (!r.selected) continue;
      const raw = String(r.data[present.mapping.block] ?? '').trim();
      const key = raw || '(Sans valeur)';
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([key, count]) => ({ key, count }))
      .sort((a, b) => b.count - a.count);
  }, [present.rows, present.mapping.block]);

  // Synchronize multiBlockMappings quietly when detectedBlockTypes or scanned blocks change
  useEffect(() => {
    if (detectedBlockTypes.length === 0) return;
    commitSnapshot(
      (prev) => {
        const nextMap: Record<string, BlockTypeConfig> = { ...prev.multiBlockMappings };
        let changed = false;
        for (const { key } of detectedBlockTypes) {
          if (!nextMap[key]) {
            const autoMatch =
              key !== '(Sans valeur)' ? drawingBlockMap.get(key.toLowerCase()) || key : '';
            nextMap[key] = {
              targetBlock: autoMatch || prev.singleBlockName || '',
              layer: prev.blockLayer || 'KJL_BLOCS',
              color: prev.blockColor || 'ByLayer',
              rotation: prev.blockRotation,
              scale: prev.blockScale,
            };
            changed = true;
          }
        }
        return changed ? { ...prev, multiBlockMappings: nextMap } : prev;
      },
      { recordHistory: false }
    );
  }, [detectedBlockTypes, drawingBlockMap, commitSnapshot]);

  const activeDistinctTargets = useMemo(() => {
    if (present.blockMode === 'single') {
      return present.singleBlockName.trim() ? [present.singleBlockName.trim()] : [];
    }
    const set = new Set<string>();
    for (const { key } of detectedBlockTypes) {
      const autoMatch =
        key !== '(Sans valeur)' ? drawingBlockMap.get(key.toLowerCase()) || key : '';
      const target = present.multiBlockMappings[key]?.targetBlock?.trim() || autoMatch;
      if (target) set.add(target);
    }
    return Array.from(set);
  }, [present.blockMode, present.singleBlockName, detectedBlockTypes, present.multiBlockMappings, drawingBlockMap]);

  const effectiveUniformMode =
    present.blockMode === 'single' || present.uniformBlockConfig || activeDistinctTargets.length <= 1;

  const resolvedPreview = useMemo(
    () => resolveSnapshotPreview(present, drawingBlockMap),
    [present, drawingBlockMap]
  );

  const filteredPreview = useMemo(() => {
    const q = rowSearch.trim().toLowerCase();
    if (!q) return resolvedPreview;
    return resolvedPreview.filter((item) => {
      if (item.resolvedBlock.toLowerCase().includes(q)) return true;
      if (item.resolvedText.toLowerCase().includes(q)) return true;
      return Object.values(item.row.data).some((v) => String(v ?? '').toLowerCase().includes(q));
    });
  }, [resolvedPreview, rowSearch]);

  const implantationPlan = useMemo(() => {
    const activeItems = resolvedPreview.filter((i) => i.row.selected);
    const validCoordItems = activeItems.filter((i) => i.coordsValid);
    const invalidCoordCount = activeItems.length - validCoordItems.length;

    const blocksToInsert = present.enableBlocks
      ? validCoordItems.filter((i) => Boolean(i.resolvedBlock))
      : [];
    const missingBlockCount = present.enableBlocks
      ? validCoordItems.length - blocksToInsert.length
      : 0;
    const unknownBlockDefs = Array.from(
      new Set(
        blocksToInsert
          .filter((i) => drawingBlocks.length > 0 && !i.blockExistsInDrawing)
          .map((i) => i.resolvedBlock)
      )
    );

    const textsToCreate = present.enableTexts
      ? validCoordItems.filter((i) => Boolean(i.resolvedText))
      : [];
    const pointsToCreate = present.enablePoints ? validCoordItems : [];

    const layersNeeded = new Map<string, string>();
    const registerLayer = (layerName: string, color: string) => {
      const clean = layerName.trim();
      if (!clean || clean === '0' || existingLayerSet.has(clean.toLowerCase())) return;
      if (!layersNeeded.has(clean)) layersNeeded.set(clean, color || '7');
    };
    if (present.enableBlocks) {
      for (const item of blocksToInsert) registerLayer(item.resolvedBlockLayer, present.blockNewLayerColor);
    }
    if (present.enableTexts) {
      for (const item of textsToCreate) registerLayer(item.resolvedTextLayer, present.textNewLayerColor);
    }
    if (present.enablePoints) {
      for (const _item of pointsToCreate) registerLayer(present.pointLayer, present.pointNewLayerColor);
    }

    return {
      selectedRows: activeItems.length,
      validCoordCount: validCoordItems.length,
      invalidCoordCount,
      blocksToInsert,
      missingBlockCount,
      unknownBlockDefs,
      textsToCreate,
      pointsToCreate,
      newLayers: Array.from(layersNeeded.entries()).map(([name, color]) => ({
        name,
        color: color === 'ByLayer' || color === 'ByBlock' ? '7' : color,
        linetype: 'CONTINUOUS',
        visible: true,
      })),
    };
  }, [
    resolvedPreview,
    present.enableBlocks,
    present.enableTexts,
    present.enablePoints,
    present.blockNewLayerColor,
    present.textNewLayerColor,
    present.pointLayer,
    present.pointNewLayerColor,
    drawingBlocks.length,
    existingLayerSet,
  ]);

  const allImplantedHandles = useMemo(() => collectAllHandles(implantedByRowId), [implantedByRowId]);
  const totalImplantedCount = allImplantedHandles.length;
  const currentCadDigest = useMemo(
    () => computeCadDigest(present, drawingBlockMap),
    [present, drawingBlockMap]
  );
  const hasPendingCadChanges =
    totalImplantedCount > 0 && lastSyncedDigest !== '' && currentCadDigest !== lastSyncedDigest;

  const syncSnapshotToAutoCAD = useCallback(
    async (
      targetSnap: ImplantationSnapshot,
      existingMap: Record<string, RowHandleBundle>
    ): Promise<Record<string, RowHandleBundle>> => {
      const syncPayload = buildCadSyncPayload(
        targetSnap,
        drawingBlockMap,
        existingLayerSet,
        existingMap
      );
      const res = await CADService.syncExcelEntities(syncPayload);

      const nextMap: Record<string, RowHandleBundle> = {};
      const applyReturned = (
        arr: Array<{ rowId: string; handle: string }> | undefined,
        field: keyof RowHandleBundle
      ) => {
        if (!Array.isArray(arr)) return;
        for (const entry of arr) {
          if (!entry.rowId || !entry.handle) continue;
          if (!nextMap[entry.rowId]) nextMap[entry.rowId] = {};
          nextMap[entry.rowId][field] = entry.handle;
        }
      };
      applyReturned(res.blocks, 'blockHandle');
      applyReturned(res.texts, 'textHandle');
      applyReturned(res.points, 'pointHandle');

      const allHandles: Array<{ kind: 'Bloc' | 'Texte' | 'Point'; handle: string }> = [];
      for (const b of res.blocks || []) allHandles.push({ kind: 'Bloc', handle: b.handle });
      for (const t of res.texts || []) allHandles.push({ kind: 'Texte', handle: t.handle });
      for (const p of res.points || []) allHandles.push({ kind: 'Point', handle: p.handle });

      setImplantedByRowId(nextMap);
      implantedRef.current = nextMap;
      setLastSyncedDigest(computeCadDigest(targetSnap, drawingBlockMap));
      setLastResult({
        imported: (res.updatedCount || 0) + (res.createdCount || 0),
        layersCreated: syncPayload.layers.length,
        blocksCreated: (res.blocks || []).length,
        textsCreated: (res.texts || []).length,
        pointsCreated: (res.points || []).length,
        updatedCount: res.updatedCount || 0,
        deletedCount: res.deletedCount || 0,
        handles: allHandles,
        errors: Array.isArray(res.errors) ? res.errors : [],
      });

      if (syncPayload.layers.length > 0) {
        CADService.fetchLayers()
          .then((fresh) => {
            setDrawingLayers(normalizeLayers(fresh));
            if (Array.isArray(fresh) && fresh.length > 0) {
              writeCachedJSON(`kjl_opt_layers_${cacheSuffix}`, fresh);
              workspaceStore.updateSection('layers', fresh, activeFile);
            }
          })
          .catch(() => {});
      }

      return nextMap;
    },
    [drawingBlockMap, existingLayerSet, cacheSuffix, activeFile]
  );

  const handleImplantInAutoCAD = async () => {
    if (!present.enableBlocks && !present.enableTexts && !present.enablePoints) {
      addToast('Activez au moins un type d’entité à implanter (Blocs, Textes ou Points).', 'warning');
      return;
    }
    if (present.rows.length === 0) {
      addToast('Chargez un fichier Excel/CSV ou ajoutez une ligne avant d’implanter.', 'warning');
      return;
    }
    if (!present.mapping.x || !present.mapping.y) {
      addToast('Veuillez mapper les colonnes X et Y dans la correspondance des colonnes.', 'warning');
      return;
    }
    if (
      implantationPlan.blocksToInsert.length === 0 &&
      implantationPlan.textsToCreate.length === 0 &&
      implantationPlan.pointsToCreate.length === 0
    ) {
      addToast('Aucune entité valide à implanter (vérifiez X/Y et la sélection du bloc ou texte).', 'warning');
      return;
    }

    setIsImplanting(true);
    setLastResult(null);

    try {
      const payload = {
        layers: implantationPlan.newLayers.length > 0 ? implantationPlan.newLayers : undefined,
        coordinates:
          implantationPlan.pointsToCreate.length > 0
            ? implantationPlan.pointsToCreate.map((item) => ({
                rowId: item.row.id,
                x: item.x!,
                y: item.y!,
                z: item.z,
                layer: present.pointLayer.trim() || '0',
                color: present.pointColor,
              }))
            : undefined,
        blocks:
          implantationPlan.blocksToInsert.length > 0
            ? implantationPlan.blocksToInsert.map((item) => ({
                rowId: item.row.id,
                name: item.resolvedBlock,
                x: item.x!,
                y: item.y!,
                z: item.z,
                layer: item.resolvedBlockLayer,
                color: item.resolvedBlockColor,
                rotation: item.resolvedBlockRotation,
                scale: item.resolvedBlockScale,
              }))
            : undefined,
        texts:
          implantationPlan.textsToCreate.length > 0
            ? implantationPlan.textsToCreate.map((item) => ({
                rowId: item.row.id,
                text: item.resolvedText,
                x: item.x! + present.textOffsetX,
                y: item.y! + present.textOffsetY,
                z: item.z,
                layer: item.resolvedTextLayer,
                height: item.resolvedTextHeight,
                rotation: present.textRotation,
                style: present.textStyle,
                alignment: present.textAlignment,
                color: present.textColor,
              }))
            : undefined,
      };

      const res = await CADService.importExcelData(payload);
      const details = res?.details || {};

      const nextRowHandles: Record<string, RowHandleBundle> = { ...implantedRef.current };
      const collectItems = (
        section: Record<string, unknown> | undefined,
        rowsList: typeof implantationPlan.blocksToInsert,
        field: keyof RowHandleBundle
      ): string[] => {
        const itemArr = Array.isArray(section?.items)
          ? (section!.items as Array<{ rowId?: string; handle?: string }>)
          : null;
        if (itemArr && itemArr.length > 0) {
          const hs: string[] = [];
          for (const it of itemArr) {
            if (!it.handle) continue;
            hs.push(it.handle);
            if (it.rowId) {
              if (!nextRowHandles[it.rowId]) nextRowHandles[it.rowId] = {};
              nextRowHandles[it.rowId][field] = it.handle;
            }
          }
          return hs;
        }
        const fallbackHandles = Array.isArray(section?.handles)
          ? (section!.handles as string[])
          : [];
        fallbackHandles.forEach((h, idx) => {
          const rid = rowsList[idx]?.row.id;
          if (rid && h) {
            if (!nextRowHandles[rid]) nextRowHandles[rid] = {};
            nextRowHandles[rid][field] = h;
          }
        });
        return fallbackHandles;
      };

      const blockHandles = collectItems(details?.blocks, implantationPlan.blocksToInsert, 'blockHandle');
      const textHandles = collectItems(details?.texts, implantationPlan.textsToCreate, 'textHandle');
      const pointHandles = collectItems(details?.coordinates, implantationPlan.pointsToCreate, 'pointHandle');
      const errors: string[] = [
        ...(Array.isArray(details?.blocks?.errors) ? details.blocks.errors : []),
        ...(Array.isArray(details?.texts?.errors) ? details.texts.errors : []),
        ...(Array.isArray(details?.coordinates?.errors) ? details.coordinates.errors : []),
      ];

      setImplantedByRowId(nextRowHandles);
      implantedRef.current = nextRowHandles;
      setLastSyncedDigest(currentCadDigest);
      commitSnapshot((prev) => ({ ...prev, cadActive: true }));

      const resultObj: ImplantationResult = {
        imported: Number(res?.imported || 0),
        layersCreated: implantationPlan.newLayers.length,
        blocksCreated: Number(details?.blocks?.created ?? blockHandles.length),
        textsCreated: Number(details?.texts?.created ?? textHandles.length),
        pointsCreated: Number(details?.coordinates?.created ?? pointHandles.length),
        handles: [
          ...blockHandles.map((h) => ({ kind: 'Bloc' as const, handle: h })),
          ...textHandles.map((h) => ({ kind: 'Texte' as const, handle: h })),
          ...pointHandles.map((h) => ({ kind: 'Point' as const, handle: h })),
        ],
        errors,
      };
      setLastResult(resultObj);

      if (implantationPlan.newLayers.length > 0) {
        CADService.fetchLayers()
          .then((fresh) => {
            setDrawingLayers(normalizeLayers(fresh));
            if (Array.isArray(fresh) && fresh.length > 0) {
              writeCachedJSON(`kjl_opt_layers_${cacheSuffix}`, fresh);
              workspaceStore.updateSection('layers', fresh, activeFile);
            }
          })
          .catch(() => {});
      }

      if (resultObj.imported > 0) {
        addToast(
          `Implantation réussie : ${resultObj.blocksCreated} bloc(s), ${resultObj.textsCreated} texte(s), ${resultObj.pointsCreated} point(s).`,
          errors.length > 0 ? 'warning' : 'success'
        );
      } else {
        addToast(errors[0] || 'Aucune entité n’a pu être créée dans AutoCAD.', 'warning');
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      addToast(`Implantation AutoCAD impossible : ${msg}`, 'error');
    } finally {
      setIsImplanting(false);
    }
  };

  const handleLiveUpdateAutoCAD = async () => {
    if (totalImplantedCount === 0) {
      addToast('Implantez d’abord les entités avant de lancer Live Update.', 'warning');
      return;
    }
    setIsLiveUpdating(true);
    try {
      const prevSnap = historyRef.current.present;
      await syncSnapshotToAutoCAD(prevSnap, implantedRef.current);
      const latest = lastResult;
      void latest;
      addToast('Live Update AutoCAD terminé : entités mises à jour en direct.', 'success');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      addToast(`Live Update AutoCAD impossible : ${msg}`, 'error');
    } finally {
      setIsLiveUpdating(false);
    }
  };

  const handleDeleteImplantedAutoCAD = async () => {
    const handles = collectAllHandles(implantedRef.current);
    if (handles.length === 0) {
      addToast('Aucune entité implantée à supprimer dans AutoCAD.', 'warning');
      return;
    }
    setIsDeletingCad(true);
    try {
      const res = await CADService.deleteHandles(handles);
      setImplantedByRowId({});
      implantedRef.current = {};
      setLastSyncedDigest('');
      setLastResult(null);
      commitSnapshot((prev) => ({ ...prev, cadActive: false }));
      addToast(
        `${res.deletedCount} entité(s) supprimée(s) dans AutoCAD. Vous pouvez modifier, refaire ou annuler.`,
        'info'
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      addToast(`Suppression AutoCAD impossible : ${msg}`, 'error');
    } finally {
      setIsDeletingCad(false);
    }
  };

  const applyHistoryTransition = useCallback(
    async (direction: 'undo' | 'redo') => {
      if (isBusyCad) return;
      const h = historyRef.current;
      if (direction === 'undo' && h.past.length === 0) return;
      if (direction === 'redo' && h.future.length === 0) return;

      const target =
        direction === 'undo' ? h.past[h.past.length - 1] : h.future[0];
      const nextHistory: HistoryState =
        direction === 'undo'
          ? {
              past: h.past.slice(0, -1),
              present: target,
              future: [h.present, ...h.future],
            }
          : {
              past: [...h.past, h.present],
              present: target,
              future: h.future.slice(1),
            };

      setHistory(nextHistory);

      const liveHandles = collectAllHandles(implantedRef.current);
      const wasActive = liveHandles.length > 0;

      // Sync AutoCAD cleanly if transitioning CAD state or updating live entities
      if (!target.cadActive && wasActive) {
        setIsDeletingCad(true);
        try {
          const res = await CADService.deleteHandles(liveHandles);
          setImplantedByRowId({});
          implantedRef.current = {};
          setLastSyncedDigest('');
          setLastResult(null);
          addToast(
            `${direction === 'undo' ? 'Annulation' : 'Rétablissement'} : ${res.deletedCount} entité(s) retirée(s) d’AutoCAD.`,
            'info'
          );
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : String(err);
          addToast(`Synchronisation AutoCAD impossible : ${msg}`, 'warning');
        } finally {
          setIsDeletingCad(false);
        }
      } else if (target.cadActive && (wasActive || !h.present.cadActive)) {
        setIsLiveUpdating(true);
        try {
          await syncSnapshotToAutoCAD(target, implantedRef.current);
          addToast(
            `${direction === 'undo' ? 'Annulation' : 'Rétablissement'} appliqué(e) dans le tableau et AutoCAD.`,
            'info'
          );
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : String(err);
          addToast(`Tableau restauré (AutoCAD non synchronisé : ${msg})`, 'warning');
        } finally {
          setIsLiveUpdating(false);
        }
      } else {
        addToast(direction === 'undo' ? 'Modification annulée.' : 'Modification rétablie.', 'info');
      }
    },
    [isBusyCad, syncSnapshotToAutoCAD, addToast]
  );

  // Keyboard Undo/Redo shortcuts when this tab is active (without hijacking active text inputs)
  useEffect(() => {
    if (!isActive) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || target?.isContentEditable) return;

      const mod = e.ctrlKey || e.metaKey;
      if (!mod) return;
      if (e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        void applyHistoryTransition('undo');
      } else if (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey)) {
        e.preventDefault();
        void applyHistoryTransition('redo');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isActive, applyHistoryTransition]);

  const toggleAllRows = () => {
    commitSnapshot((prev) => {
      const allSelected = prev.rows.length > 0 && prev.rows.every((r) => r.selected);
      return {
        ...prev,
        rows: prev.rows.map((r) => ({ ...r, selected: !allSelected })),
      };
    });
  };

  const deleteSelectedTableRows = () => {
    const selectedCount = present.rows.filter((r) => r.selected).length;
    if (selectedCount === 0) {
      addToast('Cochez au moins une ligne à retirer du tableau.', 'warning');
      return;
    }
    commitSnapshot((prev) => ({
      ...prev,
      rows: prev.rows.filter((r) => !r.selected),
    }));
    addToast(`${selectedCount} ligne(s) retirée(s) du tableau (Annuler possible).`, 'info');
  };

  const updateRowCoordinateCell = (rowId: string, role: 'x' | 'y' | 'z', rawValue: string) => {
    const colName = present.mapping[role];
    if (!colName) return;
    commitSnapshot(
      (prev) => ({
        ...prev,
        rows: prev.rows.map((r) =>
          r.id === rowId ? { ...r, data: { ...r.data, [colName]: rawValue } } : r
        ),
      }),
      { coalesceKey: `cell_${rowId}_${role}` }
    );
  };

  const updateRowTextCell = (rowId: string, rawValue: string) => {
    commitSnapshot(
      (prev) => ({
        ...prev,
        rows: prev.rows.map((r) => (r.id === rowId ? { ...r, overrideText: rawValue } : r)),
      }),
      { coalesceKey: `cell_${rowId}_text` }
    );
  };

  const applyAllMultiBlockSame = (blockName: string) => {
    commitSnapshot((prev) => {
      const next = { ...prev.multiBlockMappings };
      for (const { key } of detectedBlockTypes) {
        next[key] = {
          ...(next[key] || {
            layer: prev.blockLayer,
            color: prev.blockColor,
            rotation: prev.blockRotation,
            scale: prev.blockScale,
          }),
          targetBlock: blockName,
        };
      }
      return { ...prev, multiBlockMappings: next };
    });
  };

  const handleToggleBothOffsets = (
    prev: ImplantationSnapshot,
    nextBlocks: boolean,
    nextTexts: boolean
  ): ImplantationSnapshot => {
    if (nextBlocks && nextTexts && prev.textOffsetX === 0 && prev.textOffsetY === 0) {
      return { ...prev, enableBlocks: nextBlocks, enableTexts: nextTexts, textOffsetX: 1.5, textOffsetY: 1.5 };
    }
    return { ...prev, enableBlocks: nextBlocks, enableTexts: nextTexts };
  };

  const handleExportFromAutoCAD = async () => {
    setIsExporting(true);
    try {
      const blob = await CADService.exportExcelData(exportCadType, exportCadFormat);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const dateStr = new Date().toISOString().split('T')[0];
      a.download = `autocad_${exportCadType}_${dateStr}.${exportCadFormat}`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      addToast(`Export AutoCAD (.${exportCadFormat}) téléchargé.`, 'success');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      addToast(`Export AutoCAD impossible : ${msg}`, 'error');
    } finally {
      setIsExporting(false);
    }
  };

  const handleExportPreparedSheet = () => {
    if (resolvedPreview.length === 0) {
      addToast('Aucune ligne préparée à exporter.', 'warning');
      return;
    }
    const outRows = resolvedPreview.map((item, i) => ({
      '#': i + 1,
      Actif: item.row.selected ? 'Oui' : 'Non',
      X: item.x ?? '',
      Y: item.y ?? '',
      Z: item.z ?? 0,
      Bloc_CAD: present.enableBlocks ? item.resolvedBlock : '',
      Calque_Bloc: present.enableBlocks ? item.resolvedBlockLayer : '',
      Couleur_Bloc: present.enableBlocks ? item.resolvedBlockColor : '',
      Rotation: present.enableBlocks ? item.resolvedBlockRotation : '',
      Echelle: present.enableBlocks ? item.resolvedBlockScale : '',
      Texte_CAD: present.enableTexts ? item.resolvedText : '',
      Calque_Texte: present.enableTexts ? item.resolvedTextLayer : '',
      ...item.row.data,
    }));
    const ws = XLSX.utils.json_to_sheet(outRows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Implantation_CAD');
    const dateStr = new Date().toISOString().split('T')[0];
    if (exportSheetFormat === 'csv') {
      XLSX.writeFile(wb, `preparation_cad_${dateStr}.csv`, { bookType: 'csv' });
    } else {
      XLSX.writeFile(wb, `preparation_cad_${dateStr}.xlsx`);
    }
    addToast(`Tableau préparé exporté (.${exportSheetFormat}).`, 'success');
  };

  const renderBlockManagerChips = (onSelectBlock: (name: string) => void) => {
    if (bmSelectedBlocks.length === 0 && !bmActiveBlock) return null;
    const list = Array.from(
      new Set([...bmSelectedBlocks, ...(bmActiveBlock ? [bmActiveBlock] : [])])
    );
    return (
      <div className="pt-2 space-y-1.5">
        <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
          Sélection Block Manager ({list.length})
        </div>
        <div className="flex flex-wrap gap-1.5">
          {list.map((name) => {
            const isChosen = present.blockMode === 'single' && present.singleBlockName === name;
            return (
              <button
                key={name}
                type="button"
                onClick={() => onSelectBlock(name)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-mono transition-colors whitespace-nowrap shrink-0 ${
                  isChosen
                    ? 'bg-emerald-500/15 border-emerald-500 text-emerald-700 dark:text-emerald-300'
                    : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-emerald-500/60'
                }`}
              >
                <BlockThumbnail
                  blockName={name}
                  docKey={activeFile}
                  className="w-4 h-4 shrink-0"
                  iconSize={12}
                />
                <span className="truncate max-w-[160px]">{name}</span>
              </button>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {/* Header Toolbar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2.5">
            <FileSpreadsheet className="w-5 h-5 text-emerald-500 shrink-0" />
            <h3 className="text-lg font-semibold text-slate-900 dark:text-white tracking-tight">
              Implantation Excel / CSV vers AutoCAD
            </h3>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            <span>{activeFile || 'Aucun dessin actif'}</span>
            <span aria-hidden="true">·</span>
            <span>{drawingBlocks.length} bloc(s) en mémoire</span>
            <span aria-hidden="true">·</span>
            <span>{drawingLayers.length} calque(s)</span>
            {bmSelectedBlocks.length > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                  {bmSelectedBlocks.length} bloc(s) sélectionné(s) dans Block Manager
                </span>
              </>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={refreshDrawingBlocks}
            disabled={isRefreshingBlocks}
            className="px-3 py-2 text-xs font-medium rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-200 hover:border-emerald-500 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <RefreshCw size={14} className={isRefreshingBlocks ? 'animate-spin text-emerald-500' : ''} />
            Scanner blocs
          </button>
          <button
            type="button"
            onClick={refreshDrawingLayers}
            disabled={isRefreshingLayers}
            className="px-3 py-2 text-xs font-medium rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-200 hover:border-emerald-500 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <Layers size={14} className={isRefreshingLayers ? 'animate-pulse text-emerald-500' : ''} />
            Scanner calques
          </button>

          <div className="flex items-center p-1 bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl">
            <button
              type="button"
              onClick={() => setActiveTab('import')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 ${
                activeTab === 'import'
                  ? 'bg-emerald-500 text-slate-950'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Upload size={13} />
              Importer &amp; Implanter
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('export')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 ${
                activeTab === 'export'
                  ? 'bg-emerald-500 text-slate-950'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Download size={13} />
              Exporter
            </button>
          </div>
        </div>
      </div>

      {activeTab === 'import' ? (
        <div className="space-y-6">
          {/* 1. Upload & Column Mapping */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h4 className="text-sm font-semibold text-slate-900 dark:text-white">
                  1. Source Excel / CSV et correspondance des colonnes
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Importez un fichier .xlsx, .xls ou .csv. Chaque changement de colonne met immédiatement à jour le tableau d’implantation.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.xls,.csv,.txt"
                  onChange={handleFileSelect}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isParsing}
                  className="px-4 py-2 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs rounded-xl transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  {isParsing ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />}
                  {fileName ? 'Changer de fichier' : 'Charger Excel / CSV'}
                </button>
                <button
                  type="button"
                  onClick={addManualRow}
                  className="px-3 py-2 border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 hover:border-emerald-500 text-slate-700 dark:text-slate-200 font-medium text-xs rounded-xl transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <Plus size={14} />
                  Ligne manuelle
                </button>
              </div>
            </div>

            {present.rows.length === 0 ? (
              <div
                onClick={() => fileInputRef.current?.click()}
                className="border border-dashed border-slate-300 dark:border-slate-700 hover:border-emerald-500 rounded-xl p-8 text-center cursor-pointer transition-colors bg-slate-50/50 dark:bg-slate-950/50"
              >
                <FileSpreadsheet className="w-10 h-10 text-slate-400 mx-auto mb-3" />
                <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                  Cliquez pour sélectionner un relevé Excel ou CSV
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Détection automatique des colonnes X, Y, Z, Bloc, Texte, Calque, Rotation, Échelle et Couleur
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800 text-xs">
                  <div className="flex flex-wrap items-center gap-2 text-slate-600 dark:text-slate-300 tabular-nums">
                    <span className="font-semibold text-slate-900 dark:text-white">{fileName || 'Saisie manuelle'}</span>
                    <span aria-hidden="true">·</span>
                    <span>{present.rows.length} ligne(s)</span>
                    <span aria-hidden="true">·</span>
                    <span>{columns.length} colonne(s)</span>
                  </div>

                  {sheetNames.length > 1 && (
                    <div className="flex items-center gap-2">
                      <span className="text-slate-500">Feuille :</span>
                      <select
                        value={activeSheet}
                        onChange={(e) => handleSheetChange(e.target.value)}
                        className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1 text-xs text-slate-900 dark:text-slate-100"
                      >
                        {sheetNames.map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>

                {(!present.mapping.x || !present.mapping.y) && (
                  <div className="px-3.5 py-2.5 rounded-xl bg-amber-500/10 border border-amber-500/25 flex items-center gap-2 text-xs text-amber-700 dark:text-amber-300">
                    <AlertTriangle size={14} className="shrink-0" />
                    <span>
                      Colonnes X et/ou Y non reconnues automatiquement. Choisissez les colonnes ci-dessous pour actualiser le tableau d’implantation automatiquement.
                    </span>
                  </div>
                )}

                {/* Column Mapping Grid */}
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                  {(
                    [
                      { key: 'x', label: 'Colonne X *' },
                      { key: 'y', label: 'Colonne Y *' },
                      { key: 'z', label: 'Colonne Z (opt.)' },
                      { key: 'block', label: 'Colonne Bloc / Type' },
                      { key: 'text', label: 'Colonne Texte / Label' },
                      { key: 'layer', label: 'Colonne Calque' },
                      { key: 'rotation', label: 'Colonne Rotation' },
                      { key: 'scale', label: 'Colonne Échelle' },
                      { key: 'color', label: 'Colonne Couleur ACI' },
                      { key: 'height', label: 'Colonne H. Texte' },
                    ] as Array<{ key: ColumnRole; label: string }>
                  ).map(({ key, label }) => (
                    <div key={key} className="space-y-1">
                      <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">
                        {label}
                      </label>
                      <select
                        value={present.mapping[key]}
                        onChange={(e) => updateMappingField(key, e.target.value)}
                        className={`w-full bg-slate-50 dark:bg-slate-950 border rounded-xl px-2.5 py-1.5 text-xs focus:outline-none focus:border-emerald-500 ${
                          (key === 'x' || key === 'y') && !present.mapping[key]
                            ? 'border-amber-500/70 text-amber-600 dark:text-amber-400'
                            : 'border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100'
                        }`}
                      >
                        <option value="">(Non mappé)</option>
                        {columns.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* 2. CAD Entities Configuration (Blocs et/ou Textes et/ou Points) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left / Blocks Configuration */}
            <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <label className="flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={present.enableBlocks}
                    onChange={(e) =>
                      commitSnapshot((prev) =>
                        handleToggleBothOffsets(prev, e.target.checked, prev.enableTexts)
                      )
                    }
                    className="w-4 h-4 accent-emerald-500 rounded"
                  />
                  <Box size={16} className="text-emerald-500" />
                  <span className="text-sm font-semibold text-slate-900 dark:text-white">
                    2A. Implanter des Blocs
                  </span>
                </label>

                {present.enableBlocks && (
                  <div className="flex items-center p-1 bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl">
                    <button
                      type="button"
                      onClick={() =>
                        commitSnapshot((prev) => ({ ...prev, blockMode: 'single' }))
                      }
                      className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                        present.blockMode === 'single'
                          ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                          : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      Bloc unique (partout)
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        commitSnapshot((prev) => ({ ...prev, blockMode: 'multi' }))
                      }
                      className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                        present.blockMode === 'multi'
                          ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                          : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      Blocs différents
                    </button>
                  </div>
                )}
              </div>

              {present.enableBlocks && (
                <div className="space-y-5">
                  {present.blockMode === 'single' ? (
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                          Bloc à implanter sur toutes les coordonnées actives
                        </label>
                        <button
                          type="button"
                          onClick={() =>
                            pickBlockInAutoCAD((picked) =>
                              commitSnapshot((prev) => ({ ...prev, singleBlockName: picked[0] }))
                            )
                          }
                          disabled={isPickingCadBlock}
                          className="px-2.5 py-1 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 hover:border-emerald-500 text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
                        >
                          {isPickingCadBlock ? (
                            <Loader2 size={12} className="animate-spin" />
                          ) : (
                            <Crosshair size={12} />
                          )}
                          Sélectionner dans AutoCAD
                        </button>
                      </div>

                      <div className="flex items-start gap-3">
                        <div className="w-12 h-12 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex items-center justify-center shrink-0">
                          <BlockThumbnail
                            blockName={present.singleBlockName}
                            docKey={activeFile}
                            className="w-10 h-10"
                            iconSize={20}
                            showOriginCrosshair
                          />
                        </div>
                        <div className="flex-1 min-w-0">
                          <BlockNameSelector
                            value={present.singleBlockName}
                            onChange={(val) =>
                              commitSnapshot((prev) => ({ ...prev, singleBlockName: val }))
                            }
                            blocks={drawingBlocks}
                            onRefresh={refreshDrawingBlocks}
                            isRefreshing={isRefreshingBlocks}
                            placeholder="Choisir un bloc du dessin ou taper son nom..."
                            inputClassName="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-500"
                          />
                        </div>
                      </div>

                      {renderBlockManagerChips((name) =>
                        commitSnapshot((prev) => ({ ...prev, singleBlockName: name }))
                      )}
                    </div>
                  ) : (
                    <div className="space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="text-slate-600 dark:text-slate-300">
                          {present.mapping.block
                            ? `${detectedBlockTypes.length} type(s) détecté(s) dans la colonne « ${present.mapping.block} »`
                            : 'Aucune colonne Bloc mappée — mappez une colonne ci-dessus ou choisissez un bloc par ligne dans le tableau.'}
                        </span>
                        <label className="flex items-center gap-2 cursor-pointer text-xs font-medium text-slate-700 dark:text-slate-200">
                          <input
                            type="checkbox"
                            checked={present.uniformBlockConfig}
                            onChange={(e) =>
                              commitSnapshot((prev) => ({
                                ...prev,
                                uniformBlockConfig: e.target.checked,
                              }))
                            }
                            className="accent-emerald-500 rounded"
                          />
                          Configuration uniforme (même calque, couleur, rotation, échelle)
                        </label>
                      </div>

                      {renderBlockManagerChips((name) => applyAllMultiBlockSame(name))}

                      {detectedBlockTypes.length > 0 && (
                        <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                          <table className="w-full text-xs">
                            <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 dark:text-slate-400">
                              <tr>
                                <th className="px-3 py-2 text-left font-medium">Valeur Excel</th>
                                <th className="px-3 py-2 text-left font-medium">Bloc AutoCAD cible</th>
                                {!effectiveUniformMode && (
                                  <>
                                    <th className="px-3 py-2 text-left font-medium">Calque</th>
                                    <th className="px-3 py-2 text-center font-medium">Couleur</th>
                                    <th className="px-3 py-2 text-right font-medium">Rot° / Éch.</th>
                                  </>
                                )}
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                              {detectedBlockTypes.map(({ key, count }) => {
                                const cfg = present.multiBlockMappings[key] || {
                                  targetBlock:
                                    key !== '(Sans valeur)'
                                      ? drawingBlockMap.get(key.toLowerCase()) || key
                                      : '',
                                  layer: present.blockLayer,
                                  color: present.blockColor,
                                  rotation: present.blockRotation,
                                  scale: present.blockScale,
                                };
                                return (
                                  <tr key={key}>
                                    <td className="px-3 py-2.5 align-top">
                                      <div className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                                        {key}
                                      </div>
                                      <div className="text-[11px] text-slate-500 tabular-nums">
                                        {count} ligne(s)
                                      </div>
                                    </td>
                                    <td className="px-3 py-2 align-top min-w-[220px]">
                                      <div className="flex items-center gap-1.5">
                                        <div className="flex-1 min-w-0">
                                          <BlockNameSelector
                                            value={cfg.targetBlock}
                                            onChange={(val) =>
                                              commitSnapshot((prev) => ({
                                                ...prev,
                                                multiBlockMappings: {
                                                  ...prev.multiBlockMappings,
                                                  [key]: { ...cfg, targetBlock: val },
                                                },
                                              }))
                                            }
                                            blocks={drawingBlocks}
                                            onRefresh={refreshDrawingBlocks}
                                            isRefreshing={isRefreshingBlocks}
                                            placeholder="Bloc AutoCAD..."
                                            inputClassName="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5 text-xs font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-500"
                                          />
                                        </div>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            pickBlockInAutoCAD((picked) =>
                                              commitSnapshot((prev) => ({
                                                ...prev,
                                                multiBlockMappings: {
                                                  ...prev.multiBlockMappings,
                                                  [key]: { ...cfg, targetBlock: picked[0] },
                                                },
                                              }))
                                            )
                                          }
                                          title="Choisir ce bloc dans AutoCAD"
                                          className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-emerald-500 text-emerald-600 dark:text-emerald-400 shrink-0"
                                        >
                                          <Crosshair size={13} />
                                        </button>
                                      </div>
                                    </td>
                                    {!effectiveUniformMode && (
                                      <>
                                        <td className="px-3 py-2 align-top min-w-[170px]">
                                          <LayerComboSelector
                                            value={cfg.layer}
                                            onChange={(val) =>
                                              commitSnapshot((prev) => ({
                                                ...prev,
                                                multiBlockMappings: {
                                                  ...prev.multiBlockMappings,
                                                  [key]: { ...cfg, layer: val },
                                                },
                                              }))
                                            }
                                            layers={drawingLayers}
                                            showNewBadge={false}
                                            inputClassName="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5 text-xs font-mono text-slate-900 dark:text-slate-100"
                                          />
                                        </td>
                                        <td className="px-3 py-2 align-top text-center">
                                          <CadColorControl
                                            variant="badge"
                                            value={cfg.color || 'ByLayer'}
                                            title={`Couleur du bloc « ${key} »`}
                                            onChange={(nextColor) =>
                                              commitSnapshot((prev) => ({
                                                ...prev,
                                                multiBlockMappings: {
                                                  ...prev.multiBlockMappings,
                                                  [key]: { ...cfg, color: nextColor },
                                                },
                                              }))
                                            }
                                          />
                                        </td>
                                        <td className="px-3 py-2 align-top">
                                          <div className="flex items-center justify-end gap-1">
                                            <input
                                              type="number"
                                              value={cfg.rotation}
                                              onChange={(e) => {
                                                const v = parseFloat(e.target.value) || 0;
                                                commitSnapshot(
                                                  (prev) => ({
                                                    ...prev,
                                                    multiBlockMappings: {
                                                      ...prev.multiBlockMappings,
                                                      [key]: { ...cfg, rotation: v },
                                                    },
                                                  }),
                                                  { coalesceKey: `mb_rot_${key}` }
                                                );
                                              }}
                                              title="Rotation (°)"
                                              className="w-16 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg px-2 py-1.5 text-xs font-mono tabular-nums text-right"
                                            />
                                            <input
                                              type="number"
                                              step="0.1"
                                              value={cfg.scale}
                                              onChange={(e) => {
                                                const v = parseFloat(e.target.value) || 1.0;
                                                commitSnapshot(
                                                  (prev) => ({
                                                    ...prev,
                                                    multiBlockMappings: {
                                                      ...prev.multiBlockMappings,
                                                      [key]: { ...cfg, scale: v },
                                                    },
                                                  }),
                                                  { coalesceKey: `mb_scale_${key}` }
                                                );
                                              }}
                                              title="Échelle"
                                              className="w-16 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg px-2 py-1.5 text-xs font-mono tabular-nums text-right"
                                            />
                                          </div>
                                        </td>
                                      </>
                                    )}
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Shared Global Block Parameters */}
                  {effectiveUniformMode && (
                    <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-4">
                      <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                        <span className="font-medium text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                          <Sliders size={13} className="text-emerald-500" />
                          Configuration commune appliquée à tous les blocs
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div className="space-y-1.5">
                          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                            Calque d’insertion (existant ou nouveau)
                          </label>
                          <LayerComboSelector
                            value={present.blockLayer}
                            onChange={(val) =>
                              commitSnapshot((prev) => ({ ...prev, blockLayer: val }), {
                                coalesceKey: 'blockLayer',
                              })
                            }
                            layers={drawingLayers}
                            onRefresh={refreshDrawingLayers}
                            isRefreshing={isRefreshingLayers}
                          />
                          {present.blockLayer.trim() &&
                            !existingLayerSet.has(present.blockLayer.trim().toLowerCase()) &&
                            present.blockLayer.trim() !== '0' && (
                              <div className="pt-1 flex items-center gap-2 text-[11px] text-slate-500">
                                <span>Couleur du nouveau calque :</span>
                                <CadColorControl
                                  variant="compact"
                                  allowByLayerByBlock={false}
                                  emptyFallbackOnInput="7"
                                  value={present.blockNewLayerColor}
                                  title={`Couleur du calque « ${present.blockLayer} »`}
                                  onChange={(val) =>
                                    commitSnapshot(
                                      (prev) => ({ ...prev, blockNewLayerColor: val }),
                                      { coalesceKey: 'blockNewLayerColor' }
                                    )
                                  }
                                />
                              </div>
                            )}
                        </div>

                        <div className="space-y-1.5">
                          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                            Couleur du bloc (ACI / RGB)
                          </label>
                          <CadColorControl
                            value={present.blockColor}
                            title="Couleur du bloc (ACI / RGB)"
                            onChange={(val) =>
                              commitSnapshot((prev) => ({ ...prev, blockColor: val }))
                            }
                          />
                        </div>

                        <div className="space-y-1.5">
                          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                            Rotation (°)
                          </label>
                          <input
                            type="number"
                            step="1"
                            value={present.blockRotation}
                            onChange={(e) => {
                              const v = parseFloat(e.target.value) || 0;
                              commitSnapshot((prev) => ({ ...prev, blockRotation: v }), {
                                coalesceKey: 'blockRotation',
                              });
                            }}
                            className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs font-mono tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-500"
                          />
                        </div>

                        <div className="space-y-1.5">
                          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                            Échelle uniforme
                          </label>
                          <input
                            type="number"
                            step="0.1"
                            value={present.blockScale}
                            onChange={(e) => {
                              const v = parseFloat(e.target.value) || 1.0;
                              commitSnapshot((prev) => ({ ...prev, blockScale: v }), {
                                coalesceKey: 'blockScale',
                              });
                            }}
                            className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs font-mono tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-500"
                          />
                        </div>
                      </div>

                      {(present.mapping.rotation ||
                        present.mapping.scale ||
                        present.mapping.layer ||
                        present.mapping.color) && (
                        <div className="flex flex-wrap gap-4 text-xs text-slate-600 dark:text-slate-400">
                          {present.mapping.rotation && (
                            <label className="flex items-center gap-1.5 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={present.useRotationColumn}
                                onChange={(e) =>
                                  commitSnapshot((prev) => ({
                                    ...prev,
                                    useRotationColumn: e.target.checked,
                                  }))
                                }
                                className="accent-emerald-500 rounded"
                              />
                              Priorité à la colonne « {present.mapping.rotation} »
                            </label>
                          )}
                          {present.mapping.scale && (
                            <label className="flex items-center gap-1.5 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={present.useScaleColumn}
                                onChange={(e) =>
                                  commitSnapshot((prev) => ({
                                    ...prev,
                                    useScaleColumn: e.target.checked,
                                  }))
                                }
                                className="accent-emerald-500 rounded"
                              />
                              Priorité à la colonne « {present.mapping.scale} »
                            </label>
                          )}
                          {present.mapping.layer && (
                            <label className="flex items-center gap-1.5 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={present.useLayerColumnForBlocks}
                                onChange={(e) =>
                                  commitSnapshot((prev) => ({
                                    ...prev,
                                    useLayerColumnForBlocks: e.target.checked,
                                  }))
                                }
                                className="accent-emerald-500 rounded"
                              />
                              Utiliser colonne calque « {present.mapping.layer} »
                            </label>
                          )}
                          {present.mapping.color && (
                            <label className="flex items-center gap-1.5 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={present.useColorColumnForBlocks}
                                onChange={(e) =>
                                  commitSnapshot((prev) => ({
                                    ...prev,
                                    useColorColumnForBlocks: e.target.checked,
                                  }))
                                }
                                className="accent-emerald-500 rounded"
                              />
                              Utiliser colonne couleur « {present.mapping.color} »
                            </label>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Right / Texts & Points Configuration */}
            <div className="lg:col-span-5 space-y-6">
              {/* Texts */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <label className="flex items-center gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={present.enableTexts}
                      onChange={(e) =>
                        commitSnapshot((prev) =>
                          handleToggleBothOffsets(prev, prev.enableBlocks, e.target.checked)
                        )
                      }
                      className="w-4 h-4 accent-emerald-500 rounded"
                    />
                    <TypeIcon size={16} className="text-emerald-500" />
                    <span className="text-sm font-semibold text-slate-900 dark:text-white">
                      2B. Implanter des Textes
                    </span>
                  </label>

                  {present.enableTexts && (
                    <div className="flex items-center p-0.5 bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg">
                      <button
                        type="button"
                        onClick={() =>
                          commitSnapshot((prev) => ({ ...prev, textMode: 'column' }))
                        }
                        className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                          present.textMode === 'column'
                            ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                            : 'text-slate-500'
                        }`}
                      >
                        Colonne Excel
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          commitSnapshot((prev) => ({ ...prev, textMode: 'template' }))
                        }
                        className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                          present.textMode === 'template'
                            ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                            : 'text-slate-500'
                        }`}
                      >
                        Modèle
                      </button>
                    </div>
                  )}
                </div>

                {present.enableTexts && (
                  <div className="space-y-3">
                    {present.textMode === 'column' ? (
                      <div className="space-y-1">
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                          Colonne source du texte
                        </label>
                        <select
                          value={present.textColumn || present.mapping.text}
                          onChange={(e) => {
                            const v = e.target.value;
                            commitSnapshot((prev) => ({ ...prev, textColumn: v }));
                          }}
                          className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-500"
                        >
                          <option value="">Sélectionner une colonne...</option>
                          {columns.map((c) => (
                            <option key={c} value={c}>
                              {c}
                            </option>
                          ))}
                        </select>
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                          Formule du texte
                        </label>
                        <input
                          type="text"
                          value={present.textTemplate}
                          onChange={(e) => {
                            const v = e.target.value;
                            commitSnapshot((prev) => ({ ...prev, textTemplate: v }), {
                              coalesceKey: 'textTemplate',
                            });
                          }}
                          placeholder="Ex: PT-{N} ({COL}) Z={Z}"
                          className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-500"
                        />
                        <div className="flex flex-wrap gap-1">
                          {['{N}', '{COL}', '{BLOC}', '{X}', '{Y}', '{Z}'].map((tok) => (
                            <button
                              key={tok}
                              type="button"
                              onClick={() =>
                                commitSnapshot((prev) => ({
                                  ...prev,
                                  textTemplate: `${prev.textTemplate}${tok}`,
                                }))
                              }
                              className="px-2 py-0.5 text-[11px] font-mono rounded border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-300 hover:border-emerald-500"
                            >
                              {tok}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="space-y-1.5">
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                        Calque du texte (existant ou nouveau)
                      </label>
                      <LayerComboSelector
                        value={present.textLayer}
                        onChange={(val) =>
                          commitSnapshot((prev) => ({ ...prev, textLayer: val }), {
                            coalesceKey: 'textLayer',
                          })
                        }
                        layers={drawingLayers}
                        onRefresh={refreshDrawingLayers}
                        isRefreshing={isRefreshingLayers}
                      />
                      {present.textLayer.trim() &&
                        !existingLayerSet.has(present.textLayer.trim().toLowerCase()) &&
                        present.textLayer.trim() !== '0' && (
                          <div className="flex items-center gap-2 text-[11px] text-slate-500">
                            <span>Couleur du nouveau calque :</span>
                            <CadColorControl
                              variant="compact"
                              allowByLayerByBlock={false}
                              emptyFallbackOnInput="7"
                              value={present.textNewLayerColor}
                              title={`Couleur du calque « ${present.textLayer} »`}
                              onChange={(v) =>
                                commitSnapshot(
                                  (prev) => ({ ...prev, textNewLayerColor: v }),
                                  { coalesceKey: 'textNewLayerColor' }
                                )
                              }
                            />
                          </div>
                        )}
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                          Hauteur
                        </label>
                        <input
                          type="number"
                          step="0.1"
                          min="0.01"
                          value={present.textHeight}
                          onChange={(e) => {
                            const v = parseFloat(e.target.value) || 2.5;
                            commitSnapshot((prev) => ({ ...prev, textHeight: v }), {
                              coalesceKey: 'textHeight',
                            });
                          }}
                          className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs font-mono tabular-nums"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                          Rotation (°)
                        </label>
                        <input
                          type="number"
                          step="1"
                          value={present.textRotation}
                          onChange={(e) => {
                            const v = parseFloat(e.target.value) || 0;
                            commitSnapshot((prev) => ({ ...prev, textRotation: v }), {
                              coalesceKey: 'textRotation',
                            });
                          }}
                          className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs font-mono tabular-nums"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                          Décalage ΔX
                        </label>
                        <input
                          type="number"
                          step="0.5"
                          value={present.textOffsetX}
                          onChange={(e) => {
                            const v = parseFloat(e.target.value) || 0;
                            commitSnapshot((prev) => ({ ...prev, textOffsetX: v }), {
                              coalesceKey: 'textOffsetX',
                            });
                          }}
                          className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs font-mono tabular-nums"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                          Décalage ΔY
                        </label>
                        <input
                          type="number"
                          step="0.5"
                          value={present.textOffsetY}
                          onChange={(e) => {
                            const v = parseFloat(e.target.value) || 0;
                            commitSnapshot((prev) => ({ ...prev, textOffsetY: v }), {
                              coalesceKey: 'textOffsetY',
                            });
                          }}
                          className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs font-mono tabular-nums"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                          Style de texte
                        </label>
                        <select
                          value={present.textStyle}
                          onChange={(e) => {
                            const v = e.target.value;
                            commitSnapshot((prev) => ({ ...prev, textStyle: v }));
                          }}
                          className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-2.5 py-2 text-xs"
                        >
                          {textStyles.map((s) => (
                            <option key={s} value={s}>
                              {s}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="space-y-1">
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                          Alignement
                        </label>
                        <select
                          value={present.textAlignment}
                          onChange={(e) => {
                            const v = e.target.value as 'Left' | 'Center' | 'MiddleCenter';
                            commitSnapshot((prev) => ({ ...prev, textAlignment: v }));
                          }}
                          className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-2.5 py-2 text-xs"
                        >
                          <option value="Left">Haut-Gauche</option>
                          <option value="Center">Haut-Centre</option>
                          <option value="MiddleCenter">Milieu-Centre</option>
                        </select>
                      </div>
                    </div>

                    <div className="space-y-1">
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                        Couleur du texte (ACI / RGB)
                      </label>
                      <CadColorControl
                        value={present.textColor}
                        title="Couleur du texte (ACI / RGB)"
                        onChange={(val) =>
                          commitSnapshot((prev) => ({ ...prev, textColor: val }))
                        }
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Points CAD Option */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
                <label className="flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={present.enablePoints}
                    onChange={(e) =>
                      commitSnapshot((prev) => ({ ...prev, enablePoints: e.target.checked }))
                    }
                    className="w-4 h-4 accent-emerald-500 rounded"
                  />
                  <Crosshair size={15} className="text-emerald-500" />
                  <span className="text-sm font-semibold text-slate-900 dark:text-white">
                    2C. Créer aussi des Points CAD (DBPoint)
                  </span>
                </label>

                {present.enablePoints && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                    <div className="space-y-1">
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                        Calque des points
                      </label>
                      <LayerComboSelector
                        value={present.pointLayer}
                        onChange={(val) =>
                          commitSnapshot((prev) => ({ ...prev, pointLayer: val }), {
                            coalesceKey: 'pointLayer',
                          })
                        }
                        layers={drawingLayers}
                        showNewBadge={false}
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                        Couleur (ACI / RGB)
                      </label>
                      <CadColorControl
                        value={present.pointColor}
                        title="Couleur des points (ACI / RGB)"
                        onChange={(val) =>
                          commitSnapshot((prev) => ({ ...prev, pointColor: val }))
                        }
                      />
                    </div>
                    {present.pointLayer.trim() &&
                      !existingLayerSet.has(present.pointLayer.trim().toLowerCase()) &&
                      present.pointLayer.trim() !== '0' && (
                        <div className="sm:col-span-2 flex items-center gap-2 text-[11px] text-amber-600 dark:text-amber-400">
                          <span>Nouveau calque « {present.pointLayer} » · Couleur :</span>
                          <CadColorControl
                            variant="compact"
                            allowByLayerByBlock={false}
                            emptyFallbackOnInput="7"
                            value={present.pointNewLayerColor}
                            title={`Couleur du calque « ${present.pointLayer} »`}
                            onChange={(v) =>
                              commitSnapshot((prev) => ({ ...prev, pointNewLayerColor: v }), {
                                coalesceKey: 'pointNewLayerColor',
                              })
                            }
                          />
                        </div>
                      )}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* 3. Interactive Implantation Table + Live Update / Undo-Redo / Supprimer CAD Top Toolbar */}
          {present.rows.length > 0 && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
              {/* Top Bar inside Implantation Table */}
              <div className="p-5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4">
                <div className="min-w-0">
                  <h4 className="text-sm font-semibold text-slate-900 dark:text-white">
                    3. Tableau d’implantation et contrôle CAD
                  </h4>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                    <span>{implantationPlan.validCoordCount} coordonnée(s) valide(s)</span>
                    {present.enableBlocks && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{implantationPlan.blocksToInsert.length} bloc(s)</span>
                      </>
                    )}
                    {present.enableTexts && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{implantationPlan.textsToCreate.length} texte(s)</span>
                      </>
                    )}
                    {present.enablePoints && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{implantationPlan.pointsToCreate.length} point(s)</span>
                      </>
                    )}
                    {totalImplantedCount > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                          {totalImplantedCount} entité(s) dans AutoCAD
                        </span>
                      </>
                    )}
                    {hasPendingCadChanges && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-amber-600 dark:text-amber-400 font-medium">
                          Modifications prêtes pour Live Update
                        </span>
                      </>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {/* Undo / Redo Group */}
                  <div className="flex items-center border border-slate-200 dark:border-slate-800 rounded-xl bg-slate-50 dark:bg-slate-950 p-0.5">
                    <button
                      type="button"
                      onClick={() => void applyHistoryTransition('undo')}
                      disabled={history.past.length === 0 || isBusyCad}
                      title="Annuler la dernière modification (Ctrl+Z)"
                      className="px-2.5 py-1.5 text-xs font-medium rounded-lg text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-800 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-40"
                    >
                      <Undo2 size={13} />
                      <span>Annuler</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void applyHistoryTransition('redo')}
                      disabled={history.future.length === 0 || isBusyCad}
                      title="Rétablir la modification annulée (Ctrl+Y)"
                      className="px-2.5 py-1.5 text-xs font-medium rounded-lg text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-800 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-40"
                    >
                      <Redo2 size={13} />
                      <span>Refaire</span>
                    </button>
                  </div>

                  {/* Live Update Button */}
                  <button
                    type="button"
                    onClick={handleLiveUpdateAutoCAD}
                    disabled={totalImplantedCount === 0 || isBusyCad}
                    title="Appliquer en direct les nouveaux paramètres et valeurs du tableau aux objets déjà implantés dans AutoCAD"
                    className={`px-3.5 py-2 text-xs font-semibold rounded-xl transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-40 ${
                      hasPendingCadChanges
                        ? 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                        : totalImplantedCount > 0
                          ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
                          : 'border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {isLiveUpdating ? (
                      <Loader2 size={14} className="animate-spin" />
                    ) : (
                      <RefreshCw size={14} />
                    )}
                    Live Update
                  </button>

                  {/* Supprimer AutoCAD Entities Button */}
                  <button
                    type="button"
                    onClick={handleDeleteImplantedAutoCAD}
                    disabled={totalImplantedCount === 0 || isBusyCad}
                    title="Supprimer les entités implantées dans AutoCAD pour annuler, modifier ou ré-implanter"
                    className="px-3 py-2 text-xs font-medium rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/30 hover:bg-red-500 hover:text-white hover:border-red-500 text-red-600 dark:text-red-400 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-red-400"
                  >
                    {isDeletingCad ? (
                      <Loader2 size={14} className="animate-spin" />
                    ) : (
                      <Trash2 size={14} />
                    )}
                    Supprimer CAD
                  </button>

                  {/* Primary Implant Action (when not currently active in CAD) */}
                  {totalImplantedCount === 0 && (
                    <button
                      type="button"
                      onClick={handleImplantInAutoCAD}
                      disabled={isBusyCad}
                      className="px-4 py-2 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs rounded-xl transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
                    >
                      {isImplanting ? (
                        <Loader2 size={14} className="animate-spin" />
                      ) : (
                        <Play size={14} />
                      )}
                      Implanter dans AutoCAD
                    </button>
                  )}
                </div>
              </div>

              {/* Sub-bar: Search filter + Table Row Actions */}
              <div className="px-5 py-3 bg-slate-50/70 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={rowSearch}
                    onChange={(e) => setRowSearch(e.target.value)}
                    placeholder="Filtrer les lignes..."
                    className="w-56 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-500"
                  />
                  <button
                    type="button"
                    onClick={deleteSelectedTableRows}
                    disabled={implantationPlan.selectedRows === 0 || isBusyCad}
                    className="px-3 py-1.5 text-xs font-medium rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-red-500 hover:text-red-500 text-slate-600 dark:text-slate-300 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-40"
                  >
                    <Trash2 size={13} />
                    Supprimer lignes ({implantationPlan.selectedRows})
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleExportPreparedSheet}
                    className="px-3 py-1.5 text-xs font-medium rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-emerald-500 text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <Download size={13} />
                    Sauver tableau
                  </button>
                </div>
              </div>

              {(implantationPlan.invalidCoordCount > 0 ||
                implantationPlan.unknownBlockDefs.length > 0) && (
                <div className="px-5 py-3 bg-amber-500/10 border-b border-amber-500/20 flex flex-wrap items-center gap-4 text-xs text-amber-700 dark:text-amber-300">
                  {implantationPlan.invalidCoordCount > 0 && (
                    <span className="flex items-center gap-1.5">
                      <AlertTriangle size={14} className="shrink-0" />
                      {implantationPlan.invalidCoordCount} ligne(s) cochée(s) ont des coordonnées X/Y manquantes ou invalides (ignorées).
                    </span>
                  )}
                  {implantationPlan.unknownBlockDefs.length > 0 && (
                    <span className="flex items-center gap-1.5">
                      <AlertTriangle size={14} className="shrink-0" />
                      Bloc(s) absents des définitions scannées : {implantationPlan.unknownBlockDefs.join(', ')}
                    </span>
                  )}
                </div>
              )}

              <div className="overflow-x-auto max-h-[460px]">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 dark:text-slate-400 sticky top-0 z-10 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="px-3 py-2.5 text-left w-10">
                        <button type="button" onClick={toggleAllRows} className="hover:text-emerald-500">
                          {present.rows.every((r) => r.selected) ? (
                            <CheckSquare size={15} className="text-emerald-500" />
                          ) : (
                            <Square size={15} />
                          )}
                        </button>
                      </th>
                      <th className="px-3 py-2.5 text-right w-10">#</th>
                      <th className="px-3 py-2.5 text-right">X</th>
                      <th className="px-3 py-2.5 text-right">Y</th>
                      <th className="px-3 py-2.5 text-right">Z</th>
                      {present.enableBlocks && (
                        <>
                          <th className="px-3 py-2.5 text-left">Bloc CAD (modifiable)</th>
                          <th className="px-3 py-2.5 text-left">Calque Bloc</th>
                          <th className="px-3 py-2.5 text-left">Couleur</th>
                          <th className="px-3 py-2.5 text-right">Rot / Éch</th>
                        </>
                      )}
                      {present.enableTexts && (
                        <>
                          <th className="px-3 py-2.5 text-left">Texte CAD</th>
                          <th className="px-3 py-2.5 text-left">Calque Texte</th>
                        </>
                      )}
                      <th className="px-3 py-2.5 text-left">CAD</th>
                      <th className="px-3 py-2.5 text-right w-10">Suppr.</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {filteredPreview.slice(0, 300).map((item) => {
                      const rowHandles = implantedByRowId[item.row.id];
                      const primaryHandle =
                        rowHandles?.blockHandle || rowHandles?.textHandle || rowHandles?.pointHandle;
                      const rawX = present.mapping.x ? String(item.row.data[present.mapping.x] ?? '') : '';
                      const rawY = present.mapping.y ? String(item.row.data[present.mapping.y] ?? '') : '';
                      const rawZ = present.mapping.z ? String(item.row.data[present.mapping.z] ?? '') : '0';

                      return (
                        <tr
                          key={item.row.id}
                          className={`transition-colors ${
                            item.row.selected
                              ? 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                              : 'opacity-45 bg-slate-50/40 dark:bg-slate-950/30'
                          }`}
                        >
                          <td className="px-3 py-2">
                            <input
                              type="checkbox"
                              checked={item.row.selected}
                              onChange={(e) => {
                                const checked = e.target.checked;
                                commitSnapshot((prev) => ({
                                  ...prev,
                                  rows: prev.rows.map((r) =>
                                    r.id === item.row.id ? { ...r, selected: checked } : r
                                  ),
                                }));
                              }}
                              className="accent-emerald-500 rounded"
                            />
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-400">
                            {item.index + 1}
                          </td>
                          <td className="px-2 py-1.5 text-right">
                            <input
                              type="text"
                              disabled={!present.mapping.x}
                              value={rawX}
                              onChange={(e) => updateRowCoordinateCell(item.row.id, 'x', e.target.value)}
                              className={`w-24 bg-transparent hover:bg-slate-50 dark:hover:bg-slate-950 focus:bg-white dark:focus:bg-slate-950 border rounded-md px-1.5 py-1 text-xs font-mono tabular-nums text-right focus:outline-none focus:border-emerald-500 ${
                                item.x === null
                                  ? 'border-red-400/60 text-red-500 font-semibold'
                                  : 'border-transparent text-slate-900 dark:text-slate-100'
                              }`}
                            />
                          </td>
                          <td className="px-2 py-1.5 text-right">
                            <input
                              type="text"
                              disabled={!present.mapping.y}
                              value={rawY}
                              onChange={(e) => updateRowCoordinateCell(item.row.id, 'y', e.target.value)}
                              className={`w-24 bg-transparent hover:bg-slate-50 dark:hover:bg-slate-950 focus:bg-white dark:focus:bg-slate-950 border rounded-md px-1.5 py-1 text-xs font-mono tabular-nums text-right focus:outline-none focus:border-emerald-500 ${
                                item.y === null
                                  ? 'border-red-400/60 text-red-500 font-semibold'
                                  : 'border-transparent text-slate-900 dark:text-slate-100'
                              }`}
                            />
                          </td>
                          <td className="px-2 py-1.5 text-right">
                            <input
                              type="text"
                              disabled={!present.mapping.z}
                              value={present.mapping.z ? rawZ : '0'}
                              onChange={(e) => updateRowCoordinateCell(item.row.id, 'z', e.target.value)}
                              className="w-16 bg-transparent hover:bg-slate-50 dark:hover:bg-slate-950 focus:bg-white dark:focus:bg-slate-950 border border-transparent rounded-md px-1.5 py-1 text-xs font-mono tabular-nums text-right text-slate-500 dark:text-slate-400 focus:outline-none focus:border-emerald-500"
                            />
                          </td>

                          {present.enableBlocks && (
                            <>
                              <td className="px-3 py-1.5 min-w-[170px]">
                                <select
                                  value={item.row.overrideBlock ?? ''}
                                  onChange={(e) => {
                                    const v = e.target.value;
                                    commitSnapshot((prev) => ({
                                      ...prev,
                                      rows: prev.rows.map((r) =>
                                        r.id === item.row.id
                                          ? { ...r, overrideBlock: v || undefined }
                                          : r
                                      ),
                                    }));
                                  }}
                                  className={`w-full bg-slate-50 dark:bg-slate-950 border rounded-lg px-2 py-1 text-xs font-mono ${
                                    item.resolvedBlock
                                      ? 'border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100'
                                      : 'border-amber-500/60 text-amber-600 dark:text-amber-400'
                                  }`}
                                >
                                  <option value="">
                                    {item.resolvedBlock
                                      ? `Auto (${item.resolvedBlock})`
                                      : '(Aucun bloc assigné)'}
                                  </option>
                                  {bmSelectedBlocks.map((name) => (
                                    <option key={`bm_${name}`} value={name}>
                                      ★ {name}
                                    </option>
                                  ))}
                                  {drawingBlocks.map((b) => (
                                    <option key={b.name} value={b.name}>
                                      {b.name}
                                    </option>
                                  ))}
                                </select>
                              </td>
                              <td className="px-3 py-2 font-mono text-slate-600 dark:text-slate-300">
                                {item.resolvedBlockLayer}
                              </td>
                              <td className="px-3 py-2 font-mono text-slate-600 dark:text-slate-300 whitespace-nowrap">
                                <CadColorControl
                                  variant="badge"
                                  value={item.resolvedBlockColor}
                                  title={`Couleur de la ligne #${item.index + 1}`}
                                  onChange={(nextColor) =>
                                    commitSnapshot((prev) => ({
                                      ...prev,
                                      rows: prev.rows.map((r) =>
                                        r.id === item.row.id
                                          ? { ...r, overrideColor: nextColor }
                                          : r
                                      ),
                                    }))
                                  }
                                />
                              </td>
                              <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                                {item.resolvedBlockRotation}° / {item.resolvedBlockScale}×
                              </td>
                            </>
                          )}

                          {present.enableTexts && (
                            <>
                              <td className="px-2 py-1.5 min-w-[150px]">
                                <input
                                  type="text"
                                  value={
                                    item.row.overrideText !== undefined
                                      ? item.row.overrideText
                                      : item.resolvedText
                                  }
                                  onChange={(e) => updateRowTextCell(item.row.id, e.target.value)}
                                  placeholder="—"
                                  className="w-full bg-transparent hover:bg-slate-50 dark:hover:bg-slate-950 focus:bg-white dark:focus:bg-slate-950 border border-transparent rounded-md px-1.5 py-1 text-xs font-mono text-slate-800 dark:text-slate-200 focus:outline-none focus:border-emerald-500"
                                />
                              </td>
                              <td className="px-3 py-2 font-mono text-slate-600 dark:text-slate-300">
                                {item.resolvedTextLayer}
                              </td>
                            </>
                          )}

                          <td className="px-3 py-2 whitespace-nowrap">
                            {primaryHandle ? (
                              <button
                                type="button"
                                onClick={() =>
                                  CADService.zoomEntity({
                                    handle: primaryHandle,
                                    expectedDocument: activeFile,
                                    bringToFront: true,
                                  }).catch((e) =>
                                    addToast(`Zoom impossible : ${e?.message || e}`, 'error')
                                  )
                                }
                                title="Zoomer sur cette entité dans AutoCAD"
                                className={`inline-flex items-center gap-1 font-mono text-[11px] hover:underline ${
                                  hasPendingCadChanges
                                    ? 'text-amber-600 dark:text-amber-400'
                                    : 'text-emerald-600 dark:text-emerald-400'
                                }`}
                              >
                                <ZoomIn size={11} />
                                <span>#{primaryHandle}</span>
                              </button>
                            ) : (
                              <span className="text-[11px] text-slate-400">
                                {item.coordsValid ? 'Prêt' : 'X/Y req.'}
                              </span>
                            )}
                          </td>

                          <td className="px-3 py-2 text-right">
                            <button
                              type="button"
                              onClick={() =>
                                commitSnapshot((prev) => ({
                                  ...prev,
                                  rows: prev.rows.filter((r) => r.id !== item.row.id),
                                }))
                              }
                              className="p-1 text-slate-400 hover:text-red-500 transition-colors"
                              title="Retirer cette ligne (Annuler possible)"
                            >
                              <Trash2 size={13} />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {filteredPreview.length > 300 && (
                  <div className="px-4 py-2 text-xs text-slate-500 bg-slate-50 dark:bg-slate-950 border-t border-slate-200 dark:border-slate-800">
                    Affichage limité aux 300 premières lignes (les {filteredPreview.length} lignes seront bien traitées).
                  </div>
                )}
              </div>
            </div>
          )}

          {/* 4. Execution Result & AutoCAD Zoom Handles */}
          {lastResult && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <CheckCircle2 size={18} className="text-emerald-500" />
                  <h4 className="text-sm font-semibold text-slate-900 dark:text-white">
                    Résultat de l’implantation dans AutoCAD
                  </h4>
                </div>
                <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 dark:text-slate-300 tabular-nums">
                  <span>{lastResult.blocksCreated} bloc(s)</span>
                  <span aria-hidden="true">·</span>
                  <span>{lastResult.textsCreated} texte(s)</span>
                  <span aria-hidden="true">·</span>
                  <span>{lastResult.pointsCreated} point(s)</span>
                  {typeof lastResult.updatedCount === 'number' && lastResult.updatedCount > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{lastResult.updatedCount} mis à jour</span>
                    </>
                  )}
                  {lastResult.layersCreated > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{lastResult.layersCreated} calque(s) créé(s)</span>
                    </>
                  )}
                </div>
              </div>

              {lastResult.errors.length > 0 && (
                <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/20 text-xs text-red-600 dark:text-red-400 space-y-1">
                  {lastResult.errors.slice(0, 8).map((err, i) => (
                    <div key={i}>{err}</div>
                  ))}
                </div>
              )}

              {lastResult.handles.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    Cliquer un handle pour zoomer dans AutoCAD :
                  </div>
                  <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                    {lastResult.handles.slice(0, 60).map((h) => (
                      <button
                        key={`${h.kind}_${h.handle}`}
                        type="button"
                        onClick={() =>
                          CADService.zoomEntity({
                            handle: h.handle,
                            expectedDocument: activeFile,
                            bringToFront: true,
                          }).catch((e) => addToast(`Zoom impossible : ${e?.message || e}`, 'error'))
                        }
                        className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 hover:border-emerald-500 text-[11px] font-mono text-slate-700 dark:text-slate-300 inline-flex items-center gap-1"
                      >
                        <ZoomIn size={11} className="text-emerald-500" />
                        <span>{h.kind}</span>
                        <span className="text-slate-400">{h.handle}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        /* Export Tab */
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
            <div>
              <h4 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                <Download size={16} className="text-emerald-500" />
                Exporter les données depuis AutoCAD
              </h4>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Extrait les calques, blocs (X/Y/Z), points CAD ou sommets de polylignes du dessin actif vers Excel ou CSV.
              </p>
            </div>

            <div className="space-y-3">
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                  Données à extraire
                </label>
                <select
                  value={exportCadType}
                  onChange={(e) =>
                    setExportCadType(
                      e.target.value as 'all' | 'layers' | 'blocks' | 'coordinates'
                    )
                  }
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                >
                  <option value="all">Tout (Calques, Blocs X/Y/Z, Polylignes & Points)</option>
                  <option value="layers">Calques uniquement</option>
                  <option value="blocks">Blocs & coordonnées d&apos;insertion (X/Y/Z)</option>
                  <option value="coordinates">Coordonnées (Polylignes, Points & Blocs)</option>
                </select>
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                  Format
                </label>
                <select
                  value={exportCadFormat}
                  onChange={(e) => setExportCadFormat(e.target.value as 'xlsx' | 'csv')}
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                >
                  <option value="xlsx">Excel (.xlsx)</option>
                  <option value="csv">CSV (.csv)</option>
                </select>
              </div>

              <button
                type="button"
                onClick={handleExportFromAutoCAD}
                disabled={isExporting}
                className="w-full py-2.5 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs rounded-xl transition-colors inline-flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {isExporting ? <Loader2 size={15} className="animate-spin" /> : <Download size={15} />}
                Exporter depuis AutoCAD
              </button>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
            <div>
              <h4 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                <Settings2 size={16} className="text-emerald-500" />
                Exporter le tableau d’implantation préparé
              </h4>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Télécharge le tableau courant avec la résolution des blocs, textes et calques ({present.rows.length} ligne(s)).
              </p>
            </div>

            <div className="space-y-3">
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                  Format
                </label>
                <select
                  value={exportSheetFormat}
                  onChange={(e) => setExportSheetFormat(e.target.value as 'xlsx' | 'csv')}
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                >
                  <option value="xlsx">Excel (.xlsx)</option>
                  <option value="csv">CSV (.csv)</option>
                </select>
              </div>

              <button
                type="button"
                onClick={handleExportPreparedSheet}
                disabled={present.rows.length === 0}
                className="w-full py-2.5 border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 hover:border-emerald-500 text-slate-800 dark:text-slate-100 font-semibold text-xs rounded-xl transition-colors inline-flex items-center justify-center gap-2 disabled:opacity-50"
              >
                <Download size={15} />
                Télécharger le tableau préparé
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default ExcelInteractiveProcessor;
