/**
 * Bridge Service Facade for Flask / AutoCAD communication.
 *
 * Composes domain-specific bridge clients (`library`, `geometry`, `blocks`,
 * `layersExcel`, `workspace`) over `HttpTransportClient` while preserving full
 * backward compatibility for all existing `CADService.*` callers and implementing
 * the `ICadGateway` port.
 */
import {
  CADHeartbeat,
  CADHeartbeatClient,
  getDocumentDownloadUrl,
} from './bridge/CadHeartbeatClient';
import { FLASK_HOST, HttpTransportClient } from './bridge/HttpTransportClient';
import { CadBlocksClient } from './bridge/clients/CadBlocksClient';
import { CadGeometryClient } from './bridge/clients/CadGeometryClient';
import { CadLayersExcelClient } from './bridge/clients/CadLayersExcelClient';
import { CadLibraryClient } from './bridge/clients/CadLibraryClient';
import { CadWorkspaceClient } from './bridge/clients/CadWorkspaceClient';
import type { ICadGateway } from './components/tools/workflows/ports/ICadGateway';

export type {
  BrowseFsPlace,
  BrowseFsResponse,
  CadBridgeBundleInfo,
  CadBridgeBundleScan,
  CadBridgeCheckStatus,
  CadBridgeDiagnosticCheck,
  CadBridgeDiagnosticsResponse,
  CadBridgePluginStatus,
  CadBridgePortProbe,
  CadBridgeRecommendation,
  CadBridgeScannedDir,
  CADInstanceInfo,
  ExternalDrawingBlockInfo,
  HeartbeatCallback,
  HeartbeatState,
  InstalledAutoCADVersion,
  LibraryFolderEntry,
  LibraryFoldersState,
  OpenDrawing,
} from './bridge/types';

export {
  CADHeartbeat,
  CADHeartbeatClient,
  CadBlocksClient,
  CadGeometryClient,
  CadLayersExcelClient,
  CadLibraryClient,
  CadWorkspaceClient,
  FLASK_HOST,
  getDocumentDownloadUrl,
  HttpTransportClient,
};

export class CadBridgeService extends HttpTransportClient implements ICadGateway {
  public readonly library: CadLibraryClient;
  public readonly geometry: CadGeometryClient;
  public readonly blocks: CadBlocksClient;
  public readonly layersExcel: CadLayersExcelClient;
  public readonly workspace: CadWorkspaceClient;

  constructor(baseHost: string = FLASK_HOST) {
    super(baseHost);
    this.library = new CadLibraryClient(this);
    this.geometry = new CadGeometryClient(this);
    this.blocks = new CadBlocksClient(this);
    this.layersExcel = new CadLayersExcelClient(this);
    this.workspace = new CadWorkspaceClient(this);
  }

  // Watchdog Query Hook
  public async getWatchdogStatus() {
    return CADHeartbeat.getState();
  }

