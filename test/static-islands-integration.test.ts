import test from 'node:test';
import assert from 'node:assert/strict';
import { copyFile, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { runInNewContext } from 'node:vm';
import { buildWeapp } from '../dist/build.js';
import { keyedChildrenBuckets } from '../packages/host-spec/src/host.js';

async function project(t?): Promise<any> {
  const cwd = await mkdtemp(join(tmpdir(), 'weapp-static-islands-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  await writeFile(
    join(cwd, 'App.tsx'),
    `
    import { useState } from 'react';
    import { View, Text, Pressable } from 'react-native';
    export default function App() {
      const [name, setName] = useState('Ada');
      return <View testID="root">
        <View style={{ width: 42 }}><Text>{name}</Text></View>
        <Pressable testID="toggle" onPress={() => setName(name === null ? 'Ada' : null)}><Text>toggle</Text></Pressable>
      </View>;
    }
  `,
  );
  return cwd;
}

function executePage(output?, wx = {}, query = {}): any {
  const modules = new Map<any, any>();
  let definition;
  function load(path?): any {
    if (modules.has(path)) return modules.get(path).exports;
    const module = { exports: {} };
    modules.set(path, module);
    runInNewContext(
      readFileSync(path, 'utf8'),
      {
        module,
        exports: module.exports,
        require: (id) => load(resolve(dirname(path), id)),
        Page: (page) => {
          definition = page;
        },
        Component() {},
        console,
        wx,
        performance,
        setTimeout,
        clearTimeout,
        queueMicrotask,
      },
      { filename: path },
    );
    return module.exports;
  }
  load(join(output, 'pages/index/index.js'));
  const page = {
    ...definition,
    data: { tree: [] },
    updates: [],
    setData(patch, callback): any {
      for (const [path, value] of Object.entries<any>(patch)) {
        const parts = path.replace(/\[(\d+)\]/g, '.$1').split('.');
        let target = this.data;
        for (const part of parts.slice(0, -1)) target = target[part];
        target[parts.at(-1)!] = structuredClone(value);
      }
      this.updates.push(patch);
      callback?.();
    },
  };
  page.onLoad(query);
  return page;
}

function hostChildren(node): any[] {
  const children = node.children ?? [];
  return node.childRows ? children.map(({ id }) => node.childRows[id % keyedChildrenBuckets][`n${id}`]) : children;
}

function nodes(node?): any {
  return [node, ...hostChildren(node).flatMap(nodes)];
}

function tap(page?, testID?): any {
  const node = page.data.tree.flatMap(nodes).find((item) => item.testID === testID);
  assert.ok(node, `missing node ${testID}`);
  page.onWeappEvent({
    type: 'tap',
    timeStamp: Date.now(),
    currentTarget: { dataset: { nodeId: String(node.id) } },
    detail: {},
  });
}

test('keyed children require a local marker and preserve live rows when the marker changes', async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), 'weapp-keyed-children-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  await copyFile(fileURLToPath(new URL('./fixtures/keyed-children.tsx', import.meta.url)), join(cwd, 'App.tsx'));
  await mkdir(join(cwd, 'node_modules'));
  await symlink(fileURLToPath(new URL('../', import.meta.url)), join(cwd, 'node_modules/react-native-weapp'), 'dir');
  const build = (keyedChildren: boolean) =>
    buildWeapp(
      {
        pages: { 'pages/index/index': './App.tsx' },
        outDir: keyedChildren ? 'enabled' : 'disabled',
        renderOptimization: { keyedChildren },
      },
      cwd,
    );

  const [enabled, disabled] = await Promise.all([build(true), build(false)]);
  const find = (page, id: string) => page.data.tree.flatMap(nodes).find((node) => node.testID === id);
  const baseline = executePage(disabled);
  assert.equal(find(baseline, 'keyed-list').childRows, undefined);
  baseline.onUnload();

  const page = executePage(enabled);
  const list = () => find(page, 'keyed-list');
  const row = () => find(page, 'keyed-row-0');
  const count = () => find(page, 'keyed-count').children[0].text;
  const initialId = row().id;
  assert.ok(list().childRows);
  assert.equal(find(page, 'plain-list').childRows, undefined);
  assert.equal(hostChildren(find(page, 'plain-list')).length, 64);
  tap(page, 'keyed-increment');
  assert.equal(count(), '1');
  tap(page, 'insert');
  assert.equal(hostChildren(list())[0].testID, 'keyed-row--1');
  assert.equal(hostChildren(find(page, 'plain-list'))[0].testID, 'plain-row--1');
  assert.equal(row().id, initialId);
  assert.equal(count(), '1');
  tap(page, 'remove');
  assert.equal(find(page, 'keyed-row--1'), undefined);
  assert.equal(hostChildren(list())[1].testID, 'keyed-row-1');
  tap(page, 'toggle');
  assert.equal(list().childRows, undefined);
  tap(page, 'toggle');
  assert.ok(list().childRows);
  assert.equal(row().id, initialId);
  assert.equal(count(), '1');
  tap(page, 'shrink');
  assert.ok(list().childRows);
  assert.equal(hostChildren(list()).length, 63);
  tap(page, 'clear');
  assert.equal(list().childRows, undefined);
  assert.equal(row(), undefined);
  tap(page, 'restore');
  assert.ok(list().childRows);
  assert.notEqual(row().id, initialId);
  assert.equal(count(), '0');
  page.onUnload();

  for (const scroll of ['vertical', 'horizontal']) {
    const scrolled = executePage(enabled, {}, { scroll });
    const scrollView = find(scrolled, 'keyed-list');
    const content = scroll === 'horizontal' ? hostChildren(scrollView)[0] : scrollView;
    assert.ok(content.childRows, `${scroll} should mark the host that owns the rows`);
    assert.equal(hostChildren(content).length, 64);
    assert.equal(find(scrolled, 'plain-list').childRows, undefined);
    scrolled.onUnload();
  }
});

