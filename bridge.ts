/**
 * Bridge Service for Eel communication
 */

const delay = (ms: number) => new Promise(res => setTimeout(res, ms));

const eelMock = {
  get_library_assets: () => async () => {
    await delay(300);
    return [
      {id: "1", name: "BUREAU_120x80", path: "MOB/BUREAU_A.dwg", version: "1.2", updateAvailable: true, isFavorite: true, tags: ["mobilier", "bureau"], usage_count: 45, attributes: {Fournisseur: "IKEA"}},
      {id: "2", name: "CHAISE_ERG_01", path: "MOB/CHAISE_A.dwg", version: "1.0", updateAvailable: false, isFavorite: false, tags: ["mobilier", "chaise"], usage_count: 120, attributes: {Fournisseur: "Steelcase"}},
      {id: "3", name: "BUREAU_PRO_NEW", path: "MOB/BUREAU_TEMP.dwg", version: "1.1", updateAvailable: false, isFavorite: false, tags: ["mobilier", "bureau"], usage_count: 5, attributes: {Fournisseur: "IKEA"}},
      {id: "4", name: "LAMPE_ARCHI", path: "ELEC/LAMPE_L.dwg", version: "2.1", updateAvailable: true, isFavorite: true, tags: ["elec", "luminaire"], usage_count: 32, attributes: {Puissance: "15W"}},
      {id: "5", name: "MOB_TABLE_REUNION", path: "MOB/TABLE_R.dwg", version: "1.0", updateAvailable: false, isFavorite: false, tags: ["mobilier", "table"], usage_count: 12, attributes: {Fournisseur: "IKEA"}},
    ];
  },
  get_frequent_assets: () => async () => [
    {id: "2", name: "CHAISE_ERG_01", usage_count: 120},
    {id: "1", name: "BUREAU_120x80", usage_count: 45}
  ],
  get_contextual_suggestions: (id: string) => async () => [],
  log_insertion: (name: string) => async () => ({ success: true }),
  toggle_favorite: (id: string) => async () => true,
  get_collections: () => async () => ({ "Standard KJL": ["1", "2", "4"] }),
  create_collection: (name: string) => async () => ({ success: true, collections: { "Standard KJL": ["1", "2", "4"], [name]: [] } }),
  add_to_collection: (coll: string, id: string) => async () => ({ success: true }),
  get_insertion_history: () => async () => [],
  analyze_library_duplicates: () => async () => ["1", "3"],
  merge_assets: (k: string, r: string) => async () => ({ success: true }),
  
  // CAD Services stubs
  scan_block_definitions: () => async () => [],
  purge_unused_blocks: () => async () => ({ success: true, purgedCount: 0 }),
  rename_block: (o: string, n: string) => async () => ({ success: true }),
  export_wblock: (n: string, p: string, c: any) => async () => ({ success: true }),
  batch_export_wblocks: (ns: string[], p: string, c: any) => async () => ({ success: true }),
  fetchMLeaderStyles: () => async () => ["Standard", "Annotative"],
  start_coordinate_labeling: (c: any) => async () => ({ success: true, handles: [] }),
  update_label_live: (h: any, p: any) => async () => ({ success: true }),
  run_block_count_selection: () => async () => [],
  create_cad_table: (d: any, s: any) => async () => ({ success: true }),
  export_counter_excel: (d: any, s: any) => async () => ({ success: true, path: "report.xlsx" }),
  fetchLayers: () => async () => [],
  getLinetypes: () => async () => ["Continuous"],
  apply_layers_to_drawing: (l: any) => async () => ({ success: true }),
  export_layers_csv: (f: string, l: any) => async () => ({ success: true, filename: "layers.csv" }),
  import_layers: () => async () => [],
  run_deep_purge: () => async () => true,
  selectPolyline: () => async () => {
    await delay(1000);
    return [
      { id: 1, x: 0, y: 0, z: 0, dist: 0 },
      { id: 2, x: 100, y: 0, z: 0, dist: 100 },
      { id: 3, x: 100, y: 100, z: 0, dist: 200 },
      { id: 4, x: 0, y: 100, z: 0, dist: 300 }
    ];
  },
  getStyles: (t: string) => async () => ["Standard"],
  insertBlocks: (c: any) => async () => ({ success: true }),
  insertTexts: (c: any) => async () => ({ success: true }),
  insertMLeaders: (c: any) => async () => ({ success: true }),
  insertDimensions: (c: any) => async () => ({ success: true }),
  place_single_block: (c: any) => async () => ({ success: true }),
  insertTable: (c: any) => async () => ({ success: true }),
  check_objects: () => async () => ({ blocks: 0, texts: 0, mleaders: 0, dims: 0 }),
  delete_objects: (t: string) => async () => ({ success: true }),
  check_polyline_modified: (h: string) => async () => Math.random() < 0.05,
};

