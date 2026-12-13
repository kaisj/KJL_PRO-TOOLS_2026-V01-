import type { PromptIntentOption } from './promptMappingTypes';

export const PROMPT_INTENT_OPTIONS: PromptIntentOption[] = [
  // Sources
  { value: 'source_select', label: 'Source: Sélection AutoCAD', nodeType: 'source_select_cad' },
  { value: 'source_query', label: 'Source: Requête entités DWG', nodeType: 'source_query_entities' },
  { value: 'source_scan_blocks', label: 'Source: Scanner les blocs', nodeType: 'source_scan_blocks' },
  { value: 'source_layers', label: 'Source: Lire calques / métré', nodeType: 'source_fetch_layers' },
  { value: 'source_manual_handles', label: 'Source: Handles manuels', nodeType: 'source_manual_handles' },
  // Logique
  { value: 'filter', label: 'Logique: Filtrer contexte', nodeType: 'logic_filter' },
  { value: 'condition', label: 'Logique: Condition / branche', nodeType: 'logic_condition' },
  { value: 'foreach', label: 'Logique: Boucle Calque / Bloc', nodeType: 'logic_foreach' },
  { value: 'pause', label: 'Logique: Validation manuelle', nodeType: 'logic_pause' },
  // Actions
  { value: 'batch_modify', label: 'Action: Modifier propriétés (calque/couleur)', nodeType: 'action_batch_modify' },
  { value: 'create_layer', label: 'Action: Standardiser / créer calque', nodeType: 'action_create_layer' },
  { value: 'colorize_blocks', label: 'Action: Coloriser blocs', nodeType: 'action_colorize_blocks', configJson: '{"color":"30"}' },
  { value: 'highlight_blocks', label: 'Action: Surbrillance blocs', nodeType: 'action_highlight_blocks' },
  { value: 'clear_highlights', label: 'Action: Effacer surbrillances', nodeType: 'action_clear_highlights' },
  { value: 'transform', label: 'Action: Transformer (copier/déplacer/miroir/effacer)', nodeType: 'action_transform_handles', configJson: '{"transformMode":"copy"}' },
  { value: 'cleanup', label: 'Action: Nettoyage DWG (Audit/Overkill/Purge)', nodeType: 'action_drawing_cleanup' },
  { value: 'purge_blocks', label: 'Action: Purger blocs inutilisés', nodeType: 'action_purge_blocks' },
  { value: 'replace_blocks', label: 'Action: Remplacer blocs', nodeType: 'action_replace_blocks' },
  { value: 'distribute_polyline', label: 'Action: Calepiner sur polyligne', nodeType: 'action_distribute_polyline' },
  { value: 'edit_attributes', label: 'Action: Éditer / renuméroter attributs', nodeType: 'action_edit_attributes', configJson: '{"mode":"renumber"}' },
  { value: 'takeoff', label: 'Action: Métré & MLeaders', nodeType: 'action_sync_takeoff_mleaders' },
  { value: 'cad_command', label: 'Action: Commande AutoCAD', nodeType: 'action_cad_command', configJson: '{"command":"_.LINE","selectionMode":"none"}' },
  { value: 'cad_script', label: 'Action: Macro / Script LISP', nodeType: 'action_cad_script' },
  // Sorties
  { value: 'zoom', label: 'Sortie: Zoom AutoCAD', nodeType: 'output_zoom_entities' },
  { value: 'export', label: 'Sortie: Export Excel/CSV (coordonnées)', nodeType: 'output_export_excel', configJson: '{"exportProfile":"coordinates","format":"xlsx"}' },
  { value: 'cad_table', label: 'Sortie: Tableau AutoCAD', nodeType: 'output_cad_table' },
  { value: 'summary', label: 'Sortie: Bilan / synthèse', nodeType: 'output_summary_report' },
  // Macro multi-étapes
  { value: 'macro_pipeline', label: 'Macro apprise (pipeline multi-étapes)', nodeType: 'macro_pipeline' },
];
