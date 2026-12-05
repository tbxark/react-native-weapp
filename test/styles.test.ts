import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { View, Text } from '../packages/components/src/components/primitives.js';
import { StyleSheet, toMiniStyle } from '../packages/components/src/components/styles.js';

const styleSource = ts.transpileModule(
  readFileSync(new URL('../packages/components/src/components/styles.ts', import.meta.url), 'utf8'),
  {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  },
).outputText;

function isolatedStyles(unit = 'px', ratio = 2) {
  const caches: Map<any, any>[] = [];
  class ObservedMap extends Map {
    constructor() {
      super();
      caches.push(this);
    }
  }
  const context: any = {
    exports: {},
    Map: ObservedMap,
    __RN_WEAPP_UNIT__: unit,
    __RN_WEAPP_RPX_RATIO__: ratio,
    replacements: 0,
  };
  runInNewContext(
    `const replace = String.prototype.replace;
    String.prototype.replace = function(...args) { globalThis.replacements++; return replace.apply(this, args); };
    ${styleSource}`,
    context,
  );
  return { context, caches, convert: context.exports.toMiniStyle };
}

test('shadows convert to box-shadow and are dropped', () => {
  assert.match(
    toMiniStyle({ shadowColor: '#000', shadowOpacity: 0.5, shadowOffset: { width: 0, height: 2 }, shadowRadius: 4 }),
    /box-shadow:0px 2px 4px rgba\(0,0,0,0\.5\)/,
  );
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
  assert.match(
    toMiniStyle({
      boxShadow: [{ offsetX: 1, offsetY: 2, blurRadius: 3, spreadDistance: 4, color: 'red', inset: true }],
    }),
    /box-shadow:inset 1px 2px 3px 4px red/,
  );
});

test('text shadows serialize and drop RN keys', () => {
  assert.match(
    toMiniStyle({ textShadowColor: 'red', textShadowOffset: { width: 1, height: 2 }, textShadowRadius: 3 }),
    /text-shadow:1px 2px 3px red/,
  );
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
    paddingStart: 1,
    paddingEnd: 2,
    paddingLeft: 9,
    marginInline: 3,
    marginBlockStart: 4,
    start: 5,
    end: 6,
    borderStartWidth: 2,
    borderRightWidth: 7,
    borderTopStartRadius: 8,
  });
  for (const fragment of [
    'padding-left:9px',
    'padding-right:2px',
    'margin-left:3px',
    'margin-right:3px',
    'margin-top:4px',
    'left:5px',
    'right:6px',
    'border-left-width:2px',
    'border-right-width:7px',
    'border-top-left-radius:8px',
  ]) {
    assert.match(css, new RegExp(fragment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  }
  assert.doesNotMatch(css, /padding-start|margin-inline|border-start/);
});

test('RN-only keys drop and misc keywords map', () => {
  const css = toMiniStyle({
    textAlignVertical: 'center',
    includeFontPadding: false,
    tintColor: 'red',
    resizeMode: 'cover',
    overlayColor: 'red',
    borderCurve: 'continuous',
    pointerEvents: 'none',
    writingDirection: 'rtl',
    cursor: 'pointer',
  });
  assert.match(css, /pointer-events:none/);
  assert.match(css, /direction:rtl/);
  assert.match(css, /cursor:pointer/);
  assert.equal(toMiniStyle({ pointerEvents: 'box-none' }), '');
});

test('transform matrix, units, and transformOrigin serialize', () => {
  const css = toMiniStyle({
    transform: [{ matrix: [1, 0, 0, 1, 2, 3] }, { translateX: 2 }, { scale: 2 }, { rotate: '10deg' }],
    transformOrigin: [10, 'center', 2],
  });
  assert.match(css, /transform:matrix\(1,0,0,1,2,3\) translateX\(2px\) scale\(2\) rotate\(10deg\)/);
  assert.match(css, /transform-origin:10px center 2px/);
});

