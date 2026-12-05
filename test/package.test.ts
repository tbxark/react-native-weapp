import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { cp, lstat, mkdir, mkdtemp, readFile, readdir, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { runInNewContext } from 'node:vm';
import { createElement, Fragment, Suspense, useMemo, useState } from 'react';
import { templateDepth } from '../packages/host-spec/src/host.js';
import { nativeEvent, Pressable } from '../packages/components/src/components/primitives.js';
import { mount } from '../packages/runtime/src/runtime/renderer.js';

const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url));
const dashboard = fileURLToPath(new URL('./fixtures/dashboard.tsx', import.meta.url));
const components = fileURLToPath(new URL('../examples/Components.tsx', import.meta.url));
const run = promisify(execFile);

function loadProject(output?): any {
  const modules = new Map<any, any>();
  let definition;
  let componentDefinition;
  const wxMock = {
    resizeListeners: new Set<any>(),
    layoutCalls: [],
    recordLayout(name, layout): any {
      (this as any).layoutCalls.push([name, layout]);
    },
    onWindowResize(callback) {
      this.resizeListeners.add(callback);
    },
    offWindowResize(callback) {
      this.resizeListeners.delete(callback);
    },
  };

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
        Component: (component) => {
          componentDefinition = component;
        },
        console,
        wx: wxMock,
        setTimeout,
        clearTimeout,
      },
      { filename: path },
    );
    return module.exports;
  }

  function assignPatch(target?, change?): any {
    for (const [path, value] of Object.entries<any>(change)) {
      const parts = path.match(/\w+/g)!;
      const property = parts.pop()!;
      const parent = parts.reduce((current, key) => current[key], target.data);
      parent[property] = structuredClone(value);
    }
  }

  return (route, query, { autoSegments = true, rectFor = () => ({ left: 0, top: 0, width: 0, height: 0 }) } = {}) => {
    load(join(output, 'components/rn-segment/index.js'));
    load(join(output, `${route}.js`));
    const patches: any[] = [];
    const queries: any[] = [];
    const instances = new Map<any, any>();
    let syncing = false;
    let syncAgain = false;
    let page;

    function requestSync(): any {
      if (syncing) {
        syncAgain = true;
        return;
      }
      syncing = true;
      do {
        syncAgain = false;
        syncSegments();
      } while (syncAgain);
      syncing = false;
    }

    function selectorQuery(this: any): any {
      const selectors: any[] = [];
      const instance: any = this;
      return {
        select(selector) {
          selectors.push(selector);
          return this;
        },
        boundingClientRect() {
          return this;
        },
        exec(callback): any {
          queries.push({ instance, selectors: [...selectors] });
          queueMicrotask(() => callback(selectors.map((selector) => (rectFor as any)(selector))));
        },
      };
    }

    function createInstance(id?): any {
      const instance = {
        properties: { segment: id },
        data: { tree: [] },
        patches: [],
        createSelectorQuery: selectorQuery,
        setData(change, callback): any {
          this.patches.push(structuredClone(change));
          assignPatch(this, change);
          if (autoSegments) requestSync();
          if (callback) queueMicrotask(() => callback.call(this));
        },
        ...componentDefinition.methods,
      };
      instances.set(id, instance);
      componentDefinition.lifetimes.attached.call(instance);
      return instance;
    }

    function syncSegments(): any {
      const reachable = new Set<any>();
      const entered = new Set<any>();
      const walk = (tree) => {
        for (const node of tree) {
          walk(node.children ?? []);
          if (!node.segment) continue;
          reachable.add(node.id);
          const instance = instances.get(node.id) ?? createInstance(node.id);
          if (!entered.has(node.id)) {
            entered.add(node.id);
            walk(instance.data.tree);
          }
        }
      };
      walk(page.data.tree);
      for (const [id, instance] of [...instances]) {
        if (!reachable.has(id)) {
          componentDefinition.lifetimes.detached.call(instance);
          instances.delete(id);
        }
      }
    }

    page = {
      ...definition,
      data: { tree: [] },
      createSelectorQuery: selectorQuery,
      setData(change, callback): any {
        patches.push(structuredClone(change));
        assignPatch(this, change);
        if (autoSegments) requestSync();
        if (callback) queueMicrotask(() => callback.call(this));
      },
    };
    page.weappInstances = instances;
    page.weappWx = wxMock;
    page.weappSyncSegments = requestSync;
    page.onLoad(query);
    return { page, patches, instances, queries, syncSegments: requestSync };
  };
}

function nodes(tree?, instances?): any {
  const walk = (items, entered = new Set<any>()) =>
    items.flatMap((node) => {
      const instance = node.segment ? instances?.get(node.id) : undefined;
      const nested = instance && !entered.has(node.id) ? walk(instance.data.tree, new Set([...entered, node.id])) : [];
      return [node, ...walk(node.children ?? [], entered), ...nested];
    });
  return walk(tree);
}

const getNode = (page, testID) => nodes(page.data.tree, page.weappInstances).find((entry) => entry.testID === testID);
const allText = (tree, instances) =>
  nodes(tree, instances)
    .map((node) => node.text)
    .join(' ');

function dispatch(page?, testID?, type?, detail?): any {
  const node = getNode(page, testID);
  assert.ok(node, `Missing control ${testID}`);
  return page.onWeappEvent({ type, currentTarget: { dataset: { nodeId: String(node.id) } }, detail, timeStamp: 1 });
}

function press(page?, testID?): any {
  return dispatch(page, testID, 'tap', { x: 10, y: 20 });
}

