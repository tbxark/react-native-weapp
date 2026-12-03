import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { access, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { test, type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { runInNewContext } from 'node:vm';
import { JSDOM } from 'jsdom';
import { createReactCompilerPlugin } from '../packages/cli/src/build/react-compiler.js';

const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url));
const pinnedReact = JSON.parse(readFileSync(fileURLToPath(new URL('../package.json', import.meta.url)), 'utf8'))
  .peerDependencies.react;
const run = promisify(execFile);
const route = 'pages/index/index';

async function project(t: TestContext) {
  const cwd = await mkdtemp(join(tmpdir(), 'react-native-weapp-compiler-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const files: Record<string, string> = {
    'app.json': JSON.stringify({ expo: { name: 'Compiler fixture', version: '1.2.3', extra: { label: 'shared' } } }),
    'babel.config.cjs': `
      require('node:fs').writeFileSync(require('node:path').join(__dirname, 'babel-ran'), 'unexpected');
      throw new Error('project Babel config must not execute');
    `,
    'App.tsx': `
      import { useState, version as reactVersion } from 'react';
      import { View, Text, Pressable } from 'react-native';
      import Constants from 'expo-constants';
      import { Child, DependencyCounter } from 'compiler-probe';
      import JsxCounter from './JsxCounter';
      import TsCounter from './TsCounter';
      import JsCounter from './JsCounter';
      import { selected } from './selected';
      import { fallback } from './fallback';
      import { generic } from './generic';

      export default function App() {
        const [count, setCount] = useState(0);
        return <View testID="root">
          <Text testID="config">{Constants.expoConfig.name}:{Constants.nativeAppVersion}:{Constants.expoConfig.extra.label}</Text>
          <Text testID="react-version">{reactVersion}</Text>
          <Text testID="selection">{selected}:{fallback}:{generic}</Text>
          <Text testID="count-tsx">{count}</Text>
          <Pressable testID="inc-tsx" onPress={() => setCount(value => value + 1)}><Text>increment</Text></Pressable>
          <View style={{ width: 42 }}><Text>{'island:' + count}</Text></View>
          <Child kind="tsx" />
          <JsxCounter />
          <DependencyCounter />
          <TsCounter />
          <JsCounter />
        </View>;
      }
    `,
    'JsxCounter.jsx': `
      import { useState } from 'react';
      import { View, Text, Pressable } from 'react-native';
      import { Child } from 'compiler-probe';
      export default function JsxCounter() {
        const [count, setCount] = useState(0);
        return <View><Text testID="count-jsx">{count}</Text>
          <Pressable testID="inc-jsx" onPress={() => setCount(value => value + 1)}><Text>increment</Text></Pressable>
          <Child kind="jsx" />
        </View>;
      }
    `,
    'TsCounter.ts': `
      import * as React from 'react';
      import { View, Text, Pressable } from 'react-native';
      import { Child } from 'compiler-probe';
      export default function TsCounter() {
        const [count, setCount] = React.useState<number>(0);
        return React.createElement(View, null,
          React.createElement(Text, { testID: 'count-ts' }, String(count)),
          React.createElement(Pressable, { testID: 'inc-ts', onPress: () => setCount(value => value + 1) }, 'increment'),
          React.createElement(Child, { kind: 'ts' }));
      }
    `,
    'JsCounter.js': `
      import * as React from 'react';
      import { View, Text, Pressable } from 'react-native';
      import { Child } from 'compiler-probe';
      export default function JsCounter() {
        const [count, setCount] = React.useState(0);
        return React.createElement(View, null,
          React.createElement(Text, { testID: 'count-js' }, String(count)),
          React.createElement(Pressable, { testID: 'inc-js', onPress: () => setCount(value => value + 1) }, 'increment'),
          React.createElement(Child, { kind: 'js' }));
      }
    `,
    'selected.weapp.tsx': 'export const selected = "weapp";',
    'selected.native.tsx': 'export const selected = "wrong-native";',
    'selected.tsx': 'export const selected = "wrong-generic";',
    'fallback.native.jsx': 'export const fallback = "native";',
    'fallback.jsx': 'export const fallback = "wrong-generic";',
    'generic.js': 'export const generic = "generic";',
    'node_modules/compiler-probe/package.json': JSON.stringify({
      name: 'compiler-probe',
      main: 'index.jsx',
      type: 'module',
    }),
    'node_modules/compiler-probe/index.jsx': `
      import { useState } from 'react';
      import { View, Text, Pressable } from 'react-native';
      export function Child({ kind }) {
        globalThis.__compilerProbe[kind] = (globalThis.__compilerProbe[kind] || 0) + 1;
        return <Text testID={'child-' + kind}>stable child</Text>;
      }
      export function DependencyCounter() {
        const [count, setCount] = useState(0);
        return <View><Text testID="count-dependency">{count}</Text>
          <Pressable testID="inc-dependency" onPress={() => setCount(value => value + 1)}><Text>increment</Text></Pressable>
          <Child kind="dependency" />
        </View>;
      }
    `,
    'fake-compiler-runtime.js': 'export function c() { throw new Error("fake compiler runtime was used"); }',
  };
  for (const [name, contents] of Object.entries(files)) {
    const file = join(cwd, name);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, contents);
  }
  return cwd;
}

