import assert from 'node:assert/strict';
import test from 'node:test';
import { validateWorkflow } from '../components/tools/workflows/workflowValidation';
import type { WorkflowDefinition, WorkflowEdge, WorkflowNode, WorkflowNodeType } from '../components/tools/workflows/workflowTypes';

function node(id: string, type: WorkflowNodeType, config: Record<string, unknown> = {}): WorkflowNode {
  return { id, type, label: id, x: 0, y: 0, config };
}

function workflow(nodes: WorkflowNode[], edges: WorkflowEdge[] = []): WorkflowDefinition {
  return {
    id: 'test',
    name: 'Test',
    description: '',
    nodes,
    edges,
    updatedAt: new Date(0).toISOString(),
  };
}

function edge(id: string, source: string, target: string, sourcePort: WorkflowEdge['sourcePort'] = 'out'): WorkflowEdge {
  return { id, source, sourcePort, target, targetPort: 'in' };
}

test('accepts a connected source-to-output workflow', () => {
  const report = validateWorkflow(workflow(
    [node('source', 'source_query_entities'), node('summary', 'output_summary_report')],
    [edge('e1', 'source', 'summary')]
  ));
  assert.equal(report.canRun, true);
  assert.equal(report.errorCount, 0);
  assert.equal(report.warningCount, 0);
});

test('blocks empty workflows, dangling links, and invalid ports', () => {
  const empty = validateWorkflow(workflow([]));
  assert.equal(empty.canRun, false);
  assert.ok(empty.issues.some((issue) => issue.code === 'empty-workflow'));

  const malformed = validateWorkflow(workflow(
    [node('source', 'source_query_entities'), node('summary', 'output_summary_report')],
    [edge('bad-port', 'source', 'summary', 'true')]
  ));
  assert.equal(malformed.canRun, false);
  assert.ok(malformed.issues.some((issue) => issue.code === 'invalid-source-port'));

  const dangling = validateWorkflow(workflow(
    [node('source', 'source_query_entities')],
    [edge('dangling', 'source', 'missing')]
  ));
  assert.ok(dangling.issues.some((issue) => issue.code === 'dangling-edge'));
});

test('rejects unsupported cycles but permits explicit For Each loops', () => {
  const unsupported = validateWorkflow(workflow(
    [node('modify-a', 'action_batch_modify'), node('modify-b', 'action_colorize_blocks')],
    [edge('ab', 'modify-a', 'modify-b'), edge('ba', 'modify-b', 'modify-a')]
  ));
  assert.equal(unsupported.canRun, false);
  assert.ok(unsupported.issues.some((issue) => issue.code === 'cycle-detected'));

  const supportedLoop = validateWorkflow(workflow(
    [
      node('source', 'source_scan_blocks'),
      node('loop', 'logic_foreach'),
      node('modify', 'action_batch_modify'),
    ],
    [edge('source-loop', 'source', 'loop'), edge('loop-modify', 'loop', 'modify'), edge('modify-loop', 'modify', 'loop')]
  ));
  assert.equal(supportedLoop.canRun, true);
  assert.equal(supportedLoop.errorCount, 0);
});

test('flags destructive actions without a manual pause on every path', () => {
  const unguarded = validateWorkflow(workflow(
    [node('scan', 'source_scan_blocks'), node('purge', 'action_purge_blocks', { previewOnly: false })],
    [edge('scan-purge', 'scan', 'purge')]
  ), { includeLiveRiskWarnings: true });
  assert.equal(unguarded.canRun, true);
  assert.equal(unguarded.riskyNodeCount, 1);
  assert.ok(unguarded.issues.some((issue) => issue.code === 'unguarded-destructive-action'));

  const guarded = validateWorkflow(workflow(
    [
      node('scan', 'source_scan_blocks'),
      node('approval', 'logic_pause'),
      node('purge', 'action_purge_blocks', { previewOnly: false }),
    ],
    [edge('scan-approval', 'scan', 'approval'), edge('approval-purge', 'approval', 'purge')]
  ), { includeLiveRiskWarnings: true });
  assert.equal(guarded.riskyNodeCount, 1);
  assert.equal(guarded.warningCount, 0);
});

test('treats customized commands and drawing edits as live risks', () => {
  const report = validateWorkflow(workflow([
    node('customized-preset', 'action_cad_command', {
      presetId: 'copy_displacement',
      command: '_.ERASE',
    }),
    node('move', 'action_transform_handles', { transformMode: 'move' }),
    node('regen', 'action_cad_script', { scriptText: '_.REGENALL' }),
  ]), { includeLiveRiskWarnings: true });

  assert.equal(report.riskyNodeCount, 2);
  assert.equal(report.issues.filter((issue) => issue.code === 'risky-action').length, 2);
});

test('reports required command, script, handle, and target-block configuration errors', () => {
  const report = validateWorkflow(workflow([
    node('empty-command', 'action_cad_command', { command: '' }),
    node('empty-script', 'action_cad_script', { scriptText: '' }),
    node('empty-handles', 'source_manual_handles', { handlesText: '' }),
    node('missing-target', 'action_replace_blocks', { targetBlockName: '' }),
  ]));
  assert.equal(report.canRun, false);
  assert.ok(report.issues.some((issue) => issue.code === 'missing-command'));
  assert.ok(report.issues.some((issue) => issue.code === 'missing-script'));
  assert.ok(report.issues.some((issue) => issue.code === 'missing-handles'));
  assert.ok(report.issues.some((issue) => issue.code === 'missing-target-block'));
});
