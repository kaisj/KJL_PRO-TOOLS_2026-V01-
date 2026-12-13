import { HttpTransportClient } from '../HttpTransportClient';

export class CadLayersExcelClient {
  constructor(private readonly transport: HttpTransportClient) {}

  public async fetchLayers() {
    return this.transport.requestAPI('fetch_layers', {});
  }

  public async getLinetypes() {
    return this.transport.requestAPI('get_linetypes', {});
  }

  public async applyLayers(layers: unknown[]) {
    return this.transport.requestAPI('apply_layers', { layers });
  }

  public async exportLayersCSV(activeFile: string, layers: Record<string, unknown>[]) {
    return this.transport.requestAPI('export_layers_csv', { activeFile, layers });
  }

  public async importLayers() {
    return this.transport.requestAPI('import_layers', {});
  }

  public async createPoints(
    coordinates: Array<{ x: number; y: number; z?: number; layer?: string; color?: string }>
  ) {
    return this.transport.requestAPI(
      'import_excel',
      { file: null, data: JSON.stringify({ coordinates }) },
      120000
    );
  }

  public async insertBlock(blockData: {
    name: string;
    x: number;
    y: number;
    z?: number;
    layer?: string;
    color?: string;
    rotation?: number;
    scale?: number;
  }) {
    return this.transport.requestAPI(
      'import_excel',
      { file: null, data: JSON.stringify({ blocks: [blockData] }) },
      120000
    );
  }

  public async createText(textData: {
    text: string;
    x: number;
    y: number;
    z?: number;
    layer?: string;
    height?: number;
    rotation?: number;
    style?: string;
    alignment?: string;
    color?: string;
  }) {
    return this.transport.requestAPI(
      'import_excel',
      { file: null, data: JSON.stringify({ texts: [textData] }) },
      120000
    );
  }

  public async importExcelData(payload: {
    layers?: Array<{
      name: string;
      color?: string;
      linetype?: string;
      lineweight?: string;
      visible?: boolean;
      isFrozen?: boolean;
      isLocked?: boolean;
      isPlottable?: boolean;
    }>;
    coordinates?: Array<{
      rowId?: string;
      x: number;
      y: number;
      z?: number;
      layer?: string;
      color?: string;
    }>;
    blocks?: Array<{
      rowId?: string;
      name: string;
      x: number;
      y: number;
      z?: number;
      layer?: string;
      color?: string;
      rotation?: number;
      scale?: number;
    }>;
    texts?: Array<{
      rowId?: string;
      text: string;
      x: number;
      y: number;
      z?: number;
      layer?: string;
      height?: number;
      rotation?: number;
      style?: string;
      alignment?: string;
      color?: string;
    }>;
  }) {
    return this.transport.requestAPI('import_excel', { data: payload }, 180000);
  }

  public async syncExcelEntities(payload: {
    layers?: Array<{ name: string; color?: string }>;
    deleteHandles?: string[];
    blocks?: Array<{
      rowId?: string;
      handle?: string;
      name: string;
      x: number;
      y: number;
      z?: number;
      layer?: string;
      color?: string;
      rotation?: number;
      scale?: number;
    }>;
    texts?: Array<{
      rowId?: string;
      handle?: string;
      text: string;
      x: number;
      y: number;
      z?: number;
      layer?: string;
      height?: number;
      rotation?: number;
      style?: string;
      alignment?: string;
      color?: string;
    }>;
    points?: Array<{
      rowId?: string;
      handle?: string;
      x: number;
      y: number;
      z?: number;
      layer?: string;
      color?: string;
    }>;
  }): Promise<{
    success: boolean;
    updatedCount: number;
    createdCount: number;
    deletedCount: number;
    blocks?: Array<{ rowId: string; handle: string; action: string }>;
    texts?: Array<{ rowId: string; handle: string; action: string }>;
    points?: Array<{ rowId: string; handle: string; action: string }>;
    errors?: string[];
  }> {
    return this.transport.requestAPI('sync_excel_entities', payload, 180000);
  }

  public async exportExcelData(
    type: 'all' | 'layers' | 'blocks' | 'coordinates',
    format: 'xlsx' | 'csv'
  ) {
    return this.transport.requestFileAPI('export_excel', { type, format }, 120000);
  }
}
