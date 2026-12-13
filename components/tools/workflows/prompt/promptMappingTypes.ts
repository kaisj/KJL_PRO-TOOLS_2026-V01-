export type PromptIntentKind =
  | 'source_select'
  | 'source_query'
  | 'source_scan_blocks'
  | 'source_layers'
  | 'filter'
  | 'condition'
  | 'pause'
  | 'transform'
  | 'cleanup'
  | 'purge_blocks'
  | 'replace_blocks'
  | 'cad_command'
  | 'zoom'
  | 'export'
  | 'summary'
  | 'cad_table'
  | 'takeoff';

export interface PromptMappingRule {
  id: string;
  keywords: string; // comma/space separated
  intent: PromptIntentKind;
  nodeType?: string;
  configJson?: string;
  enabled?: boolean;
}

export interface PromptIntentOption {
  value: PromptIntentKind;
  label: string;
  nodeType: string;
  configJson?: string;
}
