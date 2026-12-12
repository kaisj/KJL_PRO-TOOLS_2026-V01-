
export type ToolType = 'dashboard' | 'polyline' | 'preview' | 'counter' | 'layers' | 'blocks' | 'batch' | 'workflows' | 'excel' | 'colorizer' | 'search' | 'library' | 'advanced' | 'settings';

export interface BlockData {
  id: string;
  name: string;
  count: number;
  type: 'Static' | 'Dynamic' | 'XRef';
  layer: string;
  path?: string;
}

export interface LayerData {
  name: string;
  color: string;
  linetype: string;
  lineweight: string;
  isPlottable: boolean;
  isFrozen: boolean;
  isLocked: boolean;
  description?: string;
  visible?: boolean;
}

export interface LibraryItem {
  id: string;
  name: string;
  path: string;
  ext: string;
  category: string;
  isFavorite: boolean;
}
