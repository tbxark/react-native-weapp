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
import { JSDOM } from 'jsdom';

const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url));
const run = promisify(execFile);

async function fixture(t?, files?, configSource?): Promise<any> {
  const cwd = await mkdtemp(join(tmpdir(), 'react-native-weapp-shims-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  for (const [name, source] of Object.entries<any>(files)) {
    await mkdir(dirname(join(cwd, name)), { recursive: true });
    await writeFile(join(cwd, name), source);
  }
  const configFile = join(cwd, 'weapp.config.mjs');
  await writeFile(configFile, configSource);
  return { cwd, configFile };
}

function executePage(output?, route?, wx = {}, app?): any {
  const modules = new Map<any, any>();
  let definition;
  let page;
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
        getApp: () => app,
        getCurrentPages: () => (page ? [page] : []),
        console,
        wx,
        setTimeout,
        clearTimeout,
        queueMicrotask,
      },
      { filename: path },
    );
    return module.exports;
  }
  load(join(output, `${route}.js`));
  page = {
    ...definition,
    data: { tree: [] },
    setData(change, callback): any {
      Object.assign(this.data, structuredClone(change));
      callback?.();
    },
  };
  page.onLoad({});
  return page;
}
function allNodes(tree?): any {
  const out: any[] = [];
  const walk = (node) => {
    out.push(node);
    for (const child of node.children ?? []) walk(child);
  };
  for (const node of tree ?? []) walk(node);
  return out;
}

test(
  'compiled sharing, browser, media-library and notification roots preserve capability boundaries',
  { timeout: 15000 },
  async (t) => {
    const appSource = `
    import { useState } from 'react';
    import { View, Text, Button } from 'react-native';
    import * as Sharing from 'expo-sharing';
    import * as WebBrowser from 'expo-web-browser';
    import * as Notifications from 'expo-notifications';
    import * as MediaLibrary from 'expo-media-library';
    import * as Legacy from 'expo-media-library/legacy';
    export default function App() {
      const [result, setResult] = useState('idle');
      const [count, setCount] = useState(0);
      const [, request, get] = MediaLibrary.usePermissions({ writeOnly: true, get: false });
      const perform = async (operation) => {
        setResult('pending');
        try { const value = await operation(); setResult(JSON.stringify(value) ?? 'saved'); }
        catch (error) { setResult(error.code ?? error.message); }
      };
      const actions = {
        available: () => Sharing.isAvailableAsync(),
        sharing: () => Sharing.shareAsync('wxfile://tmp/image.png'),
        browser: () => WebBrowser.openBrowserAsync('https://example.invalid'),
        auth: () => WebBrowser.openAuthSessionAsync('https://example.invalid', 'app://callback'),
        token: () => Notifications.getExpoPushTokenAsync(),
        notifications: () => Notifications.requestPermissionsAsync(),
        schedule: () => Notifications.scheduleNotificationAsync({ content: { title: 'test' }, trigger: null }),
        read: () => MediaLibrary.getPermissionsAsync(),
        get: () => get(), request: () => request(),
        image: () => Legacy.saveToLibraryAsync('wxfile://tmp/image.png'),
        video: () => Legacy.saveToLibraryAsync('http://tmp/video.mp4'),
        asset: () => MediaLibrary.Asset.create('wxfile://tmp/image.png'),
        rootSave: () => MediaLibrary.saveToLibraryAsync('wxfile://tmp/image.png'),
      };
      return <View>
        <Text testID="metadata">{[MediaLibrary.MediaType.IMAGE, Legacy.MediaType.photo, Notifications.AndroidImportance.DEFAULT, WebBrowser.WebBrowserResultType.OPENED].join('|')}</Text>
        <Text testID="result">{result}</Text><Text testID="count">{count}</Text>
        {Object.entries(actions).map(([name, operation]) => <Button key={name} testID={name} title={name} onPress={() => perform(operation)} />)}
        <Button testID="counter" title="counter" onPress={() => setCount(count + 1)} />
      </View>;
    }
  `;
    const { cwd, configFile } = await fixture(
      t,
      {
        'App.tsx': appSource,
        'node_modules/expo-sharing/package.json': '{"name":"expo-sharing","main":"index.js"}',
        'node_modules/expo-sharing/index.js':
          'export const isAvailableAsync = async () => "original"; export const shareAsync = async () => "original-share";',
        'sharing-alias.ts':
          'export const isAvailableAsync = async () => "alias"; export const shareAsync = async () => "alias-share";',
      },
      'export default { pages: { "pages/index/index": "./App.tsx" }, web: true, define: { __RN_WEAPP_WEB__: false } };',
    );
    const built = await run(process.execPath, [cli, configFile]);
    for (const pkg of [
      'expo-sharing',
      'expo-web-browser',
      'expo-media-library',
      'expo-media-library/legacy',
      'expo-notifications',
    ])
      assert.match(built.stdout + built.stderr, new RegExp(pkg));
    const calls: any[] = [];
    let native: any;
    const page = executePage(join(cwd, 'dist-weapp'), 'pages/index/index', {
      getAppBaseInfo: () => ({ SDKVersion: '3.0.0' }),
      getSetting(options) {
        calls.push(['getSetting']);
        options.success({ authSetting: { 'scope.writePhotosAlbum': true } });
      },
      authorize() {
        throw new Error('already authorized');
      },
      saveImageToPhotosAlbum(options) {
        calls.push(['image', options.filePath]);
        native = options;
      },
      saveVideoToPhotosAlbum(options) {
        calls.push(['video', options.filePath]);
        native = options;
      },
    });
    t.after(() => page.onUnload());
    const applyNativePatches = (target: any) => {
      const updates = new Set<() => void>();
      target.revision = 0;
      target.waitFor = (predicate: () => boolean, afterRevision = -1) =>
        new Promise<void>((resolve) => {
          const check = () => {
            if (target.revision > afterRevision && predicate()) {
              updates.delete(check);
              resolve();
            }
          };
          updates.add(check);
          check();
        });
      target.setData = (change: Record<string, any>, callback?: () => void) => {
        for (const [path, value] of Object.entries(change)) {
          const keys = path.match(/[^.[\]]+/g)!;
          const parent = keys.slice(0, -1).reduce((node, key) => node[key], target.data);
          parent[keys[keys.length - 1]] = structuredClone(value);
        }
        callback?.();
        target.revision++;
        for (const update of [...updates]) update();
      };
    };
    applyNativePatches(page);
    const text = (id: string) => allNodes(page.data.tree).find((node) => node.testID === id).children[0].text;
    const click = (id: string) => {
      const node = allNodes(page.data.tree).find((node) => node.testID === id);
      page.onWeappEvent({
        type: 'tap',
        currentTarget: { dataset: { nodeId: node.id } },
        detail: {},
        changedTouches: [],
      });
    };
    const clickAndWait = async (id: string, predicate: () => boolean) => {
      const completed = page.waitFor(predicate, page.revision);
      click(id);
      await completed;
    };
    assert.equal(text('metadata'), 'image|photo|5|opened');
    for (const [id, code] of [
      ['available', 'false'],
      ['sharing', 'ERR_SHARING_UNAVAILABLE'],
      ['browser', 'ERR_WEB_BROWSER_UNAVAILABLE'],
      ['auth', 'ERR_WEB_BROWSER_UNAVAILABLE'],
      ['token', 'ERR_NOTIFICATIONS_UNAVAILABLE'],
      ['notifications', 'ERR_NOTIFICATIONS_UNAVAILABLE'],
      ['schedule', 'ERR_NOTIFICATIONS_UNAVAILABLE'],
      ['read', 'ERR_MEDIA_LIBRARY_UNAVAILABLE'],
      ['asset', 'ERR_MEDIA_LIBRARY_UNAVAILABLE'],
      ['rootSave', 'ERR_MEDIA_LIBRARY_UNAVAILABLE'],
    ]) {
      await clickAndWait(id, () => text('result') === code);
      assert.equal(text('result'), code);
    }
    assert.equal(calls.length, 0);
    await clickAndWait('get', () => text('result').startsWith('{'));
    assert.equal(JSON.parse(text('result')).granted, true);
    assert.equal('accessPrivileges' in JSON.parse(text('result')), false);
    await clickAndWait('request', () => text('result').startsWith('{'));
    assert.equal(JSON.parse(text('result')).status, 'granted');
    await clickAndWait('image', () => text('result') === 'pending');
    assert.equal(text('result'), 'pending');
    native.success();
    await page.waitFor(() => text('result') === 'saved');
    assert.equal(text('result'), 'saved');
    await clickAndWait('video', () => text('result') === 'pending');
    const failure = { errMsg: 'saveVideoToPhotosAlbum:fail permission denied', code: 'NATIVE_DENIED' };
    native.fail(failure);
    await page.waitFor(() => text('result') === 'NATIVE_DENIED');
    assert.equal(text('result'), 'NATIVE_DENIED');
    assert.deepEqual(calls, [
      ['getSetting'],
      ['getSetting'],
      ['image', 'wxfile://tmp/image.png'],
      ['video', 'http://tmp/video.mp4'],
    ]);
    click('counter');
    assert.equal(text('count'), '1');

    const html = await readFile(join(cwd, 'dist-web/index.html'), 'utf8');
    const bundle = await readFile(join(cwd, 'dist-web/app.js'), 'utf8');
    const dom = new JSDOM(html, { runScripts: 'outside-only', pretendToBeVisual: true, url: 'http://localhost/' });
    t.after(() => dom.window.close());
    let webCalls = 0;
    const forbidden = () => {
      webCalls++;
      throw new Error('Web native access');
    };
    dom.window.wx = {
      getSetting: forbidden,
      authorize: forbidden,
      saveImageToPhotosAlbum: forbidden,
      saveVideoToPhotosAlbum: forbidden,
      shareFileMessage: forbidden,
      requestSubscribeMessage: forbidden,
    };
    dom.window.eval(bundle);
    const webResult = () => dom.window.document.querySelector('[data-testid="result"]')?.textContent;
    const webClickAndWait = (id: string, predicate: () => boolean) =>
      new Promise<void>((resolve) => {
        const observer = new dom.window.MutationObserver(() => {
          if (predicate()) {
            observer.disconnect();
            resolve();
          }
        });
        observer.observe(dom.window.document.body, { subtree: true, childList: true, characterData: true });
        dom.window.document
          .querySelector(`[data-testid="${id}"]`)!
          .dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
      });
    for (const [id, code] of [
      ['available', 'false'],
      ['sharing', 'ERR_SHARING_UNAVAILABLE'],
      ['browser', 'ERR_WEB_BROWSER_UNAVAILABLE'],
      ['auth', 'ERR_WEB_BROWSER_UNAVAILABLE'],
      ['token', 'ERR_NOTIFICATIONS_UNAVAILABLE'],
      ['notifications', 'ERR_NOTIFICATIONS_UNAVAILABLE'],
      ['schedule', 'ERR_NOTIFICATIONS_UNAVAILABLE'],
      ['read', 'ERR_MEDIA_LIBRARY_UNAVAILABLE'],
      ['get', 'ERR_MEDIA_LIBRARY_UNAVAILABLE'],
      ['request', 'ERR_MEDIA_LIBRARY_UNAVAILABLE'],
      ['image', 'ERR_MEDIA_LIBRARY_UNAVAILABLE'],
      ['video', 'ERR_MEDIA_LIBRARY_UNAVAILABLE'],
      ['asset', 'ERR_MEDIA_LIBRARY_UNAVAILABLE'],
      ['rootSave', 'ERR_MEDIA_LIBRARY_UNAVAILABLE'],
    ]) {
      await webClickAndWait(id, () => webResult() === code);
      assert.equal(webResult(), code);
    }
    await webClickAndWait(
      'counter',
      () => dom.window.document.querySelector('[data-testid="count"]')?.textContent === '1',
    );
    assert.equal(dom.window.document.querySelector('[data-testid="count"]')?.textContent, '1');
    assert.equal(webCalls, 0);

    for (const [option, expected] of [
      ['shims: { "expo-sharing": false }', '"original"'],
      ['alias: { "expo-sharing": "./sharing-alias.ts" }', '"alias"'],
    ]) {
      await writeFile(configFile, `export default { pages: { "pages/index/index": "./App.tsx" }, ${option} };`);
      await run(process.execPath, [cli, configFile]);
      const alternative = executePage(join(cwd, 'dist-weapp'), 'pages/index/index');
      applyNativePatches(alternative);
      const button = allNodes(alternative.data.tree).find((node) => node.testID === 'available');
      const completed = alternative.waitFor(
        () => allNodes(alternative.data.tree).find((node) => node.testID === 'result').children[0].text === expected,
        alternative.revision,
      );
      alternative.onWeappEvent({
        type: 'tap',
        currentTarget: { dataset: { nodeId: button.id } },
        detail: {},
        changedTouches: [],
      });
      await completed;
      assert.equal(allNodes(alternative.data.tree).find((node) => node.testID === 'result').children[0].text, expected);
      alternative.onUnload();
    }
  },
);

