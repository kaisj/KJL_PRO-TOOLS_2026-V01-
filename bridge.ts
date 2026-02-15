
/**
 * Bridge Service for Eel communication
 */

const delay = (ms: number) => new Promise(res => setTimeout(res, ms));

const eelMock = {
  extract_polyline_coords: () => async () => {
    await delay(500);
    return [
      { id: 1, x: 145.23, y: 890.12, z: 0.0, dist: 0.0 },
      { id: 2, x: 160.45, y: 905.34, z: 0.0, dist: 21.52 },
      { id: 3, x: 180.89, y: 910.11, z: 0.0, dist: 42.10 }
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
    await delay(800);
    return [
      { name: 'MOB_Bureau', count: 12, type: 'Static' },
      { name: 'EQUIP_PC', count: 45, type: 'Dynamic' }
    ];
  },
  // Block Manager Mock
  get_block_definitions: () => async () => {
    await delay(600);
    return [
        { name: "MOB_Table_Reunion", type: "Static", count: 4, isUsed: true, isXRef: false, path: "Internal" },
        { name: "EQUIP_Clim_Ext", type: "Dynamic", count: 2, isUsed: true, isXRef: false, path: "Internal" },
        { name: "ARCHI_Logo_Client", type: "Static", count: 1, isUsed: true, isXRef: true, path: "C:/Projects/Ref/Logos.dwg" },
        { name: "MOB_Fauteuil_V01", type: "Static", count: 12, isUsed: true, isXRef: false, path: "Internal" },
        { name: "ELEC_Prise_Double", type: "Dynamic", count: 24, isUsed: true, isXRef: false, path: "Internal" },
        { name: "EQUIP_PC_Portable", type: "Static", count: 0, isUsed: false, isXRef: false, path: "Internal" },
        { name: "KJL_Title_Block", type: "Static", count: 1, isUsed: true, isXRef: false, path: "Internal" },
        { name: "FEN_Alu_Coulissante", type: "Dynamic", count: 8, isUsed: true, isXRef: false, path: "Internal" },
    ];
  },
  rename_block_definition: (oldName: string, newName: string) => () => Promise.resolve({ success: true }),
  purge_unused_blocks: () => () => Promise.resolve({ success: true, purgedCount: 2 }),
  export_wblock: (name: string, path: string, settings: any) => () => Promise.resolve({ success: true }),
  batch_export_wblocks: (names: string[], path: string, settings: any) => () => Promise.resolve({ success: true, exportedCount: names.length }),
  run_block_pro_audit: () => async () => { await delay(1500); return { success: true, optimizedCount: 5 }; },
  
  export_to_excel: (data: string) => () => Promise.resolve({ success: true }),
  purge_drawing: () => () => Promise.resolve(true),
  get_layers: () => () => Promise.resolve([
    { name: '0', color: '7', linetype: 'Continuous', lineweight: 'Default', visible: true, isFrozen: false, isLocked: false, isPlottable: true },
    { name: 'CLOISON', color: '1', linetype: 'Continuous', lineweight: '0.35', visible: true, isFrozen: false, isLocked: false, isPlottable: true },
    { name: 'KJL_ANNOTATIONS', color: '3', linetype: 'Continuous', lineweight: 'Default', visible: true, isFrozen: false, isLocked: false, isPlottable: true }
  ]),
  apply_layers_to_drawing: (layersJson: string) => () => Promise.resolve({ success: true }),
  export_layers_csv: (activeFile: string, layersJson: string) => () => Promise.resolve({ success: true, filename: 'export.csv' }),
  import_layers_from_file: () => () => Promise.resolve([{ name: 'IMPORTED', color: '4', linetype: 'Continuous' }]),
  get_linetypes: () => () => Promise.resolve(['Continuous', 'DASHED', 'HIDDEN', 'CENTER', 'PHANTOM', 'DOT'])
};

const eel = (window as any).eel || eelMock;

export const CADService = {
  async selectPolyline(): Promise<any> {
    try {
      return await eel.extract_polyline_coords()();
    } catch (err) {
      console.error("CAD Error:", err);
      return { error: String(err) };
    }
  },

  async insertBlocks(config: any) { return await eel.insert_blocks(config)(); },
  async insertTexts(config: any) { return await eel.insert_texts(config)(); },
  async insertMLeaders(config: any) { return await eel.insert_mleaders(config)(); },
  async insertDimensions(config: any) { return await eel.insert_dimensions(config)(); },
  async insertTable(coords: any[]) { return await eel.insert_table(coords)(); },
  async placeSingleBlock(config: any) { return await eel.place_single_block(config)(); },
  async checkObjects() { return await eel.check_objects()(); },
  async deleteObjects(type: string) { return await eel.delete_objects(type)(); },
  async getStyles(type: string) { return await eel.get_styles(type)(); },

  // Block Manager Service
  async scanBlockDefinitions(): Promise<any[]> {
    try {
      return await eel.get_block_definitions()();
    } catch (err) {
      console.error("Block Scan Error:", err);
      return [];
    }
  },

  async renameBlock(oldName: string, newName: string) {
    return await eel.rename_block_definition(oldName, newName)();
  },

  async purgeUnusedBlocks() {
    return await eel.purge_unused_blocks()();
  },

  async exportWBlock(name: string, path: string, settings: any) {
    return await eel.export_wblock(name, path, settings)();
  },

  async batchExportWBlocks(names: string[], path: string, settings: any) {
    return await eel.batch_export_wblocks(names, path, settings)();
  },

  async runBlockProAudit() {
    return await eel.run_block_pro_audit()();
  },

  async scanBlocks(): Promise<any[]> {
    try {
      return await eel.count_blocks()();
    } catch (err) {
      console.error("Scan Error:", err);
      return [];
    }
  },

  async exportToExcel(data: any[]): Promise<any> {
    try {
      return await eel.export_to_excel(JSON.stringify(data))();
    } catch (err) {
      console.error("Export Error:", err);
      return { success: false, error: String(err) };
    }
  },

  async runDeepPurge(): Promise<boolean> {
    try {
      return await eel.purge_drawing()();
    } catch (err) {
      console.error("Purge Error:", err);
      return false;
    }
  },

  async fetchLayers(): Promise<any[]> {
    try {
      return await eel.get_layers()();
    } catch (err) {
      console.error("Layer Fetch Error:", err);
      return [];
    }
  },

  async applyLayers(layers: any[]): Promise<any> {
    try {
      return await eel.apply_layers_to_drawing(JSON.stringify(layers))();
    } catch (err) {
      console.error("Apply Error:", err);
      return { success: false };
    }
  },

  async exportLayersCSV(activeFile: string, layers: any[]): Promise<any> {
    try {
      return await eel.export_layers_csv(activeFile, JSON.stringify(layers))();
    } catch (err) {
      console.error("Export CSV Error:", err);
      return { success: false };
    }
  },

  async importLayers(): Promise<any[]> {
    try {
      return await eel.import_layers_from_file()();
    } catch (err) {
      console.error("Import Error:", err);
      return [];
    }
  },

  async getLinetypes(): Promise<string[]> {
    try {
      return await eel.get_linetypes()();
    } catch (err) {
      console.error("Linetype Fetch Error:", err);
      return ["Continuous"];
    }
  }
};
