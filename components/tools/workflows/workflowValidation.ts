import { defaultNodeDescriptorRegistry } from './registry/NodeDescriptorRegistry';
import { CAD_COMMAND_PRESETS } from './workflowTemplates';
import type { WorkflowDefinition, WorkflowNode, WorkflowNodeType } from './workflowTypes';

export type WorkflowIssueSeverity = 'error' | 'warning' | 'info';

export interface WorkflowPreflightIssue {
  code: string;
  severity: WorkflowIssueSeverity;
  message: string;
  nodeId?: string;
  nodeLabel?: string;
}

export interface WorkflowPreflightReport {
  issues: WorkflowPreflightIssue[];
  errorCount: number;
  warningCount: number;
  infoCount: number;
  riskyNodeCount: number;
  canRun: boolean;
}

export interface WorkflowValidationOptions {
  includeLiveRiskWarnings?: boolean;
}

const commandPresets = new Map(CAD_COMMAND_PRESETS.map((preset) => [preset.id, preset]));

function isRiskyNode(node: WorkflowNode): boolean {
  const config = node.config || {};
  switch (node.type) {
    case 'action_cad_script': {
      const script = String(config.scriptText || '').trim().toUpperCase().replace(/^_?\./, '');
      // Only a single, non-mutating command is exempt. Any additional command
      // or AutoLISP expression is treated as executable user code.
      return Boolean(script) && !['REGEN', 'REGENALL', 'ZOOM'].includes(script);
    }
    case 'action_cad_command': {
      const command = String(config.command || '').trim();
      const preset = commandPresets.get(String(config.presetId || ''));
      if (preset?.risk === 'destructive' || preset?.risk === 'interactive') return Boolean(command);
      // A preset's safety annotation applies only while the configured command
      // still matches that preset. Customized/unknown commands require review.
      if (preset?.risk === 'safe' && command.toUpperCase() === preset.command.trim().toUpperCase()) return false;
      return Boolean(command);
    }
    case 'action_batch_modify':
    case 'action_create_layer':
    case 'action_colorize_blocks':
    case 'action_drawing_cleanup':
    case 'action_purge_blocks':
    case 'action_replace_blocks':
    case 'action_transform_handles':
    case 'action_distribute_polyline':
    case 'action_sync_takeoff_mleaders':
    case 'action_edit_attributes':
    case 'output_cad_table':
      return node.type !== 'action_drawing_cleanup' ||
        Boolean(config.fixErrors || config.overkill || config.purge || config.purgeEmpty);
    default:
      return false;
  }
}

function getNodeLabel(node: WorkflowNode): string {
  return String(node.label || node.type || 'Étape sans nom');
}

/**
 * Validate workflow structure and catch high-risk live actions before the runner
 * starts. This intentionally has no AutoCAD side effects and is safe to run on
 * imported JSON and in dry-run mode.
 */
