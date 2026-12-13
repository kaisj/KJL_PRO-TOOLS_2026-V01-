import { autoLayoutWorkflow, createWorkflowNode, getCatalogItem } from './workflowTemplates';
import type { WorkflowDefinition, WorkflowEdge, WorkflowNode, WorkflowNodeType } from './workflowTypes';
import type {
  DistilledWorkflowStep,
  PromptIntentKind,
  PromptMappingRule,
} from './prompt/promptMappingTypes';

export type { PromptMappingRule, DistilledWorkflowStep, PromptIntentKind };

export type PromptChipStatus = 'ok' | 'warning' | 'unknown';

export type PromptResolutionSource =
  | 'local_learned'
  | 'local_rules'
  | 'local_fuzzy'
  | 'hybrid_ai';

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
  confidence: number;
  sourceMode: PromptResolutionSource;
  needsAiFallback: boolean;
  unknownSegments: string[];
  matchedRuleIds: string[];
  aiMetadata?: {
    model: string;
    reasoning: string;
    distillationKeywords: string;
  };
}

export interface BuildWorkflowFromPromptOptions {
  prompt: string;
  addValidationBeforeDestructive?: boolean;
  currentWorkflow?: WorkflowDefinition | null;
  customMappings?: PromptMappingRule[];
}

export interface AiNlParseStep {
  nodeType: WorkflowNodeType;
  label?: string;
  sourcePort?: 'out' | 'true' | 'false';
  connectFromStepIndex?: number;
  config?: Record<string, any>;
}

export interface AiNlParseResponse {
  success: boolean;
  model?: string;
  workflowName?: string;
  description?: string;
  confidence?: number;
  reasoning?: string;
  distillationKeywords?: string;
  steps?: AiNlParseStep[];
  code?: string;
  error?: string;
}

interface IntentMatch {
  kind: PromptIntentKind;
  score: number;
  params: Record<string, any>;
  label: string;
  warning?: string;
  fuzzy?: boolean;
  matchedRuleId?: string;
  explicitNodeType?: WorkflowNodeType;
}

const VALID_ENTITY_TYPES = new Set([
  'ALL',
  'BLOCK',
  'POLYLINE',
  'LINE',
  'CIRCLE',
  'ARC',
  'TEXT',
  'HATCH',
  'DIMENSION',
  'MLEADER',
]);

const DESTRUCTIVE_NODE_TYPES = new Set<WorkflowNodeType>([
  'action_drawing_cleanup',
  'action_purge_blocks',
  'action_replace_blocks',
  'action_clear_highlights',
]);

const COLOR_NAME_TO_ACI: Record<string, string> = {
  rouge: '1',
  red: '1',
  jaune: '2',
  yellow: '2',
  vert: '3',
  verte: '3',
  green: '3',
  cyan: '4',
  bleu: '5',
  bleue: '5',
  blue: '5',
  magenta: '6',
  violet: '6',
  blanc: '7',
  blanche: '7',
  white: '7',
  gris: '8',
  grise: '8',
  gray: '8',
  grey: '8',
  orange: '30',
};

