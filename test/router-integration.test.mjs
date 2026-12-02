import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { runInNewContext } from 'node:vm';

const cli = fileURLToPath(new URL('../bin/react-native-weapp.mjs', import.meta.url));
const run = promisify(execFile);

const files = {
  'app/_layout.tsx': `
import { Stack } from 'expo-router';
export default function RootLayout() {
  return <Stack>
    <Stack.Screen name="(tabs)" options={{ title: 'TabsTitle' }} />
    <Stack.Screen name="pet/[id]" options={{ title: 'PetDetailTitle' }} />
  </Stack>;
}`,
  'app/(tabs)/_layout.tsx': `
import { Tabs } from 'expo-router';
import { View, Text, Pressable } from 'react-native';
function AppTabBar({ state, descriptors, navigation }) {
  return <View testID="tabbar">
    <Text testID="tab-state">{state.index}:{state.routes.map((r) => r.name).join(',')}</Text>
    <Text testID="tab-titles">{descriptors.index.options.title}/{descriptors.pets.options.title}</Text>
    {state.routes.map((route) => (
      <Pressable key={route.key} testID={'tab-' + route.name} onPress={() => navigation.navigate(route.name)}>
        <Text>{route.name}</Text>
      </Pressable>
    ))}
  </View>;
}
export default function TabsLayout() {
  return <Tabs tabBar={(props) => <AppTabBar {...props} />}>
    <Tabs.Screen name="index" options={{ title: 'HomeTitle' }} />
    <Tabs.Screen name="pets" options={{ title: 'PetsTitle' }} />
  </Tabs>;
}`,
  'app/(tabs)/index.tsx': `
import { View, Text, Pressable } from 'react-native';
import { router, Link } from 'expo-router';
export default function Home() {
  return <View>
    <Text testID="home-text">home</Text>
    <Pressable testID="push-detail" onPress={() => router.push('/pet/abc?x=1')}><Text>go</Text></Pressable>
    <Pressable testID="go-back" onPress={() => router.back()}><Text>{String(router.canGoBack())}</Text></Pressable>
    <Pressable testID="push-nope" onPress={() => router.push('/nope')}><Text>nope</Text></Pressable>
    <Pressable testID="nav-pets" onPress={() => router.push('/pets?from=home')}><Text>pets</Text></Pressable>
  </View>;
}`,
  'app/(tabs)/pets.tsx': `
import { Text } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
export default function Pets() {
  const params = useLocalSearchParams();
  return <Text testID="pets-text">pets:{params.from ?? 'none'}</Text>;
}`,
  'app/pet/[id].tsx': `
import { Text, Pressable } from 'react-native';
import { router, useLocalSearchParams, usePathname, useFocusEffect, Stack } from 'expo-router';
import { useCallback, useState } from 'react';
export default function Detail() {
  const params = useLocalSearchParams();
  const pathname = usePathname();
  const [focusCount, setFocusCount] = useState(0);
  const [blurCount, setBlurCount] = useState(0);
  useFocusEffect(useCallback(() => {
    setFocusCount((v) => v + 1);
    return () => setBlurCount((v) => v + 1);
  }, []));
  return <>
    <Stack.Screen options={{ title: 'InScreenTitle' }} />
    <Text testID="params">{JSON.stringify(params)}</Text>
    <Text testID="pathname">{pathname}</Text>
    <Text testID="focus-count">{focusCount}:{blurCount}</Text>
    <Pressable testID="relative-photos" onPress={() => router.push('photos')}><Text>photos</Text></Pressable>
    <Pressable testID="navigate-other" onPress={() => router.navigate('/pet/def')}><Text>other</Text></Pressable>
  </>;
}`,
  'app/pet/photos.tsx': `
import { Text } from 'react-native';
export default function Photos() { return <Text testID="photos-text">photos</Text>; }`,
  'app/onboarding.tsx': `
import { Redirect } from 'expo-router';
export default function Onboarding() {
  return <Redirect href="/pet/create" />;
}`,
  'app/pet/create.tsx': `
import { Text } from 'react-native';
export default function Create() {
  return <Text testID="create-text">create</Text>;
}`,
  'app/+not-found.tsx': `
import { Text } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
export default function NotFound() {
  const params = useLocalSearchParams();
  return <Text testID="not-found">nf:{params.__path}</Text>;
}`,
};

