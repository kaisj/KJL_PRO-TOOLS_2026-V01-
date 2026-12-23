import { HttpTransportClient } from '../HttpTransportClient';
import type {
  BlockDefinitionInfo,
  BlockDetailsInfo,
  BlockHighlightResult,
  BlockInsertionPoint,
  ExternalDrawingBlockInfo,
} from '../types';

export class CadBlocksClient {
  private readonly blockDefinitionScanPromises = new Map<
    string,
    Promise<BlockDefinitionInfo[]>
  >();
  private readonly blockInsertionPointsPromises = new Map<
    string,
    Promise<Record<string, BlockInsertionPoint>>
  >();
  private readonly blockDetailsPromises = new Map<string, Promise<BlockDetailsInfo>>();

  constructor(private readonly transport: HttpTransportClient) {}

  private async waitForBlockDefinitionScan(
    includeXrefs = false
  ): Promise<BlockDefinitionInfo[]> {
    const started = await this.transport.requestAPI<BlockDefinitionInfo[] | {
      running?: boolean;
      error?: string;
    }>(
      'scan_block_definitions',
      { includeXrefs },
      30000
    );
    if (Array.isArray(started)) return started;
    if (!started?.running) {
      throw new Error(started?.error || "Le scan des définitions n'a pas démarré.");
    }

    while (true) {
      const status = await this.transport.requestAPI<{
        running?: boolean;
        last_error?: string;
      }>('scan_definitions_status', {}, 5000);
      if (status?.last_error) throw new Error(status.last_error);
      if (!status?.running) {
        const result = await this.transport.requestAPI<{ blocks?: BlockDefinitionInfo[] }>(
          'scan_definitions_result',
          {},
          60000
        );
        if (Array.isArray(result?.blocks)) return result.blocks;
        throw new Error('Le scan est terminé, mais son résultat est indisponible.');
      }
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }

  public async scanBlocks(options?: { includeXrefs?: boolean }) {
    return this.transport.requestAPI(
      'scan_blocks',
      { includeXrefs: Boolean(options?.includeXrefs) },
      300000
    );
  }

  public async getScanStatus(): Promise<{ processed?: number; total?: number }> {
    return this.transport.requestAPI('scan_status', {}, 5000);
  }

  public async exportToExcel(data: object, filepath?: string) {
    return this.transport.requestAPI('export_to_excel', { data, filepath });
  }

  public async exportCounterXlsx(rows: ReadonlyArray<object>, activeFile?: string) {
    return this.transport.requestFileAPI('export_counter_xlsx', { rows, activeFile }, 120000);
  }

  public async runBlockCountSelection() {
    return this.transport.requestAPI('run_block_count_selection', {}, 180000);
  }

  public async colorizeSelectedBlocks(color: {
    mode: 'aci' | 'rgb';
    aci?: number;
    red?: number;
    green?: number;
    blue?: number;
    names?: string[];
    expectedDocument?: string;
  }) {
    return this.transport.requestAPI('colorize_selected_blocks', color, 180000);
  }

  public async scanBlockXRay() {
    return this.transport.requestAPI('scan_block_xray', {}, 180000);
  }

  public async getBlockHeatmap() {
    return this.transport.requestAPI('get_block_heatmap', {}, 120000);
  }

  public async createCADTable(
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
      x?: number;
      y?: number;
      z?: number;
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
    placementMode?: 'interactive' | 'coordinates' | 'view_center' | string;
    insertionPoint?: { x: number; y: number; z: number };
    error?: string | null;
  }> {
    return this.transport.requestAPI('create_cad_table', { data, settings }, 125000);
  }

  public async exportCounterExcel(
    data: object,
    settings: object
  ) {
    return this.transport.requestAPI('export_counter_excel', { data, settings });
  }

  public async scanBlockDefinitions(options?: { includeXrefs?: boolean }) {
    const includeXrefs = Boolean(options?.includeXrefs);
    const key = includeXrefs ? 'xref' : 'host';
    let pending = this.blockDefinitionScanPromises.get(key);
    if (!pending) {
      pending = this.waitForBlockDefinitionScan(includeXrefs);
      this.blockDefinitionScanPromises.set(key, pending);
    }
    try {
      return await pending;
    } finally {
      if (this.blockDefinitionScanPromises.get(key) === pending) {
        this.blockDefinitionScanPromises.delete(key);
      }
    }
  }

  public async getDefinitionScanStatus() {
    return this.transport.requestAPI('scan_definitions_status', {}, 5000);
  }

  public async getBlockInsertionPoints(options?: { includeXrefs?: boolean; allInstances?: boolean }) {
    const includeXrefs = Boolean(options?.includeXrefs);
    const allInstances = Boolean(options?.allInstances);
    const key = `${includeXrefs ? 'xref' : 'host'}:${allInstances ? 'instances' : 'definitions'}`;
    let pending = this.blockInsertionPointsPromises.get(key);
    if (!pending) {
      pending = this.transport.requestAPI<Record<string, BlockInsertionPoint>>(
        'get_block_insertion_points',
        { includeXrefs, allInstances }
      );
      this.blockInsertionPointsPromises.set(key, pending);
    }
    try {
      return await pending;
    } finally {
      if (this.blockInsertionPointsPromises.get(key) === pending) {
        this.blockInsertionPointsPromises.delete(key);
      }
    }
  }

  public async getBlockDetails(name: string, maxInstances = 5000, expectedDocument?: string) {
    const key = `${name}\u0000${maxInstances}\u0000${expectedDocument || ''}`;
    let pending = this.blockDetailsPromises.get(key);
    if (!pending) {
      pending = this.transport.requestAPI(
        'get_block_details',
        { name, maxInstances, expectedDocument },
        120000
      );
      this.blockDetailsPromises.set(key, pending);
    }
    try {
      return await pending;
    } finally {
      if (this.blockDetailsPromises.get(key) === pending) {
        this.blockDetailsPromises.delete(key);
      }
    }
  }

  public async zoomBlockInstance(
    name: string,
    handle: string,
    expectedDocument: string,
    xrefOptions?: {
      isXref?: boolean;
      xrefName?: string | null;
      xrefHandleChain?: string[] | null;
      layoutName?: string;
      bounds?: {
        minX: number;
        minY: number;
        minZ?: number;
        maxX: number;
        maxY: number;
        maxZ?: number;
      };
    }
  ) {
    return this.transport.requestAPI(
      'zoom_block_instance',
      { name, handle, expectedDocument, ...(xrefOptions || {}) },
      30000
    );
  }

  public async updateBlockInstance(instance: {
    name: string;
    handle: string;
    expectedDocument: string;
    layer: string;
    x: number;
    y: number;
    z: number;
    rotationDegrees: number;
    scaleX: number;
    scaleY: number;
    scaleZ: number;
  }) {
    return this.transport.requestAPI('update_block_instance', instance, 120000);
  }

  public async updateBlockInstances(update: {
    name: string;
    expectedDocument: string;
    handles: string[];
    rotationDegrees?: number;
    scaleX?: number;
    scaleY?: number;
    scaleZ?: number;
  }) {
    return this.transport.requestAPI('update_block_instances', update, 180000);
  }

  public async renumberBlockAttributes(update: {
    name: string;
    expectedDocument: string;
    handles: string[];
    attributeTag: string;
    format: 'numeric' | 'alphabetic' | 'alphanumeric';
    start: string;
    step: string;
    prefix: string;
    suffix: string;
    sortMode?:
      | 'selection'
      | 'left_right_top_bottom'
      | 'top_bottom_left_right'
      | 'serpentine_lr'
      | 'serpentine_tb'
      | 'polyline';
    rowTolerance?: number;
    polylineHandle?: string;
    reverseOrder?: boolean;
  }) {
    return this.transport.requestAPI('renumber_block_attributes', update, 120000);
  }

  public async pickRenumberPolyline() {
    return this.transport.requestAPI('pick_renumber_polyline', {}, 125000);
  }

  public async sortInstancesAlongPolyline(payload: {
    name: string;
    expectedDocument: string;
    polylineHandle: string;
    handles: string[];
    reverseOrder?: boolean;
  }) {
    return this.transport.requestAPI('sort_instances_along_polyline', payload, 60000);
  }

  public async realignBlockAttributes(update: {
    name: string;
    expectedDocument: string;
    handles: string[];
    attributeTag: string;
  }) {
    return this.transport.requestAPI('realign_block_attributes', update, 120000);
  }

  public async updateDynamicProperties(payload: {
    name: string;
    expectedDocument: string;
    handles: string[];
    updates: Array<{ name: string; value: string | number }>;
  }) {
    return this.transport.requestAPI('update_dynamic_properties', payload, 120000);
  }

  public async batchImportBlockInstances(payload: {
    name: string;
    expectedDocument: string;
    rows: Array<{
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
      dynamicProperties?: Record<string, string | number>;
    }>;
    applyGeometry?: boolean;
    applyAttributes?: boolean;
    applyDynamicProperties?: boolean;
  }) {
    return this.transport.requestAPI('batch_import_block_instances', payload, 180000);
  }

  public async colorBlockInstance(
    name: string,
    handle: string,
    expectedDocument: string,
    color: { red: number; green: number; blue: number }
  ) {
    return this.transport.requestAPI(
      'color_block_instance',
      { name, handle, expectedDocument, ...color },
      30000
    );
  }

  public async exportBlockInstancesXlsx(
    blockName: string,
    rows: Record<string, unknown>[],
    savePath: string,
    activeFile?: string
  ) {
    return this.transport.requestAPI(
      'export_block_instances_xlsx',
      { blockName, rows, savePath, activeFile },
      120000
    );
  }

  public async highlightBlocks(
    names: string[],
    options: {
      expectedDocument?: string;
      paddingPercent?: number;
      transparency?: number;
      fillHatch?: boolean;
    } = {}
  ): Promise<BlockHighlightResult> {
    return this.transport.requestAPI<BlockHighlightResult>('highlight_blocks', { names, ...options }, 300000);
  }

  public async clearBlockHighlights(expectedDocument?: string): Promise<{
    success: boolean;
    removed: number;
    unmanaged: number;
    errors?: string[];
    error?: string;
  }> {
    return this.transport.requestAPI('clear_block_highlights', { expectedDocument }, 30000);
  }

  public async previewPurgeBlocks() {
    return this.transport.requestAPI('preview_purge_blocks', {}, 300000);
  }

  public async purgeUnusedBlocks(names?: string[]) {
    return this.transport.requestAPI('purge_unused_blocks', names ? { names } : {}, 300000);
  }

  public async renameBlock(oldName: string, newName: string) {
    return this.transport.requestAPI('rename_block', { oldName, newName });
  }

  public async batchRenameBlocks(
    items: Array<{ oldName: string; newName: string }>,
    dryRun = false
  ) {
    return this.transport.requestAPI('batch_rename_blocks', { items, dryRun }, 300000);
  }

  public async inspectExternalDrawing(payload: {
    sourceType?: 'open_document' | 'file';
    drawing: string;
    includePreviews?: boolean;
    maxPreviewCount?: number;
    filter?: string;
  }): Promise<{
    success: boolean;
    drawingName: string;
    drawingPath: string;
    totalCount: number;
    previewCount: number;
    blocks: ExternalDrawingBlockInfo[];
    error?: string;
  }> {
    return this.transport.requestAPI('inspect_external_drawing', payload, 90000);
  }

  public async replaceBlocks(payload: {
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
  }): Promise<{
    success: boolean;
    dryRun?: boolean;
    document?: string;
    targetBlockName?: string;
    targetOrigin?: { x: number; y: number; z: number };
    imported?: boolean;
    matchedCount?: number;
    replacedCount?: number;
    lockedSkipped?: number;
    failedCount?: number;
    purgedOldBlocks?: string[];
    sourceCounts?: Record<string, number>;
    errors?: string[];
    error?: string;
  }> {
    return this.transport.requestAPI('replace_blocks', payload, 180000);
  }

  public async chooseSavePath(defaultName: string, title?: string) {
    return this.transport.requestAPI('choose_save_path', { defaultName, title }, 300000);
  }

  public async chooseSavePathCSV(defaultName: string, title?: string) {
    return this.transport.requestAPI('choose_save_path_csv', { defaultName, title }, 300000);
  }

  public async exportBlocksXlsx(
    rows: ReadonlyArray<object>,
    savePath: string,
    activeFile?: string
  ) {
    return this.transport.requestAPI('export_blocks_xlsx', { rows, savePath, activeFile }, 120000);
  }

  public async exportWBlock(
    blockName: string,
    path: string,
    options: Record<string, unknown>
  ) {
    return this.transport.requestAPI('export_wblock', { blockName, path, options });
  }

  public async batchExportWBlocks(
    names: string[],
    path: string,
    options: Record<string, unknown>
  ) {
    return this.transport.requestAPI('batch_export_wblocks', { names, path, options }, 300000);
  }

  public async getBlockPreviews(
    names: string[],
    options?: {
      docPath?: string;
      docName?: string;
      forceRefresh?: boolean;
      maxPrimitives?: number;
    }
  ): Promise<{
    success: boolean;
    cacheMode?: string;
    cacheDb?: string;
    previews: Record<
      string,
      {
        name: string;
        svg: string;
        sig?: string;
        originX?: number;
        originY?: number;
        entityCount?: number;
        truncated?: boolean;
        source?: string;
      }
    >;
  }> {
    return this.transport.requestAPI(
      'get_block_previews',
      {
        names,
        docPath: options?.docPath,
        docName: options?.docName,
        forceRefresh: options?.forceRefresh,
        maxPrimitives: options?.maxPrimitives,
      },
      35000
    );
  }
}