function normalizeText(input: string): string {
  return String(input || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[’‘`]/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenizeWords(input: string): string[] {
  return normalizeText(input)
    .replace(/[^a-z0-9_*?]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2);
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  const la = a.length;
  const lb = b.length;
  if (la === 0) return lb;
  if (lb === 0) return la;
  const dp: number[] = Array.from({ length: lb + 1 }, (_, i) => i);
  for (let i = 1; i <= la; i++) {
    let prev = i - 1;
    dp[0] = i;
    for (let j = 1; j <= lb; j++) {
      const tmp = dp[j];
      if (a[i - 1] === b[j - 1]) {
        dp[j] = prev;
      } else {
        dp[j] = Math.min(prev, dp[j - 1], dp[j]) + 1;
      }
      prev = tmp;
    }
  }
  return dp[lb];
}

function tokenSimilarity(a: string, b: string): number {
  const wa = new Set(tokenizeWords(a));
  const wb = new Set(tokenizeWords(b));
  if (wa.size === 0 || wb.size === 0) return 0;
  let intersection = 0;
  for (const w of wa) {
    if (wb.has(w)) intersection++;
  }
  const union = wa.size + wb.size - intersection;
  return union > 0 ? intersection / union : 0;
}

function fuzzyHasWord(tokens: string[], targets: string[], maxDist = 1): boolean {
  for (const t of tokens) {
    if (t.length < 4) continue;
    for (const target of targets) {
      if (Math.abs(t.length - target.length) > maxDist) continue;
      if (levenshtein(t, target) <= maxDist) return true;
    }
  }
  return false;
}

function splitPrompt(raw: string): string[] {
  const protectedQuotes = raw.replace(/"([^"]*)"|'([^']*)'/g, (m) =>
    m.replace(/[;,]/g, '__COMMA__').replace(/->|=>/g, '__ARROW__')
  );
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
  const tokens = raw
    .split(/\s+/)
    .map((t) => t.trim().replace(/^[("']+|[)"',;]+$/g, ''));
  const starTokens = tokens.filter((t) => /[*?]/.test(t));
  return Array.from(new Set([...quoted, ...starTokens]));
}

function hasAny(hay: string, needles: string[]): boolean {
  return needles.some((n) => hay.includes(n));
}

function extractColorParam(raw: string, norm: string): string | undefined {
  const hexMatch = raw.match(/#[0-9a-fA-F]{6}\b/);
  if (hexMatch) return hexMatch[0].toUpperCase();

  const rgbMatch = raw.match(/\b(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\b/);
  if (rgbMatch && /rgb|couleur|color/i.test(norm)) {
    return `${rgbMatch[1]},${rgbMatch[2]},${rgbMatch[3]}`;
  }

  const aciExplicit = norm.match(/\b(?:couleur|color|aci)\s*(?:=|:)?\s*(\d{1,3})\b/);
  if (aciExplicit) return aciExplicit[1];

  for (const [name, aci] of Object.entries(COLOR_NAME_TO_ACI)) {
    const re = new RegExp(`\\b${name}\\b`, 'i');
    if (re.test(norm)) return aci;
  }
  return undefined;
}

function extractEntityType(norm: string): string | undefined {
  if (/\b(?:polylignes?|pline|lwpolyline)\b/.test(norm)) return 'POLYLINE';
  if (/\b(?:lignes?|line)\b/.test(norm)) return 'LINE';
  if (/\b(?:cercles?|circle)\b/.test(norm)) return 'CIRCLE';
  if (/\b(?:arcs?)\b/.test(norm)) return 'ARC';
  if (/\b(?:textes?|mtext|dbtext)\b/.test(norm)) return 'TEXT';
  if (/\b(?:hachures?|hatch)\b/.test(norm)) return 'HATCH';
  if (/\b(?:cotations?|dimensions?|dim)\b/.test(norm)) return 'DIMENSION';
  if (/\b(?:mleaders?|reperes?)\b/.test(norm)) return 'MLEADER';
  if (/\b(?:blocs?|blocks?)\b/.test(norm)) return 'BLOCK';
  return undefined;
}

function extractNamedTarget(raw: string, kind: 'layer' | 'block'): string | undefined {
  const re =
    kind === 'layer'
      ? /(?:sur\s+le\s+calque|vers\s+le\s+calque|dans\s+le\s+calque|sur\s+calque|vers\s+calque|calque|layer)\s*(?:=|:)?\s*(?:"([^"]+)"|'([^']+)'|([A-Za-z0-9_*?.-]+(?:\s+ou\s+[A-Za-z0-9_*?.-]+)*))/i
      : /(?:blocs?|blocks?)\s*(?:=|:)?\s*(?:"([^"]+)"|'([^']+)'|([A-Za-z0-9_*?.-]+(?:\s+ou\s+[A-Za-z0-9_*?.-]+)*))/i;
  const m = raw.match(re);
  if (!m) return undefined;
  const val = (m[1] || m[2] || m[3] || '').trim();
  const stopWords = new Set(['en', 'et', 'puis', 'vers', 'sur', 'dans', 'avec', 'par', 'pour', 'tous', 'les', 'du', 'de', 'le', 'la']);
  if (!val || stopWords.has(val.toLowerCase())) return undefined;
  return val;
}

function extractTransformParams(raw: string, norm: string): Record<string, any> {
  const params: Record<string, any> = {};
  const dxMatch = norm.match(/\bdx\s*[:=]?\s*(-?\d+(?:[.,]\d+)?)/);
  const dyMatch = norm.match(/\bdy\s*[:=]?\s*(-?\d+(?:[.,]\d+)?)/);
  const dzMatch = norm.match(/\bdz\s*[:=]?\s*(-?\d+(?:[.,]\d+)?)/);
  if (dxMatch) params.dx = Number(dxMatch[1].replace(',', '.'));
  if (dyMatch) params.dy = Number(dyMatch[1].replace(',', '.'));
  if (dzMatch) params.dz = Number(dzMatch[1].replace(',', '.'));

  const axisXMatch = norm.match(/\bde\s+(-?\d+(?:[.,]\d+)?)\s*(?:en\s*x|sur\s*x)\b/);
  const axisYMatch = norm.match(/\bde\s+(-?\d+(?:[.,]\d+)?)\s*(?:en\s*y|sur\s*y)\b/);
  if (axisXMatch && params.dx === undefined) params.dx = Number(axisXMatch[1].replace(',', '.'));
  if (axisYMatch && params.dy === undefined) params.dy = Number(axisYMatch[1].replace(',', '.'));

  const copiesMatch = norm.match(/\b(\d+)\s*(?:fois|copies?|exemplaires?)\b/);
  if (copiesMatch) params.copyCount = Math.max(1, Number(copiesMatch[1]));

  if (/\bsupprimer\s+(?:la\s+)?source\b|\berase\s*source\b/.test(norm)) {
    params.eraseSource = true;
  }

  const vecMatch = raw.match(/(?:vecteur|decalage|deplacement|offset)\s*(?:de|:)?\s*\(?\s*(-?\d+(?:[.,]\d+)?)\s*[,;/ ]\s*(-?\d+(?:[.,]\d+)?)/i);
  if (vecMatch && params.dx === undefined && params.dy === undefined) {
    params.dx = Number(vecMatch[1].replace(',', '.'));
    params.dy = Number(vecMatch[2].replace(',', '.'));
  }

  return params;
}

function scoreIntent(segmentRaw: string, prev?: IntentMatch): IntentMatch[] {
  const raw = segmentRaw.trim();
  const s = normalizeText(raw);
  const words = tokenizeWords(s);
  const quoted = extractQuoted(raw);
  const patterns = extractPatterns(raw);
  const colorParam = extractColorParam(raw, s);
  const entityTypeParam = extractEntityType(s);
  const layerTarget = extractNamedTarget(raw, 'layer');
  const blockTarget = extractNamedTarget(raw, 'block') || quoted[0] || patterns[0];
  const matches: IntentMatch[] = [];

  const add = (
    kind: PromptIntentKind,
    score: number,
    label: string,
    params: Record<string, any> = {},
    warning?: string,
    fuzzy = false
  ) => {
    matches.push({ kind, score, label, params, warning, fuzzy });
  };

  // --- SOURCES ---
  if (
    hasAny(s, [
      'selectionne',
      'selectionnee',
      'selection courante',
      'selection actuelle',
      'selected',
      'selection autocad',
      'ma selection',
    ])
  ) {
    add('source_select', 100, 'Sélection AutoCAD');
  } else if (fuzzyHasWord(words, ['selectionne', 'selection', 'selected'])) {
    add('source_select', 72, 'Sélection AutoCAD', {}, undefined, true);
  }

  if (
    hasAny(s, [
      'scanner blocs',
      'scan blocs',
      'inventaire blocs',
      'liste des blocs',
      'block count',
      'compter blocs',
      'compter les blocs',
    ])
  ) {
    add('source_scan_blocks', 96, 'Scanner les blocs', {
      includeXrefs: hasAny(s, ['xref', 'references externes']),
    });
  }

  if (
    hasAny(s, [
      'lire calques',
      'lire les calques',
      'lister calques',
      'liste des calques',
      'calques et metre',
      'metre par calque',
    ])
  ) {
    add('source_layers', 94, 'Lire calques & métré', {
      includeTakeoff: !s.includes('sans metre'),
    });
  }

  if (hasAny(s, ['handles manuels', 'liste handles', 'injecter handles'])) {
    add('source_manual_handles', 92, 'Handles manuels', {
      handlesText: quoted[0] || '',
    });
  }

  if (
    hasAny(s, [
      'requete',
      'rechercher objets',
      'chercher objets',
      'tout le dessin',
      'dans le dessin',
      'toutes les entites',
      'tous les blocs',
      'toutes les polylignes',
      'tous les objets',
      'query',
    ])
  ) {
    add('source_query', 90, 'Requête entités DWG', {
      layer: layerTarget || '',
      entityType: entityTypeParam || 'ALL',
      blockName: entityTypeParam === 'BLOCK' || hasAny(s, ['bloc', 'blocs', 'block']) ? blockTarget || '' : '',
    });
  }

  // --- LOGIC ---
  const mentionsBlocks = hasAny(s, ['bloc', 'blocs', 'block', 'blocks']);
  const mentionsLayer = hasAny(s, ['calque', 'calques', 'layer', 'layers']);
  const mentionsOnly = hasAny(s, [
    'filtrer',
    'filtre',
    'seulement',
    'uniquement',
    'contenant',
    'contient',
    'nom contient',
    'garder',
  ]);
  if (
    mentionsOnly ||
    ((mentionsBlocks || mentionsLayer) &&
      (quoted.length > 0 || patterns.length > 0) &&
      prev &&
      (prev.kind.startsWith('source_') || prev.kind === 'filter' || prev.kind === 'transform'))
  ) {
    const bp = mentionsBlocks ? (blockTarget || quoted[0] || patterns[0] || '') : '';
    const lp = mentionsLayer ? (layerTarget || quoted[0] || patterns[0] || '') : '';
    add(
      'filter',
      mentionsOnly ? 89 : 74,
      'Filtrer contexte',
      {
        blockPattern: bp,
        layerPattern: lp,
        entityType: entityTypeParam || (mentionsBlocks ? 'BLOCK' : 'ALL'),
      },
      !bp && !lp && mentionsBlocks ? 'Filtre blocs détecté sans motif (à compléter).' : undefined
    );
  }

  if (hasAny(s, ['pour chaque', 'boucle', 'foreach', 'chaque calque', 'chaque bloc', 'iterer'])) {
    add('foreach', 92, 'Boucle Calque / Bloc', {
      iterateBy: mentionsBlocks ? 'block' : 'layer',
      filterPattern: quoted[0] || patterns[0] || '',
    });
  }

  if (hasAny(s, ['condition', 'si ', ' si ', '> ', '>=', '< ', '<=', 'superieur', 'inferieur', 'egal'])) {
    let operator = 'gt';
    if (hasAny(s, ['>=', 'au moins', 'superieur ou egal'])) operator = 'gte';
    else if (hasAny(s, ['<=', 'au plus', 'inferieur ou egal'])) operator = 'lte';
    else if (hasAny(s, ['<', 'inferieur', 'moins de'])) operator = 'lt';
    else if (hasAny(s, ['=', 'egal'])) operator = 'eq';
    const numMatch = s.match(/(?:>|>=|<|<=|=|a|de)\s*(\d+)/);
    add('condition', 82, 'Condition / branche', {
      operator,
      threshold: numMatch ? Number(numMatch[1]) : 0,
      targetMetric: mentionsBlocks ? 'blocks' : mentionsLayer ? 'layers' : 'auto',
    });
  }

  if (hasAny(s, ['validation', 'valider', 'pause', 'confirmer', 'confirmation'])) {
    add('pause', 85, 'Validation manuelle');
  }

  // --- ACTIONS ---
  if (
    hasAny(s, [
      'modifier proprietes',
      'changer calque',
      'mettre sur calque',
      'passer sur calque',
      'affecter calque',
      'changer couleur',
      'changer type de ligne',
      'epaisseur',
      'echelle ligne',
    ]) ||
    (hasAny(s, ['modifier', 'standardiser']) && (layerTarget || colorParam))
  ) {
    add('batch_modify', 94, 'Modifier propriétés', {
      layer: layerTarget || '',
      color: colorParam || '',
    });
  }

  if (hasAny(s, ['creer calque', 'nouveau calque', 'standardiser calque', 'normaliser calque'])) {
    add('create_layer', 95, 'Standardiser calque', {
      layerName: layerTarget || quoted[0] || 'KJL_STANDARD',
      color: colorParam || '3',
    });
  }

  if (hasAny(s, ['coloriser', 'colorer', 'teinter']) && (mentionsBlocks || !layerTarget)) {
    add('colorize_blocks', 95, 'Coloriser blocs', {
      color: colorParam || '30',
      blockNamesText: quoted.join(', ') || patterns.join(', ') || '',
    });
  }

  if (hasAny(s, ['effacer surbrillance', 'supprimer surbrillance', 'nettoyer halo', 'clear highlight', 'enlever halo'])) {
    add('clear_highlights', 96, 'Effacer surbrillances');
  } else if (hasAny(s, ['surbrillance', 'surligner', 'highlight', 'halo'])) {
    add('highlight_blocks', 93, 'Surbrillance blocs', {
      blockNamesText: quoted.join(', ') || patterns.join(', ') || '',
    });
  }

  if (hasAny(s, ['calepiner', 'calepinage', 'repartir sur polyligne', 'distribuer sur polyligne', 'implanter le long'])) {
    const stepMatch = s.match(/(?:tous\s+les|pas\s*(?:de)?|espacement)\s*(\d+(?:[.,]\d+)?)/);
    const countMatch = s.match(/(?:diviser\s+en|nombre\s*(?:de)?|(\d+)\s+blocs?)\s*(\d+)?/);
    const numInCount = s.match(/diviser\s+en\s+(\d+)|(\d+)\s*(?:segments?|divisions?|blocs?)/);
    const eqCount = numInCount ? Number(numInCount[1] || numInCount[2]) : undefined;
    add('distribute_polyline', 96, 'Calepiner polyligne', {
      mode: hasAny(s, ['milieu', 'midpoint'])
        ? 'segment_midpoints'
        : eqCount
          ? 'equal_division'
          : 'fixed_step',
      step: stepMatch ? Number(stepMatch[1].replace(',', '.')) : 5,
      count: eqCount || (countMatch?.[2] ? Number(countMatch[2]) : 10),
      blockName: quoted[0] || 'PT',
      layer: layerTarget || 'KJL_CALEPINAGE',
    });
  } else if (fuzzyHasWord(words, ['calepiner', 'calepinage'])) {
    add('distribute_polyline', 76, 'Calepiner polyligne', {}, undefined, true);
  }

  if (hasAny(s, ['renumeroter', 'numeroter', 'editer attribut', 'modifier attribut', 'attributs', 'prefixe', 'suffixe'])) {
    const startMatch = s.match(/(?:depart|a partir de|debut|start)\s*(\d+)/);
    const stepMatch = s.match(/\bpas\s*(?:de)?\s*(\d+)/);
    const prefixMatch = raw.match(/(?:prefixe|prefix)\s*(?:=|:)?\s*(?:"([^"]+)"|'([^']+)'|([A-Za-z0-9_-]+))/i);
    const suffixMatch = raw.match(/(?:suffixe|suffix)\s*(?:=|:)?\s*(?:"([^"]+)"|'([^']+)'|([A-Za-z0-9_-]+))/i);
    const tagMatch = raw.match(/\b(?:tag|attribut)\b\s*(?:=|:)?\s*(?:"([^"]+)"|'([^']+)'|([A-Za-z0-9_]+))/i);
    const rawTag = (tagMatch?.[1] || tagMatch?.[2] || tagMatch?.[3] || '').trim();
    const ignoredTagWords = new Set(['prefixe', 'suffixe', 'depart', 'valeur', 'pas', 'de', 'du', 'des', 'en', 'sur']);
    const cleanTag = rawTag && !ignoredTagWords.has(normalizeText(rawTag)) ? rawTag.toUpperCase() : '';
    const isSet = hasAny(s, ['fixer valeur', 'valeur attribut', 'definir attribut']) && quoted.length > 0;
    add('edit_attributes', 95, 'Éditer / renuméroter attributs', {
      mode: isSet ? 'set' : prefixMatch || suffixMatch ? (hasAny(s, ['renumeroter', 'numeroter']) ? 'renumber' : 'prefix_suffix') : 'renumber',
      attributeTag: cleanTag,
      prefix: prefixMatch ? (prefixMatch[1] || prefixMatch[2] || prefixMatch[3] || '') : 'P-',
      suffix: suffixMatch ? (suffixMatch[1] || suffixMatch[2] || suffixMatch[3] || '') : '',
      value: isSet ? quoted[0] : '',
      startNumber: startMatch ? Number(startMatch[1]) : 1,
      step: stepMatch ? Number(stepMatch[1]) : 1,
    });
  } else if (fuzzyHasWord(words, ['renumeroter', 'numeroter', 'attribut'])) {
    add('edit_attributes', 75, 'Éditer attributs', { mode: 'renumber' }, undefined, true);
  }

  // Transform actions (with slots)
  const trParams = extractTransformParams(raw, s);
  if (hasAny(s, ['effacer', 'supprimer', 'erase', 'delete']) && !hasAny(s, ['surbrillance', 'halo'])) {
    add('transform', 92, 'Effacer', { transformMode: 'erase', ...trParams });
  }
  if (hasAny(s, ['deplacer', 'move'])) {
    add('transform', 92, 'Déplacer', { transformMode: 'move', ...trParams });
  }
  if (hasAny(s, ['copier', 'copy', 'dupliquer'])) {
    add('transform', 92, 'Copier', { transformMode: 'copy', ...trParams });
  }
  if (hasAny(s, ['miroir', 'mirror'])) {
    add('transform', 92, 'Miroir', { transformMode: 'mirror', ...trParams });
  }

  if (hasAny(s, ['nettoyage', 'nettoyer dwg', 'nettoyer dessin', 'cleanup', 'overkill', 'audit'])) {
    add('cleanup', 88, 'Nettoyage DWG');
  }
  if (hasAny(s, ['purger blocs', 'purge blocs', 'purge block', 'purger inutilises'])) {
    add('purge_blocks', 90, 'Purger blocs inutilisés');
  } else if (hasAny(s, ['purger', 'purge'])) {
    add('cleanup', 84, 'Nettoyage DWG (Purge)');
  }

  const replaceMatch = raw.match(/remplacer\s+(?:le\s+bloc\s+|les\s+blocs\s+)?["']?([A-Za-z0-9_*?.-]+)["']?\s+par\s+["']?([A-Za-z0-9_.-]+)["']?/i);
  if (replaceMatch) {
    add('replace_blocks', 96, `Remplacer ${replaceMatch[1]} → ${replaceMatch[2]}`, {
      sourceBlockNamesText: replaceMatch[1],
      targetBlockName: replaceMatch[2],
    });
  } else if (hasAny(s, ['remplacer bloc', 'replace block', 'substituer bloc'])) {
    add('replace_blocks', 84, 'Remplacer blocs', {
      sourceBlockNamesText: quoted[0] || '',
      targetBlockName: quoted[1] || '',
    });
  }

  if (hasAny(s, ['script lisp', 'macro lisp', 'script autocad', 'lisp'])) {
    add('cad_script', 92, 'Macro / Script LISP', {
      scriptText: quoted[0] || '_.REGENALL',
    });
  }

  // CAD command / aliases
  const angleMatch = s.match(/(?:rotation|rotate|pivoter|tourner)\s*(?:de)?\s*(-?\d+(?:[.,]\d+)?)/);
  const scaleMatch = s.match(/(?:echelle|scale|agrandir|reduire)\s*(?:de|x)?\s*(\d+(?:[.,]\d+)?)/);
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
    ro: { command: '_.ROTATE', argsText: `0,0\n${angleMatch ? angleMatch[1].replace(',', '.') : '90'}`, selectionMode: 'pickfirst' },
    rotate: { command: '_.ROTATE', argsText: `0,0\n${angleMatch ? angleMatch[1].replace(',', '.') : '90'}`, selectionMode: 'pickfirst' },
    rotation: { command: '_.ROTATE', argsText: `0,0\n${angleMatch ? angleMatch[1].replace(',', '.') : '90'}`, selectionMode: 'pickfirst' },
    pivoter: { command: '_.ROTATE', argsText: `0,0\n${angleMatch ? angleMatch[1].replace(',', '.') : '90'}`, selectionMode: 'pickfirst' },
    ec: { command: '_.SCALE', argsText: `0,0\n${scaleMatch ? scaleMatch[1].replace(',', '.') : '2'}`, selectionMode: 'pickfirst' },
    scale: { command: '_.SCALE', argsText: `0,0\n${scaleMatch ? scaleMatch[1].replace(',', '.') : '2'}`, selectionMode: 'pickfirst' },
    x: { command: '_.EXPLODE', selectionMode: 'pickfirst' },
    explode: { command: '_.EXPLODE', selectionMode: 'pickfirst' },
    exploser: { command: '_.EXPLODE', selectionMode: 'pickfirst' },
    decomposer: { command: '_.EXPLODE', selectionMode: 'pickfirst' },
    j: { command: '_.JOIN', selectionMode: 'pickfirst' },
    join: { command: '_.JOIN', selectionMode: 'pickfirst' },
    joindre: { command: '_.JOIN', selectionMode: 'pickfirst' },
    pe: { command: '_.PEDIT', argsText: 'M\n<SELECTION>\n<ENTER>\nJ\n0.01\n<ENTER>', selectionMode: 'pickfirst' },
    flatten: { command: '_.FLATTEN', selectionMode: 'pickfirst' },
    aplatir: { command: '_.FLATTEN', selectionMode: 'pickfirst' },
    burst: { command: '_.BURST', selectionMode: 'pickfirst' },
    rea: { command: '_.REGENALL', selectionMode: 'none' },
    regenall: { command: '_.REGENALL', selectionMode: 'none' },
    qsave: { command: '_.QSAVE', selectionMode: 'none' },
    co: { command: '_.PASTESPEC', selectionMode: 'none' },
    l: { command: '_.LINE', selectionMode: 'none' },
    pl: { command: '_.PLINE', selectionMode: 'none' },
    la: { command: '_.-LAYER', selectionMode: 'none' },
  };
  const firstToken = s.split(/\s+/)[0] || '';
  if (aliasMap[firstToken]) {
    const a = aliasMap[firstToken];
    add('cad_command', 88, `Commande ${a.command}`, {
      command: a.command,
      argsText: a.argsText || '',
      selectionMode: a.selectionMode || 'none',
    });
  } else if (/^_\.?-?[A-Z0-9-]+$/i.test(raw)) {
    add('cad_command', 90, `Commande ${raw.toUpperCase()}`, {
      command: raw.toUpperCase(),
      argsText: '',
      selectionMode: 'pickfirst',
    });
  } else if (hasAny(s, ['commande autocad', 'commande ', 'lancer commande', 'executer commande'])) {
    add(
      'cad_command',
      78,
      'Commande AutoCAD',
      { command: quoted[0] || '' },
      quoted[0] ? undefined : 'Commande détectée mais nom exact à préciser.'
    );
  }

  // --- OUTPUTS & TAKEOFF ---
  if (hasAny(s, ['zoom', 'cadrer', 'centrer vue'])) {
    add('zoom', 86, 'Zoom AutoCAD');
  }
  if (
    hasAny(s, [
      'export excel',
      'vers excel',
      'exporter excel',
      'exporter en excel',
      'excel',
      'csv',
      'export coordonnees',
      'exporter coordonnees',
    ])
  ) {
    add('export', 96, 'Export Excel/CSV', {
      format: s.includes('csv') ? 'csv' : 'xlsx',
      exportProfile: hasAny(s, ['coordonne', 'x y', 'xyz', 'point', 'points'])
        ? 'coordinates'
        : 'auto',
    });
  } else if (fuzzyHasWord(words, ['exporter', 'export', 'excel'])) {
    add('export', 74, 'Export Excel/CSV', { format: 'xlsx', exportProfile: 'auto' }, undefined, true);
  }

  if (hasAny(s, ['tableau autocad', 'table autocad', 'cad table', 'inserer tableau', 'creer tableau'])) {
    add('cad_table', 88, 'Tableau AutoCAD');
  }
  if (hasAny(s, ['bilan', 'resume', 'rapport', 'synthese'])) {
    add('summary', 76, 'Bilan & synthèse');
  }
  if (hasAny(s, ['mleader', 'mleaders', 'synchroniser metre', 'calculer metre', 'metre'])) {
    add('takeoff', s.includes('mleader') ? 92 : 80, 'Métré & MLeaders', {
      layerName: layerTarget || '',
      syncMLeaders: !s.includes('sans mleader'),
    });
  }

  // Context heuristics
  if (
    !matches.some((m) => m.kind === 'filter') &&
    mentionsBlocks &&
    (quoted.length > 0 || patterns.length > 0) &&
    prev &&
    ['source_select', 'source_query', 'source_scan_blocks'].includes(prev.kind)
  ) {
    add('filter', 84, 'Filtrer blocs', {
      blockPattern: blockTarget || quoted[0] || patterns[0],
      entityType: 'BLOCK',
    });
  }

  if (!matches.some((m) => m.kind === 'source_select') && hasAny(s, ['selection', 'selected']) && mentionsBlocks) {
    add('source_select', 90, 'Sélection AutoCAD');
  }

  return matches.sort((a, b) => b.score - a.score);
}

function matchCustomSegmentMapping(
  segment: string,
  mappings?: PromptMappingRule[]
): IntentMatch | null {
  if (!mappings || mappings.length === 0) return null;
  const s = normalizeText(segment);
  let bestMatch: { rule: PromptMappingRule; score: number } | null = null;

  for (const m of mappings) {
    if (m.enabled === false) continue;
    if (m.scope === 'workflow' && Array.isArray(m.steps) && m.steps.length > 0) continue;

    const keys = normalizeText(m.keywords || '')
      .split(/[|,;]+/)
      .map((x) => x.trim())
      .filter(Boolean);
    if (keys.length === 0) continue;

    for (const k of keys) {
      if (s === k) {
        bestMatch = { rule: m, score: 1100 };
        break;
      }
      if (s.includes(k)) {
        if (!bestMatch || bestMatch.score < 1000) bestMatch = { rule: m, score: 1000 };
      } else {
        const sim = tokenSimilarity(s, k);
        if (sim >= 0.78 && (!bestMatch || bestMatch.score < 900 + sim * 50)) {
          bestMatch = { rule: m, score: 900 + sim * 50 };
        }
      }
    }
    if (bestMatch?.score === 1100) break;
  }

  if (!bestMatch) return null;
  const m = bestMatch.rule;
  let extra: Record<string, any> = {};
  if (m.configJson && m.configJson.trim()) {
    try {
      const parsed = JSON.parse(m.configJson);
      if (parsed && typeof parsed === 'object') extra = parsed;
    } catch {
      // ignore invalid user JSON
    }
  }
  return {
    kind: m.intent,
    score: bestMatch.score,
    params: extra,
    label: `Règle apprise: ${m.keywords.split(/[|,;]/)[0]?.trim() || m.intent}`,
    matchedRuleId: m.id,
    explicitNodeType: m.nodeType && m.nodeType !== 'macro_pipeline' ? (m.nodeType as WorkflowNodeType) : undefined,
  };
}

function matchFullWorkflowRule(
  prompt: string,
  mappings?: PromptMappingRule[]
): PromptMappingRule | null {
  if (!mappings || mappings.length === 0) return null;
  const norm = normalizeText(prompt);
  if (!norm) return null;

  let best: { rule: PromptMappingRule; score: number } | null = null;

  for (const m of mappings) {
    if (m.enabled === false) continue;
    if (m.scope !== 'workflow' || !Array.isArray(m.steps) || m.steps.length === 0) continue;

    const candidates = [m.normalizedPrompt, ...(m.keywords || '').split(/[|;]+/)]
      .map((c) => normalizeText(c || ''))
      .filter(Boolean);

    for (const cand of candidates) {
      if (cand === norm) {
        return m;
      }
      const sim = tokenSimilarity(norm, cand);
      if (sim >= 0.84 && (!best || sim > best.score)) {
        best = { rule: m, score: sim };
      }
    }
  }

  return best ? best.rule : null;
}

function pickBestIntent(
  segment: string,
  prev?: IntentMatch,
  mappings?: PromptMappingRule[]
): IntentMatch | null {
  const mapped = matchCustomSegmentMapping(segment, mappings);
  if (mapped) return mapped;
  const candidates = scoreIntent(segment, prev);
  if (candidates.length === 0) return null;

  if (prev && candidates.length > 1) {
    const refinement = candidates.find((c) =>
      [
        'filter',
        'transform',
        'batch_modify',
        'colorize_blocks',
        'highlight_blocks',
        'edit_attributes',
        'distribute_polyline',
        'export',
        'zoom',
        'cad_command',
        'summary',
        'pause',
      ].includes(c.kind)
    );
    const source = candidates.find((c) => c.kind.startsWith('source_'));
    if (
      refinement &&
      source &&
      normalizeText(segment).length < 34 &&
      (extractQuoted(segment).length > 0 || /bloc|block|layer|calque/.test(normalizeText(segment)))
    ) {
      return refinement;
    }
  }
  return candidates[0];
}

function buildNodeForIntent(intent: IntentMatch): { node: WorkflowNode; warning?: string } {
  if (intent.explicitNodeType) {
    try {
      const cat = getCatalogItem(intent.explicitNodeType);
      if (cat && cat.type === intent.explicitNodeType) {
        const node = createWorkflowNode(intent.explicitNodeType, 40, 80);
        node.config = { ...node.config, ...intent.params };
        return { node, warning: intent.warning };
      }
    } catch {
      // fallback to switch
    }
  }

  switch (intent.kind) {
    case 'source_select':
      return { node: createWorkflowNode('source_select_cad', 40, 80) };
    case 'source_query': {
      const n = createWorkflowNode('source_query_entities', 40, 80);
      n.config = {
        ...n.config,
        ...(intent.params.layer ? { layer: String(intent.params.layer) } : {}),
        ...(intent.params.entityType && VALID_ENTITY_TYPES.has(String(intent.params.entityType))
          ? { entityType: String(intent.params.entityType) }
          : {}),
        ...(intent.params.blockName ? { blockName: String(intent.params.blockName) } : {}),
      };
      if (n.config.layer) n.label = `Requête (${n.config.layer})`;
      return { node: n };
    }
    case 'source_scan_blocks': {
      const n = createWorkflowNode('source_scan_blocks', 40, 80);
      if (intent.params.includeXrefs !== undefined) {
        n.config = { ...n.config, includeXrefs: Boolean(intent.params.includeXrefs) };
      }
      return { node: n };
    }
    case 'source_layers': {
      const n = createWorkflowNode('source_fetch_layers', 40, 80);
      n.config = { ...n.config, includeTakeoff: intent.params.includeTakeoff !== false };
      return { node: n };
    }
    case 'source_manual_handles': {
      const n = createWorkflowNode('source_manual_handles', 40, 80);
      n.config = { ...n.config, ...intent.params };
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
    case 'condition': {
      const n = createWorkflowNode('logic_condition', 40, 80);
      n.config = { ...n.config, ...intent.params };
      return { node: n };
    }
    case 'foreach': {
      const n = createWorkflowNode('logic_foreach', 40, 80);
      n.config = { ...n.config, ...intent.params };
      return { node: n };
    }
    case 'pause':
      return { node: createWorkflowNode('logic_pause', 40, 80) };
    case 'batch_modify': {
      const n = createWorkflowNode('action_batch_modify', 40, 80);
      n.config = { ...n.config, ...intent.params };
      if (n.config.layer) n.label = `Modifier → ${n.config.layer}`;
      return { node: n };
    }
    case 'create_layer': {
      const n = createWorkflowNode('action_create_layer', 40, 80);
      n.config = { ...n.config, ...intent.params };
      if (n.config.layerName) n.label = `Calque ${n.config.layerName}`;
      return { node: n };
    }
    case 'colorize_blocks': {
      const n = createWorkflowNode('action_colorize_blocks', 40, 80);
      n.config = { ...n.config, ...intent.params };
      return { node: n };
    }
    case 'highlight_blocks': {
      const n = createWorkflowNode('action_highlight_blocks', 40, 80);
      n.config = { ...n.config, ...intent.params };
      return { node: n };
    }
    case 'clear_highlights':
      return { node: createWorkflowNode('action_clear_highlights', 40, 80) };
    case 'transform': {
      const n = createWorkflowNode('action_transform_handles', 40, 80);
      const mode = String(intent.params.transformMode || 'copy');
      n.config = { ...n.config, ...intent.params, transformMode: mode };
      const labels: Record<string, string> = {
        erase: 'Effacer',
        copy: 'Copier',
        move: 'Déplacer',
        mirror: 'Miroir',
      };
      n.label = labels[mode] || n.label;
      return { node: n };
    }
    case 'cleanup':
      return { node: createWorkflowNode('action_drawing_cleanup', 40, 80) };
    case 'purge_blocks':
      return { node: createWorkflowNode('action_purge_blocks', 40, 80) };
    case 'replace_blocks': {
      const n = createWorkflowNode('action_replace_blocks', 40, 80);
      n.config = { ...n.config, ...intent.params };
      return { node: n };
    }
    case 'distribute_polyline': {
      const n = createWorkflowNode('action_distribute_polyline', 40, 80);
      n.config = { ...n.config, ...intent.params };
      return { node: n };
    }
    case 'edit_attributes': {
      const n = createWorkflowNode('action_edit_attributes', 40, 80);
      n.config = { ...n.config, ...intent.params };
      return { node: n };
    }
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
    case 'cad_script': {
      const n = createWorkflowNode('action_cad_script', 40, 80);
      n.config = { ...n.config, ...intent.params };
      return { node: n };
    }
    case 'zoom':
      return { node: createWorkflowNode('output_zoom_entities', 40, 80) };
    case 'export': {
      const n = createWorkflowNode('output_export_excel', 40, 80);
      n.config = {
        ...n.config,
        format: intent.params.format === 'csv' ? 'csv' : 'xlsx',
        exportProfile: intent.params.exportProfile || 'auto',
        filePrefix:
          intent.params.exportProfile === 'coordinates'
            ? 'KJL_Coordonnees_Blocs'
            : n.config.filePrefix || 'KJL_Workflow_Export',
      };
      if (intent.params.exportProfile === 'coordinates') n.label = 'Export coordonnées Excel';
      return { node: n };
    }
    case 'cad_table':
      return { node: createWorkflowNode('output_cad_table', 40, 80) };
    case 'takeoff': {
      const n = createWorkflowNode('action_sync_takeoff_mleaders', 40, 80);
      n.config = { ...n.config, ...intent.params };
      return { node: n };
    }
    case 'summary':
    default:
      return { node: createWorkflowNode('output_summary_report', 40, 80) };
  }
}

function isDestructiveNode(node: WorkflowNode): boolean {
  if (DESTRUCTIVE_NODE_TYPES.has(node.type)) return true;
  if (
    node.type === 'action_transform_handles' &&
    ['erase', 'mirror'].includes(String(node.config?.transformMode))
  ) {
    return true;
  }
  if (node.type === 'action_cad_command') {
    const cmd = String(node.config?.command || '').toUpperCase();
    return /ERASE|PURGE|OVERKILL|AUDIT|MIRROR|EXPLODE|BURST|DELETE/.test(cmd);
  }
  return false;
}

function isDestructiveIntent(intent: IntentMatch): boolean {
  if (intent.kind === 'cleanup' || intent.kind === 'purge_blocks' || intent.kind === 'replace_blocks') {
    return true;
  }
  if (intent.kind === 'transform' && ['erase', 'mirror'].includes(String(intent.params.transformMode))) {
    return true;
  }
  if (intent.kind === 'cad_command') {
    const cmd = String(intent.params.command || '').toUpperCase();
    return /ERASE|PURGE|OVERKILL|AUDIT|MIRROR|EXPLODE|BURST|DELETE/.test(cmd);
  }
  return false;
}

function suggestName(prompt: string, nodes: WorkflowNode[]): string {
  const s = normalizeText(prompt);
  if (s.includes('coordonne') && s.includes('excel')) return 'Export coordonnées (workflow généré)';
  if (nodes.some((n) => n.type === 'action_distribute_polyline')) return 'Calepinage polyligne (généré)';
  if (nodes.some((n) => n.type === 'action_edit_attributes')) return 'Édition attributs (généré)';
  if (nodes.some((n) => n.type === 'output_export_excel')) return 'Workflow export généré';
  if (nodes.some((n) => n.type === 'action_transform_handles')) return 'Workflow transformation généré';
  return 'Workflow généré depuis commande';
}

function mergeSegments(segments: string[]): string[] {
  const merged: string[] = [];
  for (let i = 0; i < segments.length; i++) {
    const cur = segments[i].trim();
    const next = segments[i + 1]?.trim();
    const prev = merged[merged.length - 1];
    const curNorm = normalizeText(cur);
    const onlyPatternOrQuoted =
      (extractQuoted(cur).length > 0 || /[*?]/.test(cur)) && cur.split(/\s+/).length <= 3;
    const prevMentionsNameTarget = prev
      ? /\b(bloc|blocs|block|blocks|calque|calques|layer|layers|nom|name)\b/.test(normalizeText(prev))
      : false;
    const curIsNameTargetOnly = /^(bloc|blocs|block|blocks|calque|calques|layer|layers)$/.test(curNorm);

    if (prev && onlyPatternOrQuoted && prevMentionsNameTarget) {
      merged[merged.length - 1] = `${prev} ${cur}`;
      continue;
    }
    if (
      next &&
      curIsNameTargetOnly &&
      (extractQuoted(next).length > 0 || /[*?]/.test(next) || next.split(/\s+/).length <= 2)
    ) {
      merged.push(`${cur} ${next}`);
      i++;
      continue;
    }
    merged.push(cur);
  }
  return merged;
}

function buildWorkflowFromStepsList(
  prompt: string,
  steps: DistilledWorkflowStep[],
  options: {
    workflowName?: string;
    description?: string;
    addValidationBeforeDestructive?: boolean;
  }
): { workflow: WorkflowDefinition; chips: WorkflowPromptChip[]; warnings: string[] } {
  const nodes: WorkflowNode[] = [];
  const edges: WorkflowEdge[] = [];
  const chips: WorkflowPromptChip[] = [];
  const warnings: string[] = [];
  const stamp = Date.now().toString(36);

  const stepIndexToNodeIndex = new Map<number, number>();

  steps.forEach((step, stepIdx) => {
    const node = createWorkflowNode(step.nodeType, 40 + nodes.length * 280, 120, {
      label: step.label || undefined,
      config: step.config || {},
    });

    if (options.addValidationBeforeDestructive && isDestructiveNode(node)) {
      const prevNode = nodes[nodes.length - 1];
      if (!prevNode || prevNode.type !== 'logic_pause') {
        const pauseNode = createWorkflowNode('logic_pause', 40 + nodes.length * 280, 120);
        pauseNode.label = 'Validation avant action';
        nodes.push(pauseNode);
        if (nodes.length >= 2) {
          edges.push({
            id: `e_ai_p_${stepIdx}_${stamp}`,
            source: nodes[nodes.length - 2].id,
            sourcePort: step.sourcePort || 'out',
            target: pauseNode.id,
            targetPort: 'in',
          });
        }
        chips.push({
          label: 'Validation manuelle (auto)',
          status: 'warning',
          nodeId: pauseNode.id,
          detail: 'Ajoutée avant action destructive',
        });
      }
    }

    const currNodeIdx = nodes.length;
    nodes.push(node);
    stepIndexToNodeIndex.set(stepIdx, currNodeIdx);

    const prevSourceIdx =
      typeof step.connectFromStepIndex === 'number' && step.connectFromStepIndex >= 0
        ? stepIndexToNodeIndex.get(step.connectFromStepIndex)
        : currNodeIdx - 1;

    if (typeof prevSourceIdx === 'number' && prevSourceIdx >= 0 && prevSourceIdx < currNodeIdx) {
      const sourceNode = nodes[prevSourceIdx];
      const alreadyConnected = edges.some((e) => e.target === node.id);
      if (!alreadyConnected && sourceNode) {
        edges.push({
          id: `e_step_${stepIdx}_${stamp}`,
          source: sourceNode.id,
          sourcePort: step.sourcePort || 'out',
          target: node.id,
          targetPort: 'in',
        });
      }
    }

    chips.push({
      label: node.label,
      status: 'ok',
      nodeId: node.id,
      detail: `Nœud: ${node.type}`,
    });
  });

  const workflow: WorkflowDefinition = autoLayoutWorkflow({
    id: `wf_prompt_${stamp}`,
    name: options.workflowName || suggestName(prompt, nodes),
    description: options.description || (prompt ? `Généré depuis : ${prompt}` : 'Workflow généré'),
    category: 'Généré',
    routingMode: 'bezier',
    nodes,
    edges,
    updatedAt: new Date().toISOString(),
    isTemplate: false,
    generatedFromPrompt: prompt,
    generatedAt: new Date().toISOString(),
  });

  return { workflow, chips, warnings };
}

export function buildWorkflowFromPrompt(options: BuildWorkflowFromPromptOptions): WorkflowPromptPreview {
  const prompt = options.prompt.trim();
  const normalizedPrompt = normalizeText(prompt);

  // Stage 1A: Check full-workflow learned / distilled rules first
  const matchedWorkflowRule = matchFullWorkflowRule(prompt, options.customMappings);
  if (matchedWorkflowRule && matchedWorkflowRule.steps) {
    const built = buildWorkflowFromStepsList(prompt, matchedWorkflowRule.steps, {
      addValidationBeforeDestructive: options.addValidationBeforeDestructive,
      description: `Résolu instantanément via mémoire apprise (${matchedWorkflowRule.source || 'règle'}) : ${prompt}`,
    });
    return {
      prompt,
      normalizedPrompt,
      segments: [prompt],
      workflow: built.workflow,
      chips: built.chips,
      warnings: built.warnings,
      recognizedCount: built.workflow.nodes.length,
      confidence: matchedWorkflowRule.confidence || 0.96,
      sourceMode: 'local_learned',
      needsAiFallback: false,
      unknownSegments: [],
      matchedRuleIds: [matchedWorkflowRule.id],
    };
  }

  // Stage 1B: Segment-by-segment deterministic NLP + slot extraction + fuzzy matching
  const segments = mergeSegments(splitPrompt(prompt));
  const chips: WorkflowPromptChip[] = [];
  const warnings: string[] = [];
  const unknownSegments: string[] = [];
  const matchedRuleIds: string[] = [];
  const nodes: WorkflowNode[] = [];
  let prevIntent: IntentMatch | undefined;
  let recognizedCount = 0;
  let usedFuzzy = false;
  let usedLearned = false;

  const first = segments[0] || '';
  const firstNorm = normalizeText(first);
  const firstHasExplicitSource = /\b(requete|rechercher|chercher|selection|selectionne|selectionnee|selected|scanner|scan|lire|lister|handles|query|tous|toutes)\b/.test(firstNorm);
  const firstLooksLikeRefinement =
    !firstHasExplicitSource &&
    ((/\b(?:bloc|blocs|block|blocks)\b/.test(firstNorm) && /"|'|\*/.test(first)) ||
      hasAny(firstNorm, ['coordonnees', 'coordonnées']));

  let workingSegments = [...segments];
  if (firstLooksLikeRefinement) {
    workingSegments = ['selection autocad', ...segments];
    warnings.push('Source implicite ajoutée : "Sélection AutoCAD" (à ajuster si besoin).');
  }

  for (const segment of workingSegments) {
    const best = pickBestIntent(segment, prevIntent, options.customMappings);
    if (!best) {
      unknownSegments.push(segment);
      chips.push({ label: `Non reconnu: ${segment}`, status: 'unknown', detail: segment });
      warnings.push(`Étape non reconnue: "${segment}"`);
      continue;
    }

    if (best.fuzzy) usedFuzzy = true;
    if (best.matchedRuleId) {
      usedLearned = true;
      matchedRuleIds.push(best.matchedRuleId);
    }

    if (options.addValidationBeforeDestructive && isDestructiveIntent(best)) {
      const prevWasPause = nodes.length > 0 && nodes[nodes.length - 1].type === 'logic_pause';
      if (!prevWasPause) {
        const pauseNode = createWorkflowNode('logic_pause', 40, 80);
        pauseNode.label = 'Validation avant action';
        nodes.push(pauseNode);
        chips.push({
          label: 'Validation manuelle (auto)',
          status: 'warning',
          nodeId: pauseNode.id,
          detail: 'Ajoutée avant action destructive',
        });
      }
    }

    const { node, warning } = buildNodeForIntent(best);

    if (
      best.kind === 'filter' &&
      prevIntent &&
      prevIntent.kind === 'filter' &&
      !best.params.blockPattern &&
      !best.params.layerPattern
    ) {
      chips.push({ label: `Ignoré : ${segment}`, status: 'warning', detail: 'Filtre redondant' });
      continue;
    }

    if (node.type.startsWith('source_') && nodes.some((n) => n.type === node.type)) {
      chips.push({
        label: `${best.label} (déjà présent)`,
        status: 'warning',
        nodeId: nodes.find((n) => n.type === node.type)?.id,
      });
      prevIntent = best;
      continue;
    }

    // Domain multi-step enrichment: if first action needs entities & no source yet
    if (
      nodes.length === 0 &&
      ['action_distribute_polyline', 'action_edit_attributes', 'action_batch_modify'].includes(node.type)
    ) {
      const autoSrc = createWorkflowNode('source_query_entities', 40, 80);
      if (node.type === 'action_distribute_polyline') {
        autoSrc.config = { ...autoSrc.config, entityType: 'POLYLINE' };
        autoSrc.label = 'Requête Polylignes';
      } else if (node.type === 'action_edit_attributes') {
        autoSrc.config = { ...autoSrc.config, entityType: 'BLOCK' };
        autoSrc.label = 'Requête Blocs';
      }
      nodes.push(autoSrc);
      chips.push({
        label: `Source implicite: ${autoSrc.label}`,
        status: 'warning',
        nodeId: autoSrc.id,
      });
      warnings.push(`Source implicite ajoutée : "${autoSrc.label}".`);
    }

    nodes.push(node);
    recognizedCount++;
    const detailLabel = best.params.blockPattern ? ` "${best.params.blockPattern}"` : '';
    chips.push({
      label: best.label + detailLabel,
      status: warning || best.fuzzy ? 'warning' : 'ok',
      nodeId: node.id,
      detail: warning || (best.fuzzy ? 'Correspondance approximative (à vérifier)' : undefined),
    });
    if (warning) warnings.push(warning);

    const norm = normalizeText(segment);
    if (
      best.kind === 'source_select' &&
      /\bbloc|blocks\b/.test(norm) &&
      (extractQuoted(segment).length > 0 || /"|'|\*/.test(segment))
    ) {
      const pattern = extractQuoted(segment)[0] || extractPatterns(segment)[0] || '';
      const filterNode = createWorkflowNode('logic_filter', 40, 80);
      filterNode.config = { ...filterNode.config, entityType: 'BLOCK', blockPattern: pattern };
      if (pattern) filterNode.label = `Filtrer blocs (${pattern})`;
      nodes.push(filterNode);
      recognizedCount++;
      chips.push({
        label: `Filtrer blocs${pattern ? ` "${pattern}"` : ''}`,
        status: pattern ? 'ok' : 'warning',
        nodeId: filterNode.id,
        detail: pattern ? undefined : 'Motif de bloc à préciser',
      });
      prevIntent = {
        kind: 'filter',
        score: 99,
        params: { blockPattern: pattern },
        label: 'Filtrer blocs',
      };
      continue;
    }

    prevIntent = best;
  }

  // Ensure a source for common outputs if still absent
  if (
    !nodes.some((n) => n.type.startsWith('source_')) &&
    nodes.some((n) => n.type === 'output_export_excel' || n.type === 'output_cad_table')
  ) {
    const src = createWorkflowNode('source_select_cad', 40, 80);
    nodes.unshift(src);
    chips.unshift({ label: 'Source implicite: Sélection AutoCAD', status: 'warning', nodeId: src.id });
    warnings.push('Aucune source détectée : "Sélection AutoCAD" ajoutée par défaut.');
  }

  // Final fallback if completely unrecognized
  if (nodes.length === 0) {
    const src = createWorkflowNode('source_select_cad', 40, 80);
    const report = createWorkflowNode('output_summary_report', 40, 80);
    report.label = 'Bilan (à compléter)';
    nodes.push(src, report);
    warnings.push('Commande complexe ou inconnue : utilisez « Résoudre avec IA » pour une interprétation sémantique.');
    chips.push({ label: 'Brouillon créé', status: 'warning', nodeId: src.id });
  }

  const edges: WorkflowEdge[] = [];
  for (let i = 0; i < nodes.length - 1; i++) {
    edges.push({
      id: `e_prompt_${i}_${Date.now().toString(36)}`,
      source: nodes[i].id,
      sourcePort: 'out',
      target: nodes[i + 1].id,
      targetPort: 'in',
    });
  }

  const workflow: WorkflowDefinition = autoLayoutWorkflow({
    id: `wf_prompt_${Date.now().toString(36)}`,
    name: suggestName(prompt, nodes),
    description: prompt ? `Généré depuis la commande : ${prompt}` : 'Workflow généré depuis une commande',
    category: 'Généré',
    routingMode: 'bezier',
    nodes,
    edges,
    updatedAt: new Date().toISOString(),
    isTemplate: false,
    generatedFromPrompt: prompt,
    generatedAt: new Date().toISOString(),
  });

  const chipsWithIds = chips.map((c) => {
    if (c.nodeId) return c;
    const found = workflow.nodes.find(
      (n) => c.label.includes(n.label) || n.label.includes(c.label.replace(/^Filtrer blocs.*$/, 'Filtrer'))
    );
    return found ? { ...c, nodeId: found.id } : c;
  });

  const totalChecked = Math.max(1, workingSegments.length);
  const ratio = recognizedCount / totalChecked;
  let confidence = Math.min(0.98, Math.max(0.15, ratio * (usedFuzzy ? 0.8 : 0.96)));
  if (unknownSegments.length > 0) {
    confidence = Math.min(confidence, 0.65);
  }
  const needsAiFallback = unknownSegments.length > 0 || confidence < 0.72;
  const sourceMode: PromptResolutionSource = usedLearned
    ? 'local_learned'
    : usedFuzzy
      ? 'local_fuzzy'
      : 'local_rules';

  return {
    prompt,
    normalizedPrompt,
    segments,
    workflow,
    chips: chipsWithIds,
    warnings,
    recognizedCount,
    confidence: Number(confidence.toFixed(2)),
    sourceMode,
    needsAiFallback,
    unknownSegments,
    matchedRuleIds: Array.from(new Set(matchedRuleIds)),
  };
}

export function buildPreviewFromAiResponse(
  prompt: string,
  aiRes: AiNlParseResponse,
  options: { addValidationBeforeDestructive?: boolean } = {}
): WorkflowPromptPreview {
  const steps: DistilledWorkflowStep[] = (aiRes.steps || []).map((st) => ({
    nodeType: st.nodeType,
    label: st.label,
    config: st.config || {},
    sourcePort: st.sourcePort || 'out',
    connectFromStepIndex: st.connectFromStepIndex,
  }));

  const built = buildWorkflowFromStepsList(prompt, steps, {
    workflowName: aiRes.workflowName || 'Workflow IA (Gemini)',
    description: aiRes.description || `Généré par IA : ${prompt}`,
    addValidationBeforeDestructive: options.addValidationBeforeDestructive,
  });

  return {
    prompt,
    normalizedPrompt: normalizeText(prompt),
    segments: steps.map((s, idx) => s.label || `${s.nodeType}#${idx + 1}`),
    workflow: built.workflow,
    chips: built.chips,
    warnings: built.warnings,
    recognizedCount: built.workflow.nodes.length,
    confidence: typeof aiRes.confidence === 'number' ? aiRes.confidence : 0.88,
    sourceMode: 'hybrid_ai',
    needsAiFallback: false,
    unknownSegments: [],
    matchedRuleIds: [],
    aiMetadata: {
      model: aiRes.model || 'gemini-4-hydrogen',
      reasoning: aiRes.reasoning || '',
      distillationKeywords: aiRes.distillationKeywords || prompt,
    },
  };
}

export async function checkAiWorkflowStatus(): Promise<{ available: boolean; model?: string }> {
  try {
    const res = await fetch('/api/workflow/ai_status');
    if (!res.ok) return { available: false };
    const data = await res.json();
    return { available: Boolean(data?.available), model: data?.model };
  } catch {
    return { available: false };
  }
}

export async function requestAiWorkflowParse(payload: {
  prompt: string;
  activeFile?: string;
  availableLayers?: string[];
  availableBlocks?: string[];
  addValidationBeforeDestructive?: boolean;
}): Promise<AiNlParseResponse> {
  const res = await fetch('/api/workflow/nl_parse', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => null)) as AiNlParseResponse | null;
  if (!res.ok || !data?.success) {
    throw new Error(data?.error || `Erreur serveur IA (${res.status})`);
  }
  return data;
}

export function appendWorkflowIntoExisting(
  existing: WorkflowDefinition,
  snippet: WorkflowDefinition
): WorkflowDefinition {
  const offsetX = Math.max(0, ...existing.nodes.map((n) => n.x + 320)) + 120;
  const minY = Math.min(40, ...existing.nodes.map((n) => n.y));
  const idMap = new Map<string, string>();
  const clonedNodes = snippet.nodes.map((n, idx) => {
    const newId = `${n.id}_m_${Date.now().toString(36)}_${idx}`;
    idMap.set(n.id, newId);
    return {
      ...n,
      id: newId,
      x: Math.round((n.x + offsetX) / 20) * 20,
      y: Math.round((n.y - minY + 60) / 20) * 20,
      config: { ...(n.config || {}) },
    };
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