test('Expo integration lock records the local package dependency closure', async () => {
  const manifest = JSON.parse(await readFile(fileURLToPath(new URL('../package.json', import.meta.url)), 'utf8'));
  const lock = await readFile(
    fileURLToPath(new URL('../examples/expo-integration/pnpm-lock.yaml', import.meta.url)),
    'utf8',
  );
  assert.match(lock, /react-native-weapp:\n\s+specifier: file:\.\.\/\.\./);
  const local = lock.match(/^  react-native-weapp@file:\.\.\/\.\.:\n([\s\S]*?)(?=\n  \S)/m)?.[1];
  const snapshot = lock.match(/^  react-native-weapp@file:\.\.\/\.\.\([^\n]*:\n([\s\S]*?)(?=\n  \S)/m)?.[1];
  assert.ok(local && snapshot);
  for (const name of manifest.bundledDependencies) assert.ok(local.includes(`- '${name}'`), name);
  for (const [name, version] of Object.entries<string>(manifest.dependencies)) {
    if (name.startsWith('@react-native-weapp/')) continue;
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    assert.match(
      snapshot,
      new RegExp(`^\\s+(?:'${escaped}'|${escaped}): ${version.replaceAll('.', '\\.')}(?:\\(|$)`, 'm'),
      name,
    );
  }
  assert.match(local, /react: 19\.3\.0/);
  assert.match(local, /hasBin: true/);
});

test('packed CLI, public entries and declarations work in a physical copy outside the repository', async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), 'react-native-weapp-packed-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const root = fileURLToPath(new URL('../', import.meta.url));
  const require = createRequire(import.meta.url);
  const original = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
  // Packing must not rebuild the shared dist/ while other CLI tests use it.
  const packed = await run(process.execPath, ['--import', 'tsx', join(root, 'scripts/pack-workspace.ts'), cwd], {
    cwd: root,
  });
  const archive = packed.stdout.trim();
  assert.equal(dirname(await realpath(archive)), await realpath(cwd));
  const listing = await run('tar', ['-tzf', archive]);
  const files = new Set<string>(
    listing.stdout
      .trim()
      .split('\n')
      .map((file) => file.replace(/^package\//, '')),
  );
  for (const path of [
    'package.json',
    'dist/index.js',
    'dist/web.js',
    'dist/wx.js',
    'dist/config.js',
    'dist/cli.js',
    'types/index.d.ts',
    'types/web.d.ts',
    'types/wx.d.ts',
    'types/config.d.ts',
  ]) {
    assert.ok(files.has(path), `Missing packed entry: ${path}`);
  }
  assert.deepEqual(
    [...files].filter((path) => /^(?:src|test|examples|docs)\//.test(path) || path === 'plan.md'),
    [],
  );

  const modules = join(cwd, 'node_modules');
  await mkdir(modules);
  await run('tar', ['-xzf', archive, '-C', modules]);
  const installed = join(modules, 'react-native-weapp');
  await rename(join(modules, 'package'), installed);
  assert.equal((await lstat(installed)).isSymbolicLink(), false);
  const manifest = JSON.parse(await readFile(join(installed, 'package.json'), 'utf8'));
  assert.deepEqual(manifest.exports, original.exports);
  assert.deepEqual(manifest.bin, original.bin);
  assert.equal(manifest.types, original.types);
  assert.equal(manifest.peerDependencies.react, original.peerDependencies.react);
  const internal = ['host-spec', 'runtime', 'components', 'shims', 'cli', 'web'];
  for (const name of internal) {
    const scoped = `@react-native-weapp/${name}`;
    const location = join(installed, 'node_modules', '@react-native-weapp', name);
    assert.equal((await lstat(location)).isSymbolicLink(), false);
    const bundled = JSON.parse(await readFile(join(location, 'package.json'), 'utf8'));
    assert.equal(bundled.name, scoped);
    assert.equal(bundled.version, manifest.dependencies[scoped]);
    assert.ok(manifest.bundledDependencies.includes(scoped));
    for (const field of ['dependencies', 'peerDependencies', 'optionalDependencies']) {
      assert.ok(
        Object.values<string>(bundled[field] ?? {}).every((range) => !range.startsWith('workspace:')),
        `${scoped} ${field}`,
      );
    }
  }
  for (const entry of Object.values<{ types: string; default: string }>(manifest.exports)) {
    assert.ok((await readFile(resolve(installed, entry.types), 'utf8')).length);
    assert.ok((await readFile(resolve(installed, entry.default), 'utf8')).length);
  }
  assert.match(
    await readFile(resolve(installed, manifest.bin['react-native-weapp']), 'utf8'),
    /^#!\/usr\/bin\/env node\n/,
  );

  async function packageManifest(name: string, from: NodeRequire) {
    try {
      return await realpath(from.resolve(`${name}/package.json`));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ERR_PACKAGE_PATH_NOT_EXPORTED') throw error;
      for (const path of from.resolve.paths(name) ?? []) {
        try {
          const candidate = await realpath(join(path, name, 'package.json'));
          if (JSON.parse(await readFile(candidate, 'utf8')).name === name) return candidate;
        } catch (cause) {
          if ((cause as NodeJS.ErrnoException).code !== 'ENOENT') throw cause;
        }
      }
      throw error;
    }
  }
  const rootSources = new Map<string, string>();
  const copies: { name: string; source: string; destination: string }[] = [];
  for (const name of [
    'react',
    'react-reconciler',
    'scheduler',
    '@types/react',
    'csstype',
    'rolldown',
    '@babel/core',
    'babel-plugin-react-compiler',
  ]) {
    const from =
      name === 'scheduler'
        ? createRequire(require.resolve('react-reconciler/package.json'))
        : name === 'csstype'
          ? createRequire(require.resolve('@types/react/package.json'))
          : require;
    const source = await packageManifest(name, from);
    rootSources.set(name, source);
    copies.push({ name, source, destination: join(modules, name) });
  }
  for (let index = 0; index < copies.length; index++) {
    const item = copies[index];
    const pkg = JSON.parse(await readFile(item.source, 'utf8'));
    const localRequire = createRequire(item.source);
    for (const [name, optional] of [
      ...Object.keys(pkg.dependencies ?? {}).map((name) => [name, false] as const),
      ...Object.keys(pkg.optionalDependencies ?? {}).map((name) => [name, true] as const),
    ]) {
      let source;
      try {
        source = await packageManifest(name, localRequire);
      } catch (error) {
        if (optional && (error as NodeJS.ErrnoException).code === 'MODULE_NOT_FOUND') continue;
        throw error;
      }
      const rootSource = rootSources.get(name);
      if (rootSource === source) continue;
      const destination = rootSource ? join(item.destination, 'node_modules', name) : join(modules, name);
      if (!rootSource) rootSources.set(name, source);
      if (!copies.some((copy) => copy.destination === destination)) copies.push({ name, source, destination });
    }
  }
  for (const { name, source, destination } of copies) {
    await mkdir(dirname(destination), { recursive: true });
    await cp(dirname(source), destination, { recursive: true, dereference: true });
    assert.equal((await lstat(destination)).isSymbolicLink(), false, name);
  }
  await writeFile(join(cwd, 'package.json'), JSON.stringify({ type: 'module', private: true }));
  const facade = await import('../src/index.js');
  const wx = await import('../src/wx.js');
  const web = await import('../src/web.js');
  const expected = [Object.keys(facade).sort(), Object.keys(wx).sort(), Object.keys(web).sort()];
  const probe = `
    import assert from 'node:assert/strict';
    import { realpathSync } from 'node:fs';
    import { createRequire } from 'node:module';
    import { fileURLToPath } from 'node:url';
    import { sep } from 'node:path';
    import * as rn from 'react-native-weapp';
    import * as wx from 'react-native-weapp/wx';
    import * as web from 'react-native-weapp/web';
    import * as React from 'react';
    assert.deepEqual([Object.keys(rn).sort(), Object.keys(wx).sort(), Object.keys(web).sort()], ${JSON.stringify(expected)});
    const paths = ['react-native-weapp', 'react-native-weapp/wx', 'react-native-weapp/web', 'react', 'react-reconciler', 'scheduler']
      .map(name => realpathSync(fileURLToPath(import.meta.resolve(name))));
    const prefix = realpathSync(${JSON.stringify(modules)}) + sep;
    for (const path of paths) assert.ok(path.startsWith(prefix), path);
    const facadeRequire = createRequire(fileURLToPath(import.meta.resolve('react-native-weapp')));
    const modulesWithContext = ['@react-native-weapp/components/wx', '@react-native-weapp/web/web/web', '@react-native-weapp/shims/shims/expo-camera', '@react-native-weapp/cli/build/paths'].map(name => facadeRequire.resolve(name));
    const contexts = modulesWithContext.map(path => realpathSync(createRequire(path).resolve('@react-native-weapp/runtime/runtime/page-context')));
    assert.equal(new Set(contexts).size, 1);
    assert.ok(contexts[0].startsWith(realpathSync(${JSON.stringify(installed)}) + sep));
    assert.equal(React.version, ${JSON.stringify(original.peerDependencies.react)});
    assert.equal(rn.Platform.OS, 'weapp');
    assert.equal(rn.Platform.Version, '0');
    assert.equal(rn.Platform.select({ native: 'native', default: 'default' }), 'native');
    const view = rn.View({ style: { width: 10 } });
    assert.equal(view.type, 'view');
    assert.match(view.props.style, /width:10px/);
    assert.equal(web.renderToHTML([{ id: 1, type: 'view', children: [{ id: 2, type: '#text', text: '<&' }] }]), '<div>&lt;&amp;</div>');
    const button = wx.WeappButton({ title: 'Share', openType: 'share' });
    assert.equal(button.type, 'button');
    assert.equal(button.props.attributes['open-type'], 'share');
    const map = wx.WeappNative({ type: 'map', attributes: { latitude: 1, longitude: 2 } });
    assert.equal(map.type, 'map');
    assert.deepEqual(map.props.attributes, { latitude: 1, longitude: 2 });
    assert.equal(wx.LaunchScene.CHAT, 1007);
    await assert.rejects(wx.login(), /wx.login is unavailable/);
    await assert.rejects(wx.requestSubscribeMessage({ tmplIds: ['not-a-real-template'] }), /wx.requestSubscribeMessage is unavailable/);
    console.log(JSON.stringify({ paths, exports: [Object.keys(rn).length, Object.keys(wx).length, Object.keys(web).length] }));
  `;
  const smoke = await run(process.execPath, ['--input-type=module', '--eval', probe], {
    cwd,
    env: { ...process.env, NODE_PATH: '' },
  });
  assert.equal(JSON.parse(smoke.stdout).paths.length, 6);

  const consumer = join(cwd, 'consumer.tsx');
  await writeFile(
    consumer,
    `
    import { Platform, View, type WeappBuildConfig } from 'react-native-weapp';
    import { WeappButton, WeappNative, useShareMessage, type RequestPaymentOptions } from 'react-native-weapp/wx';
    import { renderToHTML } from 'react-native-weapp/web';
    const config: WeappBuildConfig = { pages: { 'pages/index/index': './App.tsx' }, share: { message: true, timeline: true } };
    const payment: RequestPaymentOptions = { timeStamp: '1', nonceStr: 'not-a-real-order', package: 'prepay_id=fixture', paySign: 'fixture', signType: 'RSA' };
    function Screen() {
      useShareMessage({ title: Platform.OS, path: '/pages/index/index' });
      return <View><WeappButton title="Share" openType="share" onGetPhoneNumber={event => { const code: string | undefined = event.nativeEvent.code; void code; }} /><WeappNative type="map" attributes={{ latitude: 1, longitude: 2 }} events={{ markertap: event => event.nativeEvent.markerId.toFixed() }} /></View>;
    }
    void [config, payment, Screen, renderToHTML([])];
  `,
  );
  await run(
    process.execPath,
    [
      require.resolve('typescript/lib/tsc.js'),
      '--noEmit',
      '--strict',
      '--module',
      'NodeNext',
      '--lib',
      'ES2022,DOM',
      '--jsx',
      'react-jsx',
      '--ignoreConfig',
      '--types',
      'react',
      '--typeRoots',
      join(modules, '@types'),
      consumer,
    ],
    { cwd },
  );

  await writeFile(
    join(cwd, 'App.tsx'),
    `
    import { useState } from 'react';
    import { Platform, Pressable, Text, View } from 'react-native';
    import PlatformDeep from 'react-native/Libraries/Utilities/Platform';
    import { WeappButton, WeappNative, useShareMessage } from 'react-native-weapp/wx';
    function Controls() {
      const [count, setCount] = useState(0);
      useShareMessage({ title: 'Packed ' + count, path: '/pages/index/index' });
      return <View>
        <Text testID="packed-status">{Platform.OS + ':' + (Platform === PlatformDeep) + ':' + count}</Text>
        <Pressable testID="packed-increment" onPress={() => setCount(value => value + 1)}><Text>Increment</Text></Pressable>
        <WeappButton testID="packed-share" title="Share" openType="share" />
        <WeappNative type="map" testID="packed-map" attributes={{ id: 'packed-native-map', latitude: 1, longitude: 2 }} />
      </View>;
    }
    export default function App() {
      let tree = <Controls />;
      for (let depth = 0; depth < ${templateDepth + 3}; depth++) tree = <View>{tree}</View>;
      return tree;
    }
  `,
  );
  const config = join(cwd, 'weapp.config.mjs');
  await writeFile(
    config,
    `export default { pages: { 'pages/index/index': './App.tsx' }, share: { message: true }, web: true, reactCompiler: true };`,
  );
  const build = await run(process.execPath, [resolve(installed, manifest.bin['react-native-weapp']), config], {
    cwd,
    env: { ...process.env, NODE_PATH: '' },
  });
  assert.match(build.stdout, /WeChat Mini Program built at/);
  assert.match(build.stdout, /Web build at/);
  assert.ok((await readFile(join(cwd, 'dist-web/index.html'), 'utf8')).includes('<script'));
  const output = join(cwd, 'dist-weapp');
  const { page, instances } = loadProject(output)('pages/index/index');
  assert.ok(instances.size > 0);
  assert.ok(allText(page.data.tree, instances).includes('weapp:true:0'));
  assert.equal(getNode(page, 'packed-share').attributes['open-type'], 'share');
  assert.equal(getNode(page, 'packed-map').attributes.id, 'packed-native-map');
  assert.match(await readFile(join(output, 'templates/node.wxml'), 'utf8'), /<map\s/);
  assert.deepEqual(structuredClone(page.onShareAppMessage({ from: 'menu' })), {
    title: 'Packed 0',
    path: '/pages/index/index',
  });
  press(page, 'packed-increment');
  assert.ok(allText(page.data.tree, instances).includes('weapp:true:1'));
  assert.deepEqual(structuredClone(page.onShareAppMessage({ from: 'button' })), {
    title: 'Packed 1',
    path: '/pages/index/index',
  });
  page.onUnload();
  assert.equal(page.weappShareHandlers.message.size, 0);
});

test('CLI builds the shared dashboard and a second page with incremental updates', async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), 'react-native-weapp-test-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));

  await writeFile(
    join(cwd, 'Details.tsx'),
    `
    import { View, Text, Pressable, Platform } from 'react-native';
    import { useState } from 'react';
    export default function Details({ query }) {
      const [active, setActive] = useState(false);
      return <View style={{ borderBottomWidth: 1, borderBottomColor: '#123', paddingHorizontal: 4, paddingLeft: 9 }}>
        <Text>{query.name} <Text style={{ fontWeight: '700' }}>{Platform.OS}</Text></Text>
        <Pressable testID="disabled" disabled onPress={() => setActive(true)}><Text>Disabled</Text></Pressable>
        <Pressable testID="activate" onPress={(event) => setActive(event.nativeEvent.pageX === 10)}><Text>{active ? 'Active' : 'Idle'}</Text></Pressable>
      </View>;
    }
  `,
  );
  const configFile = join(cwd, 'weapp.config.mjs');
  const config = {
    pages: { 'pages/home/index': dashboard, 'pages/details/index': './Details.tsx' },
    window: { navigationBarTitleText: 'Demo' },
  };
  await writeFile(configFile, `export default ${JSON.stringify(config)};`);
  await run(process.execPath, [cli, configFile]);
  const output = join(cwd, 'dist-weapp');
  assert.deepEqual(JSON.parse(await readFile(join(output, 'app.json'), 'utf8')), {
    pages: ['pages/home/index', 'pages/details/index'],
    window: config.window,
    lazyCodeLoading: 'requiredComponents',
  });
  assert.match(await readFile(join(output, 'templates/node.wxml'), 'utf8'), /<scroll-view[^>]+scroll-y=/);

  const load = loadProject(output);
  const { page, patches } = load('pages/home/index');
  assert.deepEqual(Object.keys(patches[0]), ['tree']);
  assert.ok(nodes(page.data.tree).some(({ text }) => text === '¥2,486'));
  press(page, 'period-本周');
  assert.ok(nodes(page.data.tree).some(({ text }) => text === '¥16,842'));
  assert.ok(Object.keys(patches[1]).some((path) => path.endsWith('.text')));
  assert.ok(!Object.hasOwn(patches[1], 'tree'));
  assert.ok(JSON.stringify(patches[1]).length < JSON.stringify(patches[0]).length);
  press(page, 'filter-orders');
  const filtered = nodes(page.data.tree).map(({ text }) => text ?? '');
  assert.ok(filtered.includes('2'));
  assert.ok(filtered.some((text) => text.includes('埃塞俄比亚')));
  assert.ok(!filtered.some((text) => text.includes('冰美式')));
  press(page, 'filter-orders');
  assert.ok(nodes(page.data.tree).some(({ text }) => (text ?? '').includes('冰美式')));

  const detail = load('pages/details/index', { name: 'Details' });
  const [root] = detail.page.data.tree;
  assert.match(root.style, /border-top-width:0px/);
  assert.match(root.style, /border-bottom-width:1px/);
  assert.match(root.style, /padding-left:9px/);
  assert.match(root.style, /padding-right:4px/);
  const label = root.children[0];
  assert.ok(label.children.some((node) => node.type === 'text' && node.children[0].text === 'weapp'));
  press(detail.page, 'disabled');
  assert.equal(detail.patches.length, 1);
  press(detail.page, 'activate');
  assert.ok(nodes(detail.page.data.tree).some(({ text }) => text === 'Active'));
  detail.page.onUnload();
  press(detail.page, 'activate');
  assert.equal(detail.patches.length, 2);

  await run(process.execPath, [cli, configFile]);
  await writeFile(configFile, 'export default { pages: { "pages/index/index": "./Missing.tsx" } };');
  await assert.rejects(run(process.execPath, [cli, configFile]));
  assert.deepEqual(JSON.parse(await readFile(join(output, 'app.json'), 'utf8')).pages, [
    'pages/home/index',
    'pages/details/index',
  ]);
});

