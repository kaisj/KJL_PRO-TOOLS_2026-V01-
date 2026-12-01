/**
 * Bridge Service for Flask communication.
 *
 * There is deliberately no browser-side mock/fallback here: every call goes to
 * the local Flask/AutoCAD bridge and failures are surfaced to the caller.
 */

const FLASK_HOST = typeof window !== 'undefined'
  ? (window.location.port === "3000"
      ? "" // Vite dev: relative /api calls are proxied to Flask on port 5000
      : window.location.origin) // Production: same origin as the Flask server
  : "";

function describeNetworkError(err: unknown): string {
  if (err instanceof DOMException && err.name === 'AbortError') {
    return 'délai de réponse dépassé';
  }
  if (err instanceof Error) return err.message;
  return String(err);
}

/**
 * Issues an API request to the real Flask/AutoCAD bridge.
 * Never fabricates a response: a missing backend is an explicit error.
 */
async function requestAPI(
  endpoint: string,
  payload: any = {},
  timeoutMs: number = 120000
): Promise<any> {
  const url = `${FLASK_HOST}/api/${endpoint}`;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: controller.signal
    });
  } catch (err) {
    throw new Error(
      `Serveur AutoCAD local introuvable (${FLASK_HOST || 'origine locale'}) : ${describeNetworkError(err)}`
    );
  } finally {
    clearTimeout(timeoutId);
  }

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
    } catch {
      // Keep the HTTP status even if the body cannot be read.
    }
    throw new Error(`API '${endpoint}' : HTTP ${response.status}${detail ? ` — ${detail}` : ''}`);
  }

  try {
    return await response.json();
  } catch {
    throw new Error(`API '${endpoint}' : réponse JSON invalide`);
  }
}

export interface HeartbeatState {
  connected: boolean;
  status: 'connected' | 'disconnected' | 'reconnecting' | 'error';
  active_document: string;
  document_path: string;
  active_layer: string;
  selection_count: number;
  error: string | null;
  lastSuccess: Date | null;
  retryCount: number;
}

export type HeartbeatCallback = (state: HeartbeatState) => void;

class CADHeartbeatClass {
  private state: HeartbeatState = {
    connected: false,
    status: 'disconnected',
    active_document: '',
    document_path: '',
    active_layer: '',
    selection_count: 0,
    error: null,
    lastSuccess: null,
    retryCount: 0
  };

  private subscribers: Set<HeartbeatCallback> = new Set();
  private intervalId: any = null;
  private isRunning: boolean = false;
  private pollInterval: number = 3000;
  private maxRetries: number = 2;

  public subscribe(cb: HeartbeatCallback): () => void {
    this.subscribers.add(cb);
    cb({ ...this.state });
    return () => {
      this.subscribers.delete(cb);
    };
  }

  private emit() {
    const currentState = { ...this.state };
    this.subscribers.forEach(cb => cb(currentState));
  }

  public async checkOnce(): Promise<HeartbeatState> {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 2000);
      let res: Response;
      try {
        res = await fetch(`${FLASK_HOST}/api/watchdog`, {
          method: "GET",
          signal: controller.signal
        });
      } finally {
        clearTimeout(timeoutId);
      }

      if (!res.ok) throw new Error(`Erreur HTTP ${res.status}`);
      const data = await res.json();

      const connected = data.connected === true;
      const activeDocument = typeof data.active_document === 'string' ? data.active_document.trim() : '';
      const documentPath = typeof data.document_path === 'string' ? data.document_path.trim() : '';
      const backendError = typeof data.error_log === 'string' && data.error_log.trim()
        ? data.error_log.trim()
        : null;

      this.state = {
        connected,
        status: connected ? 'connected' : 'error',
        active_document: connected ? activeDocument : '',
        document_path: connected ? documentPath : '',
        active_layer: connected ? (data.active_layer || '0') : '',
        selection_count: connected && typeof data.selection_count === 'number' ? data.selection_count : 0,
        error: connected ? null : (backendError || 'AutoCAD n’est pas joignable.'),
        lastSuccess: connected ? new Date() : this.state.lastSuccess,
        retryCount: connected ? 0 : this.state.retryCount + 1
      };
    } catch (err: any) {
      this.handleFailure(err);
    }

    this.emit();
    return this.state;
  }

  private handleFailure(err: any) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    this.state = {
      connected: false,
      status: this.state.retryCount + 1 >= this.maxRetries ? 'error' : 'reconnecting',
      active_document: '',
      document_path: '',
      active_layer: '',
      selection_count: 0,
      error: `Serveur AutoCAD indisponible : ${errorMsg}`,
      lastSuccess: this.state.lastSuccess,
      retryCount: this.state.retryCount + 1
    };
  }

  public start(intervalMs: number = 3000) {
    if (this.isRunning) return;
    this.pollInterval = intervalMs;
    this.isRunning = true;

    this.checkOnce();

    this.intervalId = setInterval(() => {
      this.checkOnce();
    }, this.pollInterval);
  }

  public stop() {
    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }
    this.isRunning = false;
  }

  public async forceReconnect(): Promise<HeartbeatState> {
    this.state.retryCount = 0;
    this.state.status = 'reconnecting';
    this.emit();
    return await this.checkOnce();
  }

  public forceDisconnect() {
    this.state = {
      connected: false,
      status: 'disconnected',
      active_document: '',
      document_path: '',
      active_layer: '',
      selection_count: 0,
      error: 'Déconnexion manuelle.',
      lastSuccess: null,
      retryCount: 0
    };
    this.emit();
  }

  public getState(): HeartbeatState {
    return { ...this.state };
  }
}

