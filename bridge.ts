
/**
 * Bridge Service for Eel communication
 */

const delay = (ms: number) => new Promise(res => setTimeout(res, ms));

const eelMock = {
  extract_polyline_coords: () => async () => {
    await delay(300);
    return [{ id: 1, x: 10, y: 20, z: 0, dist: 0 }];
  },
  insert_blocks: (config: any) => () => Promise.resolve({ success: true, count: 5 }),
  // Added missing mock methods
  insert_texts: (config: any) => () => Promise.resolve({ success: true }),
  insert_mleaders: (config: any) => () => Promise.resolve({ success: true }),
  insert_dimensions: (config: any) => () => Promise.resolve({ success: true }),
  place_single_block: (config: any) => () => Promise.resolve({ success: true }),
  insert_table: (coords: any[]) => () => Promise.resolve({ success: true }),
  check_objects: () => () => Promise.resolve({ blocks: 5, texts: 2, mleaders: 1, dims: 0 }),
  delete_objects: (type: string) => () => Promise.resolve({ success: true }),
  run_deep_purge: () => async () => { await delay(500); return true; },
  
  // Block Manager
  get_block_definitions: () => async () => {
    await delay(400);
    return [{ name: "B1", type: "Static", count: 1, isUsed: true, isXRef: false, path: "Internal" }];
  },
  rename_block_definition: (o: string, n: string) => () => Promise.resolve({ success: true }),
  purge_unused_blocks: () => () => Promise.resolve({ success: true, purgedCount: 1 }),
  export_wblock: (n: string, p: string, s: any) => () => Promise.resolve({ success: true }),
  batch_export_wblocks: (ns: string[], p: string, s: any) => () => Promise.resolve({ success: true, exportedCount: ns.length }),
  run_block_pro_audit: () => async () => { await delay(500); return { success: true, optimizedCount: 2 }; },
  
  // XY-XYZ
  start_coordinate_labeling: (c: any) => () => Promise.resolve({ success: true, handles: ["H1"] }),
  update_label_live: (h: string[], p: any) => () => Promise.resolve({ success: true }),
  get_mleader_styles: () => () => Promise.resolve(["Standard", "KJL_Anno"]),
  get_dim_styles: () => () => Promise.resolve(["Standard", "ISO-25"]),

  // Block Counter PRO
  run_block_count_selection: () => async () => {
    await delay(1000);
    return [
      { name: "MOB_Bureau", count: 12, type: "Simple" },
      { name: "EQUIP_PC", count: 45, type: "Dynamique" }
    ];
  },
  create_cad_table: (data: string, settings: string) => () => Promise.resolve({ success: true }),
  export_counter_excel: (data: string, settings: string) => () => Promise.resolve({ success: true, path: "report.xlsx" }),

  get_layers: () => () => Promise.resolve([{ name: '0', color: '7', linetype: 'Continuous', visible: true }]),
  apply_layers_to_drawing: (l: string) => () => Promise.resolve({ success: true }),
  get_linetypes: () => () => Promise.resolve(['Continuous', 'DASHED']),
  export_layers_csv: (f: string, l: string) => () => Promise.resolve({ success: true, filename: 'layers.csv' }),
  import_layers: () => () => Promise.resolve([{ name: 'Imported_Layer', color: '1', linetype: 'Continuous', visible: true }])
};

const eel = (window as any).eel || eelMock;

export const CADService = {
  async selectPolyline() { return await eel.extract_polyline_coords()(); },
  async insertBlocks(config: any) { return await eel.insert_blocks(config)(); },
  // Added missing service methods for PolylineTools
  async insertTexts(config: any) { return await eel.insert_texts(config)(); },
  async insertMLeaders(config: any) { return await eel.insert_mleaders(config)(); },
  async insertDimensions(config: any) { return await eel.insert_dimensions(config)(); },
  async placeSingleBlock(config: any) { return await eel.place_single_block(config)(); },
  async insertTable(coords: any[]) { return await eel.insert_table(coords)(); },
  async checkObjects() { return await eel.check_objects()(); },
  async deleteObjects(type: string) { return await eel.delete_objects(type)(); },
  async getStyles(type: 'dim' | 'mleader') { 
    if (type === 'dim') return await eel.get_dim_styles()();
    return await eel.get_mleader_styles()();
  },

  // Block Manager
  async scanBlockDefinitions() { return await eel.get_block_definitions()(); },
  async renameBlock(oldName: string, newName: string) { return await eel.rename_block_definition(oldName, newName)(); },
  async purgeUnusedBlocks() { return await eel.purge_unused_blocks()(); },
  async exportWBlock(name: string, path: string, settings: any) { return await eel.export_wblock(name, path, settings)(); },
  async batchExportWBlocks(names: string[], path: string, settings: any) { return await eel.batch_export_wblocks(names, path, settings)(); },
  async runBlockProAudit() { return await eel.run_block_pro_audit()(); },

  // XY-XYZ
  async startCoordinateLabeling(config: any) { return await eel.start_coordinate_labeling(config)(); },
  async updateLabelLive(handles: string[], params: any) { return await eel.update_label_live(handles, params)(); },
  async fetchMLeaderStyles() { return await eel.get_mleader_styles()(); },

  // Block Counter PRO
  async runBlockCountSelection() { return await eel.run_block_count_selection()(); },
  // Added for BlockCounter.tsx which calls scanBlocks instead of runBlockCountSelection
  async scanBlocks() { return await eel.run_block_count_selection()(); },
  async createCADTable(data: any[], settings: any) { 
    return await eel.create_cad_table(JSON.stringify(data), JSON.stringify(settings))(); 
  },
  async exportCounterExcel(data: any[], settings: any) {
    return await eel.export_counter_excel(JSON.stringify(data), JSON.stringify(settings))();
  },
  // Added for BlockCounter.tsx which calls exportToExcel with single arg
  async exportToExcel(data: any[]) {
    return await eel.export_counter_excel(JSON.stringify(data), JSON.stringify({}))();
  },

  async fetchLayers() { return await eel.get_layers()(); },
  async applyLayers(layers: any[]) { return await eel.apply_layers_to_drawing(JSON.stringify(layers))(); },
  async getLinetypes() { return await eel.get_linetypes()(); },
  // Added missing layer methods
  async exportLayersCSV(activeFile: string, layers: any[]) { 
    return await eel.export_layers_csv(activeFile, JSON.stringify(layers))(); 
  },
  async importLayers() { return await eel.import_layers()(); },

  // Advanced Tools
  async runDeepPurge() { return await eel.run_deep_purge()(); }
};
