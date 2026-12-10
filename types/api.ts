/**
 * Types TypeScript pour les payloads et réponses de l'API KJL Pro Tools.
 * Ces interfaces remplacent les types `any` pour améliorer la sécurité de type.
 */

// ============================================================================
// Types génériques pour les réponses API
// ============================================================================

export interface ApiError {
  success: false;
  error: string;
}

export interface ApiSuccess<T = unknown> {
  success: true;
  data?: T;
}

export interface ApiResponse<T = unknown> {
  success: boolean;
  error?: string;
  message?: string;
  data?: T;
}

// ============================================================================
// Types pour les logs
// ============================================================================

export interface LogEntry {
  id: string;
  timestamp: string;
  level: 'info' | 'warn' | 'error' | 'debug' | 'success';
  layer: string;
  message: string;
  metadata?: Record<string, unknown>;
}

// ============================================================================
// Types pour AutoCAD / Bridge
// ============================================================================

export interface CADState {
  connected: boolean;
  cad_state: 'ready' | 'busy' | 'offline' | 'error';
  active_document: string;
  document_path: string;
  active_layer: string;
  selection_count: number;
  is_saving: boolean;
  active_commands: string[];
  open_documents: string[];
  plugin_loaded: boolean;
  bridge_mode: string;
  last_healthy_heartbeat: string;
  error_log?: string;
}

export interface OpenDrawing {
  name: string;
  path: string;
  isActive: boolean;
  isModified: boolean;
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
  active_commands: string[];
  open_documents: string[];
  is_selected: boolean;
}

export interface InstalledAutoCADVersion {
  id: string;
  name: string;
  version: string;
  installDir: string;
  exePath: string;
  isInstalled: boolean;
  isRunning: boolean;
}

// ============================================================================
// Types pour les bibliothèques et assets
// ============================================================================

export interface LibraryConfig {
  id: string;
  name: string;
  path: string;
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface LibraryFolder {
  id: string;
  name: string;
  path: string;
  exists: boolean;
  isActive: boolean;
}

export interface LibraryAsset {
  id: string;
  name: string;
  path: string;
  relativePath: string;
  fullPath: string;
  extension: string;
  size: number;
  modified: string;
  category: string;
  mainCategory: string;
  isFavorite: boolean;
  tags: string[];
  hash?: string;
}

// ============================================================================
// Types pour les blocs CAD
// ============================================================================

export interface CADBlock {
  name: string;
  type: 'Block' | 'Dynamic' | 'XRef' | 'Anonymous';
  count: number;
  isUsed: boolean;
  isXRef: boolean;
  path?: string;
  layer?: string;
}

export interface BlockInstance {
  handle: string;
  name: string;
  insertionPoint: { x: number; y: number; z: number };
  rotation: number;
  scale: { x: number; y: number; z: number };
  layer: string;
  attributes?: Record<string, string>;
  dynamicProperties?: Record<string, unknown>;
}

// ============================================================================
// Types pour les calques
// ============================================================================

export interface CADLayer {
  name: string;
  color: number;
  linetype: string;
  lineweight: number;
  isOff: boolean;
  isFrozen: boolean;
  isLocked: boolean;
}

// ============================================================================
// Types pour les polylignes
// ============================================================================

export interface PolylinePoint {
  x: number;
  y: number;
  z: number;
}

export interface Polyline {
  handle: string;
  vertices: PolylinePoint[];
  isClosed: boolean;
  layer: string;
  length: number;
  area?: number;
}

// ============================================================================
// Types pour les exports
// ============================================================================

export interface ExportRequest {
  data: unknown[];
  savePath?: string;
  settings?: Record<string, unknown>;
}

export interface ExportResponse {
  success: boolean;
  path?: string;
  rows?: number;
  error?: string;
}

// ============================================================================
// Types pour les erreurs de bridge
// ============================================================================

export interface BridgeError {
  success: false;
  error: string;
  status_code?: number;
}

// ============================================================================
// Types pour le workspace
// ============================================================================

export interface WorkspaceState {
  activeTool: string;
  isConnected: boolean;
  activeFile: string;
  documentPath: string;
  availableDrawings: OpenDrawing[];
  cadInstances: CADInstanceInfo[];
  activePluginPort: number;
  showLogs: boolean;
  showQuickSettings: boolean;
  logs: LogEntry[];
  theme: 'light' | 'dark';
}
