export interface XRayNode {
  name: string;
  depth: number;
  entityCount: number;
  entityTypes: Array<{ name: string; count: number }>;
  layers: Array<{ name: string; count: number }>;
  children: XRayNode[];
  cycle: boolean;
  truncated: boolean;
  xref: boolean;
}

export interface XRayResult {
  selectedCount: number;
  nodeCount: number;
  truncated: boolean;
  roots: XRayNode[];
}

export interface HeatmapResult {
  analyzedBlocks: number;
  limitReached: boolean;
  columns: number;
  rows: number;
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
  cells: Array<{ column: number; row: number; count: number }>;
  topBlocks: Array<{ name: string; count: number }>;
}