test('the core components compile and respond to WeChat host events', async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), 'react-native-weapp-components-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const configFile = join(cwd, 'weapp.config.mjs');
  await writeFile(configFile, `export default { pages: { 'pages/index/index': ${JSON.stringify(components)} } };`);
  await run(process.execPath, [cli, configFile]);
  const output = join(cwd, 'dist-weapp');
  const wxml = await readFile(join(output, 'templates/node.wxml'), 'utf8');
  for (const host of ['view', 'text', 'image', 'input', 'textarea', 'switch', 'button', 'progress', 'scroll-view']) {
    assert.match(wxml, new RegExp(`<${host}\\s`));
  }

  const { page, patches } = loadProject(output)('pages/index/index');
  const image = getNode(page, 'local-image');
  assert.equal(image.type, 'image');
  assert.equal(image.attributes.mode, 'aspectFit');
  assert.match(image.attributes.src, /^\/assets\/[\da-f]+-swatch\.png$/);
  const asset = await readFile(join(output, image.attributes.src));
  assert.deepEqual(asset, await readFile(new URL('../examples/swatch.png', import.meta.url)));
  assert.equal(getNode(page, 'multiline-input').type, 'textarea');
  assert.equal(getNode(page, 'search-input').attributes['confirm-type'], 'search');
  assert.match(allText(page.data.tree, page.weappInstances), /饮品.*VirtualView/);
  assert.ok(nodes(page.data.tree).some((node) => node.type === 'progress' && node.attributes.percent === 65));

  assert.equal(dispatch(page, 'search-input', 'input', { value: '手冲' }), '手冲');
  assert.equal(getNode(page, 'search-input').attributes.value, '手冲');
  assert.doesNotMatch(allText([getNode(page, 'products')], page.weappInstances), /燕麦/);
  assert.match(allText([getNode(page, 'products')], page.weappInstances), /手冲/);
  dispatch(page, 'search-input', 'input', { value: '不存在' });
  assert.match(allText([getNode(page, 'products')], page.weappInstances), /没有匹配的饮品/);
  dispatch(page, 'multiline-input', 'input', { value: '备注\n下一行' });
  assert.equal(getNode(page, 'multiline-input').attributes.value, '备注\n下一行');
  dispatch(page, 'availability', 'change', { value: true });
  assert.equal(getNode(page, 'availability').attributes.checked, true);
  assert.match(allText([getNode(page, 'availability-label')], page.weappInstances), /营业中/);

  dispatch(page, 'pressable', 'touchstart', {});
  assert.match(allText([getNode(page, 'pressable')], page.weappInstances), /按下中/);
  dispatch(page, 'pressable', 'touchcancel', {});
  assert.doesNotMatch(allText([getNode(page, 'pressable')], page.weappInstances), /按下中/);
  dispatch(page, 'pressable', 'longpress', {});
  assert.match(allText([getNode(page, 'action-label')], page.weappInstances), /已长按/);

  const scroll = getNode(page, 'component-scroll');
  assert.equal(scroll.attributes['refresher-enabled'], true);
  dispatch(page, 'component-scroll', 'refresherrefresh', {});
  assert.equal(getNode(page, 'component-scroll').attributes['refresher-triggered'], true);
  assert.match(allText([getNode(page, 'action-label')], page.weappInstances), /已刷新/);
  press(page, 'open-modal');
  assert.match(allText(page.data.tree, page.weappInstances), /弹层内容/);
  press(page, 'close-modal');
  assert.doesNotMatch(allText(page.data.tree, page.weappInstances), /弹层内容/);
  press(page, 'open-drawer');
  assert.ok(getNode(page, 'close-drawer'));
  press(page, 'close-drawer');
  assert.ok(!getNode(page, 'close-drawer'));
  assert.ok(patches.slice(1).every((patch) => !Object.hasOwn(patch, 'tree')));
  page.onUnload();
});

test('renderer serialization reuses clean subtree snapshots', () => {
  const writes: any[] = [];
  function Changing(): any {
    const [value, setValue] = useState('one');
    return (createElement as any)(
      'view',
      { testID: 'changing', events: { tap: () => setValue('two') } },
      (createElement as any)('text', {}, value),
    );
  }
  const fixed = (name) => (createElement as any)('view', { testID: name }, (createElement as any)('text', {}, name));
  const root = mount(
    (createElement as any)(Fragment, null, (createElement as any)(Changing), fixed('left'), fixed('right')),
    (tree) => writes.push(tree),
  );
  assert.equal(writes.length, 1);
  root.dispatch(writes[0][0].id, { type: 'tap' });
  assert.equal(writes.length, 2);
  assert.notEqual(writes[0][0], writes[1][0]);
  assert.equal(writes[1][0].children[0].children[0].text, 'two');
  assert.equal(writes[0][1], writes[1][1]);
  assert.equal(writes[0][2], writes[1][2]);
  root.unmount();
});

test('synthetic events expose RN methods and press coordinates', () => {
  const writes: any[] = [];
  let captured;
  const root = mount(
    (createElement as any)(
      Pressable,
      {
        testID: 'press',
        onPress: (event) => {
          captured = event;
        },
      },
      'Tap',
    ),
    (tree) => writes.push(tree),
  );
  const node = writes[0][0];
  root.dispatch(node.id, {
    type: 'tap',
    detail: { x: 7, y: 9 },
    timeStamp: 2,
    currentTarget: { dataset: { nodeId: String(node.id) } },
  });
  assert.equal(captured.nativeEvent.pageX, 7);
  assert.equal(captured.nativeEvent.pageY, 9);
  assert.equal(captured.target, String(node.id));
  assert.equal(captured.currentTarget, String(node.id));
  assert.equal(captured.bubbles, false);
  assert.equal(captured.cancelable, true);
  assert.equal(captured.isPropagationStopped(), false);
  assert.equal(captured.isDefaultPrevented(), false);
  captured.stopPropagation();
  captured.preventDefault();
  captured.persist();
  assert.equal(captured.isPropagationStopped(), true);
  assert.equal(captured.isDefaultPrevented(), true);
  assert.equal(nativeEvent({ type: 'tap' }).target, undefined);
  root.unmount();
});

