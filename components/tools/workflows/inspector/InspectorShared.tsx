import type { SelectableBlockItem } from '../../BlockNameSelector';
import type { SelectableLayerItem } from '../../LayerComboSelector';
import { CAD_ENTITY_CATALOG } from '../cadEntities';
import type { WorkflowNode } from '../workflowTypes';
import { DXF_ENTITY_FILTER_OPTIONS } from '../workflowDxfEntities';

export interface InspectorSectionProps {
  node: WorkflowNode;
  cfg: Record<string, unknown>;
  setCfg: (key: string, value: unknown) => void;
  onUpdateConfig: (nodeId: string, configPatch: Record<string, unknown>) => void;
  drawingLayers: SelectableLayerItem[];
  drawingBlocks: SelectableBlockItem[];
  linetypes: string[];
  isRefreshingContext: boolean;
  onRefreshLayers: () => void;
  onRefreshBlocks: () => void;
  onOpenDxfExplorer?: (initialEntity?: string) => void;
}

export const INSPECTOR_INPUT_CLASS =
  'w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-500';

export const VALID_AUTOCAD_LINEWEIGHTS: Array<{ value: string; label: string }> = [
  { value: '', label: 'Ne pas modifier' },
  { value: 'ByLayer', label: 'DuCalque (ByLayer)' },
  { value: 'ByBlock', label: 'DuBloc (ByBlock)' },
  { value: 'ByLineWeightDefault', label: 'Par défaut AutoCAD' },
  { value: 'LineWeight005', label: '0.05 mm' },
  { value: 'LineWeight013', label: '0.13 mm' },
  { value: 'LineWeight018', label: '0.18 mm' },
  { value: 'LineWeight025', label: '0.25 mm' },
  { value: 'LineWeight035', label: '0.35 mm' },
  { value: 'LineWeight050', label: '0.50 mm' },
  { value: 'LineWeight070', label: '0.70 mm' },
  { value: 'LineWeight100', label: '1.00 mm' },
];

export const ENTITY_TYPE_FILTERS: Array<{ value: string; label: string }> =
  CAD_ENTITY_CATALOG.map((e) => ({ value: e.value, label: e.label }));

const OS_SHELL_KEYWORDS = new Set([
  'DEL',
  'DIR',
  'SH',
  'SHELL',
  'START',
  'TYPE',
  'EXPLORER',
  'COPY',
  'ASSOC',
  'CLS',
  'CMD',
]);

export function parsePgpAliases(text: string): Array<{ alias: string; command: string }> {
  const out: Array<{ alias: string; command: string }> = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith(';')) continue;
    const match = line.match(/^([A-Za-z0-9$?_-]+)\s*,\s*\*?([A-Za-z0-9._-]+)/);
    if (!match) continue;
    const alias = match[1].toUpperCase();
    const command = match[2].toUpperCase();
    if (!alias || !command) continue;
    if (OS_SHELL_KEYWORDS.has(alias) && !line.includes('*')) continue;
    out.push({ alias, command });
  }
  const seen = new Set<string>();
  return out.filter((x) => {
    if (seen.has(x.alias)) return false;
    seen.add(x.alias);
    return true;
  });
}
