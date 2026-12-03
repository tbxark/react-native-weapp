import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toMiniStyle } from '../src/components/styles.js';

test('shadows convert to box-shadow and are dropped', () => {
  assert.match(toMiniStyle({ shadowColor: '#000', shadowOpacity: 0.5, shadowOffset: { width: 0, height: 2 }, shadowRadius: 4 }), /box-shadow:0px 2px 4px rgba\(0,0,0,0\.5\)/);
  assert.doesNotMatch(toMiniStyle({ shadowOpacity: 0.5 }), /shadow-opacity/);
  assert.equal(toMiniStyle({ shadowColor: 'white', shadowOpacity: 0.5 }).includes('rgba(255,255,255,0.5)'), true);
  assert.equal(toMiniStyle({ shadowColor: '#ff000080', shadowOpacity: 0.5 }).includes('rgba(255,0,0,0.251)'), true);
  assert.doesNotMatch(toMiniStyle({ shadowOpacity: 0.5, boxShadow: '1px 1px red' }), /rgba\(0,0,0/);
});

test('elevation becomes an approximation only without explicit shadows', () => {
  assert.match(toMiniStyle({ elevation: 4 }), /box-shadow:0 2px 4px rgba\(0,0,0,0\.25\)/);
  assert.match(toMiniStyle({ elevation: 4, boxShadow: '1px 1px red' }), /box-shadow:1px 1px red/);
  assert.doesNotMatch(toMiniStyle({ elevation: 4 }), /elevation/);
});

test('boxShadow strings and objects serialize', () => {
  assert.match(toMiniStyle({ boxShadow: '1px 2px red' }), /box-shadow:1px 2px red/);
  assert.match(toMiniStyle({ boxShadow: [{ offsetX: 1, offsetY: 2, blurRadius: 3, spreadDistance: 4, color: 'red', inset: true }] }), /box-shadow:inset 1px 2px 3px 4px red/);
});

test('text shadows serialize and drop RN keys', () => {
  assert.match(toMiniStyle({ textShadowColor: 'red', textShadowOffset: { width: 1, height: 2 }, textShadowRadius: 3 }), /text-shadow:1px 2px 3px red/);
  assert.match(toMiniStyle({ textShadowRadius: 3 }), /text-shadow:0px 0px 3px #000/);
  assert.doesNotMatch(toMiniStyle({ textShadowRadius: 3 }), /text-shadow-radius/);
});

test('fontVariant numeric tokens and small-caps map to css', () => {
  const css = toMiniStyle({ fontVariant: ['tabular-nums', 'small-caps', 'unknown-token'] });
  assert.match(css, /font-variant-numeric:tabular-nums/);
  assert.match(css, /font-variant-caps:small-caps/);
  assert.doesNotMatch(css, /unknown-token/);
});

test('logical and aliased props map LTR without overriding explicit edges', () => {
  const css = toMiniStyle({
    paddingStart: 1, paddingEnd: 2, paddingLeft: 9,
    marginInline: 3, marginBlockStart: 4,
    start: 5, end: 6,
    borderStartWidth: 2, borderRightWidth: 7,
    borderTopStartRadius: 8,
  });
  for (const fragment of ['padding-left:9px', 'padding-right:2px', 'margin-left:3px', 'margin-right:3px', 'margin-top:4px', 'left:5px', 'right:6px', 'border-left-width:2px', 'border-right-width:7px', 'border-top-left-radius:8px']) {
    assert.match(css, new RegExp(fragment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  }
  assert.doesNotMatch(css, /padding-start|margin-inline|border-start/);
});

test('RN-only keys drop and misc keywords map', () => {
  const css = toMiniStyle({ textAlignVertical: 'center', includeFontPadding: false, tintColor: 'red', resizeMode: 'cover', overlayColor: 'red', borderCurve: 'continuous', pointerEvents: 'none', writingDirection: 'rtl', cursor: 'pointer' });
  assert.match(css, /pointer-events:none/);
  assert.match(css, /direction:rtl/);
  assert.match(css, /cursor:pointer/);
  assert.equal(toMiniStyle({ pointerEvents: 'box-none' }), '');
});

test('transform matrix, units, and transformOrigin serialize', () => {
  const css = toMiniStyle({ transform: [{ matrix: [1, 0, 0, 1, 2, 3] }, { translateX: 2 }, { scale: 2 }, { rotate: '10deg' }], transformOrigin: [10, 'center', 2] });
  assert.match(css, /transform:matrix\(1,0,0,1,2,3\) translateX\(2px\) scale\(2\) rotate\(10deg\)/);
  assert.match(css, /transform-origin:10px center 2px/);
});

test('background gradients serialize from strings and objects', () => {
  assert.match(toMiniStyle({ backgroundImage: 'linear-gradient(red, blue)' }), /background-image:linear-gradient\(red, blue\)/);
  const css = toMiniStyle({ experimental_backgroundImage: [
    { type: 'linear-gradient', direction: 'to bottom right', colorStops: [{ color: 'red', positions: ['10%'] }, { color: 'blue', positions: [20] }] },
    { type: 'radial-gradient', colorStops: [{ color: 'white' }, { color: 'black' }] },
  ] });
  assert.match(css, /linear-gradient\(to bottom right, red 10%, blue 20px\),radial-gradient\(white, black\)/);
});

test('filter strings and object arrays serialize', () => {
  assert.match(toMiniStyle({ filter: 'blur(1px)' }), /filter:blur\(1px\)/);
  const css = toMiniStyle({ filter: [{ blur: 2 }, { brightness: 0.5 }, { hueRotate: '90deg' }, { dropShadow: { offsetX: 1, offsetY: 2, standardDeviation: 3, color: 'red' } }] });
  assert.match(css, /filter:blur\(2px\) brightness\(0\.5\) hue-rotate\(90deg\) drop-shadow\(1px 2px 3px red\)/);
});