test('children diffs stay small and event entries survive keyed moves', async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), 'react-native-weapp-diff-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  await writeFile(
    join(cwd, 'List.tsx'),
    `
    import { View, Text, Pressable, TextInput } from 'react-native';
    import { useState } from 'react';
    const initial = ['a', 'b', 'c'];
    const final = ['d', 'c', 'a'];
    export default function List({ query }) {
      const done = query.final === '1';
      const [items, setItems] = useState(done ? final : initial);
      const [extra, setExtra] = useState(done);
      const [hits, setHits] = useState([]);
      const record = (id) => setHits((current) => [...current, id]);
      return <View>
        <Pressable testID="outer" onPress={() => record('outer')} onPressIn={() => record('outer-start')}><Pressable testID="inner" onPress={() => record('inner')} onPressIn={() => record('inner-start')}><Text>nested</Text></Pressable><Text testID="plain-child">plain</Text></Pressable>
        <TextInput testID="input" />
        <Pressable testID="add" onPress={() => setItems((current) => [...current, 'd'])}><Text>Add</Text></Pressable>
        <Pressable testID="remove" onPress={() => setItems((current) => current.filter((id) => id !== 'b'))}><Text>Remove</Text></Pressable>
        <Pressable testID="reorder" onPress={() => setItems((current) => [...current].reverse())}><Text>Reorder</Text></Pressable>
        <Pressable testID="toggle" onPress={() => setExtra((value) => !value)}><Text>Toggle</Text></Pressable>
        <Text testID="hits">{hits.join(',')}</Text>
        {items.map((id) => <Pressable key={id} testID={'item-' + id} onPress={() => record(id)}><Text>{id}</Text></Pressable>)}
        {extra ? <Pressable key="extra" testID="item-extra" onPress={() => record('extra')}><Text>extra</Text></Pressable> : null}
      </View>;
    }
  `,
  );
  const configFile = join(cwd, 'weapp.config.mjs');
  await writeFile(configFile, 'export default { pages: { "pages/list/index": "./List.tsx" } };');
  await run(process.execPath, [cli, configFile]);
  const output = join(cwd, 'dist-weapp');
  const wxml = await readFile(join(output, 'templates/node.wxml'), 'utf8');
  assert.match(
    await readFile(join(output, 'pages/list/index.wxml'), 'utf8'),
    /<import src="\/templates\/node\.wxml" \/>/,
  );
  assert.match(wxml, /bindtap=/);
  assert.match(wxml, /bindinput=/);
  assert.doesNotMatch(wxml, /catchtap=/);

  const load = loadProject(output);
  const { page, patches } = load('pages/list/index');
  const removedId = getNode(page, 'item-b').id;
  const listPath = 'tree[0].children';
  const indexPatch = /^\w+\[\d+\]\.children\[\d+\]$/;

  press(page, 'add');
  const append = patches.at(-1);
  assert.ok(!Object.hasOwn(append, listPath));
  assert.ok(Object.keys(append).length > 0);
  assert.ok(Object.keys(append).every((path) => indexPatch.test(path)));

  press(page, 'remove');
  assert.ok(Object.hasOwn(patches.at(-1), listPath));

  press(page, 'reorder');
  const reorder = patches.at(-1);
  assert.ok(!Object.hasOwn(reorder, listPath));
  assert.ok(Object.keys(reorder).length > 0);
  assert.ok(Object.keys(reorder).every((path) => indexPatch.test(path)));

  press(page, 'toggle');
  const stripIds = (tree: any[] = []): any[] =>
    tree.map(({ id, children, ...node }) => ({ ...node, children: stripIds(children) }));
  const fresh = load('pages/list/index', { final: '1' });
  assert.deepEqual(stripIds(page.data.tree), stripIds(fresh.page.data.tree));

  const bubble = (testID, type, timeStamp, target = testID) =>
    page.onWeappEvent({
      type,
      target: { dataset: { nodeId: String(getNode(page, target).id) } },
      currentTarget: { dataset: { nodeId: String(getNode(page, testID).id) } },
      detail: {},
      timeStamp,
    });
  bubble('inner', 'tap', 42);
  bubble('outer', 'tap', 42, 'inner');
  assert.equal(getNode(page, 'hits').children[0].text, 'inner');
  bubble('plain-child', 'tap', 43);
  bubble('outer', 'tap', 43, 'plain-child');
  assert.equal(getNode(page, 'hits').children[0].text, 'inner,outer');
  bubble('inner', 'touchstart', 44);
  bubble('outer', 'touchstart', 44, 'inner');
  assert.equal(getNode(page, 'hits').children[0].text, 'inner,outer,inner-start');
  bubble('plain-child', 'touchstart', 45);
  bubble('outer', 'touchstart', 45, 'plain-child');
  assert.equal(getNode(page, 'hits').children[0].text, 'inner,outer,inner-start,outer-start');

  press(page, 'item-d');
  assert.match(allText([getNode(page, 'hits')], page.weappInstances), /d/);
  const patchCount = patches.length;
  page.onWeappEvent({
    type: 'tap',
    currentTarget: { dataset: { nodeId: String(removedId) } },
    detail: {},
    timeStamp: 1,
  });
  assert.equal(patches.length, patchCount);
  assert.doesNotMatch(allText([getNode(page, 'hits')], page.weappInstances), /(?:^|,)b(?:,|$)/);
  page.onUnload();
  fresh.page.onUnload();
});

test('renderer publishes stable segments and collapses text boundaries', () => {
  const wrap = (count, child) =>
    Array.from({ length: count }).reduce((current) => (createElement as any)('view', {}, current), child);
  const writes: any[] = [];
  const capture = (tree, segments) => writes.push({ tree, segments: new Map(segments) });

  function OutsideControl(): any {
    const [value, setValue] = useState(0);
    return (createElement as any)(
      'view',
      { testID: 'outside', events: { tap: () => setValue(1) } },
      (createElement as any)('text', {}, String(value)),
    );
  }
  function StableOutside(): any {
    return (createElement as any)(
      Fragment,
      null,
      wrap(15, (createElement as any)('view', { testID: 'boundary' }, (createElement as any)('text', {}, 'deep'))),
      (createElement as any)(OutsideControl),
    );
  }
  let root = mount((createElement as any)(StableOutside), capture);
  const boundary = nodes(writes[0].tree).find((node) => node.testID === 'boundary');
  assert.ok(boundary.segment);
  const stableSegment = writes[0].segments.get(boundary.id);
  assert.ok(Array.isArray(stableSegment));
  root.dispatch(nodes(writes[0].tree).find((node) => node.testID === 'outside').id, { type: 'tap', timeStamp: 1 });
  assert.equal(writes[1].segments.get(boundary.id), stableSegment);
  root.unmount();

  writes.length = 0;
  function Removable(): any {
    const [shown, setShown] = useState(true);
    return (createElement as any)(
      Fragment,
      null,
      (createElement as any)('view', { testID: 'toggle-remove', events: { tap: () => setShown(false) } }),
      shown
        ? wrap(
            15,
            (createElement as any)('view', { testID: 'removed-boundary' }, (createElement as any)('text', {}, 'deep')),
          )
        : null,
    );
  }
  root = mount((createElement as any)(Removable), capture);
  const removedBoundary = nodes(writes[0].tree).find((node) => node.testID === 'removed-boundary');
  assert.ok(writes[0].segments.has(removedBoundary.id));
  root.dispatch(nodes(writes[0].tree).find((node) => node.testID === 'toggle-remove').id, {
    type: 'tap',
    timeStamp: 2,
  });
  assert.ok(!writes[1].segments.has(removedBoundary.id));
  root.unmount();

  writes.length = 0;
  function Emptying(): any {
    const [empty, setEmpty] = useState(false);
    return (createElement as any)(
      Fragment,
      null,
      wrap(
        15,
        (createElement as any)(
          'view',
          { testID: 'emptying-boundary' },
          empty ? null : (createElement as any)('text', {}, 'deep'),
        ),
      ),
      (createElement as any)('view', { testID: 'empty-control', events: { tap: () => setEmpty(true) } }),
    );
  }
  root = mount((createElement as any)(Emptying), capture);
  const emptyingBoundary = nodes(writes[0].tree).find((node) => node.testID === 'emptying-boundary');
  assert.ok(writes[0].segments.has(emptyingBoundary.id));
  root.dispatch(nodes(writes[0].tree).find((node) => node.testID === 'empty-control').id, {
    type: 'tap',
    timeStamp: 4,
  });
  const emptiedBoundary = nodes(writes[1].tree).find((node) => node.testID === 'emptying-boundary');
  assert.equal(emptiedBoundary.segment, undefined);
  assert.ok(!writes[1].segments.has(emptyingBoundary.id));
  root.unmount();

  writes.length = 0;
  function Moving(): any {
    const [reverse, setReverse] = useState(false);
    const deep = useMemo(
      () =>
        (createElement as any)(
          'view',
          { key: 'deep' },
          wrap(
            14,
            (createElement as any)('view', { testID: 'moved-boundary' }, (createElement as any)('text', {}, 'deep')),
          ),
        ),
      [],
    );
    const control = (createElement as any)('view', {
      key: 'control',
      testID: 'move',
      events: { tap: () => setReverse(true) },
    });
    return (createElement as any)(Fragment, null, ...(reverse ? [control, deep] : [deep, control]));
  }
  root = mount((createElement as any)(Moving), capture);
  const movedBoundary = nodes(writes[0].tree).find((node) => node.testID === 'moved-boundary');
  const movedSegment = writes[0].segments.get(movedBoundary.id);
  root.dispatch(nodes(writes[0].tree).find((node) => node.testID === 'move').id, { type: 'tap', timeStamp: 3 });
  assert.equal(writes[1].segments.get(movedBoundary.id), movedSegment);
  root.unmount();

  writes.length = 0;
  root = mount(
    wrap(
      15,
      (createElement as any)(
        'text',
        { testID: 'text-boundary' },
        (createElement as any)('text', {}, 'hello ', 'world'),
      ),
    ),
    capture,
  );
  const textBoundary = nodes(writes[0].tree).find((node) => node.testID === 'text-boundary');
  assert.ok(!textBoundary.segment);
  assert.equal(textBoundary.children.length, 1);
  assert.equal(textBoundary.children[0].type, '#text');
  assert.equal(textBoundary.children[0].text, 'hello world');
  root.unmount();

  assert.doesNotThrow(() => mount(wrap(20, (createElement as any)('text', {}, 'bottom')), () => {}).unmount());
});