  // Library & Assets (delegated to CadLibraryClient)
  public getLibraryFolders: CadLibraryClient['getLibraryFolders'] = () =>
    this.library.getLibraryFolders();
  public addLibraryFolder: CadLibraryClient['addLibraryFolder'] = (path, name, activate) =>
    this.library.addLibraryFolder(path, name, activate);
  public activateLibraryFolder: CadLibraryClient['activateLibraryFolder'] = (id) =>
    this.library.activateLibraryFolder(id);
  public updateLibraryFolder: CadLibraryClient['updateLibraryFolder'] = (id, updates) =>
    this.library.updateLibraryFolder(id, updates);
  public removeLibraryFolder: CadLibraryClient['removeLibraryFolder'] = (id) =>
    this.library.removeLibraryFolder(id);
  public pickLocalFolder: CadLibraryClient['pickLocalFolder'] = (initialPath, title) =>
    this.library.pickLocalFolder(initialPath, title);
  public pickCadFile: CadLibraryClient['pickCadFile'] = (initialPath, title) =>
    this.library.pickCadFile(initialPath, title);
  public browseFileSystem: CadLibraryClient['browseFileSystem'] = (path, includeFiles) =>
    this.library.browseFileSystem(path, includeFiles);
  public getLibraryAssets: CadLibraryClient['getLibraryAssets'] = (libraryId) =>
    this.library.getLibraryAssets(libraryId);
  public getFrequentAssets: CadLibraryClient['getFrequentAssets'] = () =>
    this.library.getFrequentAssets();
  public getContextualSuggestions: CadLibraryClient['getContextualSuggestions'] = (id) =>
    this.library.getContextualSuggestions(id);
  public getCollections: CadLibraryClient['getCollections'] = () =>
    this.library.getCollections();
  public getInsertionHistory: CadLibraryClient['getInsertionHistory'] = () =>
    this.library.getInsertionHistory();
  public logInsertion: CadLibraryClient['logInsertion'] = (filepath, blockName) =>
    this.library.logInsertion(filepath, blockName);
  public toggleFavorite: CadLibraryClient['toggleFavorite'] = (id) =>
    this.library.toggleFavorite(id);
  public createCollection: CadLibraryClient['createCollection'] = (name) =>
    this.library.createCollection(name);
  public addToCollection: CadLibraryClient['addToCollection'] = (collName, assetId) =>
    this.library.addToCollection(collName, assetId);
  public analyzeDuplicates: CadLibraryClient['analyzeDuplicates'] = () =>
    this.library.analyzeDuplicates();
  public getAssetGeometry: CadLibraryClient['getAssetGeometry'] = (assetId, filePath) =>
    this.library.getAssetGeometry(assetId, filePath);
  public analyzeAllDuplicates: CadLibraryClient['analyzeAllDuplicates'] = (localItems) =>
    this.library.analyzeAllDuplicates(localItems);
  public mergeAssets: CadLibraryClient['mergeAssets'] = (masterId, slaveIds) =>
    this.library.mergeAssets(masterId, slaveIds);
  public runVersionAudit: CadLibraryClient['runVersionAudit'] = () =>
    this.library.runVersionAudit();
  public updateAsset: CadLibraryClient['updateAsset'] = (name) =>
    this.library.updateAsset(name);
  public readDocument: CadLibraryClient['readDocument'] = (filePath) =>
    this.library.readDocument(filePath);
  public browseLocalFolder: CadLibraryClient['browseLocalFolder'] = (initialPath) =>
    this.library.browseLocalFolder(initialPath);
  public getLocalLibraryContent: CadLibraryClient['getLocalLibraryContent'] = (path, recursive) =>
    this.library.getLocalLibraryContent(path, recursive);
  public openFileDefault: CadLibraryClient['openFileDefault'] = (filepath) =>
    this.library.openFileDefault(filepath);
  public insertCADBlock: CadLibraryClient['insertCADBlock'] = (filepath) =>
    this.library.insertCADBlock(filepath);
  public getAllDuplicates: CadLibraryClient['getAllDuplicates'] = (rootPath, algorithm) =>
    this.library.getAllDuplicates(rootPath, algorithm);
  public batchAddTags: CadLibraryClient['batchAddTags'] = (paths, tags) =>
    this.library.batchAddTags(paths, tags);
  public batchSetTags: CadLibraryClient['batchSetTags'] = (paths, tags) =>
    this.library.batchSetTags(paths, tags);
  public moveToTrash: CadLibraryClient['moveToTrash'] = (filepaths) =>
    this.library.moveToTrash(filepaths);
  public getTrashItems: CadLibraryClient['getTrashItems'] = () =>
    this.library.getTrashItems();
  public restoreFromTrash: CadLibraryClient['restoreFromTrash'] = (trashFilenames) =>
    this.library.restoreFromTrash(trashFilenames);
  public emptyTrash: CadLibraryClient['emptyTrash'] = () =>
    this.library.emptyTrash();
  public getVirtualCollections: CadLibraryClient['getVirtualCollections'] = () =>
    this.library.getVirtualCollections();
  public createVirtualCollection: CadLibraryClient['createVirtualCollection'] = (name) =>
    this.library.createVirtualCollection(name);
  public addToVirtualCollection: CadLibraryClient['addToVirtualCollection'] = (
    collName,
    filepaths
  ) => this.library.addToVirtualCollection(collName, filepaths);
  public removeFromVirtualCollection: CadLibraryClient['removeFromVirtualCollection'] = (
    collName,
    filepaths
  ) => this.library.removeFromVirtualCollection(collName, filepaths);
  public deleteVirtualCollection: CadLibraryClient['deleteVirtualCollection'] = (name) =>
    this.library.deleteVirtualCollection(name);
  public getAssetPreviews: CadLibraryClient['getAssetPreviews'] = (items, maxPrimitives) =>
    this.library.getAssetPreviews(items, maxPrimitives);