test('generated app lifecycle keeps AppState current before any Page subscribes', async (t) => {
  const { cwd, configFile } = await fixture(
    t,
    {
      'App.tsx': `
      import { AppState, Text } from 'react-native';
      export default function App() { return <Text>{AppState.currentState}</Text>; }
    `,
    },
    'export default { pages: { "pages/index/index": "./App.tsx" } };',
  );
  await run(process.execPath, [cli, configFile]);
  const output = join(cwd, 'dist-weapp');
  let definition;
  runInNewContext(await readFile(join(output, 'app.js'), 'utf8'), {
    App: (app) => {
      definition = app;
    },
  });
  const readSnapshot = () => {
    const page = executePage(output, 'pages/index/index', {}, definition);
    const state = page.data.tree[0].children[0].text;
    page.onUnload();
    return state;
  };
  assert.equal(readSnapshot(), 'active');
  definition.onHide();
  assert.equal(readSnapshot(), 'background');
  definition.onShow();
  assert.equal(readSnapshot(), 'active');
});

test(
  'compiled Expo Linking hooks observe Mini Program entries with intact query values',
  { timeout: 10000 },
  async (t) => {
    const { cwd, configFile } = await fixture(
      t,
      {
        'App.tsx': `
      import { Linking, Text } from 'react-native';
      import { useLinkingURL, parse, parseInitialURLAsync } from 'expo-linking';
      import { useEffect, useState } from 'react';
      export default function App() {
        const url = useLinkingURL();
        const [launch, setLaunch] = useState('');
        useEffect(() => {
          Promise.all([Linking.getInitialURL(), parseInitialURLAsync()]).then(([path, parsed]) =>
            setLaunch(path + ' → ' + parsed.queryParams.label));
        }, []);
        return <Text testID="entry">{JSON.stringify([url, url && parse(url).queryParams, launch])}</Text>;
      }
    `,
      },
      'export default { pages: { "pages/index/index": "./App.tsx" } };',
    );
    await run(process.execPath, [cli, configFile]);
    const launch = {
      path: 'pages/index/index',
      query: { label: 'hello%20world', symbol: '%2B%26%3D', percent: '%2520' },
    };
    let entry: any = launch;
    const listeners = new Set<any>();
    const page = executePage(join(cwd, 'dist-weapp'), 'pages/index/index', {
      getLaunchOptionsSync: () => launch,
      getEnterOptionsSync: () => entry,
      onAppShow: (fn) => listeners.add(fn),
      offAppShow: (fn) => listeners.delete(fn),
    });
    const launchPath = '/pages/index/index?label=hello%20world&symbol=%2B%26%3D&percent=%2520';
    assert.deepEqual(JSON.parse(page.data.tree[0].children[0].text), [
      `weapp://${launchPath}`,
      { label: 'hello world', symbol: '+&=', percent: '%20' },
      '',
    ]);
    const nextPatch = () =>
      new Promise<void>((resolve) => {
        page.setData = (patch, callback) => {
          callback?.();
          resolve(JSON.parse(patch['tree[0].children[0].text']));
        };
      });
    const initialUpdate = await nextPatch();
    assert.equal(initialUpdate[2], `${launchPath} → hello world`);
    assert.equal(listeners.size, 1);
    const updated = nextPatch();
    entry = { path: 'pages/detail/_id_', query: { label: 'warm%3Fentry', malformed: '%zzz' } };
    for (const listener of listeners) listener(entry);
    assert.deepEqual(await updated, [
      'weapp:///pages/detail/_id_?label=warm%3Fentry&malformed=%25zzz',
      { label: 'warm?entry', malformed: '%zzz' },
      `${launchPath} → hello world`,
    ]);
    page.onUnload();
    assert.equal(listeners.size, 0);
  },
);

test('compiled expo-asset hook exposes temporary downloads and failures', { timeout: 10000 }, async (t) => {
  const { cwd, configFile } = await fixture(
    t,
    {
      'App.tsx': `
      import { Text } from 'react-native';
      import { useAssets } from 'expo-asset';
      export default function App() {
        const [assets, error] = useAssets(['/assets/bundled.png', 'https://example.test/a.png']);
        return <Text>{error?.message ?? assets?.map((asset) => asset.localUri).join(',') ?? 'loading'}</Text>;
      }
    `,
    },
    'export default { pages: { "pages/index/index": "./App.tsx" } };',
  );
  await run(process.execPath, [cli, configFile]);
  for (const failure of [false, true]) {
    let receive;
    const request = new Promise<any>((resolve) => {
      receive = resolve;
    });
    const page = executePage(join(cwd, 'dist-weapp'), 'pages/index/index', { downloadFile: receive });
    assert.equal(page.data.tree[0].children[0].text, 'loading');
    const rendered = new Promise<any>((resolve) => {
      page.setData = (patch, callback) => {
        callback?.();
        resolve(patch['tree[0].children[0].text']);
      };
    });
    const transfer = await request;
    assert.equal(transfer.url, 'https://example.test/a.png');
    if (failure) transfer.fail({ errMsg: 'download denied' });
    else transfer.success({ statusCode: 200, tempFilePath: 'wxfile://tmp/a.png' });
    assert.equal(await rendered, failure ? 'download denied' : '/assets/bundled.png,wxfile://tmp/a.png');
    page.onUnload();
  }
});

