
/**
 * Bridge Service for Eel communication
 */

const delay = (ms: number) => new Promise(res => setTimeout(res, ms));

const eelMock = {
  get_library_assets: () => async () => {
    await delay(300);
    return [
      {id: "1", name: "BUREAU_120x80", path: "MOB/BUREAU_A.dwg", hash: "geom_hash_a1", attributes: {Fournisseur: "IKEA", Materiau: "Bois"}},
      {id: "2", name: "CHAISE_ERG_01", path: "MOB/CHAISE_A.dwg", hash: "geom_hash_b2", attributes: {Fournisseur: "Steelcase", Couleur: "Noir"}},
      {id: "3", name: "BUREAU_PRO_NEW", path: "MOB/BUREAU_TEMP.dwg", hash: "geom_hash_a1", attributes: {Fournisseur: "IKEA"}},
      {id: "4", name: "LAMPE_ARCHI", path: "ELEC/LAMPE_L.dwg", hash: "geom_hash_c3", attributes: {Puissance: "15W"}},
      {id: "5", name: "MOB_TABLE_REUNION", path: "MOB/TABLE_R.dwg", hash: "geom_hash_d4", attributes: {Fournisseur: "IKEA"}},
    ];
  },
  get_collections: () => async () => ({
    "Projet Tertiaire X": ["1", "2", "5"],
    "Standard KJL 2026": ["2", "4"]
  }),
  create_collection: (name: string) => async () => ({ [name]: [] }),
  add_to_collection: (coll: string, id: string) => async () => ({}),
  get_insertion_history: () => async () => [
    {id: "h1", assetName: "BUREAU_120x80", user: "Admin", timestamp: "2025-05-20 10:30:12"},
    {id: "h2", assetName: "CHAISE_ERG_01", user: "Expert_User", timestamp: "2025-05-20 11:15:45"},
  ],
  log_insertion: (name: string) => async () => ({}),
  analyze_library_duplicates: () => async () => ["1", "3"],
  
  // Existing CAD stubs
  extract_polyline_coords: () => async () => [{ id: 1, x: 10, y: 20, z: 0, dist: 0 }],
  insert_blocks: (config: any) => () => Promise.resolve({ success: true, count: 5 }),
  run_block_count_selection: () => async () => [{ name: "MOB_Bureau", count: 12, type: "Simple" }],
  get_block_definitions: () => async () => [{ name: "B1", type: "Static", count: 1, isUsed: true, isXRef: false, path: "Internal" }],
  get_layers: () => () => Promise.resolve([{ name: '0', color: '7', linetype: 'Continuous', visible: true }]),
  get_linetypes: () => () => Promise.resolve(['Continuous', 'DASHED']),
  get_mleader_styles: () => () => Promise.resolve(["Standard"]),
  get_dim_styles: () => () => Promise.resolve(["Standard"]),
  start_coordinate_labeling: (c: any) => () => Promise.resolve({ success: true, handles: [] }),
  update_label_live: (h: any, p: any) => () => Promise.resolve({ success: true }),
  create_cad_table: (d: any, s: any) => () => Promise.resolve({ success: true }),
  export_counter_excel: (d: any, s: any) => () => Promise.resolve({ success: true, path: "report.xlsx" }),
  purge_unused_blocks: () => () => Promise.resolve({ success: true, purgedCount: 0 }),
  rename_block_definition: (o: any, n: any) => () => Promise.resolve({ success: true }),
  export_wblock: (n: any, p: any, s: any) => () => Promise.resolve({ success: true }),
  batch_export_wblocks: (ns: any, p: any, s: any) => () => Promise.resolve({ success: true }),
  run_block_pro_audit: () => () => Promise.resolve({ success: true }),
  apply_layers_to_drawing: (l: any) => () => Promise.resolve({ success: true }),
  export_layers_csv: (f: any, l: any) => () => Promise.resolve({ success: true }),
  import_layers: () => () => Promise.resolve([]),
  run_deep_purge: () => () => Promise.resolve(true),
  insert_texts: (c: any) => () => Promise.resolve({ success: true }),
  insert_mleaders: (c: any) => () => Promise.resolve({ success: true }),
  insert_dimensions: (c: any) => () => Promise.resolve({ success: true }),
  place_single_block: (c: any) => () => Promise.resolve({ success: true }),
  insert_table: (c: any) => () => Promise.resolve({ success: true }),
  check_objects: () => () => Promise.resolve({}),
  delete_objects: (t: any) => () => Promise.resolve({ success: true }),
};

const eel = (window as any).eel || eelMock;

export const CADService = {
  async getLibraryAssets() { return await eel.get_library_assets()(); },
  async getCollections() { return await eel.get_collections()(); },
  async createCollection(name: string) { return await eel.create_collection(name)(); },
  async addToCollection(coll: string, id: string) { return await eel.add_to_collection(coll, id)(); },
  async getInsertionHistory() { return await eel.get_insertion_history()(); },
  async logInsertion(name: string) { return await eel.log_insertion(name)(); },
  async analyzeDuplicates() { return await eel.analyze_library_duplicates()(); },
  async selectPolyline() { return await eel.extract_polyline_coords()(); },
  async insertBlocks(config: any) { return await eel.insert_blocks(config)(); },
  async runBlockCountSelection() { return await eel.run_block_count_selection()(); },
  async scanBlocks() { return await eel.run_block_count_selection()(); },
  async scanBlockDefinitions() { return await eel.get_block_definitions()(); },
  async fetchLayers() { return await eel.get_layers()(); },
  async getLinetypes() { return await eel.get_linetypes()(); },
  async fetchMLeaderStyles() { return await eel.get_mleader_styles()(); },
  async getStyles(type: any) { return type === 'dim' ? await eel.get_dim_styles()() : await eel.get_mleader_styles()(); },
  async startCoordinateLabeling(config: any) { return await eel.start_coordinate_labeling(config)(); },
  async updateLabelLive(h: any, p: any) { return await eel.update_label_live(h, p)(); },
  async createCADTable(d: any, s: any) { return await eel.create_cad_table(d, s)(); },
  async exportCounterExcel(d: any, s: any) { return await eel.export_counter_excel(d, s)(); },
  async exportToExcel(d: any) { return await eel.export_counter_excel(JSON.stringify(d), "{}")(); },
  async purgeUnusedBlocks() { return await eel.purge_unused_blocks()(); },
  async renameBlock(o: any, n: any) { return await eel.rename_block_definition(o, n)(); },
  async exportWBlock(n: any, p: any, s: any) { return await eel.export_wblock(n, p, s)(); },
  async batchExportWBlocks(ns: any, p: any, s: any) { return await eel.batch_export_wblocks(ns, p, s)(); },
  async runBlockProAudit() { return await eel.run_block_pro_audit()(); },
  async applyLayers(l: any) { return await eel.apply_layers_to_drawing(l)(); },
  async exportLayersCSV(f: any, l: any) { return await eel.export_layers_csv(f, l)(); },
  async importLayers() { return await eel.import_layers()(); },
  async runDeepPurge() { return await eel.run_deep_purge()(); },
  async insertTexts(c: any) { return await eel.insert_texts(c)(); },
  async insertMLeaders(c: any) { return await eel.insert_mleaders(c)(); },
  async insertDimensions(c: any) { return await eel.insert_dimensions(c)(); },
  async placeSingleBlock(c: any) { return await eel.place_single_block(c)(); },
  async insertTable(c: any) { return await eel.insert_table(c)(); },
  async checkObjects() { return await eel.check_objects()(); },
  async deleteObjects(t: any) { return await eel.delete_objects(t)(); },
};
