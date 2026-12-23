import { compileSearchNodeToNativeChain } from '../prompt/CadNativeChainCompiler';
import type { WorkflowDefinition, WorkflowNode } from '../workflowTypes';

function sanitizeLispStr(val: string): string {
  return String(val || '').replace(/\\/g, '\\\\').replace(/"/g, '\\"').trim();
}

function computeOrder(workflow: WorkflowDefinition): WorkflowNode[] {
  const nodeMap = new Map<string, WorkflowNode>(workflow.nodes.map((n) => [n.id, n]));
  const inDegree = new Map<string, number>();
  const outgoing = new Map<string, string[]>();
  for (const n of workflow.nodes) {
    inDegree.set(n.id, 0);
    outgoing.set(n.id, []);
  }
  for (const e of workflow.edges) {
    if (nodeMap.has(e.source) && nodeMap.has(e.target)) {
      outgoing.get(e.source)!.push(e.target);
      inDegree.set(e.target, (inDegree.get(e.target) || 0) + 1);
    }
  }
  const queue = workflow.nodes
    .filter((n) => (inDegree.get(n.id) || 0) === 0)
    .sort((a, b) => a.x - b.x || a.y - b.y)
    .map((n) => n.id);

  const ordered: WorkflowNode[] = [];
  const seen = new Set<string>();
  while (queue.length > 0) {
    const id = queue.shift()!;
    if (seen.has(id)) continue;
    seen.add(id);
    const node = nodeMap.get(id);
    if (node) ordered.push(node);
    for (const nextId of outgoing.get(id) || []) {
      const deg = (inDegree.get(nextId) || 1) - 1;
      inDegree.set(nextId, deg);
      if (deg === 0) queue.push(nextId);
    }
  }
  for (const n of workflow.nodes) {
    if (!seen.has(n.id)) ordered.push(n);
  }
  return ordered;
}

export function exportWorkflowToLisp(workflow: WorkflowDefinition): string {
  const ordered = computeOrder(workflow).filter((n) => !n.disabled);
  const safeFnName =
    'KJL_WF_' +
    (workflow.name || 'RUN')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 28);

  const lines: string[] = [
    ';; =====================================================================',
    `;; KJL Workflows Studio — Export AutoLISP`,
    `;; Pipeline : ${workflow.name}`,
    `;; Étapes   : ${ordered.length}`,
    `;; Généré   : ${new Date().toISOString()}`,
    ';; Usage    : Charger via _APPLOAD puis lancer C:' + safeFnName,
    ';; =====================================================================',
    '',
    `(defun c:${safeFnName} ( / ss)`,
    '  (vl-load-com)',
    '  (setq ss nil)',
    '  (princ "\\n[KJL] Démarrage du pipeline...")',
  ];

  ordered.forEach((node, idx) => {
    const cfg = node.config || {};
    lines.push('');
    lines.push(`  ;; ${idx + 1}. [${node.type}] ${node.label}`);

    switch (node.type) {
      case 'source_search_cad': {
        const compiled = compileSearchNodeToNativeChain(cfg);
        lines.push(`  (setq ss ${compiled.ssgetFilter})`);
        lines.push('  (if ss (sssetfirst nil ss))');
        if (cfg.nativeTargetLayer) {
          const lyr = sanitizeLispStr(String(cfg.nativeTargetLayer));
          lines.push(`  (command "_.-LAYER" "_M" "${lyr}" "")`);
          lines.push(`  (if ss (command "_.CHPROP" ss "" "_LA" "${lyr}" ""))`);
        }
        if (cfg.nativeColor && /^\d+$/.test(String(cfg.nativeColor))) {
          lines.push(`  (if ss (command "_.CHPROP" ss "" "_C" "${String(cfg.nativeColor)}" ""))`);
        }
        if (cfg.zoomFirst) {
          lines.push('  (if ss (command "_.ZOOM" "_O" ss ""))');
        }
        break;
      }
      case 'source_query_entities': {
        const clauses: string[] = [];
        const et = String(cfg.entityType || 'ALL').toUpperCase();
        const dxfMap: Record<string, string> = {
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
        if (et !== 'ALL' && dxfMap[et]) clauses.push(`(0 . "${dxfMap[et]}")`);
        if (String(cfg.layer || '').trim()) clauses.push(`(8 . "${sanitizeLispStr(String(cfg.layer))}")`);
        if (String(cfg.blockName || '').trim()) clauses.push(`(2 . "${sanitizeLispStr(String(cfg.blockName))}")`);
        lines.push(clauses.length ? `  (setq ss (ssget "_X" '(${clauses.join(' ')})))` : '  (setq ss (ssget "_X"))');
        lines.push('  (if ss (sssetfirst nil ss))');
        break;
      }
      case 'action_create_layer': {
        const name = sanitizeLispStr(String(cfg.layerName || 'KJL_STANDARD'));
        const col = String(cfg.color || '3');
        lines.push(`  (command "_.-LAYER" "_M" "${name}"${/^\d+$/.test(col) ? ` "_C" "${col}" "${name}"` : ''} "")`);
        break;
      }
      case 'action_batch_modify': {
        if (String(cfg.layer || '').trim()) {
          const lyr = sanitizeLispStr(String(cfg.layer));
          lines.push(`  (if ss (command "_.CHPROP" ss "" "_LA" "${lyr}" ""))`);
        }
        if (String(cfg.color || '').trim() && /^\d+$/.test(String(cfg.color))) {
          lines.push(`  (if ss (command "_.CHPROP" ss "" "_C" "${String(cfg.color)}" ""))`);
        }
        break;
      }
      case 'action_colorize_blocks': {
        const col = String(cfg.color || '30');
        if (/^\d+$/.test(col)) {
          lines.push(`  (if ss (command "_.CHPROP" ss "" "_C" "${col}" ""))`);
        } else {
          lines.push(`  ;; Couleur RGB/spéciale (${col}) — gérée par KJL Studio`);
        }
        break;
      }
      case 'action_drawing_cleanup': {
        if (cfg.audit !== false) lines.push('  (command "_.AUDIT" "_Y")');
        if (cfg.purge !== false) lines.push('  (command "_.-PURGE" "_A" "*" "_N")');
        break;
      }
      case 'action_cad_command': {
        const cmd = sanitizeLispStr(String(cfg.command || ''));
        if (cmd) {
          const args = String(cfg.argsText || '')
            .split('\n')
            .map((a) => a.trim())
            .filter(Boolean)
            .map((a) => (a === '<ENTER>' ? '""' : a === '<SELECTION>' ? 'ss' : `"${sanitizeLispStr(a)}"`));
          lines.push(`  (command "${cmd}"${args.length ? ' ' + args.join(' ') : ''})`);
        }
        break;
      }
      case 'action_cad_script': {
        const rawLines = String(cfg.scriptText || '').split('\n').filter((l) => l.trim());
        for (const rl of rawLines) {
          lines.push(`  ${rl}`);
        }
        break;
      }
      case 'output_zoom_entities': {
        lines.push('  (if ss (command "_.ZOOM" "_O" ss "") (command "_.ZOOM" "_E"))');
        break;
      }
      default: {
        lines.push(`  ;; Étape API KJL Studio : ${node.type}`);
        break;
      }
    }
  });

  lines.push('');
  lines.push('  (princ "\\n[KJL] Pipeline terminé.")');
  lines.push('  (princ)');
  lines.push(')');
  lines.push(`(princ "\\nCommande chargée : ${safeFnName}")`);
  lines.push('(princ)');

  return lines.join('\n');
}

export function exportWorkflowLogsToCsv(
  logs: Array<{
    timestamp: string;
    nodeLabel: string;
    status: string;
    durationMs?: number;
    count?: number;
    message: string;
    detail?: string;
    isDryRun?: boolean;
  }>
): string {
  const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const header = ['Horodatage', 'Mode', 'Nœud', 'Statut', 'Durée (ms)', 'Éléments', 'Message', 'Détail'].join(';');
  const rows = logs.map((l) =>
    [
      esc(l.timestamp),
      esc(l.isDryRun ? 'Simulation' : 'AutoCAD Réel'),
      esc(l.nodeLabel),
      esc(l.status),
      esc(typeof l.durationMs === 'number' ? l.durationMs : ''),
      esc(typeof l.count === 'number' ? l.count : ''),
      esc(l.message),
      esc(l.detail || ''),
    ].join(';')
  );
  return [header, ...rows].join('\r\n');
}
