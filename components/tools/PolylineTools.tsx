import { getErrorMessage } from '../../utils/errors';
import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  Plus, Trash2, Loader2, Target, FileJson, Maximize, Type, AlignLeft,
  Ruler, Layout, Box, Trash, CheckCircle2, RefreshCw, AlertTriangle,
  Crosshair, AlertOctagon, Link, Unlink, Table, ZoomIn, ZoomOut,
  RotateCcw, Compass, Layers, Radio, ArrowLeftRight, LocateFixed, PenTool
} from 'lucide-react';
import { CADService } from '../../bridge';
import { useToast } from '../ToastContext';
import { readCachedJSON, writeCachedJSON } from '../../utils/localCache';
import { workspaceStore } from '../../utils/workspaceStore';
import {
  buildSvgPolylinePath,
  CalepinageConfig,
  computeBulgeArcGeometry,
  computeCalepinagePreview,
  computeSelfIntersections,
  getPolylineBounds,
  PolylineVertex,
  recalculatePolylineMetrics,
  SampledCurvePoint,
} from '../../utils/polylineGeometry';
import PolylineCalepinagePanel from './PolylineCalepinagePanel';
import PolylineTakeoffPanel, { LayerTakeoffRow } from './PolylineTakeoffPanel';
import BlockNameSelector, { SelectableBlockItem } from './BlockNameSelector';
import {
  CadTableCoordinatesInput,
  CadTableInsertionReceipt,
  CadTablePlacementMode,
  CadTablePlacementSelector,
  CadTableReceiptBanner,
  formatReceiptCoords,
  parseCadCoordinatesInput,
} from './CadTablePlacementControls';

interface PolylineToolsProps {
  activeFile?: string;
  isActive?: boolean;
}

type LeftToolTab = 'implantation' | 'calepinage' | 'takeoff';
type LiveEntityType = 'blocks' | 'texts' | 'mleaders' | 'dims';
type HandlesByType = Record<LiveEntityType, string[]>;

const EMPTY_HANDLES_BY_TYPE: HandlesByType = {
  blocks: [],
  texts: [],
  mleaders: [],
  dims: [],
};

const DEFAULT_CALEPINAGE: CalepinageConfig = {
  mode: 'fixed_step',
  step: 5.0,
  count: 10,
  startOffset: 0,
  endMargin: 0,
  includeStart: true,
  includeEnd: true,
  alignTangent: true,
  angleOffsetDeg: 0,
  lateralOffset: 0,
  autoNumber: true,
  startNumber: 1,
  padding: 2,
  numberPrefix: 'P-',
};

