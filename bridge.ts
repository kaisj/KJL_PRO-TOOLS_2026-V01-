/**
 * Bridge Service for Flask communication.
 *
 * There is deliberately no browser-side mock/fallback here: every call goes to
 * the local Flask/AutoCAD bridge and failures are surfaced to the caller.
 */

const FLASK_HOST =
  typeof window !== 'undefined'
    ? window.location.port === '3000'
      ? '' // Vite dev: relative /api calls are proxied to Flask on port 5000
      : window.location.origin // Production: same origin as the Flask server
    : '';

export interface OpenDrawing {
  name: string;
  path: string;
  is_active: boolean;
}

export interface CADInstanceInfo {
  port: number;
  url: string;
  pid: number;
  exe_path: string;
  autocad_version: string;
  label: string;
  cad_state: string;
  active_document: string;
  document_path: string;
  active_layer: string;
  selection_count: number;
  is_saving: boolean;
  open_documents: OpenDrawing[];
  is_selected: boolean;
}

export interface HeartbeatState {
  connected: boolean;
  status: 'connected' | 'disconnected' | 'reconnecting' | 'error';
  active_document: string;
  document_path: string;
  active_layer: string;
  selection_count: number;
  open_documents: OpenDrawing[];
  active_plugin_port: number;
  active_pid: number;
  active_exe_path: string;
  autocad_version: string;
  cad_instances: CADInstanceInfo[];
  error: string | null;
  lastSuccess: Date | null;
  retryCount: number;
}

export interface InstalledAutoCADVersion {
  id: string;
  name: string;
  version: string;
  release: string;
  year: number;
  exePath: string;
  installDir: string;
  isLT: boolean;
  isRunning: boolean;
  source: string;
}

export interface LibraryFolderEntry {
  id: string;
  name: string;
  path: string;
  isDefault?: boolean;
  exists: boolean;
  status: 'ok' | 'missing';
  createdAt?: string;
  updatedAt?: string;
}

export interface LibraryFoldersState {
  success: boolean;
  activeLibraryId: string;
  activeLibrary: LibraryFolderEntry | null;
  libraries: LibraryFolderEntry[];
  platform?: string;
  remappedCount?: number;
}

export interface BrowseFsPlace {
  name: string;
  path: string;
}

export interface BrowseFsResponse {
  success: boolean;
  currentPath: string;
  parentPath: string;
  quickPlaces: BrowseFsPlace[];
  drives: BrowseFsPlace[];
  directories: BrowseFsPlace[];
  files?: BrowseFsPlace[];
}

export interface ExternalDrawingBlockInfo {
  name: string;
  type: 'Static' | 'Dynamic';
  hasAttributes: boolean;
  entityCount: number;
  originX: number;
  originY: number;
  originZ: number;
  svg: string;
  previewOriginX: number;
  previewOriginY: number;
}

export type HeartbeatCallback = (state: HeartbeatState) => void;

export class HttpTransportClient {
  protected readonly baseHost: string;

  constructor(baseHost: string = FLASK_HOST) {
    this.baseHost = baseHost;
  }

  protected describeNetworkError(err: unknown): string {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return 'délai de réponse dépassé';
    }
    if (err instanceof Error) return err.message;
    return String(err);
  }

  protected async requestAPI<T = any>(
    endpoint: string,
    payload: Record<string, unknown> = {},
    timeoutMs: number = 120000
  ): Promise<T> {
    const url = `${this.baseHost}/api/${endpoint}`;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    let response: Response;
    try {
      response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
    } catch (err) {
      clearTimeout(timeoutId);
      throw new Error(
        `Serveur AutoCAD local introuvable (${this.baseHost || 'origine locale'}) : ${this.describeNetworkError(err)}`
      );
    }

    try {
      if (!response.ok) {
        let detail = '';
        try {
          const raw = await response.text();
          try {
            const parsed = JSON.parse(raw);
            detail = parsed?.error || parsed?.message || raw;
          } catch {
            detail = raw;
          }
          detail = String(detail).slice(0, 400);
        } catch (err) {
          if (controller.signal.aborted) {
            throw new Error(`API '${endpoint}' : ${this.describeNetworkError(err)}`);
          }
        }
        throw new Error(`API '${endpoint}' : HTTP ${response.status}${detail ? ` — ${detail}` : ''}`);
      }

      try {
        return await response.json();
      } catch (err) {
        if (controller.signal.aborted) {
          throw new Error(`API '${endpoint}' : ${this.describeNetworkError(err)}`);
        }
        throw new Error(`API '${endpoint}' : réponse JSON invalide`);
      }
    } finally {
      clearTimeout(timeoutId);
    }
  }

  protected async requestFileAPI(
    endpoint: string,
    payload: Record<string, unknown> = {},
    timeoutMs: number = 120000
  ): Promise<Blob> {
    const url = `${this.baseHost}/api/${endpoint}`;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    let response: Response;
    try {
      response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
    } catch (err) {
      clearTimeout(timeoutId);
      throw new Error(
        `Serveur AutoCAD local introuvable (${this.baseHost || 'origine locale'}) : ${this.describeNetworkError(err)}`
      );
    }

    try {
      if (!response.ok) {
        let detail = '';
        try {
          const raw = await response.text();
          try {
            const parsed = JSON.parse(raw);
            detail = parsed?.error || parsed?.message || raw;
          } catch {
            detail = raw;
          }
          detail = String(detail).slice(0, 400);
        } catch (err) {
          if (controller.signal.aborted) {
            throw new Error(`API '${endpoint}' : ${this.describeNetworkError(err)}`);
          }
        }
        throw new Error(`API '${endpoint}' : HTTP ${response.status}${detail ? ` — ${detail}` : ''}`);
      }

      try {
        return await response.blob();
      } catch (err) {
        if (controller.signal.aborted) {
          throw new Error(`API '${endpoint}' : ${this.describeNetworkError(err)}`);
        }
        throw err;
      }
    } finally {
      clearTimeout(timeoutId);
    }
  }

  protected async getJSON<T = any>(endpoint: string): Promise<T> {
    const res = await fetch(`${this.baseHost}/api/${endpoint}`, { method: 'GET' });
    if (!res.ok) throw new Error(`API '${endpoint}' : HTTP ${res.status}`);
    return res.json();
  }
}