async function configure(cwd: string, options: Record<string, unknown> = {}, extra = '') {
  const file = join(cwd, 'weapp.config.mjs');
  const base = { pages: { [route]: './App.tsx' }, expoConfig: 'app.json', web: true, ...options };
  await writeFile(file, `export default { ...${JSON.stringify(base)}${extra ? `, ${extra}` : ''} };`);
  return file;
}

async function build(cwd: string, config: string) {
  return run(process.execPath, [cli, config], { cwd, maxBuffer: 4 * 1024 * 1024 });
}

function executePage(output: string, probe: Record<string, number>) {
  const modules = new Map<string, { exports: any }>();
  let definition: any;
  let component: any;
  function load(path: string): any {
    if (modules.has(path)) return modules.get(path)!.exports;
    const module = { exports: {} };
    modules.set(path, module);
    runInNewContext(
      readFileSync(path, 'utf8'),
      {
        module,
        exports: module.exports,
        require: (id: string) => load(resolve(dirname(path), id)),
        Page: (value: any) => {
          definition = value;
        },
        Component: (value: any) => {
          component = value;
        },
        __compilerProbe: probe,
        wx: {},
        console,
        performance,
        setTimeout,
        clearTimeout,
        queueMicrotask,
      },
      { filename: path },
    );
    return module.exports;
  }
  load(join(output, 'components/rn-segment/index.js'));
  load(join(output, `${route}.js`));
  assert.ok(component?.lifetimes?.attached, 'generated segment component registers');
  assert.ok(definition?.onLoad, 'generated page registers');
  const page: any = {
    ...definition,
    data: { tree: [] },
    setData(patch: Record<string, any>, callback?: () => void) {
      for (const [path, value] of Object.entries(patch)) {
        const parts = path.replace(/\[(\d+)\]/g, '.$1').split('.');
        let target = this.data;
        for (const part of parts.slice(0, -1)) target = target[part];
        target[parts.at(-1)!] = structuredClone(value);
      }
      callback?.();
    },
  };
  page.onLoad({});
  return page;
}

function nodes(tree: any[]): any[] {
  return tree.flatMap((node) => [node, ...nodes(node.children ?? [])]);
}

function pageNode(page: any, testID: string) {
  const node = nodes(page.data.tree).find((item) => item.testID === testID);
  assert.ok(node, `missing Mini Program node ${testID}`);
  return node;
}

function nodeText(node: any): string {
  return node.type === '#text' ? node.text : (node.children ?? []).map(nodeText).join('');
}

let eventTime = 0;
function tap(page: any, testID: string) {
  const node = pageNode(page, testID);
  page.onWeappEvent({
    type: 'tap',
    timeStamp: ++eventTime,
    currentTarget: { dataset: { nodeId: String(node.id) } },
    detail: {},
  });
}

function islandWithText(page: any, text: string) {
  return nodes(page.data.tree).find((node) => node.shape && node.slots.some((slot: any) => slot.text === text));
}

function checkInteractions(
  readText: (id: string) => string,
  press: (id: string) => void,
  probe: Record<string, number>,
  compiled: boolean,
) {
  assert.equal(readText('config'), 'Compiler fixture:1.2.3:shared');
  assert.equal(readText('react-version'), pinnedReact);
  assert.equal(readText('selection'), 'weapp:native:generic');
  for (const kind of ['tsx', 'jsx', 'dependency', 'ts', 'js']) assert.ok(probe[kind] > 0, `${kind} child rendered`);
  for (const kind of ['tsx', 'jsx', 'dependency', 'ts', 'js']) {
    assert.equal(readText(`count-${kind}`), '0');
    const before = probe[kind];
    press(`inc-${kind}`);
    press(`inc-${kind}`);
    assert.equal(readText(`count-${kind}`), '2');
    if (kind === 'dependency') {
      assert.equal(probe[kind], before + 2, 'dependency components are not compiled');
    } else {
      assert.equal(probe[kind], before + (compiled ? 0 : 2), `${kind} child cache on parent updates`);
    }
  }
}