test('opt-in build emits WXML islands and preserves dynamic fallback and event flow', async (t) => {
  for (const reactCompiler of [false, true])
    await t.test(`React Compiler ${reactCompiler ? 'on' : 'off'}`, async (subtest) => {
      const cwd = await project(subtest);
      const config = { pages: { 'pages/index/index': './App.tsx' }, web: true, reactCompiler };
      await buildWeapp({ ...config, outDir: 'baseline', web: { outDir: 'baseline-web' } }, cwd);
      await buildWeapp(
        {
          ...config,
          outDir: 'optimized',
          web: { outDir: 'optimized-web' },
          renderOptimization: { staticIslands: true },
        },
        cwd,
      );
      const baselineTemplate = await readFile(join(cwd, 'baseline/templates/node.wxml'), 'utf8');
      const optimizedTemplate = await readFile(join(cwd, 'optimized/templates/node.wxml'), 'utf8');
      assert.doesNotMatch(baselineTemplate, /<template name="s[0-9a-f]+"/);
      assert.match(optimizedTemplate, /<template name="s[0-9a-f]+"/);
      assert.match(optimizedTemplate, /node\.slots\[2\]\.text/);
      const baseline = executePage(join(cwd, 'baseline'));
      const page = executePage(join(cwd, 'optimized'));
      subtest.after(() => {
        baseline.onUnload();
        page.onUnload();
      });
      const getIsland = () => page.data.tree.flatMap(nodes).find((node) => node.shape);
      assert.equal(getIsland().slots[2].text, 'Ada');
      assert.equal(
        baseline.data.tree.flatMap(nodes).some((node) => node.shape),
        false,
      );
      tap(page, 'toggle');
      assert.equal(getIsland(), undefined);
      tap(page, 'toggle');
      assert.equal(getIsland().slots[2].text, 'Ada');
      const browser = await readFile(join(cwd, 'optimized-web/app.js'), 'utf8');
      const baselineBrowser = await readFile(join(cwd, 'baseline-web/app.js'), 'utf8');
      assert.equal(browser, baselineBrowser);
    });
});