class CADHeartbeatClass extends HttpTransportClient {
  private static readonly FAILURE_GRACE_MS = 20000;

  private state: HeartbeatState = {
    connected: false,
    status: 'disconnected',
    active_document: '',
    document_path: '',
    active_layer: '',
    selection_count: 0,
    open_documents: [],
    active_plugin_port: 5055,
    active_pid: 0,
    active_exe_path: '',
    autocad_version: '',
    cad_instances: [],
    error: null,
    lastSuccess: null,
    retryCount: 0,
  };

  private subscribers: Set<HeartbeatCallback> = new Set();
  private pollTimer: ReturnType<typeof setTimeout> | null = null;
  private checkPromise: Promise<HeartbeatState> | null = null;
  private isRunning = false;
  private pollGeneration = 0;
  private pollInterval = 2000;
  private maxRetries = 4;

  public subscribe(cb: HeartbeatCallback): () => void {
    this.subscribers.add(cb);
    cb({ ...this.state });
    return () => {
      this.subscribers.delete(cb);
    };
  }

  private emit() {
    const currentState = { ...this.state };
    this.subscribers.forEach((cb) => cb(currentState));
  }

  private areOpenDrawingsEqual(a: OpenDrawing[], b: OpenDrawing[]): boolean {
    if (a.length !== b.length) return false;
    return a.every((drawing, index) => {
      const next = b[index];
      return (
        Boolean(next) &&
        drawing.name === next.name &&
        drawing.path === next.path &&
        drawing.is_active === next.is_active
      );
    });
  }

  private areCadInstancesEqual(a: CADInstanceInfo[], b: CADInstanceInfo[]): boolean {
    if (a.length !== b.length) return false;
    return a.every((inst, index) => {
      const next = b[index];
      return (
        Boolean(next) &&
        inst.port === next.port &&
        inst.pid === next.pid &&
        inst.is_selected === next.is_selected &&
        inst.cad_state === next.cad_state &&
        inst.active_document === next.active_document &&
        inst.document_path === next.document_path &&
        this.areOpenDrawingsEqual(inst.open_documents, next.open_documents)
      );
    });
  }

  private hasSubscriberVisibleChanges(previous: HeartbeatState, next: HeartbeatState): boolean {
    return (
      previous.connected !== next.connected ||
      previous.status !== next.status ||
      previous.active_document !== next.active_document ||
      previous.document_path !== next.document_path ||
      previous.active_layer !== next.active_layer ||
      previous.selection_count !== next.selection_count ||
      previous.active_plugin_port !== next.active_plugin_port ||
      previous.active_pid !== next.active_pid ||
      previous.active_exe_path !== next.active_exe_path ||
      previous.autocad_version !== next.autocad_version ||
      previous.error !== next.error ||
      previous.retryCount !== next.retryCount ||
      !this.areOpenDrawingsEqual(previous.open_documents, next.open_documents) ||
      !this.areCadInstancesEqual(previous.cad_instances, next.cad_instances)
    );
  }

  public async checkOnce(): Promise<HeartbeatState> {
    if (this.checkPromise) return this.checkPromise;
    this.checkPromise = this.performCheck().finally(() => {
      this.checkPromise = null;
    });
    return this.checkPromise;
  }

  private normalizeOpenDrawings(rawList: unknown): OpenDrawing[] {
    if (!Array.isArray(rawList)) return [];
    return rawList
      .filter(
        (item): item is Record<string, unknown> =>
          item !== null &&
          typeof item === 'object' &&
          typeof (item as Record<string, unknown>).name === 'string'
      )
      .map((item: Record<string, unknown>) => ({
        name: item.name as string,
        path: typeof item.path === 'string' ? item.path : '',
        is_active: item.is_active === true,
      }));
  }

