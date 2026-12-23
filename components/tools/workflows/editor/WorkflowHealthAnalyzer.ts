import type { WorkflowDefinition, WorkflowNode, WorkflowNodeType } from '../workflowTypes';
import { extractReferencedVarNames } from './WorkflowVariables';

export type HealthSeverity = 'error' | 'warning' | 'info';

export interface WorkflowHealthIssue {
  id: string;
  severity: HealthSeverity;
  code: string;
  message: string;
  nodeId?: string;
  nodeLabel?: string;
  suggestion?: string;
}

export interface WorkflowHealthReport {
  score: number;
  errors: number;
  warnings: number;
  infos: number;
  issues: WorkflowHealthIssue[];
}

const DESTRUCTIVE_TYPES = new Set<WorkflowNodeType>([
  'action_drawing_cleanup',
  'action_purge_blocks',
  'action_replace_blocks',
  'action_clear_highlights',
]);

function isDestructiveNode(node: WorkflowNode): boolean {
  if (DESTRUCTIVE_TYPES.has(node.type)) return true;
  if (
    node.type === 'action_transform_handles' &&
    ['erase', 'mirror'].includes(String(node.config?.transformMode || ''))
  ) {
    return true;
  }
  if (node.type === 'action_cad_command') {
    const cmd = String(node.config?.command || '').toUpperCase();
    return /ERASE|PURGE|OVERKILL|AUDIT|MIRROR|EXPLODE|BURST|DELETE/.test(cmd);
  }
  return false;
}

