import type { CadCommandPreset } from '../workflowTemplates';
import {
  CAD_COMMAND_PRESETS,
  MODAL_COMMAND_WARNINGS,
  createWorkflowNode,
} from '../workflowTemplates';
import type {
  WorkflowDefinition,
  WorkflowEdge,
  WorkflowNode,
} from '../workflowTypes';

export interface RecordedCadCommandEntry {
  command: string;
  document?: string;
  layer?: string;
  timestampMs?: number;
}

export type MacroRowRisk = CadCommandPreset['risk'];

export interface MacroRecordedRow {
  id: string;
  rawCommand: string;
  command: string;
  argsText: string;
  presetId: string;
  selectionMode: 'pickfirst' | 'none';
  outputCaptureMode: 'created' | 'modified' | 'merged' | 'upstream';
  document?: string;
  layer?: string;
  timestampMs?: number;
  include: boolean;
  needsArgs: boolean;
  risk?: MacroRowRisk;
  presetLabel?: string;
}

export function canonicalCommandName(raw: string): string {
  return String(raw || '')
    .trim()
    .replace(/^[*_]+\.?/, '')
    .trim()
    .toUpperCase();
}

export function findPresetForCommand(raw: string): CadCommandPreset | undefined {
  const norm = canonicalCommandName(raw);
  if (!norm) return undefined;
  const withCanonical = CAD_COMMAND_PRESETS.map((preset) => ({
    preset,
    canonical: canonicalCommandName(preset.command),
  }));
  const exact = withCanonical.find((c) => c.canonical === norm);
  if (exact) return exact.preset;
  const byAlias = withCanonical.find((c) =>
    (c.preset.aliases || []).some((alias) => alias.toUpperCase() === norm || canonicalCommandName(alias) === norm)
  );
  return byAlias?.preset;
}

export function ensureGlobalCommandPrefix(command: string): string {
  const trimmed = String(command || '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('_.') || trimmed.startsWith('_')) return trimmed;
  if (trimmed.startsWith('.')) return `_${trimmed}`;
  return `_.${trimmed}`;
}

export function recordedCommandKey(entry: RecordedCadCommandEntry): string {
  return `${entry.timestampMs ?? ''}|${entry.command}|${entry.document ?? ''}`;
}

export function buildMacroRowFromCommand(
  entry: RecordedCadCommandEntry,
  index: number
): MacroRecordedRow | null {
  const norm = canonicalCommandName(entry.command);
  if (!norm) return null;
  const preset = findPresetForCommand(entry.command);
  const modalAlt = preset ? undefined : MODAL_COMMAND_WARNINGS[norm];
  const command = preset ? preset.command : modalAlt ? ensureGlobalCommandPrefix(modalAlt) : ensureGlobalCommandPrefix(norm);
  return {
    id: `macro_row_${Date.now().toString(36)}_${index}_${Math.random().toString(36).slice(2, 6)}`,
    rawCommand: entry.command,
    command,
    argsText: preset ? preset.argsText : '',
    presetId: preset ? preset.id : 'custom',
    selectionMode: preset ? preset.selectionMode : 'pickfirst',
    outputCaptureMode: preset ? preset.outputCaptureMode : 'upstream',
    document: entry.document,
    layer: entry.layer,
    timestampMs: entry.timestampMs,
    include: true,
    needsArgs: !preset,
    risk: preset?.risk,
    presetLabel: preset?.label,
  };
}

function buildMacroNodeLabel(row: MacroRecordedRow): string {
  const display = ensureGlobalCommandPrefix(row.command).replace(/^[*_]+\.?/, '');
  const brief = row.argsText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && l.toUpperCase() !== '<ENTER>' && l.toUpperCase() !== '<VIDE>')
    .join(' ');
  const briefShort = brief.length > 18 ? `${brief.slice(0, 17)}…` : brief;
  const label = briefShort ? `${display} (${briefShort})` : display;
  return label.length > 46 ? `${label.slice(0, 45)}…` : label;
}

export function buildMacroWorkflowFromRows(
  rows: MacroRecordedRow[],
  options: { name: string; includePause?: boolean }
): WorkflowDefinition {
  const included = rows.filter((row) => row.include && row.command.trim());
  const stamp = Date.now().toString(36);
  const nodes: WorkflowNode[] = [];
  const edges: WorkflowEdge[] = [];

  let x = 80;
  const y = 160;

  if (options.includePause && included.length > 0) {
    nodes.push(
      createWorkflowNode('logic_pause', x, y, {
        label: 'Valider la macro',
        config: {
          prompt: `Confirmez l’exécution de la macro enregistrée (${included.length} commande(s)).`,
        },
      })
    );
    x += 320;
  }

  included.forEach((row) => {
    nodes.push(
      createWorkflowNode('action_cad_command', x, y, {
        label: buildMacroNodeLabel(row),
        config: {
          presetId: row.presetId,
          command: ensureGlobalCommandPrefix(row.command),
          argsText: row.argsText,
          selectionMode: row.selectionMode,
          suppressDialogs: true,
          bringToFront: false,
          outputCaptureMode: row.outputCaptureMode,
          maxCaptured: 1000,
        },
      })
    );
    x += 320;
  });

  for (let i = 0; i < nodes.length - 1; i++) {
    edges.push({
      id: `edge_macro_${stamp}_${i}`,
      source: nodes[i].id,
      sourcePort: 'out',
      target: nodes[i + 1].id,
      targetPort: 'in',
    });
  }

  const sequence = included
    .map((row) => ensureGlobalCommandPrefix(row.command).replace(/^[*_]+\.?/, ''))
    .join(' → ');
  const description = `Macro enregistrée dans AutoCAD (${included.length} commande(s)) : ${sequence}`.slice(0, 240);

  return {
    id: `wf_macro_${stamp}`,
    name: options.name,
    description,
    routingMode: 'bezier',
    nodes,
    edges,
    updatedAt: new Date().toISOString(),
    isTemplate: false,
    generatedFromPrompt: `Macro AutoCAD enregistrée (${included.length} commande(s))`,
    generatedAt: new Date().toISOString(),
  };
}