  // CAD Geometry, Commands, Cleanup & Search (delegated to CadGeometryClient)
  public getStyles: CadGeometryClient['getStyles'] = (type) =>
    this.geometry.getStyles(type);
  public selectPolyline: CadGeometryClient['selectPolyline'] = () =>
    this.geometry.selectPolyline();
  public checkPolylineModified: CadGeometryClient['checkPolylineModified'] = () =>
    this.geometry.checkPolylineModified();
  public getTrackedPolyline: CadGeometryClient['getTrackedPolyline'] = (handle, lastSignature) =>
    this.geometry.getTrackedPolyline(handle, lastSignature);
  public zoomPolyline: CadGeometryClient['zoomPolyline'] = (handle) =>
    this.geometry.zoomPolyline(handle);
  public reversePolyline: CadGeometryClient['reversePolyline'] = (handle) =>
    this.geometry.reversePolyline(handle);
  public drawPolyline: CadGeometryClient['drawPolyline'] = (payload) =>
    this.geometry.drawPolyline(payload);
  public batchProcessObjects: CadGeometryClient['batchProcessObjects'] = (payload) =>
    this.geometry.batchProcessObjects(payload);
  public selectBatchObjects: CadGeometryClient['selectBatchObjects'] = () =>
    this.geometry.selectBatchObjects();
  public queryBatchObjects: CadGeometryClient['queryBatchObjects'] = (payload) =>
    this.geometry.queryBatchObjects(payload);
  public selectByCriteria: CadGeometryClient['selectByCriteria'] = (payload) =>
    this.geometry.selectByCriteria(payload);
  public highlightSelection: CadGeometryClient['highlightSelection'] = (payload) =>
    this.geometry.highlightSelection(payload);
  public executeCadCommand: CadGeometryClient['executeCadCommand'] = (payload) =>
    this.geometry.executeCadCommand(payload);
  public getRecentCommands: CadGeometryClient['getRecentCommands'] = () =>
    this.geometry.getRecentCommands();
  public batchEditAttributes: CadGeometryClient['batchEditAttributes'] = (payload) =>
    this.geometry.batchEditAttributes(payload);
  public createImplantationTable: CadGeometryClient['createImplantationTable'] = (payload) =>
    this.geometry.createImplantationTable(payload);
  public distributeBlocksOnPolyline: CadGeometryClient['distributeBlocksOnPolyline'] = (
    payload
  ) => this.geometry.distributeBlocksOnPolyline(payload);
  public getLayerTakeoff: CadGeometryClient['getLayerTakeoff'] = (unitScale) =>
    this.geometry.getLayerTakeoff(unitScale);
  public placeTakeoffMLeader: CadGeometryClient['placeTakeoffMLeader'] = (payload) =>
    this.geometry.placeTakeoffMLeader(payload);
  public syncTakeoffMLeaders: CadGeometryClient['syncTakeoffMLeaders'] = (layerName, unitScale) =>
    this.geometry.syncTakeoffMLeaders(layerName, unitScale);
  public deleteTakeoffMLeaders: CadGeometryClient['deleteTakeoffMLeaders'] = (layerName) =>
    this.geometry.deleteTakeoffMLeaders(layerName);
  public checkObjects: CadGeometryClient['checkObjects'] = () =>
    this.geometry.checkObjects();
  public deleteObjects: CadGeometryClient['deleteObjects'] = (type) =>
    this.geometry.deleteObjects(type);
  public insertWithLiveLink: CadGeometryClient['insertWithLiveLink'] = (type, config) =>
    this.geometry.insertWithLiveLink(type, config);
  public updateEntitiesLive: CadGeometryClient['updateEntitiesLive'] = (handles, params) =>
    this.geometry.updateEntitiesLive(handles, params);
  public deleteHandles: CadGeometryClient['deleteHandles'] = (handles) =>
    this.geometry.deleteHandles(handles);
  public transformHandles: CadGeometryClient['transformHandles'] = (payload) =>
    this.geometry.transformHandles(payload);
  public runDeepPurge: CadGeometryClient['runDeepPurge'] = () =>
    this.geometry.runDeepPurge();
  public runDrawingCleanup: CadGeometryClient['runDrawingCleanup'] = (options) =>
    this.geometry.runDrawingCleanup(options);
  public searchDrawing: CadGeometryClient['searchDrawing'] = (payload) =>
    this.geometry.searchDrawing(payload);
  public zoomEntity: CadGeometryClient['zoomEntity'] = (payload) =>
    this.geometry.zoomEntity(payload);
  public getCADLogs: CadGeometryClient['getCADLogs'] = (limit) =>
    this.geometry.getCADLogs(limit);
  public clearCADLogs: CadGeometryClient['clearCADLogs'] = () =>
    this.geometry.clearCADLogs();
  public runConnectionTest: CadGeometryClient['runConnectionTest'] = () =>
    this.geometry.runConnectionTest();
  public getBridgeDiagnostics: CadGeometryClient['getBridgeDiagnostics'] = () =>
    this.geometry.getBridgeDiagnostics();