test(
  'compiled expo-location preserves explicit declarations, real permissions and WGS84 reads',
  { timeout: 20000 },
  async (t) => {
    const { cwd, configFile } = await fixture(
      t,
      {
        'App.tsx': `
      import { Component, useState } from 'react';
      import { View, Text } from 'react-native';
      import * as Location from 'expo-location';
      const probe = typeof getApp === 'function' ? getApp() : globalThis.__LOCATION_INTEGRATION__;
      Object.assign(probe, Location);
      class Boundary extends Component {
        state = { error: null };
        static getDerivedStateFromError(error) { return { error }; }
        render() { return this.state.error ? <Text testID="location-error">{this.state.error.message}</Text> : this.props.children; }
      }
      function LocationPanel() {
        const [automatic, setAutomatic] = useState(false);
        const [permission, request, get] = Location.useForegroundPermissions({ get: automatic });
        Object.assign(probe, { requestHookPermission: request, getHookPermission: get, enableAutoQuery: () => setAutomatic(true) });
        return <View><Text testID="location">{permission?.status ?? 'not requested'}</Text></View>;
      }
      export default function App() { return <Boundary><LocationPanel /></Boundary>; }
    `,
        'Empty.tsx': 'export default function Empty() { return null; }',
      },
      'export default { pages: { "pages/index/index": "./App.tsx", "pages/empty/index": "./Empty.tsx" }, web: true, define: { __RN_WEAPP_WEB__: false }, requiredPrivateInfos: ["getLocation", "startLocationUpdate", "onLocationChange"], permission: { "scope.userLocation": { desc: "用于显示附近门店" } } };',
    );
    const built = await run(process.execPath, [cli, configFile], { cwd });
    assert.match(built.stderr, /expo-location: requires explicit location privacy declarations/);
    const output = join(cwd, 'dist-weapp');
    const appJson = JSON.parse(await readFile(join(output, 'app.json'), 'utf8'));
    assert.deepEqual(appJson.requiredPrivateInfos, ['getLocation', 'startLocationUpdate', 'onLocationChange']);
    assert.deepEqual(appJson.permission, { 'scope.userLocation': { desc: '用于显示附近门店' } });
    const reads: any[] = [];
    const settings: any[] = [];
    const listeners = new Set<any>();
    const errors = new Set<any>();
    const starts: any[] = [];
    const stops: any[] = [];
    const probe: any = {};
    let settingRequested: (() => void) | undefined;
    const wx = {
      getLocation: (options) => reads.push(options),
      getSetting(options) {
        settings.push(options);
        settingRequested?.();
      },
      startLocationUpdate(options) {
        starts.push(options);
        options.success();
      },
      stopLocationUpdate(options) {
        stops.push(options);
        options.success();
      },
      onLocationChange: (fn) => listeners.add(fn),
      offLocationChange: (fn) => listeners.delete(fn),
      onLocationChangeError: (fn) => errors.add(fn),
      offLocationChangeError: (fn) => errors.delete(fn),
      authorize: () => assert.fail('an existing denied permission must not prompt again'),
    };
    const page = executePage(output, 'pages/index/index', wx, probe);
    t.after(() => page.onUnload());
    page.setData = function (change, callback) {
      for (const [path, value] of Object.entries(structuredClone(change))) {
        const parts = path.match(/[^.[\]]+/g)!;
        let parent = this.data;
        for (const part of parts.slice(0, -1)) parent = parent[part];
        parent[parts.at(-1)!] = value;
      }
      callback?.();
    };
    await new Promise(setImmediate);
    assert.equal(settings.length, 0, 'get:false does not request permission on mount');
    const permission = probe.getHookPermission();
    settings[0].success({ authSetting: { 'scope.userLocation': false } });
    assert.equal((await permission).status, 'denied');
    await new Promise(setImmediate);
    assert.equal(allNodes(page.data.tree).find((node) => node.testID === 'location').children[0].text, 'denied');
    const refusal = probe.requestHookPermission();
    settings[1].success({ authSetting: { 'scope.userLocation': false } });
    assert.equal((await refusal).canAskAgain, false);
    const current = probe.getCurrentPositionAsync({ accuracy: probe.Accuracy.High });
    assert.equal(reads[0].type, 'wgs84');
    assert.equal(reads[0].isHighAccuracy, true);
    reads[0].success({
      latitude: 12,
      longitude: 34,
      speed: 2,
      horizontalAccuracy: 3,
      altitude: 900,
      verticalAccuracy: 0,
    });
    const location = await current;
    assert.deepEqual(
      { ...location.coords },
      { latitude: 12, longitude: 34, speed: 2, accuracy: 3, altitude: null, altitudeAccuracy: null, heading: null },
    );
    assert.equal(typeof location.timestamp, 'number');
    const positions: any[] = [];
    const failures: any[] = [];
    const subscription = await probe.watchPositionAsync(
      {},
      (value) => positions.push(value),
      (reason) => failures.push(reason),
    );
    assert.equal(starts.length, 1);
    assert.equal(starts[0].type, 'wgs84');
    for (const fn of listeners) fn({ latitude: 81, longitude: 82 });
    assert.equal(positions.length, 0, 'possibly GCJ02 event coordinates are not forwarded');
    assert.equal(reads[1].type, 'wgs84');
    reads[1].success({ latitude: 23, longitude: 45, accuracy: 4 });
    await new Promise(setImmediate);
    assert.equal(positions[0].coords.latitude, 23);
    for (const fn of errors) fn({ errMsg: 'location stream denied' });
    assert.deepEqual(failures, ['location stream denied']);
    subscription.remove();
    await new Promise(setImmediate);
    assert.equal(stops.length, 1);
    assert.equal(listeners.size, 0);
    assert.equal(errors.size, 0);

    const reported: unknown[] = [];
    const failure = new Error('getSetting:fail privacy declaration missing');
    t.mock.method(console, 'error', (error: unknown) => reported.push(error));
    const automaticQuery = new Promise<void>((resolve) => {
      settingRequested = resolve;
    });
    const renderedFailure = new Promise<void>((resolve) => {
      const apply = page.setData;
      page.setData = function (change, callback) {
        apply.call(this, change, callback);
        if (allNodes(this.data.tree).some((node) => node.testID === 'location-error')) resolve();
      };
    });
    probe.enableAutoQuery();
    await automaticQuery;
    assert.equal(settings.length, 3);
    settings[2].fail(failure);
    await renderedFailure;
    assert.deepEqual(reported, [failure]);
    assert.equal(
      allNodes(page.data.tree).find((node) => node.testID === 'location-error').children[0].text,
      failure.message,
    );

    const web = join(cwd, 'dist-web');
    const dom = new JSDOM(await readFile(join(web, 'index.html'), 'utf8'), {
      runScripts: 'outside-only',
      url: 'http://localhost/',
    });
    t.after(() => {
      dom.window.__RN_WEAPP__?.navigate('pages/empty/index');
      dom.window.close();
    });
    const browserProbe: any = {};
    const browserLogs: any[] = [];
    const browserErrorReported = new Promise<void>((resolve) => {
      dom.window.console.error = (error: any) => {
        browserLogs.push(error);
        resolve();
      };
    });
    let nativeCalls = 0;
    const browserWx = Object.fromEntries(
      [
        'getLocation',
        'getSetting',
        'authorize',
        'getSystemSetting',
        'startLocationUpdate',
        'stopLocationUpdate',
        'onLocationChange',
        'offLocationChange',
        'onLocationChangeError',
        'offLocationChangeError',
      ].map((name) => [
        name,
        () => {
          nativeCalls++;
        },
      ]),
    );
    Object.assign(dom.window, { __LOCATION_INTEGRATION__: browserProbe, wx: browserWx });
    dom.window.eval(await readFile(join(web, 'app.js'), 'utf8'));
    for (const operation of [
      browserProbe.getCurrentPositionAsync,
      browserProbe.getForegroundPermissionsAsync,
      browserProbe.requestForegroundPermissionsAsync,
      browserProbe.hasServicesEnabledAsync,
      browserProbe.getHookPermission,
      () => browserProbe.watchPositionAsync({}, () => {}),
    ]) {
      await assert.rejects(operation(), /Web preview/);
    }
    assert.equal(await browserProbe.isBackgroundLocationAvailableAsync(), false);
    browserProbe.enableAutoQuery();
    await browserErrorReported;
    assert.match(dom.window.document.querySelector('[data-testid="location-error"]')!.textContent!, /Web preview/);
    assert.equal(browserLogs.length, 1);
    assert.equal(browserLogs[0].code, 'ERR_LOCATION_UNAVAILABLE');
    assert.equal(nativeCalls, 0, 'Web and define overrides cannot access injected native location');
  },
);

test('expo-location supports explicit alias and per-package disabling', async (t) => {
  const app =
    'import { getCurrentPositionAsync } from "expo-location"; getApp().getPosition = getCurrentPositionAsync; export default function App() { return null; }';
  const disabled = await fixture(
    t,
    { 'App.tsx': app },
    'export default { pages: { "pages/index/index": "./App.tsx" }, shims: { "expo-location": false } };',
  );
  await assert.rejects(run(process.execPath, [cli, disabled.configFile]), /expo-location/);
  const aliased = await fixture(
    t,
    { 'App.tsx': app, 'location.js': 'export async function getCurrentPositionAsync() { return "explicit alias"; }' },
    'export default { pages: { "pages/index/index": "./App.tsx" }, alias: { "expo-location": "./location.js" } };',
  );
  const built = await run(process.execPath, [cli, aliased.configFile]);
  assert.doesNotMatch(built.stderr, /expo-location: requires explicit/);
  const probe: any = {};
  const page = executePage(join(aliased.cwd, 'dist-weapp'), 'pages/index/index', {}, probe);
  t.after(() => page.onUnload());
  assert.equal(await probe.getPosition(), 'explicit alias');
});

test(
  'compiled expo-clipboard uses native callbacks and rejects unsupported and Web operations',
  { timeout: 20000 },
  async (t) => {
    const { cwd, configFile } = await fixture(
      t,
      {
        'App.tsx': `
      import { View, Text } from 'react-native';
      import * as Clipboard from 'expo-clipboard';
      const probe = typeof getApp === 'function' ? getApp() : globalThis.__CLIPBOARD_INTEGRATION__;
      Object.assign(probe, Clipboard);
      export default function App() {
        return <View><Clipboard.ClipboardPasteButton /><Text testID="clipboard">{String(Clipboard.isPasteButtonAvailable)}:{Clipboard.StringFormat.PLAIN_TEXT}</Text></View>;
      }
    `,
        'Empty.tsx': 'export default function Empty() { return null; }',
      },
      'export default { pages: { "pages/index/index": "./App.tsx", "pages/empty/index": "./Empty.tsx" }, web: true, define: { __RN_WEAPP_WEB__: false } };',
    );
    const result = await run(process.execPath, [cli, configFile], { cwd });
    assert.match(result.stderr, /expo-clipboard: supports plain text.*sensitive flags.*Web operations fail/);
    const requests: any[] = [];
    const clipboard: any = {};
    const page = executePage(
      join(cwd, 'dist-weapp'),
      'pages/index/index',
      {
        setClipboardData: (options) => requests.push(['write', options]),
        getClipboardData: (options) => requests.push(['read', options]),
      },
      clipboard,
    );
    t.after(() => page.onUnload());
    assert.equal(
      allNodes(page.data.tree)
        .find((node) => node.testID === 'clipboard')
        .children.map((child) => child.text)
        .join(''),
      'false:plainText',
    );
    const writing = clipboard.setStringAsync('native text');
    assert.equal(requests[0][0], 'write');
    assert.equal(requests[0][1].data, 'native text');
    requests[0][1].success();
    assert.equal(await writing, true);
    const reading = clipboard.getStringAsync();
    assert.equal(requests[1][0], 'read');
    requests[1][1].success({ data: 'external text' });
    assert.equal(await reading, 'external text');
    const checking = clipboard.hasStringAsync();
    requests[2][1].success({ data: '' });
    assert.equal(await checking, false);
    const failed = clipboard.setStringAsync('denied');
    const failure = { errMsg: 'clipboard denied' };
    requests[3][1].fail(failure);
    await assert.rejects(failed, (error) => error === failure);
    const before = requests.length;
    await assert.rejects(
      clipboard.setStringAsync('secret', { android: { isSensitive: true } }),
      /sensitive clipboard protection/,
    );
    await assert.rejects(clipboard.getStringAsync({ preferredFormat: clipboard.StringFormat.HTML }), /only plain text/);
    await assert.rejects(clipboard.getImageAsync({ format: 'png' }), /image clipboard/);
    assert.throws(
      () => clipboard.addClipboardListener(() => assert.fail('unsupported listener fired')),
      /subscriptions/,
    );
    assert.equal(requests.length, before);

    const missing: any = {};
    const withoutApi = executePage(join(cwd, 'dist-weapp'), 'pages/index/index', {}, missing);
    t.after(() => withoutApi.onUnload());
    await assert.rejects(missing.getStringAsync(), { code: 'ERR_CLIPBOARD_UNAVAILABLE' });
    await assert.rejects(missing.setStringAsync('text'), { code: 'ERR_CLIPBOARD_UNAVAILABLE' });

    const web = join(cwd, 'dist-web');
    const dom = new JSDOM(await readFile(join(web, 'index.html'), 'utf8'), {
      runScripts: 'outside-only',
      url: 'http://localhost/',
    });
    const { window } = dom;
    t.after(() => {
      window.__RN_WEAPP__?.navigate('pages/empty/index');
      window.close();
    });
    const browserClipboard: any = {};
    let nativeCalls = 0;
    Object.assign(window, {
      __CLIPBOARD_INTEGRATION__: browserClipboard,
      wx: {
        getClipboardData({ success }) {
          nativeCalls++;
          success({ data: 'spoofed clipboard' });
        },
        setClipboardData({ success }) {
          nativeCalls++;
          success();
        },
      },
    });
    window.eval(await readFile(join(web, 'app.js'), 'utf8'));
    assert.equal(window.document.querySelector('[data-testid="clipboard"]').textContent, 'false:plainText');
    await assert.rejects(browserClipboard.getStringAsync(), /Web preview/);
    await assert.rejects(browserClipboard.hasStringAsync(), /Web preview/);
    await assert.rejects(browserClipboard.setStringAsync('text'), /Web preview/);
    assert.equal(nativeCalls, 0, 'user define and injected wx cannot bypass the Web boundary');
  },
);