async function checkWeb(cwd: string, compiled: boolean) {
  const html = await readFile(join(cwd, 'dist-web/index.html'), 'utf8');
  const app = await readFile(join(cwd, 'dist-web/app.js'), 'utf8');
  const dom = new JSDOM(html, { runScripts: 'outside-only', url: 'http://localhost/' });
  try {
    const probe: Record<string, number> = {};
    (dom.window as any).__compilerProbe = probe;
    dom.window.eval(app);
    const get = (id: string) => {
      const element = dom.window.document.querySelector(`[data-testid="${id}"]`);
      assert.ok(element, `missing Web node ${id}`);
      return element;
    };
    checkInteractions(
      (id) => get(id).textContent ?? '',
      (id) => {
        get(id).dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true }));
      },
      probe,
      compiled,
    );
  } finally {
    dom.window.close();
  }
}

test('CLI compiler opt-in preserves both renderers, extension selection, and static islands', async (t) => {
  const modes = [
    { name: 'default off', options: {}, compiled: false, islands: false },
    { name: 'explicitly off', options: { reactCompiler: false }, compiled: false, islands: false },
    { name: 'compiler on', options: { reactCompiler: true }, compiled: true, islands: false },
    {
      name: 'compiler and static islands',
      options: { reactCompiler: true, renderOptimization: { staticIslands: true } },
      compiled: true,
      islands: true,
    },
  ];
  for (const mode of modes) {
    await t.test(mode.name, async (subtest) => {
      const cwd = await project(subtest);
      const config = await configure(cwd, mode.options);
      await build(cwd, config);
      await assert.rejects(access(join(cwd, 'babel-ran')), { code: 'ENOENT' });
      const output = join(cwd, 'dist-weapp');
      const template = await readFile(join(output, 'templates/node.wxml'), 'utf8');
      assert.match(await readFile(join(output, `${route}.wxml`), 'utf8'), /<import src="\/templates\/node\.wxml" \/>/);
      const probe: Record<string, number> = {};
      const page = executePage(output, probe);
      subtest.after(() => page.onUnload());
      assert.ok(
        nodes(page.data.tree).every((node) => !node.segment),
        'fixture fits in the page VM',
      );
      if (mode.islands) {
        const island = islandWithText(page, 'island:0');
        assert.ok(island, 'static island exists before the compiler runs');
        assert.ok(template.includes(`<template name="${island.shape}"`));
      } else {
        assert.doesNotMatch(template, /<template name="s[0-9a-f]+"/);
      }
      checkInteractions(
        (id) => nodeText(pageNode(page, id)),
        (id) => tap(page, id),
        probe,
        mode.compiled,
      );
      if (mode.islands) assert.ok(islandWithText(page, 'island:2'), 'static island reflects updated state');
      await checkWeb(cwd, mode.compiled);
      await assert.rejects(access(join(cwd, 'babel-ran')), { code: 'ENOENT' });
    });
  }
});

test('omitting the compiler option preserves the explicitly disabled output', async (t) => {
  const cwd = await project(t);
  const config = await configure(cwd);
  await build(cwd, config);
  const files = ['dist-weapp/pages/index/index.js', 'dist-weapp/templates/node.wxml', 'dist-web/app.js'];
  const before = await Promise.all(files.map((file) => readFile(join(cwd, file))));
  await configure(cwd, { reactCompiler: false });
  await build(cwd, config);
  const after = await Promise.all(files.map((file) => readFile(join(cwd, file))));
  assert.deepEqual(after, before);
});

test('compiler transforms only eligible real project paths and emits a source map', async (t) => {
  const cwd = await project(t);
  const outside = await mkdtemp(join(tmpdir(), 'react-native-weapp-compiler-outside-'));
  t.after(() => rm(outside, { recursive: true, force: true }));
  const output = join(cwd, 'generated');
  const staging = join(cwd, '.staging');
  await Promise.all([mkdir(output), mkdir(staging)]);
  const code = `import React from 'react'; export function Card({ value }) { return <span>{value}</span>; }`;
  for (const path of [join(output, 'File.tsx'), join(staging, 'File.tsx'), join(outside, 'File.tsx')])
    await writeFile(path, code);
  const outsideLink = join(cwd, 'outside.tsx');
  const dependencyLink = join(cwd, 'dependency.jsx');
  await symlink(join(outside, 'File.tsx'), outsideLink);
  await symlink(join(cwd, 'node_modules/compiler-probe/index.jsx'), dependencyLink);
  const plugin = createReactCompilerPlugin({ cwd, excludePaths: [output, staging] });
  const app = await plugin.transform(code, join(cwd, 'App.tsx'));
  assert.ok(app);
  assert.match(app.code, /react\/compiler-runtime/);
  assert.equal(app.map.version, 3);
  assert.ok(app.map.sources.length > 0);
  for (const path of [
    join(output, 'File.tsx'),
    join(staging, 'File.tsx'),
    outsideLink,
    dependencyLink,
    join(cwd, 'node_modules/compiler-probe/index.jsx'),
    '\0virtual',
    `${join(cwd, 'App.tsx')}?query`,
  ]) {
    assert.equal(await plugin.transform(code, path), null, path);
  }
  const root = fileURLToPath(new URL('../', import.meta.url));
  const ownRuntime = createReactCompilerPlugin({ cwd: root, excludePaths: [] });
  assert.equal(
    await ownRuntime.transform(code, fileURLToPath(new URL('../packages/components/src/index.ts', import.meta.url))),
    null,
  );
});

