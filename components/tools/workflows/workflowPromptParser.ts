import { autoLayoutWorkflow, createWorkflowNode } from './workflowTemplates';
import type { WorkflowDefinition, WorkflowNode } from './workflowTypes';

export type PromptChipStatus = 'ok' | 'warning' | 'unknown';

export interface WorkflowPromptChip {
  label: string;
  status: PromptChipStatus;
  detail?: string;
  nodeId?: string;
}

export interface WorkflowPromptPreview {
  prompt: string;
  normalizedPrompt: string;
  segments: string[];
  workflow: WorkflowDefinition;
  chips: WorkflowPromptChip[];
  warnings: string[];
  recognizedCount: number;
}

export interface PromptMappingRule {
  id: string;
  keywords: string; // comma/space separated
  intent: 'source_select' | 'source_query' | 'source_scan_blocks' | 'source_layers' | 'filter' | 'condition' | 'pause' | 'transform' | 'cleanup' | 'purge_blocks' | 'replace_blocks' | 'cad_command' | 'zoom' | 'export' | 'summary' | 'cad_table' | 'takeoff';
  nodeType?: string;
  configJson?: string;
  enabled?: boolean;
}

export interface BuildWorkflowFromPromptOptions {
  prompt: string;
  addValidationBeforeDestructive?: boolean;
  currentWorkflow?: WorkflowDefinition | null;
  customMappings?: PromptMappingRule[];
}

type IntentKind =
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

interface IntentMatch {
  kind: IntentKind;
  score: number;
  params: Record<string, any>;
  label: string;
  warning?: string;
}