  private async performCheck(): Promise<HeartbeatState> {
    const previousState = this.state;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch(`${this.baseHost}/api/watchdog`, {
        method: 'GET',
        signal: controller.signal,
      });

      if (!res.ok) throw new Error(`Erreur HTTP ${res.status}`);
      const data = await res.json();

      const connected = data.connected === true;
      const activeDocument =
        typeof data.active_document === 'string' ? data.active_document.trim() : '';
      const documentPath =
        typeof data.document_path === 'string' ? data.document_path.trim() : '';
      const backendError =
        typeof data.error_log === 'string' && data.error_log.trim()
          ? data.error_log.trim()
          : null;
      const openDocuments = this.normalizeOpenDrawings(data.open_documents);
      const cadInstances: CADInstanceInfo[] = Array.isArray(data.cad_instances)
        ? data.cad_instances
            .filter(
              (item: unknown): item is Record<string, unknown> =>
                item !== null &&
                typeof item === 'object' &&
                typeof (item as Record<string, unknown>).port === 'number'
            )
            .map((item: Record<string, unknown>) => ({
              port: Number(item.port),
              url: typeof item.url === 'string' ? item.url : `http://127.0.0.1:${item.port}`,
              pid: Number(item.pid || 0),
              exe_path: typeof item.exe_path === 'string' ? item.exe_path : '',
              autocad_version: typeof item.autocad_version === 'string' ? item.autocad_version : '',
              label:
                typeof item.label === 'string' && item.label.trim() ? item.label : 'AutoCAD',
              cad_state: typeof item.cad_state === 'string' ? item.cad_state : 'ready',
              active_document: typeof item.active_document === 'string' ? item.active_document : '',
              document_path: typeof item.document_path === 'string' ? item.document_path : '',
              active_layer: typeof item.active_layer === 'string' ? item.active_layer : '',
              selection_count: Number(item.selection_count || 0),
              is_saving: item.is_saving === true,
              open_documents: this.normalizeOpenDrawings(item.open_documents),
              is_selected: item.is_selected === true,
            }))
        : [];

      this.state = {
        connected,
        status: connected ? 'connected' : 'error',
        active_document: connected ? activeDocument : '',
        document_path: connected ? documentPath : '',
        active_layer: connected ? data.active_layer || '0' : '',
        selection_count: connected && typeof data.selection_count === 'number' ? data.selection_count : 0,
        open_documents: connected ? openDocuments : [],
        active_plugin_port:
          typeof data.active_plugin_port === 'number' ? data.active_plugin_port : 5055,
        active_pid: connected && typeof data.active_pid === 'number' ? data.active_pid : 0,
        active_exe_path:
          connected && typeof data.active_exe_path === 'string' ? data.active_exe_path : '',
        autocad_version:
          connected && typeof data.autocad_version === 'string' ? data.autocad_version : '',
        cad_instances: cadInstances,
        error: connected ? null : backendError || 'AutoCAD n’est pas joignable.',
        lastSuccess: connected ? new Date() : this.state.lastSuccess,
        retryCount: connected ? 0 : Math.min(this.state.retryCount + 1, this.maxRetries),
      };
    } catch (err: unknown) {
      this.handleFailure(new Error(this.describeNetworkError(err)));
    } finally {
      clearTimeout(timeoutId);
    }

    if (this.hasSubscriberVisibleChanges(previousState, this.state)) this.emit();
    return this.state;
  }

  private handleFailure(err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    const withinGracePeriod =
      this.state.connected &&
      this.state.lastSuccess !== null &&
      Date.now() - this.state.lastSuccess.getTime() < CADHeartbeatClass.FAILURE_GRACE_MS;
    const retryCount = Math.min(this.state.retryCount + 1, this.maxRetries);

    this.state = {
      ...this.state,
      connected: withinGracePeriod,
      status: withinGracePeriod || retryCount < this.maxRetries ? 'reconnecting' : 'error',
      active_document: withinGracePeriod ? this.state.active_document : '',
      document_path: withinGracePeriod ? this.state.document_path : '',
      active_layer: withinGracePeriod ? this.state.active_layer : '',
      selection_count: withinGracePeriod ? this.state.selection_count : 0,
      open_documents: withinGracePeriod ? this.state.open_documents : [],
      active_pid: withinGracePeriod ? this.state.active_pid : 0,
      active_exe_path: withinGracePeriod ? this.state.active_exe_path : '',
      autocad_version: withinGracePeriod ? this.state.autocad_version : '',
      cad_instances: withinGracePeriod ? this.state.cad_instances : [],
      error: withinGracePeriod ? null : `Serveur AutoCAD indisponible : ${errorMsg}`,
      lastSuccess: this.state.lastSuccess,
      retryCount,
    };
  }

  public start(intervalMs: number = 2000) {
    if (this.isRunning) return;
    this.pollInterval = Math.max(1000, intervalMs);
    this.isRunning = true;
    const generation = ++this.pollGeneration;

    const poll = () => {
      this.checkOnce().finally(() => {
        if (this.isRunning && this.pollGeneration === generation) {
          this.pollTimer = setTimeout(poll, this.pollInterval);
        }
      });
    };
    poll();
  }

  public stop() {
    if (this.pollTimer) {
      clearTimeout(this.pollTimer);
      this.pollTimer = null;
    }
    this.isRunning = false;
    this.pollGeneration += 1;
  }

  public async forceReconnect(): Promise<HeartbeatState> {
    this.state.retryCount = 0;
    this.state.status = 'reconnecting';
    this.emit();
    if (this.checkPromise) await this.checkPromise;
    return this.checkOnce();
  }

  public getState(): HeartbeatState {
    return { ...this.state };
  }
}