test('profiling is opt-in, data-free, and cannot break page rendering', async (t) => {
  const cwd = await project(t);
  const config = { pages: { 'pages/index/index': './App.tsx' } };
  await buildWeapp({ ...config, outDir: 'plain', web: { outDir: 'plain-web' } }, cwd);
  await buildWeapp(
    {
      ...config,
      outDir: 'profiled',
      web: { outDir: 'profiled-web' },
      renderOptimization: { staticIslands: true, metrics: true },
    },
    cwd,
  );
  const plainBrowser = await readFile(join(cwd, 'plain-web/app.js'), 'utf8');
  const profiledBrowser = await readFile(join(cwd, 'profiled-web/app.js'), 'utf8');
  assert.equal(profiledBrowser, plainBrowser);
  assert.doesNotMatch(profiledBrowser, /__RN_WEAPP_METRICS__/);
  const records: any[] = [];
  const wx = {
    __rnWeappMetrics: (record) => {
      records.push(record);
      throw new Error('observer failure');
    },
  };
  const plain = executePage(join(cwd, 'plain'), wx);
  assert.equal(records.length, 0);
  const profiled = executePage(join(cwd, 'profiled'), wx);
  t.after(() => {
    plain.onUnload();
    profiled.onUnload();
  });
  await Promise.resolve();
  assert.ok(records.some((item) => item.kind === 'commit' && item.nodes > 0));
  const rendered = records.filter((item) => item.kind === 'react-render');
  assert.equal(rendered.length, 1);
  assert.equal(rendered[0].phase, 'mount');
  assert.ok(Number.isFinite(rendered[0].durationMs) && rendered[0].durationMs >= 0);
  assert.ok(records.some((item) => item.kind === 'diff' && item.scope === 'page'));
  assert.ok(records.some((item) => item.kind === 'setData' && item.bytes > 0));
  assert.ok(!JSON.stringify(records).includes('Ada'));
  tap(profiled, 'toggle');
  assert.ok(profiled.updates.length > 1);
  await Promise.resolve();
  const updated = records.filter((item) => item.kind === 'react-render' && item.phase === 'update');
  assert.equal(updated.length, 1);
  assert.ok(Number.isFinite(updated[0].durationMs) && updated[0].durationMs >= 0);
});

test('profiling callbacks cannot reenter a commit or leak rejected promises', async (t) => {
  const cwd = await project(t);
  const config = {
    pages: { 'pages/index/index': './App.tsx' },
    renderOptimization: { staticIslands: true, metrics: true },
  };
  await buildWeapp(config, cwd);
  const output = join(cwd, 'dist-weapp');
  let page;
  let armed = false;
  let fired = false;
  const wx = {
    __rnWeappMetrics(record) {
      if (armed && !fired && record.kind === 'diff') {
        fired = true;
        tap(page, 'toggle');
      }
      return Promise.reject(new Error('observer rejected'));
    },
  };
  page = executePage(output, wx);
  t.after(() => page.onUnload());
  await new Promise<void>((resolve) => setImmediate(resolve));
  armed = true;
  tap(page, 'toggle');
  await new Promise<void>((resolve) => setImmediate(resolve));
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(fired, true);
  assert.equal(page.data.tree.flatMap(nodes).find((node) => node.shape)?.slots[2].text, 'Ada');
  const throwing = Object.defineProperty({}, '__rnWeappMetrics', {
    get() {
      throw new Error('observer getter failed');
    },
  });
  const other = executePage(output, throwing);
  t.after(() => other.onUnload());
  assert.ok(other.data.tree.flatMap(nodes).some((node) => node.shape));
});

