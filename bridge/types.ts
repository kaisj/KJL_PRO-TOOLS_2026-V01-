export interface BlockDefinitionInfo {
  name: string;
  displayName?: string;
  type: 'Static' | 'Dynamic';
  count: number;
  isUsed: boolean;
  isXRef: boolean;
  isXrefContent?: boolean;
  xrefName?: string;
  path: string;
}

export interface BlockInsertionPoint {
  x: number;
  y: number;
  z: number;
}

export interface BlockAttributeInfo {
  tag: string;
  text: string;
}

export interface DynamicPropertyInfo {
  name: string;
  value: string | null;
  unitsType?: string;
  description?: string;
  readOnly?: boolean;
  show?: boolean;
  allowedValues?: string[];
}

export interface BlockInstanceInfo {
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
  attributes?: BlockAttributeInfo[];
  dynamicProperties?: DynamicPropertyInfo[];
}

export interface BlockDetailsInfo {
  success: boolean;
  name: string;
  displayName?: string;
  xrefName?: string;
  type: string;
  isXRef: boolean;
  instanceCount: number;
  truncated: boolean;
  instances: BlockInstanceInfo[];
  attributes?: BlockAttributeInfo[];
  properties?: DynamicPropertyInfo[];
  error?: string;
}

export interface BlockHighlightResult {
  success: boolean;
  framed: number;
  matched?: number;
  skipped: number;
  hatchCreated?: number;
  hatchSkipped?: number;
  unmanagedExisting: number;
  fallbackFrames: number;
  truncated?: boolean;
  layer?: string;
  colors?: Record<string, number>;
  errors?: string[];
  error?: string;
}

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

export interface LibraryAsset {
  id: string;
  name: string;
  path: string;
  fullPath?: string;
  relativePath?: string;
  storageKey?: string;
  libraryId?: string;
  libraryName?: string;
  tags: string[];
  attributes: Record<string, string>;
  isFolder?: boolean;
  extension?: string;
  category?: string;
  mainCategory?: string;
  size?: string;
  modified?: string;
  isFavorite?: boolean;
  relativeDir?: string;
  hash?: string;
}

export interface LibraryTrashItem extends LibraryAsset {
  trash_path: string;
  deleted_at: string;
  size: string;
  extension: string;
}

export interface LibraryDuplicateGroup {
  hash: string;
  name: string;
  items: LibraryAsset[];
}

export type CadBridgeCheckStatus = 'pass' | 'warn' | 'fail' | 'info';

export interface CadBridgeDiagnosticCheck {
  id: string;
  label: string;
  status: CadBridgeCheckStatus;
  detail: string;
  hint: string;
}

export interface CadBridgePortProbe {
  port: number;
  url: string;
  reachable: boolean;
  httpStatus: number | null;
  latencyMs: number;
  tokenPresent: boolean;
  tokenDir: string;
  authRejected: boolean;
  error: string | null;
}

export interface CadBridgePluginStatus {
  loaded: boolean;
  cadRunning: boolean;
  cadState: string;
  activeDocument: string;
  documentPath: string;
  activeLayer: string;
  activePid: number;
  activePort: number;
  autocadVersion: string;
  exePath: string;
  isSaving: boolean;
  activeCommands: string[];
  selectionCount: number;
  openDocumentsCount: number;
  watchdogError: string;
  lastHealthCheck: string;
}

export interface CadBridgeBundleInfo {
  folderName: string;
  source: string;
  path: string;
  status: 'primary' | 'conflict' | 'warning' | 'ok';
  reason: string;
  hasPackageXml: boolean;
  appName: string;
  appVersion: string;
  author: string;
  loadOnStartup: boolean;
  seriesRanges: string[];
  modules: string[];
  dlls: string[];
  hasDll: boolean;
  parseError: string | null;
}

export interface CadBridgeScannedDir {
  source: string;
  path: string;
  exists: boolean;
  bundleCount: number;
  error: string | null;
}

export interface CadBridgeBundleScan {
  platformSupported: boolean;
  scannedDirs: CadBridgeScannedDir[];
  bundles: CadBridgeBundleInfo[];
  totalCount: number;
  primaryCount: number;
  conflictCount: number;
  warningCount: number;
  message: string | null;
}

export interface CadBridgeRecommendation {
  severity: 'error' | 'warn' | 'info';
  title: string;
  action: string;
}

export interface CadBridgeDiagnosticsResponse {
  success: boolean;
  timestamp: string;
  platform: string;
  overallStatus: 'healthy' | 'warning' | 'error';
  checks: CadBridgeDiagnosticCheck[];
  portProbe: CadBridgePortProbe;
  activePortProbe: CadBridgePortProbe | null;
  instances: CADInstanceInfo[];
  plugin: CadBridgePluginStatus;
  bundleScan: CadBridgeBundleScan;
  recommendations: CadBridgeRecommendation[];
}

export type HeartbeatCallback = (state: HeartbeatState) => void;

