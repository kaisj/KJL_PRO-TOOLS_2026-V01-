import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildCanvasBackgroundStyle,
  CANVAS_ACCENT_OPTIONS,
  CANVAS_PATTERN_OPTIONS,
  CANVAS_THEME_PRESETS,
  DEFAULT_CANVAS_THEME_PREFS,
  resolveCanvasAccent,
  resolveCanvasPalette,
} from '../components/tools/workflows/ui/workflowCanvasThemes';

test('canvas theme catalog exposes all presets, patterns, and accents', () => {
  assert.equal(CANVAS_THEME_PRESETS.length, 6);
  assert.equal(CANVAS_PATTERN_OPTIONS.length, 6);
  assert.equal(CANVAS_ACCENT_OPTIONS.length, 4);
});

test('system palette tracks app mode while fixed themes keep their own mode', () => {
  assert.equal(resolveCanvasPalette('system', false).isDark, false);
  assert.equal(resolveCanvasPalette('system', true).isDark, true);
  assert.equal(resolveCanvasPalette('autocad_dark', false).isDark, true);
  assert.equal(resolveCanvasPalette('drafting_paper', true).isDark, false);
});

test('canvas patterns produce backgrounds synchronized to viewport and preferences', () => {
  const palette = resolveCanvasPalette('system', false);
  const viewport = { x: 40, y: 24, zoom: 1 };
  for (const pattern of CANVAS_PATTERN_OPTIONS) {
    const style = buildCanvasBackgroundStyle(
      { ...DEFAULT_CANVAS_THEME_PREFS, patternId: pattern.id },
      palette,
      viewport,
      true
    );
    assert.equal(style.backgroundColor, palette.bg);
    if (pattern.id === 'blank') assert.equal(style.backgroundImage, 'none');
    else assert.notEqual(style.backgroundImage, 'none');
  }
});

test('accent resolution falls back safely and returns a CSS-ready color', () => {
  assert.equal(resolveCanvasAccent('unknown' as never).id, 'emerald');
  assert.match(resolveCanvasAccent('violet').rgb, /^\d+, \d+, \d+$/);
});