export function validateWorkflow(
  workflow: WorkflowDefinition,
  options: WorkflowValidationOptions = {}
): WorkflowPreflightReport {
  const issues: WorkflowPreflightIssue[] = [];
  const nodes = Array.isArray(workflow?.nodes) ? workflow.nodes : [];
  const edges = Array.isArray(workflow?.edges) ? workflow.edges : [];
  const byId = new Map<string, WorkflowNode>();
  const descriptors = new Map<string, ReturnType<typeof defaultNodeDescriptorRegistry.get>>();
  const incoming = new Map<string, string[]>();
  const outgoing = new Map<string, string[]>();
  const seenNodeIds = new Set<string>();
  const seenEdgeIds = new Set<string>();
  const validEdges: typeof edges = [];
  let riskyNodeCount = 0;

  const add = (
    code: string,
    severity: WorkflowIssueSeverity,
    message: string,
    node?: WorkflowNode
  ) => {
    issues.push({
      code,
      severity,
      message,
      ...(node ? { nodeId: node.id, nodeLabel: getNodeLabel(node) } : {}),
    });
  };

  if (nodes.length === 0) {
    add('empty-workflow', 'error', 'Le workflow ne contient aucune étape.');
  }

  for (const node of nodes) {
    const id = String(node?.id || '').trim();
    if (!id) {
      add('missing-node-id', 'error', 'Une étape n’a pas d’identifiant valide.', node);
      continue;
    }
    if (seenNodeIds.has(id)) {
      add('duplicate-node-id', 'error', `Identifiant d’étape dupliqué : ${id}.`, node);
      continue;
    }
    seenNodeIds.add(id);
    byId.set(id, node);
    incoming.set(id, []);
    outgoing.set(id, []);

    const descriptor = defaultNodeDescriptorRegistry.get(node.type as WorkflowNodeType);
    descriptors.set(id, descriptor);
    if (!descriptor) {
      add('unknown-node-type', 'error', `Type d’étape inconnu : ${String(node.type)}.`, node);
      continue;
    }

    if (node.disabled) continue;
    const config = node.config || {};
    if (node.type === 'action_cad_command' && !String(config.command || '').trim()) {
      add('missing-command', 'error', 'La commande AutoCAD est vide.', node);
    }
    if (node.type === 'action_cad_script' && !String(config.scriptText || '').trim()) {
      add('missing-script', 'error', 'Le script AutoCAD/LISP est vide.', node);
    }
    if (node.type === 'source_manual_handles' && !String(config.handlesText || '').trim()) {
      add('missing-handles', 'error', 'Aucun handle n’est saisi dans cette source.', node);
    }
    if (node.type === 'action_replace_blocks' && !String(config.targetBlockName || '').trim()) {
      add('missing-target-block', 'error', 'Le bloc cible du remplacement n’est pas renseigné.', node);
    }

    if (options.includeLiveRiskWarnings && isRiskyNode(node)) {
      riskyNodeCount++;
      add(
        'risky-action',
        'info',
        'Cette étape peut modifier ou créer des éléments AutoCAD, ou exécuter du code AutoCAD. Une confirmation globale sera demandée avant le lancement réel.',
        node
      );
    }
  }

  for (const edge of edges) {
    const edgeId = String(edge?.id || '').trim();
    if (!edgeId) {
      add('missing-edge-id', 'error', 'Un lien n’a pas d’identifiant valide.');
    } else if (seenEdgeIds.has(edgeId)) {
      add('duplicate-edge-id', 'error', `Identifiant de lien dupliqué : ${edgeId}.`);
    } else {
      seenEdgeIds.add(edgeId);
    }

    const source = byId.get(String(edge?.source || ''));
    const target = byId.get(String(edge?.target || ''));
    if (!source || !target) {
      add('dangling-edge', 'error', 'Un lien pointe vers une étape absente.');
      continue;
    }
    if (source.id === target.id) {
      add('self-edge', 'error', `« ${getNodeLabel(source)} » est reliée à elle-même.`, source);
      continue;
    }

    const sourceDescriptor = descriptors.get(source.id);
    const targetDescriptor = descriptors.get(target.id);
    const validSourcePort = sourceDescriptor?.outputs.some((port) => port.id === edge.sourcePort);
    if (!validSourcePort) {
      add('invalid-source-port', 'error', `Le port « ${String(edge.sourcePort)} » n’existe pas sur « ${getNodeLabel(source)} ».`, source);
      continue;
    }
    if (edge.targetPort !== 'in' || !targetDescriptor?.hasInput) {
      add('invalid-target-port', 'error', `« ${getNodeLabel(target)} » n’accepte pas ce port d’entrée.`, target);
      continue;
    }

    validEdges.push(edge);
    incoming.get(target.id)?.push(source.id);
    outgoing.get(source.id)?.push(target.id);
  }

  // The runner supports explicit cycles only when their feedback edge returns
  // to a `logic_foreach` node. Remove those feedback edges for DAG validation;
  // every other cycle is invalid and must block execution.
  const loopBackEdgeIds = new Set<string>();
  for (const edge of validEdges) {
    const loopNode = byId.get(edge.target);
    if (loopNode?.type !== 'logic_foreach') continue;
    const visited = new Set<string>([loopNode.id]);
    const search = [loopNode.id];
    let sourceIsInLoopBody = false;
    while (search.length > 0 && !sourceIsInLoopBody) {
      const current = search.shift()!;
      for (const next of outgoing.get(current) || []) {
        if (next === edge.source) {
          sourceIsInLoopBody = true;
          break;
        }
        if (!visited.has(next)) {
          visited.add(next);
          search.push(next);
        }
      }
    }
    if (sourceIsInLoopBody) loopBackEdgeIds.add(edge.id);
  }

  const topologyIncoming = new Map<string, string[]>();
  const topologyOutgoing = new Map<string, string[]>();
  for (const id of byId.keys()) {
    topologyIncoming.set(id, []);
    topologyOutgoing.set(id, []);
  }
  for (const edge of validEdges) {
    if (loopBackEdgeIds.has(edge.id)) continue;
    topologyIncoming.get(edge.target)?.push(edge.source);
    topologyOutgoing.get(edge.source)?.push(edge.target);
  }

  // Kahn's algorithm catches unsupported cycles and also gives a stable order
  // used to determine whether every path to a risky action has a manual pause.
  const indegree = new Map<string, number>();
  for (const id of byId.keys()) indegree.set(id, topologyIncoming.get(id)?.length || 0);
  const roots = [...indegree.entries()].filter(([, degree]) => degree === 0).map(([id]) => id);
  const queue = [...roots];
  const order: string[] = [];
  while (queue.length > 0) {
    const id = queue.shift()!;
    order.push(id);
    for (const next of topologyOutgoing.get(id) || []) {
      const degree = (indegree.get(next) || 0) - 1;
      indegree.set(next, degree);
      if (degree === 0) queue.push(next);
    }
  }

  const orderedIds = new Set(order);
  const cyclicIds = [...byId.keys()].filter((id) => !orderedIds.has(id));
  if (cyclicIds.length > 0) {
    const first = byId.get(cyclicIds[0]);
    add(
      'cycle-detected',
      'error',
      `Boucle non prise en charge détectée (${cyclicIds.length} étape(s) concernée(s)). Seules les boucles contrôlées par « Pour chaque » sont autorisées.`,
      first
    );
  }

  const reachable = new Set<string>();
  const visitQueue = [...roots];
  while (visitQueue.length > 0) {
    const id = visitQueue.shift()!;
    if (reachable.has(id)) continue;
    reachable.add(id);
    for (const next of topologyOutgoing.get(id) || []) visitQueue.push(next);
  }
  for (const id of cyclicIds) {
    const node = byId.get(id);
    if (node && !reachable.has(id)) {
      add('unreachable-cycle', 'warning', 'Cette étape n’est reliée à aucune source exécutable.', node);
    }
  }

  const everyPathHasPause = new Map<string, boolean>();
  for (const id of order) {
    const node = byId.get(id)!;
    const parents = topologyIncoming.get(id) || [];
    const ancestorsConfirmed = parents.length > 0 && parents.every((parentId) => everyPathHasPause.get(parentId));
    everyPathHasPause.set(id, (!node.disabled && node.type === 'logic_pause') || ancestorsConfirmed);

    if (node.disabled) continue;
    if (options.includeLiveRiskWarnings && isRiskyNode(node)) {
      const hasManualPause = ancestorsConfirmed;
      if (!hasManualPause) {
        add(
          'unguarded-destructive-action',
          'warning',
          'Action à risque sans nœud « Validation Manuelle » sur tous les chemins amont. Une confirmation globale sera demandée avant l’exécution.',
          node
        );
      }
    }
  }

  const errorCount = issues.filter((issue) => issue.severity === 'error').length;
  const warningCount = issues.filter((issue) => issue.severity === 'warning').length;
  const infoCount = issues.filter((issue) => issue.severity === 'info').length;
  return {
    issues,
    errorCount,
    warningCount,
    infoCount,
    riskyNodeCount,
    canRun: errorCount === 0,
  };
}
