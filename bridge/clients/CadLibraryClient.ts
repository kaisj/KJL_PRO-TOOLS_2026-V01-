import { HttpTransportClient } from '../HttpTransportClient';
import type { BrowseFsPlace, BrowseFsResponse, LibraryFoldersState } from '../types';

const placeList = (value: unknown): BrowseFsPlace[] =>
  Array.isArray(value)
    ? value
        .filter(
          (item: any) =>
            item &&
            typeof item === 'object' &&
            typeof item.name === 'string' &&
            typeof item.path === 'string'
        )
        .map((item: any) => ({ name: item.name, path: item.path }))
    : [];

const parentOf = (value: string): string => {
  const base = value.replace(/[\\/]+$/, '');
  if (!base) return '';
  const idx = Math.max(base.lastIndexOf('/'), base.lastIndexOf('\\'));
  if (idx < 0) return '';
  if (idx === 0) return base[0] === '/' ? '/' : '';
  const parent = base.slice(0, idx);
  return /^[A-Za-z]:$/.test(parent) ? `${parent}\\` : parent;
};

function normalizeBrowseFsResponse(raw: Record<string, any>, includeFiles: boolean): BrowseFsResponse {
  const data = raw && typeof raw === 'object' ? raw : {};
  const currentPath =
    typeof data.currentPath === 'string'
      ? data.currentPath
      : typeof data.path === 'string'
        ? data.path
        : '';
  const entries = Array.isArray(data.entries) ? data.entries : [];
  const legacyDirectories = entries
    .filter((entry: any) => entry && entry.isDir && typeof entry.path === 'string')
    .map((entry: any) => ({ name: String(entry.name ?? ''), path: String(entry.path) }));
  const legacyFiles = includeFiles
    ? entries
        .filter(
          (entry: any) =>
            entry &&
            !entry.isDir &&
            typeof entry.path === 'string' &&
            /\.(dwg|dxf)$/i.test(entry.name || entry.path)
        )
        .map((entry: any) => ({ name: String(entry.name ?? ''), path: String(entry.path) }))
    : [];

  return {
    success: data.success !== false,
    currentPath,
    parentPath:
      typeof data.parentPath === 'string' ? data.parentPath : parentOf(currentPath),
    quickPlaces: placeList(data.quickPlaces),
    drives: placeList(data.drives),
    directories: Array.isArray(data.directories)
      ? placeList(data.directories)
      : legacyDirectories,
    files: Array.isArray(data.files) ? placeList(data.files) : legacyFiles,
  };
}

const withDotExtension = (value: unknown): string | undefined => {
  if (typeof value !== 'string') return undefined;
  const clean = value.trim().toLowerCase();
  if (!clean) return undefined;
  return clean.startsWith('.') ? clean : `.${clean}`;
};

const relativeDirOf = (relativePath: unknown): string => {
  if (typeof relativePath !== 'string' || !relativePath) return '';
  const normalized = relativePath.replace(/\\/g, '/');
  const idx = normalized.lastIndexOf('/');
  return idx > 0 ? normalized.slice(0, idx) : '';
};

const normalizeAssetRecord = (raw: any): any => {
  if (!raw || typeof raw !== 'object') return raw;
  return {
    ...raw,
    extension: withDotExtension(raw.extension),
    size:
      raw.sizeFormatted !== undefined
        ? raw.sizeFormatted
        : raw.sizeLabel !== undefined
          ? raw.sizeLabel
          : raw.size,
    relativeDir: raw.relativeDir !== undefined ? raw.relativeDir : relativeDirOf(raw.relativePath),
    tags: Array.isArray(raw.tags) ? raw.tags : [],
  };
};

const normalizeAssetList = (value: unknown): any[] =>
  Array.isArray(value) ? value.map(normalizeAssetRecord) : [];

export class CadLibraryClient {
  constructor(private readonly transport: HttpTransportClient) {}

  public async getLibraryFolders(): Promise<LibraryFoldersState> {
    return this.transport.requestAPI('library_folders', {});
  }

  public async addLibraryFolder(
    path: string,
    name?: string,
    activate: boolean = true
  ): Promise<LibraryFoldersState & { addedId?: string; alreadyExists?: boolean }> {
    return this.transport.requestAPI('library_folders/add', { path, name, activate });
  }

  public async activateLibraryFolder(id: string): Promise<LibraryFoldersState> {
    return this.transport.requestAPI('library_folders/activate', { id });
  }

  public async updateLibraryFolder(
    id: string,
    updates: { path?: string; name?: string }
  ): Promise<LibraryFoldersState> {
    return this.transport.requestAPI('library_folders/update', { id, ...updates });
  }

  public async removeLibraryFolder(id: string): Promise<LibraryFoldersState> {
    return this.transport.requestAPI('library_folders/remove', { id });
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
    return this.transport.requestAPI('pick_local_folder', { initialPath, title }, 185000);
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
    return this.transport.requestAPI('pick_cad_file', { initialPath, title }, 185000);
  }

  public async browseFileSystem(
    path: string = '',
    includeFiles: boolean = false
  ): Promise<BrowseFsResponse> {
    const raw = await this.transport.requestAPI<Record<string, any>>('browse_fs', {
      path,
      includeFiles,
    });
    return normalizeBrowseFsResponse(raw, includeFiles);
  }

