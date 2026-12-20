import { formatCadColorLabel } from '../../../../utils/blockHighlightColors';
import type { NativeStepFeedback, WorkflowNode } from '../workflowTypes';

export type NativeSearchTool = 'qselect' | 'find' | 'layer' | 'color' | 'lisp' | 'highlight' | 'zoom' | 'regen';

export type NativeExecutionMode = 'api' | 'hybrid' | 'native_lisp';

export interface CadNativeActionStep {
  id: string;
  kind: NativeSearchTool;
  command: string;
  argsText: string;
  label: string;
  codePreview: string;
  selectionMode: 'pickfirst' | 'none';
  outputCaptureMode: 'created' | 'modified' | 'merged' | 'upstream';
  mutating?: boolean;
}

export interface CompiledNativeChain {
  steps: CadNativeActionStep[];
  lispScript: string;
  ssgetFilter: string;
  summaryBadges: string[];
}

const TARGET_TO_DXF_TYPE: Record<string, string> = {
  block: 'INSERT',
  text: 'TEXT,MTEXT',
  dimension: 'DIMENSION',
  mleader: 'MULTILEADER',
  hatch: 'HATCH',
  polyline: 'LWPOLYLINE,POLYLINE',
  line: 'LINE',
  circle: 'CIRCLE',
  arc: 'ARC',
  all: '*',
  layer: '*',
  handle: '*',
  entity: '*',
};

const TARGET_TO_QSELECT_NAME: Record<string, string> = {
  block: 'Block Reference',
  text: 'Text / MText',
  dimension: 'Dimension',
  mleader: 'Multileader',
  hatch: 'Hatch',
  polyline: 'Polyline',
  line: 'Line',
  circle: 'Circle',
  arc: 'Arc',
  layer: 'Layer',
  handle: 'Handle',
  entity: 'Entity',
  all: 'Multiple',
};

function sanitizeLispString(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').trim();
}

function buildWildcardFilter(query: string, matchMode: string): string {
  const q = query.trim();
  if (!q) return '';
  if (matchMode === 'exact') return q;
  if (q.includes('*') || q.includes('?')) return q;
  return `*${q}*`;
}

function resolveDxfEntityType(searchTarget: string, entityType?: string): string {
  const t = String(searchTarget || 'block').toLowerCase();
  if (t === 'entity' && entityType && entityType !== 'ALL') {
    const map: Record<string, string> = {
      BLOCK: 'INSERT',
      POLYLINE: 'LWPOLYLINE,POLYLINE',
      LINE: 'LINE',
      CIRCLE: 'CIRCLE',
      ARC: 'ARC',
      TEXT: 'TEXT,MTEXT',
      HATCH: 'HATCH',
      DIMENSION: 'DIMENSION',
      MLEADER: 'MULTILEADER',
    };
    return map[entityType.toUpperCase()] || '*';
  }
  return TARGET_TO_DXF_TYPE[t] || '*';
}

export function buildSsgetFilterExpression(cfg: Record<string, any>): string {
  const searchTarget = String(cfg.searchTarget || 'block').toLowerCase();
  const query = String(cfg.query || '').trim();
  const matchMode = String(cfg.matchMode || 'contains');
  const layer = String(cfg.layer || '').trim();
  const entityType = String(cfg.entityType || 'ALL');
  const pattern = buildWildcardFilter(query, matchMode);

  const clauses: string[] = [];
  const dxfType = resolveDxfEntityType(searchTarget, entityType);
  if (dxfType && dxfType !== '*') {
    clauses.push(`(0 . "${sanitizeLispString(dxfType)}")`);
  }

  if (searchTarget === 'block' && pattern) {
    clauses.push(`(2 . "${sanitizeLispString(pattern)}")`);
  } else if (searchTarget === 'hatch' && pattern) {
    clauses.push(`(2 . "${sanitizeLispString(pattern)}")`);
  } else if ((searchTarget === 'text' || searchTarget === 'dimension' || searchTarget === 'mleader') && pattern) {
    clauses.push(`(1 . "${sanitizeLispString(pattern)}")`);
  } else if (searchTarget === 'layer' && pattern) {
    clauses.push(`(8 . "${sanitizeLispString(pattern)}")`);
  } else if (searchTarget === 'handle' && query) {
    clauses.push(`(5 . "${sanitizeLispString(query)}")`);
  }

  if (layer && searchTarget !== 'layer') {
    clauses.push(`(8 . "${sanitizeLispString(layer)}")`);
  }

  if (clauses.length === 0) {
    return '(ssget "_X")';
  }
  return `(ssget "_X" '(${clauses.join(' ')}))`;
}