const PolylineTools: React.FC<PolylineToolsProps> = ({ activeFile = '', isActive = false }) => {
  const { addToast } = useToast();

  // Geometry State (preserving true AutoCAD bulges / arcs / splines + handle tracking)
  const [coords, setCoords] = useState<PolylineVertex[]>([]);
  const [sampledPoints, setSampledPoints] = useState<SampledCurvePoint[]>([]);
  const [isClosed, setIsClosed] = useState<boolean>(false);
  const [polylineHandle, setPolylineHandle] = useState<string>('');
  const [polylineLayer, setPolylineLayer] = useState<string>('0');
  const [entityType, setEntityType] = useState<string>('Polyline');
  const [polylineSignature, setPolylineSignature] = useState<string>('');
  const [cadTrueLength, setCadTrueLength] = useState<number>(0);
  const [cadTrueArea, setCadTrueArea] = useState<number>(0);
  const [lastLiveUpdateAt, setLastLiveUpdateAt] = useState<string>('');

  const [leftTab, setLeftTab] = useState<LeftToolTab>('implantation');
  const [isScanning, setIsScanning] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [precision, setPrecision] = useState(3);
  const [syncStatus, setSyncStatus] = useState<'synced' | 'modified' | 'none'>('none');
  const [activeHandles, setActiveHandles] = useState<string[]>([]);
  const [activeType, setActiveType] = useState<LiveEntityType | null>(null);
  const [handlesByType, setHandlesByType] = useState<HandlesByType>(EMPTY_HANDLES_BY_TYPE);
  const [confirmDeleteType, setConfirmDeleteType] = useState<string | null>(null);

  // Miniature Visual Geometry Canvas controls
  const [canvasZoom, setCanvasZoom] = useState<number>(1);
  const [canvasPan, setCanvasPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isDraggingCanvas, setIsDraggingCanvas] = useState<boolean>(false);
  const dragOriginRef = useRef<{ clientX: number; clientY: number; panX: number; panY: number } | null>(null);
  const [showVertexLabels, setShowVertexLabels] = useState<boolean>(true);
  const [showArcHelpers, setShowArcHelpers] = useState<boolean>(true);
  const livePollInFlightRef = useRef<boolean>(false);
  const modifiedAlertShownRef = useRef<boolean>(false);
  const isDeletedInCadRef = useRef<boolean>(false);
  const skipNextBroadcastRef = useRef<boolean>(false);
  const hydratedPolyJsonRef = useRef<string | null>(null);
  const hydratedSettingsJsonRef = useRef<string | null>(null);
  const lastLiveSnapshotRef = useRef<Partial<Record<LiveEntityType, string>>>({});

  // Implantation Table Settings
  const [tableTitle, setTableTitle] = useState<string>("TABLEAU D'IMPLANTATION");
  const [tablePrefix, setTablePrefix] = useState<string>('PT-');
  const [tableLayer, setTableLayer] = useState<string>('KJL_IMPLANTATION');
  const [tableTextHeight, setTableTextHeight] = useState<number>(2.5);
  const [tablePlacementMode, setTablePlacementMode] = useState<CadTablePlacementMode>('interactive');
  const [tableCoords, setTableCoords] = useState<CadTableCoordinatesInput>({ x: '0', y: '0', z: '0' });
  const [tableZoomAfterInsert, setTableZoomAfterInsert] = useState<boolean>(false);
  const [tableIncludeSegInfo, setTableIncludeSegInfo] = useState<boolean>(true);
  const [tableReceipt, setTableReceipt] = useState<CadTableInsertionReceipt | null>(null);

  // Calepinage State
  const [calepinageConfig, setCalepinageConfig] = useState<CalepinageConfig>(DEFAULT_CALEPINAGE);
  const [showCalepinagePreview, setShowCalepinagePreview] = useState<boolean>(true);
  const [calepinageLayer, setCalepinageLayer] = useState<string>('KJL_CALEPINAGE');
  const [isDistributing, setIsDistributing] = useState<boolean>(false);

  // Layer Takeoff State
  const [takeoffRows, setTakeoffRows] = useState<LayerTakeoffRow[]>([]);
  const [isLoadingTakeoff, setIsLoadingTakeoff] = useState<boolean>(false);
  const [takeoffUnitScale, setTakeoffUnitScale] = useState<number>(1.0);
  const [takeoffMLeaderLayer, setTakeoffMLeaderLayer] = useState<string>('KJL_METRE_CALQUES');
  const [takeoffMLeaderScale, setTakeoffMLeaderScale] = useState<number>(2.5);
  const [takeoffShowLength, setTakeoffShowLength] = useState<boolean>(true);
  const [takeoffShowArea, setTakeoffShowArea] = useState<boolean>(true);
  const [takeoffAreaMode, setTakeoffAreaMode] = useState<'auto' | 'curves' | 'hatch' | 'sum'>('auto');

  const cacheKeyPolyline = useMemo(() => `kjl_opt_polyline_${activeFile || 'default'}`, [activeFile]);
  const cacheKeyTakeoff = useMemo(() => `kjl_opt_polyline_takeoff_${activeFile || 'default'}`, [activeFile]);
  const cacheKeySettings = useMemo(() => `kjl_opt_polyline_settings_${activeFile || 'default'}`, [activeFile]);

  const [blockName, setBlockName] = useState('PT');
  const [scannedBlocks, setScannedBlocks] = useState<SelectableBlockItem[]>([]);
  const [isRefreshingBlocks, setIsRefreshingBlocks] = useState(false);
  const [blockScale, setBlockScale] = useState(1.0);
  const [blockRotation, setBlockRotation] = useState(0.0);
  const [attrTag, setAttrTag] = useState('NUM');
  const [autoNumber, setAutoNumber] = useState(false);
  const [autoCreateBlock, setAutoCreateBlock] = useState(true);

  const [textHeight, setTextHeight] = useState(2.5);
  const [textLayer, setTextLayer] = useState('KJL_TEXTE');
  const [textRotation, setTextRotation] = useState(0.0);
  const [offsetX, setOffsetX] = useState(5.0);
  const [offsetY, setOffsetY] = useState(5.0);
  const [textAlignment, setTextAlignment] = useState('Center');

  // Validation helper for numeric inputs (prevents NaN/Infinity and unreasonable values)
  const sanitizeNumericInput = (value: string, min = -1e6, max = 1e6): number | null => {
    const num = Number(value);
    if (!Number.isFinite(num) || num < min || num > max) return null;
    return num;
  };

  const [mleaderScale, setMleaderScale] = useState(2.5);
  const [mleaderLayer, setMleaderLayer] = useState('KJL_LEADERS');
  const [mleaderRotation, setMleaderRotation] = useState(0.0);
  const [selectedMleaderStyle, setSelectedMleaderStyle] = useState('Standard');
  const [mleaderStyles, setMleaderStyles] = useState<string[]>([]);

  const [dimOffset, setDimOffset] = useState(2.0);
  const [selectedDimStyle, setSelectedDimStyle] = useState('Standard');
  const [dimStyles, setDimStyles] = useState<string[]>([]);
  const [isLiveModeEnabled, setIsLiveModeEnabled] = useState(true);

  const [importText, setImportText] = useState('');
  const [isImportOpen, setIsImportOpen] = useState(false);

  const buildSettingsSnapshot = (overrides: Record<string, unknown> = {}) => ({
    precision,
    tableTitle,
    tablePrefix,
    tableLayer,
    tableTextHeight,
    tablePlacementMode,
    tableCoords,
    tableZoomAfterInsert,
    tableInteractive: tablePlacementMode === 'interactive',
    tableIncludeSegInfo,
    calepinageConfig,
    calepinageLayer,
    showCalepinagePreview,
    takeoffUnitScale,
    takeoffMLeaderLayer,
    takeoffMLeaderScale,
    takeoffShowLength,
    takeoffShowArea,
    takeoffAreaMode,
    blockName,
    blockScale,
    blockRotation,
    attrTag,
    autoNumber,
    autoCreateBlock,
    textHeight,
    textLayer,
    offsetX,
    offsetY,
    mleaderScale,
    mleaderLayer,
    selectedMleaderStyle,
    dimOffset,
    selectedDimStyle,
    ...overrides,
  });

  const applyRestoredSettings = (rawSettings: unknown) => {
    if (!rawSettings || typeof rawSettings !== 'object') return;
    const s = rawSettings as Record<string, unknown>;
    const nextPrecision = typeof s.precision === 'number' ? s.precision : 3;
    const nextTableTitle = typeof s.tableTitle === 'string' ? s.tableTitle : "TABLEAU D'IMPLANTATION";
    const nextTablePrefix = typeof s.tablePrefix === 'string' ? s.tablePrefix : 'PT-';
    const nextTableLayer = typeof s.tableLayer === 'string' ? s.tableLayer : 'KJL_IMPLANTATION';
    const nextTableTextHeight = typeof s.tableTextHeight === 'number' ? s.tableTextHeight : 2.5;
    const nextTablePlacementMode: CadTablePlacementMode =
      s.tablePlacementMode === 'interactive' ||
      s.tablePlacementMode === 'coordinates' ||
      s.tablePlacementMode === 'view_center'
        ? s.tablePlacementMode
        : typeof s.tableInteractive === 'boolean'
          ? (s.tableInteractive ? 'interactive' : 'view_center')
          : 'interactive';
    const tableCoordsRecord =
      s.tableCoords && typeof s.tableCoords === 'object'
        ? (s.tableCoords as Record<string, unknown>)
        : null;
    const nextTableCoords: CadTableCoordinatesInput = tableCoordsRecord
      ? {
          x: String(tableCoordsRecord.x ?? '0'),
          y: String(tableCoordsRecord.y ?? '0'),
          z: String(tableCoordsRecord.z ?? '0'),
        }
      : { x: '0', y: '0', z: '0' };
    const nextTableZoomAfterInsert = typeof s.tableZoomAfterInsert === 'boolean' ? s.tableZoomAfterInsert : false;
    const nextTableIncludeSegInfo = typeof s.tableIncludeSegInfo === 'boolean' ? s.tableIncludeSegInfo : true;
    const nextCalepinageConfig =
      s.calepinageConfig && typeof s.calepinageConfig === 'object'
        ? { ...DEFAULT_CALEPINAGE, ...(s.calepinageConfig as Partial<CalepinageConfig>) }
        : DEFAULT_CALEPINAGE;
    const nextCalepinageLayer = typeof s.calepinageLayer === 'string' ? s.calepinageLayer : 'KJL_CALEPINAGE';
    const nextShowCalepinagePreview = typeof s.showCalepinagePreview === 'boolean' ? s.showCalepinagePreview : true;
    const nextTakeoffUnitScale = typeof s.takeoffUnitScale === 'number' ? s.takeoffUnitScale : 1.0;
    const nextTakeoffMLeaderLayer = typeof s.takeoffMLeaderLayer === 'string' ? s.takeoffMLeaderLayer : 'KJL_METRE_CALQUES';
    const nextTakeoffMLeaderScale = typeof s.takeoffMLeaderScale === 'number' ? s.takeoffMLeaderScale : 2.5;
    const nextTakeoffShowLength = typeof s.takeoffShowLength === 'boolean' ? s.takeoffShowLength : true;
    const nextTakeoffShowArea = typeof s.takeoffShowArea === 'boolean' ? s.takeoffShowArea : true;
    const nextTakeoffAreaMode: 'auto' | 'curves' | 'hatch' | 'sum' =
      typeof s.takeoffAreaMode === 'string' &&
      ['auto', 'curves', 'hatch', 'sum'].includes(s.takeoffAreaMode)
        ? (s.takeoffAreaMode as 'auto' | 'curves' | 'hatch' | 'sum')
        : 'auto';
    const nextBlockName = typeof s.blockName === 'string' ? s.blockName : 'PT';
    const nextBlockScale = typeof s.blockScale === 'number' ? s.blockScale : 1.0;
    const nextBlockRotation = typeof s.blockRotation === 'number' ? s.blockRotation : 0.0;
    const nextAttrTag = typeof s.attrTag === 'string' ? s.attrTag : 'NUM';
    const nextAutoNumber = typeof s.autoNumber === 'boolean' ? s.autoNumber : false;
    const nextAutoCreateBlock = typeof s.autoCreateBlock === 'boolean' ? s.autoCreateBlock : true;
    const nextTextHeight = typeof s.textHeight === 'number' ? s.textHeight : 2.5;
    const nextTextLayer = typeof s.textLayer === 'string' ? s.textLayer : 'KJL_TEXTE';
    const nextOffsetX = typeof s.offsetX === 'number' ? s.offsetX : 5.0;
    const nextOffsetY = typeof s.offsetY === 'number' ? s.offsetY : 5.0;
    const nextMleaderScale = typeof s.mleaderScale === 'number' ? s.mleaderScale : 2.5;
    const nextMleaderLayer = typeof s.mleaderLayer === 'string' ? s.mleaderLayer : 'KJL_LEADERS';
    const nextSelectedMleaderStyle = typeof s.selectedMleaderStyle === 'string' ? s.selectedMleaderStyle : 'Standard';
    const nextDimOffset = typeof s.dimOffset === 'number' ? s.dimOffset : 2.0;
    const nextSelectedDimStyle = typeof s.selectedDimStyle === 'string' ? s.selectedDimStyle : 'Standard';

    hydratedSettingsJsonRef.current = JSON.stringify({
      precision: nextPrecision,
      tableTitle: nextTableTitle,
      tablePrefix: nextTablePrefix,
      tableLayer: nextTableLayer,
      tableTextHeight: nextTableTextHeight,
      tablePlacementMode: nextTablePlacementMode,
      tableCoords: nextTableCoords,
      tableZoomAfterInsert: nextTableZoomAfterInsert,
      tableInteractive: nextTablePlacementMode === 'interactive',
      tableIncludeSegInfo: nextTableIncludeSegInfo,
      calepinageConfig: nextCalepinageConfig,
      calepinageLayer: nextCalepinageLayer,
      showCalepinagePreview: nextShowCalepinagePreview,
      takeoffUnitScale: nextTakeoffUnitScale,
      takeoffMLeaderLayer: nextTakeoffMLeaderLayer,
      takeoffMLeaderScale: nextTakeoffMLeaderScale,
      takeoffShowLength: nextTakeoffShowLength,
      takeoffShowArea: nextTakeoffShowArea,
      takeoffAreaMode: nextTakeoffAreaMode,
      blockName: nextBlockName,
      blockScale: nextBlockScale,
      blockRotation: nextBlockRotation,
      attrTag: nextAttrTag,
      autoNumber: nextAutoNumber,
      autoCreateBlock: nextAutoCreateBlock,
      textHeight: nextTextHeight,
      textLayer: nextTextLayer,
      offsetX: nextOffsetX,
      offsetY: nextOffsetY,
      mleaderScale: nextMleaderScale,
      mleaderLayer: nextMleaderLayer,
      selectedMleaderStyle: nextSelectedMleaderStyle,
      dimOffset: nextDimOffset,
      selectedDimStyle: nextSelectedDimStyle,
    });

    setPrecision(nextPrecision);
    setTableTitle(nextTableTitle);
    setTablePrefix(nextTablePrefix);
    setTableLayer(nextTableLayer);
    setTableTextHeight(nextTableTextHeight);
    setTablePlacementMode(nextTablePlacementMode);
    setTableCoords(nextTableCoords);
    setTableZoomAfterInsert(nextTableZoomAfterInsert);
    setTableIncludeSegInfo(nextTableIncludeSegInfo);
    setCalepinageConfig(nextCalepinageConfig);
    setCalepinageLayer(nextCalepinageLayer);
    setShowCalepinagePreview(nextShowCalepinagePreview);
    setTakeoffUnitScale(nextTakeoffUnitScale);
    setTakeoffMLeaderLayer(nextTakeoffMLeaderLayer);
    setTakeoffMLeaderScale(nextTakeoffMLeaderScale);
    setTakeoffShowLength(nextTakeoffShowLength);
    setTakeoffShowArea(nextTakeoffShowArea);
    setTakeoffAreaMode(nextTakeoffAreaMode);
    setBlockName(nextBlockName);
    setBlockScale(nextBlockScale);
    setBlockRotation(nextBlockRotation);
    setAttrTag(nextAttrTag);
    setAutoNumber(nextAutoNumber);
    setAutoCreateBlock(nextAutoCreateBlock);
    setTextHeight(nextTextHeight);
    setTextLayer(nextTextLayer);
    setOffsetX(nextOffsetX);
    setOffsetY(nextOffsetY);
    setMleaderScale(nextMleaderScale);
    setMleaderLayer(nextMleaderLayer);
    setSelectedMleaderStyle(nextSelectedMleaderStyle);
    setDimOffset(nextDimOffset);
    setSelectedDimStyle(nextSelectedDimStyle);
  };

  const normalizeHandlesByType = (parsed: unknown): HandlesByType => {
    const source = parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
    const rawMap =
      source.handlesByType && typeof source.handlesByType === 'object'
        ? (source.handlesByType as Record<string, unknown>)
        : {};
    const fallbackType = source.activeType as LiveEntityType | null;
    const fallbackHandles: string[] = Array.isArray(source.activeHandles)
      ? source.activeHandles.map(String)
      : [];
    const pick = (key: LiveEntityType): string[] => {
      if (Array.isArray(rawMap[key])) return (rawMap[key] as unknown[]).map(String);
      return fallbackType === key ? fallbackHandles : [];
    };
    return {
      blocks: pick('blocks'),
      texts: pick('texts'),
      mleaders: pick('mleaders'),
      dims: pick('dims'),
    };
  };

  const buildPolylinePayload = (parsed: unknown) => {
    const source =
      parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
    return {
      coords: Array.isArray(source.coords) ? (source.coords as PolylineVertex[]) : [],
      sampledPoints: Array.isArray(source.sampledPoints)
        ? (source.sampledPoints as SampledCurvePoint[])
        : [],
      isClosed: Boolean(source.isClosed),
      polylineHandle: typeof source.polylineHandle === 'string' ? source.polylineHandle : '',
      polylineLayer: typeof source.polylineLayer === 'string' ? source.polylineLayer : '0',
      entityType: typeof source.entityType === 'string' ? source.entityType : 'Polyline',
      polylineSignature:
        typeof source.polylineSignature === 'string' ? source.polylineSignature : '',
      trueLength: typeof source.trueLength === 'number' ? source.trueLength : 0,
      trueArea: typeof source.trueArea === 'number' ? source.trueArea : 0,
      activeHandles: Array.isArray(source.activeHandles)
        ? source.activeHandles.map(String)
        : [],
      activeType: (source.activeType || null) as LiveEntityType | null,
      handlesByType: normalizeHandlesByType(parsed),
      syncStatus: (source.syncStatus ||
        (source.polylineHandle ? 'synced' : 'none')) as 'synced' | 'modified' | 'none',
    };
  };

  const hydrateFromCache = (parsed: unknown) => {
    const normalized = buildPolylinePayload(parsed);
    hydratedPolyJsonRef.current = JSON.stringify(normalized);
    lastLiveSnapshotRef.current = {};
    skipNextBroadcastRef.current = true;
    setCoords(normalized.coords);
    setSampledPoints(normalized.sampledPoints);
    setIsClosed(normalized.isClosed);
    setPolylineHandle(normalized.polylineHandle);
    setPolylineLayer(normalized.polylineLayer);
    setEntityType(normalized.entityType);
    setPolylineSignature(normalized.polylineSignature);
    setCadTrueLength(normalized.trueLength);
    setCadTrueArea(normalized.trueArea);
    setActiveHandles(normalized.activeHandles);
    setActiveType(normalized.activeType);
    setHandlesByType(normalized.handlesByType);
    setSyncStatus(normalized.syncStatus);
  };

  const resetPolylineStateWithoutDirty = () => {
    const empty = buildPolylinePayload({});
    hydratedPolyJsonRef.current = JSON.stringify(empty);
    lastLiveSnapshotRef.current = {};
    skipNextBroadcastRef.current = true;
    setCoords([]);
    setSampledPoints([]);
    setIsClosed(false);
    setPolylineHandle('');
    setPolylineLayer('0');
    setEntityType('Polyline');
    setPolylineSignature('');
    setCadTrueLength(0);
    setCadTrueArea(0);
    setActiveHandles([]);
    setActiveType(null);
    setHandlesByType(EMPTY_HANDLES_BY_TYPE);
    setSyncStatus('none');
  };

  // Listen to cross-tab / cross-view sync events + workspace Open / New events
  useEffect(() => {
    const onSyncEvent = (ev: Event) => {
      const detail = (ev as CustomEvent).detail;
      if (!detail || detail.cacheKey !== cacheKeyPolyline || detail.source === 'tools') return;
      if (detail.data) {
        hydrateFromCache(detail.data);
        if (detail.data.syncStatus === 'synced') {
          modifiedAlertShownRef.current = false;
          isDeletedInCadRef.current = false;
          setLastLiveUpdateAt(
            new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
          );
        }
      }
    };
    const onWorkspaceLoaded = (ev: Event) => {
      const detail = (ev as CustomEvent).detail;
      if (!detail) return;
      const sections = detail.sections || {};
      if (sections.polyline) {
        hydrateFromCache(sections.polyline);
      } else {
        resetPolylineStateWithoutDirty();
      }
      setTakeoffRows(Array.isArray(sections.polylineTakeoff) ? sections.polylineTakeoff : []);
      if (sections.polylineSettings) {
        applyRestoredSettings(sections.polylineSettings);
      }
      if (Array.isArray(sections.blockCounter)) {
        setScannedBlocks(normalizeScannedBlocks(sections.blockCounter));
      }
    };
    const onWorkspaceCleared = () => {
      resetPolylineStateWithoutDirty();
      setTakeoffRows([]);
      setScannedBlocks([]);
      applyRestoredSettings({});
    };
    window.addEventListener('kjl-polyline-sync', onSyncEvent);
    window.addEventListener('kjl-workspace-loaded', onWorkspaceLoaded);
    window.addEventListener('kjl-workspace-cleared', onWorkspaceCleared);
    return () => {
      window.removeEventListener('kjl-polyline-sync', onSyncEvent);
      window.removeEventListener('kjl-workspace-loaded', onWorkspaceLoaded);
      window.removeEventListener('kjl-workspace-cleared', onWorkspaceCleared);
    };
  }, [cacheKeyPolyline]);

  // Real-time synchronization when tab becomes active
  useEffect(() => {
    if (isActive) {
      const wsState = workspaceStore.getState();
      const wsPoly =
        !activeFile || wsState.cadFileName === activeFile
          ? workspaceStore.getSection('polyline')
          : undefined;
      const parsed = wsPoly ?? readCachedJSON<Record<string, unknown>>(cacheKeyPolyline);
      if (parsed) {
        hydrateFromCache(parsed);
      }
    }
  }, [isActive, activeFile, cacheKeyPolyline]);

  // Auto-restore polyline, takeoff, and settings on activeFile switch
  useEffect(() => {
    const wsState = workspaceStore.getState();
    const matchesWs = !activeFile || wsState.cadFileName === activeFile;
    const wsPoly = matchesWs ? workspaceStore.getSection('polyline') : undefined;
    const parsed = wsPoly ?? readCachedJSON<Record<string, unknown>>(cacheKeyPolyline);
    if (parsed) {
      hydrateFromCache(parsed);
    } else {
      resetPolylineStateWithoutDirty();
    }

    const wsTakeoff = matchesWs ? workspaceStore.getSection('polylineTakeoff') : undefined;
    const savedTakeoff = Array.isArray(wsTakeoff)
      ? (wsTakeoff as LayerTakeoffRow[])
      : readCachedJSON<LayerTakeoffRow[]>(cacheKeyTakeoff);
    setTakeoffRows(Array.isArray(savedTakeoff) ? savedTakeoff : []);

    const wsSettings = matchesWs ? workspaceStore.getSection('polylineSettings') : undefined;
    const savedSettings =
      wsSettings && typeof wsSettings === 'object'
        ? wsSettings
        : readCachedJSON<Record<string, unknown>>(cacheKeySettings);
    if (savedSettings) {
      applyRestoredSettings(savedSettings);
    }
  }, [activeFile, cacheKeyPolyline, cacheKeyTakeoff, cacheKeySettings]);

  // Persist polyline geometry whenever edited or scanned (skipping hydration passes)
  useEffect(() => {
    const dataToSave = {
      coords,
      sampledPoints,
      isClosed,
      polylineHandle,
      polylineLayer,
      entityType,
      polylineSignature,
      trueLength: cadTrueLength,
      trueArea: cadTrueArea,
      activeHandles,
      activeType,
      handlesByType,
      syncStatus,
    };
    const serialized = JSON.stringify(dataToSave);
    const write = writeCachedJSON(cacheKeyPolyline, dataToSave);
    if (!write.ok) {
      addToast(`Cache polyligne non enregistré : ${write.error}`, 'error');
      return;
    }
    if (hydratedPolyJsonRef.current !== null && serialized === hydratedPolyJsonRef.current) {
      skipNextBroadcastRef.current = false;
      return;
    }
    hydratedPolyJsonRef.current = null;
    workspaceStore.updateSection('polyline', dataToSave, activeFile);

    if (skipNextBroadcastRef.current) {
      skipNextBroadcastRef.current = false;
      return;
    }
    window.dispatchEvent(
      new CustomEvent('kjl-polyline-sync', {
        detail: { cacheKey: cacheKeyPolyline, source: 'tools', data: dataToSave },
      })
    );
  }, [
    coords,
    sampledPoints,
    isClosed,
    polylineHandle,
    polylineLayer,
    entityType,
    polylineSignature,
    cadTrueLength,
    cadTrueArea,
    activeHandles,
    activeType,
    handlesByType,
    syncStatus,
    activeFile,
    cacheKeyPolyline,
    addToast,
  ]);

  // Persist polyline settings on user changes (skipping initial mount and hydration)
  useEffect(() => {
    const snapshot = buildSettingsSnapshot();
    const serialized = JSON.stringify(snapshot);
    if (hydratedSettingsJsonRef.current === null) {
      hydratedSettingsJsonRef.current = serialized;
      return;
    }
    if (serialized === hydratedSettingsJsonRef.current) {
      return;
    }
    hydratedSettingsJsonRef.current = serialized;
    workspaceStore.updateSection('polylineSettings', snapshot, activeFile);
  }, [
    precision,
    tableTitle,
    tablePrefix,
    tableLayer,
    tableTextHeight,
    tablePlacementMode,
    tableCoords,
    tableZoomAfterInsert,
    tableIncludeSegInfo,
    calepinageConfig,
    calepinageLayer,
    showCalepinagePreview,
    takeoffUnitScale,
    takeoffMLeaderLayer,
    takeoffMLeaderScale,
    takeoffShowLength,
    takeoffShowArea,
    takeoffAreaMode,
    blockName,
    blockScale,
    blockRotation,
    attrTag,
    autoNumber,
    autoCreateBlock,
    textHeight,
    textLayer,
    offsetX,
    offsetY,
    mleaderScale,
    mleaderLayer,
    selectedMleaderStyle,
    dimOffset,
    selectedDimStyle,
    activeFile,
  ]);

  // Real-time self-intersection validation (curve/arc aware)
  const intersections = useMemo(() => computeSelfIntersections(coords, isClosed), [coords, isClosed]);

  const intersectingNodeIndices = useMemo<Set<number>>(() => {
    const indices = new Set<number>();
    intersections.forEach((inter) => {
      indices.add(inter.seg1);
      indices.add(inter.seg1 + 1);
      indices.add(inter.seg2);
      indices.add(inter.seg2 + 1);
    });
    return indices;
  }, [intersections]);

  // Calepinage preview markers (live 60fps in Visual Geometry Canvas)
  const calepinagePreview = useMemo(() => {
    if (!showCalepinagePreview || coords.length < 2) {
      return { totalLength: 0, markers: [] };
    }
    return computeCalepinagePreview(coords, isClosed, calepinageConfig, sampledPoints, entityType);
  }, [coords, isClosed, calepinageConfig, sampledPoints, entityType, showCalepinagePreview]);

  const totalStats = useMemo(() => {
    if (coords.length === 0) return { length: '0.000', area: '0.000', numericLength: 0, arcCount: 0 };
    const computed = recalculatePolylineMetrics(coords, isClosed);
    const len = cadTrueLength > 0 ? cadTrueLength : computed.totalLength;
    const area = isClosed ? (cadTrueArea > 0 ? cadTrueArea : computed.totalArea) : 0;
    const arcCount = coords.filter((c) => Math.abs(c.bulge || 0) > 1e-7).length;
    return {
      length: len.toFixed(precision),
      area: area.toFixed(precision),
      numericLength: len,
      arcCount,
    };
  }, [coords, isClosed, precision, cadTrueLength, cadTrueArea]);

  const applyManualGeometryUpdate = (nextRawCoords: PolylineVertex[], nextClosed = isClosed) => {
    const { coords: recalculated, totalLength, totalArea } = recalculatePolylineMetrics(
      nextRawCoords,
      nextClosed
    );
    setCoords(recalculated);
    setSampledPoints([]);
    setCadTrueLength(totalLength);
    setCadTrueArea(totalArea);
    if (syncStatus === 'synced') {
      // Geometry was edited locally
      setSyncStatus('none');
      setPolylineHandle('');
      setPolylineSignature('');
    }
  };

  const handleCoordinateChange = (
    index: number,
    field: 'x' | 'y' | 'z' | 'bulge',
    value: number
  ) => {
    const updated = [...coords];
    if (!updated[index]) return;
    updated[index] = {
      ...updated[index],
      [field]: Number.isFinite(value) ? value : 0,
    };
    applyManualGeometryUpdate(updated, isClosed);
  };

  const handleAddPoint = () => {
    const lastPoint = coords[coords.length - 1] || { x: 0, y: 0, z: 0 };
    const newPoint: PolylineVertex = {
      id: coords.length + 1,
      x: lastPoint.x + 20,
      y: lastPoint.y + 20,
      z: lastPoint.z || 0,
      dist: 0,
      bulge: 0,
      segmentType: 'Line',
    };
    applyManualGeometryUpdate([...coords, newPoint], isClosed);
    addToast('Point ajouté à la polyligne.', 'success');
  };

  const handleDeletePoint = (index: number) => {
    const filtered = coords.filter((_, i) => i !== index);
    applyManualGeometryUpdate(filtered, isClosed);
    addToast('Point supprimé de la polyligne.', 'info');
  };

  const handleImportPoints = () => {
    if (!importText.trim()) return;
    try {
      const lines = importText.trim().split(/[\n;]/);
      const parsedPoints: PolylineVertex[] = [];
      lines.forEach((line, idx) => {
        const cleaned = line.replace(/[()\[\]]/g, '').trim();
        if (!cleaned) return;
        const parts = cleaned.split(/[\s,]+/);
        if (parts.length >= 2) {
          const x = parseFloat(parts[0]);
          const y = parseFloat(parts[1]);
          const z = parts[2] ? parseFloat(parts[2]) : 0;
          const bulge = parts[3] ? parseFloat(parts[3]) : 0;
          if (!isNaN(x) && !isNaN(y)) {
            parsedPoints.push({
              id: idx + 1,
              x,
              y,
              z: isNaN(z) ? 0 : z,
              dist: 0,
              bulge: isNaN(bulge) ? 0 : bulge,
            });
          }
        }
      });
      if (parsedPoints.length === 0) {
        addToast('Aucun point valide trouvé. Format attendu: X, Y[, Z[, Bulge]]', 'error');
        return;
      }

      applyManualGeometryUpdate(parsedPoints, isClosed);
      setIsImportOpen(false);
      setImportText('');
      addToast(`${parsedPoints.length} points importés avec succès !`, 'success');
    } catch {
      addToast("Erreur lors de l'importation.", 'error');
    }
  };

  const refreshMLeaderStyles = async () => {
    try {
      const styles = await CADService.getStyles('mleaders');
      if (Array.isArray(styles) && styles.length > 0) setMleaderStyles(styles);
    } catch (e) {
      console.warn('Error refreshing mleader styles:', e);
    }
  };

  const refreshDimStyles = async () => {
    try {
      const styles = await CADService.getStyles('dims');
      if (Array.isArray(styles) && styles.length > 0) setDimStyles(styles);
    } catch (e) {
      console.warn('Error refreshing dimension styles:', e);
    }
  };

  const normalizeScannedBlocks = (raw: unknown): SelectableBlockItem[] => {
    if (!Array.isArray(raw)) return [];
    const byName = new Map<string, SelectableBlockItem>();
    for (const item of raw) {
      if (typeof item === 'string') {
        const name = item.trim();
        if (name && !byName.has(name)) byName.set(name, { name });
        continue;
      }
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      if (rec.isXref === true || rec.isXRef === true) continue;
      const name = String(rec.name ?? '').trim();
      if (!name || name.startsWith('*')) continue;
      const count = Number(rec.count);
      const type = rec.type === 'Dynamic' ? 'Dynamic' : 'Static';
      const existing = byName.get(name);
      if (existing) {
        existing.count = (existing.count ?? 0) + (Number.isFinite(count) ? count : 0);
      } else {
        byName.set(name, {
          name,
          count: Number.isFinite(count) ? count : undefined,
          type,
        });
      }
    }
    return [...byName.values()].sort((a, b) => {
      const ca = a.count ?? -1;
      const cb = b.count ?? -1;
      if (cb !== ca) return cb - ca;
      return a.name.localeCompare(b.name);
    });
  };

  const blockCounterCacheKey = useMemo(
    () => `kjl_opt_block_list_${activeFile || 'default'}`,
    [activeFile]
  );

  const refreshScannedBlocks = async (silent = false) => {
    setIsRefreshingBlocks(true);
    try {
      const result = await CADService.scanBlocks();
      if (Array.isArray(result)) {
        const items = normalizeScannedBlocks(result);
        setScannedBlocks(items);
        if (result.length > 0) {
          const forCache = result
            .filter(
              (r): r is Record<string, unknown> =>
                Boolean(r) &&
                typeof r === 'object' &&
                typeof (r as Record<string, unknown>).name === 'string' &&
                String((r as Record<string, unknown>).name).trim().length > 0
            )
            .map((r) => ({
              name: String(r.name).trim(),
              count: Number(r.count) || 0,
              type: r.type === 'Dynamic' ? 'Dynamic' : 'Static',
            }));
          writeCachedJSON(blockCounterCacheKey, forCache);
          workspaceStore.updateSection('blockCounter', forCache, activeFile);
        }
        if (!silent) {
          addToast(
            `${items.length} bloc${items.length > 1 ? 's' : ''} chargé${items.length > 1 ? 's' : ''} (liste Block Counter).`,
            'success'
          );
        }
      }
    } catch (e) {
      console.warn('Error refreshing scanned blocks:', e);
      if (!silent) {
        addToast(`Scan des blocs impossible : ${getErrorMessage(e)}`, 'error');
      }
    } finally {
      setIsRefreshingBlocks(false);
    }
  };

  // Load Block Counter block inventory from workspace / cache or scan automatically when tab opens
  useEffect(() => {
    const wsState = workspaceStore.getState();
    const wsBlocks =
      !activeFile || wsState.cadFileName === activeFile
        ? workspaceStore.getSection('blockCounter')
        : undefined;
    const cached = Array.isArray(wsBlocks) ? wsBlocks : readCachedJSON<unknown>(blockCounterCacheKey);
    if (Array.isArray(cached) && cached.length > 0) {
      setScannedBlocks(normalizeScannedBlocks(cached));
      return;
    }
    setScannedBlocks([]);
    if (isActive && activeFile) {
      refreshScannedBlocks(true);
    }
  }, [blockCounterCacheKey, isActive, activeFile]);

  const liveConfigsByType = useMemo<Record<LiveEntityType, Record<string, unknown>>>(
    () => ({
      blocks: { blockScale, blockRotation, attrTag, autoNumber },
      texts: { textHeight, textLayer, textRotation, offsetX, offsetY, textAlignment, coords },
      mleaders: { mleaderScale, mleaderLayer, mleaderRotation, selectedMleaderStyle },
      dims: { dimOffset, selectedDimStyle, coords },
    }),
    [
      blockScale,
      blockRotation,
      attrTag,
      autoNumber,
      textHeight,
      textLayer,
      textRotation,
      offsetX,
      offsetY,
      textAlignment,
      mleaderScale,
      mleaderLayer,
      mleaderRotation,
      selectedMleaderStyle,
      dimOffset,
      selectedDimStyle,
      coords,
    ]
  );

  // Live update linked existing AutoCAD entities in-place when their parameters change
  useEffect(() => {
    const types: LiveEntityType[] = ['blocks', 'texts', 'mleaders', 'dims'];
    const changedToUpdate: Array<{
      type: LiveEntityType;
      handles: string[];
      payload: Record<string, unknown>;
    }> = [];

    for (const t of types) {
      const handles = handlesByType[t] || [];
      if (handles.length === 0) {
        delete lastLiveSnapshotRef.current[t];
        continue;
      }
      const serialized = JSON.stringify(liveConfigsByType[t]);
      if (lastLiveSnapshotRef.current[t] === undefined) {
        // Initialize baseline on hydration/restore without firing a redundant AutoCAD call
        lastLiveSnapshotRef.current[t] = serialized;
        continue;
      }
      if (lastLiveSnapshotRef.current[t] !== serialized) {
        lastLiveSnapshotRef.current[t] = serialized;
        if (isLiveModeEnabled) {
          changedToUpdate.push({
            type: t,
            handles,
            payload: { ...liveConfigsByType[t], precision },
          });
        }
      }
    }

    if (changedToUpdate.length === 0) return;

    const timer = setTimeout(async () => {
      for (const item of changedToUpdate) {
        try {
          const res = await CADService.updateEntitiesLive(item.handles, item.payload);
          if (res && Array.isArray(res.updated)) {
            if (res.updated.length === 0 && Array.isArray(res.failed) && res.failed.length > 0) {
              setHandlesByType((prev) => ({ ...prev, [item.type]: [] }));
              if (activeType === item.type) {
                setActiveHandles([]);
                setActiveType(null);
              }
            } else if (res.updated.length > 0 && res.updated.length < item.handles.length) {
              setHandlesByType((prev) => ({ ...prev, [item.type]: res.updated }));
              if (activeType === item.type) setActiveHandles(res.updated);
            }
          }
        } catch {
          // Ignore transient live update errors while user is typing
        }
      }
    }, 80);

    return () => clearTimeout(timer);
  }, [liveConfigsByType, handlesByType, isLiveModeEnabled, precision, activeType]);

  // Automatic Live Surveillance of the tracked AutoCAD polyline -> flashes neon-red on any change, click to sync all views!
  useEffect(() => {
    if (!isActive || !isLiveModeEnabled || !polylineHandle || syncStatus === 'none') {
      return;
    }

    const poll = async () => {
      if (livePollInFlightRef.current || isScanning) return;
      livePollInFlightRef.current = true;
      try {
        const res = await CADService.getTrackedPolyline(polylineHandle, polylineSignature);
        if (!res) return;

        if (res.deleted || res.exists === false) {
          isDeletedInCadRef.current = true;
          setSyncStatus('modified');
          if (!modifiedAlertShownRef.current) {
            modifiedAlertShownRef.current = true;
            addToast("La polyligne suivie a été supprimée dans AutoCAD. Cliquez sur le bouton rouge pour resynchroniser.", 'warning');
          }
          return;
        }

        if (res.modified) {
          isDeletedInCadRef.current = false;
          setSyncStatus('modified');
          if (!modifiedAlertShownRef.current) {
            modifiedAlertShownRef.current = true;
            addToast('Polyligne modifiée dans AutoCAD — cliquez sur le bouton rouge pour mettre à jour toutes les vues.', 'warning');
          }
        }
      } catch {
        // Silent retry on next tick when AutoCAD is temporarily busy
      } finally {
        livePollInFlightRef.current = false;
      }
    };

    const interval = setInterval(poll, 1500);
    return () => clearInterval(interval);
  }, [isActive, isLiveModeEnabled, syncStatus, polylineHandle, polylineSignature, isScanning, addToast]);

  // Live refresh of Layer Takeoff when Takeoff tab is active
  useEffect(() => {
    if (!isActive || leftTab !== 'takeoff' || !isLiveModeEnabled || takeoffRows.length === 0) {
      return;
    }
    const interval = setInterval(async () => {
      try {
        const res = await CADService.getLayerTakeoff(takeoffUnitScale);
        if (res?.success && Array.isArray(res.layers)) {
          if (JSON.stringify(res.layers) !== JSON.stringify(takeoffRows)) {
            setTakeoffRows(res.layers);
            workspaceStore.updateSection('polylineTakeoff', res.layers, activeFile);
          }
        }
      } catch {
        // Ignore transient busy tick
      }
    }, 4500);
    return () => clearInterval(interval);
  }, [isActive, leftTab, isLiveModeEnabled, takeoffUnitScale, takeoffRows, activeFile]);

  const applyCadPolylineSnapshot = (rawData: unknown) => {
    const data: Record<string, unknown> = Array.isArray(rawData)
      ? {}
      : rawData && typeof rawData === 'object'
        ? (rawData as Record<string, unknown>)
        : {};
    const coordsList: PolylineVertex[] = Array.isArray(rawData)
      ? (rawData as PolylineVertex[])
      : Array.isArray(data.coords)
        ? (data.coords as PolylineVertex[])
        : [];
    const closedStatus = Array.isArray(rawData) ? false : Boolean(data.isClosed);
    const sampled: SampledCurvePoint[] = Array.isArray(data.sampledPoints)
      ? (data.sampledPoints as SampledCurvePoint[])
      : [];
    modifiedAlertShownRef.current = false;
    isDeletedInCadRef.current = false;
    setCoords(coordsList);
    setSampledPoints(sampled);
    setIsClosed(closedStatus);
    setPolylineHandle(typeof data.handle === 'string' ? data.handle : '');
    setPolylineLayer(typeof data.layer === 'string' ? data.layer : '0');
    setEntityType(typeof data.entityType === 'string' ? data.entityType : 'Polyline');
    setPolylineSignature(typeof data.signature === 'string' ? data.signature : '');
    setCadTrueLength(typeof data.trueLength === 'number' ? data.trueLength : 0);
    setCadTrueArea(typeof data.trueArea === 'number' ? data.trueArea : 0);
    setSyncStatus('synced');
    setCanvasZoom(1);
    setCanvasPan({ x: 0, y: 0 });
    setLastLiveUpdateAt(
      new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    );
    return { coordsList, closedStatus };
  };

  const handleSelectPolyline = async () => {
    setIsScanning(true);
    try {
      const prevHandle = polylineHandle;
      const data = await CADService.selectPolyline();
      if (data && (Array.isArray(data) || !data.error)) {
        if (prevHandle && !Array.isArray(data) && data.handle && data.handle !== prevHandle) {
          lastLiveSnapshotRef.current = {};
          setHandlesByType(EMPTY_HANDLES_BY_TYPE);
          setActiveHandles([]);
          setActiveType(null);
        }
        const { coordsList, closedStatus } = applyCadPolylineSnapshot(data);
        const arcCount = coordsList.filter((c) => Math.abs(c.bulge || 0) > 1e-7).length;
        const entityLabel = Array.isArray(data) ? 'Polyligne' : data.entityType || 'Polyligne';
        addToast(
          `${entityLabel} importée (${coordsList.length} sommets${
            arcCount > 0 ? `, ${arcCount} arc${arcCount > 1 ? 's' : ''}` : ''
          } • ${closedStatus ? 'Fermée' : 'Ouverte'}).`,
          'success'
        );
      } else {
        addToast(`Échec de sélection: ${(!Array.isArray(data) && data?.error) || 'Aucune polyligne sélectionnée'}`, 'error');
      }
    } catch {
      addToast('Erreur réseau: impossible de communiquer avec AutoCAD.', 'error');
    } finally {
      setIsScanning(false);
    }
  };

  const handleSyncButtonClick = async () => {
    if (syncStatus === 'modified' && polylineHandle && !isDeletedInCadRef.current) {
      setIsScanning(true);
      try {
        const res = await CADService.getTrackedPolyline(polylineHandle);
        if (res && res.exists && Array.isArray(res.coords) && res.coords.length > 0) {
          const { coordsList, closedStatus } = applyCadPolylineSnapshot(res);
          const arcCount = coordsList.filter((c) => Math.abs(c.bulge || 0) > 1e-7).length;
          addToast(
            `Polyligne mise à jour dans toutes les vues (${coordsList.length} sommets${
              arcCount > 0 ? `, ${arcCount} arc${arcCount > 1 ? 's' : ''}` : ''
            } • ${closedStatus ? 'Fermée' : 'Ouverte'}).`,
            'success'
          );
          return;
        }
        isDeletedInCadRef.current = true;
      } catch (e) {
        addToast(`Mise à jour impossible : ${getErrorMessage(e, 'Erreur AutoCAD')}`, 'error');
        return;
      } finally {
        setIsScanning(false);
      }
    }
    await handleSelectPolyline();
  };

  const handleAction = async (type: LiveEntityType) => {
    if (coords.length === 0) {
      addToast("Sélectionnez d'abord une polyligne contenant des sommets.", 'info');
      return;
    }
    setIsScanning(true);
    const config = {
      coords,
      blockName,
      blockScale,
      blockRotation,
      attrTag,
      autoNumber,
      autoCreateBlock,
      textHeight,
      textLayer,
      textRotation,
      offsetX,
      offsetY,
      textAlignment,
      mleaderScale,
      mleaderLayer,
      mleaderRotation,
      selectedMleaderStyle,
      dimOffset,
      selectedDimStyle,
      precision,
    };

    try {
      const existingHandles = handlesByType[type] || [];
      if (existingHandles.length > 0) {
        const updateRes = await CADService.updateEntitiesLive(existingHandles, config);
        const updatedList: string[] = Array.isArray(updateRes?.updated) ? updateRes.updated : [];
        const failedList: string[] = Array.isArray(updateRes?.failed)
          ? updateRes.failed.map(String)
          : [];

        if (updatedList.length > 0) {
          lastLiveSnapshotRef.current[type] = JSON.stringify(liveConfigsByType[type]);
          setHandlesByType((prev) => ({ ...prev, [type]: updatedList }));
          setActiveHandles(updatedList);
          setActiveType(type);
          addToast(
            failedList.length > 0
              ? `Mise à jour '${type}' : ${updatedList.length} entité(s) actualisée(s), ${failedList.length} introuvable(s).`
              : `Mise à jour '${type}' effectuée sur ${updatedList.length} entité(s) existante(s).`,
            failedList.length > 0 ? 'info' : 'success'
          );
          return;
        }

        // If AutoCAD confirmed every tracked handle was erased manually, clear stale handles and insert fresh.
        if (failedList.length > 0) {
          setHandlesByType((prev) => ({ ...prev, [type]: [] }));
          delete lastLiveSnapshotRef.current[type];
        } else {
          addToast(
            `Mise à jour '${type}' impossible : ${updateRes?.error || 'Connexion AutoCAD indisponible'}`,
            'error'
          );
          return;
        }
      }

      const res = await CADService.insertWithLiveLink(type, config);
      if (res && res.success) {
        const insertedHandles: string[] = Array.isArray(res.handles) ? res.handles : [];
        lastLiveSnapshotRef.current[type] = JSON.stringify(liveConfigsByType[type]);
        setHandlesByType((prev) => ({ ...prev, [type]: insertedHandles }));
        setActiveHandles(insertedHandles);
        setActiveType(type);
        addToast(`Insertion '${type}' effectuée (${insertedHandles.length} créations).`, 'success');
      } else {
        addToast(`Échec insertion AutoCAD: ${res?.error || 'Connexion indisponible'}`, 'error');
      }
    } catch (e) {
      addToast(`Erreur de transmission: ${getErrorMessage(e, 'Pont AutoCAD inaccessible')}`, 'error');
    } finally {
      setIsScanning(false);
    }
  };

  const handleDeleteIndividual = async (type: string) => {
    if (confirmDeleteType !== type) {
      setConfirmDeleteType(type);
      setTimeout(() => setConfirmDeleteType((curr) => (curr === type ? null : curr)), 4000);
      return;
    }
    setConfirmDeleteType(null);
    setIsScanning(true);
    try {
      const res = await CADService.deleteObjects(type);
      if (res && res.success) {
        if (type === 'blocks' || type === 'texts' || type === 'mleaders' || type === 'dims') {
          setHandlesByType((prev) => ({ ...prev, [type]: [] }));
          delete lastLiveSnapshotRef.current[type];
        }
        if (activeType === type) {
          setActiveHandles([]);
          setActiveType(null);
        }
        addToast(`Entités '${type}' supprimées d'AutoCAD (${res.deleted ?? 0}).`, 'success');
      } else {
        addToast(`Échec de suppression: ${res?.error || 'Connexion indisponible'}`, 'error');
      }
    } catch (e) {
      addToast(`Erreur réseau: ${getErrorMessage(e)}`, 'error');
    } finally {
      setIsScanning(false);
    }
  };

  const handleCheckObjects = async () => {
    try {
      const res = await CADService.checkObjects();
      if (res) {
        addToast(
          `Objets ModelSpace : ${res.blocks ?? 0} blocs, ${res.texts ?? 0} textes, ${res.mleaders ?? 0} MLeaders, ${res.dims ?? 0} cotations.`,
          'info'
        );
      }
    } catch (e) {
      addToast(`Vérification impossible : ${getErrorMessage(e)}`, 'error');
    }
  };

  const handleClearInterface = () => {
    hydratedPolyJsonRef.current = null;
    lastLiveSnapshotRef.current = {};
    setCoords([]);
    setSampledPoints([]);
    setIsClosed(false);
    setPolylineHandle('');
    setPolylineSignature('');
    setCadTrueLength(0);
    setCadTrueArea(0);
    setSyncStatus('none');
    setActiveHandles([]);
    setActiveType(null);
    setHandlesByType(EMPTY_HANDLES_BY_TYPE);
  };

  const handleReversePolyline = async () => {
    if (coords.length < 2) {
      addToast("Chargez d'abord une polyligne d'au moins 2 sommets.", 'info');
      return;
    }

    if (polylineHandle && !isDeletedInCadRef.current) {
      setIsScanning(true);
      try {
        const res = await CADService.reversePolyline(polylineHandle);
        if (res && !res.error && Array.isArray(res.coords)) {
          applyCadPolylineSnapshot(res);
          addToast(
            `Sens inversé dans AutoCAD (#${res.handle || polylineHandle}) : PT-1 ↔ PT-${res.coords.length}.`,
            'success'
          );
          return;
        }
        addToast(`Inversion impossible : ${res?.error || 'Erreur AutoCAD'}`, 'error');
      } catch (e) {
        addToast(`Inversion impossible : ${getErrorMessage(e, 'Pont AutoCAD inaccessible')}`, 'error');
      } finally {
        setIsScanning(false);
      }
      return;
    }

    // Inversion locale exacte (sommets + bulges décalés/inversés) pour géométrie importée ou éditée manuellement
    const n = coords.length;
    const reversed: PolylineVertex[] = coords.map((_, k) => {
      const src = coords[n - 1 - k];
      const segIdx = k < n - 1 ? n - 2 - k : isClosed ? n - 1 : -1;
      const newBulge = segIdx >= 0 ? -(coords[segIdx]?.bulge || 0) : 0;
      return {
        ...src,
        id: k + 1,
        bulge: newBulge,
      };
    });
    applyManualGeometryUpdate(reversed, isClosed);
    addToast(
      `Sens de la polyligne inversé (local). Cliquez sur « Tracer CAD » pour l'envoyer dans AutoCAD.`,
      'info'
    );
  };

  const handleZoomOrDrawPolyline = async () => {
    if (polylineHandle && !isDeletedInCadRef.current) {
      setIsScanning(true);
      try {
        const res = await CADService.zoomPolyline(polylineHandle);
        if (res?.success) {
          addToast(`AutoCAD centré sur la polyligne #${polylineHandle}.`, 'success');
        } else {
          addToast(`Cadrage impossible : ${res?.error || 'Erreur AutoCAD'}`, 'error');
        }
      } catch (e) {
        addToast(`Cadrage impossible : ${getErrorMessage(e, 'Pont AutoCAD inaccessible')}`, 'error');
      } finally {
        setIsScanning(false);
      }
      return;
    }

    if (coords.length < 2) {
      addToast("Sélectionnez ou importez au moins 2 points avant de tracer dans AutoCAD.", 'info');
      return;
    }

    setIsScanning(true);
    try {
      const res = await CADService.drawPolyline({
        coords,
        isClosed,
        layer: polylineLayer,
      });
      if (res && res.success && Array.isArray(res.coords)) {
        applyCadPolylineSnapshot(res);
        addToast(
          `Polyligne tracée dans AutoCAD (#${res.handle}) et liée en direct !`,
          'success'
        );
      } else {
        addToast(`Création impossible : ${res?.error || 'Erreur AutoCAD'}`, 'error');
      }
    } catch (e) {
      addToast(`Création impossible : ${getErrorMessage(e, 'Pont AutoCAD inaccessible')}`, 'error');
    } finally {
      setIsScanning(false);
    }
  };

  // True arc-aware SVG bounding box, normalized around geometry center for arbitrary world coordinates
  const svgScene = useMemo(() => {
    const rawBounds = getPolylineBounds(coords, isClosed, sampledPoints);
    if (!rawBounds) {
      return {
        originX: 0,
        originY: 0,
        viewBox: '0 0 100 100',
        vx: 0,
        vy: 0,
        viewW: 100,
        viewH: 100,
        strokeWidth: 1,
        textScale: 2.6,
        dotRadius: 1.3,
        baseWidth: 100,
        baseHeight: 100,
        gridStep: 10,
        normCoords: [] as PolylineVertex[],
        normSampled: [] as SampledCurvePoint[],
      };
    }

    const originX = (rawBounds.minX + rawBounds.maxX) * 0.5;
    const originY = (rawBounds.minY + rawBounds.maxY) * 0.5;

    const dx = rawBounds.maxX - rawBounds.minX || 10;
    const dy = rawBounds.maxY - rawBounds.minY || 10;
    const padX = dx * 0.16 || 5;
    const padY = dy * 0.16 || 5;

    const baseWidth = dx + padX * 2;
    const baseHeight = dy + padY * 2;

    const viewW = baseWidth / Math.max(0.2, canvasZoom);
    const viewH = baseHeight / Math.max(0.2, canvasZoom);
    const vx = canvasPan.x - viewW * 0.5;
    const vy = canvasPan.y - viewH * 0.5;

    const scaleFactor = Math.max(viewW, viewH) || 100;
    const strokeWidth = Math.max(1e-6, scaleFactor * 0.0085);
    const textScale = Math.max(1e-6, scaleFactor * 0.026);
    const dotRadius = Math.max(1e-6, scaleFactor * 0.013);
    const gridStep = Math.max(1e-4, Math.max(baseWidth, baseHeight) / 14);

    const normCoords = coords.map((c) => ({
      ...c,
      x: c.x - originX,
      y: c.y - originY,
    }));
    const normSampled = sampledPoints.map((p) => ({
      ...p,
      x: p.x - originX,
      y: p.y - originY,
    }));

    return {
      originX,
      originY,
      viewBox: `${vx} ${vy} ${viewW} ${viewH}`,
      vx,
      vy,
      viewW,
      viewH,
      strokeWidth,
      textScale,
      dotRadius,
      baseWidth,
      baseHeight,
      gridStep,
      normCoords,
      normSampled,
    };
  }, [coords, isClosed, sampledPoints, canvasZoom, canvasPan]);

  const svgPathData = useMemo(
    () => buildSvgPolylinePath(svgScene.normCoords, isClosed, svgScene.normSampled, entityType),
    [svgScene.normCoords, isClosed, svgScene.normSampled, entityType]
  );

  // Arc visual helpers (center & midpoint markers for curved segments, normalized to svgScene origin)
  const arcHelpers = useMemo(() => {
    if (!showArcHelpers || svgScene.normCoords.length < 2) return [];
    const helpers: Array<{ cx: number; cy: number; midX: number; midY: number; radius: number }> = [];
    const segCount = isClosed && svgScene.normCoords.length >= 2
      ? svgScene.normCoords.length
      : svgScene.normCoords.length - 1;
    for (let i = 0; i < segCount; i++) {
      const p1 = svgScene.normCoords[i];
      const p2 = svgScene.normCoords[(i + 1) % svgScene.normCoords.length];
      const arc = computeBulgeArcGeometry(p1, p2, p1.bulge || 0);
      if (arc && arc.radius < svgScene.baseWidth * 4) {
        helpers.push({
          cx: arc.cx,
          cy: arc.cy,
          midX: arc.midpoint.x,
          midY: arc.midpoint.y,
          radius: arc.radius,
        });
      }
    }
    return helpers;
  }, [svgScene.normCoords, isClosed, showArcHelpers, svgScene.baseWidth]);

  const handleExportExcel = async () => {
    if (coords.length === 0) return;
    setIsExporting(true);
    try {
      const formattedData = coords.map((c, i) => ({
        handle: polylineHandle || undefined,
        layer: polylineLayer || undefined,
        point: `${tablePrefix}${i + 1}`,
        x: c.x.toFixed(precision),
        y: c.y.toFixed(precision),
        z: (c.z || 0).toFixed(precision),
        distance: c.dist.toFixed(precision),
        segmentType: c.segmentType || (Math.abs(c.bulge || 0) > 1e-7 ? 'Arc' : 'Line'),
        bulge: (c.bulge || 0).toFixed(4),
        radius: c.radius ? c.radius.toFixed(precision) : '',
      }));
      
      // Demander à l'utilisateur de choisir l'emplacement du fichier
      const exportPath = await CADService.chooseSavePathCSV(
        `implantation_polyligne_${new Date().toISOString().split('T')[0]}.csv`,
        'Enregistrer le fichier CSV'
      );
      
      if (!exportPath || exportPath.cancelled) {
        addToast('Export annulé', 'info');
        return;
      }
      
      const res = await CADService.exportToExcel(formattedData, exportPath.path);
      if (res?.success) {
        addToast(`Export CSV généré : ${res.path}`, 'success');
      }
    } catch (e) {
      addToast(`Export impossible : ${getErrorMessage(e)}`, 'error');
    } finally {
      setIsExporting(false);
    }
  };

  const handleInsertTableInCAD = async () => {
    if (coords.length === 0) return;
    let parsedPoint: { x: number; y: number; z: number } | undefined;
    if (tablePlacementMode === 'coordinates') {
      const parsed = parseCadCoordinatesInput(tableCoords);
      if (!parsed.valid || !parsed.point) {
        addToast(parsed.error || 'Coordonnées invalides.', 'error');
        return;
      }
      parsedPoint = parsed.point;
    }

    setIsScanning(true);
    if (tablePlacementMode === 'interactive') {
      addToast("AutoCAD passe au premier plan : cliquez le point d'insertion du tableau.", 'info');
    }
    try {
      const res = await CADService.createImplantationTable({
        polylineHandle: polylineHandle || undefined,
        coords,
        isClosed,
        title: tableTitle,
        prefix: tablePrefix,
        precision,
        layer: tableLayer,
        textHeight: tableTextHeight,
        includeSegmentInfo: tableIncludeSegInfo,
        interactivePlacement: tablePlacementMode === 'interactive',
        placementMode: tablePlacementMode,
        zoomAfterInsert: tableZoomAfterInsert,
        ...(parsedPoint ? { insertionPoint: parsedPoint } : {}),
      });
      if (res?.cancelled) {
        addToast("Insertion du tableau d'implantation annulée.", 'info');
      } else if (res?.success) {
        const receipt: CadTableInsertionReceipt = {
          handle: res.handle,
          rowCount: res.rowCount ?? coords.length,
          layer: res.layer || tableLayer,
          space: res.space,
          title: res.title || tableTitle,
          placementMode: res.placementMode || tablePlacementMode,
          insertionPoint: res.insertionPoint || parsedPoint,
        };
        setTableReceipt(receipt);
        addToast(
          `Tableau d'implantation créé${res.handle ? ` (#${res.handle})` : ''} · ${res.rowCount} points · ${formatReceiptCoords(receipt.insertionPoint)}`,
          'success'
        );
      } else {
        addToast(`Création du tableau impossible : ${res?.error || 'Erreur AutoCAD'}`, 'error');
      }
    } catch (e) {
      addToast(`Création du tableau impossible : ${getErrorMessage(e)}`, 'error');
    } finally {
      setIsScanning(false);
    }
  };

  const handleDistributeBlocks = async () => {
    if (coords.length < 2) {
      addToast("Chargez d'abord une polyligne d'au moins 2 points.", 'info');
      return;
    }
    setIsDistributing(true);
    try {
      const res = await CADService.distributeBlocksOnPolyline({
        polylineHandle: polylineHandle || undefined,
        coords,
        isClosed,
        mode: calepinageConfig.mode,
        step: calepinageConfig.step,
        count: calepinageConfig.count,
        startOffset: calepinageConfig.startOffset,
        endMargin: calepinageConfig.endMargin,
        includeStart: calepinageConfig.includeStart,
        includeEnd: calepinageConfig.includeEnd,
        alignTangent: calepinageConfig.alignTangent,
        angleOffsetDeg: calepinageConfig.angleOffsetDeg,
        lateralOffset: calepinageConfig.lateralOffset,
        dryRun: false,
        blockName,
        scale: blockScale,
        layer: calepinageLayer,
        autoCreateBlock,
        autoNumber: calepinageConfig.autoNumber,
        attrTag,
        startNumber: calepinageConfig.startNumber,
        padding: calepinageConfig.padding,
        numberPrefix: calepinageConfig.numberPrefix,
      });
      if (res?.success) {
        if (Array.isArray(res.handles)) {
          lastLiveSnapshotRef.current.blocks = JSON.stringify(liveConfigsByType.blocks);
          setHandlesByType((prev) => ({ ...prev, blocks: res.handles }));
          setActiveHandles(res.handles);
          setActiveType('blocks');
        }
        addToast(
          `Calepinage inséré : ${res.count} bloc(s) « ${res.blockName} » sur ${res.layer}.`,
          'success'
        );
      } else {
        addToast(`Calepinage impossible : ${res?.error || 'Erreur AutoCAD'}`, 'error');
      }
    } catch (e) {
      addToast(`Calepinage impossible : ${getErrorMessage(e)}`, 'error');
    } finally {
      setIsDistributing(false);
    }
  };

  const handleScanTakeoff = async (customScale?: number) => {
    setIsLoadingTakeoff(true);
    const scaleToUse = customScale ?? takeoffUnitScale;
    try {
      const res = await CADService.getLayerTakeoff(scaleToUse);
      if (res?.success && Array.isArray(res.layers)) {
        setTakeoffRows(res.layers);
        workspaceStore.updateSection('polylineTakeoff', res.layers, activeFile);
        addToast(`Métré calculé sur ${res.layers.length} calque(s).`, 'success');
      } else {
        addToast(`Calcul du métré impossible : ${res?.error || 'Erreur AutoCAD'}`, 'error');
      }
    } catch (e) {
      addToast(`Calcul du métré impossible : ${getErrorMessage(e)}`, 'error');
    } finally {
      setIsLoadingTakeoff(false);
    }
  };

  const handlePlaceTakeoffMLeader = async (layerName: string) => {
    setIsLoadingTakeoff(true);
    try {
      const res = await CADService.placeTakeoffMLeader({
        layerName,
        unitScale: takeoffUnitScale,
        precision,
        showLength: takeoffShowLength,
        showArea: takeoffShowArea,
        unitLabelLength: 'ml',
        unitLabelArea: 'm²',
        areaMode: takeoffAreaMode,
        mleaderScale: takeoffMLeaderScale,
        mleaderLayer: takeoffMLeaderLayer,
        mleaderStyle: selectedMleaderStyle,
        interactive: true,
      });
      if (res?.cancelled) {
        addToast('Placement du MLeader annulé.', 'info');
      } else if (res?.success) {
        addToast(`MLeader dynamique lié au calque « ${layerName} » posé.`, 'success');
        await handleScanTakeoff();
      } else {
        addToast(`Placement impossible : ${res?.error || 'Erreur AutoCAD'}`, 'error');
      }
    } catch (e) {
      addToast(`Placement impossible : ${getErrorMessage(e)}`, 'error');
    } finally {
      setIsLoadingTakeoff(false);
    }
  };

  const handleSyncTakeoffMLeaders = async () => {
    setIsLoadingTakeoff(true);
    try {
      const res = await CADService.syncTakeoffMLeaders(undefined, takeoffUnitScale);
      if (res?.success) {
        addToast(
          `MLeaders synchronisés : ${res.updated ?? 0} mis à jour, ${res.unchanged ?? 0} inchangés.`,
          'success'
        );
        await handleScanTakeoff();
      }
    } catch (e) {
      addToast(`Synchronisation impossible : ${getErrorMessage(e)}`, 'error');
    } finally {
      setIsLoadingTakeoff(false);
    }
  };

  const handleDeleteAllTakeoffMLeaders = async () => {
    setIsLoadingTakeoff(true);
    try {
      const res = await CADService.deleteTakeoffMLeaders();
      if (res?.success) {
        addToast(`${res.deleted ?? 0} MLeader(s) de métré supprimé(s).`, 'info');
        await handleScanTakeoff();
      }
    } catch (e) {
      addToast(`Suppression impossible : ${getErrorMessage(e)}`, 'error');
    } finally {
      setIsLoadingTakeoff(false);
    }
  };

  // Interactive Pan & Zoom handlers on Miniature Visual Geometry Canvas
  const handleSvgWheel = (e: React.WheelEvent<SVGSVGElement>) => {
    if (coords.length === 0) return;
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.15 : 0.87;
    setCanvasZoom((prev) => Math.max(0.25, Math.min(20, prev * factor)));
  };

  const handleSvgMouseDown = (e: React.MouseEvent<SVGSVGElement>) => {
    if (coords.length === 0) return;
    setIsDraggingCanvas(true);
    dragOriginRef.current = {
      clientX: e.clientX,
      clientY: e.clientY,
      panX: canvasPan.x,
      panY: canvasPan.y,
    };
  };

  const handleSvgMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!isDraggingCanvas || !dragOriginRef.current) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const viewW = svgScene.baseWidth / Math.max(0.2, canvasZoom);
    const viewH = svgScene.baseHeight / Math.max(0.2, canvasZoom);
    const dxWorld = ((e.clientX - dragOriginRef.current.clientX) / rect.width) * viewW;
    const dyWorld = ((e.clientY - dragOriginRef.current.clientY) / rect.height) * viewH;
    setCanvasPan({
      x: dragOriginRef.current.panX - dxWorld,
      y: dragOriginRef.current.panY - dyWorld,
    });
  };

  const handleSvgMouseUp = () => {
    setIsDraggingCanvas(false);
    dragOriginRef.current = null;
  };

  const LiveBadge = ({ type }: { type: string }) => (
    <div className="flex items-center gap-1.5 px-2.5 py-0.5 bg-emerald-500/10 border border-emerald-500/30 rounded-md animate-pulse">
      <Link size={11} className="text-emerald-600 dark:text-emerald-400" />
      <span className="text-[9px] font-black text-emerald-600 dark:text-emerald-400 uppercase tracking-widest">
        Live: {type}
      </span>
    </div>
  );

  const inputClass =
    'w-full bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3.5 py-2 text-xs font-mono text-slate-800 dark:text-slate-300 outline-none focus:border-emerald-500 transition-all';
  const labelClass = 'text-[9px] font-bold text-slate-500 dark:text-slate-500 uppercase px-1';
  const sectionClass = (type: string) => {
    const hasHandles =
      type === 'blocks' || type === 'texts' || type === 'mleaders' || type === 'dims'
        ? handlesByType[type].length > 0
        : false;
    return `bg-white dark:bg-slate-900 border rounded-3xl p-5 shadow-xl transition-all ${
      activeType === type || hasHandles
        ? 'border-emerald-500 ring-1 ring-emerald-500/20'
        : 'border-slate-200 dark:border-slate-800'
    }`;
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
      {/* Left Tool Column */}
      <div className="lg:col-span-4 space-y-4 overflow-y-auto max-h-[calc(100vh-190px)] pr-1.5 custom-scrollbar">
        {/* Focused Sub-tabs */}
        <div className="grid grid-cols-3 gap-1.5 p-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-sm sticky top-0 z-20">
          {[
            { id: 'implantation', label: 'Implantation', icon: Table },
            { id: 'calepinage', label: 'Calepinage', icon: Compass },
            { id: 'takeoff', label: 'Métré Calques', icon: Layers },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = leftTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setLeftTab(tab.id as LeftToolTab)}
                className={`py-2 px-2 rounded-xl text-[10px] font-black uppercase tracking-wider flex items-center justify-center gap-1.5 transition-all ${
                  active
                    ? 'bg-emerald-500 text-white dark:text-slate-950 shadow-sm'
                    : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Icon size={13} />
                <span className="truncate">{tab.label}</span>
              </button>
            );
          })}
        </div>

        {leftTab === 'calepinage' && (
          <PolylineCalepinagePanel
            config={calepinageConfig}
            onChange={setCalepinageConfig}
            showPreviewOnCanvas={showCalepinagePreview}
            onTogglePreview={setShowCalepinagePreview}
            previewCount={calepinagePreview.markers.length}
            totalLength={calepinagePreview.totalLength || totalStats.numericLength}
            precision={precision}
            blockName={blockName}
            onBlockNameChange={setBlockName}
            scannedBlocks={scannedBlocks}
            onRefreshBlocks={() => refreshScannedBlocks(false)}
            isRefreshingBlocks={isRefreshingBlocks}
            blockScale={blockScale}
            onBlockScaleChange={setBlockScale}
            layerName={calepinageLayer}
            onLayerNameChange={setCalepinageLayer}
            attrTag={attrTag}
            onAttrTagChange={setAttrTag}
            autoCreateBlock={autoCreateBlock}
            onAutoCreateBlockChange={setAutoCreateBlock}
            onDistribute={handleDistributeBlocks}
            isBusy={isDistributing || isScanning}
            hasGeometry={coords.length >= 2}
          />
        )}

        {leftTab === 'takeoff' && (
          <PolylineTakeoffPanel
            rows={takeoffRows}
            isLoading={isLoadingTakeoff}
            unitScale={takeoffUnitScale}
            onUnitScaleChange={(s) => {
              setTakeoffUnitScale(s);
              handleScanTakeoff(s);
            }}
            precision={precision}
            mleaderScale={takeoffMLeaderScale}
            onMleaderScaleChange={setTakeoffMLeaderScale}
            mleaderLayer={takeoffMLeaderLayer}
            onMleaderLayerChange={setTakeoffMLeaderLayer}
            selectedMleaderStyle={selectedMleaderStyle}
            mleaderStyles={mleaderStyles}
            onSelectedMleaderStyleChange={setSelectedMleaderStyle}
            showLength={takeoffShowLength}
            onShowLengthChange={setTakeoffShowLength}
            showArea={takeoffShowArea}
            onShowAreaChange={setTakeoffShowArea}
            areaMode={takeoffAreaMode}
            onAreaModeChange={setTakeoffAreaMode}
            onScanLayers={() => handleScanTakeoff()}
            onPlaceMLeader={handlePlaceTakeoffMLeader}
            onSyncAllMLeaders={handleSyncTakeoffMLeaders}
            onDeleteAllMLeaders={handleDeleteAllTakeoffMLeaders}
          />
        )}

        {leftTab === 'implantation' && (
          <>
            {/* Implantation Table CAD Section */}
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 shadow-xl space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400">
                  <Table size={18} />
                  <h3 className="font-bold text-slate-800 dark:text-slate-100 uppercase text-[10px] tracking-widest">
                    Tableau d&apos;Implantation CAD
                  </h3>
                </div>
                <span className="text-[9px] font-mono text-slate-400">X / Y / Z / Cumul</span>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1 col-span-2">
                  <label className={labelClass}>Titre du tableau</label>
                  <input
                    value={tableTitle}
                    onChange={(e) => setTableTitle(e.target.value)}
                    className={inputClass}
                  />
                </div>
                <div className="space-y-1">
                  <label className={labelClass}>Préfixe Points</label>
                  <input
                    value={tablePrefix}
                    onChange={(e) => setTablePrefix(e.target.value)}
                    className={inputClass}
                  />
                </div>
                <div className="space-y-1">
                  <label className={labelClass}>Calque Tableau</label>
                  <input
                    value={tableLayer}
                    onChange={(e) => setTableLayer(e.target.value)}
                    className={inputClass}
                  />
                </div>
                <div className="space-y-1">
                  <label className={labelClass}>Hauteur Texte</label>
                  <input
                    type="number"
                    step="0.5"
                    min="0.1"
                    value={tableTextHeight}
                    onChange={(e) => setTableTextHeight(sanitizeNumericInput(e.target.value, 0.1, 1000) ?? 2.5)}
                    className={inputClass}
                  />
                </div>
                <div className="flex items-end pb-1">
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={tableIncludeSegInfo}
                      onChange={(e) => setTableIncludeSegInfo(e.target.checked)}
                      className="accent-emerald-500 w-3.5 h-3.5"
                    />
                    <span className="text-[10px] font-bold text-slate-600 dark:text-slate-300">
                      Col. Segment/Rayon
                    </span>
                  </label>
                </div>
                <div className="col-span-2 pt-1">
                  <CadTablePlacementSelector
                    mode={tablePlacementMode}
                    onModeChange={setTablePlacementMode}
                    coords={tableCoords}
                    onCoordsChange={setTableCoords}
                    zoomAfterInsert={tableZoomAfterInsert}
                    onZoomAfterInsertChange={setTableZoomAfterInsert}
                    compact
                  />
                </div>
              </div>
              <button
                type="button"
                onClick={handleInsertTableInCAD}
                disabled={coords.length === 0 || isScanning}
                className="w-full py-3 bg-emerald-500 hover:bg-emerald-600 disabled:opacity-40 text-white dark:text-slate-950 font-black text-[10px] uppercase tracking-widest rounded-xl transition-all shadow-md flex items-center justify-center gap-2"
              >
                {isScanning ? <Loader2 size={14} className="animate-spin" /> : <Table size={14} />}
                Générer Tableau d&apos;Implantation
              </button>
              <CadTableReceiptBanner
                receipt={tableReceipt}
                onDismiss={() => setTableReceipt(null)}
                onZoomError={(msg) => addToast(msg, 'error')}
              />
            </section>

            {/* Block Config */}
            <section className={sectionClass('blocks')}>
              <div className="flex items-center justify-between mb-5">
                <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400">
                  <Box size={18} />
                  <h3 className="font-bold text-slate-800 dark:text-slate-100 uppercase text-[10px] tracking-widest">
                    Block Config (Sommets)
                  </h3>
                </div>
                {handlesByType.blocks.length > 0 && <LiveBadge type="Blocks" />}
              </div>
              <div className="grid grid-cols-2 gap-3 mb-4">
                <div className="space-y-1">
                  <label className={labelClass}>Name</label>
                  <BlockNameSelector
                    value={blockName}
                    onChange={setBlockName}
                    blocks={scannedBlocks}
                    onRefresh={() => refreshScannedBlocks(false)}
                    isRefreshing={isRefreshingBlocks}
                    placeholder="Nom..."
                    refreshTitle="Scanner les blocs du dessin (Block Counter)"
                    inputClassName={inputClass}
                  />
                </div>
                <div className="space-y-1">
                  <label className={labelClass}>Scale</label>
                  <input
                    type="number"
                    step="0.1"
                    value={blockScale}
                    onChange={(e) => setBlockScale(sanitizeNumericInput(e.target.value, 0.001, 1000) ?? 1)}
                    className={inputClass}
                  />
                </div>
                <div className="space-y-1">
                  <label className={labelClass}>Rotation (Deg)</label>
                  <input
                    type="number"
                    step="1"
                    value={blockRotation}
                    onChange={(e) => setBlockRotation(sanitizeNumericInput(e.target.value, -360, 360) ?? 0)}
                    className={inputClass}
                  />
                </div>
                <div className="space-y-1">
                  <label className={labelClass}>Tag</label>
                  <input value={attrTag} onChange={(e) => setAttrTag(e.target.value)} className={inputClass} />
                </div>
              </div>
              <div className="flex items-center gap-4 mb-4">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoNumber}
                    onChange={(e) => setAutoNumber(e.target.checked)}
                    className="accent-emerald-500 w-4 h-4"
                  />
                  <span className={labelClass}>Auto Numbering</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoCreateBlock}
                    onChange={(e) => setAutoCreateBlock(e.target.checked)}
                    className="accent-emerald-500 w-4 h-4"
                  />
                  <span className={labelClass}>Create If Missing</span>
                </label>
              </div>
              <div className="flex gap-2">
                <button
                  onClick={() => handleAction('blocks')}
                  className="flex-1 py-2.5 bg-emerald-500/10 hover:bg-emerald-500 hover:text-white dark:hover:text-slate-950 text-emerald-600 dark:text-emerald-400 text-[10px] font-black rounded-xl transition-all border border-emerald-500/20 uppercase tracking-widest"
                >
                  {handlesByType.blocks.length > 0 ? 'Update Blocks' : 'Insert Blocks'}
                </button>
                <button
                  onClick={() => handleDeleteIndividual('blocks')}
                  className={`px-3 py-2.5 rounded-xl transition-all border text-[10px] font-black ${
                    confirmDeleteType === 'blocks'
                      ? 'bg-red-600 text-white border-red-600'
                      : 'bg-red-500/10 hover:bg-red-500 text-red-600 dark:text-red-500 hover:text-white border-red-500/20'
                  }`}
                  title={confirmDeleteType === 'blocks' ? 'Cliquer encore pour confirmer' : 'Supprimer les blocs'}
                >
                  {confirmDeleteType === 'blocks' ? 'Confirmer?' : <Trash2 size={15} />}
                </button>
              </div>
            </section>

            {/* Text & Numbering */}
            <section className={sectionClass('texts')}>
              <div className="flex items-center justify-between mb-5">
                <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400">
                  <Type size={18} />
                  <h3 className="font-bold text-slate-800 dark:text-slate-100 uppercase text-[10px] tracking-widest">
                    Text &amp; Numbering
                  </h3>
                </div>
                {handlesByType.texts.length > 0 && <LiveBadge type="Texts" />}
              </div>
              <div className="grid grid-cols-2 gap-3 mb-4">
                <div className="space-y-1">
                  <label className={labelClass}>Height</label>
                  <input
                    type="number"
                    step="0.1"
                    value={textHeight}
                    onChange={(e) => setTextHeight(sanitizeNumericInput(e.target.value, 0.1, 1000) ?? 2.5)}
                    className={inputClass}
                  />
                </div>
                <div className="space-y-1">
                  <label className={labelClass}>Layer</label>
                  <input value={textLayer} onChange={(e) => setTextLayer(e.target.value)} className={inputClass} />
                </div>
                <div className="space-y-1">
                  <label className={labelClass}>Offset X</label>
                  <input
                    type="number"
                    value={offsetX}
                    onChange={(e) => setOffsetX(sanitizeNumericInput(e.target.value, -1e5, 1e5) ?? 0)}
                    className={inputClass}
                  />
                </div>
                <div className="space-y-1">
                  <label className={labelClass}>Offset Y</label>
                  <input
                    type="number"
                    value={offsetY}
                    onChange={(e) => setOffsetY(sanitizeNumericInput(e.target.value, -1e5, 1e5) ?? 0)}
                    className={inputClass}
                  />
                </div>
              </div>
              <div className="flex gap-2">
                <button
                  onClick={() => handleAction('texts')}
                  className="flex-1 py-2.5 bg-emerald-500/10 hover:bg-emerald-500 hover:text-white dark:hover:text-slate-950 text-emerald-600 dark:text-emerald-400 text-[10px] font-black rounded-xl transition-all border border-emerald-500/20 uppercase tracking-widest"
                >
                  {handlesByType.texts.length > 0 ? 'Update Texts' : 'Insert Texts'}
                </button>
                <button
                  onClick={() => handleDeleteIndividual('texts')}
                  className={`px-3 py-2.5 rounded-xl transition-all border text-[10px] font-black ${
                    confirmDeleteType === 'texts'
                      ? 'bg-red-600 text-white border-red-600'
                      : 'bg-red-500/10 hover:bg-red-500 text-red-600 dark:text-red-500 hover:text-white border-red-500/20'
                  }`}
                >
                  {confirmDeleteType === 'texts' ? 'Confirmer?' : <Trash2 size={15} />}
                </button>
              </div>
            </section>

            {/* MLeader Config */}
            <section className={sectionClass('mleaders')}>
              <div className="flex items-center justify-between mb-5">
                <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400">
                  <AlignLeft size={18} />
                  <h3 className="font-bold text-slate-800 dark:text-slate-100 uppercase text-[10px] tracking-widest">
                    MLeader Config
                  </h3>
                </div>
                {handlesByType.mleaders.length > 0 && <LiveBadge type="MLeaders" />}
              </div>
              <div className="grid grid-cols-2 gap-3 mb-4">
                <div className="space-y-1">
                  <label className={labelClass}>Scale</label>
                  <input
                    type="number"
                    step="0.1"
                    value={mleaderScale}
                    onChange={(e) => setMleaderScale(sanitizeNumericInput(e.target.value, 0.1, 1000) ?? 2.5)}
                    className={inputClass}
                  />
                </div>
                <div className="space-y-1">
                  <label className={labelClass}>Layer</label>
                  <input value={mleaderLayer} onChange={(e) => setMleaderLayer(e.target.value)} className={inputClass} />
                </div>
                <div className="space-y-1 col-span-2">
                  <label className={labelClass}>Style</label>
                  <div className="flex gap-2">
                    <select
                      value={selectedMleaderStyle}
                      onChange={(e) => setSelectedMleaderStyle(e.target.value)}
                      className={inputClass}
                    >
                      {(mleaderStyles.length > 0 ? mleaderStyles : ['Standard']).map((style) => (
                        <option key={style} value={style}>
                          {style}
                        </option>
                      ))}
                    </select>
                    <button
                      onClick={refreshMLeaderStyles}
                      className="p-2 bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl hover:text-emerald-500 hover:border-emerald-500 transition-all"
                      title="Refresh Styles"
                    >
                      <RefreshCw size={15} />
                    </button>
                  </div>
                </div>
              </div>
              <div className="flex gap-2">
                <button
                  onClick={() => handleAction('mleaders')}
                  className="flex-1 py-2.5 bg-emerald-500/10 hover:bg-emerald-500 hover:text-white dark:hover:text-slate-950 text-emerald-600 dark:text-emerald-400 text-[10px] font-black rounded-xl transition-all border border-emerald-500/20 uppercase tracking-widest"
                >
                  {handlesByType.mleaders.length > 0 ? 'Update Leaders' : 'Insert Leaders'}
                </button>
                <button
                  onClick={() => handleDeleteIndividual('mleaders')}
                  className={`px-3 py-2.5 rounded-xl transition-all border text-[10px] font-black ${
                    confirmDeleteType === 'mleaders'
                      ? 'bg-red-600 text-white border-red-600'
                      : 'bg-red-500/10 hover:bg-red-500 text-red-600 dark:text-red-500 hover:text-white border-red-500/20'
                  }`}
                >
                  {confirmDeleteType === 'mleaders' ? 'Confirmer?' : <Trash2 size={15} />}
                </button>
              </div>
            </section>

            {/* Auto Dimension */}
            <section className={sectionClass('dims')}>
              <div className="flex items-center justify-between mb-5">
                <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400">
                  <Ruler size={18} />
                  <h3 className="font-bold text-slate-800 dark:text-slate-100 uppercase text-[10px] tracking-widest">
                    Auto Dimension
                  </h3>
                </div>
                {handlesByType.dims.length > 0 && <LiveBadge type="Dims" />}
              </div>
              <div className="grid grid-cols-2 gap-3 mb-4">
                <div className="space-y-1">
                  <label className={labelClass}>Style</label>
                  <div className="flex gap-1.5">
                    <select
                      value={selectedDimStyle}
                      onChange={(e) => setSelectedDimStyle(e.target.value)}
                      className={inputClass}
                    >
                      {(dimStyles.length > 0 ? dimStyles : ['Standard']).map((style) => (
                        <option key={style} value={style}>
                          {style}
                        </option>
                      ))}
                    </select>
                    <button
                      onClick={refreshDimStyles}
                      className="p-2 bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl hover:text-emerald-500 hover:border-emerald-500 transition-all"
                      title="Refresh Styles"
                    >
                      <RefreshCw size={15} />
                    </button>
                  </div>
                </div>
                <div className="space-y-1">
                  <label className={labelClass}>Offset Value</label>
                  <input
                    type="number"
                    step="0.5"
                    value={dimOffset}
                    onChange={(e) => setDimOffset(sanitizeNumericInput(e.target.value, 0, 1e5) ?? 0)}
                    className={inputClass}
                  />
                </div>
              </div>
              <div className="flex gap-2">
                <button
                  onClick={() => handleAction('dims')}
                  className="flex-1 py-2.5 bg-emerald-500/10 hover:bg-emerald-500 hover:text-white dark:hover:text-slate-950 text-emerald-600 dark:text-emerald-400 text-[10px] font-black rounded-xl transition-all border border-emerald-500/20 uppercase tracking-widest"
                >
                  {handlesByType.dims.length > 0 ? 'Update Dims' : 'Add Dimensions'}
                </button>
                <button
                  onClick={() => handleDeleteIndividual('dims')}
                  className={`px-3 py-2.5 rounded-xl transition-all border text-[10px] font-black ${
                    confirmDeleteType === 'dims'
                      ? 'bg-red-600 text-white border-red-600'
                      : 'bg-red-500/10 hover:bg-red-500 text-red-600 dark:text-red-500 hover:text-white border-red-500/20'
                  }`}
                >
                  {confirmDeleteType === 'dims' ? 'Confirmer?' : <Trash2 size={15} />}
                </button>
              </div>
            </section>
          </>
        )}

        {(activeHandles.length > 0 ||
          handlesByType.blocks.length > 0 ||
          handlesByType.texts.length > 0 ||
          handlesByType.mleaders.length > 0 ||
          handlesByType.dims.length > 0) && (
          <button
            onClick={() => {
              lastLiveSnapshotRef.current = {};
              setHandlesByType(EMPTY_HANDLES_BY_TYPE);
              setActiveHandles([]);
              setActiveType(null);
            }}
            className="w-full py-3.5 bg-emerald-100 dark:bg-emerald-500/10 hover:bg-emerald-500 text-emerald-700 dark:text-emerald-400 hover:text-white border border-emerald-500/20 rounded-2xl font-black text-xs uppercase tracking-widest transition-all flex items-center justify-center gap-2"
          >
            <CheckCircle2 size={16} /> Terminer l&apos;édition Live
          </button>
        )}
      </div>

      {/* Right Column: Top Actions + Visual Geometry Canvas + Vertex Table + Summary */}
      <div className="lg:col-span-8 space-y-5 flex flex-col h-full">
        {/* Top Control Panel */}
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
          <div className="flex gap-2">
            <button
              onClick={handleSelectPolyline}
              disabled={isScanning}
              className="flex-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 font-bold py-3 rounded-2xl flex items-center justify-center gap-2 transition-all shadow-md active:scale-95 text-xs uppercase tracking-wider"
            >
              {isScanning ? <Loader2 size={16} className="animate-spin text-emerald-500" /> : <Target size={16} className="text-emerald-500" />}
              AutoCAD Scan
            </button>
            <button
              onClick={handleSyncButtonClick}
              disabled={isScanning}
              title={
                syncStatus === 'modified'
                  ? "La polyligne a changé dans AutoCAD : cliquez pour actualiser toutes les vues"
                  : "Relire la polyligne réellement sélectionnée dans AutoCAD"
              }
              className={`px-4 py-3 rounded-2xl font-black flex items-center justify-center gap-2 transition-all border shadow-md text-xs tracking-wider ${
                syncStatus === 'modified'
                  ? 'animate-neon-red-btn border-red-400 text-white'
                  : syncStatus === 'synced'
                  ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-600 dark:text-emerald-400'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-emerald-600 dark:text-emerald-500'
              }`}
            >
              {syncStatus === 'modified' ? (
                <AlertOctagon size={16} />
              ) : syncStatus === 'synced' ? (
                <CheckCircle2 size={16} />
              ) : (
                <Target size={16} />
              )}
              {syncStatus === 'modified'
                ? 'MODIFIÉE • METTRE À JOUR'
                : syncStatus === 'synced'
                ? 'SYNCED'
                : 'LIRE POLYLIGNE'}
            </button>
          </div>

          <div className="flex items-center justify-between px-5 py-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-sm">
            <div className="flex flex-col">
              <span className="text-[9px] font-black text-slate-400 dark:text-slate-500 uppercase">
                Surveillance Live CAD
              </span>
              <span
                className={`text-[11px] font-bold ${
                  syncStatus === 'modified'
                    ? 'text-red-500 dark:text-red-400 animate-neon-pulse-red'
                    : isLiveModeEnabled && (syncStatus === 'synced' || activeHandles.length > 0)
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-slate-400 dark:text-slate-600'
                }`}
              >
                {syncStatus === 'modified'
                  ? `MODIFIÉE (#${polylineHandle || '?'})`
                  : syncStatus === 'synced' && isLiveModeEnabled
                  ? `LIVE ACTIF${polylineHandle ? ` (#${polylineHandle})` : ''}`
                  : activeHandles.length > 0
                  ? `${activeHandles.length} OBJS IN SYNC`
                  : 'IDLE'}
              </span>
            </div>
            <button
              onClick={() => setIsLiveModeEnabled(!isLiveModeEnabled)}
              aria-label="Activer la surveillance Live AutoCAD"
              className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
                isLiveModeEnabled ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-700'
              }`}
            >
              <span
                className={`inline-block h-3 w-3 transform rounded-full bg-white transition-transform ${
                  isLiveModeEnabled ? 'translate-x-5' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          <div className="flex gap-2">
            <button
              type="button"
              onClick={handleReversePolyline}
              disabled={isScanning || coords.length < 2}
              title="Inverser le sens de parcours (PT-1 ↔ PT-n et arcs) pour l'implantation et le calepinage"
              className="flex-1 px-3 py-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-amber-500/50 hover:bg-amber-500/5 text-slate-800 dark:text-slate-100 disabled:opacity-40 font-bold rounded-2xl flex items-center justify-center gap-1.5 transition-all shadow-sm text-xs uppercase tracking-wider"
            >
              <ArrowLeftRight size={15} className="text-amber-500" />
              Inverser
            </button>
            <button
              type="button"
              onClick={handleZoomOrDrawPolyline}
              disabled={isScanning || coords.length < 2}
              title={
                polylineHandle && !isDeletedInCadRef.current
                  ? "Centrer la vue AutoCAD sur la polyligne suivie et la mettre au premier plan"
                  : "Créer cette géométrie comme polyligne réelle dans AutoCAD et la suivre en direct"
              }
              className={`flex-1 px-3 py-3 border font-bold rounded-2xl flex items-center justify-center gap-1.5 transition-all shadow-sm text-xs uppercase tracking-wider disabled:opacity-40 ${
                polylineHandle && !isDeletedInCadRef.current
                  ? 'bg-cyan-500/10 border-cyan-500/30 text-cyan-700 dark:text-cyan-400 hover:bg-cyan-500 hover:text-white dark:hover:text-slate-950'
                  : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500 hover:text-white dark:hover:text-slate-950'
              }`}
            >
              {polylineHandle && !isDeletedInCadRef.current ? (
                <>
                  <LocateFixed size={15} />
                  Zoom CAD
                </>
              ) : (
                <>
                  <PenTool size={15} />
                  Tracer CAD
                </>
              )}
            </button>
          </div>
        </div>

        {/* Real-time Geometry Integrity Banner */}
        {coords.length > 0 && (
          <div
            className={`p-4 rounded-3xl border transition-all ${
              intersections.length > 0
                ? 'bg-rose-50/50 dark:bg-rose-950/25 border-rose-200 dark:border-rose-900/40 text-rose-900 dark:text-rose-200'
                : 'bg-emerald-50/50 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-900/30 text-emerald-900 dark:text-emerald-200'
            } shadow-md flex flex-col md:flex-row gap-4 justify-between items-start md:items-center`}
          >
            <div className="flex gap-3 items-center">
              <div
                className={`p-2.5 rounded-2xl ${
                  intersections.length > 0
                    ? 'bg-rose-500/20 text-rose-600 dark:text-rose-400 animate-pulse'
                    : 'bg-emerald-500/20 text-emerald-600 dark:text-emerald-400'
                }`}
              >
                {intersections.length > 0 ? <AlertTriangle size={18} /> : <CheckCircle2 size={18} />}
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[10px] uppercase font-black tracking-widest bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 px-2 py-0.5 rounded">
                    {entityType} • {polylineLayer}
                  </span>
                  {totalStats.arcCount > 0 && (
                    <span className="text-[10px] uppercase font-bold text-cyan-700 dark:text-cyan-400 px-2 py-0.5 bg-cyan-500/10 rounded">
                      {totalStats.arcCount} Arc{totalStats.arcCount > 1 ? 's' : ''} fidèle{totalStats.arcCount > 1 ? 's' : ''}
                    </span>
                  )}
                  {intersections.length > 0 ? (
                    <span className="text-[10px] uppercase font-bold text-rose-600 dark:text-rose-400 px-2 py-0.5 bg-rose-500/10 rounded">
                      Auto-intersection ({intersections.length})
                    </span>
                  ) : (
                    <span className="text-[10px] uppercase font-bold text-emerald-600 dark:text-emerald-400 px-2 py-0.5 bg-emerald-500/10 rounded">
                      Tracé valide
                    </span>
                  )}
                </div>
              </div>
            </div>
            {intersections.length > 0 && (
              <div className="text-right flex flex-wrap gap-2 font-mono text-[11px] font-bold text-rose-600 dark:text-rose-400">
                {intersections.slice(0, 3).map((inter, idx) => (
                  <span key={idx}>
                    X:{inter.point.x.toFixed(precision)} Y:{inter.point.y.toFixed(precision)}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Dynamic Split Visualizer Container */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl flex-1 flex flex-col shadow-xl overflow-hidden min-h-[440px]">
          <div className="p-4 flex flex-wrap items-center justify-between gap-2 bg-slate-50/50 dark:bg-slate-950/30 border-b border-slate-100 dark:border-slate-900">
            <div className="flex items-center gap-2.5">
              <Layout size={16} className="text-emerald-500" />
              <h3 className="font-bold text-slate-800 dark:text-slate-100 uppercase text-[10px] tracking-widest">
                Geometry Data &amp; Realtime Plotter
              </h3>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={handleCheckObjects}
                className="px-3 py-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 rounded-lg text-[10px] font-black uppercase transition-all"
              >
                Check Objects
              </button>
              <button
                onClick={handleInsertTableInCAD}
                disabled={coords.length === 0 || isScanning}
                className="px-3 py-1.5 bg-emerald-500/10 hover:bg-emerald-500 text-emerald-600 dark:text-emerald-400 hover:text-white border border-emerald-500/30 rounded-lg text-[10px] font-black uppercase transition-all disabled:opacity-40"
              >
                Table CAD
              </button>
              <button
                onClick={handleExportExcel}
                disabled={coords.length === 0 || isExporting}
                className="px-3 py-1.5 bg-emerald-500/10 hover:bg-emerald-500 text-emerald-600 dark:text-emerald-400 hover:text-white border border-emerald-500/30 rounded-lg text-[10px] font-black uppercase transition-all disabled:opacity-40"
              >
                {isExporting ? 'Export...' : 'Excel'}
              </button>
              <button
                onClick={handleClearInterface}
                className="p-1.5 bg-red-500/10 hover:bg-red-500 text-red-600 dark:text-red-500 hover:text-white rounded-lg transition-all"
                title="Réinitialiser la géométrie affichée"
              >
                <Trash size={14} />
              </button>
            </div>
          </div>

          <div className="flex-1 flex flex-col md:flex-row divide-y md:divide-y-0 md:divide-x divide-slate-100 dark:divide-slate-800/60 overflow-hidden">
            {/* Left side: Miniature VISUAL GEOMETRY CANVAS (True SVG Arcs + Live Surveillance + Calepinage Overlay) */}
            <div className="flex-1 bg-slate-50/70 dark:bg-slate-950 flex flex-col min-h-[320px] relative p-3 group justify-center overflow-hidden">
              {/* Top Overlay Header inside Visual Geometry Canvas */}
              <div className="absolute top-3 left-3 right-3 z-10 flex items-center justify-between gap-2 pointer-events-none">
                <div className="bg-white/95 dark:bg-slate-900/90 backdrop-blur border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-1.5 flex items-center gap-2 shadow-sm pointer-events-auto">
                  <Crosshair size={12} className="text-emerald-600 dark:text-emerald-400" />
                  <span className="text-[9px] font-black text-slate-800 dark:text-slate-200 tracking-wider uppercase">
                    Visual Geometry Canvas
                  </span>
                  {syncStatus === 'modified' ? (
                    <button
                      type="button"
                      onClick={handleSyncButtonClick}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-white text-[8px] font-black uppercase animate-neon-red-btn border border-red-300 cursor-pointer"
                      title="Cliquer pour actualiser la géométrie dans toutes les vues"
                    >
                      <AlertOctagon size={9} />
                      MAJ requise
                    </button>
                  ) : (
                    syncStatus === 'synced' && isLiveModeEnabled && (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 text-[8px] font-black uppercase">
                        <Radio size={9} className="animate-pulse" />
                        Live{lastLiveUpdateAt ? ` ${lastLiveUpdateAt}` : ''}
                      </span>
                    )
                  )}
                </div>

                {coords.length > 0 && (
                  <div className="bg-white/95 dark:bg-slate-900/90 backdrop-blur border border-slate-200 dark:border-slate-800 rounded-xl px-2 py-1 flex items-center gap-1 shadow-sm pointer-events-auto">
                    <button
                      type="button"
                      onClick={() => setShowVertexLabels(!showVertexLabels)}
                      className={`px-1.5 py-0.5 rounded text-[9px] font-black uppercase transition-all ${
                        showVertexLabels
                          ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                          : 'text-slate-400'
                      }`}
                      title="Afficher/masquer numéros des sommets"
                    >
                      Pts
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowArcHelpers(!showArcHelpers)}
                      className={`px-1.5 py-0.5 rounded text-[9px] font-black uppercase transition-all ${
                        showArcHelpers
                          ? 'bg-cyan-500/15 text-cyan-600 dark:text-cyan-400'
                          : 'text-slate-400'
                      }`}
                      title="Afficher centres/rayons d'arcs"
                    >
                      Arcs
                    </button>
                    <button
                      type="button"
                      onClick={() => setCanvasZoom((z) => Math.min(20, z * 1.25))}
                      className="p-1 text-slate-500 hover:text-emerald-500"
                      title="Zoom +"
                    >
                      <ZoomIn size={12} />
                    </button>
                    <button
                      type="button"
                      onClick={() => setCanvasZoom((z) => Math.max(0.25, z * 0.8))}
                      className="p-1 text-slate-500 hover:text-emerald-500"
                      title="Zoom -"
                    >
                      <ZoomOut size={12} />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setCanvasZoom(1);
                        setCanvasPan({ x: 0, y: 0 });
                      }}
                      className="p-1 text-slate-500 hover:text-emerald-500"
                      title="Ajuster à la vue"
                    >
                      <RotateCcw size={12} />
                    </button>
                  </div>
                )}
              </div>

              {coords.length > 0 ? (
                <div className="w-full h-[340px] flex items-center justify-center relative pt-10 pb-4">
                  <svg
                    viewBox={svgScene.viewBox}
                    preserveAspectRatio="xMidYMid meet"
                    onWheel={handleSvgWheel}
                    onMouseDown={handleSvgMouseDown}
                    onMouseMove={handleSvgMouseMove}
                    onMouseUp={handleSvgMouseUp}
                    onMouseLeave={handleSvgMouseUp}
                    className={`w-full h-full select-none ${
                      isDraggingCanvas ? 'cursor-grabbing' : 'cursor-grab'
                    }`}
                  >
                    <defs>
                      <pattern
                        id="canvas-grid"
                        width={svgScene.gridStep}
                        height={svgScene.gridStep}
                        patternUnits="userSpaceOnUse"
                      >
                        <path
                          d={`M ${svgScene.gridStep} 0 L 0 0 0 ${svgScene.gridStep}`}
                          fill="none"
                          stroke="var(--canvas-grid-minor)"
                          strokeWidth={0.75}
                          vectorEffect="non-scaling-stroke"
                        />
                      </pattern>
                    </defs>

                    <rect
                      x={svgScene.vx - svgScene.viewW}
                      y={svgScene.vy - svgScene.viewH}
                      width={svgScene.viewW * 3}
                      height={svgScene.viewH * 3}
                      fill="url(#canvas-grid)"
                    />

                    {/* True Arc Radius Helpers */}
                    {arcHelpers.map((h, idx) => (
                      <g key={`arc-h-${idx}`} className="opacity-65 pointer-events-none">
                        <line
                          x1={h.cx}
                          y1={-h.cy}
                          x2={h.midX}
                          y2={-h.midY}
                          stroke="#06b6d4"
                          strokeWidth={1.3}
                          vectorEffect="non-scaling-stroke"
                          strokeDasharray="4 3"
                        />
                        <circle
                          cx={h.cx}
                          cy={-h.cy}
                          r={svgScene.dotRadius * 0.65}
                          fill="#06b6d4"
                        />
                      </g>
                    ))}

                    {/* Exact Polyline / Arc / Spline Curve Path */}
                    <path
                      d={svgPathData}
                      fill="none"
                      stroke={intersections.length > 0 ? '#f43f5e' : '#10b981'}
                      strokeWidth={2.75}
                      vectorEffect="non-scaling-stroke"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />

                    {/* Calepinage Preview Overlay (blocks, lateral stems, tangent arrows) */}
                    {showCalepinagePreview &&
                      calepinagePreview.markers.map((m) => {
                        const mx = m.x - svgScene.originX;
                        const my = m.y - svgScene.originY;
                        const bx = m.baseX - svgScene.originX;
                        const by = m.baseY - svgScene.originY;
                        const rad = (m.angleDeg * Math.PI) / 180;
                        const markerRadius =
                          calepinagePreview.markers.length > 120
                            ? svgScene.dotRadius * 0.65
                            : svgScene.dotRadius * 1.1;
                        const arrowLen = markerRadius * 2.4;
                        const ax = mx + Math.cos(rad) * arrowLen;
                        const ay = -(my + Math.sin(rad) * arrowLen);
                        return (
                          <g key={`cal-${m.index}`}>
                            {Math.abs(calepinageConfig.lateralOffset) > 1e-6 && (
                              <line
                                x1={bx}
                                y1={-by}
                                x2={mx}
                                y2={-my}
                                stroke="#f59e0b"
                                strokeWidth={1.2}
                                vectorEffect="non-scaling-stroke"
                                strokeDasharray="3 3"
                              />
                            )}
                            <line
                              x1={mx}
                              y1={-my}
                              x2={ax}
                              y2={ay}
                              stroke="#f59e0b"
                              strokeWidth={1.6}
                              vectorEffect="non-scaling-stroke"
                              strokeLinecap="round"
                            />
                            <circle
                              cx={mx}
                              cy={-my}
                              r={markerRadius}
                              fill="#f59e0b"
                              stroke="#0f172a"
                              strokeWidth={0.75}
                              vectorEffect="non-scaling-stroke"
                            />
                            {showVertexLabels && m.label && calepinagePreview.markers.length <= 45 && (
                              <text
                                x={mx + svgScene.textScale * 1.1}
                                y={-my + svgScene.textScale * 1.1}
                                style={{ fontSize: `${svgScene.textScale * 0.85}px` }}
                                className="fill-amber-600 dark:fill-amber-400 font-mono font-bold select-none pointer-events-none"
                              >
                                {m.label}
                              </text>
                            )}
                          </g>
                        );
                      })}

                    {/* Vertex Nodes */}
                    {svgScene.normCoords.map((c, i) => {
                      const isIntersecting = intersectingNodeIndices.has(i);
                      return (
                        <g key={`pt-${i}`}>
                          <circle
                            cx={c.x}
                            cy={-c.y}
                            r={svgScene.dotRadius * 1.25}
                            className={isIntersecting ? 'fill-rose-500' : 'fill-emerald-500'}
                          />
                          <circle
                            cx={c.x}
                            cy={-c.y}
                            r={svgScene.dotRadius * 0.55}
                            className="fill-slate-950"
                          />
                          {showVertexLabels && svgScene.normCoords.length <= 60 && (
                            <text
                              x={c.x + svgScene.textScale * 1.25}
                              y={-c.y - svgScene.textScale * 1.1}
                              style={{ fontSize: `${svgScene.textScale}px` }}
                              className="fill-slate-700 dark:fill-slate-300 font-extrabold select-none pointer-events-none"
                            >
                              P{i + 1}
                            </text>
                          )}
                        </g>
                      );
                    })}

                    {/* Self-intersection markers */}
                    {intersections.map((inter, idx) => {
                      const ix = inter.point.x - svgScene.originX;
                      const iy = inter.point.y - svgScene.originY;
                      return (
                        <g key={`inter-${idx}`}>
                          <circle
                            cx={ix}
                            cy={-iy}
                            r={svgScene.dotRadius * 2.2}
                            className="fill-none stroke-rose-500"
                            strokeWidth={2}
                            vectorEffect="non-scaling-stroke"
                          />
                          <circle
                            cx={ix}
                            cy={-iy}
                            r={svgScene.dotRadius * 0.9}
                            className="fill-rose-600"
                          />
                        </g>
                      );
                    })}
                  </svg>

                  {/* Compact Legend Overlay */}
                  <div className="absolute bottom-2.5 right-2.5 bg-white/90 dark:bg-slate-900/90 backdrop-blur border border-slate-200 dark:border-slate-800 rounded-xl px-2.5 py-1.5 flex items-center gap-3 text-[8px] tracking-wide uppercase font-black">
                    <div className="flex items-center gap-1">
                      <span className="w-2 h-2 rounded-full bg-emerald-400" />
                      <span className="text-slate-600 dark:text-slate-400">Tracé</span>
                    </div>
                    {arcHelpers.length > 0 && (
                      <div className="flex items-center gap-1">
                        <span className="w-2 h-2 rounded-full bg-cyan-400" />
                        <span className="text-slate-600 dark:text-slate-400">Arcs</span>
                      </div>
                    )}
                    {showCalepinagePreview && calepinagePreview.markers.length > 0 && (
                      <div className="flex items-center gap-1">
                        <span className="w-2 h-2 rounded-full bg-amber-400" />
                        <span className="text-amber-600 dark:text-amber-400">
                          Calepinage ({calepinagePreview.markers.length})
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="flex-1 flex flex-col items-center justify-center opacity-40 h-full py-12 text-center px-4">
                  <Maximize size={32} className="mb-3 text-slate-400" />
                  <p className="text-[10px] font-black uppercase tracking-widest text-slate-500 dark:text-slate-400">
                    Aucune géométrie chargée
                  </p>
                  <p className="text-[10px] text-slate-500 mt-1">
                    Sélectionnez une polyligne ou courbe (arcs/splines inclus) dans AutoCAD.
                  </p>
                </div>
              )}
            </div>

            {/* Right side: Interactive Coordinates & Bulge Table */}
            <div className="flex-1 flex flex-col overflow-auto h-[400px]">
              <div className="p-3 bg-slate-50 dark:bg-slate-950/40 border-b border-slate-100 dark:border-slate-800 flex justify-between items-center gap-2">
                <span className="text-[9px] font-black uppercase text-slate-400 dark:text-slate-500 tracking-wider">
                  Sommets &amp; Courbures ({coords.length})
                </span>
                <div className="flex gap-1">
                  <button
                    onClick={() => {
                      const next = !isClosed;
                      setIsClosed(next);
                      applyManualGeometryUpdate(coords, next);
                      addToast(
                        next ? 'Polyligne définie comme FERMÉE.' : 'Polyligne définie comme OUVERTE.',
                        'info'
                      );
                    }}
                    className={`px-2 py-1 text-[10px] font-black rounded-lg transition-all flex items-center gap-1 uppercase tracking-wider ${
                      isClosed
                        ? 'bg-emerald-500 text-white dark:text-slate-950'
                        : 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {isClosed ? <Link size={12} /> : <Unlink size={12} />}
                    {isClosed ? 'Fermée' : 'Ouverte'}
                  </button>
                  <button
                    onClick={handleAddPoint}
                    className="px-2 py-1 bg-emerald-500/10 hover:bg-emerald-500 text-emerald-600 dark:text-emerald-400 hover:text-white dark:hover:text-slate-950 text-[10px] font-black rounded-lg transition-all flex items-center gap-1 uppercase tracking-wider"
                  >
                    <Plus size={12} /> Ajouter
                  </button>
                  <button
                    onClick={() => setIsImportOpen(!isImportOpen)}
                    className="px-2 py-1 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 text-[10px] font-black rounded-lg transition-all flex items-center gap-1 uppercase tracking-wider"
                  >
                    <FileJson size={12} /> Importer
                  </button>
                </div>
              </div>

              {isImportOpen && (
                <div className="p-4 bg-slate-100/50 dark:bg-slate-950/80 border-b border-slate-200 dark:border-slate-800">
                  <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1 block">
                    Coller vos coordonnées
                  </span>
                  <p className="text-[10px] text-slate-400 mb-2">
                    Un point par ligne : X, Y (optionnel : , Z, Bulge). Ex : 0,0,0,0.5
                  </p>
                  <textarea
                    rows={3}
                    value={importText}
                    onChange={(e) => setImportText(e.target.value)}
                    placeholder="0, 0, 0, 0.4142&#10;20, 0, 0, 0&#10;20, 20"
                    className="w-full text-xs font-mono p-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl focus:border-emerald-500 mb-2.5 text-slate-800 dark:text-slate-100 focus:outline-none"
                  />
                  <div className="flex gap-2 justify-end">
                    <button
                      onClick={() => setIsImportOpen(false)}
                      className="px-2.5 py-1 text-slate-500 text-[10px] uppercase font-bold"
                    >
                      Annuler
                    </button>
                    <button
                      onClick={handleImportPoints}
                      className="px-3 py-1 bg-emerald-500 text-white dark:text-slate-950 rounded-lg text-[10px] font-black uppercase hover:bg-emerald-600"
                    >
                      Valider
                    </button>
                  </div>
                </div>
              )}

              {coords.length > 0 ? (
                <table className="w-full border-collapse">
                  <thead className="sticky top-0 z-10">
                    <tr className="bg-slate-50 dark:bg-slate-950/90 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                      <th className="px-3 py-2.5 text-left text-[9px] font-black uppercase tracking-widest">
                        Pt
                      </th>
                      <th className="px-2 py-2.5 text-left text-[9px] font-black uppercase tracking-widest">
                        X
                      </th>
                      <th className="px-2 py-2.5 text-left text-[9px] font-black uppercase tracking-widest">
                        Y
                      </th>
                      <th className="px-2 py-2.5 text-left text-[9px] font-black uppercase tracking-widest">
                        Bulge / Seg
                      </th>
                      <th className="px-2 py-2.5 text-right text-[9px] font-black uppercase tracking-widest">
                        Cumul
                      </th>
                      <th className="px-2 py-2.5 text-right text-[9px] font-black uppercase tracking-widest">
                        Act.
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/40">
                    {coords.map((c, i) => {
                      const isCrossingNode = intersectingNodeIndices.has(i);
                      const hasArc = Math.abs(c.bulge || 0) > 1e-7;
                      return (
                        <tr
                          key={i}
                          className={
                            isCrossingNode
                              ? 'bg-rose-500/[0.04] hover:bg-rose-500/[0.08]'
                              : 'hover:bg-slate-50 dark:hover:bg-slate-800/30'
                          }
                        >
                          <td className="px-3 py-2 text-[11px] font-black font-mono whitespace-nowrap">
                            <span
                              className={
                                isCrossingNode
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : 'text-emerald-600 dark:text-emerald-400'
                              }
                            >
                              {tablePrefix}
                              {i + 1}
                            </span>
                          </td>
                          <td className="px-2 py-1.5 text-xs">
                            <input
                              type="number"
                              step="any"
                              value={Number(c.x)}
                              onChange={(e) =>
                                handleCoordinateChange(i, 'x', parseFloat(e.target.value) || 0)
                              }
                              className="w-20 bg-slate-100 dark:bg-slate-950 text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-800 focus:border-emerald-500 rounded px-1.5 py-1 font-mono text-[11px]"
                            />
                          </td>
                          <td className="px-2 py-1.5 text-xs">
                            <input
                              type="number"
                              step="any"
                              value={Number(c.y)}
                              onChange={(e) =>
                                handleCoordinateChange(i, 'y', parseFloat(e.target.value) || 0)
                              }
                              className="w-20 bg-slate-100 dark:bg-slate-950 text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-800 focus:border-emerald-500 rounded px-1.5 py-1 font-mono text-[11px]"
                            />
                          </td>
                          <td className="px-2 py-1.5 text-xs">
                            <div className="flex items-center gap-1">
                              <input
                                type="number"
                                step="0.1"
                                value={Number((c.bulge || 0).toFixed(4))}
                                onChange={(e) =>
                                  handleCoordinateChange(i, 'bulge', parseFloat(e.target.value) || 0)
                                }
                                className="w-16 bg-slate-100 dark:bg-slate-950 text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-800 focus:border-cyan-500 rounded px-1.5 py-1 font-mono text-[11px]"
                                title="Bulge AutoCAD (0 = droite, ≠0 = arc)"
                              />
                              {hasArc && (
                                <span className="px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-600 dark:text-cyan-400 text-[9px] font-bold whitespace-nowrap">
                                  Arc
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-2 py-2 text-right text-[11px] text-slate-500 dark:text-slate-400 font-mono font-semibold tabular-nums">
                            {c.dist.toFixed(precision)}
                          </td>
                          <td className="px-2 py-2 text-right">
                            <button
                              onClick={() => handleDeletePoint(i)}
                              disabled={coords.length <= 2}
                              className="p-1 text-slate-400 hover:text-rose-500 rounded hover:bg-slate-100 dark:hover:bg-slate-800 transition-all disabled:opacity-25"
                              title="Supprimer ce point"
                            >
                              <Trash2 size={13} />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              ) : (
                <div className="flex-1 flex flex-col items-center justify-center opacity-35 h-full py-12">
                  <Maximize size={42} className="mb-3" />
                  <p className="text-xs font-black uppercase tracking-widest text-slate-900 dark:text-white">
                    Aucun point déclaré
                  </p>
                  <button
                    onClick={handleAddPoint}
                    className="mt-3 px-3 py-1.5 bg-emerald-500 text-white dark:text-slate-950 font-black text-[10px] rounded-lg flex items-center gap-1 uppercase tracking-wider"
                  >
                    <Plus size={12} /> Ajouter un point initiateur
                  </button>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Bottom Stats Summary */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 shadow-xl grid grid-cols-2 sm:grid-cols-4 gap-4 items-center">
          <div className="flex flex-col">
            <span className="text-[9px] font-bold text-slate-400 dark:text-slate-500 uppercase">
              Longueur réelle
            </span>
            <span className="text-lg font-black text-slate-900 dark:text-slate-100 font-mono tabular-nums">
              {totalStats.length}
            </span>
          </div>
          <div className="flex flex-col">
            <span className="text-[9px] font-bold text-slate-400 dark:text-slate-500 uppercase">
              Surface (XY, fermée)
            </span>
            <span className="text-lg font-black text-slate-900 dark:text-slate-100 font-mono tabular-nums">
              {totalStats.area}
            </span>
          </div>
          <div className="flex flex-col">
            <span className="text-[9px] font-bold text-slate-400 dark:text-slate-500 uppercase">
              Sommets / Arcs
            </span>
            <span className="text-sm font-black text-emerald-600 dark:text-emerald-400 font-mono tabular-nums">
              {coords.length} pts / {totalStats.arcCount} arc{totalStats.arcCount > 1 ? 's' : ''}
            </span>
          </div>
          <div className="flex gap-1 justify-end items-center">
            <span className="text-[9px] font-bold text-slate-400 uppercase mr-1">Déc.</span>
            {[0, 1, 2, 3].map((p) => (
              <button
                key={p}
                onClick={() => setPrecision(p)}
                className={`w-7 h-7 rounded-lg text-[10px] font-bold transition-all ${
                  precision === p
                    ? 'bg-emerald-500 text-white dark:text-slate-950'
                    : 'bg-slate-100 dark:bg-slate-950 text-slate-400 dark:text-slate-500'
                }`}
              >
                {p}
              </button>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
};

export default PolylineTools;
