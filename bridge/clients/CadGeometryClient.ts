import { HttpTransportClient } from '../HttpTransportClient';

export class CadGeometryClient {
  constructor(private readonly transport: HttpTransportClient) {}

  public async getStyles(type: string) {
    return this.transport.requestAPI('get_styles', { type });
  }

  public async selectPolyline(): Promise<
    | {
        error?: string;
        coords?: Array<{ x: number; y: number; z?: number; bulge?: number }>;
        sampledPoints?: Array<{ x: number; y: number }>;
        isClosed?: boolean;
        handle?: string;
        layer?: string;
        signature?: string;
        entityType?: string;
        trueLength?: number;
        trueArea?: number;
      }
    | Array<{ x: number; y: number; z?: number; bulge?: number }>
  > {
    return this.transport.requestAPI('select_polyline', {}, 125000);
  }

  public async checkPolylineModified() {
    return this.transport.requestAPI('check_polyline_modified', {});
  }

  public async getTrackedPolyline(handle?: string, lastSignature?: string) {
    return this.transport.requestAPI('get_tracked_polyline', { handle, lastSignature }, 15000);
  }

  public async zoomPolyline(handle?: string) {
    return this.transport.requestAPI('zoom_polyline', { handle }, 30000);
  }

  public async reversePolyline(handle?: string) {
    return this.transport.requestAPI('reverse_polyline', { handle }, 30000);
  }

  public async drawPolyline(payload: {
    coords: Array<{ x: number; y: number; z?: number }>;
    isClosed?: boolean;
    layer?: string;
  }) {
    return this.transport.requestAPI('draw_polyline', payload, 45000);
  }

  public async batchProcessObjects(payload: {
    handles: string[];
    layer?: string;
    newLayerColor?: string;
    color?: string;
    linetype?: string;
    lineweight?: string;
    linetypeScale?: number;
  }) {
    return this.transport.requestAPI('batch_process_objects', payload, 120000);
  }

  public async selectBatchObjects() {
    return this.transport.requestAPI('select_batch_objects', {}, 185000);
  }

  public async queryBatchObjects(payload: {
    layer?: string;
    entityType?: string;
    blockName?: string;
    maxResults?: number;
  }) {
    return this.transport.requestAPI('query_batch_objects', payload, 60000);
  }

