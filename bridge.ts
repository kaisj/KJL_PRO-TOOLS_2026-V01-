/**
 * Bridge Service for Eel communication
 */

const delay = (ms: number) => new Promise(res => setTimeout(res, ms));

const eelMock = {
  get_library_assets: () => async () => LIBRARY_MOCK,
  get_frequent_assets: () => async () => [],
  get_contextual_suggestions: (id: string) => async () => [],
  log_insertion: (name: string) => async () => ({ success: true }),
  toggle_favorite: (id: string) => async () => true,
  get_collections: () => async () => ({ "Standard KJL": ["1", "2"] }),
  get_insertion_history: () => async () => [],
  
  // CAD Services
  get_styles: (t: string) => async () => ["Standard", "KJL_STYLE"],
  select_polyline: () => async () => [
    { id: 1, x: 0, y: 0, z: 0, dist: 0 },
    { id: 2, x: 100, y: 0, z: 0, dist: 100 },
    { id: 3, x: 100, y: 100, z: 0, dist: 200 }
  ],
  
  insert_entities_with_handles: (type: string, config: any) => async () => {
    const count = config.coords?.length || 1;
    return { 
      success: true, 
      handles: Array.from({length: count}, (_, i) => `H_${type.toUpperCase()}_${i}`) 
    };
  },
  update_entities_live: (handles: string[], params: any) => async () => ({ success: true }),
  
  check_polyline_modified: () => async () => Math.random() < 0.05,
  check_objects: () => async () => ({ blocks: 0, texts: 0, mleaders: 0, dims: 0 }),
  delete_objects: (t: string) => async () => ({ success: true }),

  get_asset_geometry: (id: string) => async () => {
    const size = 30;
    return {
      points: [
        {x: -size, y: -size, z: -size}, {x: size, y: -size, z: -size},
        {x: size, y: size, z: -size}, {x: -size, y: size, z: -size},
        {x: -size, y: -size, z: size}, {x: size, y: -size, z: size},
        {x: size, y: size, z: size}, {x: -size, y: size, z: size},
      ],
      edges: [
        [0,1], [1,2], [2,3], [3,0],
        [4,5], [5,6], [6,7], [7,4],
        [0,4], [1,5], [2,6], [3,7]
      ],
      states: ["Standard", "Visibility 1", "Visibility 2"]
    };
  },

  // Explorer Methods
  browse_local_folder: () => async () => "C:/Users/KJL/Documents/Projects",
  get_local_library_content: (path: string) => async () => {
    const items = [];
    items.push({ name: "Rendus", isFolder: true, path: path + "/Rendus" });
    items.push({ id: "loc_1", name: "Plan_General.dwg", isFolder: false, extension: ".dwg", category: "CAD", path: path + "/Plan_General.dwg", size: "12MB", modified: "12/05/2026", hash: "geom_hash_a1", attributes: {Type: "CAD"} });
    items.push({ id: "loc_2", name: "Budget_Projet.xlsx", isFolder: false, extension: ".xlsx", category: "Excel", path: path + "/Budget.xlsx", size: "1MB", modified: "11/05/2026", hash: "excel_hash_x", attributes: {Type: "Excel"} });
    items.push({ id: "loc_3", name: "Fiche_Produit.pdf", isFolder: false, extension: ".pdf", category: "PDF", path: path + "/Fiche.pdf", size: "4MB", modified: "10/05/2026", hash: "pdf_hash_y", attributes: {Type: "PDF"} });
    return items;
  },

  analyze_all_duplicates: (local_items: any[]) => async () => {
    return [
      {
        hash: "geom_hash_a1",
        items: [
          { id: "1", name: "BUREAU_120x80", source: "Cloud", path: "MOB/BUREAU_A.dwg" },
          { id: "loc_1", name: "Plan_General.dwg", source: "Local", path: "C:/Projects/Plan_General.dwg" }
        ]
      }
    ];
  },

  run_version_audit: () => async () => {
    return [
      {
        name: "BUREAU_120x80",
        current_version: "1.0",
        library_version: "1.2",
        count: 12,
        id: "1"
      }
    ];
  },

  update_asset: (name: string) => async () => ({ success: true }),

  merge_assets: (masterId: string, slaveIds: string[]) => async () => ({ success: true }),

  scan_blocks: () => async () => [
    { name: 'CHAISE_ERG_01', count: 12, type: 'Static' },
    { name: 'BUREAU_120x80', count: 8, type: 'Dynamic' }
  ],
  export_to_excel: (data: any) => async () => ({ success: true }),
  fetch_layers: () => async () => [
    { name: '0', color: '7', linetype: 'Continuous', lineweight: 'Default', isPlottable: true, isFrozen: false, isLocked: false, visible: true },
    { name: 'KJL_TEXTE', color: '3', linetype: 'Continuous', lineweight: '0.25', isPlottable: true, isFrozen: false, isLocked: false, visible: true }
  ],
  get_linetypes: () => async () => ['Continuous', 'Dashed', 'Hidden', 'Center'],
  apply_layers: (layers: any) => async () => ({ success: true }),
  export_layers_csv: (activeFile: string, layers: any) => async () => ({ success: true, filename: 'layers_export.csv' }),
  import_layers: () => async () => [],
  scan_block_definitions: () => async () => [
    { name: 'CHAISE_ERG_01', type: 'Static', count: 12, isUsed: true, isXRef: false, path: 'Internal' },
    { name: 'BUREAU_120x80', type: 'Dynamic', count: 8, isUsed: true, isXRef: false, path: 'Internal' }
  ],
  purge_unused_blocks: () => async () => ({ success: true, purgedCount: 5 }),
  rename_block: (oldName: string, newName: string) => async () => ({ success: true }),
  export_wblock: (blockName: string, path: string, options: any) => async () => ({ success: true }),
  batch_export_wblocks: (names: string[], path: string, options: any) => async () => ({ success: true }),
  create_collection: (name: string) => async () => ({ success: true, collections: { [name]: [] } }),
  add_to_collection: (collName: string, assetId: string) => async () => ({ success: true }),
  analyze_duplicates: () => async () => [],
  run_deep_purge: () => async () => true,
  fetch_mleader_styles: () => async () => ['Standard', 'Annotative', 'KJL_STYLE'],
  start_coordinate_labeling: (config: any) => async () => ({ success: true, handles: ['H_LABEL_1', 'H_LABEL_2'] }),
  update_label_live: (handles: string[], params: any) => async () => ({ success: true }),
  run_block_count_selection: () => async () => [
    { name: 'BLOCK_A', count: 5, type: 'Static' },
    { name: 'BLOCK_B', count: 3, type: 'Dynamic' }
  ],
  create_cad_table: (data: any, settings: any) => async () => ({ success: true }),
  export_counter_excel: (data: any, settings: any) => async () => ({ success: true, path: 'C:/exports/counts.xlsx' }),
};

