export const ACI_HEX: Record<number, string> = {
  1: '#ef4444',
  3: '#22c55e',
  5: '#3b82f6',
  2: '#eab308',
  6: '#a855f7',
  4: '#06b6d4',
  8: '#94a3b8',
  30: '#f97316',
  140: '#14b8a6',
  210: '#ec4899',
  50: '#f59e0b',
  20: '#84cc16'
};

export function aciHex(aci: unknown): string {
  return ACI_HEX[Number(aci)] || '#0ea5e9';
}