test('compiler does not add JSX support to plain .js files', async (t) => {
  for (const enabled of [false, true]) {
    const cwd = await project(t);
    await writeFile(
      join(cwd, 'App.js'),
      `import { Text } from 'react-native'; export default function App() { return <Text>not supported</Text>; }`,
    );
    const config = await configure(cwd, { pages: { [route]: './App.js' }, reactCompiler: enabled });
    await assert.rejects(build(cwd, config));
  }
});

test('invalid reactCompiler values fail before creating output', async (t) => {
  const cwd = await project(t);
  for (const value of [null, 0, 1, 'true', [], {}]) {
    const config = await configure(cwd, { reactCompiler: value });
    await assert.rejects(build(cwd, config), (error: any) => {
      assert.match(`${error.message}\n${error.stderr}`, /reactCompiler/i);
      return true;
    });
    for (const dir of ['dist-weapp', 'dist-web']) await assert.rejects(access(join(cwd, dir)), { code: 'ENOENT' });
  }
});

test('Flow dependencies still fail with actionable diagnostics when the compiler is enabled', async (t) => {
  for (const enabled of [false, true]) {
    await t.test(enabled ? 'compiler on' : 'compiler off', async (subtest) => {
      const cwd = await project(subtest);
      const dependency = join(cwd, 'node_modules/flow-probe');
      await mkdir(dependency, { recursive: true });
      await writeFile(join(dependency, 'package.json'), JSON.stringify({ name: 'flow-probe', main: 'index.js' }));
      await writeFile(
        join(dependency, 'index.js'),
        '// @flow\nopaque type Value: number = number;\nexport const value = 1;',
      );
      await writeFile(
        join(cwd, 'App.tsx'),
        'import { value } from "flow-probe"; export default function App() { return value; }',
      );
      const config = await configure(cwd, { reactCompiler: enabled });
      await assert.rejects(build(cwd, config), (error: any) => {
        const message = `${error.message}\n${error.stdout}\n${error.stderr}`;
        assert.match(message, /Flow-typed source.*alias.*exclude/s);
        return true;
      });
      for (const dir of ['dist-weapp', 'dist-web']) await assert.rejects(access(join(cwd, dir)), { code: 'ENOENT' });
      await assert.rejects(access(join(cwd, 'babel-ran')), { code: 'ENOENT' });
    });
  }
});

test('compiler runtime cannot be hijacked or stubbed by alias and exclude rules', async (t) => {
  const rules = [
    { name: 'alias', options: { alias: { 'react/compiler-runtime': './fake-compiler-runtime.js' } }, extra: '' },
    { name: 'string exclusion', options: { exclude: ['react/compiler-runtime'] }, extra: '' },
    { name: 'regex exclusion', options: {}, extra: 'exclude: [/^react\\/compiler-runtime$/]' },
  ];
  for (const rule of rules) {
    await t.test(rule.name, async (subtest) => {
      const cwd = await project(subtest);
      const config = await configure(cwd, { reactCompiler: true, ...rule.options }, rule.extra);
      try {
        await build(cwd, config);
      } catch (error: any) {
        // Rejecting a conflicting rule is also safe; unrelated build errors are not.
        assert.match(`${error.message}\n${error.stderr}`, /react\/compiler-runtime/i);
        for (const dir of ['dist-weapp', 'dist-web']) await assert.rejects(access(join(cwd, dir)), { code: 'ENOENT' });
        return;
      }
      const probe: Record<string, number> = {};
      const page = executePage(join(cwd, 'dist-weapp'), probe);
      subtest.after(() => page.onUnload());
      checkInteractions(
        (id) => nodeText(pageNode(page, id)),
        (id) => tap(page, id),
        probe,
        true,
      );
      await checkWeb(cwd, true);
      await assert.rejects(access(join(cwd, 'babel-ran')), { code: 'ENOENT' });
    });
  }
});