const LIBRARY_MOCK = [
  {id: "1", name: "BUREAU_120x80", path: "MOB/BUREAU_A.dwg", version: "1.2", updateAvailable: true, isFavorite: true, tags: ["mobilier"], usage_count: 45, attributes: {}, states: ["Standard", "Ouvert"], hash: "geom_hash_a1"},
  {id: "2", name: "CHAISE_ERG_01", path: "MOB/CHAISE_A.dwg", version: "1.0", updateAvailable: false, isFavorite: false, tags: ["mobilier"], usage_count: 120, attributes: {}, states: ["Standard", "Incliné"], hash: "geom_hash_b2"},
];

const eel = (window as any).eel || eelMock;

export const CADService = {
  // Library & Assets
  async getLibraryAssets() { return await eel.get_library_assets()(); },
  async getFrequentAssets() { return await eel.get_frequent_assets()(); },
  async getContextualSuggestions(id: string) { return await eel.get_contextual_suggestions(id)(); },
  async getCollections() { return await eel.get_collections()(); },
  async getInsertionHistory() { return await eel.get_insertion_history()(); },
  async logInsertion(name: string) { return await eel.log_insertion(name)(); },
  async toggleFavorite(id: string) { return await eel.toggle_favorite(id)(); },
  async createCollection(name: string) { return await eel.create_collection(name)(); },
  async addToCollection(collName: string, assetId: string) { return await eel.add_to_collection(collName, assetId)(); },
  async analyzeDuplicates() { return await eel.analyze_duplicates()(); },
  async getAssetGeometry(assetId: string) { return await eel.get_asset_geometry(assetId)(); },
  async analyzeAllDuplicates(localItems: any[]) { return await eel.analyze_all_duplicates(localItems)(); },
  async mergeAssets(masterId: string, slaveIds: string[]) { return await eel.merge_assets(masterId, slaveIds)(); },
  async runVersionAudit() { return await eel.run_version_audit()(); },
  async updateAsset(name: string) { return await eel.update_asset(name)(); },
  
  // Local Explorer
  async browseLocalFolder() { return await eel.browse_local_folder()(); },
  async getLocalLibraryContent(path: string) { return await eel.get_local_library_content(path)(); },

  // CAD Basic Tools
  async getStyles(type: string) { return await eel.get_styles(type)(); },
  async selectPolyline() { return await eel.select_polyline()(); },
  async checkPolylineModified() { return await eel.check_polyline_modified()(); },
  async checkObjects() { return await eel.check_objects()(); },
  async deleteObjects(type: string) { return await eel.delete_objects(type)(); },

  // Polyline & Live Review Logic
  async insertWithLiveLink(type: 'blocks' | 'texts' | 'mleaders' | 'dims', config: any) {
    return await eel.insert_entities_with_handles(type, config)();
  },
  async updateEntitiesLive(handles: string[], params: any) {
    return await eel.update_entities_live(handles, params)();
  },

  // Block Counting
  async scanBlocks() { return await eel.scan_blocks()(); },
  async exportToExcel(data: any) { return await eel.export_to_excel(data)(); },
  async runBlockCountSelection() { return await eel.run_block_count_selection()(); },
  async createCADTable(data: any, settings: any) { return await eel.create_cad_table(data, settings)(); },
  async exportCounterExcel(data: any, settings: any) { return await eel.export_counter_excel(data, settings)(); },

  // Layer Management
  async fetchLayers() { return await eel.fetch_layers()(); },
  async getLinetypes() { return await eel.get_linetypes()(); },
  async applyLayers(layers: any) { return await eel.apply_layers(layers)(); },
  async exportLayersCSV(activeFile: string, layers: any) { return await eel.export_layers_csv(activeFile, layers)(); },
  async importLayers() { return await eel.import_layers()(); },

  // Block Management
  async scanBlockDefinitions() { return await eel.scan_block_definitions()(); },
  async purgeUnusedBlocks() { return await eel.purge_unused_blocks()(); },
  async renameBlock(oldName: string, newName: string) { return await eel.rename_block(oldName, newName)(); },
  async exportWBlock(blockName: string, path: string, options: any) { return await eel.export_wblock(blockName, path, options)(); },
  async batchExportWBlocks(names: string[], path: string, options: any) { return await eel.batch_export_wblocks(names, path, options)(); },

  // Advanced Tools
  async runDeepPurge() { return await eel.run_deep_purge()(); },

  // Coordinate Labeler
  async fetchMLeaderStyles() { return await eel.fetch_mleader_styles()(); },
  async startCoordinateLabeling(config: any) { return await eel.start_coordinate_labeling(config)(); },
  async updateLabelLive(handles: string[], params: any) { return await eel.update_label_live(handles, params)(); }
};