test('expo-clipboard remains configurable through shim disabling and explicit alias', async (t) => {
  const app = `
    import { Text } from 'react-native';
    import { getStringAsync } from 'expo-clipboard';
    getApp().readClipboard = getStringAsync;
    export default function App() { return <Text>clipboard fixture</Text>; }
  `;
  const disabled = await fixture(
    t,
    { 'App.tsx': app },
    'export default { pages: { "pages/index/index": "./App.tsx" }, shims: { "expo-clipboard": false } };',
  );
  await assert.rejects(run(process.execPath, [cli, disabled.configFile]), /expo-clipboard/);
  const aliased = await fixture(
    t,
    {
      'App.tsx': app,
      'custom-clipboard.js': 'export async function getStringAsync() { return "user clipboard alias"; }',
    },
    'export default { pages: { "pages/index/index": "./App.tsx" }, alias: { "expo-clipboard": "./custom-clipboard.js" } };',
  );
  const build = await run(process.execPath, [cli, aliased.configFile]);
  assert.doesNotMatch(build.stderr, /expo-clipboard: supports plain text/);
  const probe: any = {};
  const page = executePage(join(aliased.cwd, 'dist-weapp'), 'pages/index/index', {}, probe);
  t.after(() => page.onUnload());
  assert.equal(await probe.readClipboard(), 'user clipboard alias');
});

test('media shims can be disabled individually or replaced by a user alias', async (t) => {
  for (const pkg of ['expo-camera', 'expo-image-picker']) {
    const name = pkg === 'expo-camera' ? 'CameraView' : 'CameraType';
    const app = `
      import { Text } from 'react-native';
      import { ${name} } from '${pkg}';
      getApp().media = ${name};
      export default function App() { return <Text>media fixture</Text>; }
    `;
    const disabled = await fixture(
      t,
      { 'App.tsx': app },
      `export default { pages: { 'pages/index/index': './App.tsx' }, shims: { '${pkg}': false } };`,
    );
    await assert.rejects(run(process.execPath, [cli, disabled.configFile]), new RegExp(pkg));
    const aliased = await fixture(
      t,
      {
        'App.tsx': app,
        'custom-media.js': `export const ${name} = 'user media alias';`,
      },
      `export default { pages: { 'pages/index/index': './App.tsx' }, alias: { '${pkg}': './custom-media.js' } };`,
    );
    const build = await run(process.execPath, [cli, aliased.configFile]);
    assert.doesNotMatch(build.stderr, new RegExp(`${pkg}:`));
    const probe: any = {};
    const page = executePage(join(aliased.cwd, 'dist-weapp'), 'pages/index/index', {}, probe);
    t.after(() => page.onUnload());
    assert.equal(probe.media, 'user media alias');
  }
});

test(
  'compiled expo-image-picker preserves real permissions, original chooser results and Web isolation',
  { timeout: 20000 },
  async (t) => {
    const { cwd, configFile } = await fixture(
      t,
      {
        'App.tsx': `
      import { Component, useEffect, useState } from 'react';
      import { View, Text } from 'react-native';
      import * as ImagePicker from 'expo-image-picker';
      const probe = typeof getApp === 'function' ? getApp() : globalThis.__IMAGE_PICKER_INTEGRATION__;
      Object.assign(probe, ImagePicker);
      class Boundary extends Component {
        state = { error: null };
        static getDerivedStateFromError(error) { return { error }; }
        render() { return this.state.error ? <Text testID="image-picker-error">{this.state.error.message}</Text> : this.props.children; }
      }
      function PickerPanel() {
        const [automatic, setAutomatic] = useState(false);
        const [camera, requestCamera, getCamera] = ImagePicker.useCameraPermissions({ get: automatic });
        const [library, requestLibrary, getLibrary] = ImagePicker.useMediaLibraryPermissions({ get: false, writeOnly: true });
        Object.assign(probe, { requestCamera, getCamera, requestLibrary, getLibrary, enableAutoQuery: () => setAutomatic(true) });
        useEffect(() => { probe.onMounted?.(); }, []);
        return <View><Text testID="image-picker">{camera?.status ?? 'not requested'}:{library?.status ?? 'not requested'}</Text></View>;
      }
      export default function App() { return <Boundary><PickerPanel /></Boundary>; }
    `,
        'Empty.tsx': 'export default function Empty() { return null; }',
      },
      'export default { pages: { "pages/index/index": "./App.tsx", "pages/empty/index": "./Empty.tsx" }, web: true, define: { __RN_WEAPP_WEB__: false } };',
    );
    await run(process.execPath, [cli, configFile], { cwd });
    const choices: any[] = [];
    const imageReads: any[] = [];
    const settings: any[] = [];
    const authorizations: any[] = [];
    let authSetting: Record<string, boolean> = {};
    let cameraAuthorized = 'not determined';
    let settingFailure: any;
    let authorizationFailure: any;
    let grantOnAuthorize = true;
    const wx = {
      chooseMedia: (options) => choices.push(options),
      getImageInfo: (options) => imageReads.push(options),
      getAppBaseInfo: () => ({ SDKVersion: '2.25.0' }),
      getSetting(options) {
        settings.push(options);
        if (settingFailure) options.fail(settingFailure);
        else options.success({ authSetting });
      },
      getAppAuthorizeSetting: () => ({ cameraAuthorized }),
      authorize(options) {
        authorizations.push(options.scope);
        if (authorizationFailure) options.fail(authorizationFailure);
        else {
          if (grantOnAuthorize) authSetting[options.scope] = true;
          options.success();
        }
      },
    };
    const probe: any = {};
    const mounted = new Promise<void>((resolve) => {
      probe.onMounted = resolve;
    });
    const page = executePage(join(cwd, 'dist-weapp'), 'pages/index/index', wx, probe);
    t.after(() => page.onUnload());
    page.setData = function (change, callback) {
      for (const [path, value] of Object.entries(structuredClone(change))) {
        const parts = path.match(/[^.[\]]+/g)!;
        let parent = this.data;
        for (const part of parts.slice(0, -1)) parent = parent[part];
        parent[parts.at(-1)!] = value;
      }
      callback?.();
    };
    const text = (id) =>
      allNodes(page.data.tree)
        .find((node) => node.testID === id)
        ?.children.map((child) => child.text)
        .join('');
    const nextText = (id, expected) =>
      new Promise<void>((resolve) => {
        const apply = page.setData;
        page.setData = function (change, callback) {
          apply.call(this, change, callback);
          if (text(id) === expected) {
            this.setData = apply;
            resolve();
          }
        };
      });
    await mounted;
    assert.equal(settings.length, 0, 'get:false hooks do not read permissions on mount');
    assert.equal(text('image-picker'), 'not requested:not requested');

    for (const scope of [undefined, false, true]) {
      for (const os of ['not determined', 'denied', 'authorized']) {
        authSetting = scope === undefined ? {} : { 'scope.camera': scope };
        cameraAuthorized = os;
        const status =
          scope === false || os === 'denied'
            ? 'denied'
            : scope === true && os === 'authorized'
              ? 'granted'
              : 'undetermined';
        assert.deepEqual(
          { ...(await probe.getCameraPermissionsAsync()) },
          {
            status,
            granted: status === 'granted',
            canAskAgain: status !== 'denied',
            expires: 'never',
          },
          `scope.camera=${scope}, cameraAuthorized=${os}`,
        );
      }
    }
    for (const [scope, os] of [
      [false, 'authorized'],
      [undefined, 'denied'],
      [true, 'not determined'],
    ] as const) {
      authSetting = scope === undefined ? {} : { 'scope.camera': scope };
      cameraAuthorized = os;
      await probe.requestCameraPermissionsAsync();
      assert.equal(authorizations.length, 0, 'denied or already-known scope must not prompt');
    }
    authSetting = {};
    cameraAuthorized = 'authorized';
    const readsBeforeRequest = settings.length;
    assert.equal((await probe.requestCameraPermissionsAsync()).granted, true);
    assert.deepEqual(authorizations, ['scope.camera']);
    assert.equal(settings.length, readsBeforeRequest + 2, 'authorize success must be verified with another scope read');
    authSetting = {};
    cameraAuthorized = 'not determined';
    assert.equal(
      (await probe.requestCameraPermissionsAsync()).status,
      'undetermined',
      'scope grant cannot invent OS authorization',
    );
    authSetting = {};
    grantOnAuthorize = false;
    await assert.rejects(probe.requestCameraPermissionsAsync(), /succeeded without granting scope.camera/);
    grantOnAuthorize = true;
    authorizationFailure = { errMsg: 'authorize:fail auth deny', errno: 103 };
    await assert.rejects(probe.requestCameraPermissionsAsync(), (error) => error === authorizationFailure);
    authorizationFailure = undefined;
    cameraAuthorized = 'unknown';
    await assert.rejects(probe.getCameraPermissionsAsync(), { code: 'ERR_IMAGE_PICKER_UNAVAILABLE' });
    cameraAuthorized = 'authorized';

    const readsBeforeUnsupported = settings.length;
    for (const operation of [probe.getMediaLibraryPermissionsAsync, probe.requestMediaLibraryPermissionsAsync]) {
      await assert.rejects(operation(), /photo library read access.*write-only/);
    }
    assert.equal(settings.length, readsBeforeUnsupported);
    authSetting = { 'scope.camera': false };
    const cameraRendered = nextText('image-picker', 'denied:not requested');
    assert.equal((await probe.getCamera()).status, 'denied');
    await cameraRendered;
    assert.equal((await probe.requestCamera()).canAskAgain, false, 'get:false still permits explicit hook requests');
    const libraryRendered = nextText('image-picker', 'denied:granted');
    assert.equal((await probe.requestLibrary()).granted, true);
    await libraryRendered;
    assert.equal(authorizations.at(-1), 'scope.writePhotosAlbum');
    assert.equal((await probe.getLibrary()).granted, true);

    const plain = (value) => JSON.parse(JSON.stringify(value));
    const selection = probe.launchImageLibraryAsync({
      mediaTypes: ['images', 'videos'],
      allowsMultipleSelection: true,
      selectionLimit: 2,
      quality: 1,
    });
    assert.deepEqual(plain(choices[0]), {
      count: 2,
      mediaType: ['mix'],
      sourceType: ['album'],
      sizeType: ['original'],
    });
    choices[0].success({
      tempFiles: [
        {
          tempFilePath: 'wxfile://tmp/photo.png',
          fileType: 'image',
          width: 1,
          height: 2,
          size: 123,
          fileName: 'not-an-original-name.png',
        },
        { tempFilePath: 'wxfile://tmp/video.mp4', fileType: 'video', width: 640, height: 480, size: 456, duration: 9 },
      ],
    });
    assert.equal(imageReads.length, 1);
    assert.equal(imageReads[0].src, 'wxfile://tmp/photo.png');
    imageReads[0].success({ width: 30, height: 40, type: 'PNG' });
    const selected = await selection;
    assert.deepEqual(plain(selected), {
      canceled: false,
      assets: [
        {
          uri: 'wxfile://tmp/photo.png',
          assetId: null,
          type: 'image',
          fileName: null,
          width: 30,
          height: 40,
          fileSize: 123,
          mimeType: 'image/png',
          duration: null,
        },
        {
          uri: 'wxfile://tmp/video.mp4',
          assetId: null,
          type: 'video',
          fileName: null,
          width: 640,
          height: 480,
          fileSize: 456,
        },
      ],
    });
    assert.equal('duration' in selected.assets[1], false, 'native video duration has no proven Expo units');

    for (const [facing, duration] of [
      [probe.CameraType.front, 3],
      [probe.CameraType.back, 60],
    ]) {
      const capture = probe.launchCameraAsync({
        cameraType: facing,
        mediaTypes: probe.MediaTypeOptions.Videos,
        videoMaxDuration: duration,
      });
      const options = choices.at(-1);
      assert.deepEqual(plain(options), {
        count: 1,
        mediaType: ['video'],
        sourceType: ['camera'],
        sizeType: ['original'],
        camera: facing,
        maxDuration: duration,
      });
      options.success({
        type: 'video',
        tempFiles: [{ tempFilePath: 'wxfile://tmp/capture.mp4', width: 100, height: 200 }],
      });
      assert.equal((await capture).assets[0].type, 'video');
    }
    const beforeInvalid = choices.length;
    for (const videoMaxDuration of [undefined, 0, 2, 61, Infinity, NaN]) {
      await assert.rejects(
        probe.launchCameraAsync({ mediaTypes: ['videos'], videoMaxDuration }),
        /explicit limit from 3 to 60 seconds/,
      );
    }
    await assert.rejects(probe.launchCameraAsync({ cameraType: 'sideways' }), /cameraType must be back or front/);
    await assert.rejects(probe.launchCameraAsync({ allowsMultipleSelection: true }), /only one asset/);
    await assert.rejects(probe.launchImageLibraryAsync({ allowsEditing: true }), /allowsEditing.*unavailable/);
    await assert.rejects(probe.launchImageLibraryAsync({ quality: 0.5 }), /continuous compression quality/);
    assert.equal(choices.length, beforeInvalid, 'unsupported options must fail before opening the chooser');
    for (const failure of [
      { errno: 1 },
      { errMsg: 'chooseMedia:fail cancel' },
      { errMsg: 'chooseMedia:fail cancelled' },
    ]) {
      const canceled = probe.launchImageLibraryAsync();
      choices.at(-1).fail(failure);
      assert.deepEqual(plain(await canceled), { canceled: true, assets: null });
    }
    for (const failure of [
      { errMsg: 'chooseMedia:fail auth deny', errno: 103 },
      { errMsg: 'chooseMedia:fail cancel', errno: 103 },
      { errMsg: 'chooseMedia:fail cancel permission denied' },
    ]) {
      const failed = probe.launchCameraAsync({ cameraType: probe.CameraType.front });
      assert.equal(choices.at(-1).camera, 'front');
      choices.at(-1).fail(failure);
      await assert.rejects(
        failed,
        (error) => error === failure,
        'native failures must not be rewritten as cancellation',
      );
    }

    const reported: unknown[] = [];
    t.mock.method(console, 'error', (error: unknown) => reported.push(error));
    settingFailure = new Error('getSetting:fail picker permission unavailable');
    const failedRender = nextText('image-picker-error', settingFailure.message);
    probe.enableAutoQuery();
    await failedRender;
    assert.deepEqual(reported, [settingFailure]);

    const web = join(cwd, 'dist-web');
    const dom = new JSDOM(await readFile(join(web, 'index.html'), 'utf8'), {
      runScripts: 'outside-only',
      url: 'http://localhost/',
    });
    const { window } = dom;
    t.after(() => {
      window.__RN_WEAPP__?.navigate('pages/empty/index');
      window.close();
    });
    const browserProbe: any = {};
    const browserMounted = new Promise<void>((resolve) => {
      browserProbe.onMounted = resolve;
    });
    const browserLogs: any[] = [];
    window.console.error = (error) => browserLogs.push(error);
    let nativeCalls = 0;
    Object.assign(window, {
      __IMAGE_PICKER_INTEGRATION__: browserProbe,
      wx: {
        chooseMedia({ success }) {
          nativeCalls++;
          success({ tempFiles: [{ tempFilePath: 'spoofed', fileType: 'video' }] });
        },
        getSetting({ success }) {
          nativeCalls++;
          success({ authSetting: { 'scope.camera': true, 'scope.writePhotosAlbum': true } });
        },
        getAppAuthorizeSetting() {
          nativeCalls++;
          return { cameraAuthorized: 'authorized' };
        },
        authorize({ success }) {
          nativeCalls++;
          success();
        },
      },
    });
    window.eval(await readFile(join(web, 'app.js'), 'utf8'));
    await browserMounted;
    assert.equal(
      window.document.querySelector('[data-testid="image-picker"]').textContent,
      'not requested:not requested',
    );
    for (const operation of [
      browserProbe.launchImageLibraryAsync,
      browserProbe.launchCameraAsync,
      browserProbe.getCameraPermissionsAsync,
      browserProbe.requestCameraPermissionsAsync,
      () => browserProbe.getMediaLibraryPermissionsAsync(true),
      () => browserProbe.requestMediaLibraryPermissionsAsync(true),
      browserProbe.getCamera,
      browserProbe.requestCamera,
      browserProbe.getLibrary,
      browserProbe.requestLibrary,
    ]) {
      await assert.rejects(
        operation(),
        (error: any) => error.code === 'ERR_IMAGE_PICKER_UNAVAILABLE' && /Web preview/.test(error.message),
      );
    }
    const browserFailedRender = new Promise<void>((resolve) => {
      const observer = new window.MutationObserver(() => {
        if (window.document.querySelector('[data-testid="image-picker-error"]')) {
          observer.disconnect();
          resolve();
        }
      });
      observer.observe(window.document.body, { childList: true, subtree: true });
      t.after(() => observer.disconnect());
    });
    browserProbe.enableAutoQuery();
    await browserFailedRender;
    assert.match(window.document.querySelector('[data-testid="image-picker-error"]').textContent, /Web preview/);
    assert.equal(browserLogs.length, 1);
    assert.equal(browserLogs[0].code, 'ERR_IMAGE_PICKER_UNAVAILABLE');
    assert.equal(nativeCalls, 0, 'define:false and injected wx cannot bypass the Web picker boundary');
  },
);