async function fixture(t, extraFiles = {}, configExtra = '') {
  const cwd = await mkdtemp(join(tmpdir(), 'react-native-weapp-router-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  for (const [name, source] of Object.entries({ ...files, ...extraFiles })) {
    await mkdir(dirname(join(cwd, name)), { recursive: true });
    await writeFile(join(cwd, name), source);
  }
  const configFile = join(cwd, 'weapp.config.mjs');
  await writeFile(configFile, `export default { router: { appDir: './app' }${configExtra} };`);
  return { cwd, configFile };
}

function makeWx(calls) {
  const record = (name) => (args) => { calls.push([name, args?.url ?? args]); args?.success?.(); };
  return {
    resizeListeners: new Set(),
    navigateTo: record('navigateTo'),
    redirectTo: record('redirectTo'),
    switchTab: record('switchTab'),
    reLaunch: record('reLaunch'),
    navigateBack: record('navigateBack'),
    setNavigationBarTitle: (args) => calls.push(['setNavigationBarTitle', args?.title]),
    getWindowInfo: () => ({ windowWidth: 400, windowHeight: 800, safeArea: { top: 0, left: 0, right: 400, bottom: 800 }, statusBarHeight: 0 }),
    onWindowResize(callback) { this.resizeListeners.add(callback); },
    offWindowResize(callback) { this.resizeListeners.delete(callback); },
  };
}

function loadProject(output, wxMock, pages) {
  const modules = new Map();
  let definition;
  let componentDefinition;
  function load(path) {
    if (modules.has(path)) return modules.get(path).exports;
    const module = { exports: {} };
    modules.set(path, module);
    runInNewContext(readFileSync(path, 'utf8'), {
      module,
      exports: module.exports,
      require: (id) => load(resolve(dirname(path), id)),
      Page: (pageDef) => { definition = pageDef; },
      Component: (component) => { componentDefinition = component; },
      console,
      wx: wxMock,
      getCurrentPages: () => pages,
      setTimeout,
      clearTimeout,
      queueMicrotask,
    }, { filename: path });
    return module.exports;
  }
  function assignPatch(target, change) {
    for (const [path, value] of Object.entries(change)) {
      const parts = path.match(/\w+/g);
      const property = parts.pop();
      const parent = parts.reduce((current, key) => current[key], target.data);
      parent[property] = structuredClone(value);
    }
  }
  return (route, query = {}) => {
    load(join(output, 'components/rn-segment/index.js'));
    load(join(output, `${route}.js`));
    const instances = new Map();
    let syncing = false;
    let syncAgain = false;
    let page;
    function selectorQuery() {
      return {
        select() { return this; },
        boundingClientRect() { return this; },
        exec(callback) { queueMicrotask(() => callback([])); },
      };
    }
    function requestSync() {
      if (syncing) { syncAgain = true; return; }
      syncing = true;
      do {
        syncAgain = false;
        syncSegments();
      } while (syncAgain);
      syncing = false;
    }
    function createInstance(id) {
      const instance = {
        properties: { segment: id },
        data: { tree: [] },
        createSelectorQuery: selectorQuery,
        setData(change, callback) {
          assignPatch(this, change);
          requestSync();
          if (callback) queueMicrotask(() => callback.call(this));
        },
        ...componentDefinition.methods,
      };
      instances.set(id, instance);
      componentDefinition.lifetimes.attached.call(instance);
      return instance;
    }
    function syncSegments() {
      const reachable = new Set();
      const entered = new Set();
      const walk = (tree) => {
        for (const node of tree) {
          walk(node.children);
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
    }
    page = {
      ...definition,
      data: { tree: [] },
      createSelectorQuery: selectorQuery,
      setData(change, callback) {
        assignPatch(this, change);
        requestSync();
        if (callback) queueMicrotask(() => callback.call(this));
      },
    };
    page.weappInstances = instances;
    page.onLoad(query);
    return page;
  };
}

function nodes(tree, instances) {
  const walk = (items, entered = new Set()) => items.flatMap((node) => {
    const instance = node.segment ? instances?.get(node.id) : undefined;
    const nested = instance && !entered.has(node.id) ? walk(instance.data.tree, new Set([...entered, node.id])) : [];
    return [node, ...walk(node.children, entered), ...nested];
  });
  return walk(tree ?? []);
}

function getNode(page, testID) {
  return nodes(page.data.tree, page.weappInstances).find((entry) => entry.testID === testID);
}

function textOf(page, testID) {
  const node = getNode(page, testID);
  if (!node) return undefined;
  return nodes([node], page.weappInstances).map((entry) => entry.text ?? '').join('');
}

function press(page, testID) {
  const node = getNode(page, testID);
  assert.ok(node, `Missing control ${testID}`);
  return page.onWeappEvent({ type: 'tap', currentTarget: { dataset: { nodeId: String(node.id) } }, detail: {}, timeStamp: 1 });
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

test('router build renders tabs layout with custom tab bar and navigates tabs', async (t) => {
  const { cwd, configFile } = await fixture(t);
  await run(process.execPath, [cli, configFile]);
  const output = join(cwd, 'dist-weapp');
  const appJson = JSON.parse(await readFile(join(output, 'app.json'), 'utf8'));
  assert.equal(appJson.pages[0], 'pages/index/index', 'initial route first');
  assert.ok(appJson.pages.includes('pages/pet/_id_'));
  assert.ok(appJson.pages.includes('pages/_not-found/index'));
  const calls = [];
  const loadPage = loadProject(output, makeWx(calls), [{}]);
  const page = loadPage('pages/index/index');
  assert.equal(textOf(page, 'home-text'), 'home');
  assert.equal(textOf(page, 'tab-state'), '0:index,pets');
  assert.equal(textOf(page, 'tab-titles'), 'HomeTitle/PetsTitle');
  press(page, 'tab-pets');
  assert.deepEqual(calls.find(([name]) => name === 'reLaunch'), ['reLaunch', '/pages/pets/index']);
});

test('router.push builds wx.navigateTo urls and detail exposes params pathname focus', async (t) => {
  const { cwd, configFile } = await fixture(t);
  await run(process.execPath, [cli, configFile]);
  const output = join(cwd, 'dist-weapp');
  const calls = [];
  const wx = makeWx(calls);
  const stack = [{}];
  const loadPage = loadProject(output, wx, stack);
  const home = loadPage('pages/index/index');
  press(home, 'push-detail');
  await tick();
  assert.deepEqual(calls.find(([name]) => name === 'navigateTo'), ['navigateTo', '/pages/pet/_id_?id=abc&x=1']);
  const detail = loadPage('pages/pet/_id_', { id: 'abc', x: '1' });
  await tick();
  assert.deepEqual(JSON.parse(textOf(detail, 'params')), { id: 'abc', x: '1' });
  assert.equal(textOf(detail, 'pathname'), '/pet/abc');
  await tick();
  const initial = textOf(detail, 'focus-count');
  assert.equal(initial, '1:0');
  detail.onHide();
  await tick();
  detail.onShow();
  await tick();
  assert.equal(textOf(detail, 'focus-count'), '2:1', 'focus effect reruns with cleanup between');
  press(detail, 'relative-photos');
  await tick();
  assert.deepEqual(calls.filter(([name]) => name === 'navigateTo').pop(), ['navigateTo', '/pages/pet/photos'], 'current route is restored after show');
  stack[0] = { route: 'pages/pet/_id_', options: { id: 'abc', x: '1' } };
  press(detail, 'navigate-other');
  await tick();
  assert.deepEqual(calls.filter(([name]) => name === 'redirectTo').pop(), ['redirectTo', '/pages/pet/_id_?id=def'], 'same page pattern with new params replaces the page');
  const titles = calls.filter(([name]) => name === 'setNavigationBarTitle').map(([, title]) => title);
  assert.ok(titles.includes('InScreenTitle'), 'in-screen Stack.Screen applies title');
  assert.ok(titles.includes('PetDetailTitle'), 'layout Stack.Screen applies title by name');
});

test('redirect, back, canGoBack and not-found navigation behaviors', async (t) => {
  const { cwd, configFile } = await fixture(t);
  await run(process.execPath, [cli, configFile]);
  const output = join(cwd, 'dist-weapp');
  const calls = [];
  const wx = makeWx(calls);
  const loadPage2 = loadProject(output, wx, [{}, {}]);
  const onboarding = loadPage2('pages/onboarding/index');
  await tick();
  assert.deepEqual(calls.find(([name]) => name === 'redirectTo'), ['redirectTo', '/pages/pet/create']);

  const home = loadPage2('pages/index/index');
  press(home, 'go-back');
  await tick();
  assert.equal(calls.find(([name]) => name === 'navigateBack')?.[1]?.delta, 1);
  assert.equal(textOf(home, 'go-back'), 'true');

  press(home, 'push-nope');
  await tick();
  assert.deepEqual(calls.filter(([name]) => name === 'navigateTo').pop(), ['navigateTo', '/pages/_not-found/index?__path=%2Fnope']);
  const nf = loadPage2('pages/_not-found/index', { __path: '/nope' });
  assert.equal(textOf(nf, 'not-found'), 'nf:/nope');
});

test('native tabBar config resolves pages copies icons and uses switchTab with pending params', async (t) => {
  const { cwd, configFile } = await fixture(t, {
    'icon-home.png': 'home-icon',
    'icon-pets.png': 'pets-icon',
  }, `,
    router: undefined,`);
  // rewrite config with tabBar
  await writeFile(configFile, `export default { router: { appDir: './app', tabBar: { color: '#888888', selectedColor: '#000000', list: [
    { route: '/', text: 'Home', iconPath: './icon-home.png' },
    { route: '/pets', text: 'Pets', iconPath: './icon-pets.png' },
  ] } } };`);
  await run(process.execPath, [cli, configFile]);
  const output = join(cwd, 'dist-weapp');
  const appJson = JSON.parse(await readFile(join(output, 'app.json'), 'utf8'));
  assert.equal(appJson.tabBar.list.length, 2);
  assert.equal(appJson.tabBar.list[0].pagePath, 'pages/index/index');
  assert.match(appJson.tabBar.list[0].iconPath, /^assets\/tabbar\//);
  assert.equal(appJson.tabBar.list[1].pagePath, 'pages/pets/index');
  assert.equal(await readFile(join(output, appJson.tabBar.list[0].iconPath), 'utf8'), 'home-icon');
  assert.equal(appJson.tabBar.color, '#888888');
  const calls = [];
  const wx4 = makeWx(calls);
  const loadPage4 = loadProject(output, wx4, [{}]);
  const page = loadPage4('pages/index/index');
  assert.ok(!getNode(page, 'tabbar'), 'native tab bar suppresses the in-react bar');
  press(page, 'nav-pets');
  assert.deepEqual(calls.find(([name]) => name === 'switchTab'), ['switchTab', '/pages/pets/index']);
  const pets = loadPage4('pages/pets/index');
  assert.equal(textOf(pets, 'pets-text'), 'pets:home', 'pending params consumed when query is empty');
});

test('router build selects platform variants and renders each layout once', async (t) => {
  const { cwd, configFile } = await fixture(t, {
    'app/_layout.weapp.jsx': `
import { Slot } from 'expo-router';
import { View, Text } from 'react-native';
export default function Layout() { return <View testID="root-layout"><Text>root</Text><Slot /></View>; }`,
    'app/_layout.native.tsx': 'export default function Wrong() { throw new Error("native root layout"); }',
    'app/_layout.web.weapp.tsx': 'invalid web layout',
    'app/_layout.ios.native.tsx': 'invalid ios layout',
    'app/_layout.android.tsx': 'invalid android layout',
    'app/(tabs)/_layout.native.jsx': `
import { Slot } from 'expo-router';
import { View, Text } from 'react-native';
export default function Layout() { return <View testID="tabs-layout"><Text>tabs</Text><Slot /></View>; }`,
    'app/(tabs)/_layout.web.weapp.tsx': 'invalid web tabs layout',
    'app/(tabs)/_layout.ios.tsx': 'invalid ios tabs layout',
    'app/(tabs)/_layout.android.native.tsx': 'invalid android tabs layout',
    'app/(tabs)/index.weapp.js': `
import { createElement } from 'react';
import { Text } from 'react-native';
export default function Screen() { return createElement(Text, { testID: 'selected-screen' }, 'weapp screen'); }`,
    'app/(tabs)/index.native.tsx': 'invalid native screen',
    'app/(tabs)/index.web.weapp.tsx': 'invalid web screen',
    'app/(tabs)/index.ios.weapp.tsx': 'invalid ios screen',
    'app/(tabs)/index.android.weapp.tsx': 'invalid android screen',
    'app/(tabs)/unused.web.tsx': 'invalid web route',
    'app/(tabs)/unused.ios.tsx': 'invalid ios route',
    'app/(tabs)/unused.android.tsx': 'invalid android route',
    'app/pet/photos.native.js': `
import { createElement } from 'react';
import { Text } from 'react-native';
export default function Screen() { return createElement(Text, { testID: 'selected-photos' }, 'native photos'); }`,
    'app/pet/photos.web.weapp.tsx': 'invalid web photos',
    'app/pet/create.ts': 'invalid lower priority screen',
  });
  await writeFile(configFile, `export default { router: { appDir: './app', initialRoute: '/pet/photos' } };`);
  await run(process.execPath, [cli, configFile]);
  const output = join(cwd, 'dist-weapp');
  const appJson = JSON.parse(await readFile(join(output, 'app.json'), 'utf8'));
  assert.equal(appJson.pages[0], 'pages/pet/photos');
  assert.deepEqual(new Set(appJson.pages), new Set([
    'pages/index/index', 'pages/pets/index', 'pages/pet/_id_', 'pages/pet/photos',
    'pages/pet/create', 'pages/onboarding/index', 'pages/_not-found/index',
  ]));
  const loadPage = loadProject(output, makeWx([]), [{}]);
  const home = loadPage('pages/index/index');
  assert.equal(textOf(home, 'selected-screen'), 'weapp screen');
  const rendered = nodes(home.data.tree, home.weappInstances);
  for (const testID of ['root-layout', 'tabs-layout', 'selected-screen']) {
    assert.equal(rendered.filter((node) => node.testID === testID).length, 1, `${testID} appears once`);
  }
  const root = getNode(home, 'root-layout');
  const tabs = getNode(home, 'tabs-layout');
  assert.ok(nodes([root], home.weappInstances).includes(tabs), 'root layout wraps tabs layout');
  assert.ok(nodes([tabs], home.weappInstances).includes(getNode(home, 'selected-screen')), 'tabs layout wraps screen');
  const photos = loadPage('pages/pet/photos');
  assert.equal(textOf(photos, 'selected-photos'), 'native photos');
  assert.ok(!getNode(photos, 'tabs-layout'), 'sibling group layout is not applied');
});

test('router build rejects grouped page collisions after selecting variants', async (t) => {
  const { cwd, configFile } = await fixture(t, {
    'app/index.weapp.tsx': 'export default function Root() {}',
    'app/(tabs)/index.weapp.js': 'export default function Grouped() {}',
  });
  await assert.rejects(() => run(process.execPath, [cli, configFile]), (error) => {
    assert.match(error.stderr, /same WeChat page pages\/index\/index/);
    assert.ok(error.stderr.includes(join(cwd, 'app', 'index.weapp.tsx')));
    assert.ok(error.stderr.includes(join(cwd, 'app', '(tabs)', 'index.weapp.js')));
    return true;
  });
});

test('web build renders routes navigates by hash and passes params', async (t) => {
  const { cwd, configFile } = await fixture(t);
  await writeFile(configFile, `export default { router: { appDir: './app' }, web: true };`);
  await run(process.execPath, [cli, configFile]);
  const webDir = join(cwd, 'dist-web');
  const html = await readFile(join(webDir, 'index.html'), 'utf8');
  const { JSDOM } = await import('jsdom');
  const dom = new JSDOM(html.replace('<script src="app.js"></script>', ''), { url: 'https://example.com/', runScripts: 'outside-only' });
  dom.window.eval(await readFile(join(webDir, 'app.js'), 'utf8'));
  const text = () => dom.window.document.getElementById('root').textContent;
  await tick();
  assert.match(text(), /home/);
  assert.match(text(), /HomeTitle/);
  dom.window.location.hash = '#/pages/pet/_id_?id=abc&x=1';
  dom.window.dispatchEvent(new dom.window.Event('hashchange'));
  await tick();
  await tick();
  assert.match(text(), /"id":"abc"/);
});
