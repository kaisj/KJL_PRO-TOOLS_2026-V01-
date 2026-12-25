import assert from 'node:assert/strict';
import test from 'node:test';
import {
  normalizeAssets,
  normalizeBrowseFsResponse,
  normalizeCollections,
  responseArray,
} from '../utils/libraryResponse';

test('normalizes asset API envelopes and malformed optional fields', () => {
  const assets = normalizeAssets({
    success: true,
    assets: [{ path: 'C:\\CAD\\bracket.dwg', filename: 'bracket.dwg', extension: 'dwg', tags: null }],
  }, 'assets');

  assert.equal(assets.length, 1);
  assert.equal(assets[0].name, 'bracket.dwg');
  assert.equal(assets[0].extension, '.dwg');
  assert.deepEqual(assets[0].tags, []);
  assert.deepEqual(assets[0].attributes, {});
});

test('normalizes filesystem entries to the browser arrays consumed by the UI', () => {
  const result = normalizeBrowseFsResponse({
    success: true,
    path: 'C:\\CAD',
    entries: [
      { name: 'Blocks', path: 'C:\\CAD\\Blocks', isDir: true },
      { name: 'part.dwg', path: 'C:\\CAD\\part.dwg', isDir: false },
    ],
  }, '');

  assert.equal(result.currentPath, 'C:\\CAD');
  assert.equal(result.parentPath, 'C:/');
  assert.deepEqual(result.directories, [{ name: 'Blocks', path: 'C:\\CAD\\Blocks' }]);
  assert.deepEqual(result.files, [{ name: 'part.dwg', path: 'C:\\CAD\\part.dwg' }]);
  assert.deepEqual(result.drives, []);
  assert.deepEqual(result.quickPlaces, []);
});

test('returns safe empty arrays for absent response lists and normalizes collections', () => {
  assert.deepEqual(responseArray(undefined, 'items', 'assets'), []);
  assert.deepEqual(normalizeAssets({ success: true, items: null }, 'items'), []);
  assert.deepEqual(normalizeCollections({ Good: ['a.dwg', 4], Broken: null }), {
    Good: ['a.dwg'],
    Broken: [],
  });
});