test(
  'compiled expo-camera binds ready Page captures and rejects camera access in Web',
  { timeout: 20000 },
  async (t) => {
    const screen = (mode) => `
    import { Component, useState } from 'react';
    import { View, Text, Button } from 'react-native';
    import { Camera, CameraView, useCameraPermissions, useMicrophonePermissions } from 'expo-camera';
    const probe = typeof getApp === 'function' ? getApp() : globalThis.__CAMERA_INTEGRATION__;
    Object.assign(probe, { Camera, CameraView });
    class Boundary extends Component {
      state = { error: null };
      static getDerivedStateFromError(error) { return { error }; }
      render() { return this.state.error ? <Text testID="camera-error">{this.state.error.message}</Text> : this.props.children; }
    }
    export default function App() {
      const [, requestCamera, getCamera] = useCameraPermissions({ get: false });
      const [, requestMic, getMic] = useMicrophonePermissions({ get: false });
      const [count, setCount] = useState(0);
      Object.assign(probe, { requestCamera, getCamera, requestMic, getMic });
      return <View><Text testID="count">{count}</Text><Button testID="increment" title="Increment" onPress={() => setCount(count + 1)} />
        <Boundary><CameraView ref={(view) => { probe.view = view; }} testID="preview" facing="front" mode="${mode}" mirror={false}
          style={{ width: 200, height: 200 }} onCameraReady={() => { probe.ready = (probe.ready ?? 0) + 1; }} onMountError={(error) => { probe.error = error; }} /></Boundary>
      </View>;
    }
  `;
    const { cwd, configFile } = await fixture(
      t,
      {
        'Photo.tsx': screen('picture'),
        'Video.tsx': screen('video'),
        'Empty.tsx': 'export default function Empty() { return null; }',
      },
      'export default { pages: { "pages/photo/index": "./Photo.tsx", "pages/video/index": "./Video.tsx", "pages/empty/index": "./Empty.tsx" }, web: true, define: { __RN_WEAPP_WEB__: false } };',
    );
    const { stderr } = await run(process.execPath, [cli, configFile]);
    assert.match(stderr, /expo-camera/);
    const wxml = await readFile(join(cwd, 'dist-weapp/templates/node.wxml'), 'utf8');
    const elements = [...wxml.matchAll(/<camera\s[^>]*>/g)];
    assert.equal(elements.length, 16);
    for (const [element] of elements) {
      for (const name of ['mode', 'device-position', 'flash'])
        assert.ok(element.includes(` ${name}="{{node.attributes['${name}']}}"`));
      for (const event of ['initdone', 'error', 'stop', 'rendererror'])
        assert.ok(element.includes(` bind${event}="onWeappEvent"`));
    }
    const captures: any[] = [];
    const images: any[] = [];
    const starts: any[] = [];
    const stops: any[] = [];
    let takeRequested: () => void;
    let startRequested: () => void;
    let contexts = 0;
    let setting: any = { 'scope.camera': true, 'scope.record': true };
    const native = {
      canIUse: () => true,
      getAppBaseInfo: () => ({ SDKVersion: '3.0.0' }),
      getSetting: ({ success }) => success({ authSetting: setting }),
      getAppAuthorizeSetting: () => ({ cameraAuthorized: 'authorized', microphoneAuthorized: 'authorized' }),
      createCameraContext(...args) {
        assert.equal(args.length, 0, 'do not invent a component-ID context overload');
        contexts++;
        return {
          takePhoto: (options) => {
            captures.push(options);
            takeRequested?.();
          },
          startRecord: (options) => {
            starts.push(options);
            startRequested?.();
          },
          stopRecord: (options) => stops.push(options),
        };
      },
      getImageInfo: (options) => images.push(options),
    };
    const event = (page, node, type, detail = {}) =>
      page.onWeappEvent({ type, detail, currentTarget: { dataset: { nodeId: node.id } } });
    const probe: any = {};
    const page = executePage(join(cwd, 'dist-weapp'), 'pages/photo/index', native, probe);
    t.after(() => page.onUnload());
    const preview = allNodes(page.data.tree).find((node) => node.testID === 'preview');
    assert.equal(preview.type, 'camera');
    assert.deepEqual({ ...preview.attributes }, { mode: 'normal', 'device-position': 'front', flash: 'off' });
    assert.match(preview.style, /width:200px/);
    await assert.rejects(probe.view.takePictureAsync({ skipProcessing: true }), /wait for onCameraReady/);
    assert.equal(contexts, 0);
    event(page, preview, 'initdone');
    assert.equal(probe.ready, 1);
    setting = { 'scope.camera': false };
    await assert.rejects(probe.view.takePictureAsync({ skipProcessing: true }), /authorization is not granted/);
    assert.equal(captures.length, 0);
    setting = { 'scope.camera': true, 'scope.record': true };
    const photoRequested = new Promise<void>((resolve) => {
      takeRequested = resolve;
    });
    const photo = probe.view.takePictureAsync({ skipProcessing: true });
    await photoRequested;
    captures[0].success({ tempImagePath: 'wxfile://tmp/raw.png' });
    assert.equal(captures[0].quality, 'original');
    assert.equal(captures[0].selfieMirror, false);
    assert.equal(images[0].src, 'wxfile://tmp/raw.png');
    images[0].success({ width: 80, height: 120, type: 'png' });
    assert.deepEqual({ ...(await photo) }, { uri: 'wxfile://tmp/raw.png', width: 80, height: 120, format: 'png' });
    event(page, preview, 'rendererror', { errMsg: 'camera:fail same-layer rendering failed' });
    assert.match(probe.error.message, /same-layer/);
    await assert.rejects(probe.view.takePictureAsync({ skipProcessing: true }), /stopped camera must be remounted/);
    const staleView = probe.view;
    page.onUnload();
    await assert.rejects(staleView.takePictureAsync({ skipProcessing: true }), /outside rn-segment/);

    const videoProbe: any = {};
    const videoPage = executePage(join(cwd, 'dist-weapp'), 'pages/video/index', native, videoProbe);
    t.after(() => videoPage.onUnload());
    const videoNode = allNodes(videoPage.data.tree).find((node) => node.testID === 'preview');
    event(videoPage, videoNode, 'initdone');
    const requested = new Promise<void>((resolve) => {
      startRequested = resolve;
    });
    const finalRecording = videoProbe.view.recordAsync({ maxDuration: 30 });
    await requested;
    let complete = false;
    finalRecording.then(() => {
      complete = true;
    });
    assert.equal(starts.at(-1).timeout, 30);
    starts.at(-1).success();
    await Promise.resolve();
    assert.equal(complete, false, 'startRecord success is not a finished video');
    videoProbe.view.stopRecording();
    assert.equal(complete, false);
    stops.at(-1).success({ tempVideoPath: 'wxfile://tmp/video.mp4' });
    assert.deepEqual({ ...(await finalRecording) }, { uri: 'wxfile://tmp/video.mp4' });

    const web = join(cwd, 'dist-web');
    const dom = new JSDOM(await readFile(join(web, 'index.html'), 'utf8'), {
      runScripts: 'outside-only',
      url: 'http://localhost/',
    });
    t.after(() => {
      dom.window.__RN_WEAPP__?.navigate('pages/empty/index');
      dom.window.close();
    });
    const browser: any = {};
    let nativeCalls = 0;
    const logs: any[] = [];
    dom.window.console.error = (error) => logs.push(error);
    Object.assign(dom.window, {
      __CAMERA_INTEGRATION__: browser,
      wx: {
        createCameraContext() {
          nativeCalls++;
          return {};
        },
        getSetting({ success }) {
          nativeCalls++;
          success({ authSetting: setting });
        },
        getAppAuthorizeSetting() {
          nativeCalls++;
          return { cameraAuthorized: 'authorized', microphoneAuthorized: 'authorized' };
        },
      },
    });
    dom.window.eval(await readFile(join(web, 'app.js'), 'utf8'));
    assert.match(dom.window.document.querySelector('[data-testid="camera-error"]').textContent, /Web preview/);
    assert.equal(dom.window.document.querySelector('[data-testid="preview"]'), null);
    for (const operation of [
      browser.Camera.getCameraPermissionsAsync,
      browser.Camera.requestCameraPermissionsAsync,
      browser.Camera.getMicrophonePermissionsAsync,
      browser.Camera.requestMicrophonePermissionsAsync,
      browser.getCamera,
      browser.requestCamera,
      browser.getMic,
      browser.requestMic,
      browser.CameraView.isAvailableAsync,
    ]) {
      await assert.rejects(operation(), { code: 'ERR_CAMERA_UNAVAILABLE' });
    }
    assert.equal(logs.length, 1);
    assert.equal(logs[0].code, 'ERR_CAMERA_UNAVAILABLE');
    const incremented = new Promise<void>((resolve) => {
      const observer = new dom.window.MutationObserver(() => {
        if (dom.window.document.querySelector('[data-testid="count"]').textContent === '1') {
          observer.disconnect();
          resolve();
        }
      });
      observer.observe(dom.window.document.body, { childList: true, subtree: true, characterData: true });
      t.after(() => observer.disconnect());
    });
    dom.window.document.querySelector('[data-testid="increment"]').click();
    await incremented;
    assert.equal(nativeCalls, 0);
  },
);

