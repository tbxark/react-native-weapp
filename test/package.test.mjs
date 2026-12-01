import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { runInNewContext } from 'node:vm';

const cli = fileURLToPath(new URL('../bin/react-native-weapp.mjs', import.meta.url));
const dashboard = fileURLToPath(new URL('../expo-weapp-research/experiments/04-rn-adapter/expo/src/LayoutLab.tsx', import.meta.url));
const components = fileURLToPath(new URL('../examples/Components.tsx', import.meta.url));
const run = promisify(execFile);

function loadProject(output) {
  const modules = new Map();
  let definition;

  function load(path) {
    if (modules.has(path)) return modules.get(path).exports;
    const module = { exports: {} };
    modules.set(path, module);
    runInNewContext(readFileSync(path, 'utf8'), {
      module,
      exports: module.exports,
      require: (id) => load(resolve(dirname(path), id)),
      Page: (page) => { definition = page; },
      console,
      setTimeout,
      clearTimeout,
    }, { filename: path });
    return module.exports;
  }

  return (route, query) => {
    load(join(output, `${route}.js`));
    const patches = [];
    const page = {
      ...definition,
      data: { tree: [] },
      setData(change) {
        const patch = JSON.parse(JSON.stringify(change));
        patches.push(patch);
        for (const [path, value] of Object.entries(patch)) {
          const parts = path.match(/\w+/g);
          const property = parts.pop();
          const parent = parts.reduce((current, key) => current[key], this.data);
          parent[property] = structuredClone(value);
        }
      },
    };
    page.onLoad(query);
    return { page, patches };
  };
}

function nodes(tree) {
  return tree.flatMap((node) => [node, ...nodes(node.children)]);
}

const getNode = (page, testID) => nodes(page.data.tree).find((entry) => entry.testID === testID);
const allText = (tree) => nodes(tree).map((node) => node.text).join(' ');

function dispatch(page, testID, type, detail) {
  const node = getNode(page, testID);
  assert.ok(node, `Missing control ${testID}`);
  return page.onWeappEvent({ type, currentTarget: { dataset: { nodeId: String(node.id) } }, detail, timeStamp: 1 });
}

function press(page, testID) {
  return dispatch(page, testID, 'tap', { x: 10, y: 20 });
}

test('CLI builds the shared dashboard and a second page with incremental updates', async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), 'react-native-weapp-test-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));

  await writeFile(join(cwd, 'Details.tsx'), `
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
  `);
  const configFile = join(cwd, 'weapp.config.mjs');
  const config = {
    pages: { 'pages/home/index': dashboard, 'pages/details/index': './Details.tsx' },
    window: { navigationBarTitleText: 'Demo' },
  };
  await writeFile(configFile, `export default ${JSON.stringify(config)};`);
  await run(process.execPath, [cli, configFile]);
  const output = join(cwd, 'dist-weapp');
  assert.deepEqual(JSON.parse(await readFile(join(output, 'app.json'), 'utf8')), {
    pages: ['pages/home/index', 'pages/details/index'], window: config.window,
  });
  assert.match(await readFile(join(output, 'pages/home/index.wxml'), 'utf8'), /<scroll-view[^>]+scroll-y=/);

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
  const filtered = nodes(page.data.tree).map(({ text }) => text);
  assert.ok(filtered.includes('2'));
  assert.ok(filtered.some((text) => text.includes('埃塞俄比亚')));
  assert.ok(!filtered.some((text) => text.includes('冰美式')));
  press(page, 'filter-orders');
  assert.ok(nodes(page.data.tree).some(({ text }) => text.includes('冰美式')));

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
  assert.deepEqual(JSON.parse(await readFile(join(output, 'app.json'), 'utf8')).pages, ['pages/home/index', 'pages/details/index']);
});

test('the core components compile and respond to WeChat host events', async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), 'react-native-weapp-components-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const configFile = join(cwd, 'weapp.config.mjs');
  await writeFile(configFile, `export default { pages: { 'pages/index/index': ${JSON.stringify(components)} } };`);
  await run(process.execPath, [cli, configFile]);
  const output = join(cwd, 'dist-weapp');
  const wxml = await readFile(join(output, 'pages/index/index.wxml'), 'utf8');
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
  assert.match(allText(page.data.tree), /饮品.*VirtualView/);
  assert.ok(nodes(page.data.tree).some((node) => node.type === 'progress' && node.attributes.percent === 65));

  assert.equal(dispatch(page, 'search-input', 'input', { value: '手冲' }), '手冲');
  assert.equal(getNode(page, 'search-input').attributes.value, '手冲');
  assert.doesNotMatch(allText([getNode(page, 'products')]), /燕麦/);
  assert.match(allText([getNode(page, 'products')]), /手冲/);
  dispatch(page, 'search-input', 'input', { value: '不存在' });
  assert.match(allText([getNode(page, 'products')]), /没有匹配的饮品/);
  dispatch(page, 'multiline-input', 'input', { value: '备注\n下一行' });
  assert.equal(getNode(page, 'multiline-input').attributes.value, '备注\n下一行');
  dispatch(page, 'availability', 'change', { value: true });
  assert.equal(getNode(page, 'availability').attributes.checked, true);
  assert.match(allText([getNode(page, 'availability-label')]), /营业中/);

  dispatch(page, 'pressable', 'touchstart', {});
  assert.match(allText([getNode(page, 'pressable')]), /按下中/);
  dispatch(page, 'pressable', 'touchcancel', {});
  assert.doesNotMatch(allText([getNode(page, 'pressable')]), /按下中/);
  dispatch(page, 'pressable', 'longpress', {});
  assert.match(allText([getNode(page, 'action-label')]), /已长按/);

  const scroll = getNode(page, 'component-scroll');
  assert.equal(scroll.attributes['refresher-enabled'], true);
  dispatch(page, 'component-scroll', 'refresherrefresh', {});
  assert.equal(getNode(page, 'component-scroll').attributes['refresher-triggered'], true);
  assert.match(allText([getNode(page, 'action-label')]), /已刷新/);
  press(page, 'open-modal');
  assert.match(allText(page.data.tree), /弹层内容/);
  press(page, 'close-modal');
  assert.doesNotMatch(allText(page.data.tree), /弹层内容/);
  press(page, 'open-drawer');
  assert.ok(getNode(page, 'close-drawer'));
  press(page, 'close-drawer');
  assert.ok(!getNode(page, 'close-drawer'));
  assert.ok(patches.slice(1).every((patch) => !Object.hasOwn(patch, 'tree')));
  page.onUnload();
});