export const CADHeartbeat = new CADHeartbeatClass();

export function getDocumentDownloadUrl(filePath: string): string {
  return `${FLASK_HOST}/api/download_document?path=${encodeURIComponent(filePath)}`;
}

export class CadBridgeService extends HttpTransportClient {
  private readonly blockDefinitionScanPromises = new Map<
    string,
    Promise<Record<string, unknown>[]>
  >();
  private readonly blockInsertionPointsPromises = new Map<string, Promise<any>>();
  private readonly blockDetailsPromises = new Map<string, Promise<any>>();

  private async waitForBlockDefinitionScan(
    includeXrefs = false
  ): Promise<Record<string, unknown>[]> {
    const started = await this.requestAPI('scan_block_definitions', { includeXrefs }, 30000);
    if (Array.isArray(started)) return started;
    if (!started?.running) {
      throw new Error(started?.error || "Le scan des définitions n'a pas démarré.");
    }

    while (true) {
      const status = await this.requestAPI('scan_definitions_status', {}, 5000);
      if (status?.last_error) throw new Error(status.last_error);
      if (!status?.running) {
        const result = await this.requestAPI('scan_definitions_result', {}, 60000);
        if (Array.isArray(result?.blocks)) return result.blocks;
        throw new Error('Le scan est terminé, mais son résultat est indisponible.');
      }
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }

  // Watchdog Query Hook
  public async getWatchdogStatus() {
    return CADHeartbeat.getState();
  }

  // Library & Assets
  public async getLibraryFolders(): Promise<LibraryFoldersState> {
    return this.requestAPI('library_folders', {});
  }
  public async addLibraryFolder(
    path: string,
    name?: string,
    activate: boolean = true
  ): Promise<LibraryFoldersState & { addedId?: string; alreadyExists?: boolean }> {
    return this.requestAPI('library_folders/add', { path, name, activate });
  }
  public async activateLibraryFolder(id: string): Promise<LibraryFoldersState> {
    return this.requestAPI('library_folders/activate', { id });
  }
  public async updateLibraryFolder(
    id: string,
    updates: { path?: string; name?: string }
  ): Promise<LibraryFoldersState> {
    return this.requestAPI('library_folders/update', { id, ...updates });
  }
  public async removeLibraryFolder(id: string): Promise<LibraryFoldersState> {
    return this.requestAPI('library_folders/remove', { id });
  }
  public async pickLocalFolder(
    initialPath?: string,
    title?: string
  ): Promise<{
    success: boolean;
    cancelled: boolean;
    headless: boolean;
    path: string | null;
    error?: string;
  }> {
    return this.requestAPI('pick_local_folder', { initialPath, title }, 185000);
  }
  public async pickCadFile(
    initialPath?: string,
    title?: string
  ): Promise<{
    success: boolean;
    cancelled: boolean;
    headless: boolean;
    path: string | null;
    error?: string;
  }> {
    return this.requestAPI('pick_cad_file', { initialPath, title }, 185000);
  }
  public async browseFileSystem(
    path: string = '',
    includeFiles: boolean = false
  ): Promise<BrowseFsResponse> {
    return this.requestAPI('browse_fs', { path, includeFiles });
  }
  public async getLibraryAssets(libraryId?: string) {
    return this.requestAPI('get_library_assets', libraryId ? { libraryId } : {});
  }
  public async getFrequentAssets() {
    return this.requestAPI('get_frequent_assets', {});
  }
  public async getContextualSuggestions(id: string) {
    return this.requestAPI('get_contextual_suggestions', { id });
  }
  public async getCollections() {
    return this.requestAPI('get_collections', {});
  }
  public async getInsertionHistory() {
    return this.requestAPI('get_insertion_history', {});
  }
  public async logInsertion(name: string) {
    return this.requestAPI('log_insertion', { name });
  }
  public async toggleFavorite(id: string) {
    return this.requestAPI('toggle_favorite', { id });
  }
  public async createCollection(name: string) {
    return this.requestAPI('create_collection', { name });
  }
  public async addToCollection(collName: string, assetId: string) {
    return this.requestAPI('add_to_collection', { collName, assetId });
  }
  public async analyzeDuplicates() {
    return this.requestAPI('analyze_duplicates', {});
  }
  public async getAssetGeometry(assetId: string, filePath?: string) {
    return this.requestAPI('get_asset_geometry', { assetId, filePath });
  }
  public async analyzeAllDuplicates(_localItems?: Record<string, unknown>[]) {
    return this.requestAPI('get_all_duplicates', { rootPath: '', algorithm: 'sha256' });
  }
  public async mergeAssets(masterId: string, slaveIds: string[]) {
    return this.requestAPI('merge_assets', { masterId, slaveIds });
  }
  public async runVersionAudit() {
    return this.requestAPI('run_version_audit', {});
  }
  public async updateAsset(name: string) {
    return this.requestAPI('update_asset', { name });
  }
  public async readDocument(filePath: string) {
    return this.requestAPI('read_document', { filePath });
  }

  // Local Explorer
  public async browseLocalFolder(initialPath?: string) {
    return this.requestAPI(
      'browse_local_folder',
      initialPath ? { path: initialPath } : {},
      185000
    );
  }
  public async getLocalLibraryContent(path: string, recursive: boolean = true) {
    return this.requestAPI('get_local_library_content', { path, recursive });
  }
  public async openFileDefault(filepath: string) {
    return this.requestAPI('open_file_default', { filepath });
  }
  public async insertCADBlock(filepath: string) {
    return this.requestAPI('insert_cad_block', { filepath });
  }

  // Smart Operations
  public async getAllDuplicates(rootPath: string = '', algorithm: string = 'sha256') {
    return this.requestAPI('get_all_duplicates', { rootPath, algorithm });
  }
  public async batchAddTags(paths: string[], tags: string[]) {
    return this.requestAPI('batch_add_tags', { paths, tags });
  }
  public async batchSetTags(paths: string[], tags: string[]) {
    return this.requestAPI('batch_set_tags', { paths, tags });
  }
  public async moveToTrash(filepaths: string[]) {
    return this.requestAPI('move_to_trash', { filepaths });
  }
  public async getTrashItems() {
    return this.requestAPI('get_trash_items', {});
  }
  public async restoreFromTrash(trashFilenames: string[]) {
    return this.requestAPI('restore_from_trash', { trashFilenames });
  }
  public async emptyTrash() {
    return this.requestAPI('empty_trash', {});
  }
  public async getVirtualCollections() {
    return this.requestAPI('get_virtual_collections', {});
  }
  public async createVirtualCollection(name: string) {
    return this.requestAPI('create_virtual_collection', { name });
  }
  public async addToVirtualCollection(collName: string, filepaths: string[]) {
    return this.requestAPI('add_to_virtual_collection', { collName, filepaths });
  }
  public async removeFromVirtualCollection(collName: string, filepaths: string[]) {
    return this.requestAPI('remove_from_virtual_collection', { collName, filepaths });
  }
  public async deleteVirtualCollection(name: string) {
    return this.requestAPI('delete_virtual_collection', { name });
  }

  // CAD Basic Tools
  public async getStyles(type: string) {
    return this.requestAPI('get_styles', { type });
  }
  public async selectPolyline() {
    return this.requestAPI('select_polyline', {}, 125000);
  }
  public async checkPolylineModified() {
    return this.requestAPI('check_polyline_modified', {});
  }
  public async getTrackedPolyline(handle?: string, lastSignature?: string) {
    return this.requestAPI('get_tracked_polyline', { handle, lastSignature }, 15000);
  }
  public async zoomPolyline(handle?: string) {
    return this.requestAPI('zoom_polyline', { handle }, 30000);
  }
  public async reversePolyline(handle?: string) {
    return this.requestAPI('reverse_polyline', { handle }, 30000);
  }
  public async drawPolyline(payload: {
    coords: Array<{ x: number; y: number; z?: number }>;
    isClosed?: boolean;
    layer?: string;
  }) {
    return this.requestAPI('draw_polyline', payload, 45000);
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
    return this.requestAPI('batch_process_objects', payload, 120000);
  }
  public async selectBatchObjects() {
    return this.requestAPI('select_batch_objects', {}, 185000);
  }
  public async queryBatchObjects(payload: {
    layer?: string;
    entityType?: string;
    blockName?: string;
    maxResults?: number;
  }) {
    return this.requestAPI('query_batch_objects', payload, 60000);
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
    items?: Array<Record<string, any>>;
    error?: string;
  }> {
    return this.requestAPI('execute_cad_command', payload, 185000);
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
    return this.requestAPI('get_recent_commands', {}, 15000);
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
    items?: Array<Record<string, any>>;
    error?: string;
  }> {
    return this.requestAPI('batch_edit_attributes', payload, 120000);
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
  }) {
    return this.requestAPI('create_implantation_table', payload, 125000);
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
    return this.requestAPI('distribute_blocks_polyline', payload, 120000);
  }
  public async getLayerTakeoff(unitScale: number = 1.0) {
    return this.requestAPI('get_layer_takeoff', { unitScale }, 60000);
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
    return this.requestAPI('place_takeoff_mleader', payload, 125000);
  }
  public async syncTakeoffMLeaders(layerName?: string, unitScale?: number) {
    return this.requestAPI('sync_takeoff_mleaders', { layerName, unitScale }, 60000);
  }
  public async deleteTakeoffMLeaders(layerName?: string) {
    return this.requestAPI('delete_takeoff_mleaders', { layerName }, 60000);
  }
  public async checkObjects() {
    return this.requestAPI('check_objects', {});
  }
  public async deleteObjects(type: string) {
    return this.requestAPI('delete_objects', { type });
  }