export function analyzeWorkflowHealth(workflow: WorkflowDefinition): WorkflowHealthReport {
  const issues: WorkflowHealthIssue[] = [];
  const nodes = workflow.nodes || [];
  const edges = workflow.edges || [];
  const nodeMap = new Map<string, WorkflowNode>(nodes.map((n) => [n.id, n]));
  const definedVarNames = new Set(
    (workflow.variables || []).map((v) => v.name.toLowerCase())
  );

  if (nodes.length === 0) {
    return {
      score: 100,
      errors: 0,
      warnings: 0,
      infos: 1,
      issues: [
        {
          id: 'empty_graph',
          severity: 'info',
          code: 'EMPTY',
          message: 'Le graphe est vide.',
          suggestion: 'Ajoutez un nœud Source ou utilisez la barre NLP / palette Ctrl+K.',
        },
      ],
    };
  }

  const incoming = new Map<string, typeof edges>();
  const outgoing = new Map<string, typeof edges>();
  for (const n of nodes) {
    incoming.set(n.id, []);
    outgoing.set(n.id, []);
  }
  for (const e of edges) {
    if (!nodeMap.has(e.source) || !nodeMap.has(e.target)) {
      issues.push({
        id: `dangling_edge_${e.id}`,
        severity: 'error',
        code: 'DANGLING_EDGE',
        message: 'Une liaison référence un nœud inexistant.',
        suggestion: 'Supprimez ou reconnectez cette liaison.',
      });
      continue;
    }
    outgoing.get(e.source)!.push(e);
    incoming.get(e.target)!.push(e);
  }

  // 1. Cycle detection (DFS 3-color)
  const color = new Map<string, 0 | 1 | 2>();
  const reportedCycleNodes = new Set<string>();
  const visit = (id: string) => {
    color.set(id, 1);
    for (const e of outgoing.get(id) || []) {
      const state = color.get(e.target) || 0;
      if (state === 1 && !reportedCycleNodes.has(e.target)) {
        reportedCycleNodes.add(e.target);
        const tgt = nodeMap.get(e.target);
        issues.push({
          id: `cycle_${e.target}`,
          severity: 'error',
          code: 'CYCLE',
          message: `Boucle circulaire détectée vers « ${tgt?.label || e.target} ».`,
          nodeId: e.target,
          nodeLabel: tgt?.label,
          suggestion: 'Supprimez le lien de retour pour éviter une exécution incohérente.',
        });
      } else if (state === 0) {
        visit(e.target);
      }
    }
    color.set(id, 2);
  };
  for (const n of nodes) {
    if ((color.get(n.id) || 0) === 0) visit(n.id);
  }

  // 2. Per-node structural & config checks
  for (const n of nodes) {
    if (n.disabled) continue;
    const isSource = n.type.startsWith('source_');
    const inList = incoming.get(n.id) || [];
    const outList = outgoing.get(n.id) || [];
    const cfg = n.config || {};

    if (!isSource && inList.length === 0) {
      issues.push({
        id: `no_input_${n.id}`,
        severity: 'warning',
        code: 'NO_INPUT',
        message: `« ${n.label} » n’a aucune entrée amont.`,
        nodeId: n.id,
        nodeLabel: n.label,
        suggestion: 'Connectez une Source ou une étape précédente.',
      });
    }

    if (nodes.length > 1 && inList.length === 0 && outList.length === 0) {
      issues.push({
        id: `orphan_${n.id}`,
        severity: 'info',
        code: 'ORPHAN',
        message: `« ${n.label} » est isolé du reste du pipeline.`,
        nodeId: n.id,
        nodeLabel: n.label,
        suggestion: 'Reliez-le au flux ou supprimez-le s’il est inutile.',
      });
    }

    if (n.type === 'logic_condition') {
      const hasTrue = outList.some((e) => e.sourcePort === 'true');
      const hasFalse = outList.some((e) => e.sourcePort === 'false');
      if (!hasTrue && !hasFalse) {
        issues.push({
          id: `cond_empty_${n.id}`,
          severity: 'warning',
          code: 'COND_EMPTY',
          message: `La condition « ${n.label} » n’a aucune branche connectée.`,
          nodeId: n.id,
          nodeLabel: n.label,
          suggestion: 'Reliez le port Oui et/ou Non.',
        });
      }
    }

    if (n.type === 'source_manual_handles' && !String(cfg.handlesText || '').trim()) {
      issues.push({
        id: `empty_handles_${n.id}`,
        severity: 'error',
        code: 'EMPTY_HANDLES',
        message: `« ${n.label} » ne contient aucun handle.`,
        nodeId: n.id,
        nodeLabel: n.label,
        suggestion: 'Saisissez au moins un handle hexadécimal (ex: 2B4F).',
      });
    }

    if (n.type === 'action_replace_blocks' && !String(cfg.targetBlockName || '').trim()) {
      issues.push({
        id: `missing_target_blk_${n.id}`,
        severity: 'error',
        code: 'MISSING_TARGET',
        message: `« ${n.label} » n’a pas de bloc cible défini.`,
        nodeId: n.id,
        nodeLabel: n.label,
        suggestion: 'Choisissez le bloc de remplacement dans l’inspecteur.',
      });
    }

    if (n.type === 'action_cad_command' && !String(cfg.command || '').trim()) {
      issues.push({
        id: `missing_cmd_${n.id}`,
        severity: 'error',
        code: 'MISSING_CMD',
        message: `« ${n.label} » n’a aucune commande AutoCAD définie.`,
        nodeId: n.id,
        nodeLabel: n.label,
        suggestion: 'Renseignez une commande (ex: _.REGENALL ou _QSELECT).',
      });
    }

    if (n.type === 'action_cad_script' && !String(cfg.scriptText || '').trim()) {
      issues.push({
        id: `missing_script_${n.id}`,
        severity: 'error',
        code: 'MISSING_SCRIPT',
        message: `« ${n.label} » a un script LISP vide.`,
        nodeId: n.id,
        nodeLabel: n.label,
        suggestion: 'Ajoutez au moins une instruction AutoCAD ou AutoLISP.',
      });
    }

    if (n.type === 'source_search_cad') {
      const target = String(cfg.searchTarget || 'block');
      const query = String(cfg.query || '').trim();
      const layer = String(cfg.layer || '').trim();
      if (target === 'handle' && !query) {
        issues.push({
          id: `search_handle_empty_${n.id}`,
          severity: 'warning',
          code: 'EMPTY_HANDLE_QUERY',
          message: `« ${n.label} » cible Handle sans identifiant.`,
          nodeId: n.id,
          nodeLabel: n.label,
          suggestion: 'Renseignez un handle ou un motif (ex: 2B*).',
        });
      }
      if (target === 'all' && !query && !layer) {
        issues.push({
          id: `search_wide_${n.id}`,
          severity: 'info',
          code: 'WIDE_SEARCH',
          message: `« ${n.label} » parcourt tout le dessin sans filtre.`,
          nodeId: n.id,
          nodeLabel: n.label,
          suggestion: 'Ajoutez un mot-clé, un type ou un calque pour accélérer.',
        });
      }
    }

    // Safety check: destructive action with no direct upstream validation pause
    if (isDestructiveNode(n) && inList.length > 0) {
      const hasPauseBefore = inList.some((e) => nodeMap.get(e.source)?.type === 'logic_pause');
      if (!hasPauseBefore) {
        issues.push({
          id: `risk_no_pause_${n.id}`,
          severity: 'warning',
          code: 'UNPROTECTED_DESTRUCTIVE',
          message: `Action sensible « ${n.label} » sans Validation Manuelle juste avant.`,
          nodeId: n.id,
          nodeLabel: n.label,
          suggestion: 'Ajoutez « Validation Manuelle » avant de lancer en mode AutoCAD Réel.',
        });
      }
    }

    // Variable reference check: flag ${var} / {{var}} not defined in workflow.variables
    const missingVars = new Set<string>();
    for (const val of Object.values(cfg)) {
      for (const ref of extractReferencedVarNames(val)) {
        if (!definedVarNames.has(ref.toLowerCase())) missingVars.add(ref);
      }
    }
    for (const ref of missingVars) {
      issues.push({
        id: `missing_var_${n.id}_${ref}`,
        severity: 'warning',
        code: 'UNDEFINED_VAR',
        message: `Variable \${${ref}} introuvable dans « ${n.label} ».`,
        nodeId: n.id,
        nodeLabel: n.label,
        suggestion: `Créez la variable « ${ref} » dans le panneau Variables ({x}).`,
      });
    }
  }

  // 3. Check if workflow has no source at all
  if (!nodes.some((n) => n.type.startsWith('source_') && !n.disabled)) {
    issues.push({
      id: 'no_source_global',
      severity: 'info',
      code: 'NO_SOURCE',
      message: 'Aucun nœud Source actif dans ce pipeline.',
      suggestion: 'Ajoutez une Source (Requête, Chercher dans AutoCAD ou Sélection) si vous traitez des entités.',
    });
  }

  const errors = issues.filter((i) => i.severity === 'error').length;
  const warnings = issues.filter((i) => i.severity === 'warning').length;
  const infos = issues.filter((i) => i.severity === 'info').length;
  const score = Math.max(0, Math.min(100, 100 - errors * 25 - warnings * 8 - infos * 2));

  return { score, errors, warnings, infos, issues };
}