test('multiple pages share shapes and rebuilding cannot leave stale templates', async (t) => {
  const cwd = await project(t);
  const firstSource = `import { View, Text } from 'react-native'; export default function Screen(){return <View><Text>{'hello'}</Text></View>}`;
  await writeFile(join(cwd, 'First.jsx'), firstSource);
  await writeFile(join(cwd, 'Second.jsx'), firstSource.replace('hello', 'world'));
  const config = {
    pages: { 'pages/first/index': './First.jsx', 'pages/second/index': './Second.jsx' },
    renderOptimization: { staticIslands: true },
  };
  await buildWeapp(config, cwd);
  const file = join(cwd, 'dist-weapp/templates/node.wxml');
  const first = await readFile(file, 'utf8');
  const names = [...first.matchAll(/<template name="(s[0-9a-f]+)"/g)].map((match) => match[1]);
  assert.equal(names.length, 1);
  await buildWeapp(config, cwd);
  assert.equal(await readFile(file, 'utf8'), first);
  const secondSource = `import { View, Text } from 'react-native'; export default function Screen(){return <View><View/><Text>{'</text>{{evil}}'}</Text></View>}`;
  await writeFile(join(cwd, 'First.jsx'), secondSource);
  await writeFile(join(cwd, 'Second.jsx'), secondSource);
  await buildWeapp(config, cwd);
  const second = await readFile(file, 'utf8');
  assert.ok(!second.includes(`name="${names[0]}"`));
  assert.doesNotMatch(second, /evil/);
  assert.equal([...second.matchAll(/<template name="s[0-9a-f]+"/g)].length, 1);
});

test('failed optimized builds preserve the previous complete output', async (t) => {
  const cwd = await project(t);
  const config = { pages: { 'pages/index/index': './App.tsx' }, renderOptimization: { staticIslands: true } };
  await buildWeapp(config, cwd);
  const output = join(cwd, 'dist-weapp');
  const template = await readFile(join(output, 'templates/node.wxml'), 'utf8');
  const entry = await readFile(join(output, 'pages/index/index.js'), 'utf8');
  await writeFile(
    join(cwd, 'App.tsx'),
    `import { View, Text } from 'react-native'; export default () => <View><Text></View>`,
  );
  await assert.rejects(buildWeapp(config, cwd));
  assert.equal(await readFile(join(output, 'templates/node.wxml'), 'utf8'), template);
  assert.equal(await readFile(join(output, 'pages/index/index.js'), 'utf8'), entry);
  const page = executePage(output);
  t.after(() => page.onUnload());
  assert.ok(page.data.tree.flatMap(nodes).some((node) => node.shape));
});

test('tree-shaken shapes are pruned from emitted WXML', async (t) => {
  const cwd = await project(t);
  await writeFile(
    join(cwd, 'App.tsx'),
    `
    import { View, Text } from 'react-native';
    export function unused() { return <View><View/><Text>unused</Text></View>; }
    export default function App() { return <View><Text>used</Text></View>; }
  `,
  );
  const config = join(cwd, 'weapp.config.mjs');
  await writeFile(
    config,
    `export default { pages: { 'pages/index/index': './App.tsx' }, renderOptimization: { staticIslands: true } };`,
  );
  const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url));
  const { stderr } = await promisify(execFile)(process.execPath, [cli, config]);
  assert.match(stderr, /2 candidates, 2 templates/);
  assert.match(stderr, /1 templates absent from emitted JS literals \(pruned\)/);
  const template = await readFile(join(cwd, 'dist-weapp/templates/node.wxml'), 'utf8');
  assert.equal([...template.matchAll(/<template name="s[0-9a-f]+"/g)].length, 1);
  const page = executePage(join(cwd, 'dist-weapp'));
  t.after(() => page.onUnload());
  assert.equal(page.data.tree[0].slots[2].text, 'used');
});

test('concurrent projects keep separate shape registries', async (t) => {
  const first = await project(t);
  const second = await project(t);
  await writeFile(
    join(first, 'App.tsx'),
    `import { View, Text } from 'react-native'; export default () => <View><Text>one</Text></View>`,
  );
  await writeFile(
    join(second, 'App.tsx'),
    `import { View, Text } from 'react-native'; export default () => <View><View/><Text>two</Text></View>`,
  );
  const config = { pages: { 'pages/index/index': './App.tsx' }, renderOptimization: { staticIslands: true } };
  await Promise.all([buildWeapp(config, first), buildWeapp(config, second)]);
  const files = await Promise.all(
    [first, second].map((cwd) => readFile(join(cwd, 'dist-weapp/templates/node.wxml'), 'utf8')),
  );
  const shapes = files.map((text) => [...text.matchAll(/<template name="(s[0-9a-f]+)"/g)].map((match) => match[1]));
  assert.equal(shapes[0].length, 1);
  assert.equal(shapes[1].length, 1);
  assert.notEqual(shapes[0][0], shapes[1][0]);
  assert.ok(!files[0].includes(shapes[1][0]));
  assert.ok(!files[1].includes(shapes[0][0]));
});

