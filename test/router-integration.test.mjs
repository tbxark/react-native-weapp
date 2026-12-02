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
    <Pressable testID="push-special" onPress={() => router.push({ pathname: '/pet/[id]', params: { id: 'a/b?x#%2F中文' } })}><Text>special</Text></Pressable>
    <Pressable testID="push-rest" onPress={() => router.push({ pathname: '/docs/[...rest]', params: { rest: ['a/b', '中文', '%2F'] } })}><Text>rest</Text></Pressable>
    <Pressable testID="go-back" onPress={() => router.back()}><Text>{String(router.canGoBack())}</Text></Pressable>
    <Pressable testID="push-nope" onPress={() => router.push('/nope')}><Text>nope</Text></Pressable>
    <Pressable testID="nav-pets" onPress={() => router.push('/pets?from=home')}><Text>pets</Text></Pressable>
    <Pressable testID="nav-pets-again" onPress={() => router.push('/pets?from=again')}><Text>pets again</Text></Pressable>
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

function loadProject(output, wxMock, pages, scheduleTimeout = setTimeout) {
  const modules = new Map();
  const pageDefinitions = new Map();
  let componentDefinition;
  function load(path) {
    if (modules.has(path)) return modules.get(path).exports;
    const module = { exports: {} };
    modules.set(path, module);
    runInNewContext(readFileSync(path, 'utf8'), {
      module,
      exports: module.exports,
      require: (id) => load(resolve(dirname(path), id)),
      Page: (pageDef) => { pageDefinitions.set(path, pageDef); },
      Component: (component) => { componentDefinition = component; },
      console,
      wx: wxMock,
      getCurrentPages: () => pages,
      setTimeout: scheduleTimeout,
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
      ...pageDefinitions.get(join(output, `${route}.js`)),
      route,
      options: query,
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

async function waitForText(page, testID, expected) {
  const deadline = Date.now() + 2000;
  while (textOf(page, testID) !== expected && Date.now() < deadline) await tick();
  assert.equal(textOf(page, testID), expected, `Timed out waiting for ${testID}`);
}

// WeChat passes the encoded query values to onLoad.
function pageOptions(url) {
  const query = url.split('?')[1] ?? '';
  return Object.fromEntries(query.split('&').filter(Boolean).map((pair) => {
    const index = pair.indexOf('=');
    return [decodeURIComponent(pair.slice(0, index)), pair.slice(index + 1)];
  }));
}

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
  stack[0] = detail;
  press(detail, 'navigate-other');
  await tick();
  assert.deepEqual(calls.filter(([name]) => name === 'redirectTo').pop(), ['redirectTo', '/pages/pet/_id_?id=def'], 'same page pattern with new params replaces the page');
  const titles = calls.filter(([name]) => name === 'setNavigationBarTitle').map(([, title]) => title);
  assert.ok(titles.includes('InScreenTitle'), 'in-screen Stack.Screen applies title');
  assert.ok(titles.includes('PetDetailTitle'), 'layout Stack.Screen applies title by name');
});

test('object hrefs carry special values and catch-all segments through page onLoad', async (t) => {
  const { cwd, configFile } = await fixture(t, {
    'app/(tabs)/index.tsx': `
import { Text, Pressable } from 'react-native';
import { router } from 'expo-router';
export default function Home() { return <>
  <Pressable testID="special" onPress={() => router.push({ pathname: '/pet/[id]?source=url#ignored', params: { id: 'a/b?x=1#%2F中文', ref: 'x&y=z' } })}><Text>special</Text></Pressable>
  <Pressable testID="rest" onPress={() => router.push({ pathname: '/docs/[...rest]', params: { rest: ['a/b', '问?#', '%2F'] } })}><Text>rest</Text></Pressable>
</>; }`,
    'app/docs/[...rest].tsx': `
import { Text, Pressable } from 'react-native';
import { router, useLocalSearchParams, usePathname } from 'expo-router';
export default function Docs() { return <>
  <Text testID="rest-params">{JSON.stringify(useLocalSearchParams())}</Text>
  <Text testID="rest-pathname">{usePathname()}</Text>
  <Pressable testID="same-rest" onPress={() => router.navigate({ pathname: '/docs/[...rest]', params: { rest: ['a/b', '问?#', '%2F'] } })}><Text>same</Text></Pressable>
  <Pressable testID="other-rest" onPress={() => router.navigate({ pathname: '/docs/[...rest]', params: { rest: ['a', 'b', '问?#', '%2F'] } })}><Text>other</Text></Pressable>
  <Pressable testID="sibling" onPress={() => router.push('sibling')}><Text>sibling</Text></Pressable>
</>; }`,
  });
  await run(process.execPath, [cli, configFile]);
  const calls = [];
  const stack = [];
  const loadPage = loadProject(join(cwd, 'dist-weapp'), makeWx(calls), stack);
  const home = loadPage('pages/index/index');
  stack.push(home);
  await tick();
  press(home, 'special');
  const specialUrl = calls.filter(([name]) => name === 'navigateTo').pop()[1];
  assert.equal(specialUrl, '/pages/pet/_id_?id=a%2Fb%3Fx%3D1%23%252F%E4%B8%AD%E6%96%87&ref=x%26y%3Dz&source=url');
  press(home, 'rest');
  const restUrl = calls.filter(([name]) => name === 'navigateTo').pop()[1];
  assert.equal(restUrl, '/pages/docs/_rest_?rest=a%2Fb/%E9%97%AE%3F%23/%252F');

  home.onHide();
  const detail = loadPage('pages/pet/_id_', pageOptions(specialUrl));
  stack.push(detail);
  await tick();
  assert.deepEqual(JSON.parse(textOf(detail, 'params')), { id: 'a/b?x=1#%2F中文', ref: 'x&y=z', source: 'url' });
  assert.equal(textOf(detail, 'pathname'), '/pet/a%2Fb%3Fx%3D1%23%252F%E4%B8%AD%E6%96%87');
  detail.onHide();
  const docs = loadPage('pages/docs/_rest_', pageOptions(restUrl));
  stack.push(docs);
  await tick();
  assert.deepEqual(JSON.parse(textOf(docs, 'rest-params')), { rest: ['a/b', '问?#', '%2F'] });
  assert.equal(textOf(docs, 'rest-pathname'), '/docs/a%2Fb/%E9%97%AE%3F%23/%252F');
  const callCount = calls.length;
  press(docs, 'same-rest');
  assert.equal(calls.length, callCount, 'the same catch-all segments are the current target');
  press(docs, 'other-rest');
  assert.deepEqual(calls.pop(), ['redirectTo', '/pages/docs/_rest_?rest=a/b/%E9%97%AE%3F%23/%252F']);
  press(docs, 'sibling');
  assert.deepEqual(calls.filter(([name]) => name === 'navigateTo').pop(), ['navigateTo', '/pages/docs/_rest_?rest=a%2Fb/%E9%97%AE%3F%23/sibling']);
});

test('navigate selects the nearest matching registered page, not its template or stale options', async (t) => {
  const controls = `
  <Pressable testID="old" onPress={() => router.navigate('/pet/old')}><Text>old</Text></Pressable>
  <Pressable testID="new" onPress={() => router.navigate('/pet/new')}><Text>new</Text></Pressable>
  <Pressable testID="current" onPress={() => router.navigate('/pet/current')}><Text>current</Text></Pressable>
  <Pressable testID="missing" onPress={() => router.navigate('/pet/missing')}><Text>missing</Text></Pressable>
  <Pressable testID="query" onPress={() => router.navigate('/pet/old?x=1')}><Text>query</Text></Pressable>
  <Pressable testID="updated" onPress={() => router.navigate('/pet/updated%252F?tag=new%26value')}><Text>updated</Text></Pressable>
  <Pressable testID="set" onPress={() => router.setParams({ id: 'updated%2F', tag: 'new&value' })}><Text>set</Text></Pressable>
  <Pressable testID="dismiss-missing" onPress={() => router.dismissTo('/pet/missing')}><Text>dismiss</Text></Pressable>`;
  const { cwd, configFile } = await fixture(t, {
    'app/pet/[id].tsx': `
import { Text, Pressable } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
export default function Detail() { return <><Text testID="params">{JSON.stringify(useLocalSearchParams())}</Text>${controls}</>; }`,
    'app/pet/photos.tsx': `
import { Text, Pressable } from 'react-native';
import { router } from 'expo-router';
export default function Photos() { return <>${controls}</>; }`,
  });
  await run(process.execPath, [cli, configFile]);
  const calls = [];
  const stack = [];
  const loadPage = loadProject(join(cwd, 'dist-weapp'), makeWx(calls), stack);
  const addDetail = async (id) => {
    stack[stack.length - 1]?.onHide();
    const page = loadPage('pages/pet/_id_', { id });
    stack.push(page);
    await tick();
    return page;
  };
  const firstOld = await addDetail('old');
  const newPage = await addDetail('new');
  const nearestOld = await addDetail('old');
  const current = await addDetail('current');
  firstOld.options = { id: 'wrong' };
  newPage.options = { id: 'old' };
  nearestOld.options = {};
  current.options = { id: 'new' };
  calls.length = 0;

  press(current, 'old');
  assert.equal(calls.pop()[1].delta, 1, 'the nearest exact old instance wins');
  press(current, 'new');
  assert.equal(calls.pop()[1].delta, 2, 'the new instance wins despite stale options');
  press(current, 'current');
  assert.equal(calls.length, 0, 'the current exact target is a no-op');
  press(current, 'missing');
  assert.deepEqual(calls.pop(), ['redirectTo', '/pages/pet/_id_?id=missing']);
  press(current, 'query');
  assert.deepEqual(calls.pop(), ['redirectTo', '/pages/pet/_id_?id=old&x=1']);

  current.onHide();
  newPage.onShow();
  press(newPage, 'set');
  await tick();
  newPage.onHide();
  current.onShow();
  press(current, 'updated');
  assert.equal(calls.pop()[1].delta, 2, 'setParams updates the registered target, not options');
  press(current, 'new');
  assert.deepEqual(calls.pop(), ['redirectTo', '/pages/pet/_id_?id=new']);
  press(current, 'set');
  await tick();
  press(current, 'updated');
  assert.equal(calls.length, 0, 'a changed current target is matched through context');

  current.onHide();
  const photos = loadPage('pages/pet/photos');
  stack.push(photos);
  await tick();
  calls.length = 0;
  press(photos, 'missing');
  assert.deepEqual(calls.pop(), ['navigateTo', '/pages/pet/_id_?id=missing'], 'a different lower instance is not reused');
  press(photos, 'old');
  assert.equal(calls.pop()[1].delta, 2);
  press(photos, 'updated');
  assert.equal(calls.pop()[1].delta, 1, 'the nearest updated instance is selected');
  press(photos, 'dismiss-missing');
  assert.deepEqual(calls.pop(), ['redirectTo', '/pages/pet/_id_?id=missing']);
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
    'app/(tabs)/pets.tsx': `
import { useEffect, useState } from 'react';
import { Text, Pressable } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
export default function Pets() {
  const params = useLocalSearchParams();
  const [ready, setReady] = useState(false);
  const [count, setCount] = useState(0);
  useEffect(() => { setReady(true); }, []);
  return <>
    <Text testID="pets-text">pets:{params.from ?? 'none'}</Text>
    <Text testID="pets-state">{ready ? 'ready' : 'loading'}:{count}</Text>
    <Pressable testID="increment" onPress={() => setCount((value) => value + 1)}><Text>increment</Text></Pressable>
  </>;
}`,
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
  // The React scheduler may run later than a zero-delay test timer.
  const scheduleTimeout = (callback, delay, ...args) => setTimeout(callback, Math.max(delay ?? 0, 25), ...args);
  const loadPage4 = loadProject(output, wx4, [{}], scheduleTimeout);
  const page = loadPage4('pages/index/index');
  assert.ok(!getNode(page, 'tabbar'), 'native tab bar suppresses the in-react bar');
  press(page, 'nav-pets');
  assert.deepEqual(calls.find(([name]) => name === 'switchTab'), ['switchTab', '/pages/pets/index']);
  const pets = loadPage4('pages/pets/index');
  assert.equal(textOf(pets, 'pets-text'), 'pets:home', 'pending params consumed when query is empty');
  // Wait for passive effects to register the mounted route before switching back.
  await waitForText(pets, 'pets-state', 'ready:0');
  press(pets, 'increment');
  assert.equal(textOf(pets, 'pets-state'), 'ready:1');
  pets.onHide();
  page.onShow();
  press(page, 'nav-pets-again');
  pets.onShow();
  // React schedules the onShow update asynchronously; a single timer is not a commit barrier.
  await waitForText(pets, 'pets-text', 'pets:again');
  assert.equal(textOf(pets, 'pets-state'), 'ready:1', 'updating params does not remount the tab');

  pets.onHide();
  page.onShow();
  press(page, 'nav-pets');
  pets.onShow();
  await waitForText(pets, 'pets-text', 'pets:home');
  assert.equal(textOf(pets, 'pets-state'), 'ready:1', 'repeated switches retain tab state');
});

test('hidden native tabBar keeps the React tab bar and switches with switchTab', async (t) => {
  const { cwd, configFile } = await fixture(t);
  await writeFile(configFile, `export default { window: { backgroundColor: '#f3f6fa' }, router: { appDir: './app', tabBar: { hidden: true, list: [
    { route: '/', text: 'Home' },
    { route: '/pets', text: 'Pets' },
  ] } } };`);
  await run(process.execPath, [cli, configFile]);
  const output = join(cwd, 'dist-weapp');
  const appJson = JSON.parse(await readFile(join(output, 'app.json'), 'utf8'));
  assert.equal(appJson.window.backgroundColor, '#f3f6fa');
  assert.match(await readFile(join(output, 'app.wxss'), 'utf8'), /background-color: #f3f6fa/);
  assert.equal(appJson.tabBar.list.length, 2);
  assert.equal(appJson.tabBar.list[1].pagePath, 'pages/pets/index');
  assert.match(await readFile(join(output, 'app.js'), 'utf8'), /wx\.hideTabBar/);
  const calls = [];
  const wx4 = makeWx(calls);
  const loadPage4 = loadProject(output, wx4, [{}]);
  const page = loadPage4('pages/index/index');
  assert.ok(getNode(page, 'tabbar'), 'hidden native bar keeps the in-react tab bar');
  press(page, 'tab-pets');
  assert.deepEqual(calls.find(([name]) => name === 'switchTab'), ['switchTab', '/pages/pets/index']);
  press(page, 'nav-pets');
  assert.equal(calls.filter(([name]) => name === 'switchTab').length, 2);
  assert.equal(calls.some(([name]) => name === 'reLaunch'), false);

  await writeFile(configFile, `export default { router: { appDir: './app', tabBar: { hidden: 'yes', list: [
    { route: '/', text: 'Home' },
  ] } } };`);
  await assert.rejects(run(process.execPath, [cli, configFile]), (error) => {
    assert.match(error.stderr, /router\.tabBar\.hidden must be a boolean/);
    return true;
  });
  await writeFile(configFile, `export default { window: { backgroundColor: 'red;' }, router: { appDir: './app' } };`);
  await assert.rejects(run(process.execPath, [cli, configFile]), (error) => {
    assert.match(error.stderr, /window\.backgroundColor must be a #rrggbb color/);
    return true;
  });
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
  const { cwd, configFile } = await fixture(t, {
    'app/docs/[...rest].tsx': `
import { Text } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
export default function Docs() { return <Text testID="rest-params">{JSON.stringify(useLocalSearchParams())}</Text>; }`,
  });
  await writeFile(configFile, `export default { router: { appDir: './app' }, web: true };`);
  await run(process.execPath, [cli, configFile]);
  const webDir = join(cwd, 'dist-web');
  const html = await readFile(join(webDir, 'index.html'), 'utf8');
  const { JSDOM } = await import('jsdom');
  const dom = new JSDOM(html.replace('<script src="app.js"></script>', ''), { url: 'https://example.com/', runScripts: 'outside-only' });
  t.after(() => dom.window.close());
  dom.window.eval(await readFile(join(webDir, 'app.js'), 'utf8'));
  const text = () => dom.window.document.getElementById('root').textContent;
  await tick();
  assert.match(text(), /home/);
  assert.match(text(), /HomeTitle/);
  dom.window.document.querySelector('[data-testid="push-special"]').click();
  await tick();
  await tick();
  assert.deepEqual(JSON.parse(dom.window.document.querySelector('[data-testid="params"]').textContent), { id: 'a/b?x#%2F中文' });
  dom.window.location.hash = '#/pages/index/index';
  dom.window.dispatchEvent(new dom.window.Event('hashchange'));
  await tick();
  dom.window.document.querySelector('[data-testid="push-rest"]').click();
  await tick();
  await tick();
  assert.deepEqual(JSON.parse(dom.window.document.querySelector('[data-testid="rest-params"]').textContent), { rest: ['a/b', '中文', '%2F'] });
  dom.window.location.hash = '#/pages/pet/_id_?id=abc&x=1';
  dom.window.dispatchEvent(new dom.window.Event('hashchange'));
  await tick();
  await tick();
  assert.match(text(), /"id":"abc"/);
});
