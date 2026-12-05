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

const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url));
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

async function fixture(t?, extraFiles = {}, configExtra = ''): Promise<any> {
  const cwd = await mkdtemp(join(tmpdir(), 'react-native-weapp-router-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  for (const [name, source] of Object.entries<any>({ ...files, ...extraFiles })) {
    await mkdir(dirname(join(cwd, name)), { recursive: true });
    await writeFile(join(cwd, name), source);
  }
  const configFile = join(cwd, 'weapp.config.mjs');
  await writeFile(configFile, `export default { router: { appDir: './app' }${configExtra} };`);
  return { cwd, configFile };
}

function makeWx(calls?): any {
  const record = (name) => (args) => {
    calls.push([name, args?.url ?? args]);
    args?.success?.();
  };
  return {
    resizeListeners: new Set<any>(),
    navigateTo: record('navigateTo'),
    redirectTo: record('redirectTo'),
    switchTab: record('switchTab'),
    reLaunch: record('reLaunch'),
    navigateBack: record('navigateBack'),
    setNavigationBarTitle: (args) => calls.push(['setNavigationBarTitle', args?.title]),
    getWindowInfo: () => ({
      windowWidth: 400,
      windowHeight: 800,
      safeArea: { top: 0, left: 0, right: 400, bottom: 800 },
      statusBarHeight: 0,
    }),
    onWindowResize(callback) {
      this.resizeListeners.add(callback);
    },
    offWindowResize(callback) {
      this.resizeListeners.delete(callback);
    },
  };
}

function loadProject(output?, wxMock?, pages?, scheduleTimeout = setTimeout): any {
  const modules = new Map<any, any>();
  const pageDefinitions = new Map<any, any>();
  let componentDefinition;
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
        Page: (pageDef) => {
          pageDefinitions.set(path, pageDef);
        },
        Component: (component) => {
          componentDefinition = component;
        },
        console,
        wx: wxMock,
        getCurrentPages: () => pages,
        setTimeout: scheduleTimeout,
        clearTimeout,
        queueMicrotask,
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
  return (route, query = {}) => {
    load(join(output, 'components/rn-segment/index.js'));
    load(join(output, `${route}.js`));
    const instances = new Map<any, any>();
    let syncing = false;
    let syncAgain = false;
    let page;
    function selectorQuery(): any {
      return {
        select() {
          return this;
        },
        boundingClientRect() {
          return this;
        },
        exec(callback) {
          queueMicrotask(() => callback([]));
        },
      };
    }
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
    function createInstance(id?): any {
      const instance = {
        properties: { segment: id },
        data: { tree: [] },
        createSelectorQuery: selectorQuery,
        setData(change, callback): any {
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
    }
    page = {
      ...pageDefinitions.get(join(output, `${route}.js`)),
      route,
      options: query,
      data: { tree: [] },
      createSelectorQuery: selectorQuery,
      setData(change, callback): any {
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

function nodes(tree?, instances?): any {
  const walk = (items, entered = new Set<any>()) =>
    items.flatMap((node) => {
      const instance = node.segment ? instances?.get(node.id) : undefined;
      const nested = instance && !entered.has(node.id) ? walk(instance.data.tree, new Set([...entered, node.id])) : [];
      return [node, ...walk(node.children ?? [], entered), ...nested];
    });
  return walk(tree ?? []);
}

function getNode(page?, testID?): any {
  return nodes(page.data.tree, page.weappInstances).find((entry) => entry.testID === testID);
}

function textOf(page?, testID?): any {
  const node = getNode(page, testID);
  if (!node) return undefined;
  return nodes([node], page.weappInstances)
    .map((entry) => entry.text ?? '')
    .join('');
}

function press(page?, testID?): any {
  const node = getNode(page, testID);
  assert.ok(node, `Missing control ${testID}`);
  return page.onWeappEvent({
    type: 'tap',
    currentTarget: { dataset: { nodeId: String(node.id) } },
    detail: {},
    timeStamp: 1,
  });
}

const tick = () => new Promise<void>((resolve) => setTimeout(() => resolve(), 0));

async function waitForText(page?, testID?, expected?): Promise<any> {
  const deadline = Date.now() + 2000;
  while (textOf(page, testID) !== expected && Date.now() < deadline) await tick();
  assert.equal(textOf(page, testID), expected, `Timed out waiting for ${testID}`);
}

// WeChat passes the encoded query values to onLoad.
function pageOptions(url?): any {
  const query = url.split('?')[1] ?? '';
  return Object.fromEntries(
    query
      .split('&')
      .filter(Boolean)
      .map((pair) => {
        const index = pair.indexOf('=');
        return [decodeURIComponent(pair.slice(0, index)), pair.slice(index + 1)];
      }),
  );
}

test('router build renders tabs layout with custom tab bar and navigates tabs', async (t) => {
  const { cwd, configFile } = await fixture(t);
  await run(process.execPath, [cli, configFile]);
  const output = join(cwd, 'dist-weapp');
  const appJson = JSON.parse(await readFile(join(output, 'app.json'), 'utf8'));
  assert.equal(appJson.pages[0], 'pages/index/index', 'initial route first');
  assert.ok(appJson.pages.includes('pages/pet/_id_'));
  assert.ok(appJson.pages.includes('pages/_not-found/index'));
  const calls: any[] = [];
  const loadPage = loadProject(output, makeWx(calls), [{}]);
  const page = loadPage('pages/index/index');
  assert.equal(textOf(page, 'home-text'), 'home');
  assert.equal(textOf(page, 'tab-state'), '0:index,pets');
  assert.equal(textOf(page, 'tab-titles'), 'HomeTitle/PetsTitle');
  press(page, 'tab-pets');
  assert.deepEqual(
    calls.find(([name]) => name === 'reLaunch'),
    ['reLaunch', '/pages/pets/index'],
  );
});

test('router.push builds wx.navigateTo urls and detail exposes params pathname focus', async (t) => {
  const { cwd, configFile } = await fixture(t);
  await run(process.execPath, [cli, configFile]);
  const output = join(cwd, 'dist-weapp');
  const calls: any[] = [];
  const wx = makeWx(calls);
  const stack = [{}];
  const loadPage = loadProject(output, wx, stack);
  const home = loadPage('pages/index/index');
  press(home, 'push-detail');
  await tick();
  assert.deepEqual(
    calls.find(([name]) => name === 'navigateTo'),
    ['navigateTo', '/pages/pet/_id_?id=abc&x=1'],
  );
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
  assert.deepEqual(
    calls.filter(([name]) => name === 'navigateTo').pop(),
    ['navigateTo', '/pages/pet/photos'],
    'current route is restored after show',
  );
  stack[0] = detail;
  press(detail, 'navigate-other');
  await tick();
  assert.deepEqual(
    calls.filter(([name]) => name === 'redirectTo').pop(),
    ['redirectTo', '/pages/pet/_id_?id=def'],
    'same page pattern with new params replaces the page',
  );
  const titles = calls.filter(([name]) => name === 'setNavigationBarTitle').map(([, title]) => title);
  assert.ok(titles.includes('InScreenTitle'), 'in-screen Stack.Screen applies title');
  assert.ok(titles.includes('PetDetailTitle'), 'layout Stack.Screen applies title by name');
});

test('first effects and instance-bound navigation follow page lifecycle and nested routes', async (t) => {
  const { cwd, configFile } = await fixture(t, {
    'app/pet/_layout.tsx': `
import { useEffect } from 'react';
import { Slot, router, useLocalSearchParams } from 'expo-router';
export default function PetLayout() {
  const params = useLocalSearchParams();
  useEffect(() => { if (params.id === 'abc') router.setParams({ nested: 'ok' }); }, []);
  return <Slot />;
}`,
    'app/pet/[id].tsx': `
import { useEffect, useLayoutEffect } from 'react';
import { Text, Pressable } from 'react-native';
import { Redirect, router, useNavigation, useLocalSearchParams, usePathname } from 'expo-router';
export default function Detail() {
  const params = useLocalSearchParams();
  const nav = useNavigation();
  useLayoutEffect(() => { if (params.id === 'abc') router.setParams({ layout: 'ok' }); }, []);
  useEffect(() => {
    if (params.id === 'abc') {
      router.setParams({ first: 'ok' });
      nav.setParams({ local: 'ok' });
      wx.deferred = () => nav.setParams({ id: 'changed', bg: 'ok' });
    }
  }, []);
  if (params.id === 'redirect') return <Redirect href="photos" />;
  return <>
    <Text testID="params">{JSON.stringify(params)}</Text>
    <Text testID="pathname">{usePathname()}</Text>
    <Text testID="nested">{params.nested ?? 'waiting'}</Text>
    <Pressable testID="relative" onPress={() => router.push('photos')}><Text>relative</Text></Pressable>
  </>;
}`,
    'app/pet/photos.tsx': `
import { Text, Pressable } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
export default function Photos() {
  const params = useLocalSearchParams();
  return <>
    <Text testID="photos-params">{JSON.stringify(params)}</Text>
    <Pressable testID="foreground" onPress={() => router.setParams({ foreground: 'yes' })}><Text>set</Text></Pressable>
    <Pressable testID="find-background" onPress={() => router.navigate('/pet/changed?ref=a%2Fb&layout=ok&first=ok&local=ok&nested=ok&bg=ok')}><Text>find</Text></Pressable>
    <Pressable testID="relative-create" onPress={() => router.push('create')}><Text>create</Text></Pressable>
  </>;
}`,
  });
  await run(process.execPath, [cli, configFile]);
  const calls: any[] = [];
  const wx = makeWx(calls);
  const stack: any[] = [];
  const loadPage = loadProject(join(cwd, 'dist-weapp'), wx, stack);
  const redirect = loadPage('pages/pet/_id_', { id: 'redirect' });
  stack.push(redirect);
  await tick();
  assert.deepEqual(
    calls.filter(([name]) => name === 'redirectTo').pop(),
    ['redirectTo', '/pages/pet/photos'],
    'the initial Redirect resolves against its own nested page',
  );
  redirect.onUnload();
  stack.pop();

  const detail = loadPage('pages/pet/_id_', { id: 'abc', ref: 'a%2Fb' });
  stack.push(detail);
  await waitForText(detail, 'nested', 'ok');
  assert.deepEqual(JSON.parse(textOf(detail, 'params')), {
    id: 'abc',
    ref: 'a/b',
    layout: 'ok',
    first: 'ok',
    local: 'ok',
    nested: 'ok',
  });
  detail.onHide();
  const photos = loadPage('pages/pet/photos', { source: 'foreground' });
  stack.push(photos);
  await tick();
  wx.deferred();
  await waitForText(detail, 'pathname', '/pet/changed');
  assert.deepEqual(
    JSON.parse(textOf(photos, 'photos-params')),
    { source: 'foreground' },
    'a hidden page callback must not update the foreground page',
  );
  press(photos, 'foreground');
  await waitForText(photos, 'photos-params', '{"source":"foreground","foreground":"yes"}');
  press(photos, 'find-background');
  assert.equal(
    calls.filter(([name]) => name === 'navigateBack').pop()[1].delta,
    1,
    'the hidden instance retains its updated target',
  );
  press(photos, 'relative-create');
  assert.deepEqual(
    calls.filter(([name]) => name === 'navigateTo').pop(),
    ['navigateTo', '/pages/pet/create'],
    'a background commit does not become current',
  );
  photos.onUnload();
  stack.pop();
  detail.onShow();
  press(detail, 'relative');
  assert.deepEqual(calls.filter(([name]) => name === 'navigateTo').pop(), ['navigateTo', '/pages/pet/photos']);
  while (stack.length < 10) stack.unshift({});
  press(detail, 'relative');
  assert.deepEqual(
    calls.filter(([name]) => name === 'redirectTo').pop(),
    ['redirectTo', '/pages/pet/photos'],
    'push still respects the 10-page limit',
  );
  detail.onUnload();
  stack.length = 0;
  const replacement = loadPage('pages/pet/photos', { source: 'replacement' });
  stack.push(replacement);
  wx.deferred();
  await tick();
  assert.deepEqual(
    JSON.parse(textOf(replacement, 'photos-params')),
    { source: 'replacement' },
    'a callback from an unloaded instance cannot update its replacement',
  );
  press(replacement, 'foreground');
  await waitForText(replacement, 'photos-params', '{"source":"replacement","foreground":"yes"}');
  replacement.onUnload();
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
  const calls: any[] = [];
  const stack: any[] = [];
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
  assert.deepEqual(calls.filter(([name]) => name === 'navigateTo').pop(), [
    'navigateTo',
    '/pages/docs/_rest_?rest=a%2Fb/%E9%97%AE%3F%23/sibling',
  ]);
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
export default function Detail(): any { return <><Text testID="params">{JSON.stringify(useLocalSearchParams())}</Text>${controls}</>; }`,
    'app/pet/photos.tsx': `
import { Text, Pressable } from 'react-native';
import { router } from 'expo-router';
export default function Photos(): any { return <>${controls}</>; }`,
  });
  await run(process.execPath, [cli, configFile]);
  const calls: any[] = [];
  const stack: any[] = [];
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
  assert.deepEqual(
    calls.pop(),
    ['navigateTo', '/pages/pet/_id_?id=missing'],
    'a different lower instance is not reused',
  );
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
  const calls: any[] = [];
  const wx = makeWx(calls);
  const loadPage2 = loadProject(output, wx, [{}, {}]);
  const onboarding = loadPage2('pages/onboarding/index');
  await tick();
  assert.deepEqual(
    calls.find(([name]) => name === 'redirectTo'),
    ['redirectTo', '/pages/pet/create'],
  );

  const home = loadPage2('pages/index/index');
  press(home, 'go-back');
  await tick();
  assert.equal(calls.find(([name]) => name === 'navigateBack')?.[1]?.delta, 1);
  assert.equal(textOf(home, 'go-back'), 'true');

  press(home, 'push-nope');
  await tick();
  assert.deepEqual(calls.filter(([name]) => name === 'navigateTo').pop(), [
    'navigateTo',
    '/pages/_not-found/index?__path=%2Fnope',
  ]);
  const nf = loadPage2('pages/_not-found/index', { __path: '/nope' });
  assert.equal(textOf(nf, 'not-found'), 'nf:/nope');
});

test('native tabBar config resolves pages copies icons and uses switchTab with pending params', async (t) => {
  const { cwd, configFile } = await fixture(
    t,
    {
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
    },
    `,
    router: undefined,`,
  );
  // rewrite config with tabBar
  await writeFile(
    configFile,
    `export default { router: { appDir: './app', tabBar: { color: '#888888', selectedColor: '#000000', list: [
    { route: '/', text: 'Home', iconPath: './icon-home.png' },
    { route: '/pets', text: 'Pets', iconPath: './icon-pets.png' },
  ] } } };`,
  );
  await run(process.execPath, [cli, configFile]);
  const output = join(cwd, 'dist-weapp');
  const appJson = JSON.parse(await readFile(join(output, 'app.json'), 'utf8'));
  assert.equal(appJson.tabBar.list.length, 2);
  assert.equal(appJson.tabBar.list[0].pagePath, 'pages/index/index');
  assert.match(appJson.tabBar.list[0].iconPath, /^assets\/tabbar\//);
  assert.equal(appJson.tabBar.list[1].pagePath, 'pages/pets/index');
  assert.equal(await readFile(join(output, appJson.tabBar.list[0].iconPath), 'utf8'), 'home-icon');
  assert.equal(appJson.tabBar.color, '#888888');
  const calls: any[] = [];
  const wx4 = makeWx(calls);
  // The React scheduler may run later than a zero-delay test timer.
  const scheduleTimeout = (callback, delay, ...args) => setTimeout(callback, Math.max(delay ?? 0, 25), ...args);
  const loadPage4 = loadProject(output, wx4, [{}], scheduleTimeout as typeof setTimeout);
  const page = loadPage4('pages/index/index');
  assert.ok(!getNode(page, 'tabbar'), 'native tab bar suppresses the in-react bar');
  press(page, 'nav-pets');
  assert.deepEqual(
    calls.find(([name]) => name === 'switchTab'),
    ['switchTab', '/pages/pets/index'],
  );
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

test('restoring a tab commits params before layout and focus callbacks navigate', async (t) => {
  const { cwd, configFile } = await fixture(t, {
    'app/(tabs)/index.tsx': `
import { Text, Pressable } from 'react-native';
import { router } from 'expo-router';
export default function Home() { return <>
  {['old', 'new', 'third'].map((group) => <Pressable key={group} testID={group} onPress={() => router.push('/tabs/' + group + '/start')}><Text>{group}</Text></Pressable>)}
</>; }`,
    'app/tabs/[group]/_layout.tsx': `
import { useCallback, useLayoutEffect } from 'react';
import { Slot, router, useFocusEffect, useLocalSearchParams } from 'expo-router';
export default function Layout() {
  const { group } = useLocalSearchParams();
  useLayoutEffect(() => { wx.focusEvents.push('layout:' + group); }, [group]);
  useFocusEffect(useCallback(() => {
    wx.focusEvents.push('focus:' + group);
    if (group !== 'old') router.push('photos');
    return () => wx.focusEvents.push('blur:' + group);
  }, [group]));
  useFocusEffect(useCallback(() => { wx.noCleanup.push(group); }, [group]));
  return <Slot />;
}`,
    'app/tabs/[group]/[id].tsx': `
import { Text } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
export default function Screen() { return <Text testID="group">{useLocalSearchParams().group}</Text>; }`,
    'app/tabs/[group]/photos.tsx': 'export default function Photos() { return null; }',
  });
  await writeFile(
    configFile,
    `export default { router: { appDir: './app', tabBar: { list: [
    { route: '/', text: 'Home' }, { route: '/tabs/[group]/[id]', text: 'Detail' },
  ] } } };`,
  );
  await run(process.execPath, [cli, configFile]);
  const calls: any[] = [];
  const wx = makeWx(calls);
  wx.focusEvents = [];
  wx.noCleanup = [];
  const loadPage = loadProject(join(cwd, 'dist-weapp'), wx, []);
  const home = loadPage('pages/index/index');
  press(home, 'old');
  home.onHide();
  const tab = loadPage('pages/tabs/_group_/_id_');
  await waitForText(tab, 'group', 'old');
  const waitForFocus = async (value, count) => {
    const deadline = Date.now() + 2000;
    while (wx.focusEvents.filter((event) => event === `focus:${value}`).length < count && Date.now() < deadline)
      await tick();
    assert.equal(wx.focusEvents.filter((event) => event === `focus:${value}`).length, count);
  };
  await waitForFocus('old', 1);
  tab.onHide();
  home.onShow();
  press(home, 'new');
  home.onHide();
  tab.onShow();
  await waitForFocus('new', 1);
  await waitForText(tab, 'group', 'new');
  assert.deepEqual(wx.focusEvents, ['layout:old', 'focus:old', 'blur:old', 'layout:new', 'focus:new']);
  assert.deepEqual(
    calls.filter(([name]) => name === 'navigateTo'),
    [['navigateTo', '/pages/tabs/_group_/photos?group=new']],
  );

  tab.onHide();
  home.onShow();
  home.onHide();
  tab.onShow();
  await waitForFocus('new', 2);
  tab.onHide();
  home.onShow();
  press(home, 'third');
  home.onHide();
  tab.onShow();
  tab.onHide();
  tab.onShow(); // A second show must not release the still-uncommitted update.
  await waitForFocus('third', 1);
  await waitForText(tab, 'group', 'third');
  assert.equal(wx.focusEvents.filter((event) => event === 'layout:third').length, 1);
  assert.equal(wx.focusEvents.filter((event) => event === 'focus:new').length, 2);
  assert.deepEqual(wx.noCleanup, ['old', 'new', 'new', 'third']);

  tab.onHide();
  home.onShow();
  press(home, 'new');
  home.onHide();
  tab.onShow();
  tab.onHide();
  home.onShow();
  const deadline = Date.now() + 2000;
  while (!tab.weappPendingFocus?.ready && Date.now() < deadline) await tick();
  assert.equal(tab.weappPendingFocus?.ready, true, 'the update can commit while the page is hidden');
  assert.equal(wx.focusEvents.filter((event) => event === 'focus:new').length, 2);
  home.onHide();
  tab.onShow();
  await waitForFocus('new', 3);
  assert.deepEqual(wx.noCleanup, ['old', 'new', 'new', 'third', 'new']);
  assert.deepEqual(
    calls.filter(([name]) => name === 'navigateTo'),
    [
      ['navigateTo', '/pages/tabs/_group_/photos?group=new'],
      ['navigateTo', '/pages/tabs/_group_/photos?group=new'],
      ['navigateTo', '/pages/tabs/_group_/photos?group=third'],
      ['navigateTo', '/pages/tabs/_group_/photos?group=new'],
    ],
  );
  tab.onUnload();
  home.onUnload();
});

test('tab switch failures preserve request identity in the covered lifecycle order', async (t) => {
  const { cwd, configFile } = await fixture(t, {
    'app/(tabs)/index.tsx': `
import { Text, Pressable } from 'react-native';
import { router } from 'expo-router';
export default function Home() { return <>
  <Pressable testID="home" onPress={() => router.push('/pets?from=home')}><Text>home</Text></Pressable>
  <Pressable testID="again" onPress={() => router.push('/pets?from=again')}><Text>again</Text></Pressable>
  <Pressable testID="reset" onPress={() => router.navigateToTabOrReset({ page: 'pages/pets/index', params: { from: 'reset' } })}><Text>reset</Text></Pressable>
</>; }`,
    'app/(tabs)/pets.tsx': `
import { Text } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
export default function Pets() {
  const params = useLocalSearchParams();
  return <><Text testID="pets-text">pets:{params.from ?? 'none'}</Text><Text testID="pets-params">{JSON.stringify(params)}</Text></>;
}`,
  });
  await writeFile(
    configFile,
    `export default { router: { appDir: './app', tabBar: { list: [
    { route: '/', text: 'Home' }, { route: '/pets', text: 'Pets' },
  ] } } };`,
  );
  await run(process.execPath, [cli, configFile]);
  const wx = makeWx([]);
  const requests: any[] = [];
  wx.switchTab = (args) => requests.push(args);
  const stack: any[] = [];
  const loadPage = loadProject(join(cwd, 'dist-weapp'), wx, stack);
  const home = loadPage('pages/index/index');
  stack.push(home);
  while (stack.length < 10) stack.unshift({});
  press(home, 'home');
  assert.equal(requests[0].url, '/pages/pets/index', 'tab switches still use switchTab at the 10-page limit');
  stack.splice(0, 9);
  requests[0].fail();
  home.onHide();
  const pets = loadPage('pages/pets/index');
  stack.push(pets);
  assert.equal(textOf(pets, 'pets-text'), 'pets:none', 'a failed first switch leaves no params for a later load');

  pets.onHide();
  home.onShow();
  press(home, 'home');
  press(home, 'again');
  requests[1].fail();
  home.onHide();
  pets.onShow(); // The newer switch succeeds and delivers its pending params.
  requests[2].success?.();
  await waitForText(pets, 'pets-text', 'pets:again');

  pets.onHide();
  home.onShow();
  press(home, 'home');
  press(home, 'reset');
  requests[3].fail();
  home.onHide();
  pets.onShow();
  requests[4].success?.();
  await waitForText(pets, 'pets-text', 'pets:reset');

  pets.onHide();
  home.onShow();
  press(home, 'again');
  requests[5].fail();
  home.onHide();
  pets.onShow();
  await tick();
  assert.equal(
    textOf(pets, 'pets-text'),
    'pets:reset',
    'a failure after a successful switch does not leak on a later show',
  );

  pets.onHide();
  pets.onUnload();
  stack.pop();
  home.onShow();
  press(home, 'home');
  home.onHide();
  const freshPets = loadPage('pages/pets/index', { source: 'a%2Fb' });
  stack.push(freshPets);
  requests[6].success?.();
  assert.deepEqual(
    JSON.parse(textOf(freshPets, 'pets-params')),
    { source: 'a/b' },
    'an explicit initial query remains authoritative on load',
  );
  freshPets.onShow();
  await waitForText(freshPets, 'pets-text', 'pets:home');
  assert.deepEqual(JSON.parse(textOf(freshPets, 'pets-params')), { source: 'a/b', from: 'home' });

  freshPets.onHide();
  home.onShow();
  press(home, 'again');
  press(home, 'reset');
  assert.equal(requests.length, 8, 'queued reset waits for in-flight again to settle');
  requests[7].fail();
  assert.equal(requests.length, 9, 'queued reset dispatches once again settles');
  home.onHide();
  freshPets.onShow();
  requests[8].success?.();
  await waitForText(freshPets, 'pets-text', 'pets:reset');
  freshPets.onHide();
  home.onShow();
  press(home, 'home');
  requests[7].fail(); // An extra/stale failure on an already settled switch cannot clear the new switch.
  home.onHide();
  freshPets.onShow();
  requests[9].success?.();
  await waitForText(freshPets, 'pets-text', 'pets:home');
  freshPets.onUnload();
  home.onUnload();
});

test('per-tab serialization prevents overlapping tab switch callbacks from corrupting pending params', async (t) => {
  const { cwd, configFile } = await fixture(t, {
    'app/(tabs)/index.tsx': `
import { Text, Pressable } from 'react-native';
import { router } from 'expo-router';
export default function Home() { return <>
  {['first', 'second', 'third'].map((value) => <Pressable key={value} testID={value} onPress={() => router.push('/pets?from=' + value)}><Text>{value}</Text></Pressable>)}
</>; }`,
    'app/(tabs)/pets.tsx': `
import { Text } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
export default function Pets() { return <Text testID="params">{JSON.stringify(useLocalSearchParams())}</Text>; }`,
  });
  await writeFile(
    configFile,
    `export default { router: { appDir: './app', tabBar: { list: [
    { route: '/', text: 'Home' }, { route: '/pets', text: 'Pets' },
  ] } } };`,
  );
  await run(process.execPath, [cli, configFile]);
  const wx = makeWx([]);
  const requests: any[] = [];
  wx.switchTab = (args) => requests.push(args);
  const loadPage = loadProject(join(cwd, 'dist-weapp'), wx, []);
  const home = loadPage('pages/index/index');

  // Serialized per target tab: second waits until first settles, so first's
  // success and second's later failure never race or drop params.
  press(home, 'first');
  press(home, 'second');
  assert.equal(requests.length, 1);
  requests[0].success?.();
  assert.equal(requests.length, 2);
  requests[1].fail();
  home.onHide();
  const pets = loadPage('pages/pets/index', { source: 'a%2Fb' });
  pets.onShow();
  await tick();
  assert.deepEqual(JSON.parse(textOf(pets, 'params')), { source: 'a/b' });

  // When onShow arrives while first is active, first delivers its params cleanly;
  // second is queued and fails safely without clobbering first.
  pets.onHide();
  home.onShow();
  press(home, 'first');
  press(home, 'second');
  home.onHide();
  pets.onShow();
  requests[2].success?.();
  requests[3].fail();
  await waitForText(pets, 'params', '{"source":"a/b","from":"first"}');

  // Multiple queued switches to the same tab coalesce to the latest target params.
  pets.onHide();
  home.onShow();
  press(home, 'first');
  press(home, 'second');
  press(home, 'third');
  assert.equal(requests.length, 5);
  requests[4].fail();
  assert.equal(requests.length, 6, 'second was superseded by third in the per-tab queue');
  home.onHide();
  pets.onShow();
  requests[5].success?.();
  await waitForText(pets, 'params', '{"source":"a/b","from":"third"}');
  pets.onHide();
  pets.onUnload();

  // When onLoad precedes completion of the first request, first's params are already mounted;
  // second is dispatched only after first settles and fails independently.
  home.onShow();
  press(home, 'first');
  press(home, 'second');
  home.onHide();
  const freshPets = loadPage('pages/pets/index');
  assert.deepEqual(JSON.parse(textOf(freshPets, 'params')), { from: 'first' });
  requests[6].success?.();
  requests[7].fail();
  await tick();
  assert.deepEqual(JSON.parse(textOf(freshPets, 'params')), { from: 'first' });
  freshPets.onUnload();
  home.onUnload();
});

test('hidden native tabBar keeps the React tab bar and switches with switchTab', async (t) => {
  const { cwd, configFile } = await fixture(t);
  await writeFile(
    configFile,
    `export default { window: { backgroundColor: '#f3f6fa' }, router: { appDir: './app', tabBar: { hidden: true, list: [
    { route: '/', text: 'Home' },
    { route: '/pets', text: 'Pets' },
  ] } } };`,
  );
  await run(process.execPath, [cli, configFile]);
  const output = join(cwd, 'dist-weapp');
  const appJson = JSON.parse(await readFile(join(output, 'app.json'), 'utf8'));
  assert.equal(appJson.window.backgroundColor, '#f3f6fa');
  assert.match(await readFile(join(output, 'app.wxss'), 'utf8'), /background-color: #f3f6fa/);
  assert.equal(appJson.tabBar.list.length, 2);
  assert.equal(appJson.tabBar.list[1].pagePath, 'pages/pets/index');
  assert.match(await readFile(join(output, 'app.js'), 'utf8'), /wx\.hideTabBar/);
  const calls: any[] = [];
  const wx4 = makeWx(calls);
  const loadPage4 = loadProject(output, wx4, [{}]);
  const page = loadPage4('pages/index/index');
  assert.ok(getNode(page, 'tabbar'), 'hidden native bar keeps the in-react tab bar');
  press(page, 'tab-pets');
  assert.deepEqual(
    calls.find(([name]) => name === 'switchTab'),
    ['switchTab', '/pages/pets/index'],
  );
  press(page, 'nav-pets');
  assert.equal(calls.filter(([name]) => name === 'switchTab').length, 2);
  assert.equal(
    calls.some(([name]) => name === 'reLaunch'),
    false,
  );

  await writeFile(
    configFile,
    `export default { router: { appDir: './app', tabBar: { hidden: 'yes', list: [
    { route: '/', text: 'Home' },
  ] } } };`,
  );
  await assert.rejects(run(process.execPath, [cli, configFile]), (error: any) => {
    assert.match(error.stderr, /router\.tabBar\.hidden must be a boolean/);
    return true;
  });
  await writeFile(configFile, `export default { window: { backgroundColor: 'red;' }, router: { appDir: './app' } };`);
  await assert.rejects(run(process.execPath, [cli, configFile]), (error: any) => {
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
  assert.deepEqual(
    new Set(appJson.pages),
    new Set([
      'pages/index/index',
      'pages/pets/index',
      'pages/pet/_id_',
      'pages/pet/photos',
      'pages/pet/create',
      'pages/onboarding/index',
      'pages/_not-found/index',
    ]),
  );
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
  await assert.rejects(
    () => run(process.execPath, [cli, configFile]),
    (error: any) => {
      assert.match(error.stderr, /same WeChat page pages\/index\/index/);
      assert.ok(error.stderr.includes(join(cwd, 'app', 'index.weapp.tsx')));
      assert.ok(error.stderr.includes(join(cwd, 'app', '(tabs)', 'index.weapp.js')));
      return true;
    },
  );
});

test('web route commits provide initial effects and relative redirects with their page context', async (t) => {
  const { cwd, configFile } = await fixture(t, {
    'app/pet/[id].tsx': `
import { useEffect } from 'react';
import { Text, Pressable } from 'react-native';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
export default function Detail() {
  const params = useLocalSearchParams();
  useEffect(() => { if (params.id === 'abc') router.setParams({ first: 'ok' }); }, []);
  if (params.id === 'redirect') return <Redirect href="photos" />;
  return <><Text testID="params">{JSON.stringify(params)}</Text>
    <Pressable testID="relative" onPress={() => router.push('photos')}><Text>photos</Text></Pressable></>;
}`,
  });
  await writeFile(configFile, `export default { router: { appDir: './app' }, web: true };`);
  await run(process.execPath, [cli, configFile]);
  const webDir = join(cwd, 'dist-web');
  const html = (await readFile(join(webDir, 'index.html'), 'utf8')).replace('<script src="app.js"></script>', '');
  const script = await readFile(join(webDir, 'app.js'), 'utf8');
  const { JSDOM }: any = await import('jsdom');
  const open = (hash) => {
    const dom = new JSDOM(html, { url: `https://example.com/${hash}`, runScripts: 'outside-only' });
    t.after(() => dom.window.close());
    dom.window.eval(script);
    return dom;
  };
  const waitFor = async (condition) => {
    const deadline = Date.now() + 2000;
    while (!condition() && Date.now() < deadline) await tick();
    assert.ok(condition(), 'timed out waiting for the web route');
  };
  const detail = open('#/pages/pet/_id_?id=abc&ref=1');
  await waitFor(() =>
    detail.window.document.querySelector('[data-testid="params"]')?.textContent.includes('"first":"ok"'),
  );
  assert.deepEqual(JSON.parse(detail.window.document.querySelector('[data-testid="params"]').textContent), {
    id: 'abc',
    ref: '1',
    first: 'ok',
  });
  detail.window.document.querySelector('[data-testid="relative"]').click();
  await waitFor(() => detail.window.location.hash === '#/pages/pet/photos');

  const redirect = open('#/pages/pet/_id_?id=redirect');
  await waitFor(() => redirect.window.location.hash === '#/pages/pet/photos');
  await waitFor(() => redirect.window.document.querySelector('[data-testid="photos-text"]'));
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
  const { JSDOM }: any = await import('jsdom');
  const dom = new JSDOM(html.replace('<script src="app.js"></script>', ''), {
    url: 'https://example.com/',
    runScripts: 'outside-only',
  });
  t.after(() => dom.window.close());
  dom.window.eval(await readFile(join(webDir, 'app.js'), 'utf8'));
  const text = () => dom.window.document.getElementById('root').textContent;
  await tick();
  assert.match(text(), /home/);
  assert.match(text(), /HomeTitle/);
  dom.window.document.querySelector('[data-testid="push-special"]').click();
  await tick();
  await tick();
  assert.deepEqual(JSON.parse(dom.window.document.querySelector('[data-testid="params"]').textContent), {
    id: 'a/b?x#%2F中文',
  });
  dom.window.location.hash = '#/pages/index/index';
  dom.window.dispatchEvent(new dom.window.Event('hashchange'));
  await tick();
  dom.window.document.querySelector('[data-testid="push-rest"]').click();
  await tick();
  await tick();
  assert.deepEqual(JSON.parse(dom.window.document.querySelector('[data-testid="rest-params"]').textContent), {
    rest: ['a/b', '中文', '%2F'],
  });
  dom.window.location.hash = '#/pages/pet/_id_?id=abc&x=1';
  dom.window.dispatchEvent(new dom.window.Event('hashchange'));
  await tick();
  await tick();
  assert.match(text(), /"id":"abc"/);
});