const eel = (window as any).eel || eelMock;

export const CADService = {
  async getLibraryAssets() { return await eel.get_library_assets()(); },
  async getFrequentAssets() { return await eel.get_frequent_assets()(); },
  async getContextualSuggestions(id: string) { return await eel.get_contextual_suggestions(id)(); },
  async logInsertion(name: string) { return await eel.log_insertion(name)(); },
  async toggleFavorite(id: string) { return await eel.toggle_favorite(id)(); },
  async getCollections() { return await eel.get_collections()(); },
  async createCollection(name: string) { return await eel.create_collection(name)(); },
  async addToCollection(coll: string, id: string) { return await eel.add_to_collection(coll, id)(); },
  async getInsertionHistory() { return await eel.get_insertion_history()(); },
  async analyzeDuplicates() { return await eel.analyze_library_duplicates()(); },
  async mergeAssets(k: string, r: string) { return await eel.merge_assets(k, r)(); },
  
  // CAD Management
  async scanBlockDefinitions() { return await eel.scan_block_definitions()(); },
  async purgeUnusedBlocks() { return await eel.purge_unused_blocks()(); },
  async renameBlock(oldName: string, newName: string) { return await eel.rename_block(oldName, newName)(); },
  async exportWBlock(n: string, p: string, c: any) { return await eel.export_wblock(n, p, c)(); },
  async batchExportWBlocks(ns: string[], p: string, c: any) { return await eel.batch_export_wblocks(ns, p, c)(); },
  async fetchMLeaderStyles() { return await eel.fetchMLeaderStyles()(); },
  async startCoordinateLabeling(c: any) { return await eel.start_coordinate_labeling(c)(); },
  async updateLabelLive(h: any, p: any) { return await eel.update_label_live(h, p)(); },
  async scanBlocks() { return await eel.run_block_count_selection()(); },
  async runBlockCountSelection() { return await eel.run_block_count_selection()(); },
  async createCADTable(d: any, s: any) { return await eel.create_cad_table(d, s)(); },
  async exportToExcel(d: any, s?: any) { return await eel.export_counter_excel(d, s)(); },
  async exportCounterExcel(d: any, s: any) { return await eel.export_counter_excel(d, s)(); },
  async fetchLayers() { return await eel.fetchLayers()(); },
  async getLinetypes() { return await eel.getLinetypes()(); },
  async applyLayers(l: any) { return await eel.apply_layers_to_drawing(l)(); },
  async exportLayersCSV(f: string, l: any) { return await eel.export_layers_csv(f, l)(); },
  async importLayers() { return await eel.import_layers()(); },
  async runDeepPurge() { return await eel.run_deep_purge()(); },
  async selectPolyline() { return await eel.selectPolyline()(); },
  async getStyles(t: string) { return await eel.getStyles(t)(); },
  async insertBlocks(c: any) { return await eel.insertBlocks(c)(); },
  async insertTexts(c: any) { return await eel.insertTexts(c)(); },
  async insertMLeaders(c: any) { return await eel.insertMLeaders(c)(); },
  async insertDimensions(c: any) { return await eel.insertDimensions(c)(); },
  async placeSingleBlock(c: any) { return await eel.place_single_block(c)(); },
  async insertTable(c: any) { return await eel.insertTable(c)(); },
  async checkObjects() { return await eel.check_objects()(); },
  async deleteObjects(t: string) { return await eel.delete_objects(t)(); },
  async checkPolylineModified(hash: string = "") { return await eel.check_polyline_modified(hash)(); },
};