  // Blocks & Counting (delegated to CadBlocksClient)
  public scanBlocks: CadBlocksClient['scanBlocks'] = (options) =>
    this.blocks.scanBlocks(options);
  public getScanStatus: CadBlocksClient['getScanStatus'] = () =>
    this.blocks.getScanStatus();
  public exportToExcel: CadBlocksClient['exportToExcel'] = (data, filepath) =>
    this.blocks.exportToExcel(data, filepath);
  public exportCounterXlsx: CadBlocksClient['exportCounterXlsx'] = (rows, activeFile) =>
    this.blocks.exportCounterXlsx(rows, activeFile);
  public runBlockCountSelection: CadBlocksClient['runBlockCountSelection'] = () =>
    this.blocks.runBlockCountSelection();
  public colorizeSelectedBlocks: CadBlocksClient['colorizeSelectedBlocks'] = (color) =>
    this.blocks.colorizeSelectedBlocks(color);
  public scanBlockXRay: CadBlocksClient['scanBlockXRay'] = () =>
    this.blocks.scanBlockXRay();
  public getBlockHeatmap: CadBlocksClient['getBlockHeatmap'] = () =>
    this.blocks.getBlockHeatmap();
  public createCADTable: CadBlocksClient['createCADTable'] = (data, settings) =>
    this.blocks.createCADTable(data, settings);
  public exportCounterExcel: CadBlocksClient['exportCounterExcel'] = (data, settings) =>
    this.blocks.exportCounterExcel(data, settings);
  public scanBlockDefinitions: CadBlocksClient['scanBlockDefinitions'] = (options) =>
    this.blocks.scanBlockDefinitions(options);
  public getDefinitionScanStatus: CadBlocksClient['getDefinitionScanStatus'] = () =>
    this.blocks.getDefinitionScanStatus();
  public getBlockInsertionPoints: CadBlocksClient['getBlockInsertionPoints'] = (options) =>
    this.blocks.getBlockInsertionPoints(options);
  public getBlockDetails: CadBlocksClient['getBlockDetails'] = (
    name,
    maxInstances,
    expectedDocument
  ) => this.blocks.getBlockDetails(name, maxInstances, expectedDocument);
  public zoomBlockInstance: CadBlocksClient['zoomBlockInstance'] = (
    name,
    handle,
    expectedDocument,
    xrefOptions
  ) => this.blocks.zoomBlockInstance(name, handle, expectedDocument, xrefOptions);
  public updateBlockInstance: CadBlocksClient['updateBlockInstance'] = (instance) =>
    this.blocks.updateBlockInstance(instance);
  public updateBlockInstances: CadBlocksClient['updateBlockInstances'] = (update) =>
    this.blocks.updateBlockInstances(update);
  public renumberBlockAttributes: CadBlocksClient['renumberBlockAttributes'] = (update) =>
    this.blocks.renumberBlockAttributes(update);
  public pickRenumberPolyline: CadBlocksClient['pickRenumberPolyline'] = () =>
    this.blocks.pickRenumberPolyline();
  public sortInstancesAlongPolyline: CadBlocksClient['sortInstancesAlongPolyline'] = (payload) =>
    this.blocks.sortInstancesAlongPolyline(payload);
  public realignBlockAttributes: CadBlocksClient['realignBlockAttributes'] = (update) =>
    this.blocks.realignBlockAttributes(update);
  public updateDynamicProperties: CadBlocksClient['updateDynamicProperties'] = (payload) =>
    this.blocks.updateDynamicProperties(payload);
  public batchImportBlockInstances: CadBlocksClient['batchImportBlockInstances'] = (payload) =>
    this.blocks.batchImportBlockInstances(payload);
  public colorBlockInstance: CadBlocksClient['colorBlockInstance'] = (
    name,
    handle,
    expectedDocument,
    color
  ) => this.blocks.colorBlockInstance(name, handle, expectedDocument, color);
  public exportBlockInstancesXlsx: CadBlocksClient['exportBlockInstancesXlsx'] = (
    blockName,
    rows,
    savePath,
    activeFile
  ) => this.blocks.exportBlockInstancesXlsx(blockName, rows, savePath, activeFile);
  public highlightBlocks: CadBlocksClient['highlightBlocks'] = (names, options) =>
    this.blocks.highlightBlocks(names, options);
  public clearBlockHighlights: CadBlocksClient['clearBlockHighlights'] = (expectedDocument) =>
    this.blocks.clearBlockHighlights(expectedDocument);
  public previewPurgeBlocks: CadBlocksClient['previewPurgeBlocks'] = () =>
    this.blocks.previewPurgeBlocks();
  public purgeUnusedBlocks: CadBlocksClient['purgeUnusedBlocks'] = (names) =>
    this.blocks.purgeUnusedBlocks(names);
  public renameBlock: CadBlocksClient['renameBlock'] = (oldName, newName) =>
    this.blocks.renameBlock(oldName, newName);
  public batchRenameBlocks: CadBlocksClient['batchRenameBlocks'] = (items, dryRun) =>
    this.blocks.batchRenameBlocks(items, dryRun);
  public inspectExternalDrawing: CadBlocksClient['inspectExternalDrawing'] = (payload) =>
    this.blocks.inspectExternalDrawing(payload);
  public replaceBlocks: CadBlocksClient['replaceBlocks'] = (payload) =>
    this.blocks.replaceBlocks(payload);
  public chooseSavePath: CadBlocksClient['chooseSavePath'] = (defaultName, title) =>
    this.blocks.chooseSavePath(defaultName, title);
  public chooseSavePathCSV: CadBlocksClient['chooseSavePathCSV'] = (defaultName, title) =>
    this.blocks.chooseSavePathCSV(defaultName, title);
  public exportBlocksXlsx: CadBlocksClient['exportBlocksXlsx'] = (rows, savePath, activeFile) =>
    this.blocks.exportBlocksXlsx(rows, savePath, activeFile);
  public exportWBlock: CadBlocksClient['exportWBlock'] = (blockName, path, options) =>
    this.blocks.exportWBlock(blockName, path, options);
  public batchExportWBlocks: CadBlocksClient['batchExportWBlocks'] = (names, path, options) =>
    this.blocks.batchExportWBlocks(names, path, options);
  public getBlockPreviews: CadBlocksClient['getBlockPreviews'] = (names, options) =>
    this.blocks.getBlockPreviews(names, options);