  // Polyline & Live Review Logic
  public async insertWithLiveLink(
    type: 'blocks' | 'texts' | 'mleaders' | 'dims',
    config: Record<string, unknown>
  ) {
    return this.requestAPI('insert_entities_with_handles', { type, config });
  }
  public async updateEntitiesLive(handles: string[], params: Record<string, unknown>) {
    return this.requestAPI('update_entities_live', { handles, params });
  }

  // Block Counting
  public async scanBlocks(options?: { includeXrefs?: boolean }) {
    return this.requestAPI(
      'scan_blocks',
      { includeXrefs: Boolean(options?.includeXrefs) },
      300000
    );
  }
  public async getScanStatus() {
    return this.requestAPI('scan_status', {}, 5000);
  }
  public async exportToExcel(data: Record<string, unknown>, filepath?: string) {
    return this.requestAPI('export_to_excel', { data, filepath });
  }
  public async exportCounterXlsx(rows: Record<string, unknown>[], activeFile?: string) {
    return this.requestFileAPI('export_counter_xlsx', { rows, activeFile }, 120000);
  }
  public async runBlockCountSelection() {
    return this.requestAPI('run_block_count_selection', {}, 180000);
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
    return this.requestAPI('colorize_selected_blocks', color, 180000);
  }
  public async scanBlockXRay() {
    return this.requestAPI('scan_block_xray', {}, 180000);
  }
  public async getBlockHeatmap() {
    return this.requestAPI('get_block_heatmap', {}, 120000);
  }
  public async createCADTable(
    data: Record<string, unknown> | Array<Record<string, unknown>>,
    settings: Record<string, unknown>
  ) {
    return this.requestAPI('create_cad_table', { data, settings });
  }
  public async exportCounterExcel(
    data: Record<string, unknown>,
    settings: Record<string, unknown>
  ) {
    return this.requestAPI('export_counter_excel', { data, settings });
  }

