import { HttpTransportClient } from '../HttpTransportClient';
import type { BrowseFsResponse, LibraryFoldersState } from '../types';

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
    return this.transport.requestAPI('browse_fs', { path, includeFiles });
  }

  public async getLibraryAssets(libraryId?: string) {
    return this.transport.requestAPI('get_library_assets', libraryId ? { libraryId } : {});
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

  public async logInsertion(name: string) {
    return this.transport.requestAPI('log_insertion', { name });
  }

  public async toggleFavorite(id: string) {
    return this.transport.requestAPI('toggle_favorite', { id });
  }

  public async createCollection(name: string) {
    return this.transport.requestAPI('create_collection', { name });
  }

  public async addToCollection(collName: string, assetId: string) {
    return this.transport.requestAPI('add_to_collection', { collName, assetId });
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
    return this.transport.requestAPI('get_local_library_content', { path, recursive });
  }

  public async openFileDefault(filepath: string) {
    return this.transport.requestAPI('open_file_default', { filepath });
  }

  public async insertCADBlock(filepath: string) {
    return this.transport.requestAPI('insert_cad_block', { filepath });
  }

  public async getAllDuplicates(rootPath: string = '', algorithm: string = 'sha256') {
    return this.transport.requestAPI('get_all_duplicates', { rootPath, algorithm });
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
    return this.transport.requestAPI('get_trash_items', {});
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
