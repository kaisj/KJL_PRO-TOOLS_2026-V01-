
/**
 * Bridge Service for Eel communication
 */

const delay = (ms: number) => new Promise(res => setTimeout(res, ms));

const eelMock = {
  extract_polyline_coords: () => async () => {
    await delay(300);
    return [
      { id: 1, x: 145.23, y: 890.12, z: 0.0, dist: 0.0 },
      { id: 2, x: 160.45, y: 905.34, z: 0.0, dist: 21.52 }
    ];
  },
  insert_blocks: (config: any) => () => Promise.resolve({ success: true, count: 5 }),
  insert_texts: (config: any) => () => Promise.resolve({ success: true, count: 5 }),
  insert_mleaders: (config: any) => () => Promise.resolve({ success: true, count: 5 }),
  insert_dimensions: (config: any) => () => Promise.resolve({ success: true, count: 4 }),
  insert_table: (coords: any[]) => () => Promise.resolve(true),
  place_single_block: (config: any) => () => Promise.resolve(true),
  check_objects: () => () => Promise.resolve({ blocks: 5, texts: 5, mleaders: 5, dims: 4 }),
  delete_objects: (type: string) => () => Promise.resolve(true),
  get_styles: (type: string) => () => Promise.resolve(
    type === 'dim' ? ['Standard', 'ISO-25', 'Annotative'] : ['Standard', 'Annotative']
  ),
  count_blocks: () => async () => {
    await delay(500);
    return [{ name: 'MOB_Bureau', count: 12, type: 'Static' }];
  },
  get_block_definitions: () => async () => {
    await delay(400);
    return [
        { name: "MOB_Table_Reunion", type: "Static", count: 4, isUsed: true, isXRef: false, path: "Internal" },
        { name: "EQUIP_Clim_Ext", type: "Dynamic", count: 2, isUsed: true, isXRef: false, path: "Internal" },
        { name: "ARCHI_Logo_Client", type: "Static", count: 1, isUsed: true, isXRef: true, path: "C:/Projects/Ref/Logos.dwg" },
    ];
  },
  rename_block_definition: (oldName: string, newName: string) => () => Promise.resolve({ success: true }),
  purge_unused_blocks: () => () => Promise.resolve({ success: true, purgedCount: 2 }),
  export_wblock: (name: string, path: string, settings: any) => () => Promise.resolve({ success: true }),
  batch_export_wblocks: (names: string[], path: string, settings: any) => () => Promise.resolve({ success: true, exportedCount: names.length }),
  run_block_pro_audit: () => async () => { await delay(1000); return { success: true, optimizedCount: 5 }; },
  
  // XY-XYZ Mock Functions
  start_coordinate_labeling: (config: any) => () => Promise.resolve({ success: true, handles: ["H1", "H2", "H3"] }),
  update_label_live: (handles: string[], params: any) => () => Promise.resolve({ success: true }),
  get_mleader_styles: () => () => Promise.resolve(["Standard", "KJL_Anno", "Annotative"]),

  export_to_excel: (data: string) => () => Promise.resolve({ success: true }),
  purge_drawing: () => () => Promise.resolve(true),
  get_layers: () => () => Promise.resolve([{ name: '0', color: '7', linetype: 'Continuous', visible: true }]),
  apply_layers_to_drawing: (layersJson: string) => () => Promise.resolve({ success: true }),
  export_layers_csv: (activeFile: string, layersJson: string) => () => Promise.resolve({ success: true, filename: 'export.csv' }),
  import_layers_from_file: () => () => Promise.resolve([{ name: 'IMPORTED', color: '4' }]),
  get_linetypes: () => () => Promise.resolve(['Continuous', 'DASHED', 'HIDDEN'])
};

const eel = (window as any).eel || eelMock;

export const CADService = {
  async selectPolyline() { return await eel.extract_polyline_coords()(); },
  async insertBlocks(config: any) { return await eel.insert_blocks(config)(); },
  async insertTexts(config: any) { return await eel.insert_texts(config)(); },
  async insertMLeaders(config: any) { return await eel.insert_mleaders(config)(); },
  async insertDimensions(config: any) { return await eel.insert_dimensions(config)(); },
  async insertTable(coords: any[]) { return await eel.insert_table(coords)(); },
  async placeSingleBlock(config: any) { return await eel.place_single_block(config)(); },
  async checkObjects() { return await eel.check_objects()(); },
  async deleteObjects(type: string) { return await eel.delete_objects(type)(); },
  async getStyles(type: string) { return await eel.get_styles(type)(); },

  // Block Manager
  async scanBlockDefinitions() { return await eel.get_block_definitions()(); },
  async renameBlock(oldName: string, newName: string) { return await eel.rename_block_definition(oldName, newName)(); },
  async purgeUnusedBlocks() { return await eel.purge_unused_blocks()(); },
  async exportWBlock(name: string, path: string, settings: any) { return await eel.export_wblock(name, path, settings)(); },
  async batchExportWBlocks(names: string[], path: string, settings: any) { return await eel.batch_export_wblocks(names, path, settings)(); },
  async runBlockProAudit() { return await eel.run_block_pro_audit()(); },
  async scanBlocks() { return await eel.count_blocks()(); },

  // XY-XYZ (PRO)
  async startCoordinateLabeling(config: any) { return await eel.start_coordinate_labeling(config)(); },
  async updateLabelLive(handles: string[], params: any) { return await eel.update_label_live(handles, params)(); },
  async fetchMLeaderStyles() { return await eel.get_mleader_styles()(); },

  async exportToExcel(data: any[]) { return await eel.export_to_excel(JSON.stringify(data))(); },
  async runDeepPurge() { return await eel.purge_drawing()(); },
  async fetchLayers() { return await eel.get_layers()(); },
  async applyLayers(layers: any[]) { return await eel.apply_layers_to_drawing(JSON.stringify(layers))(); },
  async exportLayersCSV(activeFile: string, layers: any[]) { return await eel.export_layers_csv(activeFile, JSON.stringify(layers))(); },
  async importLayers() { return await eel.import_layers_from_file()(); },
  async getLinetypes() { return await eel.get_linetypes()(); }
};