  // Layer Management
  public async fetchLayers() {
    return this.requestAPI('fetch_layers', {});
  }
  public async getLinetypes() {
    return this.requestAPI('get_linetypes', {});
  }
  public async applyLayers(layers: unknown[]) {
    return this.requestAPI('apply_layers', { layers });
  }
  public async exportLayersCSV(activeFile: string, layers: Record<string, unknown>[]) {
    return this.requestAPI('export_layers_csv', { activeFile, layers });
  }
  public async importLayers() {
    return this.requestAPI('import_layers', {});
  }

  // Excel Import/Export Methods
  public async createPoints(
    coordinates: Array<{ x: number; y: number; z?: number; layer?: string; color?: string }>
  ) {
    return this.requestAPI(
      'import_excel',
      { file: null, data: JSON.stringify({ coordinates }) },
      120000
    );
  }
  public async insertBlock(blockData: {
    name: string;
    x: number;
    y: number;
    z?: number;
    layer?: string;
    color?: string;
    rotation?: number;
    scale?: number;
  }) {
    return this.requestAPI(
      'import_excel',
      { file: null, data: JSON.stringify({ blocks: [blockData] }) },
      120000
    );
  }
  public async createText(textData: {
    text: string;
    x: number;
    y: number;
    z?: number;
    layer?: string;
    height?: number;
    rotation?: number;
    style?: string;
    alignment?: string;
    color?: string;
  }) {
    return this.requestAPI(
      'import_excel',
      { file: null, data: JSON.stringify({ texts: [textData] }) },
      120000
    );
  }
  public async importExcelData(payload: {
    layers?: Array<{
      name: string;
      color?: string;
      linetype?: string;
      lineweight?: string;
      visible?: boolean;
      isFrozen?: boolean;
      isLocked?: boolean;
      isPlottable?: boolean;
    }>;
    coordinates?: Array<{
      rowId?: string;
      x: number;
      y: number;
      z?: number;
      layer?: string;
      color?: string;
    }>;
    blocks?: Array<{
      rowId?: string;
      name: string;
      x: number;
      y: number;
      z?: number;
      layer?: string;
      color?: string;
      rotation?: number;
      scale?: number;
    }>;
    texts?: Array<{
      rowId?: string;
      text: string;
      x: number;
      y: number;
      z?: number;
      layer?: string;
      height?: number;
      rotation?: number;
      style?: string;
      alignment?: string;
      color?: string;
    }>;
  }) {
    return this.requestAPI('import_excel', { data: payload }, 180000);
  }
  public async syncExcelEntities(payload: {
    layers?: Array<{ name: string; color?: string }>;
    deleteHandles?: string[];
    blocks?: Array<{
      rowId?: string;
      handle?: string;
      name: string;
      x: number;
      y: number;
      z?: number;
      layer?: string;
      color?: string;
      rotation?: number;
      scale?: number;
    }>;
    texts?: Array<{
      rowId?: string;
      handle?: string;
      text: string;
      x: number;
      y: number;
      z?: number;
      layer?: string;
      height?: number;
      rotation?: number;
      style?: string;
      alignment?: string;
      color?: string;
    }>;
    points?: Array<{
      rowId?: string;
      handle?: string;
      x: number;
      y: number;
      z?: number;
      layer?: string;
      color?: string;
    }>;
  }): Promise<{
    success: boolean;
    updatedCount: number;
    createdCount: number;
    deletedCount: number;
    blocks?: Array<{ rowId: string; handle: string; action: string }>;
    texts?: Array<{ rowId: string; handle: string; action: string }>;
    points?: Array<{ rowId: string; handle: string; action: string }>;
    errors?: string[];
  }> {
    return this.requestAPI('sync_excel_entities', payload, 180000);
  }
  public async deleteHandles(handles: string[]): Promise<{
    success: boolean;
    deletedCount: number;
    deleted?: string[];
    notFoundCount?: number;
    notFound?: string[];
  }> {
    return this.requestAPI('delete_handles', { handles }, 60000);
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
    items?: Array<Record<string, any>>;
    error?: string;
  }> {
    return this.requestAPI('transform_handles', payload, 120000);
  }
  public async exportExcelData(
    type: 'all' | 'layers' | 'blocks' | 'coordinates',
    format: 'xlsx' | 'csv'
  ) {
    return this.requestFileAPI('export_excel', { type, format }, 120000);
  }