test('collapsed text boundaries exclude Suspense-hidden subtrees and restore them', async (t) => {
  for (const nested of [false, true]) {
    await t.test(nested ? 'hidden text ancestor' : 'hidden text node', async (subtest) => {
      let resolvePending;
      let ready = false;
      const pending = new Promise<void>((resolve) => {
        resolvePending = () => {
          ready = true;
          resolve();
        };
      });
      let tree;
      let notifyRecovery;
      function Content({ suspended }): any {
        if (suspended && !ready) throw pending;
        return nested ? (createElement as any)('text', null, (createElement as any)('text', null, 'old')) : 'old';
      }
      function App(): any {
        const [suspended, setSuspended] = useState(false);
        let boundary = (createElement as any)(
          'text',
          { testID: 'text-boundary' },
          'before',
          (createElement as any)(
            Suspense,
            { fallback: (createElement as any)('text', null, 'loading') },
            (createElement as any)(Content, { suspended }),
          ),
          'after',
        );
        for (let index = 1; index < templateDepth; index++) boundary = (createElement as any)('view', null, boundary);
        return (createElement as any)(
          Fragment,
          null,
          (createElement as any)('view', { testID: 'toggle', events: { tap: () => setSuspended((value) => !value) } }),
          boundary,
        );
      }
      const root = mount((createElement as any)(App), (next) => {
        tree = next;
        if (
          ready &&
          nodes(tree).find((node) => node.testID === 'text-boundary')?.children[0]?.text === 'beforeoldafter'
        )
          notifyRecovery?.();
      });
      subtest.after(() => root.unmount());
      const text = () => nodes(tree).find((node) => node.testID === 'text-boundary').children[0].text;
      const toggle = () => root.dispatch(nodes(tree).find((node) => node.testID === 'toggle').id, { type: 'tap' });
      assert.equal(text(), 'beforeoldafter');
      toggle();
      assert.equal(text(), 'beforeloadingafter');
      await new Promise<void>((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error('Suspense retry did not restore the text')), 2000);
        notifyRecovery = () => {
          clearTimeout(timeout);
          resolve();
        };
        resolvePending();
      });
      assert.equal(text(), 'beforeoldafter');
    });
  }
});

test('deep trees are split into self-recursive segments with late-attach ordering', async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), 'react-native-weapp-deep-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  await writeFile(
    join(cwd, 'Deep.tsx'),
    `
    import { View, Text, Pressable } from 'react-native';
    import { useState } from 'react';
    export default function Deep() {
      const [count, setCount] = useState(0);
      const increment = () => setCount((value) => value + 1);
      let content = <View testID="deep-core">
        <Pressable testID="deep-press" onPress={increment}><Text>press</Text></Pressable>
        <Text testID="deep-counter">{count}</Text>
      </View>;
      for (let index = 0; index < 34; index++) content = <View>{content}</View>;
      return <>
        <Pressable testID="shallow-increment" onPress={increment}><Text>shallow</Text></Pressable>
        <View testID="deep-stable"><Text>stable</Text></View>
        {content}
      </>;
    }
  `,
  );
  const configFile = join(cwd, 'weapp.config.mjs');
  await writeFile(configFile, 'export default { pages: { "pages/deep/index": "./Deep.tsx" } };');
  await run(process.execPath, [cli, configFile]);
  const output = join(cwd, 'dist-weapp');
  assert.match(await readFile(join(output, 'templates/node.wxml'), 'utf8'), /<rn-segment/);
  assert.match(
    await readFile(join(output, 'pages/deep/index.wxml'), 'utf8'),
    /<import src="\/templates\/node\.wxml" \/>/,
  );
  assert.equal(JSON.parse(await readFile(join(output, 'components/rn-segment/index.json'), 'utf8')).component, true);
  assert.equal(
    JSON.parse(await readFile(join(output, 'components/rn-segment/index.json'), 'utf8')).usingComponents['rn-segment'],
    '/components/rn-segment/index',
  );
  assert.equal(
    JSON.parse(await readFile(join(output, 'pages/deep/index.json'), 'utf8')).usingComponents['rn-segment'],
    '/components/rn-segment/index',
  );
  const chunks = await readdir(join(output, 'chunks'));
  assert.equal(chunks.filter((name) => name.startsWith('segments-')).length, 1);
  const segmentChunk = await readFile(
    join(
      output,
      'chunks',
      chunks.find((name) => name.startsWith('segments-'))!,
    ),
    'utf8',
  );
  assert.match(segmentChunk, /virtualHost/);
  assert.match(segmentChunk, /styleIsolation/);
  for (const file of ['pages/deep/index.js', 'components/rn-segment/index.js']) {
    assert.match(await readFile(join(output, file), 'utf8'), /chunks\/segments-/);
  }

  const load = loadProject(output);
  const { page, patches, instances } = load('pages/deep/index');
  assert.ok(instances.size >= 2);
  assert.equal(getNode(page, 'deep-counter').children[0].text, '0');
  const deepPress = getNode(page, 'deep-press');
  const owner = [...instances.values()].find((instance) =>
    nodes(instance.data.tree).some((node) => node.id === deepPress.id),
  );
  assert.ok(owner, 'deep press should be owned by a segment instance');
  const rootPatchCount = patches.length;
  const instancePatchCounts = new Map([...instances.values()].map((instance) => [instance, instance.patches.length]));
  owner.onWeappEvent({
    type: 'tap',
    currentTarget: { dataset: { nodeId: String(deepPress.id) } },
    detail: { x: 1, y: 1 },
    timeStamp: 61,
  });
  assert.equal(getNode(page, 'deep-counter').children[0].text, '1');
  assert.equal(patches.length, rootPatchCount);
  const newInstancePatches = [...instances.values()].flatMap((instance) =>
    instance.patches.slice(instancePatchCounts.get(instance) ?? 0),
  );
  assert.ok(newInstancePatches.length > 0);
  assert.ok(
    newInstancePatches.every((patch) =>
      Object.keys(patch).every((path) => path !== 'tree' && !/(?:^|\.)children$/.test(path)),
    ),
  );
  assert.ok(newInstancePatches.some((patch) => Object.keys(patch).some((path) => path.endsWith('.text'))));
  const instancePatchesAfterUnmount = owner.patches.length;
  page.onUnload();
  owner.onWeappEvent({
    type: 'tap',
    currentTarget: { dataset: { nodeId: String(deepPress.id) } },
    detail: {},
    timeStamp: 62,
  });
  assert.equal(owner.patches.length, instancePatchesAfterUnmount);
  assert.equal(patches.length, rootPatchCount);

  const late = load('pages/deep/index', {}, { autoSegments: false });
  assert.equal(late.instances.size, 0);
  press(late.page, 'shallow-increment');
  assert.equal(late.instances.size, 0);
  late.syncSegments();
  assert.ok(late.instances.size >= 2);
  assert.equal(getNode(late.page, 'deep-counter').children[0].text, '1');
  late.page.onUnload();
});

test('weapp runtime measures onLayout through page and segment selector queries', async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), 'react-native-weapp-layout-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  await writeFile(
    join(cwd, 'LayoutPage.tsx'),
    `
    import { View, Text, Pressable } from 'react-native';
    import { useState } from 'react';
    function Deep({ n, onLayout }: { n: number; onLayout: (event: any) => void }) {
      if (n === 0) return <View testID="deep-layout" onLayout={onLayout}><Text>deep</Text></View>;
      return <View><Deep n={n - 1} onLayout={onLayout} /></View>;
    }
    export default function LayoutPage() {
      const [count, setCount] = useState(0);
      const record = (name: string) => (event: any) => (wx as any).recordLayout(name, event.nativeEvent.layout);
      return <View>
        <View testID="page-layout" onLayout={record('page')}><Text>{count}</Text></View>
        <Deep n={17} onLayout={record('deep')} />
        <Pressable testID="increment" onPress={() => setCount(count + 1)}><Text>increment</Text></Pressable>
      </View>;
    }
  `,
  );
  const configFile = join(cwd, 'weapp.config.mjs');
  await writeFile(
    configFile,
    `export default ${JSON.stringify({ pages: { 'pages/layout/index': './LayoutPage.tsx' } })};`,
  );
  await run(process.execPath, [cli, configFile]);
  assert.match(await readFile(join(cwd, 'dist-weapp/templates/node.wxml'), 'utf8'), /class="\{\{node\.cls\}\}"/);

  let size = 10;
  const project = loadProject(join(cwd, 'dist-weapp'));
  const { page, queries } = project(
    'pages/layout/index',
    {},
    {
      rectFor: () => ({ left: 4, top: 6, width: size, height: size * 2 }),
    },
  );
  const calls = page.weappWx.layoutCalls;
  await new Promise<void>((resolve) => setTimeout(() => resolve(), 0));

  assert.equal(calls.filter(([name]) => name === 'page').length, 1);
  assert.equal(calls.filter(([name]) => name === 'deep').length, 1);
  assert.deepEqual({ ...calls[0][1] }, { x: 0, y: 0, width: 10, height: 20 });
  assert.ok(
    queries.some((query) => query.instance !== page),
    'deep nodes use a segment instance query',
  );
  assert.ok(queries.every((query) => query.selectors.every((selector) => /^\.rn-l\d+$/.test(selector))));

  size = 12;
  press(page, 'increment');
  press(page, 'increment');
  await new Promise<void>((resolve) => setTimeout(resolve, 5));
  assert.equal(calls.filter(([name]) => name === 'page').length, 2);
  assert.deepEqual({ ...calls.filter(([name]) => name === 'page').at(-1)[1] }, { x: 0, y: 0, width: 12, height: 24 });

  assert.equal(page.weappWx.resizeListeners.size, 1);
  const beforeResizeQueries = queries.length;
  for (const listener of [...page.weappWx.resizeListeners]) listener();
  await new Promise<void>((resolve) => setTimeout(() => resolve(), 0));
  assert.ok(queries.length > beforeResizeQueries);

  delete page.createSelectorQuery;
  press(page, 'increment');
  await new Promise<void>((resolve) => setTimeout(() => resolve(), 0));
  page.onUnload();
  assert.equal(page.weappWx.resizeListeners.size, 0);
});

test('build rejects identical WeChat and web output directories', async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), 'react-native-weapp-output-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  await writeFile(
    join(cwd, 'Page.tsx'),
    'import { View } from "react-native"; export default function Page(){ return <View />; }',
  );
  const configFile = join(cwd, 'weapp.config.mjs');
  await writeFile(
    configFile,
    `export default ${JSON.stringify({ pages: { 'pages/index/index': './Page.tsx' }, outDir: 'dist-weapp', web: { outDir: 'dist-weapp' } })};`,
  );
  await assert.rejects(run(process.execPath, [cli, configFile]), (error: any) =>
    /web\.outDir must be different from outDir/.test(`${error.stderr}${error.message}`),
  );
});

