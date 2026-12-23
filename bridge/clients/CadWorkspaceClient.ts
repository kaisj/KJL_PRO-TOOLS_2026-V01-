import { HttpTransportClient } from '../HttpTransportClient';
import type { CADInstanceInfo, InstalledAutoCADVersion } from '../types';

export class CadWorkspaceClient {
  constructor(private readonly transport: HttpTransportClient) {}

  public async getDrawingStats(): Promise<{
    error?: string;
    drawing?: string;
    entities?: number;
    blocks?: number;
    xrefs?: Array<{ name: string; path: string }>;
  }> {
    return this.transport.requestAPI('get_drawing_stats', {});
  }

  public async getOpenDocuments() {
    return this.transport.requestAPI('get_open_documents', {});
  }

  public async activateDocument(file: string, port?: number) {
    return this.transport.requestAPI('activate_document', port !== undefined ? { file, port } : { file });
  }

  public async getCADInstances(): Promise<{
    success: boolean;
    active_plugin_port: number;
    instances: CADInstanceInfo[];
  }> {
    return this.transport.requestAPI('cad_instances', {}, 10000);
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
    return this.transport.requestAPI('switch_cad_instance', options, 20000);
  }

  public async getInstalledAutoCADVersions(): Promise<{
    success: boolean;
    platform: string;
    versions: InstalledAutoCADVersion[];
    error?: string;
  }> {
    return this.transport.requestAPI('autocad_versions', {}, 15000);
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
    return this.transport.requestAPI('launch_autocad', { versionId }, 15000);
  }

  public async fetchMLeaderStyles() {
    return this.transport.requestAPI('fetch_mleader_styles', {});
  }

  public async startCoordinateLabeling(
    config: Record<string, unknown>
  ): Promise<{ success?: boolean; handles?: string[]; error?: string }> {
    return this.transport.requestAPI('start_coordinate_labeling', { config });
  }

  public async updateLabelLive(handles: string[], params: Record<string, unknown>) {
    return this.transport.requestAPI('update_label_live', { handles, params });
  }

  public async getBlockLabelSet(blockName: string, expectedDocument: string) {
    return this.transport.requestAPI('get_block_label_set', { blockName, expectedDocument });
  }

  public async createBlockLabels(config: Record<string, unknown>, expectedDocument: string) {
    return this.transport.requestAPI('create_block_labels', { ...config, expectedDocument }, 120000);
  }

  public async updateBlockLabelsLive(config: Record<string, unknown>, expectedDocument: string) {
    return this.transport.requestAPI(
      'update_block_labels_live',
      { ...config, expectedDocument },
      120000
    );
  }

  public async deleteBlockLabelSet(blockName: string, expectedDocument: string) {
    return this.transport.requestAPI('delete_block_label_set', { blockName, expectedDocument }, 120000);
  }

  public async listWorkspaces() {
    return this.transport.getJSON('workspace_list');
  }

  public async loadWorkspace(query: {
    id?: string;
    cadFileName?: string;
    cadFilePath?: string;
    filePath?: string;
  }) {
    return this.transport.requestAPI('workspace_load', query, 30000);
  }

  public async saveWorkspace(payload: {
    id?: string;
    cadFileName?: string;
    cadFilePath?: string;
    snapshot: Record<string, unknown>;
    targetPath?: string;
  }) {
    return this.transport.requestAPI('workspace_save', payload, 30000);
  }

  public async deleteWorkspace(id: string) {
    return this.transport.requestAPI('workspace_delete', { id }, 15000);
  }

  public async chooseWorkspaceOpen(initialDir?: string) {
    return this.transport.requestAPI('workspace_choose_open', { initialDir }, 300000);
  }

  public async chooseWorkspaceSaveAs(defaultName: string, initialDir?: string) {
    return this.transport.requestAPI('workspace_choose_save_as', { defaultName, initialDir }, 300000);
  }

  public async createWorkflowBackup(payload: {
    documentPath?: string;
    workflowName?: string;
  }): Promise<{
    success: boolean;
    backup?: {
      id: string;
      originalPath: string;
      originalName: string;
      backupFile?: string;
      workflowName?: string;
      createdAt: string;
      sizeBytes?: number;
    };
    error?: string;
  }> {
    return this.transport.requestAPI('workflow_backup_create', payload, 60000);
  }

  public async restoreWorkflowBackup(backupId: string): Promise<{
    success: boolean;
    backupId?: string;
    restoredPath?: string;
    restoredAt?: string;
    error?: string;
  }> {
    return this.transport.requestAPI('workflow_backup_restore', { backupId }, 60000);
  }
}
