import type { PromptIntentOption } from './promptMappingTypes';

export const PROMPT_INTENT_OPTIONS: PromptIntentOption[] = [
  { value: 'source_select', label: 'Source: S?lection AutoCAD', nodeType: 'source_select_cad' },
  { value: 'source_query', label: 'Source: Requ?te entit?s DWG', nodeType: 'source_query_entities' },
  { value: 'source_scan_blocks', label: 'Source: Scanner les blocs', nodeType: 'source_scan_blocks' },
  { value: 'source_layers', label: 'Source: Lire calques / m?tr?', nodeType: 'source_fetch_layers' },
  { value: 'filter', label: 'Logique: Filtrer contexte', nodeType: 'logic_filter' },
  { value: 'condition', label: 'Logique: Condition / branche', nodeType: 'logic_condition' },
  { value: 'pause', label: 'Logique: Validation manuelle', nodeType: 'logic_pause' },
  { value: 'transform', label: 'Action: Transformer (copier/d?placer/miroir/effacer)', nodeType: 'action_transform_handles', configJson: '{"transformMode":"erase"}' },
  { value: 'cleanup', label: 'Action: Nettoyage DWG', nodeType: 'action_drawing_cleanup' },
  { value: 'purge_blocks', label: 'Action: Purger blocs inutilis?s', nodeType: 'action_purge_blocks' },
  { value: 'replace_blocks', label: 'Action: Remplacer blocs', nodeType: 'action_replace_blocks' },
  { value: 'cad_command', label: 'Action: Commande AutoCAD', nodeType: 'action_cad_command', configJson: '{"command":"_.LINE","selectionMode":"none"}' },
  { value: 'zoom', label: 'Sortie: Zoom AutoCAD', nodeType: 'output_zoom_entities' },
  { value: 'export', label: 'Sortie: Export Excel/CSV (coordonn?es)', nodeType: 'output_export_excel', configJson: '{"exportProfile":"coordinates","format":"xlsx"}' },
  { value: 'cad_table', label: 'Sortie: Tableau AutoCAD', nodeType: 'output_cad_table' },
  { value: 'summary', label: 'Sortie: Bilan / synth?se', nodeType: 'output_summary_report' },
  { value: 'takeoff', label: 'Action: M?tr? & MLeaders', nodeType: 'action_sync_takeoff_mleaders' },
];
