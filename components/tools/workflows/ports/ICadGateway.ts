import type { BlockDetailsInfo, BlockHighlightResult, BlockInsertionPoint } from '../../../../bridge/types';

export interface ICadGateway {
  queryBatchObjects(payload: {
    layer?: string;
    entityType?: string;
    blockName?: string;
    maxResults?: number;
  }): Promise<Record<string, unknown>>;

  selectBatchObjects(): Promise<Record<string, unknown>>;

  scanBlocks(options?: { includeXrefs?: boolean }): Promise<Record<string, unknown>>;

  runBlockCountSelection(): Promise<Record<string, unknown>>;

  fetchLayers(): Promise<Record<string, unknown>>;

  getLinetypes(): Promise<Record<string, unknown>>;

  getLayerTakeoff(unitScale?: number): Promise<Record<string, unknown>>;

  applyLayers(layers: unknown[]): Promise<Record<string, unknown>>;

  batchProcessObjects(payload: {
    handles: string[];
    layer?: string;
    newLayerColor?: string;
    color?: string;
    linetype?: string;
    lineweight?: string;
    linetypeScale?: number;
  }): Promise<Record<string, unknown>>;

  colorizeSelectedBlocks(color: {
    mode: 'aci' | 'rgb';
    aci?: number;
    red?: number;
    green?: number;
    blue?: number;
    names?: string[];
    expectedDocument?: string;
  }): Promise<Record<string, unknown>>;

  highlightBlocks(
    names: string[],
    options?: {
      expectedDocument?: string;
      paddingPercent?: number;
      transparency?: number;
      fillHatch?: boolean;
    }
  ): Promise<BlockHighlightResult>;

  clearBlockHighlights(expectedDocument?: string): Promise<{
    success: boolean;
    removed: number;
    unmanaged: number;
    errors?: string[];
    error?: string;
  }>;

  runDrawingCleanup(options: {
    audit?: boolean;
    fixErrors?: boolean;
    overkill?: boolean;
    purge?: boolean;
    purgeEmpty?: boolean;
    ignoreLayer?: boolean;
    ignoreColor?: boolean;
    tolerance?: number;
  }): Promise<Record<string, unknown>>;

  previewPurgeBlocks(): Promise<Record<string, unknown>>;

  purgeUnusedBlocks(names?: string[]): Promise<Record<string, unknown>>;

  transformHandles(payload: {
    handles: string[];
    mode: 'erase' | 'move' | 'copy' | 'mirror' | 'rotate' | 'scale';
    dx?: number;
    dy?: number;
    dz?: number;
    baseX?: number;
    baseY?: number;
    baseZ?: number;
    toX?: number;
    toY?: number;
    toZ?: number;
    useDestinationPoint?: boolean;
    axisP1X?: number;
    axisP1Y?: number;
    axisP1Z?: number;
    axisP2X?: number;
    axisP2Y?: number;
    axisP2Z?: number;
    eraseSource?: boolean;
    copyCount?: number;
    angleDeg?: number;
    scaleFactor?: number;
  }): Promise<Record<string, unknown>>;

  replaceBlocks(payload: {
    expectedDocument?: string;
    sourceBlockNames: string[];
    sourceMode: 'drawing' | 'other_drawing' | 'disk_file';
    targetBlockName?: string;
    sourceDrawing?: string;
    sourceBlockInDrawing?: string;
    sourceFilePath?: string;
    overwriteExisting?: boolean;
    scope?: 'all_layouts' | 'model_only';
    includeNested?: boolean;
    preserveLayer?: boolean;
    preserveRotation?: boolean;
    preserveScale?: boolean;
    preserveAttributes?: boolean;
    purgeOldBlocks?: boolean;
    dryRun?: boolean;
  }): Promise<Record<string, unknown>>;

  executeCadCommand(payload: {
    command?: string;
    args?: string[];
    scriptLines?: string[];
    handles?: string[];
    selectionMode?: 'pickfirst' | 'none';
    suppressDialogs?: boolean;
    bringToFront?: boolean;
    outputCaptureMode?: 'created' | 'modified' | 'merged' | 'upstream';
    maxCaptured?: number;
    timeoutMs?: number;
  }): Promise<Record<string, unknown>>;