test('excluded react-native imports cannot be optimized', async (t) => {
  const cwd = await project(t);
  await buildWeapp(
    {
      pages: { 'pages/index/index': './App.tsx' },
      exclude: ['react-native'],
      renderOptimization: { staticIslands: true },
    },
    cwd,
  );
  const template = await readFile(join(cwd, 'dist-weapp/templates/node.wxml'), 'utf8');
  assert.doesNotMatch(template, /<template name="s[0-9a-f]+"/);
});

test('valid CommonJS top-level return remains buildable in both modes', async (t) => {
  const cwd = await project(t);
  await writeFile(join(cwd, 'helper.js'), `const marker='import'; module.exports = require('react-native'); return;`);
  await writeFile(
    join(cwd, 'App.tsx'),
    `import Native from './helper'; export default function App(){ return <Native.View><Native.Text>ok</Native.Text></Native.View>; }`,
  );
  const config = { pages: { 'pages/index/index': './App.tsx' } };
  await buildWeapp({ ...config, outDir: 'commonjs-baseline' }, cwd);
  await buildWeapp({ ...config, outDir: 'commonjs-optimized', renderOptimization: { staticIslands: true } }, cwd);
  await buildWeapp(
    { ...config, outDir: 'commonjs-compiler', reactCompiler: true, renderOptimization: { staticIslands: true } },
    cwd,
  );
  for (const output of ['commonjs-baseline', 'commonjs-optimized', 'commonjs-compiler']) {
    const page = executePage(join(cwd, output));
    t.after(() => page.onUnload());
    assert.equal(page.data.tree[0].children[0].children[0].text, 'ok');
  }
});

test('verification example supports opt-in, data-free profiling in both builds', async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), 'weapp-static-example-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  await mkdir(join(cwd, 'examples'));
  for (const name of ['StaticIslands.tsx', 'Verify.tsx']) {
    await copyFile(fileURLToPath(new URL(`../examples/${name}`, import.meta.url)), join(cwd, 'examples', name));
  }
  const config = join(cwd, 'weapp.static-islands.config.mjs');
  await copyFile(fileURLToPath(new URL('../weapp.static-islands.config.mjs', import.meta.url)), config);
  const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url));
  const run = promisify(execFile);
  const build = (staticIslands, metrics) =>
    run(process.execPath, [cli, config], {
      env: {
        ...process.env,
        STATIC_ISLANDS: String(staticIslands),
        RENDER_METRICS: String(metrics),
        WEAPP_APPID: 'touristappid',
      },
    });
  await build(false, false);
  const offWx: Record<string, any> = {};
  const off = executePage(join(cwd, 'dist-weapp-static-baseline'), offWx);
  t.after(() => off.onUnload());
  assert.equal(offWx.__rnWeappMetricRecords, undefined);
  for (const enabled of [false, true]) {
    await build(enabled, true);
    const wx: Record<string, any> = {};
    const dir = enabled ? 'dist-weapp-static-islands' : 'dist-weapp-static-baseline';
    const page = executePage(join(cwd, dir), wx);
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.ok(wx.__rnWeappMetricRecords.some((record) => record.kind === 'commit'));
    assert.ok(wx.__rnWeappMetricRecords.some((record) => record.kind === 'setData'));
    assert.equal(
      page.data.tree.flatMap(nodes).some((node) => node.shape),
      enabled,
    );
    tap(page, 'island-next');
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.ok(!JSON.stringify(wx.__rnWeappMetricRecords).includes('静态岛文本'));
    page.onUnload();
  }
});

test('static island configuration rejects invalid input', async (t) => {
  const cwd = await project(t);
  const config = { pages: { 'pages/index/index': './App.tsx' } };
  for (const renderOptimization of [
    true,
    [],
    { staticIslands: 'yes' },
    { keyedChildren: 'yes' },
    { metrics: 'yes' },
    { staticIsland: true },
  ]) {
    await assert.rejects(buildWeapp({ ...config, renderOptimization }, cwd), /renderOptimization/);
  }
});