test('generated styles use RN font and box defaults and map pointerEvents classes', async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), 'react-native-weapp-pointer-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  await writeFile(
    join(cwd, 'Page.tsx'),
    `
    import { View } from 'react-native';
    export default function Page() {
      return <View testID="box-none" pointerEvents="box-none">
        <View testID="none" pointerEvents="none" />
        <View testID="box-only" pointerEvents="box-only" />
        <View testID="auto" pointerEvents="auto" />
      </View>;
    }
  `,
  );
  const configFile = join(cwd, 'weapp.config.mjs');
  await writeFile(configFile, `export default ${JSON.stringify({ pages: { 'pages/index/index': './Page.tsx' } })};`);
  await run(process.execPath, [cli, configFile]);
  const output = join(cwd, 'dist-weapp');
  const wxss = await readFile(join(output, 'app.wxss'), 'utf8');
  assert.match(wxss, /font-size:\s*14px/);
  assert.match(wxss, /box-sizing:\s*border-box/);
  assert.match(wxss, /\.rnw-view \{ display: flex; flex-direction: column; flex-shrink: 0;/);
  assert.match(wxss, /\.rnw-scroll \{ display: flex; flex-direction: column; flex-grow: 1; flex-shrink: 1;/);
  assert.match(wxss, /\.rnw-pe-none view \{/);
  assert.match(wxss, /\.rnw-box-none view \{/);
  assert.match(wxss, /\.rnw-box-only view \{/);

  const project = loadProject(output);
  const { page } = project('pages/index/index');
  const boxNone = getNode(page, 'box-none');
  const none = getNode(page, 'none');
  const boxOnly = getNode(page, 'box-only');
  const auto = getNode(page, 'auto');
  assert.match(boxNone.cls, /rnw-view/);
  assert.match(boxNone.cls, /rnw-box-none/);
  assert.match(boxNone.style, /pointer-events:none/);
  assert.match(none.cls, /rnw-view/);
  assert.match(none.cls, /rnw-pe-none/);
  assert.match(none.style, /pointer-events:none/);
  assert.match(boxOnly.cls, /rnw-view/);
  assert.match(boxOnly.cls, /rnw-box-only/);
  assert.match(boxOnly.style, /pointer-events:auto/);
  assert.equal(auto.cls, 'rnw-view');
  assert.equal(auto.style ?? '', '');
  assert.doesNotMatch(auto.style ?? '', /pointer-events/);
});

test('hosts pruning reduces node.wxml and splits WeappMap/WeappVideo/WeappWebView', async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), 'react-native-weapp-hosts-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  await writeFile(
    join(cwd, 'MapPage.tsx'),
    `import { View, Text } from 'react-native';
     import { WeappMap } from 'react-native-weapp/wx';
     export default function Page() {
       return <View><Text>map</Text><WeappMap attributes={{ latitude: 31.2, longitude: 121.5 }} /></View>;
     }`,
  );
  const fullConfig = join(cwd, 'weapp.full.config.mjs');
  const autoConfig = join(cwd, 'weapp.auto.config.mjs');
  const explicitConfig = join(cwd, 'weapp.explicit.config.mjs');
  await writeFile(
    fullConfig,
    `export default { pages: { 'pages/index/index': './MapPage.tsx' }, outDir: 'dist-full' };`,
  );
  await writeFile(
    autoConfig,
    `export default { pages: { 'pages/index/index': './MapPage.tsx' }, hosts: 'auto', outDir: 'dist-auto' };`,
  );
  await writeFile(
    explicitConfig,
    `export default { pages: { 'pages/index/index': './MapPage.tsx' }, hosts: ['view', 'text'], outDir: 'dist-explicit' };`,
  );
  await run(process.execPath, [cli, fullConfig]);
  const autoBuild = await run(process.execPath, [cli, autoConfig]);
  assert.match(autoBuild.stderr, /hosts: auto retained \[.*map.*\], pruned \[.*video.*\]/);
  await run(process.execPath, [cli, explicitConfig]);

  const fullWxml = await readFile(join(cwd, 'dist-full/templates/node.wxml'), 'utf8');
  const autoWxml = await readFile(join(cwd, 'dist-auto/templates/node.wxml'), 'utf8');
  const explicitWxml = await readFile(join(cwd, 'dist-explicit/templates/node.wxml'), 'utf8');
  assert.ok(
    autoWxml.length < fullWxml.length * 0.6,
    `expected pruned WXML (${autoWxml.length}) << full (${fullWxml.length})`,
  );
  assert.match(autoWxml, /<map /);
  assert.doesNotMatch(autoWxml, /<video /);
  assert.doesNotMatch(autoWxml, /<web-view /);
  assert.ok(explicitWxml.length < autoWxml.length);
  assert.doesNotMatch(explicitWxml, /<map /);
  const autoWxss = await readFile(join(cwd, 'dist-auto/app.wxss'), 'utf8');
  assert.match(autoWxss, /map \{ box-sizing: border-box; \}/);
  assert.doesNotMatch(autoWxss, /video \{ box-sizing: border-box; \}/);
});

test('subpackages, independent subpackages, preloadRule, and remote fonts build cleanly', async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), 'react-native-weapp-subpkg-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  await mkdir(join(cwd, 'src/normal'), { recursive: true });
  await mkdir(join(cwd, 'src/indep'), { recursive: true });
  await writeFile(join(cwd, 'src/normal/shared.ts'), `export const sharedMsg = 'normal-sub-shared';`);
  await writeFile(
    join(cwd, 'src/Main.tsx'),
    `import { Text } from 'react-native';
     import largeFont from './big.ttf';
     export default function Main() { return <Text>{largeFont}</Text>; }`,
  );
  await writeFile(join(cwd, 'src/big.ttf'), 'FONT_BYTES'.repeat(30));
  await writeFile(
    join(cwd, 'src/normal/One.tsx'),
    `import { Text } from 'react-native'; import { sharedMsg } from './shared'; export default () => <Text>{sharedMsg + ':1'}</Text>;`,
  );
  await writeFile(
    join(cwd, 'src/normal/Two.tsx'),
    `import { Text } from 'react-native'; import { sharedMsg } from './shared'; export default () => <Text>{sharedMsg + ':2'}</Text>;`,
  );
  await writeFile(
    join(cwd, 'src/indep/Page.tsx'),
    `import { View, Text } from 'react-native'; export default () => <View><Text>indep-page</Text></View>;`,
  );
  const configFile = join(cwd, 'weapp.config.mjs');
  await writeFile(
    configFile,
    `export default {
      pages: { 'pages/index/index': './src/Main.tsx' },
      subpackages: [
        { root: 'pkgA', name: 'packA', pages: { 'one/index': './src/normal/One.tsx', 'two/index': './src/normal/Two.tsx' } },
        { root: 'pkgIndep', pages: { 'home/index': './src/indep/Page.tsx' }, independent: true },
      ],
      preloadRule: { 'pages/index/index': { network: 'wifi', packages: ['packA'] } },
      fonts: { mode: 'remote', publicBaseUrl: 'https://cdn.example.com/fonts/', inlineThresholdBytes: 100 },
    };`,
  );
  await run(process.execPath, [cli, configFile]);

  const out = join(cwd, 'dist-weapp');
  const appJson = JSON.parse(await readFile(join(out, 'app.json'), 'utf8'));
  assert.deepEqual(appJson.pages, ['pages/index/index']);
  assert.deepEqual(appJson.subpackages, [
    { root: 'pkgA', name: 'packA', pages: ['one/index', 'two/index'] },
    { root: 'pkgIndep', pages: ['home/index'], independent: true },
  ]);
  assert.deepEqual(appJson.preloadRule, { 'pages/index/index': { network: 'wifi', packages: ['packA'] } });

  // Normal subpackage pages use root templates; independent subpackage is self-contained.
  assert.match(await readFile(join(out, 'pkgA/one/index.wxml'), 'utf8'), /src="\/templates\/node\.wxml"/);
  assert.match(
    await readFile(join(out, 'pkgIndep/home/index.wxml'), 'utf8'),
    /src="\/pkgIndep\/templates\/node\.wxml"/,
  );
  const indepTemplates = await readFile(join(out, 'pkgIndep/templates/node.wxml'), 'utf8');
  assert.match(indepTemplates, /<template name="node0">/);
  const indepJs = await readFile(join(out, 'pkgIndep/home/index.js'), 'utf8');
  assert.match(indepJs, /indep-page/);
  assert.doesNotMatch(indepJs, /\.\.\/\.\.\/chunks\//, 'independent subpackage must not require main chunks');
  assert.ok((await readdir(join(out, 'pkgIndep/chunks'))).length > 0, 'independent subpackage owns its own chunks');

  // Remote font emitted to dist-fonts and resolved to CDN URL in main JS without base64.
  const mainJs = await readFile(join(out, 'pages/index/index.js'), 'utf8');
  assert.match(mainJs, /https:\/\/cdn\.example\.com\/fonts\/[\da-f]+-big\.ttf/);
  assert.doesNotMatch(mainJs, /data:font\/ttf;base64/);
  const remoteFonts = JSON.parse(await readFile(join(cwd, 'dist-fonts/remote-fonts.json'), 'utf8'));
  assert.equal(remoteFonts.length, 1);
  assert.match(remoteFonts[0].url, /^https:\/\/cdn\.example\.com\/fonts\/[\da-f]+-big\.ttf$/);
});