function normalizeText(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[?`]/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function splitPrompt(raw: string): string[] {
  const protectedQuotes = raw.replace(/"([^"]*)"|'([^']*)'/g, (m) => m.replace(/[;,]/g, '__COMMA__').replace(/->|=>/g, '__ARROW__'));
  const parts = protectedQuotes
    .split(/\s*(?:->|=>|\bpuis\b|\bensuite\b|\bthen\b|;|,|\n)+\s*/i)
    .map((s) => s.replace(/__COMMA__/g, ',').replace(/__ARROW__/g, '->').trim())
    .filter(Boolean);
  return parts.length > 0 ? parts : [raw.trim()].filter(Boolean);
}

function extractQuoted(raw: string): string[] {
  const out: string[] = [];
  const re = /"([^"]+)"|'([^']+)'/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(raw))) out.push((m[1] || m[2] || '').trim());
  return out.filter(Boolean);
}

function extractPatterns(raw: string): string[] {
  const quoted = extractQuoted(raw);
  const tokens = raw.split(/\s+/).map((t) => t.trim().replace(/^[("']+|[)"',;]+$/g, ''));
  const starTokens = tokens.filter((t) => /[*?]/.test(t));
  return Array.from(new Set([...quoted, ...starTokens]));
}

function hasAny(hay: string, needles: string[]): boolean {
  return needles.some((n) => hay.includes(normalizeText(n)));
}

function scoreIntent(segmentRaw: string, prev?: IntentMatch): IntentMatch[] {
  const raw = segmentRaw.trim();
  const s = normalizeText(raw);
  const quoted = extractQuoted(raw);
  const patterns = extractPatterns(raw);
  const matches: IntentMatch[] = [];
  const add = (kind: IntentKind, score: number, label: string, params: Record<string, any> = {}, warning?: string) => {
    matches.push({ kind, score, label, params, warning });
  };

  // Source intents
  if (hasAny(s, ['selectionne', 'selectionnee', 'selection courante', 'selection actuelle', 'selected', 'selection autocad'])) {
    add('source_select', 100, 'Sélection AutoCAD');
  }
  if (hasAny(s, ['scanner blocs', 'scan blocs', 'inventaire blocs', 'liste des blocs', 'block count', 'compter blocs'])) {
    add('source_scan_blocks', 95, 'Scanner les blocs');
  }
  if (hasAny(s, ['calques', 'layers', 'metre', 'métré', 'mètre'])) {
    add('source_layers', 90, 'Lire calques', { includeTakeoff: hasAny(s, ['metre', 'métré', 'mètre', 'takeoff', 'quantité']) });
  }
  if (hasAny(s, ['requete', 'rechercher objets', 'chercher objets', 'tout le dessin', 'dans le dessin', 'query'])) {
    add('source_query', 85, 'Requête entités DWG');
  }

  // Filter / logic
  const mentionsBlocks = hasAny(s, ['bloc', 'blocks']);
  const mentionsLayer = hasAny(s, ['calque', 'layer']);
  const mentionsOnly = hasAny(s, ['filtrer', 'filtre', 'seulement', 'uniquement', 'contenant', 'contient', 'nom contient']);
  if (mentionsOnly || ((mentionsBlocks || mentionsLayer) && (quoted.length > 0 || patterns.length > 0) && prev && (prev.kind.startsWith('source_') || prev.kind === 'filter' || prev.kind === 'transform'))) {
    const blockPattern = quoted[0] || patterns[0] || '';
    add('filter', mentionsOnly ? 88 : 72, 'Filtrer contexte', {
      blockPattern: mentionsBlocks ? blockPattern : '',
      layerPattern: mentionsLayer ? blockPattern : '',
      entityType: mentionsBlocks ? 'BLOCK' : 'ALL',
    }, (!blockPattern && mentionsBlocks) ? 'Filtre blocs détecté sans motif (à compléter).' : undefined);
  }

  if (hasAny(s, ['condition', 'si ', ' si ', '> ', '>=', '< ', '<=', 'egal'])) {
    add('condition', 70, 'Condition');
  }
  if (hasAny(s, ['validation', 'valider', 'pause', 'confirmer', 'confirmation'])) {
    add('pause', 75, 'Validation manuelle');
  }

  // Actions
  if (hasAny(s, ['effacer', 'supprimer', 'erase', 'delete'])) {
    add('transform', 92, 'Effacer', { transformMode: 'erase' });
  }
  if (hasAny(s, ['deplacer', 'déplacer', 'move'])) {
    add('transform', 92, 'Déplacer', { transformMode: 'move' });
  }
  if (hasAny(s, ['copier', 'copy', 'dupliquer'])) {
    add('transform', 92, 'Copier', { transformMode: 'copy' });
  }
  if (hasAny(s, ['miroir', 'mirror'])) {
    add('transform', 92, 'Miroir', { transformMode: 'mirror' });
  }
  if (hasAny(s, ['nettoyage', 'cleanup', 'overkill', 'audit'])) add('cleanup', 80, 'Nettoyage DWG');
  if (hasAny(s, ['purger blocs', 'purge blocs', 'purge block'])) add('purge_blocks', 78, 'Purger blocs inutilisés');
  if (hasAny(s, ['remplacer bloc', 'replace block'])) add('replace_blocks', 78, 'Remplacer blocs');

  // CAD command / aliases
  const aliasMap: Record<string, { command: string; argsText?: string; selectionMode?: 'pickfirst' | 'none' }> = {
    ef: { command: '_.ERASE', selectionMode: 'pickfirst' },
    e: { command: '_.ERASE', selectionMode: 'pickfirst' },
    erase: { command: '_.ERASE', selectionMode: 'pickfirst' },
    cp: { command: '_.COPY', selectionMode: 'pickfirst' },
    copy: { command: '_.COPY', selectionMode: 'pickfirst' },
    m: { command: '_.MOVE', selectionMode: 'pickfirst' },
    d: { command: '_.MOVE', selectionMode: 'pickfirst' },
    dp: { command: '_.MOVE', selectionMode: 'pickfirst' },
    move: { command: '_.MOVE', selectionMode: 'pickfirst' },
    mi: { command: '_.MIRROR', selectionMode: 'pickfirst' },
    mirror: { command: '_.MIRROR', selectionMode: 'pickfirst' },
    co: { command: '_.PASTESPEC', selectionMode: 'none' },
    l: { command: '_.LINE', selectionMode: 'none' },
    pl: { command: '_.PLINE', selectionMode: 'none' },
    la: { command: '_.-LAYER', selectionMode: 'none' },
  };
  const firstToken = s.split(/\s+/)[0] || '';
  if (aliasMap[firstToken]) {
    const a = aliasMap[firstToken];
    add('cad_command', 86, `Commande ${a.command}`, { command: a.command, argsText: a.argsText || '', selectionMode: a.selectionMode || 'none' });
  }
  if (hasAny(s, ['commande autocad', 'commande ', 'lancer commande', 'executer commande'])) {
    add('cad_command', 74, 'Commande AutoCAD', { command: quoted[0] || '' }, quoted[0] ? undefined : 'Commande détectée mais nom exact à préciser.');
  }

  // Outputs
  if (hasAny(s, ['zoom'])) add('zoom', 80, 'Zoom AutoCAD');
  if (hasAny(s, ['export excel', 'vers excel', 'excel', 'csv', 'export coordonnees', 'export coordonnées', 'exporter coordonnees', 'exporter coordonnées'])) {
    add('export', 96, 'Export Excel/CSV', {
      format: s.includes('csv') ? 'csv' : 'xlsx',
      exportProfile: hasAny(s, ['coordonne', 'coordonnée', 'coordonnees', 'coordonnées', 'x y', 'xyz', 'point', 'points']) ? 'coordinates' : 'auto',
    });
  }
  if (hasAny(s, ['tableau autocad', 'table autocad', 'cad table'])) add('cad_table', 82, 'Tableau AutoCAD');
  if (hasAny(s, ['bilan', 'resume', 'résumé', 'rapport'])) add('summary', 70, 'Bilan');
  if (hasAny(s, ['metre', 'métré', 'mètre', 'takeoff', 'mleaders'])) add('takeoff', 72, 'Métré / MLeaders');

  // Heuristic: "blocks \"Pt\"" after select/query means filter on blocks
  if (!matches.some(m => m.kind === 'filter') && mentionsBlocks && (quoted.length > 0 || patterns.length > 0) && prev && ['source_select','source_query','source_scan_blocks'].includes(prev.kind)) {
    add('filter', 84, 'Filtrer blocs', { blockPattern: quoted[0] || patterns[0], entityType: 'BLOCK' });
  }

  // Heuristic: "selected blocks ..." means source_select + filter
  if (!matches.some(m => m.kind === 'source_select') && hasAny(s, ['selection', 'selected']) && mentionsBlocks) {
    add('source_select', 90, 'Sélection AutoCAD');
  }

  return matches.sort((a, b) => b.score - a.score);
}

function matchCustomMappings(segment: string, mappings?: PromptMappingRule[]): IntentMatch | null {
  if (!mappings || mappings.length === 0) return null;
  const s = normalizeText(segment);
  for (const m of mappings) {
    if (m.enabled === false) continue;
    const keys = normalizeText(m.keywords || '').split(/[|,;]+/).map(x=>x.trim()).filter(Boolean);
    if (keys.length === 0) continue;
    const hit = keys.some(k => s.includes(k));
    if (!hit) continue;
    let extra: Record<string, any> = {};
    if (m.configJson && m.configJson.trim()) {
      try { const parsed = JSON.parse(m.configJson); if (parsed && typeof parsed === 'object') extra = parsed; } catch {}
    }
    return { kind: m.intent, score: 1000, params: extra, label: `Mapping: ${m.intent}` };
  }
  return null;
}

function pickBestIntent(segment: string, prev?: IntentMatch, mappings?: PromptMappingRule[]): IntentMatch | null {
  const mapped = matchCustomMappings(segment, mappings);
  if (mapped) return mapped;
  const candidates = scoreIntent(segment, prev);
  if (candidates.length === 0) return null;
  // prefer non-source when previous exists and segment is clearly a refinement
  if (prev && candidates.length > 1) {
    const refinement = candidates.find(c => ['filter','transform','export','zoom','cad_command','summary','pause'].includes(c.kind));
    const source = candidates.find(c => c.kind.startsWith('source_'));
    if (refinement && source && normalizeText(segment).length < 30 && (extractQuoted(segment).length > 0 || /bloc|block|layer|calque/.test(normalizeText(segment)))) {
      return refinement;
    }
  }
  return candidates[0];
}

function buildNodeForIntent(intent: IntentMatch, prevNode: WorkflowNode | null): { node: WorkflowNode; warning?: string } {
  switch (intent.kind) {
    case 'source_select':
      return { node: createWorkflowNode('source_select_cad', 40, 80) };
    case 'source_query': {
      const n = createWorkflowNode('source_query_entities', 40, 80);
      n.config = { ...n.config, ...(intent.params.entityType ? { entityType: intent.params.entityType } : {}) };
      return { node: n };
    }
    case 'source_scan_blocks':
      return { node: createWorkflowNode('source_scan_blocks', 40, 80) };
    case 'source_layers': {
      const n = createWorkflowNode('source_fetch_layers', 40, 80);
      n.config = { ...n.config, includeTakeoff: Boolean(intent.params.includeTakeoff) };
      return { node: n };
    }
    case 'filter': {
      const n = createWorkflowNode('logic_filter', 40, 80);
      const pattern = String(intent.params.blockPattern || '').trim();
      const layerPattern = String(intent.params.layerPattern || '').trim();
      n.config = {
        ...n.config,
        blockPattern: pattern || (n.config.blockPattern || ''),
        layerPattern: layerPattern || (n.config.layerPattern || ''),
        entityType: intent.params.entityType || n.config.entityType || 'ALL',
      };
      if (pattern) n.label = `Filtrer blocs (${pattern})`;
      if (layerPattern) n.label = `Filtrer calques (${layerPattern})`;
      return { node: n, warning: intent.warning };
    }
    case 'condition':
      return { node: createWorkflowNode('logic_condition', 40, 80) };
    case 'pause':
      return { node: createWorkflowNode('logic_pause', 40, 80) };
    case 'transform': {
      const n = createWorkflowNode('action_transform_handles', 40, 80);
      const mode = String(intent.params.transformMode || 'copy');
      n.config = { ...n.config, transformMode: mode };
      const labels: Record<string, string> = { erase: 'Effacer', copy: 'Copier', move: 'Déplacer', mirror: 'Miroir' };
      n.label = labels[mode] || n.label;
      return { node: n };
    }
    case 'cleanup':
      return { node: createWorkflowNode('action_drawing_cleanup', 40, 80) };
    case 'purge_blocks':
      return { node: createWorkflowNode('action_purge_blocks', 40, 80) };
    case 'replace_blocks':
      return { node: createWorkflowNode('action_replace_blocks', 40, 80) };
    case 'cad_command': {
      const n = createWorkflowNode('action_cad_command', 40, 80);
      n.config = {
        ...n.config,
        command: String(intent.params.command || n.config.command || ''),
        argsText: String(intent.params.argsText || ''),
        selectionMode: intent.params.selectionMode || 'pickfirst',
      };
      if (n.config.command) n.label = `Commande ${String(n.config.command).replace(/^_+\./, '')}`;
      return { node: n, warning: intent.warning };
    }
    case 'zoom':
      return { node: createWorkflowNode('output_zoom_entities', 40, 80) };
    case 'export': {
      const n = createWorkflowNode('output_export_excel', 40, 80);
      n.config = {
        ...n.config,
        format: intent.params.format === 'csv' ? 'csv' : 'xlsx',
        exportProfile: intent.params.exportProfile || 'auto',
        filePrefix: intent.params.exportProfile === 'coordinates' ? 'KJL_Coordonnees_Blocs' : (n.config.filePrefix || 'KJL_Workflow_Export'),
      };
      if (intent.params.exportProfile === 'coordinates') n.label = 'Export coordonnées Excel';
      return { node: n };
    }
    case 'cad_table':
      return { node: createWorkflowNode('output_cad_table', 40, 80) };
    case 'takeoff':
      return { node: createWorkflowNode('action_sync_takeoff_mleaders', 40, 80) };
    case 'summary':
      return { node: createWorkflowNode('output_summary_report', 40, 80) };
    default:
      return { node: createWorkflowNode('output_summary_report', 40, 80) };
  }
}

function isDestructiveIntent(intent: IntentMatch): boolean {
  if (intent.kind === 'cleanup' || intent.kind === 'purge_blocks' || intent.kind === 'replace_blocks') return true;
  if (intent.kind === 'transform' && ['erase', 'mirror'].includes(String(intent.params.transformMode))) return true;
  if (intent.kind === 'cad_command') {
    const cmd = String(intent.params.command || '').toUpperCase();
    return /ERASE|PURGE|OVERKILL|AUDIT|MIRROR|EXPLODE|BURST|DELETE/.test(cmd);
  }
  return false;
}

function suggestName(prompt: string, intents: IntentMatch[]): string {
  const s = normalizeText(prompt);
  if (s.includes('coordonne') && s.includes('excel')) return 'Export coordonnées (workflow généré)';
  if (intents.some(i => i.kind === 'export')) return 'Workflow export généré';
  if (intents.some(i => i.kind === 'transform')) return 'Workflow transformation généré';
  return 'Workflow généré depuis commande';
}

function mergeSegments(segments: string[]): string[] {
  const merged: string[] = [];
  for (let i = 0; i < segments.length; i++) {
    const cur = segments[i].trim();
    const next = segments[i + 1]?.trim();
    const prev = merged[merged.length - 1];
    const curNorm = normalizeText(cur);
    const onlyPatternOrQuoted = (extractQuoted(cur).length > 0 || /[*?]/.test(cur)) && cur.split(/\s+/).length <= 3;
    const prevMentionsNameTarget = prev ? /\b(bloc|blocks|calque|calques|layer|layers|nom|name)\b/.test(normalizeText(prev)) : false;
    const curIsNameTargetOnly = /^(bloc|blocs|block|blocks|calque|calques|layer|layers)$/.test(curNorm);

    if (prev && onlyPatternOrQuoted && prevMentionsNameTarget) {
      merged[merged.length - 1] = `${prev} ${cur}`;
      continue;
    }
    if (next && curIsNameTargetOnly && (extractQuoted(next).length > 0 || /[*?]/.test(next) || next.split(/\s+/).length <= 2)) {
      merged.push(`${cur} ${next}`);
      i++;
      continue;
    }
    // "blocks" after "selectionne" should become a filter step marker (will be refined by quoted merge above / heuristics)
    merged.push(cur);
  }
  return merged;
}

export function buildWorkflowFromPrompt(options: BuildWorkflowFromPromptOptions): WorkflowPromptPreview {
  const prompt = options.prompt.trim();
  const segments = mergeSegments(splitPrompt(prompt));
  const chips: WorkflowPromptChip[] = [];
  const warnings: string[] = [];
  const nodes: WorkflowNode[] = [];
  let prevIntent: IntentMatch | undefined;
  let recognizedCount = 0;

  // Implicit source if user starts with a refinement like blocks "Pt"
  const first = segments[0] || '';
  const firstNorm = normalizeText(first);
  const firstLooksLikeRefinement = (/\bbloc|blocks\b/.test(firstNorm) && /"|'|\*/.test(first)) || hasAny(firstNorm, ['coordonnees', 'coordonnées']);

  let workingSegments = [...segments];
  if (firstLooksLikeRefinement) {
    // Default to current selection as safest context
    workingSegments = ['selection autocad', ...segments];
    warnings.push('Source implicite ajoutée : "Sélection AutoCAD" (à ajuster si besoin).');
  }

  for (const segment of workingSegments) {
    const best = pickBestIntent(segment, prevIntent, options.customMappings);
    if (!best) {
      chips.push({ label: `Non reconnu: ${segment}`, status: 'unknown', detail: segment });
      warnings.push(`Étape non reconnue: "${segment}"`);
      continue;
    }

    // Inject validation before destructive actions if requested
    if (options.addValidationBeforeDestructive && isDestructiveIntent(best)) {
      const prevWasPause = nodes.length > 0 && nodes[nodes.length - 1].type === 'logic_pause';
      if (!prevWasPause) {
        const pauseNode = createWorkflowNode('logic_pause', 40, 80);
        pauseNode.label = 'Validation avant action';
        nodes.push(pauseNode);
        chips.push({ label: 'Validation manuelle (auto)', status: 'warning', nodeId: pauseNode.id, detail: 'Ajoutée avant action destructive' });
      }
    }

    const { node, warning } = buildNodeForIntent(best, nodes[nodes.length - 1] || null);

    // Special case: "blocks \"Pt\"" but no source selected yet and previous became source_select from same sentence; avoid duplicate logic nodes
    if (best.kind === 'filter' && prevIntent && prevIntent.kind === 'filter' && !best.params.blockPattern && !best.params.layerPattern) {
      chips.push({ label: `Ignoré : ${segment}`, status: 'warning', detail: 'Filtre redondant' });
      continue;
    }

    // Avoid duplicate source nodes in simple prompts
    if (node.type.startsWith('source_') && nodes.some(n => n.type === node.type)) {
      // keep it only if it's different meaningful source; for MVP skip
      chips.push({ label: `${best.label} (déjà présent)`, status: 'warning', nodeId: nodes.find(n=>n.type===node.type)?.id });
      prevIntent = best;
      continue;
    }

    // Enrich export node when user asked coordinates and export already exists later? handled by intent params
    nodes.push(node);
    recognizedCount++;
    chips.push({ label: best.label + (best.params.blockPattern ? ` "${best.params.blockPattern}"` : ''), status: warning ? 'warning' : 'ok', nodeId: node.id, detail: warning });
    if (warning) warnings.push(warning);

    // If "selected blocks ..." in one segment, add implicit filter node too
    const norm = normalizeText(segment);
    if (best.kind === 'source_select' && /\bbloc|blocks\b/.test(norm) && (extractQuoted(segment).length > 0 || /"|'|\*/.test(segment))) {
      const pattern = extractQuoted(segment)[0] || extractPatterns(segment)[0] || '';
      const filterNode = createWorkflowNode('logic_filter', 40, 80);
      filterNode.config = { ...filterNode.config, entityType: 'BLOCK', blockPattern: pattern };
      if (pattern) filterNode.label = `Filtrer blocs (${pattern})`;
      nodes.push(filterNode);
      recognizedCount++;
      chips.push({ label: `Filtrer blocs${pattern ? ` "${pattern}"` : ''}`, status: pattern ? 'ok' : 'warning', nodeId: filterNode.id, detail: pattern ? undefined : 'Motif de bloc à préciser' });
      prevIntent = { kind: 'filter', score: 99, params: { blockPattern: pattern }, label: 'Filtrer blocs' };
      continue;
    }

    prevIntent = best;
  }

  // Ensure there is at least a source for common export requests
  if (!nodes.some(n => n.type.startsWith('source_')) && nodes.some(n => n.type === 'output_export_excel' || n.type === 'output_cad_table')) {
    const src = createWorkflowNode('source_select_cad', 40, 80);
    nodes.unshift(src);
    chips.unshift({ label: 'Source implicite: Sélection AutoCAD', status: 'warning', nodeId: src.id });
    warnings.push('Aucune source détectée : "Sélection AutoCAD" ajoutée par défaut.');
  }

  // Final fallback
  if (nodes.length === 0) {
    const src = createWorkflowNode('source_select_cad', 40, 80);
    const report = createWorkflowNode('output_summary_report', 40, 80);
    report.label = 'Bilan (à compléter)';
    nodes.push(src, report);
    warnings.push('Impossible de générer un workflow précis. Un brouillon a été créé.');
    chips.push({ label: 'Brouillon créé', status: 'warning', nodeId: src.id });
  }

  const edges = [] as WorkflowDefinition['edges'];
  for (let i = 0; i < nodes.length - 1; i++) {
    edges.push({ id: `e_prompt_${i}_${Date.now().toString(36)}`, source: nodes[i].id, sourcePort: 'out', target: nodes[i + 1].id, targetPort: 'in' });
  }

  const workflow: WorkflowDefinition = {
    id: `wf_prompt_${Date.now().toString(36)}`,
    name: suggestName(prompt, []),
    description: prompt ? `Généré depuis la commande : ${prompt}` : 'Workflow généré depuis une commande',
    category: 'Généré',
    routingMode: 'bezier',
    nodes,
    edges,
    updatedAt: new Date().toISOString(),
    isTemplate: false,
    generatedFromPrompt: prompt,
    generatedAt: new Date().toISOString(),
  };

  const laidOut = autoLayoutWorkflow(workflow);

  // attach node ids back to chips by labels where missing (best effort)
  const chipsWithIds = chips.map((c) => {
    if (c.nodeId) return c;
    const found = laidOut.nodes.find(n => c.label.includes(n.label) || n.label.includes(c.label.replace(/^Filtrer blocs.*$/, 'Filtrer')));
    return found ? { ...c, nodeId: found.id } : c;
  });

  return {
    prompt,
    normalizedPrompt: normalizeText(prompt),
    segments,
    workflow: laidOut,
    chips: chipsWithIds,
    warnings,
    recognizedCount,
  };
}

export function appendWorkflowIntoExisting(existing: WorkflowDefinition, snippet: WorkflowDefinition): WorkflowDefinition {
  const offsetX = Math.max(0, ...existing.nodes.map(n => n.x + 320)) + 120;
  const minY = Math.min(40, ...existing.nodes.map(n => n.y));
  const idMap = new Map<string, string>();
  const clonedNodes = snippet.nodes.map((n, idx) => {
    const newId = `${n.id}_m_${Date.now().toString(36)}_${idx}`;
    idMap.set(n.id, newId);
    return { ...n, id: newId, x: n.x + offsetX, y: n.y - minY + 60, config: { ...(n.config || {}) } };
  });
  const clonedEdges = snippet.edges
    .map((e, idx) => {
      const source = idMap.get(e.source);
      const target = idMap.get(e.target);
      if (!source || !target) return null;
      return { ...e, id: `${e.id}_m_${idx}`, source, target };
    })
    .filter(Boolean) as WorkflowDefinition['edges'];
  return {
    ...existing,
    nodes: [...existing.nodes, ...clonedNodes],
    edges: [...existing.edges, ...clonedEdges],
    updatedAt: new Date().toISOString(),
  };
}
