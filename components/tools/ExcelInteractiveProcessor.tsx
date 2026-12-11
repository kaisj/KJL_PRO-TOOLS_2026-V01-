import React, { useState, useRef, useEffect, useMemo } from 'react';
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
  RotateCcw,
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
import { aciHex } from '../../utils/blockHighlightColors';
import BlockThumbnail from '../BlockThumbnail';
import BlockNameSelector, { SelectableBlockItem } from './BlockNameSelector';
import LayerComboSelector, { SelectableLayerItem } from './LayerComboSelector';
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

interface ImplantationResult {
  imported: number;
  layersCreated: number;
  blocksCreated: number;
  textsCreated: number;
  pointsCreated: number;
  handles: Array<{ kind: 'Bloc' | 'Texte' | 'Point'; handle: string }>;
  errors: string[];
}

const ACI_PRESETS = [
  { value: 'ByLayer', label: 'DuCalque (ByLayer)', hex: '#94a3b8' },
  { value: '1', label: '1 · Rouge', hex: '#ef4444' },
  { value: '2', label: '2 · Jaune', hex: '#eab308' },
  { value: '3', label: '3 · Vert', hex: '#22c55e' },
  { value: '4', label: '4 · Cyan', hex: '#06b6d4' },
  { value: '5', label: '5 · Bleu', hex: '#3b82f6' },
  { value: '6', label: '6 · Magenta', hex: '#a855f7' },
  { value: '7', label: '7 · Blanc / Noir', hex: '#cbd5e1' },
];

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