export function extractPreferredNativeTools(rawText: string): NativeSearchTool[] {
  const s = String(rawText || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  const tools: NativeSearchTool[] = [];
  if (/\b(?:_?qselect|selection\s+rapide)\b/.test(s)) tools.push('qselect');
  if (/\b(?:_?find|rechercher\s+texte)\b/.test(s)) tools.push('find');
  if (/\b(?:_?-?layer|calque\s+natif)\b/.test(s)) tools.push('layer');
  if (/\b(?:_?color|_?chprop|couleur\s+native)\b/.test(s)) tools.push('color');
  if (/\b(?:autolisp|lisp|ssget)\b/.test(s)) tools.push('lisp');
  return Array.from(new Set(tools));
}

export function compileSearchNodeToNativeChain(
  cfg: Record<string, any>,
  options: {
    downstreamNodes?: WorkflowNode[];
    includeHighlight?: boolean;
    includeZoom?: boolean;
  } = {}
): CompiledNativeChain {
  const searchTarget = String(cfg.searchTarget || 'block').toLowerCase();
  const query = String(cfg.query || '').trim();
  const matchMode = String(cfg.matchMode || 'contains');
  const layer = String(cfg.layer || '').trim();
  const nativeTargetLayer = String(cfg.nativeTargetLayer || '').trim();
  const nativeColor = String(cfg.nativeColor || '').trim();
  const preferred: NativeSearchTool[] = Array.isArray(cfg.preferredNativeTools)
    ? cfg.preferredNativeTools
    : [];
  const executionMode = (String(cfg.nativeExecutionMode || 'hybrid') as NativeExecutionMode);
  const pattern = buildWildcardFilter(query, matchMode);
  const ssgetFilter = buildSsgetFilterExpression(cfg);
  const qselectType = TARGET_TO_QSELECT_NAME[searchTarget] || 'Multiple';

  const steps: CadNativeActionStep[] = [];
  const lispLines: string[] = [
    ';; Chaîne native AutoCAD générée automatiquement',
    `(setq ss ${ssgetFilter})`,
  ];

  // 1. Primary native selection/search step (_FIND, _QSELECT, and/or LISP)
  const useFind =
    preferred.includes('find') ||
    (Boolean(query) && ['text', 'dimension', 'mleader'].includes(searchTarget));
  const useQSelect =
    preferred.includes('qselect') || (!useFind && executionMode !== 'native_lisp');
  const useLisp =
    preferred.includes('lisp') || executionMode === 'native_lisp';

  if (useFind) {
    steps.push({
      id: 'step_find',
      kind: 'find',
      command: '_FIND',
      argsText: query,
      label: query ? `Recherche texte (_FIND « ${query} »)` : 'Recherche texte (_FIND)',
      codePreview: query ? `_FIND "${query}"` : '_FIND',
      selectionMode: 'none',
      outputCaptureMode: 'modified',
    });
    lispLines.push(
      `(if ss (progn (sssetfirst nil ss) (princ (strcat "\\n[KJL _FIND] " (itoa (sslength ss)) " objet(s) trouvé(s)."))) (princ "\\n[KJL _FIND] Aucun résultat."))`
    );
  }

  if (useQSelect) {
    const qDesc = pattern ? `${qselectType} ≈ ${pattern}` : qselectType;
    steps.push({
      id: 'step_qselect',
      kind: 'qselect',
      command: '_QSELECT',
      argsText: `${qselectType}${pattern ? `\n${pattern}` : ''}`,
      label: `Sélection rapide (_QSELECT)`,
      codePreview: `_QSELECT [${qDesc}]${layer && searchTarget !== 'layer' ? ` · Layer=${layer}` : ''}`,
      selectionMode: 'none',
      outputCaptureMode: 'modified',
    });
    if (!useFind) {
      lispLines.push(
        `(if ss (progn (sssetfirst nil ss) (princ (strcat "\\n[KJL _QSELECT] " (itoa (sslength ss)) " objet(s) sélectionné(s)."))) (princ "\\n[KJL _QSELECT] Aucun résultat."))`
      );
    }
  }

  if (useLisp) {
    steps.push({
      id: 'step_lisp',
      kind: 'lisp',
      command: '(ssget)',
      argsText: ssgetFilter,
      label: 'Filtre AutoLISP (ssget)',
      codePreview: `(setq ss ${ssgetFilter})`,
      selectionMode: 'none',
      outputCaptureMode: 'modified',
    });
    if (!useFind && !useQSelect) {
      lispLines.push('(if ss (sssetfirst nil ss))');
    }
  }

  // 2. Native _LAYER step when searching a layer, specifying nativeTargetLayer, or explicitly requested
  const downstreamLayerNode = (options.downstreamNodes || []).find(
    (n) =>
      n.type === 'action_create_layer' ||
      (n.type === 'action_batch_modify' && String(n.config?.layer || '').trim())
  );
  const resolvedLayer =
    nativeTargetLayer ||
    String(downstreamLayerNode?.config?.layerName || downstreamLayerNode?.config?.layer || '').trim() ||
    (searchTarget === 'layer' ? query : '');

  if (resolvedLayer && (preferred.includes('layer') || Boolean(nativeTargetLayer) || searchTarget === 'layer')) {
    const isSetOrMake = Boolean(nativeTargetLayer);
    const layerArgs = isSetOrMake
      ? `_M\n${resolvedLayer}\n${nativeColor && /^\d+$/.test(nativeColor) ? `_C\n${nativeColor}\n${resolvedLayer}\n` : ''}`
      : `_T\n${resolvedLayer}\n_ON\n${resolvedLayer}\n`;
    steps.push({
      id: 'step_layer',
      kind: 'layer',
      command: '_.-LAYER',
      argsText: `${layerArgs}`,
      label: isSetOrMake ? `Calque actif (_.-LAYER ${resolvedLayer})` : `Vérifier calque (_.-LAYER ${resolvedLayer})`,
      codePreview: isSetOrMake
        ? `_.-LAYER _M "${resolvedLayer}"`
        : `_.-LAYER _T "${resolvedLayer}" _ON "${resolvedLayer}"`,
      selectionMode: 'none',
      outputCaptureMode: 'upstream',
      mutating: isSetOrMake,
    });
    if (isSetOrMake) {
      lispLines.push(`(command "_.-LAYER" "_M" "${sanitizeLispString(resolvedLayer)}" "")`);
      lispLines.push(`(if ss (command "_.CHPROP" ss "" "_LA" "${sanitizeLispString(resolvedLayer)}" ""))`);
    }
  }

  // 3. Native _COLOR / _.CHPROP step when nativeColor set, explicitly requested, or color downstream
  const downstreamColorNode = (options.downstreamNodes || []).find(
    (n) =>
      n.type === 'action_colorize_blocks' ||
      (n.type === 'action_batch_modify' && String(n.config?.color || '').trim())
  );
  const resolvedColor =
    nativeColor || String(downstreamColorNode?.config?.color || '').trim();

  if (resolvedColor && (preferred.includes('color') || Boolean(nativeColor) || Boolean(downstreamColorNode))) {
    const colorLabel = formatCadColorLabel(resolvedColor);
    const isAci = /^\d+$/.test(resolvedColor);
    const chpropColor = isAci ? resolvedColor : resolvedColor;
    steps.push({
      id: 'step_color',
      kind: 'color',
      command: '_.CHPROP',
      argsText: `_P\n\n_C\n${chpropColor}\n`,
      label: `Couleur native (_COLOR ${colorLabel})`,
      codePreview: isAci ? `_.CHPROP _P "" _C ${chpropColor} ""` : `_COLOR ${chpropColor}`,
      selectionMode: 'pickfirst',
      outputCaptureMode: 'modified',
      mutating: Boolean(nativeColor),
    });
    if (isAci) {
      lispLines.push(`(if ss (command "_.CHPROP" ss "" "_C" "${chpropColor}" ""))`);
    }
  }

  // 4. Optional live visual steps (highlight / zoom)
  const shouldHighlight = options.includeHighlight ?? Boolean(cfg.highlightInCad);
  if (shouldHighlight) {
    steps.push({
      id: 'step_highlight',
      kind: 'highlight',
      command: '_.SELECT',
      argsText: '',
      label: 'Surbrillance temps réel',
      codePreview: '(sssetfirst nil ss)',
      selectionMode: 'pickfirst',
      outputCaptureMode: 'upstream',
    });
  }

  const shouldZoom = options.includeZoom ?? Boolean(cfg.zoomFirst);
  if (shouldZoom) {
    steps.push({
      id: 'step_zoom',
      kind: 'zoom',
      command: '_.ZOOM',
      argsText: '_O',
      label: 'Zoom sur résultat',
      codePreview: '(command "_.ZOOM" "_O" ss "")',
      selectionMode: 'pickfirst',
      outputCaptureMode: 'upstream',
    });
    lispLines.push('(if ss (command "_.ZOOM" "_O" ss ""))');
  }

  lispLines.push('(princ)');

  const summaryBadges = steps.map((st) => {
    switch (st.kind) {
      case 'qselect':
        return '_QSELECT';
      case 'find':
        return '_FIND';
      case 'layer':
        return '_LAYER';
      case 'color':
        return '_COLOR';
      case 'lisp':
        return 'LISP';
      case 'highlight':
        return 'SURBRILLANCE';
      case 'zoom':
        return 'ZOOM';
      default:
        return st.command;
    }
  });

  return {
    steps,
    lispScript: lispLines.join('\n'),
    ssgetFilter,
    summaryBadges: Array.from(new Set(summaryBadges)),
  };
}

export function initNativeStepFeedback(steps: CadNativeActionStep[]): NativeStepFeedback[] {
  return steps.map((st) => ({
    id: st.id,
    command: st.command,
    label: st.label,
    status: 'pending',
  }));
}