  // Layers & Excel Import/Export (delegated to CadLayersExcelClient)
  public fetchLayers: CadLayersExcelClient['fetchLayers'] = () =>
    this.layersExcel.fetchLayers();
  public getLinetypes: CadLayersExcelClient['getLinetypes'] = () =>
    this.layersExcel.getLinetypes();
  public applyLayers: CadLayersExcelClient['applyLayers'] = (layers) =>
    this.layersExcel.applyLayers(layers);
  public exportLayersCSV: CadLayersExcelClient['exportLayersCSV'] = (activeFile, layers) =>
    this.layersExcel.exportLayersCSV(activeFile, layers);
  public importLayers: CadLayersExcelClient['importLayers'] = () =>
    this.layersExcel.importLayers();
  public createPoints: CadLayersExcelClient['createPoints'] = (coordinates) =>
    this.layersExcel.createPoints(coordinates);
  public insertBlock: CadLayersExcelClient['insertBlock'] = (blockData) =>
    this.layersExcel.insertBlock(blockData);
  public createText: CadLayersExcelClient['createText'] = (textData) =>
    this.layersExcel.createText(textData);
  public importExcelData: CadLayersExcelClient['importExcelData'] = (payload) =>
    this.layersExcel.importExcelData(payload);
  public syncExcelEntities: CadLayersExcelClient['syncExcelEntities'] = (payload) =>
    this.layersExcel.syncExcelEntities(payload);
  public exportExcelData: CadLayersExcelClient['exportExcelData'] = (type, format) =>
    this.layersExcel.exportExcelData(type, format);