  public async selectByCriteria(payload: {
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
  }> {
    return this.transport.requestAPI('select_by_criteria', payload, 120000);
  }

  public async highlightSelection(payload: {
    handles: string[];
    expectedDocument?: string;
    clear?: boolean;
  }) {
    return this.transport.requestAPI('highlight_selection', payload, 30000);
  }

  public async executeCadCommand(payload: {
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
  }): Promise<{
    success: boolean;
    command?: string;
    selectionInjected?: number;
    outputCaptureMode?: string;
    createdCount?: number;
    modifiedCount?: number;
    lispLinesSent?: number;
    createdHandles?: string[];
    modifiedHandles?: string[];
    count?: number;
    items?: Array<Record<string, unknown>>;
    error?: string;
  }> {
    return this.transport.requestAPI('execute_cad_command', payload, 185000);
  }

  public async getRecentCommands(): Promise<{
    success: boolean;
    commands?: Array<{
      command: string;
      document?: string;
      layer?: string;
      timestampMs?: number;
    }>;
  }> {
    return this.transport.requestAPI('get_recent_commands', {}, 15000);
  }

  public async batchEditAttributes(payload: {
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
  }): Promise<{
    success: boolean;
    updatedBlocks?: number;
    updatedAttributes?: number;
    count?: number;
    items?: Array<Record<string, unknown>>;
    error?: string;
  }> {
    return this.transport.requestAPI('batch_edit_attributes', payload, 120000);
  }

  public async createImplantationTable(payload: {
    polylineHandle?: string;
    coords?: Array<{ x: number; y: number; z?: number }>;
    isClosed?: boolean;
    title?: string;
    prefix?: string;
    precision?: number;
    layer?: string;
    textHeight?: number;
    includeSegmentInfo?: boolean;
    interactivePlacement?: boolean;
    placementMode?: 'interactive' | 'coordinates' | 'view_center';
    insertionPoint?: { x: number; y: number; z?: number };
    zoomAfterInsert?: boolean;
  }): Promise<{
    success: boolean;
    cancelled?: boolean;
    handle?: string;
    rowCount?: number;
    layer?: string;
    space?: string;
    title?: string;
    placementMode?: string;
    totalLength?: number;
    totalArea?: number;
    insertionPoint?: { x: number; y: number; z: number };
    error?: string | null;
  }> {
    return this.transport.requestAPI('create_implantation_table', payload, 125000);
  }

  public async distributeBlocksOnPolyline(payload: {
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
  }) {
    return this.transport.requestAPI('distribute_blocks_polyline', payload, 120000);
  }

  public async getLayerTakeoff(unitScale: number = 1.0) {
    return this.transport.requestAPI('get_layer_takeoff', { unitScale }, 60000);
  }

  public async placeTakeoffMLeader(payload: {
    layerName: string;
    unitScale?: number;
    precision?: number;
    showLength?: boolean;
    showArea?: boolean;
    unitLabelLength?: string;
    unitLabelArea?: string;
    areaMode?: 'auto' | 'curves' | 'hatch' | 'sum';
    mleaderScale?: number;
    mleaderLayer?: string;
    mleaderStyle?: string;
    interactive?: boolean;
  }) {
    return this.transport.requestAPI('place_takeoff_mleader', payload, 125000);
  }

  public async syncTakeoffMLeaders(layerName?: string, unitScale?: number) {
    return this.transport.requestAPI('sync_takeoff_mleaders', { layerName, unitScale }, 60000);
  }

  public async deleteTakeoffMLeaders(layerName?: string) {
    return this.transport.requestAPI('delete_takeoff_mleaders', { layerName }, 60000);
  }

  public async checkObjects() {
    return this.transport.requestAPI('check_objects', {});
  }

  public async deleteObjects(type: string) {
    return this.transport.requestAPI('delete_objects', { type });
  }

  public async insertWithLiveLink(
    type: 'blocks' | 'texts' | 'mleaders' | 'dims',
    config: Record<string, unknown>
  ) {
    return this.transport.requestAPI('insert_entities_with_handles', { type, config });
  }

  public async updateEntitiesLive(
    handles: string[],
    params: Record<string, unknown>
  ): Promise<{ success?: boolean; updated?: string[]; failed?: string[]; error?: string }> {
    return this.transport.requestAPI('update_entities_live', { handles, params });
  }

  public async deleteHandles(handles: string[]): Promise<{
    success: boolean;
    deletedCount: number;
    deleted?: string[];
    notFoundCount?: number;
    notFound?: string[];
  }> {
    return this.transport.requestAPI('delete_handles', { handles }, 60000);
  }

  public async transformHandles(payload: {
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
  }): Promise<{
    success: boolean;
    mode?: string;
    processed?: number;
    count?: number;
    handles?: string[];
    createdHandles?: string[];
    modifiedHandles?: string[];
    deletedHandles?: string[];
    notFound?: string[];
    items?: Array<Record<string, unknown>>;
    error?: string;
  }> {
    return this.transport.requestAPI('transform_handles', payload, 120000);
  }

  public async runDeepPurge() {
    return this.transport.requestAPI('run_deep_purge', {});
  }

  public async runDrawingCleanup(options: {
    audit?: boolean;
    fixErrors?: boolean;
    overkill?: boolean;
    purge?: boolean;
    purgeEmpty?: boolean;
    ignoreLayer?: boolean;
    ignoreColor?: boolean;
    tolerance?: number;
  }): Promise<{
    success: boolean;
    document?: string;
    elapsedMs?: number;
    auditRan?: boolean;
    auditError?: string | null;
    emptyRemoved?: number;
    verticesCleaned?: number;
    duplicatesRemoved?: number;
    linesMerged?: number;
    lockedLayerSkipped?: number;
    totalPurged?: number;
    purged?: number;
    breakdown?: {
      blocks: number;
      layers: number;
      styles: number;
      regApps: number;
      other: number;
    };
    error?: string;
  }> {
    return this.transport.requestAPI('run_drawing_cleanup', options, 180000);
  }

  public async searchDrawing(payload: {
    query: string;
    caseSensitive?: boolean;
    exactMatch?: boolean;
    includeXrefs?: boolean;
    spaceScope?: 'all' | 'model' | 'layouts';
    layerFilter?: string;
    categories?: string[];
    maxResults?: number;
  }) {
    return this.transport.requestAPI('search_drawing', payload, 120000);
  }

  public async zoomEntity(payload: {
    handle: string;
    expectedDocument?: string;
    bringToFront?: boolean;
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
  }) {
    return this.transport.requestAPI('zoom_entity', payload, 30000);
  }

  public async getCADLogs(
    limit: number = 100
  ): Promise<{ success?: boolean; logs?: Array<Record<string, unknown>> }> {
    return this.transport.requestAPI('get_cad_logs', { limit });
  }

  public async clearCADLogs() {
    return this.transport.requestAPI('clear_cad_logs', {});
  }

  public async runConnectionTest(): Promise<{
    success: boolean;
    message?: string;
    passed?: number;
    failed?: number;
    warnings?: number;
    skipped?: number;
    steps?: Array<{ name: string; status: string; message?: string; details?: string }>;
  }> {
    return this.transport.requestAPI('run_connection_test', {});
  }

  public async getBridgeDiagnostics(): Promise<import('../types').CadBridgeDiagnosticsResponse> {
    return this.transport.requestAPI('cad_bridge_diagnostics', {}, 15000);
  }
}