const allImportsPage = `
import { useState } from 'react';
import { View, Text } from 'react-native';
import Constants from 'expo-constants';
import * as Clipboard from 'expo-clipboard';
import * as Location from 'expo-location';
import { useFonts } from 'expo-font';
import * as Haptics from 'expo-haptics';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import * as SystemUI from 'expo-system-ui';
import * as Localization from 'expo-localization';
import { LinearGradient } from 'expo-linear-gradient';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { CameraView, PermissionStatus as CameraPermissionStatus } from 'expo-camera';
import * as ImageManipulator from 'expo-image-manipulator';
import { File, Directory, Paths } from 'expo-file-system';
import * as SecureStore from 'expo-secure-store';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { GestureHandlerRootView, Gesture } from 'react-native-gesture-handler';
import { enableScreens, Screen } from 'react-native-screens';
import Svg, { Path, Circle, G } from 'react-native-svg';
import DateTimePicker from '@react-native-community/datetimepicker';
import * as ExpoLinking from 'expo-linking';
import { Asset } from 'expo-asset';
import { GlassView } from 'expo-glass-effect';
import { registerRootComponent, isRunningInExpoGo } from 'expo';
import fontUrl from './font.ttf';
enableScreens();
SplashScreen.hideAsync();
export default function App() {
  const [fontsLoaded] = useFonts({ Nunito: fontUrl });
  const [date, setDate] = useState(() => new Date(2025, 4, 10, 9, 8));
  return <GestureHandlerRootView><SafeAreaProvider><SafeAreaView>
    <StatusBar style="dark" />
    <LinearGradient testID="grad" colors={['#000000', '#ffffff']} style={{ width: 10, height: 10 }} />
    <Image testID="ximg" source={{ uri: 'https://x/y.png' }} contentFit="contain" style={{ width: 10, height: 10 }} />
    <Svg testID="icon" width={24} height={24} color="#123456"><G><Path d="M1 2" stroke="currentColor" /><Circle cx={3} cy={3} r={2} /></G></Svg>
    <GlassView><Screen><View>
      <Text testID="info">{Constants.expoConfig?.name ?? 'none'}:{String(fontsLoaded)}:{ExpoLinking.createURL('/a')}:{Clipboard.StringFormat.PLAIN_TEXT}:{Location.Accuracy.Balanced}:{ImagePicker.CameraType.front}:{ImagePicker.PermissionStatus.GRANTED}:{String(CameraView.isModernBarcodeScannerAvailable)}:{CameraPermissionStatus.DENIED}</Text>
    </View></Screen></GlassView>
    <DateTimePicker testID="date" value={date} minimumDate={new Date(2025, 0, 1)} maximumDate={new Date(2025, 11, 31)} onValueChange={(_, next) => setDate(next)} />
  </SafeAreaView></SafeAreaProvider></GestureHandlerRootView>;
}
`;

test('a page importing every shimmed package builds and executes with font assets copied', async (t) => {
  const { cwd, configFile } = await fixture(
    t,
    {
      'App.tsx': allImportsPage,
      'font.ttf': 'fake-font-bytes',
      'app.json': '{"expo":{"name":"PawTest","version":"1.2.3"}}',
    },
    'export default { pages: { "pages/index/index": "./App.tsx" } };',
  );
  const result = await run(process.execPath, [cli, configFile]);
  const output = join(cwd, 'dist-weapp');
  const assetsDir = await readFile(join(output, 'app.json'), 'utf8');
  assert.ok(assetsDir);
  const { readdir }: any = await import('node:fs/promises');
  // Fonts are inlined as base64 data URIs (wx.loadFontFace rejects package paths);
  // the bytes may land in a shared chunk rather than the page entry.
  const scanJs = async (dir) => {
    let text = '';
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) text += await scanJs(path);
      else if (entry.name.endsWith('.js')) text += await readFile(path, 'utf8');
    }
    return text;
  };
  const allJs = await scanJs(output);
  assert.ok(
    allJs.includes(`data:font/ttf;base64,${Buffer.from('fake-font-bytes').toString('base64')}`),
    'ttf inlined as data URI',
  );

  const wx = {
    loadFontFace(options) {
      options.success?.();
    },
    getWindowInfo: () => ({
      windowWidth: 390,
      windowHeight: 844,
      screenHeight: 844,
      safeArea: { top: 47, right: 390, bottom: 810, left: 0 },
    }),
    getAppBaseInfo: () => ({ language: 'zh_CN' }),
    onWindowResize() {},
    offWindowResize() {},
  };
  const page = executePage(output, 'pages/index/index', wx);
  const nodes = allNodes(page.data.tree);
  const info = nodes.find((node) => node.testID === 'info');
  assert.ok(info, 'info text rendered');
  const text = (node) => (node.children ?? []).map((child) => child.text ?? text(child)).join('');
  assert.match(text(info), /PawTest/);
  assert.match(text(info), /:front:granted:false:denied$/, 'public media constants survive the all-imports bundle');
  const image = nodes.find((node) => node.testID === 'ximg');
  assert.equal(image.attributes.mode, 'aspectFit');
  const icon = nodes.find((node) => node.testID === 'icon');
  assert.match(icon.style, /data:image\/svg\+xml;base64,/);
  const picker = nodes.find((node) => node.testID === 'date');
  assert.equal(picker.type, 'picker');
  assert.equal(picker.attributes.value, '2025-05-10');
  assert.equal(picker.attributes.start, '2025-01-01');
  assert.equal(picker.attributes.end, '2025-12-31');
  const template = await readFile(join(output, 'templates/node.wxml'), 'utf8');
  assert.match(
    template,
    /<picker [^>]+bindchange="onWeappEvent" bindcancel="onWeappEvent"><view>\{\{node\.attributes\.value\}\}<\/view><\/picker>/,
  );
  const patches: any[] = [];
  page.setData = (patch, callback) => {
    patches.push(patch);
    callback?.();
  };
  const chooseDate = (value) =>
    page.onWeappEvent({ type: 'change', currentTarget: { dataset: { nodeId: String(picker.id) } }, detail: { value } });
  chooseDate('2025-02-30');
  chooseDate('2026-01-01');
  assert.equal(patches.length, 0);
  chooseDate('2025-07-21');
  assert.ok(Object.values<any>(patches[0]).some((attributes) => attributes.value === '2025-07-21'));
});