  public async getLibraryAssets(libraryId?: string) {
    const raw: any = await this.transport.requestAPI(
      'get_library_assets',
      libraryId ? { libraryId } : {}
    );
    if (Array.isArray(raw)) return normalizeAssetList(raw);
    if (!raw || typeof raw !== 'object') return { success: true, assets: [] };
    return { ...raw, assets: normalizeAssetList(raw.assets) };
  }

  public async getFrequentAssets() {
    return this.transport.requestAPI('get_frequent_assets', {});
  }

  public async getContextualSuggestions(id: string) {
    return this.transport.requestAPI('get_contextual_suggestions', { id });
  }

  public async getCollections() {
    return this.transport.requestAPI('get_collections', {});
  }

  public async getInsertionHistory() {
    return this.transport.requestAPI('get_insertion_history', {});
  }

  public async logInsertion(filepath: string, blockName?: string) {
    return this.transport.requestAPI('log_insertion', {
      filepath,
      ...(blockName ? { blockName } : {}),
    });
  }

  public async toggleFavorite(id: string) {
    return this.transport.requestAPI('toggle_favorite', { filepath: id });
  }

  public async createCollection(name: string) {
    return this.transport.requestAPI('create_collection', { name });
  }

  public async addToCollection(collName: string, assetId: string) {
    return this.transport.requestAPI('add_to_collection', { collName, filepaths: [assetId] });
  }

  public async analyzeDuplicates() {
    return this.transport.requestAPI('analyze_duplicates', {});
  }

  public async getAssetGeometry(assetId: string, filePath?: string) {
    return this.transport.requestAPI('get_asset_geometry', { assetId, filePath });
  }

  public async analyzeAllDuplicates(_localItems?: Record<string, unknown>[]) {
    return this.transport.requestAPI('get_all_duplicates', { rootPath: '', algorithm: 'sha256' });
  }

  public async mergeAssets(masterId: string, slaveIds: string[]) {
    return this.transport.requestAPI('merge_assets', { masterId, slaveIds });
  }

  public async runVersionAudit() {
    return this.transport.requestAPI('run_version_audit', {});
  }

  public async updateAsset(name: string) {
    return this.transport.requestAPI('update_asset', { name });
  }

  public async readDocument(filePath: string) {
    return this.transport.requestAPI('read_document', { filePath });
  }

  public async browseLocalFolder(initialPath?: string) {
    return this.transport.requestAPI(
      'browse_local_folder',
      initialPath ? { path: initialPath } : {},
      185000
    );
  }

  public async getLocalLibraryContent(path: string, recursive: boolean = true) {
    const raw: any = await this.transport.requestAPI('get_local_library_content', {
      path,
      recursive,
    });
    if (Array.isArray(raw)) return normalizeAssetList(raw);
    if (!raw || typeof raw !== 'object') return { success: true, content: [] };
    return { ...raw, content: normalizeAssetList(raw.content) };
  }

  public async openFileDefault(filepath: string) {
    return this.transport.requestAPI('open_file_default', { filepath });
  }

  public async insertCADBlock(filepath: string) {
    return this.transport.requestAPI('insert_cad_block', { filepath });
  }

  public async getAllDuplicates(rootPath: string = '', algorithm: string = 'sha256') {
    const raw: any = await this.transport.requestAPI('get_all_duplicates', {
      rootPath,
      algorithm,
    });
    const groups: any[] = Array.isArray(raw)
      ? raw
      : Array.isArray(raw?.duplicates)
        ? raw.duplicates
        : Array.isArray(raw?.groups)
          ? raw.groups
          : [];
    return groups.map((group: any, index: number) => ({
      hash: String(group?.hash || group?.name || `group-${index}`),
      name: group?.name || '',
      items: normalizeAssetList(group?.items),
    }));
  }

  public async batchAddTags(paths: string[], tags: string[]) {
    return this.transport.requestAPI('batch_add_tags', { paths, tags });
  }

  public async batchSetTags(paths: string[], tags: string[]) {
    return this.transport.requestAPI('batch_set_tags', { paths, tags });
  }

  public async moveToTrash(filepaths: string[]) {
    return this.transport.requestAPI('move_to_trash', { filepaths });
  }

  public async getTrashItems() {
    const raw: any = await this.transport.requestAPI('get_trash_items', {});
    const items = Array.isArray(raw) ? raw : Array.isArray(raw?.items) ? raw.items : [];
    return items.map(normalizeAssetRecord);
  }

  public async restoreFromTrash(trashFilenames: string[]) {
    return this.transport.requestAPI('restore_from_trash', { trashFilenames });
  }

  public async emptyTrash() {
    return this.transport.requestAPI('empty_trash', {});
  }

  public async getVirtualCollections() {
    return this.transport.requestAPI('get_virtual_collections', {});
  }

  public async createVirtualCollection(name: string) {
    return this.transport.requestAPI('create_virtual_collection', { name });
  }

  public async addToVirtualCollection(collName: string, filepaths: string[]) {
    return this.transport.requestAPI('add_to_virtual_collection', { collName, filepaths });
  }

  public async removeFromVirtualCollection(collName: string, filepaths: string[]) {
    return this.transport.requestAPI('remove_from_virtual_collection', { collName, filepaths });
  }

  public async deleteVirtualCollection(name: string) {
    return this.transport.requestAPI('delete_virtual_collection', { name });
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
    return this.transport.requestAPI('get_asset_previews', { items, maxPrimitives }, 45000);
  }
}