  // Block Management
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
    return this.requestAPI('scan_definitions_status', {}, 5000);
  }
  public async getBlockInsertionPoints(options?: { includeXrefs?: boolean }) {
    const includeXrefs = Boolean(options?.includeXrefs);
    const key = includeXrefs ? 'xref' : 'host';
    let pending = this.blockInsertionPointsPromises.get(key);
    if (!pending) {
      pending = this.requestAPI('get_block_insertion_points', { includeXrefs });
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
      pending = this.requestAPI(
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
    return this.requestAPI(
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
    return this.requestAPI('update_block_instance', instance, 120000);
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
    return this.requestAPI('update_block_instances', update, 180000);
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
    return this.requestAPI('renumber_block_attributes', update, 120000);
  }
  public async pickRenumberPolyline() {
    return this.requestAPI('pick_renumber_polyline', {}, 125000);
  }
  public async sortInstancesAlongPolyline(payload: {
    name: string;
    expectedDocument: string;
    polylineHandle: string;
    handles: string[];
    reverseOrder?: boolean;
  }) {
    return this.requestAPI('sort_instances_along_polyline', payload, 60000);
  }
  public async realignBlockAttributes(update: {
    name: string;
    expectedDocument: string;
    handles: string[];
    attributeTag: string;
  }) {
    return this.requestAPI('realign_block_attributes', update, 120000);
  }
  public async updateDynamicProperties(payload: {
    name: string;
    expectedDocument: string;
    handles: string[];
    updates: Array<{ name: string; value: string | number }>;
  }) {
    return this.requestAPI('update_dynamic_properties', payload, 120000);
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
    return this.requestAPI('batch_import_block_instances', payload, 180000);
  }
  public async colorBlockInstance(
    name: string,
    handle: string,
    expectedDocument: string,
    color: { red: number; green: number; blue: number }
  ) {
    return this.requestAPI(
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
    return this.requestAPI(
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
  ) {
    return this.requestAPI('highlight_blocks', { names, ...options }, 300000);
  }
  public async clearBlockHighlights(expectedDocument?: string) {
    return this.requestAPI('clear_block_highlights', { expectedDocument }, 30000);
  }
  public async previewPurgeBlocks() {
    return this.requestAPI('preview_purge_blocks', {}, 300000);
  }
  public async purgeUnusedBlocks(names?: string[]) {
    return this.requestAPI('purge_unused_blocks', names ? { names } : {}, 300000);
  }
  public async renameBlock(oldName: string, newName: string) {
    return this.requestAPI('rename_block', { oldName, newName });
  }
  public async batchRenameBlocks(
    items: Array<{ oldName: string; newName: string }>,
    dryRun = false
  ) {
    return this.requestAPI('batch_rename_blocks', { items, dryRun }, 300000);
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
    return this.requestAPI('inspect_external_drawing', payload, 90000);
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
    return this.requestAPI('replace_blocks', payload, 180000);
  }
  public async chooseSavePath(defaultName: string, title?: string) {
    return this.requestAPI('choose_save_path', { defaultName, title }, 300000);
  }
  public async chooseSavePathCSV(defaultName: string, title?: string) {
    return this.requestAPI('choose_save_path_csv', { defaultName, title }, 300000);
  }
  public async exportBlocksXlsx(
    rows: Record<string, unknown>[],
    savePath: string,
    activeFile?: string
  ) {
    return this.requestAPI('export_blocks_xlsx', { rows, savePath, activeFile }, 120000);
  }
  public async exportWBlock(
    blockName: string,
    path: string,
    options: Record<string, unknown>
  ) {
    return this.requestAPI('export_wblock', { blockName, path, options });
  }
  public async batchExportWBlocks(
    names: string[],
    path: string,
    options: Record<string, unknown>
  ) {
    return this.requestAPI('batch_export_wblocks', { names, path, options }, 300000);
  }

  // Advanced Tools
  public async runDeepPurge() {
    return this.requestAPI('run_deep_purge', {});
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
    return this.requestAPI('run_drawing_cleanup', options, 180000);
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
    return this.requestAPI(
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
  public async getAssetPreviews(
    items: Array<{ key: string; id?: string; filePath?: string; path?: string }>,
    maxPrimitives = 360
  ): Promise<{
    success: boolean;
    previews: Record<
      string,
      {
        svg: string;
        entityCount?: number;
        truncated?: boolean;
        source?: string;
        cacheMode?: string;
      }
    >;
  }> {
    return this.requestAPI('get_asset_previews', { items, maxPrimitives }, 45000);
  }
  public async getDrawingStats() {
    return this.requestAPI('get_drawing_stats', {});
  }
  public async getOpenDocuments() {
    return this.requestAPI('get_open_documents', {});
  }
  public async activateDocument(file: string, port?: number) {
    return this.requestAPI('activate_document', port !== undefined ? { file, port } : { file });
  }
  public async getCADInstances(): Promise<{
    success: boolean;
    active_plugin_port: number;
    instances: CADInstanceInfo[];
  }> {
    return this.requestAPI('cad_instances', {}, 10000);
  }
  public async switchCADInstance(options: {
    port?: number;
    pid?: number;
    exePath?: string;
    file?: string;
    focus?: boolean;
  }): Promise<{
    success: boolean;
    instance?: CADInstanceInfo;
    activation?: Record<string, unknown>;
    watchdog?: Record<string, unknown>;
    error?: string;
  }> {
    return this.requestAPI('switch_cad_instance', options, 20000);
  }
  public async getInstalledAutoCADVersions(): Promise<{
    success: boolean;
    platform: string;
    versions: InstalledAutoCADVersion[];
    error?: string;
  }> {
    return this.requestAPI('autocad_versions', {}, 15000);
  }
  public async launchAutoCAD(versionId: string): Promise<{
    success: boolean;
    action: 'launched' | 'focused';
    bridgeConnected?: boolean;
    switchedInstance?: CADInstanceInfo;
    pid?: number;
    version: InstalledAutoCADVersion;
    error?: string;
  }> {
    return this.requestAPI('launch_autocad', { versionId }, 15000);
  }

  // Coordinate Labeler
  public async fetchMLeaderStyles() {
    return this.requestAPI('fetch_mleader_styles', {});
  }
  public async startCoordinateLabeling(config: Record<string, unknown>) {
    return this.requestAPI('start_coordinate_labeling', { config });
  }
  public async updateLabelLive(handles: string[], params: Record<string, unknown>) {
    return this.requestAPI('update_label_live', { handles, params });
  }
  public async getBlockLabelSet(blockName: string, expectedDocument: string) {
    return this.requestAPI('get_block_label_set', { blockName, expectedDocument });
  }
  public async createBlockLabels(config: Record<string, unknown>, expectedDocument: string) {
    return this.requestAPI('create_block_labels', { ...config, expectedDocument }, 120000);
  }
  public async updateBlockLabelsLive(config: Record<string, unknown>, expectedDocument: string) {
    return this.requestAPI(
      'update_block_labels_live',
      { ...config, expectedDocument },
      120000
    );
  }
  public async deleteBlockLabelSet(blockName: string, expectedDocument: string) {
    return this.requestAPI('delete_block_label_set', { blockName, expectedDocument }, 120000);
  }

  // Workspace Project Persistence (.kjlproj on disk, per CAD file)
  public async listWorkspaces() {
    return this.getJSON('workspace_list');
  }
  public async loadWorkspace(query: {
    id?: string;
    cadFileName?: string;
    cadFilePath?: string;
    filePath?: string;
  }) {
    return this.requestAPI('workspace_load', query, 30000);
  }
  public async saveWorkspace(payload: {
    id?: string;
    cadFileName?: string;
    cadFilePath?: string;
    snapshot: Record<string, unknown>;
    targetPath?: string;
  }) {
    return this.requestAPI('workspace_save', payload, 30000);
  }
  public async deleteWorkspace(id: string) {
    return this.requestAPI('workspace_delete', { id }, 15000);
  }
  public async chooseWorkspaceOpen(initialDir?: string) {
    return this.requestAPI('workspace_choose_open', { initialDir }, 300000);
  }
  public async chooseWorkspaceSaveAs(defaultName: string, initialDir?: string) {
    return this.requestAPI('workspace_choose_save_as', { defaultName, initialDir }, 300000);
  }

  // Recherche Avancée & Zoom Entité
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
    return this.requestAPI('search_drawing', payload, 120000);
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
    return this.requestAPI('zoom_entity', payload, 30000);
  }

  // Diagnostic & CAD Logging API
  public async getCADLogs(limit: number = 100) {
    return this.requestAPI('get_cad_logs', { limit });
  }
  public async clearCADLogs() {
    return this.requestAPI('clear_cad_logs', {});
  }
  public async runConnectionTest() {
    return this.requestAPI('run_connection_test', {});
  }
}

export const CADService = new CadBridgeService();
