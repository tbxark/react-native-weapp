import assert from 'node:assert/strict';
import { createRequire, SourceMap } from 'node:module';
import { dirname, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { rolldown } from 'rolldown';
import { parseAst } from 'rolldown/parseAst';
import { createStaticIslandsPlugin } from '../packages/cli/dist/build/static-islands-compiler.js';

const cwd = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const tsx = resolve(cwd, 'examples/Components.tsx');
const jsx = resolve(cwd, 'examples/expo-integration/components.tsx');
const js = resolve(cwd, 'dist/index.js');
const helperPath = resolve(cwd, 'packages/cli/dist/build/stub.js');
const require = createRequire(import.meta.url);
const compatibilityEntry = require.resolve('@react-native-weapp/components');
const imported = `import { View, Text } from 'react-native';\n`;

function plugin(options: any = {}): any {
  return createStaticIslandsPlugin({ cwd, helperPath, ...options });
}

async function transform(code?: any, options: any = {}): Promise<any> {
  const { id = tsx, resolution = { id: compatibilityEntry }, shapes = new Map<any, any>(), ...pluginOptions } = options;
  const instance = plugin({ shapes, ...pluginOptions });
  const context = {
    parse: (source, parserOptions) => parseAst(source, parserOptions),
    resolve: async () => resolution,
  };
  return { result: await instance.transform.call(context, code, id), shapes };
}

function wraps(code?): any {
  return [...code.matchAll(/__rnwStaticIsland_*\(\(/g)].length;
}

const expectedNodes = [
  { path: [], type: 'view', slot: 0 },
  { path: [0], type: 'text', slot: 1 },
  { path: [0, 0], type: '#text', slot: 2 },
];

test('recognizes aliases, nested host paths, and identical shapes independently of data', async () => {
  const shapes = new Map<any, any>();
  const code = `import { View as Box, Text as Label } from 'react-native';
    const a: unknown = <Box style={one()}><Label style={two()}>{value}</Label></Box>;
    const b = <Box><Label>static</Label></Box>;
    const c = <Box><Box /><Label>{other()}</Label></Box>;`;
  const { result } = await transform(code, { shapes });
  assert.equal(wraps(result.code), 3);
  assert.equal(shapes.size, 2);
  const [first, second] = [...shapes.values()];
  assert.match(first.id, /^s[0-9a-f]{16}$/);
  assert.deepEqual(first.nodes, expectedNodes);
  assert.deepEqual(second.nodes, [
    { path: [], type: 'view', slot: 0 },
    { path: [0], type: 'view', slot: 1 },
    { path: [1], type: 'text', slot: 2 },
    { path: [1, 0], type: '#text', slot: 3 },
  ]);
  assert.equal(result.code.split(first.id).length - 1, 2);
  assert.ok(result.code.includes(`from ${JSON.stringify(helperPath)}`));
  const again = await transform(imported + `const a=<View><Text>{another}</Text></View>`);
  assert.equal([...again.shapes.keys()][0], first.id);
});

test('tracks lexical bindings, hoisting, loops, catch, classes and destructuring', async () => {
  const code =
    imported +
    `
    const a = <View><Text>ok</Text></View>;
    function parameters({ View }) { return <View><Text>x</Text></View>; }
    function lateVar() { const a = <View><Text>x</Text></View>; var View; return a; }
    function block() { { const {Text} = get(); return <View><Text>x</Text></View>; } }
    function catcher() { try {} catch (View) { return <View><Text>x</Text></View>; } }
    function loop(xs) { for (let Text of xs) { const x = <View><Text>x</Text></View>; } }
    function switched(x) { switch (x) { case 1: const View = x; return <View><Text>x</Text></View>; } }
    const named = function View() { return <View><Text>x</Text></View>; };
    const cls = class Text { method() { return <View><Text>x</Text></View>; } };
    function safe() { { let Text; } return <View><Text>ok</Text></View>; }
  `;
  const { result, shapes } = await transform(code);
  assert.equal(wraps(result.code), 2);
  assert.equal(shapes.size, 1);
  assert.ok(result.code.includes('const a = __rnwStaticIsland((<View>'));
  assert.ok(result.code.includes('return __rnwStaticIsland((<View>'));
});

test('conservatively skips TypeScript namespaces and enum initializers', async () => {
  const code =
    imported +
    `
    namespace N { export const value = <View><Text>x</Text></View>; }
    enum E { View = 1, X = <View><Text>x</Text></View> }
    const outside = <View><Text>ok</Text></View>;
  `;
  const { result } = await transform(code);
  assert.equal(wraps(result.code), 1);
  assert.match(result.code, /const outside = __rnwStaticIsland/);
});

test('only uses direct value imports and JSX component bindings', async () => {
  const cases = [
    `import { View, Text } from 'other'; const a=<View><Text>x</Text></View>;`,
    `import * as RN from 'react-native'; const a=<RN.View><RN.Text>x</RN.Text></RN.View>;`,
    `import type { View, Text } from 'react-native'; const a=<View><Text>x</Text></View>;`,
    `import { View, type Text } from 'react-native'; const a=<View><Text>x</Text></View>;`,
    `import { View as box, Text } from 'react-native'; const a=<box><Text>x</Text></box>;`,
    `import { View, Text as label } from 'react-native'; const a=<View><label>x</label></View>;`,
  ];
  for (const code of cases) assert.equal((await transform(code)).result, null, code);
  const escaped = `import { View, Text } from 'react-\\x6eative'; const a=<View><Text>x</Text></View>;`;
  assert.equal(wraps((await transform(escaped)).result.code), 1);
});

test('refuses unsupported attributes and children, but still finds independent descendants', async () => {
  const rejects = [
    `<View />`,
    `<View><Text /></View>`,
    `<View><Text>{/* comment */}</Text></View>`,
    `<View><Text>\n </Text></View>`,
    `<View> <Text>x</Text></View>`,
    `<View><Text>a{value}</Text></View>`,
    `<View><Text><Text>x</Text></Text></View>`,
    `<View><Text>{flag ? 'a' : 'b'}</Text></View>`,
    `<View><Text>{flag && value}</Text></View>`,
    `<View><Text>{<Other />}</Text></View>`,
    `<View><Text>{get(...args)}</Text></View>`,
    `<View><Text>\u2028</Text></View>`,
    `<View>{child}</View>`,
    `<View><><Text>x</Text></></View>`,
    `<View><Other /></View>`,
    `<View key="a"><Text>x</Text></View>`,
    `<View ref={ref}><Text>x</Text></View>`,
    `<View {...props}><Text>x</Text></View>`,
    `<View onPress={f}><Text>x</Text></View>`,
    `<View pointerEvents="none"><Text>x</Text></View>`,
    `<View children={child}><Text>x</Text></View>`,
    `<View><Text {...props}>x</Text></View>`,
    `<View><Text testID="a">x</Text></View>`,
  ];
  for (const expression of rejects)
    assert.equal((await transform(imported + `const x=${expression};`)).result, null, expression);
  const code = imported + `const x=<Outer key="outer"><View testID="no"><View><Text>ok</Text></View></View></Outer>;`;
  const { result } = await transform(code);
  assert.equal(wraps(result.code), 1);
  assert.match(result.code, /<View testID="no">\{__rnwStaticIsland\(\(<View>/);
  assert.doesNotThrow(() => parseAst(result.code, { lang: 'tsx' }));
  const comment = await transform(imported + `const x=<View>\n{/* gap */}<Text>{value}</Text>\n</View>;`);
  assert.equal(wraps(comment.result.code), 1);
  const maximal = await transform(imported + `const x=<View><View><Text>x</Text></View></View>;`);
  assert.equal(wraps(maximal.result.code), 1);
  assert.deepEqual(
    [...maximal.shapes.values()][0].nodes.map((node) => node.type),
    ['view', 'view', 'text', '#text'],
  );
  const conditional = await transform(imported + `const x=<View>{flag && <View><Text>x</Text></View>}</View>;`);
  assert.equal(wraps(conditional.result.code), 1);
  assert.match(conditional.result.code, /flag && __rnwStaticIsland/);
});

test('handles helper name conflicts, directives, hashbang, and direct eval conservatively', async () => {
  const code = `#!/usr/bin/env node\n'use client';\n${imported}
    const __rnwStaticIsland = 1;
    function f(__rnwStaticIsland_?): any { return <View><Text>{__rnwStaticIsland_}</Text></View>; }`;
  const { result } = await transform(code);
  assert.ok(result.code.startsWith(`#!/usr/bin/env node\n'use client';\n${imported}`));
  assert.ok(result.code.endsWith(`\n;import __rnwStaticIsland__ from ${JSON.stringify(helperPath)};\n`));
  assert.doesNotThrow(() => parseAst(result.code, { lang: 'tsx' }));
  assert.equal((await transform(imported + `eval('anything'); const x=<View><Text>x</Text></View>`)).result, null);
});

test('deduplicates across transforms and rejects hash collisions without mutating the collector', async () => {
  const code = imported + `const x=<View><Text>x</Text></View>;`;
  const initial = await transform(code);
  const shape = [...initial.shapes.values()][0];
  const shapes = new Map([[shape.id, shape]]);
  await transform(code.replace('>x<', '>y<'), { shapes });
  assert.equal(shapes.size, 1);
  const reordered = {
    id: shape.id,
    nodes: shape.nodes.map(({ path, type, slot }) => ({ slot, type, path })),
    version: 1,
  };
  const reorderedShapes = new Map([[shape.id, reordered]]);
  await transform(code, { shapes: reorderedShapes });
  assert.equal(reorderedShapes.get(shape.id), reordered);
  const collision = { ...shape, nodes: [{ path: [], type: 'text', slot: 0 }] };
  const bad = new Map([[shape.id, collision]]);
  await assert.rejects(() => transform(code, { shapes: bad }), /hash collision/);
  assert.equal(bad.get(shape.id), collision);
});

test('limits paths and requires react-native to resolve to the compatibility entry', async () => {
  const code = imported + `const x=<View><Text>x</Text></View>;`;
  for (const options of [
    { resolution: null },
    { resolution: { id: '\0stub' } },
    { resolution: { id: helperPath } },
    { resolution: { id: compatibilityEntry, external: true } },
    { id: `${tsx}?virtual` },
    { id: 'virtual.tsx' },
    { id: resolve(cwd, 'examples/expo-integration/node_modules/server-only/index.js') },
    { id: helperPath },
    { excludePaths: ['examples'] },
    { excludePaths: [tsx] },
    { cwd: resolve(cwd, 'test') },
  ])
    assert.equal((await transform(code, options)).result, null, JSON.stringify(options));
  assert.ok((await transform(code, { id: jsx })).result);
  assert.ok((await transform(code, { id: js })).result);
  assert.throws(() => plugin({ helperPath: './relative' }), /absolute/);
  assert.throws(() => plugin({ shapes: [] }), /Map/);
});

function decodeSegments(map?): any {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let source = 0,
    originalLine = 0,
    originalColumn = 0;
  const decoded: any[] = [];
  for (const [lineNumber, line] of map.mappings.split(';').entries()) {
    let generatedColumn = 0;
    for (const segment of line.split(',').filter(Boolean)) {
      const values: any[] = [];
      let current = 0,
        shift = 0;
      for (const char of segment) {
        const digit = alphabet.indexOf(char);
        assert.notEqual(digit, -1);
        current += (digit & 31) * 2 ** shift;
        if (digit & 32) shift += 5;
        else {
          values.push(current % 2 ? -(current - 1) / 2 : current / 2);
          current = 0;
          shift = 0;
        }
      }
      generatedColumn += values[0];
      if (values.length === 1) decoded.push({ lineNumber, generatedColumn });
      else {
        assert.equal(values.length, 4);
        source += values[1];
        originalLine += values[2];
        originalColumn += values[3];
        decoded.push({ lineNumber, generatedColumn, source, originalLine, originalColumn });
      }
    }
  }
  return decoded;
}

test('produces high-resolution, UTF-16-accurate insertion-only source maps', async () => {
  const code =
    `#!/usr/bin/env node\r\n'use client';\r\n${imported}const whale = '🐳';\r` +
    `const a=<Outer><View style={whale}><Text>你好</Text></View></Outer>;\u2028` +
    `const b=<View><Text>{whale}</Text></View>;\u2029`;
  const { result } = await transform(code);
  assert.deepEqual(result.map.sources, [tsx]);
  assert.deepEqual(result.map.sourcesContent, [code]);
  const originalLines = code.split(/\r\n|[\r\n\u2028\u2029]/);
  const generatedLines = result.code.split(/\r\n|[\r\n\u2028\u2029]/);
  const segments = decodeSegments(result.map);
  const mapped = segments.filter((item) => item.source !== undefined);
  assert.equal(mapped.length, code.replace(/[\r\n\u2028\u2029]/g, '').length);
  assert.ok(segments.some((item) => item.source === undefined));
  for (const item of mapped) {
    assert.equal(item.source, 0);
    assert.equal(
      generatedLines[item.lineNumber][item.generatedColumn],
      originalLines[item.originalLine][item.originalColumn],
    );
  }
  assert.doesNotThrow(() => parseAst(result.code, { lang: 'tsx' }));
});

async function bundle(source?: any, { enabled, id = tsx, resolution = compatibilityEntry }: any = {}): Promise<any> {
  const shapes = new Map<any, any>();
  const loader = {
    name: 'test-memory-loader',
    resolveId(source): any {
      if (source === 'react-native') return resolution;
      if (source === 'before' || source === 'after') return `\0${source}`;
    },
    load(idToLoad): any {
      if (idToLoad === id) return source;
      if (idToLoad === '\0before' || idToLoad === '\0after')
        return `globalThis.sequence.push(${JSON.stringify(idToLoad.slice(1))}); export const marker = 1;`;
      if (idToLoad === compatibilityEntry)
        return `globalThis.sequence.push('native'); export const View = 'View', Text = 'Text';`;
      if (idToLoad === helperPath)
        return `globalThis.sequence.push('helper'); export const View = 'StubView', Text = 'StubText'; export default function(element, shape) { globalThis.registered.push({element, shape}); return element; }`;
    },
  };
  const build = await rolldown({
    cwd,
    input: id,
    external: ['react/jsx-runtime'],
    transform: { jsx: 'react-jsx' },
    plugins: enabled ? [loader, plugin({ shapes })] : [loader],
  });
  try {
    const generated = await build.generate({ format: 'cjs', sourcemap: true });
    const chunk: any = generated.output.find((item) => item.type === 'chunk');
    const registered: any[] = [],
      sequence: any[] = [];
    const module = { exports: {} };
    runInNewContext(chunk.code, { module, exports: module.exports, require, registered, sequence });
    return { exports: module.exports, registered, sequence, shapes, code: chunk.code, map: chunk.map };
  } finally {
    await build.close();
  }
}

test('actual rolldown transform preserves element identity, props, evaluation order and counts', async () => {
  const code = `${imported}
    const Other = 'Other';
    export function run(log?): any {
      const side = (name) => { log.push(name); return name; };
      return <Other data={side('outer')}><View style={side('view')}><Text style={side('text-style')}>{side('text')}</Text></View></Other>;
    }`;
  const original = await bundle(code, { enabled: false });
  const optimized = await bundle(code, { enabled: true });
  const originalLog: any[] = [],
    optimizedLog: any[] = [];
  const a = original.exports.run(originalLog);
  const b = optimized.exports.run(optimizedLog);
  assert.deepEqual(originalLog, ['outer', 'view', 'text-style', 'text']);
  assert.deepEqual(optimizedLog, originalLog);
  assert.equal(optimized.registered.length, 1);
  assert.equal(optimized.registered[0].element, b.props.children);
  assert.equal(optimized.registered[0].element.props, b.props.children.props);
  assert.deepEqual(Object.keys(b.props.children.props), Object.keys(a.props.children.props));
  assert.equal(b.props.children.type, a.props.children.type);
  assert.equal(b.props.children.props.style, a.props.children.props.style);
  assert.equal(b.props.children.props.children.props.children, a.props.children.props.children.props.children);
  assert.deepEqual(
    Array.from(optimized.registered[0].shape.nodes, (n: any) => n.type),
    ['view', 'text', '#text'],
  );
  assert.equal(optimized.shapes.size, 1);
  assert.ok(optimized.map.mappings.length > 0);
});

test('helper import does not reorder existing imports or re-exports', async () => {
  const source =
    `import 'before';\n${imported}export { marker } from 'after';\n` + `export const tree=<View><Text>x</Text></View>`;
  const original = await bundle(source, { enabled: false });
  const optimized = await bundle(source, { enabled: true });
  assert.deepEqual(original.sequence, ['before', 'native', 'after']);
  assert.deepEqual(optimized.sequence, ['before', 'native', 'after', 'helper']);
  assert.equal(optimized.registered.length, 1);
});

test('independent islands can be repeated in a dynamic list without duplicating evaluation', async () => {
  const source = `${imported}
    export function run(values?, log?): any {
      return values.map((value) => <View style={(log.push('style:' + value), value)}><Text>{(log.push('text:' + value), value)}</Text></View>);
    }`;
  const optimized = await bundle(source, { enabled: true });
  const log: any[] = [];
  const elements = optimized.exports.run(['a', 'b'], log);
  assert.deepEqual(log, ['style:a', 'text:a', 'style:b', 'text:b']);
  assert.equal(elements.length, 2);
  assert.equal(optimized.registered.length, 2);
  assert.equal(optimized.registered[0].element, elements[0]);
  assert.equal(optimized.registered[1].element, elements[1]);
  assert.equal(optimized.registered[0].shape.id, optimized.registered[1].shape.id);
  assert.equal(optimized.shapes.size, 1);
});

test('rolldown composes the insertion map back to the original TSX', async () => {
  for (const separator of ['\n', '\r\n', '\r', '\u2028', '\u2029']) {
    const source =
      imported +
      `export function crash(): any {${separator}` +
      `  return <View><Text>{(() => { throw new Error('BOOM'); })()}</Text></View>;${separator}}`;
    const result = await bundle(source, { enabled: true });
    const index = result.code.indexOf('throw new Error');
    assert.ok(index >= 0);
    const before = result.code.slice(0, index).split('\n');
    const entry: any = new SourceMap(result.map).findEntry(before.length - 1, before.at(-1).length);
    assert.equal(entry.originalLine, 2, JSON.stringify(separator));
    assert.equal(entry.originalColumn, source.split(/\r\n|[\r\n\u2028\u2029]/)[2].indexOf('throw'));
    assert.ok(entry.originalSource.endsWith('examples/Components.tsx'));
    assert.throws(() => result.exports.crash(), /BOOM/);
  }
});

test('actual rolldown this.parse accepts JSX and TSX before lowering, and resolution stubs disable it', async () => {
  const jsxSource = imported + `export const tree=<View><Text>jsx</Text></View>;`;
  const tsxSource = imported + `const value: string='tsx'; export const tree=<View><Text>{value}</Text></View>;`;
  assert.equal((await bundle(jsxSource, { enabled: true, id: jsx })).registered.length, 1);
  assert.equal((await bundle(tsxSource, { enabled: true, id: tsx })).registered.length, 1);
  const stub = await bundle(jsxSource, { enabled: true, id: jsx, resolution: helperPath });
  assert.equal(stub.shapes.size, 0);
  assert.equal(stub.registered.length, 0);
});

test('leaves parser errors and CommonJS top-level returns to the regular bundler', async () => {
  assert.equal((await transform(imported + 'const x = <View><Text></View>;')).result, null);
  assert.equal(
    (await transform('const marker="import"; module.exports = require("react-native"); return;', { id: js })).result,
    null,
  );
  await assert.rejects(bundle(imported + 'const x = <View><Text></View>;', { enabled: true }), /Unexpected|Parse/);
});

test('wraps islands in JSX attribute values without changing syntax', async () => {
  const source = imported + `const Outer='Outer'; export const value = <Outer item=<View><Text>value</Text></View> />;`;
  const { result } = await transform(source);
  assert.match(result.code, /item=\{__rnwStaticIsland\(\(<View>/);
  assert.doesNotThrow(() => parseAst(result.code, { lang: 'tsx' }));
  const compiled = await bundle(source, { enabled: true });
  assert.equal(compiled.registered.length, 1);
});

test('custom JSX factory pragmas conservatively skip the entire file', async () => {
  for (const pragma of ['@jsx h', '@jsxRuntime classic', '@jsxImportSource custom']) {
    const source = `/** ${pragma} */\n${imported}const value=<View><Text>value</Text></View>`;
    assert.equal((await transform(source)).result, null);
  }
});