  distributeBlocksOnPolyline(payload: {
    polylineHandle?: string;
    coords?: Array<{ x: number; y: number; z?: number }>;
    isClosed?: boolean;
    mode: 'fixed_step' | 'equal_division' | 'segment_midpoints';
    step?: number;
    count?: number;
    startOffset?: number;
    endMargin?: number;
    includeStart?: boolean;
    includeEnd?: boolean;
    alignTangent?: boolean;
    angleOffsetDeg?: number;
    lateralOffset?: number;
    dryRun?: boolean;
    blockName?: string;
    scale?: number;
    layer?: string;
    autoCreateBlock?: boolean;
    autoNumber?: boolean;
    attrTag?: string;
    startNumber?: number;
    padding?: number;
    numberPrefix?: string;
  }): Promise<Record<string, unknown>>;

  syncTakeoffMLeaders(layerName?: string, unitScale?: number): Promise<Record<string, unknown>>;

  batchEditAttributes(payload: {
    handles: string[];
    attributeTag?: string;
    mode: 'set' | 'renumber' | 'prefix_suffix';
    value?: string;
    prefix?: string;
    suffix?: string;
    startNumber?: number;
    step?: number;
    padDigits?: number;
    sortMode?: 'none' | 'left_right' | 'top_bottom';
  }): Promise<Record<string, unknown>>;

  createCADTable(
    data: object,
    settings: {
      title?: string;
      headerName?: string;
      headerCount?: string;
      headerType?: string;
      columns?: Array<{
        key: string;
        header?: string;
        widthFactor?: number;
        align?: 'left' | 'center' | 'right';
      }>;
      includePreview?: boolean;
      headerPreview?: string;
      layer?: string;
      textHeight?: number;
      placementMode?: 'interactive' | 'coordinates' | 'view_center';
      interactivePlacement?: boolean;
      insertionPoint?: { x: number; y: number; z?: number };
      zoomAfterInsert?: boolean;
      expectedDocument?: string;
      [key: string]: unknown;
    }
  ): Promise<{
    success: boolean;
    cancelled?: boolean;
    handle?: string;
    rowCount?: number;
    layer?: string;
    space?: string;
    title?: string;
    placementMode?: string;
    insertionPoint?: { x: number; y: number; z: number };
    error?: string | null;
  }>;

  zoomEntity(payload: {
    handle: string;
    expectedDocument?: string;
    bringToFront?: boolean;
    isXref?: boolean;
    xrefName?: string | null;
    xrefHandleChain?: string[] | null;
    layoutName?: string;
  }): Promise<Record<string, unknown>>;

  getBlockInsertionPoints(options?: {
    includeXrefs?: boolean;
    allInstances?: boolean;
  }): Promise<Record<string, BlockInsertionPoint>>;

  getBlockDetails?(
    name: string,
    maxInstances?: number,
    expectedDocument?: string
  ): Promise<BlockDetailsInfo>;

  deleteHandles(handles: string[]): Promise<{
    success: boolean;
    deletedCount: number;
    deleted?: string[];
    notFoundCount?: number;
    notFound?: string[];
  }>;

  selectByCriteria(payload: {
    source: 'all' | 'current_view' | 'current_selection' | 'zone' | 'manual';
    operation: 'replace' | 'add' | 'remove' | 'invert' | 'clear';
    filters?: {
      entityTypes?: string[];
      layers?: string[];
      colors?: Array<
        | { mode: 'aci'; value: number }
        | { mode: 'rgb'; r: number; g: number; b: number }
        | { mode: 'bylayer' }
        | { mode: 'byblock' }
      >;
      maxResults?: number;
    };
    zone?: {
      type: 'window' | 'crossing' | 'polygon';
      points: Array<[number, number]>;
    };
    highlight?: boolean;
    expectedDocument?: string;
  }): Promise<{
    success: boolean;
    source: string;
    operation: string;
    count: number;
    totalMatched: number;
    truncated?: boolean;
    items: Array<{
      handle: string;
      entityType: string;
      layer: string;
      color: string;
      linetype: string;
      lineweight: string;
      linetypeScale: number;
      blockName?: string;
    }>;
  }>;

  highlightSelection(payload: {
    handles: string[];
    expectedDocument?: string;
    clear?: boolean;
  }): Promise<{
    success: boolean;
    highlighted: number;
    cleared: boolean;
  }>;
}