  // Instances, Labeling & Workspaces (delegated to CadWorkspaceClient)
  public getDrawingStats: CadWorkspaceClient['getDrawingStats'] = () =>
    this.workspace.getDrawingStats();
  public getOpenDocuments: CadWorkspaceClient['getOpenDocuments'] = () =>
    this.workspace.getOpenDocuments();
  public activateDocument: CadWorkspaceClient['activateDocument'] = (file, port) =>
    this.workspace.activateDocument(file, port);
  public getCADInstances: CadWorkspaceClient['getCADInstances'] = () =>
    this.workspace.getCADInstances();
  public switchCADInstance: CadWorkspaceClient['switchCADInstance'] = (options) =>
    this.workspace.switchCADInstance(options);
  public getInstalledAutoCADVersions: CadWorkspaceClient['getInstalledAutoCADVersions'] = () =>
    this.workspace.getInstalledAutoCADVersions();
  public launchAutoCAD: CadWorkspaceClient['launchAutoCAD'] = (versionId) =>
    this.workspace.launchAutoCAD(versionId);
  public fetchMLeaderStyles: CadWorkspaceClient['fetchMLeaderStyles'] = () =>
    this.workspace.fetchMLeaderStyles();
  public startCoordinateLabeling: CadWorkspaceClient['startCoordinateLabeling'] = (config) =>
    this.workspace.startCoordinateLabeling(config);
  public updateLabelLive: CadWorkspaceClient['updateLabelLive'] = (handles, params) =>
    this.workspace.updateLabelLive(handles, params);
  public getBlockLabelSet: CadWorkspaceClient['getBlockLabelSet'] = (
    blockName,
    expectedDocument
  ) => this.workspace.getBlockLabelSet(blockName, expectedDocument);
  public createBlockLabels: CadWorkspaceClient['createBlockLabels'] = (config, expectedDocument) =>
    this.workspace.createBlockLabels(config, expectedDocument);
  public updateBlockLabelsLive: CadWorkspaceClient['updateBlockLabelsLive'] = (
    config,
    expectedDocument
  ) => this.workspace.updateBlockLabelsLive(config, expectedDocument);
  public deleteBlockLabelSet: CadWorkspaceClient['deleteBlockLabelSet'] = (
    blockName,
    expectedDocument
  ) => this.workspace.deleteBlockLabelSet(blockName, expectedDocument);
  public listWorkspaces: CadWorkspaceClient['listWorkspaces'] = () =>
    this.workspace.listWorkspaces();
  public loadWorkspace: CadWorkspaceClient['loadWorkspace'] = (query) =>
    this.workspace.loadWorkspace(query);
  public saveWorkspace: CadWorkspaceClient['saveWorkspace'] = (payload) =>
    this.workspace.saveWorkspace(payload);
  public deleteWorkspace: CadWorkspaceClient['deleteWorkspace'] = (id) =>
    this.workspace.deleteWorkspace(id);
  public chooseWorkspaceOpen: CadWorkspaceClient['chooseWorkspaceOpen'] = (initialDir) =>
    this.workspace.chooseWorkspaceOpen(initialDir);
  public chooseWorkspaceSaveAs: CadWorkspaceClient['chooseWorkspaceSaveAs'] = (
    defaultName,
    initialDir
  ) => this.workspace.chooseWorkspaceSaveAs(defaultName, initialDir);
  public createWorkflowBackup: CadWorkspaceClient['createWorkflowBackup'] = (payload) =>
    this.workspace.createWorkflowBackup(payload);
  public restoreWorkflowBackup: CadWorkspaceClient['restoreWorkflowBackup'] = (backupId) =>
    this.workspace.restoreWorkflowBackup(backupId);
}

export const CADService = new CadBridgeService();