test('a lucide-react-native style package renders svg paths through the shim', async (t) => {
  const { cwd, configFile } = await fixture(
    t,
    {
      'node_modules/lucide-fake/package.json': '{"name":"lucide-fake","main":"index.js","type":"module"}',
      'node_modules/lucide-fake/index.js': `
      import { forwardRef, createElement } from 'react';
      import Svg, { Path, Circle } from 'react-native-svg';
      const iconNode = [['path', { d: 'M12 5v14', key: 'p' }], ['circle', { cx: 12, cy: 12, r: 10, key: 'c' }]];
      const tags = { path: Path, circle: Circle };
      export const Activity = forwardRef(function Activity({ color = 'currentColor', size = 24, strokeWidth = 2 }, ref) {
        return createElement(Svg, { width: size, height: size, viewBox: '0 0 24 24', color, testID: 'lucide' },
          iconNode.map(([tag, props]) => createElement(tags[tag], { ...props, stroke: 'currentColor', strokeWidth })));
      });
    `,
      'App.tsx': `
      import { View } from 'react-native';
      import { Activity } from 'lucide-fake';
      export default function App(){ return <View><Activity color="#ff0000" size={24} /></View> }
    `,
    },
    'export default { pages: { "pages/index/index": "./App.tsx" } };',
  );
  await run(process.execPath, [cli, configFile]);
  const page = executePage(join(cwd, 'dist-weapp'), 'pages/index/index', {});
  const icon = allNodes(page.data.tree).find((node) => node.testID === 'lucide');
  assert.ok(icon);
  const match = /base64,([^")]+)/.exec(icon.style);
  assert.ok(match);
  const binary = atob(match[1]);
  const xml = new TextDecoder().decode(Uint8Array.from(binary, (char) => char.charCodeAt(0)));
  assert.match(xml, /d="M12 5v14"/);
  assert.match(xml, /stroke="#ff0000"/);
});

test('shims can be disabled and user alias wins', async (t) => {
  const base = {
    'App.tsx':
      'import * as Haptics from "expo-haptics"; export default function App(){ return <span>{String(Haptics.ImpactFeedbackStyle.Light)}</span> }',
  };
  const off = await fixture(t, base, 'export default { pages: { "pages/index/index": "./App.tsx" }, shims: false };');
  const offResult = await run(process.execPath, [cli, off.configFile]).then(
    () => null,
    (error: any) => error,
  );
  assert.ok(offResult, 'shims:false build should fail');
  assert.match(`${offResult.stderr}`, /alias.*exclude/);

  const oneOff = await fixture(
    t,
    {
      'App.tsx':
        'import { Image } from "expo-image"; import * as Haptics from "expo-haptics"; export default function App(){ return <Image source={{uri:"x"}} /> }',
    },
    'export default { pages: { "pages/index/index": "./App.tsx" }, shims: { "expo-image": false } };',
  );
  const oneResult = await run(process.execPath, [cli, oneOff.configFile]).then(
    () => null,
    (error: any) => error,
  );
  assert.ok(oneResult, 'expo-image disabled build should fail');
  assert.match(`${oneResult.stderr}`, /expo-image/);

  const aliased = await fixture(
    t,
    {
      'App.tsx':
        'import { custom } from "expo-haptics"; import { Text } from "react-native"; export default function App(){ return <Text testID="v">{custom}</Text> }',
      'custom-haptics.js': 'export const custom = "user-alias-wins";',
    },
    'export default { pages: { "pages/index/index": "./App.tsx" }, alias: { "expo-haptics": "./custom-haptics.js" } };',
  );
  await run(process.execPath, [cli, aliased.configFile]);
  const page = executePage(join(aliased.cwd, 'dist-weapp'), 'pages/index/index', {});
  const node = allNodes(page.data.tree).find((item) => item.testID === 'v');
  assert.equal((node.children ?? []).map((child) => child.text).join(''), 'user-alias-wins');
});

test('default excludes stub expo-widgets and @expo/ui subpaths', async (t) => {
  const { cwd, configFile } = await fixture(
    t,
    {
      'App.tsx': `
      import widgets from 'expo-widgets';
      import { swiftUIThing } from '@expo/ui/swift-ui';
      import { View, Text, Pressable } from 'react-native';
      export default function App(){
        return <View><Pressable testID="call" onPress={() => widgets()}><Text>call</Text></Pressable><Text testID="ok">built</Text></View>;
      }
    `,
    },
    'export default { pages: { "pages/index/index": "./App.tsx" } };',
  );
  await run(process.execPath, [cli, configFile]);
  const page = executePage(join(cwd, 'dist-weapp'), 'pages/index/index', {});
  assert.ok(allNodes(page.data.tree).find((node) => node.testID === 'ok'));
  const button = allNodes(page.data.tree).find((node) => node.testID === 'call');
  assert.throws(
    () =>
      page.onWeappEvent({
        type: 'tap',
        currentTarget: { dataset: { nodeId: String(button.id) } },
        detail: {},
        timeStamp: 1,
      }),
    /expo-widgets is excluded/,
  );
});

test('expoConfig resolution order: app.json config dir, parent dir, explicit override', async (t) => {
  const page =
    'import Constants from "expo-constants"; import { Text } from "react-native"; export default function App(){ return <Text testID="v">{Constants.expoConfig?.name ?? "none"}</Text> }';
  const own = await fixture(
    t,
    { 'App.tsx': page, 'app.json': '{"expo":{"name":"OwnDir"}}' },
    'export default { pages: { "pages/index/index": "./App.tsx" } };',
  );
  await run(process.execPath, [cli, own.configFile]);
  let node = allNodes(executePage(join(own.cwd, 'dist-weapp'), 'pages/index/index', {}).data.tree).find(
    (item) => item.testID === 'v',
  );
  assert.equal((node.children ?? []).map((child) => child.text).join(''), 'OwnDir');

  const parent = await fixture(
    t,
    { 'app.json': '{"expo":{"name":"ParentDir"}}', 'sub/App.tsx': page },
    'export default { pages: { "pages/index/index": "./sub/App.tsx" } };',
  );
  await rm(join(parent.cwd, 'app.json'));
  await writeFile(
    join(parent.cwd, 'weapp.config.mjs'),
    'export default { pages: { "pages/index/index": "./sub/App.tsx" } };',
  );
  await mkdir(join(parent.cwd, 'cfg'), { recursive: true });
  // config lives in cfg/, parent has app.json
  await writeFile(join(parent.cwd, 'app.json'), '{"expo":{"name":"ParentDir"}}');
  await writeFile(
    join(parent.cwd, 'cfg/config.mjs'),
    'export default { pages: { "pages/index/index": "../sub/App.tsx" } };',
  );
  await run(process.execPath, [cli, join(parent.cwd, 'cfg/config.mjs')]);
  node = allNodes(executePage(join(parent.cwd, 'cfg/dist-weapp'), 'pages/index/index', {}).data.tree).find(
    (item) => item.testID === 'v',
  );
  assert.equal((node.children ?? []).map((child) => child.text).join(''), 'ParentDir');

  const override = await fixture(
    t,
    { 'App.tsx': page, 'app.json': '{"expo":{"name":"Ignored"}}' },
    'export default { pages: { "pages/index/index": "./App.tsx" }, expoConfig: { name: "Override" } };',
  );
  await run(process.execPath, [cli, override.configFile]);
  node = allNodes(executePage(join(override.cwd, 'dist-weapp'), 'pages/index/index', {}).data.tree).find(
    (item) => item.testID === 'v',
  );
  assert.equal((node.children ?? []).map((child) => child.text).join(''), 'Override');

  for (const [source, expected] of [
    ['{"expo":{"name":"Wrapped"}}', 'Wrapped'],
    ['{"name":"Flat"}', 'Flat'],
  ]) {
    const explicit = await fixture(
      t,
      { 'App.tsx': page, 'custom.json': source },
      'export default { pages: { "pages/index/index": "./App.tsx" }, expoConfig: "custom.json" };',
    );
    await run(process.execPath, [cli, explicit.configFile]);
    node = allNodes(executePage(join(explicit.cwd, 'dist-weapp'), 'pages/index/index', {}).data.tree).find(
      (item) => item.testID === 'v',
    );
    assert.equal((node.children ?? []).map((child) => child.text).join(''), expected);
  }
  const invalid = await fixture(
    t,
    { 'App.tsx': page, 'custom.json': 'null' },
    'export default { pages: { "pages/index/index": "./App.tsx" }, expoConfig: "custom.json" };',
  );
  await assert.rejects(
    run(process.execPath, [cli, invalid.configFile]),
    /expoConfig JSON must contain an Expo configuration object/,
  );
});

test('dynamic Expo configuration warns unless expoConfig is explicitly supplied', async (t) => {
  const files = {
    'App.tsx': 'export default function App() { return null; }',
    'app.json': '{"expo":{"name":"Static"}}',
    'app.config.js': 'throw new Error("dynamic config must not be executed");',
  };
  const automatic = await fixture(t, files, 'export default { pages: { "pages/index/index": "./App.tsx" } };');
  const result = await run(process.execPath, [cli, automatic.configFile]);
  assert.match(result.stderr, /Dynamic Expo configuration is not loaded automatically/);
  assert.doesNotMatch(result.stderr, /dynamic config must not be executed/);

  const explicit = await fixture(
    t,
    files,
    'export default { pages: { "pages/index/index": "./App.tsx" }, expoConfig: { name: "Explicit" } };',
  );
  const explicitResult = await run(process.execPath, [cli, explicit.configFile]);
  assert.doesNotMatch(explicitResult.stderr, /Dynamic Expo configuration/);
});

test('expo-file-system legacy subpath uses the WeChat file system shim', { timeout: 10000 }, async (t) => {
  const { cwd, configFile } = await fixture(
    t,
    {
      'App.tsx': `
      import { useState } from 'react';
      import { View, Text, Pressable } from 'react-native';
      import { documentDirectory, readAsStringAsync, writeAsStringAsync } from 'expo-file-system/legacy';
      export default function App() {
        const [value, setValue] = useState('waiting');
        async function save() {
          const file = documentDirectory + 'example.txt';
          await writeAsStringAsync(file, 'saved');
          setValue(await readAsStringAsync(file));
        }
        return <View><Text testID="value">{value}</Text><Pressable testID="save" onPress={save}><Text>save</Text></Pressable></View>;
      }
    `,
    },
    'export default { pages: { "pages/index/index": "./App.tsx" } };',
  );
  const result = await run(process.execPath, [cli, configFile]);
  assert.match(result.stderr, /Compatibility shims resolved: expo-file-system\/legacy/);
  const files = new Map<any, any>();
  const wx = {
    env: { USER_DATA_PATH: 'wxfile://usr' },
    getFileSystemManager: () => ({
      writeFileSync: (path, contents) => files.set(path, contents),
      readFileSync: (path) => files.get(path),
    }),
  };
  const page = executePage(join(cwd, 'dist-weapp'), 'pages/index/index', wx);
  const button = allNodes(page.data.tree).find((node) => node.testID === 'save');
  const update = new Promise<void>((resolve) => {
    page.setData = (change, callback) => {
      callback?.();
      resolve(change);
    };
  });
  page.onWeappEvent({
    type: 'tap',
    currentTarget: { dataset: { nodeId: String(button.id) } },
    detail: {},
    timeStamp: 1,
  });
  const change = await update;
  assert.equal(files.get('wxfile://usr/example.txt'), 'saved');
  assert.match(JSON.stringify(change), /saved/);
});

test(
  'compiled AV and SDK Video surfaces preserve native event state and Web isolation',
  { timeout: 15000 },
  async (t) => {
    const { cwd, configFile } = await fixture(
      t,
      {
        'App.tsx': `
      import { useEffect, useRef, useState } from 'react';
      import { View, Text, Button } from 'react-native';
      import { useEvent } from 'expo';
      import { Video, Audio, ResizeMode, VideoFullscreenUpdate } from 'expo-av';
      import { VideoView, useVideoPlayer, isPictureInPictureSupported } from 'expo-video';
      export default function App() {
        const player = useVideoPlayer('https://example.test/video.mp4', player => { player.loop = true; player.play(); });
        const playing = useEvent(player, 'playingChange', { isPlaying: player.playing });
        const legacy = useRef(null);
        const [count, setCount] = useState(0);
        useEffect(() => {
          const probe = typeof getApp === 'function' ? getApp() : globalThis.__VIDEO_TEST__;
          Object.assign(probe, { player, legacy: legacy.current, Sound: Audio.Sound, ResizeMode, VideoFullscreenUpdate, isPictureInPictureSupported });
          probe.onMounted?.();
        }, []);
        return <View>
          <VideoView player={player} testID="sdk-video" style={{ width: 240, height: 140 }} />
          <Text testID="playing">{String(playing.isPlaying)}</Text>
          <Video ref={legacy} source={{ uri: 'https://example.test/legacy.mp4' }} testID="legacy-video" useNativeControls />
          <Button testID="counter" title={'Count: ' + count} onPress={() => setCount(count + 1)} />
        </View>;
      }
    `,
        'Empty.tsx': 'export default function Empty() { return null; }',
      },
      'export default { pages: { "pages/index/index": "./App.tsx", "pages/empty/index": "./Empty.tsx" }, web: true, define: { __RN_WEAPP_WEB__: false } };',
    );
    const result = await run(process.execPath, [cli, configFile]);
    assert.match(result.stderr, /expo-av/);
    assert.match(result.stderr, /expo-video/);
    const wxml = await readFile(join(cwd, 'dist-weapp/templates/node.wxml'), 'utf8');
    const videos = [...wxml.matchAll(/<video\s[^>]*>/g)];
    assert.equal(videos.length, 16);
    for (const [video] of videos) {
      assert.equal([...video.matchAll(/(?:^|\s)id="/g)].length, 1);
      assert.ok(video.includes(` id="{{node.attributes['id'] || node.testID}}"`));
      for (const event of [
        'loadedmetadata',
        'play',
        'pause',
        'ended',
        'timeupdate',
        'waiting',
        'error',
        'fullscreenchange',
        'seekcomplete',
      ])
        assert.ok(video.includes(` bind${event}="onWeappEvent"`));
      for (const attribute of [
        'src',
        'controls',
        'loop',
        'muted',
        'enable-system-pip',
        'show-background-playback-button',
      ])
        assert.ok(video.includes(` ${attribute}="{{node.attributes['${attribute}']}}"`));
    }
    const probe: any = {};
    const commands: any[] = [];
    const audioContexts: any[] = [];
    const native = {
      getAppBaseInfo: () => ({ SDKVersion: '3.0.0' }),
      getDeviceInfo: () => ({ platform: 'android' }),
      createInnerAudioContext(...args: any[]) {
        assert.equal(args.length, 0);
        const handlers = new Map<string, Function>();
        const audio: any = {
          currentTime: 0,
          duration: 5,
          buffered: 2,
          paused: true,
          volume: 1,
          loop: false,
          autoplay: false,
          startTime: 0,
          destroyed: false,
        };
        for (const type of [
          'Canplay',
          'Play',
          'Pause',
          'Stop',
          'Ended',
          'Waiting',
          'Seeking',
          'Seeked',
          'TimeUpdate',
          'Error',
        ]) {
          audio[`on${type}`] = (listener: Function) => handlers.set(type, listener);
          audio[`off${type}`] = (listener: Function) => {
            assert.equal(handlers.get(type), listener);
            handlers.delete(type);
          };
        }
        for (const method of ['play', 'pause', 'stop', 'seek'])
          audio[method] = (...values: any[]) => commands.push(['audio', method, ...values]);
        audio.destroy = () => {
          assert.equal(handlers.size, 0);
          audio.destroyed = true;
        };
        audio.emit = (type: string) => {
          if (type === 'Play') audio.paused = false;
          handlers.get(type)?.();
        };
        audioContexts.push(audio);
        return audio;
      },
      createVideoContext(...args: any[]) {
        assert.equal(args.length, 1);
        assert.match(args[0], /^rnw-video-/);
        return {
          play: () => commands.push(['play', args[0]]),
          pause: () => commands.push(['pause', args[0]]),
          seek: (position: any) => commands.push(['seek', position]),
          requestFullScreen: () => commands.push(['fullscreen']),
          exitFullScreen: () => commands.push(['exit']),
        };
      },
    };
    const page = executePage(join(cwd, 'dist-weapp'), 'pages/index/index', native, probe);
    t.after(() => page.onUnload());
    const node = (id: string) => allNodes(page.data.tree).find((node) => node.testID === id);
    const event = (target: any, type: string, detail: any = {}) =>
      page.onWeappEvent({ type, detail, currentTarget: { dataset: { nodeId: target.id } } });
    const sdk = node('sdk-video');
    const legacy = node('legacy-video');
    assert.equal(sdk.type, 'video');
    assert.equal(sdk.attributes['enable-system-pip'], false);
    assert.equal(sdk.attributes['show-background-playback-button'], false);
    assert.equal(commands.length, 0);
    event(sdk, 'loadedmetadata', { width: 100, height: 50, duration: 9.5 });
    assert.equal(commands[0][0], 'play');
    assert.equal(commands[0][1], sdk.attributes.id);
    assert.equal(runInNewContext("node.attributes['id'] || node.testID", { node: sdk }), commands[0][1]);
    assert.equal(probe.player.playing, false);
    assert.equal(probe.player.status, 'loading');
    event(sdk, 'play');
    assert.equal(probe.player.playing, true);
    assert.equal(probe.player.status, 'readyToPlay');
    event(sdk, 'timeupdate', { currentTime: 1.25, duration: 9.5 });
    assert.equal(probe.player.currentTime, 1.25);
    assert.equal(probe.player.bufferedPosition, -1);
    event(legacy, 'loadedmetadata', { width: 100, height: 50, duration: 4.5 });
    let settled = false;
    const play = probe.legacy.playAsync().then((status: any) => {
      settled = true;
      return status;
    });
    await Promise.resolve();
    assert.equal(settled, false);
    event(legacy, 'play');
    const status = await play;
    assert.equal(status.durationMillis, 4500);
    assert.equal(status.isPlaying, true);
    const seek = probe.legacy.setPositionAsync(2000);
    assert.deepEqual(commands.at(-1), ['seek', 2]);
    event(legacy, 'seekcomplete', { position: 1850 });
    assert.equal((await seek).positionMillis, 1850);
    assert.equal(probe.ResizeMode.STRETCH, 'stretch');
    assert.equal(probe.VideoFullscreenUpdate.PLAYER_DID_DISMISS, 3);
    assert.equal(probe.isPictureInPictureSupported(), false);
    assert.equal(typeof probe.Sound.createAsync, 'function');
    const sound = new probe.Sound();
    let audioLoaded = false;
    const loadingAudio = sound.loadAsync({ uri: 'https://example.test/audio.mp3' }).then((status: any) => {
      audioLoaded = true;
      return status;
    });
    const audio = audioContexts[0];
    await Promise.resolve();
    assert.equal(audioLoaded, false);
    assert.equal(audio.src, 'https://example.test/audio.mp3');
    audio.emit('Canplay');
    assert.equal((await loadingAudio).durationMillis, 5000);
    const playingAudio = sound.playAsync();
    assert.deepEqual(commands.at(-1), ['audio', 'play']);
    audio.emit('Play');
    assert.equal((await playingAudio).isPlaying, true);
    const seekingAudio = sound.setPositionAsync(2000);
    assert.deepEqual(commands.at(-1), ['audio', 'seek', 2]);
    audio.currentTime = 1.875;
    audio.emit('Seeked');
    assert.equal((await seekingAudio).positionMillis, 1875);
    await sound.unloadAsync();
    assert.equal(audio.destroyed, true);
    page.onUnload();

    const web = join(cwd, 'dist-web');
    const dom = new JSDOM(await readFile(join(web, 'index.html'), 'utf8'), {
      runScripts: 'outside-only',
      url: 'http://localhost/',
    });
    const { window } = dom;
    t.after(() => {
      window.__RN_WEAPP__?.navigate('pages/empty/index');
      window.close();
    });
    const browser: any = {};
    const mounted = new Promise<void>((resolve) => {
      browser.onMounted = resolve;
    });
    let nativeCalls = 0;
    Object.assign(window, {
      __VIDEO_TEST__: browser,
      wx: {
        createVideoContext() {
          nativeCalls++;
          throw new Error('Unexpected wx video access');
        },
        createInnerAudioContext() {
          nativeCalls++;
          throw new Error('Unexpected wx audio access');
        },
      },
    });
    const plays: any[] = [];
    window.HTMLMediaElement.prototype.play = function () {
      plays.push(this);
      return Promise.resolve();
    };
    window.HTMLMediaElement.prototype.pause = function () {};
    window.eval(await readFile(join(web, 'app.js'), 'utf8'));
    await mounted;
    window.wx.getAppBaseInfo = () => {
      nativeCalls++;
      throw new Error('Unexpected wx version access');
    };
    const el = window.document.querySelector('[data-testid="sdk-video"]') as HTMLVideoElement;
    assert.equal(el.tagName, 'VIDEO');
    Object.defineProperties(el, {
      duration: { value: 8, configurable: true },
      videoWidth: { value: 120 },
      videoHeight: { value: 80 },
    });
    el.dispatchEvent(new window.Event('loadedmetadata'));
    assert.equal(plays.length, 1);
    assert.equal(browser.player.playing, false);
    el.dispatchEvent(new window.Event('play'));
    assert.equal(browser.player.playing, true);
    el.currentTime = 2.5;
    el.dispatchEvent(new window.Event('timeupdate'));
    assert.equal(browser.player.currentTime, 2.5);
    const rendered = new Promise<void>((resolve) => {
      const observer = new window.MutationObserver(() => {
        if (window.document.querySelector('[data-testid="counter"]').textContent === 'Count: 1') {
          observer.disconnect();
          resolve();
        }
      });
      observer.observe(window.document.body, { childList: true, subtree: true, characterData: true });
      t.after(() => observer.disconnect());
    });
    (window.document.querySelector('[data-testid="counter"]') as HTMLButtonElement).click();
    await rendered;
    await assert.rejects(
      browser.Sound.createAsync({ uri: 'https://example.test/a.mp3' }, {}, null, false),
      (error: any) => error.code === 'ERR_AV_UNAVAILABLE' && /Web/.test(error.message),
    );
    assert.equal(nativeCalls, 0);
  },
);
