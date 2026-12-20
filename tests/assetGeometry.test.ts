import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeAssetGeometry } from '../utils/assetGeometry';

test('normalizes missing geometry arrays to render-safe empty arrays', () => {
  assert.deepEqual(normalizeAssetGeometry({ points: [{ x: 1, y: 2, z: 3 }] }), {
    points: [{ x: 1, y: 2, z: 3 }],
    edges: [],
    states: [],
  });
});

test('normalizes nested payloads and discards invalid points, edges, and states', () => {
  assert.deepEqual(normalizeAssetGeometry({
    success: true,
    geometry: {
      points: [{ x: '1', y: 2, z: 3 }, { x: 'bad', y: 0, z: 0 }],
      edges: [[0, 0], [0, 7], null],
      states: ['Standard', null, 2],
    },
  }), {
    points: [{ x: 1, y: 2, z: 3 }],
    edges: [[0, 0]],
    states: ['Standard'],
  });
});

test('returns null for empty or non-object responses', () => {
  assert.equal(normalizeAssetGeometry(undefined), null);
  assert.equal(normalizeAssetGeometry([]), null);
});
