export interface AssetGeometry {
  points: Array<{ x: number; y: number; z: number }>;
  edges: number[][];
  states: string[];
}

/** Normalize bridge payloads before the visualizer renders arrays from a CAD response. */
export const normalizeAssetGeometry = (value: unknown): AssetGeometry | null => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const response = value as Record<string, unknown>;
  const raw = response.geometry && typeof response.geometry === 'object' && !Array.isArray(response.geometry)
    ? response.geometry as Record<string, unknown>
    : response;
  const points = Array.isArray(raw.points)
    ? raw.points.flatMap((point) => {
        if (!point || typeof point !== 'object') return [];
        const item = point as Record<string, unknown>;
        const x = Number(item.x);
        const y = Number(item.y);
        const z = Number(item.z);
        return Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z) ? [{ x, y, z }] : [];
      })
    : [];
  const edges = Array.isArray(raw.edges)
    ? raw.edges.flatMap((edge) => {
        if (!Array.isArray(edge) || edge.length < 2) return [];
        const indices = edge.slice(0, 2).map(Number);
        return indices.every((index) => Number.isInteger(index) && index >= 0 && index < points.length)
          ? [indices]
          : [];
      })
    : [];
  const states = Array.isArray(raw.states)
    ? raw.states.filter((state): state is string => typeof state === 'string')
    : [];

  return { points, edges, states };
};