function parseCadNumber(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  let str = String(raw).trim();
  if (!str) return null;
  str = str.replace(/\s+/g, '');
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
  const [isExporting, setIsExporting] = useState(false);
  const [isRefreshingBlocks, setIsRefreshingBlocks] = useState(false);
  const [isPickingCadBlock, setIsPickingCadBlock] = useState(false);
  const [isRefreshingLayers, setIsRefreshingLayers] = useState(false);

  // Parsed Workbook / Table State
  const [fileName, setFileName] = useState('');
  const [workbookRef, setWorkbookRef] = useState<XLSX.WorkBook | null>(null);
  const [sheetNames, setSheetNames] = useState<string[]>([]);
  const [activeSheet, setActiveSheet] = useState('');
  const [columns, setColumns] = useState<string[]>([]);
  const [rows, setRows] = useState<ParsedRow[]>([]);
  const [mapping, setMapping] = useState<ColumnMapping>({ ...EMPTY_MAPPING });
  const [rowSearch, setRowSearch] = useState('');

  // CAD Context from Existing App State (BlockManager, BlockCounter, LayerManager)
  const [drawingBlocks, setDrawingBlocks] = useState<SelectableBlockItem[]>([]);
  const [drawingLayers, setDrawingLayers] = useState<SelectableLayerItem[]>([]);
  const [textStyles, setTextStyles] = useState<string[]>(['Standard']);
  const [bmSelectedBlocks, setBmSelectedBlocks] = useState<string[]>([]);
  const [bmActiveBlock, setBmActiveBlock] = useState<string | null>(null);

  // Entity Implantation Toggles (Blocs ET/OU Textes ET/OU Points)
  const [enableBlocks, setEnableBlocks] = useState(true);
  const [enableTexts, setEnableTexts] = useState(true);
  const [enablePoints, setEnablePoints] = useState(false);

  // Block Implantation Settings
  const [blockMode, setBlockMode] = useState<'single' | 'multi'>('single');
  const [singleBlockName, setSingleBlockName] = useState('');
  const [uniformBlockConfig, setUniformBlockConfig] = useState(true);
  const [blockLayer, setBlockLayer] = useState('KJL_BLOCS');
  const [blockNewLayerColor, setBlockNewLayerColor] = useState('3');
  const [blockColor, setBlockColor] = useState('ByLayer');
  const [blockRotation, setBlockRotation] = useState(0);
  const [blockScale, setBlockScale] = useState(1.0);
  const [useRotationColumn, setUseRotationColumn] = useState(true);
  const [useScaleColumn, setUseScaleColumn] = useState(true);
  const [useLayerColumnForBlocks, setUseLayerColumnForBlocks] = useState(false);
  const [useColorColumnForBlocks, setUseColorColumnForBlocks] = useState(false);
  const [multiBlockMappings, setMultiBlockMappings] = useState<Record<string, BlockTypeConfig>>({});

  // Text Implantation Settings
  const [textMode, setTextMode] = useState<'column' | 'template'>('column');
  const [textColumn, setTextColumn] = useState('');
  const [textTemplate, setTextTemplate] = useState('PT-{N}');
  const [textLayer, setTextLayer] = useState('KJL_TEXTES');
  const [textNewLayerColor, setTextNewLayerColor] = useState('2');
  const [textColor, setTextColor] = useState('ByLayer');
  const [textHeight, setTextHeight] = useState(2.5);
  const [textRotation, setTextRotation] = useState(0);
  const [textStyle, setTextStyle] = useState('Standard');
  const [textAlignment, setTextAlignment] = useState<'Left' | 'Center' | 'MiddleCenter'>('MiddleCenter');
  const [textOffsetX, setTextOffsetX] = useState(0);
  const [textOffsetY, setTextOffsetY] = useState(0);

  // Point Implantation Settings
  const [pointLayer, setPointLayer] = useState('KJL_POINTS');
  const [pointNewLayerColor, setPointNewLayerColor] = useState('1');
  const [pointColor, setPointColor] = useState('ByLayer');

  // Results & Export State
  const [lastResult, setLastResult] = useState<ImplantationResult | null>(null);
  const [exportCadType, setExportCadType] = useState<'all' | 'layers' | 'blocks' | 'coordinates'>('all');
  const [exportCadFormat, setExportCadFormat] = useState<'xlsx' | 'csv'>('xlsx');
  const [exportSheetFormat, setExportSheetFormat] = useState<'xlsx' | 'csv'>('xlsx');

  const cacheSuffix = activeFile || 'default';

  // Sync BlockManager Selection & Workspace Cached Inventory
  const hydrateFromExistingCaches = () => {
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
  };

  useEffect(() => {
    hydrateFromExistingCaches();
  }, [activeFile, isActive]);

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
  }, [activeFile]);

  // If no single block is selected yet and Block Manager has a selection or active block, prefill nicely
  useEffect(() => {
    if (!singleBlockName) {
      if (bmSelectedBlocks.length === 1) {
        setSingleBlockName(bmSelectedBlocks[0]);
      } else if (bmActiveBlock) {
        setSingleBlockName(bmActiveBlock);
      }
    }
  }, [bmSelectedBlocks, bmActiveBlock, singleBlockName]);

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
      .catch(() => {
        // Optional enhancement; keep Standard default
      });
  }, [isActive, isConnected, activeFile]);

  // Auto-offset text slightly if both block and text are enabled and offsets were untouched
  const handleToggleBothOffsets = (nextBlocks: boolean, nextTexts: boolean) => {
    if (nextBlocks && nextTexts && textOffsetX === 0 && textOffsetY === 0) {
      setTextOffsetX(1.5);
      setTextOffsetY(1.5);
    }
  };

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
      // Merge newly seen blocks into drawingBlocks list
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
    // Ensure unique headers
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
    setColumns(headers);
    setRows(parsedRows);
    setMapping(detected);
    setLastResult(null);

    if (detected.text) {
      setTextColumn(detected.text);
      setTextMode('column');
    }
    if (detected.block) {
      // Check how many distinct block values are in that column
      const distinct = new Set(
        parsedRows
          .map((r) => String(r.data[detected.block] ?? '').trim())
          .filter(Boolean)
      );
      if (distinct.size > 1) {
        setBlockMode('multi');
      }
    }

    addToast(
      `${parsedRows.length} ligne(s) chargée(s) depuis ${sourceLabel}.`,
      'success'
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

  const addManualRow = () => {
    const cols = columns.length > 0 ? columns : ['X', 'Y', 'Z', 'Texte', 'Bloc'];
    if (columns.length === 0) {
      setColumns(cols);
      setMapping({
        ...EMPTY_MAPPING,
        x: 'X',
        y: 'Y',
        z: 'Z',
        text: 'Texte',
        block: 'Bloc',
      });
      setTextColumn('Texte');
    }
    const emptyData: Record<string, unknown> = {};
    cols.forEach((c) => {
      emptyData[c] = '';
    });
    setRows((prev) => [
      ...prev,
      { id: `manual_${Date.now()}_${prev.length}`, selected: true, data: emptyData },
    ]);
  };

  const drawingBlockMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const b of drawingBlocks) {
      map.set(b.name.toLowerCase(), b.name);
    }
    return map;
  }, [drawingBlocks]);

  // Distinct block/type keys detected from mapped Excel column
  const detectedBlockTypes = useMemo(() => {
    if (!mapping.block) return [] as Array<{ key: string; count: number }>;
    const counts = new Map<string, number>();
    for (const r of rows) {
      if (!r.selected) continue;
      const raw = String(r.data[mapping.block] ?? '').trim();
      const key = raw || '(Sans valeur)';
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([key, count]) => ({ key, count }))
      .sort((a, b) => b.count - a.count);
  }, [rows, mapping.block]);

  // Keep multiBlockMappings synchronized with detected types & auto-match drawing block names
  useEffect(() => {
    if (detectedBlockTypes.length === 0) return;
    setMultiBlockMappings((prev) => {
      const next: Record<string, BlockTypeConfig> = { ...prev };
      let changed = false;
      for (const { key } of detectedBlockTypes) {
        if (!next[key]) {
          const autoMatch =
            key !== '(Sans valeur)' ? drawingBlockMap.get(key.toLowerCase()) || '' : '';
          next[key] = {
            targetBlock: autoMatch || singleBlockName || '',
            layer: blockLayer || 'KJL_BLOCS',
            color: blockColor || 'ByLayer',
            rotation: blockRotation,
            scale: blockScale,
          };
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [detectedBlockTypes, drawingBlockMap]);

  // When only 1 distinct block type is active in multi-mode, tell user cleanly that 1 config applies everywhere
  const activeDistinctTargets = useMemo(() => {
    if (blockMode === 'single') {
      return singleBlockName.trim() ? [singleBlockName.trim()] : [];
    }
    const set = new Set<string>();
    for (const { key } of detectedBlockTypes) {
      const target = multiBlockMappings[key]?.targetBlock?.trim();
      if (target) set.add(target);
    }
    return Array.from(set);
  }, [blockMode, singleBlockName, detectedBlockTypes, multiBlockMappings]);

  const effectiveUniformMode =
    blockMode === 'single' || uniformBlockConfig || activeDistinctTargets.length <= 1;

  // Format resolved text for any row
  const resolveRowText = (row: ParsedRow, index: number): string => {
    if (textMode === 'column') {
      const col = textColumn || mapping.text;
      if (!col) return '';
      return String(row.data[col] ?? '').trim();
    }
    const xVal = mapping.x ? parseCadNumber(row.data[mapping.x]) : null;
    const yVal = mapping.y ? parseCadNumber(row.data[mapping.y]) : null;
    const zVal = mapping.z ? parseCadNumber(row.data[mapping.z]) : 0;
    const colVal = (textColumn || mapping.text)
      ? String(row.data[textColumn || mapping.text] ?? '').trim()
      : '';
    const blocVal = mapping.block ? String(row.data[mapping.block] ?? '').trim() : '';

    return textTemplate
      .replace(/\{N\}/gi, String(index + 1))
      .replace(/\{COL\}/gi, colVal)
      .replace(/\{TEXTE\}/gi, colVal)
      .replace(/\{BLOC\}/gi, blocVal)
      .replace(/\{X\}/gi, xVal !== null ? String(xVal) : '')
      .replace(/\{Y\}/gi, yVal !== null ? String(yVal) : '')
      .replace(/\{Z\}/gi, zVal !== null ? String(zVal) : '0')
      .replace(/\{COL:([^}]+)\}/gi, (_, cName) => String(row.data[cName.trim()] ?? '').trim());
  };

  // Resolve final Block, Layer, Color, Rotation, Scale for each row
  const resolvedPreview = useMemo(() => {
    return rows.map((row, idx) => {
      const x = mapping.x ? parseCadNumber(row.data[mapping.x]) : null;
      const y = mapping.y ? parseCadNumber(row.data[mapping.y]) : null;
      const z = mapping.z ? parseCadNumber(row.data[mapping.z]) ?? 0 : 0;
      const coordsValid = x !== null && y !== null;

      // Block resolution
      const excelTypeKey = mapping.block
        ? String(row.data[mapping.block] ?? '').trim() || '(Sans valeur)'
        : '(Sans valeur)';
      const typeCfg = multiBlockMappings[excelTypeKey];

      let resolvedBlock = '';
      if (row.overrideBlock && row.overrideBlock.trim()) {
        resolvedBlock = row.overrideBlock.trim();
      } else if (blockMode === 'single') {
        resolvedBlock = singleBlockName.trim();
      } else {
        resolvedBlock = typeCfg?.targetBlock?.trim() || '';
        if (!resolvedBlock && excelTypeKey !== '(Sans valeur)' && drawingBlockMap.has(excelTypeKey.toLowerCase())) {
          resolvedBlock = drawingBlockMap.get(excelTypeKey.toLowerCase()) || '';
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
          : effectiveUniformMode
            ? blockLayer.trim() || '0'
            : typeCfg?.layer?.trim() || blockLayer.trim() || '0';

      const resolvedBlockColor =
        useColorColumnForBlocks && rowExcelColor
          ? rowExcelColor
          : effectiveUniformMode
            ? blockColor
            : typeCfg?.color || blockColor;

      const resolvedBlockRotation =
        useRotationColumn && rowExcelRot !== null
          ? rowExcelRot
          : effectiveUniformMode
            ? blockRotation
            : typeCfg?.rotation ?? blockRotation;

      const resolvedBlockScale =
        useScaleColumn && rowExcelScale !== null && rowExcelScale !== 0
          ? rowExcelScale
          : effectiveUniformMode
            ? blockScale
            : typeCfg?.scale ?? blockScale;

      const resolvedText = resolveRowText(row, idx);
      const resolvedTextLayer = textLayer.trim() || '0';
      const resolvedTextHeight = rowExcelHeight !== null && rowExcelHeight > 0 ? rowExcelHeight : textHeight;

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
  }, [
    rows,
    mapping,
    blockMode,
    singleBlockName,
    multiBlockMappings,
    drawingBlockMap,
    effectiveUniformMode,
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
  ]);

  const filteredPreview = useMemo(() => {
    const q = rowSearch.trim().toLowerCase();
    if (!q) return resolvedPreview;
    return resolvedPreview.filter((item) => {
      if (item.resolvedBlock.toLowerCase().includes(q)) return true;
      if (item.resolvedText.toLowerCase().includes(q)) return true;
      return Object.values(item.row.data).some((v) => String(v ?? '').toLowerCase().includes(q));
    });
  }, [resolvedPreview, rowSearch]);

  const existingLayerSet = useMemo(
    () => new Set(drawingLayers.map((l) => l.name.toLowerCase())),
    [drawingLayers]
  );

  // Compute Implantation Plan Summary
  const implantationPlan = useMemo(() => {
    const activeItems = resolvedPreview.filter((i) => i.row.selected);
    const validCoordItems = activeItems.filter((i) => i.coordsValid);
    const invalidCoordCount = activeItems.length - validCoordItems.length;

    const blocksToInsert = enableBlocks
      ? validCoordItems.filter((i) => Boolean(i.resolvedBlock))
      : [];
    const missingBlockCount = enableBlocks
      ? validCoordItems.length - blocksToInsert.length
      : 0;
    const unknownBlockDefs = Array.from(
      new Set(
        blocksToInsert
          .filter((i) => drawingBlocks.length > 0 && !i.blockExistsInDrawing)
          .map((i) => i.resolvedBlock)
      )
    );

    const textsToCreate = enableTexts
      ? validCoordItems.filter((i) => Boolean(i.resolvedText))
      : [];
    const pointsToCreate = enablePoints ? validCoordItems : [];

    // Determine any new layers that don't exist yet in drawingLayers
    const layersNeeded = new Map<string, string>();
    const registerLayer = (layerName: string, color: string) => {
      const clean = layerName.trim();
      if (!clean || clean === '0' || existingLayerSet.has(clean.toLowerCase())) return;
      if (!layersNeeded.has(clean)) layersNeeded.set(clean, color || '7');
    };
    if (enableBlocks) {
      for (const item of blocksToInsert) {
        registerLayer(item.resolvedBlockLayer, blockNewLayerColor);
      }
    }
    if (enableTexts) {
      for (const item of textsToCreate) {
        registerLayer(item.resolvedTextLayer, textNewLayerColor);
      }
    }
    if (enablePoints) {
      for (const _item of pointsToCreate) {
        registerLayer(pointLayer, pointNewLayerColor);
      }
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
        color: color === 'ByLayer' ? '7' : color,
        linetype: 'CONTINUOUS',
        visible: true,
      })),
    };
  }, [
    resolvedPreview,
    enableBlocks,
    enableTexts,
    enablePoints,
    drawingBlocks.length,
    existingLayerSet,
    blockNewLayerColor,
    textNewLayerColor,
    pointLayer,
    pointNewLayerColor,
  ]);

  const toggleAllRows = () => {
    const allSelected = rows.length > 0 && rows.every((r) => r.selected);
    setRows((prev) => prev.map((r) => ({ ...r, selected: !allSelected })));
  };

  const applyAllMultiBlockSame = (blockName: string) => {
    setMultiBlockMappings((prev) => {
      const next = { ...prev };
      for (const { key } of detectedBlockTypes) {
        next[key] = {
          ...(next[key] || {
            layer: blockLayer,
            color: blockColor,
            rotation: blockRotation,
            scale: blockScale,
          }),
          targetBlock: blockName,
        };
      }
      return next;
    });
  };

  const handleImplantInAutoCAD = async () => {
    if (!enableBlocks && !enableTexts && !enablePoints) {
      addToast('Activez au moins un type d’entité à implanter (Blocs, Textes ou Points).', 'warning');
      return;
    }
    if (rows.length === 0) {
      addToast('Chargez un fichier Excel/CSV ou ajoutez une ligne avant d’implanter.', 'warning');
      return;
    }
    if (!mapping.x || !mapping.y) {
      addToast('Veuillez mapper les colonnes X et Y.', 'warning');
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
                x: item.x!,
                y: item.y!,
                z: item.z,
                layer: pointLayer.trim() || '0',
                color: pointColor === 'ByLayer' ? '' : pointColor,
              }))
            : undefined,
        blocks:
          implantationPlan.blocksToInsert.length > 0
            ? implantationPlan.blocksToInsert.map((item) => ({
                name: item.resolvedBlock,
                x: item.x!,
                y: item.y!,
                z: item.z,
                layer: item.resolvedBlockLayer,
                color: item.resolvedBlockColor === 'ByLayer' ? '' : item.resolvedBlockColor,
                rotation: item.resolvedBlockRotation,
                scale: item.resolvedBlockScale,
              }))
            : undefined,
        texts:
          implantationPlan.textsToCreate.length > 0
            ? implantationPlan.textsToCreate.map((item) => ({
                text: item.resolvedText,
                x: item.x! + textOffsetX,
                y: item.y! + textOffsetY,
                z: item.z,
                layer: item.resolvedTextLayer,
                height: item.resolvedTextHeight,
                rotation: textRotation,
                style: textStyle,
                alignment: textAlignment,
                color: textColor === 'ByLayer' ? '' : textColor,
              }))
            : undefined,
      };

      const res = await CADService.importExcelData(payload);
      const details = res?.details || {};
      const blockHandles: string[] = Array.isArray(details?.blocks?.handles) ? details.blocks.handles : [];
      const textHandles: string[] = Array.isArray(details?.texts?.handles) ? details.texts.handles : [];
      const pointHandles: string[] = Array.isArray(details?.coordinates?.handles) ? details.coordinates.handles : [];
      const errors: string[] = [
        ...(Array.isArray(details?.blocks?.errors) ? details.blocks.errors : []),
        ...(Array.isArray(details?.texts?.errors) ? details.texts.errors : []),
        ...(Array.isArray(details?.coordinates?.errors) ? details.coordinates.errors : []),
      ];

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
            const norm = normalizeLayers(fresh);
            setDrawingLayers(norm);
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
        addToast(
          errors[0] || 'Aucune entité n’a pu être créée dans AutoCAD.',
          'warning'
        );
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      addToast(`Implantation AutoCAD impossible : ${msg}`, 'error');
    } finally {
      setIsImplanting(false);
    }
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
      Z: item.z,
      Bloc_CAD: enableBlocks ? item.resolvedBlock : '',
      Calque_Bloc: enableBlocks ? item.resolvedBlockLayer : '',
      Rotation: enableBlocks ? item.resolvedBlockRotation : '',
      Echelle: enableBlocks ? item.resolvedBlockScale : '',
      Texte_CAD: enableTexts ? item.resolvedText : '',
      Calque_Texte: enableTexts ? item.resolvedTextLayer : '',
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

  const renderColorControl = (value: string, onChange: (v: string) => void) => (
    <div className="flex items-center gap-1.5">
      <span
        className="w-4 h-4 rounded border border-slate-300 dark:border-slate-700 shrink-0"
        style={{
          backgroundColor:
            value === 'ByLayer'
              ? '#94a3b8'
              : value === '7'
                ? '#e2e8f0'
                : aciHex(value),
        }}
      />
      <select
        value={ACI_PRESETS.some((p) => p.value === value) ? value : 'custom'}
        onChange={(e) => {
          if (e.target.value !== 'custom') onChange(e.target.value);
        }}
        className="flex-1 min-w-0 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-2.5 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-500"
      >
        {ACI_PRESETS.map((p) => (
          <option key={p.value} value={p.value}>
            {p.label}
          </option>
        ))}
        {!ACI_PRESETS.some((p) => p.value === value) && (
          <option value="custom">ACI #{value}</option>
        )}
      </select>
      <input
        type="text"
        value={value === 'ByLayer' ? '' : value}
        onChange={(e) => {
          const val = e.target.value.trim();
          onChange(val || 'ByLayer');
        }}
        placeholder="ACI"
        title="Code couleur ACI (1-255) ou vide pour ByLayer"
        className="w-14 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-2 py-2 text-xs font-mono tabular-nums text-center text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-500"
      />
    </div>
  );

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
            const isChosen = blockMode === 'single' && singleBlockName === name;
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
                  Importez un fichier .xlsx, .xls ou .csv (séparateurs ; ou , et virgules décimales gérés automatiquement).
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

            {rows.length === 0 ? (
              <div
                onClick={() => fileInputRef.current?.click()}
                className="border border-dashed border-slate-300 dark:border-slate-700 hover:border-emerald-500 rounded-xl p-8 text-center cursor-pointer transition-colors bg-slate-50/50 dark:bg-slate-950/50"
              >
                <FileSpreadsheet className="w-10 h-10 text-slate-400 mx-auto mb-3" />
                <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                  Cliquez pour sélectionner un relevé Excel ou CSV
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Détection automatique des colonnes X, Y, Z, Bloc, Texte, Calque, Rotation et Échelle
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800 text-xs">
                  <div className="flex flex-wrap items-center gap-2 text-slate-600 dark:text-slate-300 tabular-nums">
                    <span className="font-semibold text-slate-900 dark:text-white">{fileName || 'Saisie manuelle'}</span>
                    <span aria-hidden="true">·</span>
                    <span>{rows.length} ligne(s)</span>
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
                        value={mapping[key]}
                        onChange={(e) => {
                          const val = e.target.value;
                          setMapping((prev) => ({ ...prev, [key]: val }));
                          if (key === 'text' && val) setTextColumn(val);
                        }}
                        className={`w-full bg-slate-50 dark:bg-slate-950 border rounded-xl px-2.5 py-1.5 text-xs focus:outline-none focus:border-emerald-500 ${
                          (key === 'x' || key === 'y') && !mapping[key]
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
                    checked={enableBlocks}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setEnableBlocks(next);
                      handleToggleBothOffsets(next, enableTexts);
                    }}
                    className="w-4 h-4 accent-emerald-500 rounded"
                  />
                  <Box size={16} className="text-emerald-500" />
                  <span className="text-sm font-semibold text-slate-900 dark:text-white">
                    2A. Implanter des Blocs
                  </span>
                </label>

                {enableBlocks && (
                  <div className="flex items-center p-1 bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl">
                    <button
                      type="button"
                      onClick={() => setBlockMode('single')}
                      className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                        blockMode === 'single'
                          ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                          : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      Bloc unique (partout)
                    </button>
                    <button
                      type="button"
                      onClick={() => setBlockMode('multi')}
                      className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                        blockMode === 'multi'
                          ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                          : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      Blocs différents
                    </button>
                  </div>
                )}
              </div>

              {enableBlocks && (
                <div className="space-y-5">
                  {blockMode === 'single' ? (
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                          Bloc à implanter sur toutes les coordonnées actives
                        </label>
                        <button
                          type="button"
                          onClick={() =>
                            pickBlockInAutoCAD((picked) => setSingleBlockName(picked[0]))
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
                            blockName={singleBlockName}
                            docKey={activeFile}
                            className="w-10 h-10"
                            iconSize={20}
                            showOriginCrosshair
                          />
                        </div>
                        <div className="flex-1 min-w-0">
                          <BlockNameSelector
                            value={singleBlockName}
                            onChange={setSingleBlockName}
                            blocks={drawingBlocks}
                            onRefresh={refreshDrawingBlocks}
                            isRefreshing={isRefreshingBlocks}
                            placeholder="Choisir un bloc du dessin ou taper son nom..."
                            inputClassName="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-500"
                          />
                        </div>
                      </div>

                      {renderBlockManagerChips((name) => setSingleBlockName(name))}
                    </div>
                  ) : (
                    <div className="space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="text-slate-600 dark:text-slate-300">
                          {mapping.block
                            ? `${detectedBlockTypes.length} type(s) détecté(s) dans la colonne « ${mapping.block} »`
                            : 'Aucune colonne Bloc mappée — mappez une colonne ci-dessus ou choisissez un bloc par ligne dans le tableau.'}
                        </span>
                        <label className="flex items-center gap-2 cursor-pointer text-xs font-medium text-slate-700 dark:text-slate-200">
                          <input
                            type="checkbox"
                            checked={uniformBlockConfig}
                            onChange={(e) => setUniformBlockConfig(e.target.checked)}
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
                                    <th className="px-3 py-2 text-right font-medium">Rot° / Éch.</th>
                                  </>
                                )}
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                              {detectedBlockTypes.map(({ key, count }) => {
                                const cfg = multiBlockMappings[key] || {
                                  targetBlock: '',
                                  layer: blockLayer,
                                  color: blockColor,
                                  rotation: blockRotation,
                                  scale: blockScale,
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
                                              setMultiBlockMappings((prev) => ({
                                                ...prev,
                                                [key]: { ...cfg, targetBlock: val },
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
                                              setMultiBlockMappings((prev) => ({
                                                ...prev,
                                                [key]: { ...cfg, targetBlock: picked[0] },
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
                                              setMultiBlockMappings((prev) => ({
                                                ...prev,
                                                [key]: { ...cfg, layer: val },
                                              }))
                                            }
                                            layers={drawingLayers}
                                            showNewBadge={false}
                                            inputClassName="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5 text-xs font-mono text-slate-900 dark:text-slate-100"
                                          />
                                        </td>
                                        <td className="px-3 py-2 align-top">
                                          <div className="flex items-center justify-end gap-1">
                                            <input
                                              type="number"
                                              value={cfg.rotation}
                                              onChange={(e) =>
                                                setMultiBlockMappings((prev) => ({
                                                  ...prev,
                                                  [key]: {
                                                    ...cfg,
                                                    rotation: parseFloat(e.target.value) || 0,
                                                  },
                                                }))
                                              }
                                              title="Rotation (°)"
                                              className="w-16 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg px-2 py-1.5 text-xs font-mono tabular-nums text-right"
                                            />
                                            <input
                                              type="number"
                                              step="0.1"
                                              value={cfg.scale}
                                              onChange={(e) =>
                                                setMultiBlockMappings((prev) => ({
                                                  ...prev,
                                                  [key]: {
                                                    ...cfg,
                                                    scale: parseFloat(e.target.value) || 1.0,
                                                  },
                                                }))
                                              }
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

                  {/* Shared Global Block Parameters (always active in single-block or uniform mode) */}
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
                            value={blockLayer}
                            onChange={setBlockLayer}
                            layers={drawingLayers}
                            onRefresh={refreshDrawingLayers}
                            isRefreshing={isRefreshingLayers}
                          />
                          {blockLayer.trim() && !existingLayerSet.has(blockLayer.trim().toLowerCase()) && blockLayer.trim() !== '0' && (
                            <div className="pt-1 flex items-center gap-2 text-[11px] text-slate-500">
                              <span>Couleur du nouveau calque :</span>
                              <input
                                type="number"
                                min={1}
                                max={255}
                                value={blockNewLayerColor}
                                onChange={(e) => setBlockNewLayerColor(e.target.value)}
                                className="w-14 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded px-1.5 py-0.5 text-xs font-mono tabular-nums"
                              />
                            </div>
                          )}
                        </div>

                        <div className="space-y-1.5">
                          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                            Couleur du bloc (ACI)
                          </label>
                          {renderColorControl(blockColor, setBlockColor)}
                        </div>

                        <div className="space-y-1.5">
                          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                            Rotation (°)
                          </label>
                          <input
                            type="number"
                            step="1"
                            value={blockRotation}
                            onChange={(e) => setBlockRotation(parseFloat(e.target.value) || 0)}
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
                            value={blockScale}
                            onChange={(e) => setBlockScale(parseFloat(e.target.value) || 1.0)}
                            className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs font-mono tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-500"
                          />
                        </div>
                      </div>

                      {(mapping.rotation || mapping.scale || mapping.layer || mapping.color) && (
                        <div className="flex flex-wrap gap-4 text-xs text-slate-600 dark:text-slate-400">
                          {mapping.rotation && (
                            <label className="flex items-center gap-1.5 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={useRotationColumn}
                                onChange={(e) => setUseRotationColumn(e.target.checked)}
                                className="accent-emerald-500 rounded"
                              />
                              Priorité à la colonne « {mapping.rotation} »
                            </label>
                          )}
                          {mapping.scale && (
                            <label className="flex items-center gap-1.5 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={useScaleColumn}
                                onChange={(e) => setUseScaleColumn(e.target.checked)}
                                className="accent-emerald-500 rounded"
                              />
                              Priorité à la colonne « {mapping.scale} »
                            </label>
                          )}
                          {mapping.layer && (
                            <label className="flex items-center gap-1.5 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={useLayerColumnForBlocks}
                                onChange={(e) => setUseLayerColumnForBlocks(e.target.checked)}
                                className="accent-emerald-500 rounded"
                              />
                              Utiliser colonne calque « {mapping.layer} »
                            </label>
                          )}
                          {mapping.color && (
                            <label className="flex items-center gap-1.5 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={useColorColumnForBlocks}
                                onChange={(e) => setUseColorColumnForBlocks(e.target.checked)}
                                className="accent-emerald-500 rounded"
                              />
                              Utiliser colonne couleur « {mapping.color} »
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
                      checked={enableTexts}
                      onChange={(e) => {
                        const next = e.target.checked;
                        setEnableTexts(next);
                        handleToggleBothOffsets(enableBlocks, next);
                      }}
                      className="w-4 h-4 accent-emerald-500 rounded"
                    />
                    <TypeIcon size={16} className="text-emerald-500" />
                    <span className="text-sm font-semibold text-slate-900 dark:text-white">
                      2B. Implanter des Textes
                    </span>
                  </label>

                  {enableTexts && (
                    <div className="flex items-center p-0.5 bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg">
                      <button
                        type="button"
                        onClick={() => setTextMode('column')}
                        className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                          textMode === 'column'
                            ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                            : 'text-slate-500'
                        }`}
                      >
                        Colonne Excel
                      </button>
                      <button
                        type="button"
                        onClick={() => setTextMode('template')}
                        className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                          textMode === 'template'
                            ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                            : 'text-slate-500'
                        }`}
                      >
                        Modèle
                      </button>
                    </div>
                  )}
                </div>

                {enableTexts && (
                  <div className="space-y-3">
                    {textMode === 'column' ? (
                      <div className="space-y-1">
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                          Colonne source du texte
                        </label>
                        <select
                          value={textColumn || mapping.text}
                          onChange={(e) => setTextColumn(e.target.value)}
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
                          value={textTemplate}
                          onChange={(e) => setTextTemplate(e.target.value)}
                          placeholder="Ex: PT-{N} ({COL}) Z={Z}"
                          className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-500"
                        />
                        <div className="flex flex-wrap gap-1">
                          {['{N}', '{COL}', '{BLOC}', '{X}', '{Y}', '{Z}'].map((tok) => (
                            <button
                              key={tok}
                              type="button"
                              onClick={() => setTextTemplate((prev) => `${prev}${tok}`)}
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
                        value={textLayer}
                        onChange={setTextLayer}
                        layers={drawingLayers}
                        onRefresh={refreshDrawingLayers}
                        isRefreshing={isRefreshingLayers}
                      />
                      {textLayer.trim() && !existingLayerSet.has(textLayer.trim().toLowerCase()) && textLayer.trim() !== '0' && (
                        <div className="flex items-center gap-2 text-[11px] text-slate-500">
                          <span>Couleur du nouveau calque :</span>
                          <input
                            type="number"
                            min={1}
                            max={255}
                            value={textNewLayerColor}
                            onChange={(e) => setTextNewLayerColor(e.target.value)}
                            className="w-14 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded px-1.5 py-0.5 text-xs font-mono tabular-nums"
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
                          value={textHeight}
                          onChange={(e) => setTextHeight(parseFloat(e.target.value) || 2.5)}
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
                          value={textRotation}
                          onChange={(e) => setTextRotation(parseFloat(e.target.value) || 0)}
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
                          value={textOffsetX}
                          onChange={(e) => setTextOffsetX(parseFloat(e.target.value) || 0)}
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
                          value={textOffsetY}
                          onChange={(e) => setTextOffsetY(parseFloat(e.target.value) || 0)}
                          className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs font-mono tabular-nums"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                          Style de texte
                        </label>
                        <select
                          value={textStyle}
                          onChange={(e) => setTextStyle(e.target.value)}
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
                          value={textAlignment}
                          onChange={(e) =>
                            setTextAlignment(e.target.value as 'Left' | 'Center' | 'MiddleCenter')
                          }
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
                        Couleur du texte (ACI)
                      </label>
                      {renderColorControl(textColor, setTextColor)}
                    </div>
                  </div>
                )}
              </div>

              {/* Points CAD Option */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
                <label className="flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={enablePoints}
                    onChange={(e) => setEnablePoints(e.target.checked)}
                    className="w-4 h-4 accent-emerald-500 rounded"
                  />
                  <Crosshair size={15} className="text-emerald-500" />
                  <span className="text-sm font-semibold text-slate-900 dark:text-white">
                    2C. Créer aussi des Points CAD (DBPoint)
                  </span>
                </label>

                {enablePoints && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                    <div className="space-y-1">
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                        Calque des points
                      </label>
                      <LayerComboSelector
                        value={pointLayer}
                        onChange={setPointLayer}
                        layers={drawingLayers}
                        showNewBadge={false}
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                        Couleur (ACI)
                      </label>
                      {renderColorControl(pointColor, setPointColor)}
                    </div>
                    {pointLayer.trim() && !existingLayerSet.has(pointLayer.trim().toLowerCase()) && pointLayer.trim() !== '0' && (
                      <div className="sm:col-span-2 flex items-center gap-2 text-[11px] text-amber-600 dark:text-amber-400">
                        <span>Nouveau calque « {pointLayer} » · Couleur :</span>
                        <input
                          type="number"
                          min={1}
                          max={255}
                          value={pointNewLayerColor}
                          onChange={(e) => setPointNewLayerColor(e.target.value)}
                          className="w-14 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded px-1.5 py-0.5 text-xs font-mono tabular-nums"
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* 3. Interactive Preview Table + Execution Bar */}
          {rows.length > 0 && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
              <div className="p-5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h4 className="text-sm font-semibold text-slate-900 dark:text-white">
                    3. Prévisualisation et contrôle avant implantation CAD
                  </h4>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                    <span>{implantationPlan.validCoordCount} coordonnée(s) valide(s)</span>
                    {enableBlocks && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{implantationPlan.blocksToInsert.length} bloc(s)</span>
                      </>
                    )}
                    {enableTexts && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{implantationPlan.textsToCreate.length} texte(s)</span>
                      </>
                    )}
                    {enablePoints && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{implantationPlan.pointsToCreate.length} point(s)</span>
                      </>
                    )}
                    {implantationPlan.newLayers.length > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-amber-600 dark:text-amber-400">
                          {implantationPlan.newLayers.length} nouveau(x) calque(s) à créer
                        </span>
                      </>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={rowSearch}
                    onChange={(e) => setRowSearch(e.target.value)}
                    placeholder="Filtrer les lignes..."
                    className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-500"
                  />
                  <button
                    type="button"
                    onClick={handleExportPreparedSheet}
                    className="px-3 py-1.5 text-xs font-medium rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 hover:border-emerald-500 text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <Download size={13} />
                    Sauver tableau
                  </button>
                  <button
                    type="button"
                    onClick={handleImplantInAutoCAD}
                    disabled={isImplanting}
                    className="px-5 py-2 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs rounded-xl transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0 disabled:opacity-50"
                  >
                    {isImplanting ? (
                      <Loader2 size={15} className="animate-spin" />
                    ) : (
                      <Play size={15} />
                    )}
                    Implanter dans AutoCAD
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

              <div className="overflow-x-auto max-h-[420px]">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 dark:text-slate-400 sticky top-0 z-10 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="px-3 py-2.5 text-left w-10">
                        <button type="button" onClick={toggleAllRows} className="hover:text-emerald-500">
                          {rows.every((r) => r.selected) ? (
                            <CheckSquare size={15} className="text-emerald-500" />
                          ) : (
                            <Square size={15} />
                          )}
                        </button>
                      </th>
                      <th className="px-3 py-2.5 text-right w-12">#</th>
                      <th className="px-3 py-2.5 text-right">X</th>
                      <th className="px-3 py-2.5 text-right">Y</th>
                      <th className="px-3 py-2.5 text-right">Z</th>
                      {enableBlocks && (
                        <>
                          <th className="px-3 py-2.5 text-left">Bloc CAD (modifiable)</th>
                          <th className="px-3 py-2.5 text-left">Calque Bloc</th>
                          <th className="px-3 py-2.5 text-right">Rot / Éch</th>
                        </>
                      )}
                      {enableTexts && (
                        <>
                          <th className="px-3 py-2.5 text-left">Texte CAD</th>
                          <th className="px-3 py-2.5 text-left">Calque Texte</th>
                        </>
                      )}
                      <th className="px-3 py-2.5 text-right w-10">Suppr.</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {filteredPreview.slice(0, 300).map((item) => (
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
                            onChange={(e) =>
                              setRows((prev) =>
                                prev.map((r) =>
                                  r.id === item.row.id ? { ...r, selected: e.target.checked } : r
                                )
                              )
                            }
                            className="accent-emerald-500 rounded"
                          />
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-400">
                          {item.index + 1}
                        </td>
                        <td
                          className={`px-3 py-2 text-right font-mono tabular-nums ${
                            item.x === null ? 'text-red-500 font-semibold' : 'text-slate-900 dark:text-slate-100'
                          }`}
                        >
                          {item.x !== null ? item.x.toFixed(3) : '—'}
                        </td>
                        <td
                          className={`px-3 py-2 text-right font-mono tabular-nums ${
                            item.y === null ? 'text-red-500 font-semibold' : 'text-slate-900 dark:text-slate-100'
                          }`}
                        >
                          {item.y !== null ? item.y.toFixed(3) : '—'}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          {item.z.toFixed(3)}
                        </td>

                        {enableBlocks && (
                          <>
                            <td className="px-3 py-1.5 min-w-[170px]">
                              <select
                                value={item.row.overrideBlock ?? ''}
                                onChange={(e) => {
                                  const v = e.target.value;
                                  setRows((prev) =>
                                    prev.map((r) =>
                                      r.id === item.row.id
                                        ? { ...r, overrideBlock: v || undefined }
                                        : r
                                    )
                                  );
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
                            <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400">
                              {item.resolvedBlockRotation}° / {item.resolvedBlockScale}×
                            </td>
                          </>
                        )}

                        {enableTexts && (
                          <>
                            <td className="px-3 py-2 font-mono text-slate-800 dark:text-slate-200 max-w-[200px] truncate">
                              {item.resolvedText || <span className="text-slate-400">—</span>}
                            </td>
                            <td className="px-3 py-2 font-mono text-slate-600 dark:text-slate-300">
                              {item.resolvedTextLayer}
                            </td>
                          </>
                        )}

                        <td className="px-3 py-2 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              setRows((prev) => prev.filter((r) => r.id !== item.row.id))
                            }
                            className="p-1 text-slate-400 hover:text-red-500 transition-colors"
                            title="Retirer cette ligne"
                          >
                            <Trash2 size={13} />
                          </button>
                        </td>
                      </tr>
                    ))}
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
                Extrait les calques, blocs ou sommets de polylignes du dessin actif vers Excel ou CSV.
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
                  <option value="all">Tout (Calques, Blocs, Polylignes)</option>
                  <option value="layers">Calques uniquement</option>
                  <option value="blocks">Blocs uniquement</option>
                  <option value="coordinates">Coordonnées des polylignes</option>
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
                Télécharge le tableau courant avec la résolution des blocs, textes et calques ({rows.length} ligne(s)).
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
                disabled={rows.length === 0}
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