test('background gradients serialize from strings and objects', () => {
  assert.match(
    toMiniStyle({ backgroundImage: 'linear-gradient(red, blue)' }),
    /background-image:linear-gradient\(red, blue\)/,
  );
  const css = toMiniStyle({
    experimental_backgroundImage: [
      {
        type: 'linear-gradient',
        direction: 'to bottom right',
        colorStops: [
          { color: 'red', positions: ['10%'] },
          { color: 'blue', positions: [20] },
        ],
      },
      { type: 'radial-gradient', colorStops: [{ color: 'white' }, { color: 'black' }] },
    ],
  });
  assert.match(css, /linear-gradient\(to bottom right, red 10%, blue 20px\),radial-gradient\(white, black\)/);
});

test('filter strings and object arrays serialize', () => {
  assert.match(toMiniStyle({ filter: 'blur(1px)' }), /filter:blur\(1px\)/);
  const css = toMiniStyle({
    filter: [
      { blur: 2 },
      { brightness: 0.5 },
      { hueRotate: '90deg' },
      { dropShadow: { offsetX: 1, offsetY: 2, standardDeviation: 3, color: 'red' } },
    ],
  });
  assert.match(css, /filter:blur\(2px\) brightness\(0\.5\) hue-rotate\(90deg\) drop-shadow\(1px 2px 3px red\)/);
});

test('scalar snapshots reuse CSS across references without changing source styles', () => {
  const { convert, context } = isolatedStyles();
  const style = { padding: 4, fontSize: 12, color: '#222222' };
  const before = structuredClone(style);
  const first = convert([style, false]);
  assert.ok(context.replacements > 0);
  context.replacements = 0;
  assert.equal(convert([{ ...style }, null]), first);
  assert.equal(context.replacements, 0, 'a shallow-equal snapshot avoids CSS conversion');
  assert.deepEqual(style, before);
  assert.equal(Object.isFrozen(style), false);
  assert.equal(StyleSheet.create({ row: style }).row, style);
});

test('mutable styles, arrays, defaults and key order never reuse stale CSS', () => {
  const { convert } = isolatedStyles();
  const style: any = { width: 10, padding: 4 };
  const defaults: any = { display: 'flex', flexShrink: 0, color: 'red' };
  const array: any[] = [style, null];
  const check = () => assert.equal(convert(array, defaults), isolatedStyles().convert(array, defaults));
  check();
  style.width = 20;
  check();
  delete style.padding;
  check();
  style.paddingLeft = 8;
  check();
  array[1] = { color: 'blue', width: undefined };
  check();
  defaults.color = 'green';
  defaults.minWidth = 0;
  check();
  array.splice(0, 1);
  check();
  array.push(false, [{ height: 24 }]);
  check();
  assert.equal(convert({ width: 1, color: 'red' }), 'width:1px;color:red');
  assert.equal(convert({ color: 'red', width: 1 }), 'color:red;width:1px');
});

test('nested transforms, shadows, gradients, filters and semantic colors stay mutable', () => {
  const { convert, context } = isolatedStyles();
  const style = {
    transform: [{ matrix: [1, 0, 0, 1, 2, 3] }, { translateX: 2 }],
    transformOrigin: [10, 'center', 2],
    boxShadow: [{ offsetX: 1, offsetY: 2, color: 'red' }],
    shadowOffset: { width: 1, height: 2 },
    shadowOpacity: 0.5,
    textShadowOffset: { width: 1, height: 2 },
    filter: [{ dropShadow: { offsetX: 1, offsetY: 2, color: 'red' } }],
    experimental_backgroundImage: [{ type: 'linear-gradient', colorStops: [{ color: 'red', positions: ['10%'] }] }],
    fontVariant: ['tabular-nums'],
    color: { semantic: ['label'] },
  };
  const check = () => {
    assert.equal(convert(style), isolatedStyles().convert(style));
    context.replacements = 0;
    convert(style);
    assert.ok(context.replacements > 0, 'nested values bypass the cache even when references match');
  };
  check();
  style.transform[0].matrix![4] = 42;
  style.transform[1].translateX = 12;
  style.transformOrigin[0] = 30;
  style.boxShadow[0].offsetX = 10;
  style.shadowOffset.height = 20;
  style.textShadowOffset.width = 8;
  style.filter[0].dropShadow.color = 'blue';
  style.experimental_backgroundImage[0].colorStops[0].positions[0] = '25%';
  style.fontVariant.push('small-caps');
  style.color.semantic[0] = 'secondaryLabel';
  check();
});