test('nativeComponents, plugins, WeappCustomComponent, and flowPackages work while unwhitelisted Flow stays fail-closed', async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), 'react-native-weapp-custom-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  await mkdir(join(cwd, 'wx-comp/meter'), { recursive: true });
  await writeFile(join(cwd, 'wx-comp/meter/index.json'), '{"component":true}');
  await writeFile(join(cwd, 'wx-comp/meter/index.wxml'), '<view>{{value}}</view>');
  await writeFile(join(cwd, 'wx-comp/meter/index.js'), 'Component({ properties: { value: Number } });');
  await mkdir(join(cwd, 'node_modules/flow-allowed'), { recursive: true });
  await writeFile(join(cwd, 'node_modules/flow-allowed/package.json'), '{"name":"flow-allowed","main":"index.js"}');
  await writeFile(
    join(cwd, 'node_modules/flow-allowed/index.js'),
    'import type { X } from "./types"; export const flowVal: number = (7: any);',
  );
  await writeFile(
    join(cwd, 'node_modules/flow-allowed/extra.mjs'),
    'declare export * from "./types"; export const flowCheck = (x: any): boolean %checks => Boolean(x);',
  );
  await mkdir(join(cwd, 'node_modules/flow-blocked'), { recursive: true });
  await writeFile(join(cwd, 'node_modules/flow-blocked/package.json'), '{"name":"flow-blocked","main":"index.js"}');
  await writeFile(
    join(cwd, 'node_modules/flow-blocked/index.js'),
    '// @flow\nimport type { Y } from "./types"; export const blocked = 1;',
  );
  await writeFile(
    join(cwd, 'App.tsx'),
    `import { View, Text, requireNativeComponent } from 'react-native';
     import { WeappCustomComponent } from 'react-native-weapp/wx';
     import { flowVal } from 'flow-allowed';
     import { flowCheck } from 'flow-allowed/extra.mjs';
     const Legacy = requireNativeComponent('LegacyNative');
     export default function App() {
       return (
         <View>
           <Text>{String(flowVal) + ':' + String(flowCheck(1))}</Text>
           <Legacy testID="legacy" />
           <WeappCustomComponent tag="my-meter" attributes={{ value: 88 }} events={{ change: () => {} }} />
           <WeappCustomComponent tag="my-plugin-card" attributes={{ title: 'hi' }} />
         </View>
       );
     }`,
  );
  const configFile = join(cwd, 'weapp.config.mjs');
  await writeFile(
    configFile,
    `export default {
      pages: { 'pages/index/index': './App.tsx' },
      web: true,
      flowPackages: ['flow-allowed'],
      plugins: { myPlugin: { version: '1.0.0', provider: 'wx123456' } },
      nativeComponents: {
        meter: { tag: 'my-meter', path: './wx-comp/meter', props: ['value'], events: ['change'] },
        card: { tag: 'my-plugin-card', path: 'plugin://myPlugin/card', props: ['title'] },
      },
    };`,
  );
  await run(process.execPath, [cli, configFile]);

  const out = join(cwd, 'dist-weapp');
  const appJson = JSON.parse(await readFile(join(out, 'app.json'), 'utf8'));
  assert.deepEqual(appJson.plugins, { myPlugin: { version: '1.0.0', provider: 'wx123456' } });
  const pageJson = JSON.parse(await readFile(join(out, 'pages/index/index.json'), 'utf8'));
  assert.equal(pageJson.usingComponents['my-meter'], '/wx-components/my-meter/index');
  assert.equal(pageJson.usingComponents['my-plugin-card'], 'plugin://myPlugin/card');
  const segJson = JSON.parse(await readFile(join(out, 'components/rn-segment/index.json'), 'utf8'));
  assert.equal(segJson.usingComponents['my-meter'], '/wx-components/my-meter/index');
  const wxml = await readFile(join(out, 'templates/node.wxml'), 'utf8');
  assert.match(wxml, /<my-meter wx:elif="\{\{node\.type === 'my-meter'\}\}"/);
  assert.match(wxml, /value="\{\{node\.attributes\['value'\]\}\}"/);
  assert.match(wxml, /bindchange="onWeappEvent"/);
  assert.match(wxml, /<my-plugin-card wx:elif="\{\{node\.type === 'my-plugin-card'\}\}"/);
  assert.equal(await readFile(join(out, 'wx-components/my-meter/index.wxml'), 'utf8'), '<view>{{value}}</view>');

  const webJs = await readFile(join(cwd, 'dist-web/app.js'), 'utf8');
  assert.match(webJs, /data-weapp-custom-component/);

  // Verify unwhitelisted Flow dependency remains fail-closed.
  await writeFile(
    join(cwd, 'Blocked.tsx'),
    `import { Text } from 'react-native'; import { blocked } from 'flow-blocked'; export default () => <Text>{blocked}</Text>;`,
  );
  const blockedConfig = join(cwd, 'weapp.blocked.config.mjs');
  await writeFile(blockedConfig, `export default { pages: { 'pages/index/index': './Blocked.tsx' } };`);
  await assert.rejects(run(process.execPath, [cli, blockedConfig]), /Flow is not supported/);
});

test('defineConfig and standalone ESM multi-entrypoint bundle work cleanly', async (t) => {
  const { defineConfig } = await import('../src/config.js');
  const sample = { pages: { 'pages/index/index': './App.tsx' } };
  assert.equal(defineConfig(sample), sample);

  const cwd = await mkdtemp(join(tmpdir(), 'rnweapp-bundle-pkg-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const script = fileURLToPath(new URL('../scripts/bundle-package.ts', import.meta.url));
  await run(process.execPath, ['--import', 'tsx', script, cwd]);
  const distFiles = new Set(await readdir(join(cwd, 'dist')));
  for (const name of ['index.js', 'wx.js', 'web.js', 'config.js', 'cli.js']) {
    assert.ok(distFiles.has(name), `missing bundled entrypoint: ${name}`);
  }
  const bundledConfig = await import(join(cwd, 'dist/config.js'));
  assert.equal(bundledConfig.defineConfig(sample), sample);
});

test('glass-easel capability probing uses spliceArrayDataOnPath and experimental skyline configures app.json safely', async (t) => {
  const { createPage } = await import('../packages/runtime/src/runtime/page.js');
  const { runDiscreteWork } = await import('../packages/runtime/src/runtime/renderer.js');

  let setRows: any;
  function ListScreen() {
    const [rows, update] = useState([
      { id: 'a', label: 'A' },
      { id: 'b', label: 'B' },
      { id: 'c', label: 'C' },
      { id: 'd', label: 'D' },
    ]);
    setRows = update;
    return createElement(
      'view',
      { testID: 'list' },
      rows.map((item) => createElement('text', { key: item.id, testID: `item-${item.id}` }, item.label)),
    );
  }

  const splices: any[] = [];
  let applyCount = 0;
  const patches: any[] = [];
  const dataState: any = { tree: [] };
  const glassPage: any = {
    ...createPage(ListScreen),
    spliceArrayDataOnPath(path: any[], index: number, delCount: number, inserts: any[]) {
      splices.push({ path, index, delCount, inserts });
      const target = path.reduce((acc, part) => acc[part], dataState);
      target.splice(index, delCount, ...structuredClone(inserts));
    },
    applyDataUpdates() {
      applyCount++;
    },
    setData(patch: Record<string, any>, cb?: () => void) {
      patches.push(patch);
      for (const [path, val] of Object.entries(patch)) {
        if (path === 'tree') {
          dataState.tree = structuredClone(val);
        } else {
          const parts = path.match(/\w+/g)!;
          const last = parts.pop()!;
          const parent = parts.reduce((acc, part) => acc[part], dataState);
          parent[last] = structuredClone(val);
        }
      }
      cb?.();
    },
    createSelectorQuery: () => ({ select: () => ({ boundingClientRect: () => ({}) }), exec: (cb: any) => cb([]) }),
  };

  glassPage.onLoad();
  t.after(() => glassPage.onUnload());
  assert.equal(patches.length, 1);

  runDiscreteWork(() =>
    setRows([
      { id: 'a', label: 'A' },
      { id: 'c', label: 'C2' },
      { id: 'd', label: 'D' },
    ]),
  );
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));

  assert.equal(splices.length, 1);
  assert.deepEqual(splices[0], { path: ['tree', 0, 'children'], index: 1, delCount: 1, inserts: [] });
  assert.equal(applyCount, 1);
  const delta = patches[1];
  assert.equal(
    Object.hasOwn(delta, 'tree[0].children'),
    false,
    'must splice rather than replace entire children array',
  );
  assert.equal(delta['tree[0].children[1].children[0].text'], 'C2');
  assert.deepEqual(
    dataState.tree[0].children.map((c: any) => c.children[0].text),
    ['A', 'C2', 'D'],
  );

  // Verify groupUpdates + replaceDataOnPath atomic batching submits zero patch keys via setData.
  const { applyDiffUpdates, diffTree } = await import('../packages/runtime/src/runtime/diff.js');
  let groupCount = 0;
  let emptySetDataCount = 0;
  const batchedData = {
    tree: [
      {
        id: 1,
        children: [
          { id: 2, text: 'a' },
          { id: 3, text: 'b' },
          { id: 4, text: 'c' },
        ],
      },
    ],
  };
  const nextTree = [
    {
      id: 1,
      children: [
        { id: 2, text: 'a' },
        { id: 4, text: 'c2' },
      ],
    },
  ];
  const splicesList: any[] = [];
  const batchPatch = diffTree(batchedData.tree, nextTree, 'tree', splicesList);
  const batchedHost = {
    groupUpdates(fn: () => void) {
      groupCount++;
      fn();
    },
    spliceArrayDataOnPath(path: (string | number)[], idx: number, del: number, ins: any[]) {
      const target = path.reduce((acc: any, k) => acc[k], batchedData);
      target.splice(idx, del, ...structuredClone(ins));
    },
    replaceDataOnPath(path: (string | number)[], val: any) {
      const target = path.slice(0, -1).reduce((acc: any, k) => acc[k], batchedData);
      target[path[path.length - 1]] = structuredClone(val);
    },
    applyDataUpdates() {},
    setData(p: Record<string, any>) {
      if (Object.keys(p).length === 0) emptySetDataCount++;
      else throw new Error('expected groupUpdates + replaceDataOnPath to avoid field setData');
    },
  };
  applyDiffUpdates(batchedHost, splicesList, batchPatch);
  assert.equal(groupCount, 1);
  assert.equal(emptySetDataCount, 0);
  assert.deepEqual(
    batchedData.tree[0].children.map((n: any) => n.text),
    ['a', 'c2'],
  );

  // Build test for experimental: { renderer: 'skyline' } gate + ProgressBarAndroid View fallback
  const cwd = await mkdtemp(join(tmpdir(), 'rnweapp-skyline-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  await writeFile(join(cwd, 'package.json'), '{"name":"skyline-app","private":true}');
  await writeFile(
    join(cwd, 'App.tsx'),
    `import { ProgressBarAndroid, Text, View } from 'react-native';
     export default function App() {
       return (
         <View>
           <ProgressBarAndroid indeterminate={false} progress={0.5} color="#07c160" />
           <Text numberOfLines={2} selectable>skyline text</Text>
         </View>
       );
     }`,
  );
  const cfg = join(cwd, 'weapp.skyline.config.mjs');
  await writeFile(
    cfg,
    `export default {
      pages: { 'pages/index/index': './App.tsx' },
      experimental: { renderer: 'skyline' },
    };`,
  );
  await run(process.execPath, [cli, cfg]);
  const out = join(cwd, 'dist-weapp');
  const appJson = JSON.parse(await readFile(join(out, 'app.json'), 'utf8'));
  assert.equal(appJson.componentFramework, 'glass-easel');
  assert.equal(appJson.renderer, 'skyline');
  assert.deepEqual(appJson.rendererOptions, { skyline: { defaultDisplayBlock: true } });

  const pageRunner = loadProject(out);
  const loaded = pageRunner('pages/index/index', {});
  const progressBarContainer = loaded.page.data.tree[0].children[0];
  assert.equal(
    progressBarContainer.type,
    'view',
    'Skyline ProgressBarAndroid renders view track instead of <progress>',
  );
  assert.equal(progressBarContainer.children[0].type, 'view');
  assert.match(progressBarContainer.children[0].style, /width:50%/);
  const skylineText = loaded.page.data.tree[0].children[1];
  assert.equal(skylineText.type, 'text');
  assert.equal(skylineText.attributes['max-lines'], 2);
  assert.equal(skylineText.attributes.overflow, 'ellipsis');
  assert.equal(skylineText.attributes['user-select'], true);
  loaded.page.onUnload();
});

test('updated WeChat component attributes, Modal root-portal, and events work across primitives', async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), 'rnweapp-wx-components-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  await writeFile(join(cwd, 'package.json'), '{"name":"wx-compat-app","private":true}');
  await writeFile(
    join(cwd, 'App.tsx'),
    `import { Image, Modal, ScrollView, Text, TextInput, View } from 'react-native';
     export default function App() {
       return (
         <View>
           <Text selectable testID="txt">copyable</Text>
           <TextInput
             testID="nick"
             inputMode="nickname"
             selectionColor="#ff0000"
             holdKeyboard
             alwaysEmbed
             selection={{ start: 1, end: 4 }}
             onNicknameReview={() => {}}
           />
           <TextInput testID="area" multiline autoHeight holdKeyboard cursorColor="#00ff00" selection={{ start: 2 }} />
           <ScrollView
             testID="sv"
             scrollIntoView="target"
             maintainVisibleContentPosition={{ minIndexForVisible: 0 }}
             enableBackToTop
             onScrollBeginDrag={() => {}}
             onScrollEndDrag={() => {}}
           />
           <Image testID="img" src="https://example.invalid/a.webp" resizeMode="widthFix" webp showMenuByLongpress fadeIn />
           <Modal visible testID="modal"><Text>inside-modal</Text></Modal>
         </View>
       );
     }`,
  );
  const cfg = join(cwd, 'weapp.config.mjs');
  await writeFile(cfg, `export default { pages: { 'pages/index/index': './App.tsx' } };`);
  await run(process.execPath, [cli, cfg]);
  const out = join(cwd, 'dist-weapp');
  const pageRunner = loadProject(out);
  const loaded = pageRunner('pages/index/index', {});
  t.after(() => loaded.page.onUnload());

  const txt = getNode(loaded.page, 'txt');
  assert.equal(txt.attributes['user-select'], true);
  const nick = getNode(loaded.page, 'nick');
  assert.equal(nick.attributes.type, 'nickname');
  assert.equal(nick.attributes['cursor-color'], '#ff0000');
  assert.equal(nick.attributes['hold-keyboard'], true);
  assert.equal(nick.attributes['always-embed'], true);
  assert.equal(nick.attributes['selection-start'], 1);
  assert.equal(nick.attributes['selection-end'], 4);
  const area = getNode(loaded.page, 'area');
  assert.equal(area.attributes['auto-height'], true);
  assert.equal(area.attributes['cursor-color'], '#00ff00');
  assert.equal(area.attributes.cursor, 2);
  const sv = getNode(loaded.page, 'sv');
  assert.equal(sv.attributes['scroll-into-view'], 'target');
  assert.equal(sv.attributes['scroll-anchoring'], true);
  assert.equal(sv.attributes.enhanced, true);
  assert.equal(sv.attributes['enable-back-to-top'], true);
  const img = getNode(loaded.page, 'img');
  assert.equal(img.attributes.mode, 'widthFix');
  assert.equal(img.attributes.webp, true);
  assert.equal(img.attributes['show-menu-by-longpress'], true);
  assert.equal(img.attributes['fade-in'], true);

  const rootChildren = loaded.page.data.tree[0].children;
  const portal = rootChildren.find((n: any) => n.type === 'root-portal');
  assert.ok(portal, 'Modal wraps content in native root-portal');
  assert.equal(portal.attributes.enable, true);
  assert.equal(portal.children[0].testID, 'modal');
});

