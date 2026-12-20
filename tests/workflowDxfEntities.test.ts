import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DXF_ENTITY_FILTER_OPTIONS,
  WORKFLOW_DXF_ENTITIES,
  WORKFLOW_DXF_ENTITY_FAMILIES,
} from '../components/tools/workflows/workflowDxfEntities';

test('catalogue DXF is searchable, categorized, and maps every entry to a query filter', () => {
  assert.ok(WORKFLOW_DXF_ENTITIES.length >= 30);
  assert.deepEqual(new Set(WORKFLOW_DXF_ENTITY_FAMILIES).size, WORKFLOW_DXF_ENTITY_FAMILIES.length);

  const ids = new Set<string>();
  const filters = new Set(DXF_ENTITY_FILTER_OPTIONS.map((option) => option.value));
  for (const entity of WORKFLOW_DXF_ENTITIES) {
    assert.ok(entity.id && !ids.has(entity.id), `id invalide ou dupliqué : ${entity.id}`);
    ids.add(entity.id);
    assert.ok(WORKFLOW_DXF_ENTITY_FAMILIES.includes(entity.family));
    assert.ok(entity.dxfNames.length > 0);
    assert.ok(entity.className.length > 0);
    assert.ok(filters.has(entity.queryType), `filtre absent pour ${entity.label}`);
    assert.ok(entity.inspectFields.length > 0);
  }
});

test('aliases DXF use the bridge-supported grouped filters', () => {
  const byId = new Map(WORKFLOW_DXF_ENTITIES.map((entity) => [entity.id, entity]));
  assert.equal(byId.get('lwpolyline')?.queryType, 'POLYLINE');
  assert.equal(byId.get('polyline2d')?.queryType, 'POLYLINE');
  assert.equal(byId.get('polyline3d')?.queryType, 'POLYLINE');
  assert.equal(byId.get('text')?.queryType, 'TEXT');
  assert.equal(byId.get('mtext')?.queryType, 'TEXT');
  assert.equal(byId.get('insert')?.queryType, 'BLOCK');
});