export const CADHeartbeat = new CADHeartbeatClass();

export function getDocumentDownloadUrl(filePath: string): string {
  return `${FLASK_HOST}/api/download_document?path=${encodeURIComponent(filePath)}`;
}

export const CADService = {
  // Watchdog Query Hook
  async getWatchdogStatus() {
    return CADHeartbeat.getState();
  },

  // Library & Assets
  async getLibraryAssets() {
    return requestAPI("get_library_assets", {});
  },
  async getFrequentAssets() {
    return requestAPI("get_frequent_assets", {});
  },
  async getContextualSuggestions(id: string) {
    return requestAPI("get_contextual_suggestions", { id });
  },
  async getCollections() {
    return requestAPI("get_collections", {});
  },
  async getInsertionHistory() {
    return requestAPI("get_insertion_history", {});
  },
  async logInsertion(name: string) {
    return requestAPI("log_insertion", { name });
  },
  async toggleFavorite(id: string) {
    return requestAPI("toggle_favorite", { id });
  },
  async createCollection(name: string) {
    return requestAPI("create_collection", { name });
  },
  async addToCollection(collName: string, assetId: string) {
    return requestAPI("add_to_collection", { collName, assetId });
  },
  async analyzeDuplicates() {
    return requestAPI("analyze_duplicates", {});
  },
  async getAssetGeometry(assetId: string) {
    return requestAPI("get_asset_geometry", { assetId });
  },
  async analyzeAllDuplicates(_localItems?: any[]) {
    return requestAPI("get_all_duplicates", { rootPath: "", algorithm: "sha256" });
  },
  async mergeAssets(masterId: string, slaveIds: string[]) {
    return requestAPI("merge_assets", { masterId, slaveIds });
  },
  async runVersionAudit() {
    return requestAPI("run_version_audit", {});
  },
  async updateAsset(name: string) {
    return requestAPI("update_asset", { name });
  },
  async readDocument(filePath: string) {
    return requestAPI("read_document", { filePath });
  },

  // Local Explorer
  async browseLocalFolder() {
    return requestAPI("browse_local_folder", {});
  },
  async getLocalLibraryContent(path: string, recursive: boolean = true) {
    return requestAPI("get_local_library_content", { path, recursive });
  },
  async openFileDefault(filepath: string) {
    return requestAPI("open_file_default", { filepath });
  },
  async insertCADBlock(filepath: string) {
    return requestAPI("insert_cad_block", { filepath });
  },

  // Smart Operations
  async getAllDuplicates(rootPath: string = "", algorithm: string = "sha256") {
    return requestAPI("get_all_duplicates", { rootPath, algorithm });
  },
  async batchAddTags(paths: string[], tags: string[]) {
    return requestAPI("batch_add_tags", { paths, tags });
  },
  async batchSetTags(paths: string[], tags: string[]) {
    return requestAPI("batch_set_tags", { paths, tags });
  },
  async moveToTrash(filepaths: string[]) {
    return requestAPI("move_to_trash", { filepaths });
  },
  async getTrashItems() {
    return requestAPI("get_trash_items", {});
  },
  async restoreFromTrash(trashFilenames: string[]) {
    return requestAPI("restore_from_trash", { trashFilenames });
  },
  async emptyTrash() {
    return requestAPI("empty_trash", {});
  },
  async getVirtualCollections() {
    return requestAPI("get_virtual_collections", {});
  },
  async createVirtualCollection(name: string) {
    return requestAPI("create_virtual_collection", { name });
  },
  async addToVirtualCollection(collName: string, filepaths: string[]) {
    return requestAPI("add_to_virtual_collection", { collName, filepaths });
  },
  async removeFromVirtualCollection(collName: string, filepaths: string[]) {
    return requestAPI("remove_from_virtual_collection", { collName, filepaths });
  },
  async deleteVirtualCollection(name: string) {
    return requestAPI("delete_virtual_collection", { name });
  },

  // CAD Basic Tools
  async getStyles(type: string) {
    return requestAPI("get_styles", { type });
  },
  async selectPolyline() {
    return requestAPI("select_polyline", {});
  },
  async checkPolylineModified() {
    return requestAPI("check_polyline_modified", {});
  },
  async checkObjects() {
    return requestAPI("check_objects", {});
  },
  async deleteObjects(type: string) {
    return requestAPI("delete_objects", { type });
  },

  // Polyline & Live Review Logic
  async insertWithLiveLink(type: 'blocks' | 'texts' | 'mleaders' | 'dims', config: any) {
    return requestAPI("insert_entities_with_handles", { type, config });
  },
  async updateEntitiesLive(handles: string[], params: any) {
    return requestAPI("update_entities_live", { handles, params });
  },

  // Block Counting
  async scanBlocks() {
    // A full AutoCAD scan can take several minutes on dense drawings.
    return requestAPI("scan_blocks", {}, 300000);
  },
  async getScanStatus() {
    return requestAPI("scan_status", {}, 5000);
  },
  async exportToExcel(data: any) {
    return requestAPI("export_to_excel", { data });
  },
  async exportCounterXlsx(rows: any[], savePath: string, activeFile?: string) {
    return requestAPI("export_counter_xlsx", { rows, savePath, activeFile }, 120000);
  },
  async runBlockCountSelection() {
    return requestAPI("run_block_count_selection", {});
  },
  async createCADTable(data: any, settings: any) {
    return requestAPI("create_cad_table", { data, settings });
  },
  async exportCounterExcel(data: any, settings: any) {
    return requestAPI("export_counter_excel", { data, settings });
  },

  // Layer Management
  async fetchLayers() {
    return requestAPI("fetch_layers", {});
  },
  async getLinetypes() {
    return requestAPI("get_linetypes", {});
  },
  async applyLayers(layers: any) {
    return requestAPI("apply_layers", { layers });
  },
  async exportLayersCSV(activeFile: string, layers: any) {
    return requestAPI("export_layers_csv", { activeFile, layers });
  },
  async importLayers() {
    return requestAPI("import_layers", {});
  },

  // Block Management
  async scanBlockDefinitions() {
    // 30k+ definitions through COM can take several minutes.
    return requestAPI("scan_block_definitions", {}, 300000);
  },
  async getDefinitionScanStatus() {
    return requestAPI("scan_definitions_status", {}, 5000);
  },
  async getBlockInsertionPoints() {
    return requestAPI("get_block_insertion_points", {});
  },
  async getBlockDetails(name: string, maxInstances = 5000) {
    return requestAPI("get_block_details", { name, maxInstances }, 120000);
  },
  async highlightBlocks(names: string[]) {
    return requestAPI("highlight_blocks", { names }, 300000);
  },
  async clearBlockHighlights() {
    return requestAPI("clear_block_highlights", {}, 30000);
  },
  async previewPurgeBlocks() {
    return requestAPI("preview_purge_blocks", {}, 300000);
  },
  async purgeUnusedBlocks(names?: string[]) {
    return requestAPI("purge_unused_blocks", names ? { names } : {}, 300000);
  },
  async renameBlock(oldName: string, newName: string) {
    return requestAPI("rename_block", { oldName, newName });
  },
  async batchRenameBlocks(items: Array<{ oldName: string; newName: string }>, dryRun = false) {
    return requestAPI("batch_rename_blocks", { items, dryRun }, 300000);
  },
  async chooseSavePath(defaultName: string, title?: string) {
    return requestAPI("choose_save_path", { defaultName, title }, 300000);
  },
  async exportBlocksXlsx(rows: any[], savePath: string, activeFile?: string) {
    return requestAPI("export_blocks_xlsx", { rows, savePath, activeFile }, 120000);
  },
  async exportWBlock(blockName: string, path: string, options: any) {
    return requestAPI("export_wblock", { blockName, path, options });
  },
  async batchExportWBlocks(names: string[], path: string, options: any) {
    return requestAPI("batch_export_wblocks", { names, path, options }, 300000);
  },

  // Advanced Tools
  async runDeepPurge() {
    return requestAPI("run_deep_purge", {});
  },
  async getDrawingStats() {
    return requestAPI("get_drawing_stats", {});
  },
  async getOpenDocuments() {
    return requestAPI("get_open_documents", {});
  },
  async activateDocument(file: string) {
    return requestAPI("activate_document", { file });
  },

  // Coordinate Labeler
  async fetchMLeaderStyles() {
    return requestAPI("fetch_mleader_styles", {});
  },
  async startCoordinateLabeling(config: any) {
    return requestAPI("start_coordinate_labeling", { config });
  },
  async updateLabelLive(handles: string[], params: any) {
    return requestAPI("update_label_live", { handles, params });
  },

  // Diagnostic & CAD Logging API
  async getCADLogs(limit: number = 100) {
    return requestAPI("get_cad_logs", { limit });
  },
  async clearCADLogs() {
    return requestAPI("clear_cad_logs", {});
  },
  async runConnectionTest() {
    return requestAPI("run_connection_test", {});
  }
};