test('sparse node serialization, suspendHiddenUpdates, initialRenderingCache dynamic, and native update metrics work together', async (t) => {
  const { createPage } = await import('../packages/runtime/src/runtime/page.js');
  const { runDiscreteWork } = await import('../packages/runtime/src/runtime/renderer.js');

  // 1. Verify sparse serialization omits empty defaults and diff handles empty <-> non-empty transitions cleanly.
  let setItems: any;
  let setLabel: any;
  function SparseScreen() {
    const [items, nextItems] = useState<string[]>([]);
    const [label, nextLabel] = useState('');
    setItems = nextItems;
    setLabel = nextLabel;
    return createElement(
      'view',
      { baseClass: '' },
      label ? createElement('text', { testID: 'lbl' }, label) : null,
      items.map((item) => createElement('view', { key: item, testID: item })),
    );
  }
  const patches: any[] = [];
  let cachedInitial: any = null;
  let setterRef: any;
  const pageState: any = {
    ...createPage(SparseScreen, { suspendHiddenUpdates: true, initialRenderingCache: 'dynamic' }),
    setInitialRenderingCache(payload: any) {
      cachedInitial = payload;
    },
    setData(patch: Record<string, any>, cb?: () => void) {
      patches.push(patch);
      cb?.();
    },
    createSelectorQuery: () => ({ select: () => ({ boundingClientRect: () => ({}) }), exec: (cb: any) => cb([]) }),
  };
  setterRef = pageState;
  setterRef.onLoad();
  t.after(() => setterRef.onUnload());

  const initialNode = patches[0].tree[0];
  assert.equal(Object.hasOwn(initialNode, 'testID'), false);
  assert.equal(Object.hasOwn(initialNode, 'style'), false);
  assert.equal(Object.hasOwn(initialNode, 'hidden'), false);
  assert.equal(Object.hasOwn(initialNode, 'cls'), false);
  assert.equal(Object.hasOwn(initialNode, 'children'), false);
  assert.ok(cachedInitial?.tree?.length === 1);

  // Transition 0 -> 2 children cleanly populates array.
  runDiscreteWork(() => setItems(['a', 'b']));
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
  assert.equal(patches.length, 2);
  assert.equal(patches[1]['tree[0].children'].length, 2);

  // Hide page, trigger multiple state updates in background: 0 setData emitted until onShow.
  setterRef.onHide();
  runDiscreteWork(() => {
    setItems(['c']);
    setLabel('resumed');
  });
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
  assert.equal(patches.length, 2, 'background onHide suspends setData commits');

  setterRef.onShow();
  assert.equal(patches.length, 3, 'onShow flushes one coalesced update');
  assert.equal(patches[2]['tree[0].children[0]'].testID, 'lbl');
  assert.equal(patches[2]['tree[0].children[0]'].children[0].text, 'resumed');
  assert.equal(patches[2]['tree[0].children[1]'].testID, 'c');

  // 2. CLI build check for initialRenderingCache: 'dynamic', suspendHiddenUpdates, and setUpdatePerformanceListener.
  const cwd = await mkdtemp(join(tmpdir(), 'rnweapp-render-opt-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  await writeFile(join(cwd, 'package.json'), '{"name":"render-opt-app","private":true}');
  await writeFile(
    join(cwd, 'App.tsx'),
    `import { Text, View } from 'react-native'; export default () => <View><Text>cached</Text></View>;`,
  );
  const cfg = join(cwd, 'weapp.config.mjs');
  await writeFile(
    cfg,
    `export default {
      pages: { 'pages/index/index': './App.tsx' },
      initialRenderingCache: 'dynamic',
      renderOptimization: { metrics: true, suspendHiddenUpdates: true },
    };`,
  );
  await run(process.execPath, [cli, cfg]);
  const out = join(cwd, 'dist-weapp');
  const pageJson = JSON.parse(await readFile(join(out, 'pages/index/index.json'), 'utf8'));
  assert.equal(pageJson.initialRenderingCache, 'dynamic');

  // Verify generated bundle triggers setInitialRenderingCache & setUpdatePerformanceListener when available.
  const modules = new Map<string, any>();
  let pageDef: any;
  const recordedMetrics: any[] = [];
  const loadBuilt = (p: string): any => {
    if (modules.has(p)) return modules.get(p).exports;
    const mod = { exports: {} };
    modules.set(p, mod);
    runInNewContext(
      readFileSync(p, 'utf8'),
      {
        module: mod,
        exports: mod.exports,
        require: (id: string) => loadBuilt(resolve(dirname(p), id)),
        Page: (def: any) => {
          pageDef = def;
        },
        Component: () => {},
        console,
        performance,
        wx: {
          __rnWeappMetrics(rec: any) {
            recordedMetrics.push(rec);
          },
        },
        setTimeout,
        clearTimeout,
      },
      { filename: p },
    );
    return mod.exports;
  };
  loadBuilt(join(out, 'pages/index/index.js'));
  let perfCb: any;
  let initialCacheCall = 0;
  const builtPage: any = {
    ...pageDef,
    setInitialRenderingCache() {
      initialCacheCall++;
    },
    setUpdatePerformanceListener(_opts: any, cb: any) {
      perfCb = cb;
    },
    setData(_p: any, cb?: any) {
      cb?.();
    },
    createSelectorQuery: () => ({ select: () => ({ boundingClientRect: () => ({}) }), exec: (cb: any) => cb([]) }),
  };
  builtPage.onLoad({});
  assert.equal(initialCacheCall, 1);
  assert.equal(typeof perfCb, 'function');
  perfCb({ updateProcessId: 1, pendingStartTimestamp: 10, updateEndTimestamp: 15 });
  await new Promise((r) => setTimeout(r, 0));
  assert.ok(recordedMetrics.some((m) => m.kind === 'native-update' && m.updateProcessId === 1));
  builtPage.onUnload();
});