test('JSON-equivalent keys cannot confuse null, undefined or non-finite numbers', () => {
  const { convert } = isolatedStyles();
  const defaults = { flexShrink: 0, width: 10 };
  for (const flexShrink of [undefined, null, undefined, 1, 0]) {
    const style = { flex: 1, flexShrink };
    assert.equal(convert(style, defaults), isolatedStyles().convert(style, defaults));
  }
  for (const width of [null, undefined, NaN, Infinity, -Infinity, 0, -0, null]) {
    const style = { width, opacity: width };
    assert.equal(convert(style, defaults), isolatedStyles().convert(style, defaults));
  }
  let width = 1;
  const style = {
    get width() {
      return width;
    },
  };
  assert.equal(convert(style), 'width:1px');
  width = 2;
  assert.equal(convert(style), 'width:2px');
});

test('style cache is bounded and retains scalar snapshots rather than input objects', () => {
  const { convert, caches } = isolatedStyles();
  const style = { width: 0 };
  for (let width = 0; width < 600; width++) {
    style.width = width;
    assert.equal(convert(style), `width:${width}px`);
    assert.ok(caches.every((cache) => cache.size <= 512));
  }
  assert.equal(caches.length, 1);
  assert.equal(caches[0].size, 512);
  for (const entry of caches[0].values()) {
    assert.ok(entry.entries.every(([, value]) => value == null || typeof value !== 'object'));
    assert.notEqual(entry.entries, style);
  }
  // Touch the oldest surviving entry (width: 88) to verify LRU promotion before evicting width: 89.
  style.width = 88;
  assert.equal(convert(style), 'width:88px');
  style.width = 600;
  assert.equal(convert(style), 'width:600px');
  assert.equal(caches[0].size, 512);
  const retainedWidths = new Set([...caches[0].values()].map((entry) => entry.css));
  assert.ok(retainedWidths.has('width:88px'), 'LRU hit promotes entry past eviction');
  assert.ok(!retainedWidths.has('width:89px'), 'oldest untouched entry is evicted');
  style.width = 0;
  assert.equal(convert(style), 'width:0px', 'an evicted entry converts normally');
});

test('StyleSheet.create uses WeakMap fast path and freezes entries in development', () => {
  const sheet = StyleSheet.create({
    card: { padding: 8, backgroundColor: '#ffffff' },
    nested: { transform: [{ translateX: 4 }] },
  });
  assert.ok(Object.isFrozen(sheet));
  assert.ok(Object.isFrozen(sheet.card));
  assert.ok(Object.isFrozen(sheet.nested.transform[0]));
  assert.equal(
    toMiniStyle(sheet.card),
    'background-color:#ffffff;padding-top:8px;padding-right:8px;padding-bottom:8px;padding-left:8px',
  );
  assert.equal(
    toMiniStyle(sheet.card),
    'background-color:#ffffff;padding-top:8px;padding-right:8px;padding-bottom:8px;padding-left:8px',
  );
  assert.equal(toMiniStyle({ flex: 0 }), 'flex:0;flex-shrink:0');
  assert.equal(toMiniStyle({ flex: 1 }), 'flex:1');
});

test('style caches respect unit conversion and primitive-specific defaults and overrides', () => {
  const px = isolatedStyles();
  const rpx = isolatedStyles('rpx', 2.5);
  const style = { width: 1.2345, padding: 4 };
  for (let repeat = 0; repeat < 2; repeat++) {
    assert.match(px.convert(style), /width:1\.2345px/);
    assert.match(rpx.convert(style), /width:3\.086rpx/);
  }
  const shared: any = { width: 20, flex: 1 };
  const viewProps = () => View({ style: shared, pointerEvents: 'none' }).props as any;
  const view = () => viewProps().style;
  const text = () => (Text({ style: shared, numberOfLines: 2 }).props as any).style;
  assert.equal(viewProps().baseClass, 'rnw-view');
  assert.doesNotMatch(view(), /display:flex/);
  assert.doesNotMatch(view(), /flex-shrink/);
  assert.match(view(), /pointer-events:none/);
  assert.match(text(), /display:-webkit-box/);
  assert.match(text(), /-webkit-line-clamp:2/);
  shared.width = 40;
  assert.match(view(), /width:40px/);
  assert.match(text(), /width:40px/);
});
