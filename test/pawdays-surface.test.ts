import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { cp, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { runInNewContext } from 'node:vm';

const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url));
const fixtureDir = fileURLToPath(new URL('./fixtures/pawdays-surface/', import.meta.url));
const run = promisify(execFile);

function clone(value?): any {
  return value == null ? value : JSON.parse(JSON.stringify(value));
}
function applyPatch(target?, patch?): any {
  for (const [path, value] of Object.entries<any>(patch)) {
    const parts = path.match(/\w+/g) ?? [];
    const prop = parts.pop();
    if (!prop) continue;
    let container = target.data;
    for (const part of parts) container = container[part];
    container[prop] = clone(value);
  }
}

function createWxMock(): any {
  const calls: any[] = [];
  const storage = new Map<any, any>();
  const record =
    (api) =>
    (options: any = {}) => {
      calls.push({ api, options: clone(options) ?? options });
      options.success?.({ errMsg: 'ok' });
      options.complete?.({ errMsg: 'ok' });
    };
  const info = {
    windowWidth: 390,
    windowHeight: 844,
    screenWidth: 390,
    screenHeight: 844,
    statusBarHeight: 47,
    pixelRatio: 3,
    safeArea: { top: 47, right: 390, bottom: 810, left: 0 },
  };
  return {
    __calls: calls,
    env: { USER_DATA_PATH: 'wxfile://usr' },
    getWindowInfo: () => ({ ...info, safeArea: { ...info.safeArea } }),
    getSystemInfoSync: () => ({ ...info, safeArea: { ...info.safeArea } }),
    getAppBaseInfo: () => ({ language: 'en_US', version: '1.0.0', SDKVersion: '3.8.0', platform: 'devtools' }),
    getLaunchOptionsSync: () => ({ path: '', query: {}, scene: 1001 }),
    setStorageSync(key, value) {
      storage.set(String(key), value);
    },
    getStorageSync(key) {
      return storage.has(String(key)) ? storage.get(String(key)) : '';
    },
    removeStorageSync(key) {
      storage.delete(String(key));
    },
    getStorageInfoSync() {
      return { keys: [...storage.keys()], currentSize: 0, limitSize: 10 * 1024 * 1024 };
    },
    loadFontFace(options) {
      calls.push({ api: 'loadFontFace', options: { family: options?.family } });
      queueMicrotask(() => options?.success?.({ errMsg: 'ok' }));
    },
    vibrateShort(options) {
      calls.push({ api: 'vibrateShort', options: clone(options) });
      options?.success?.({ errMsg: 'ok' });
    },
    vibrateLong(options) {
      calls.push({ api: 'vibrateLong', options: clone(options) });
      options?.success?.({ errMsg: 'ok' });
    },
    setNavigationBarTitle: record('setNavigationBarTitle'),
    setNavigationBarColor: record('setNavigationBarColor'),
    setBackgroundColor: record('setBackgroundColor'),
    navigateTo: record('navigateTo'),
    redirectTo: record('redirectTo'),
    reLaunch: record('reLaunch'),
    switchTab: record('switchTab'),
    navigateBack: record('navigateBack'),
    onWindowResize() {},
    offWindowResize() {},
  };
}

async function mountRoute(output?, route?, { query = {}, timeout = 450 } = {}): Promise<any> {
  const wx = createWxMock();
  const modules = new Map<any, any>();
  const errors = { sync: [] as any[], async: [] as any[], caught: [] as any[] };
  const unhandled = (error: any) => errors.async.push(error instanceof Error ? error : new Error(String(error)));
  process.on('unhandledRejection', unhandled);
  let pageDef;
  let componentDef;
  const pages: any[] = [];

  function loadCjs(path?): any {
    const filename = resolve(path);
    if (modules.has(filename)) return modules.get(filename).exports;
    const module = { exports: {} };
    modules.set(filename, module);
    const localRequire = (id) => {
      if (!id.startsWith('.')) throw new Error(`unsupported external require in built bundle: ${id}`);
      return loadCjs(resolve(dirname(filename), id));
    };
    runInNewContext(
      readFileSync(filename, 'utf8'),
      {
        module,
        exports: module.exports,
        require: localRequire,
        Page(definition) {
          pageDef = definition;
        },
        Component(definition) {
          componentDef = definition;
        },
        App() {},
        getApp: () => ({}),
        getCurrentPages: () => pages,
        console: { ...console, error: (error: any) => errors.caught.push(error) },
        wx,
        setTimeout,
        clearTimeout,
        setInterval,
        clearInterval,
        queueMicrotask,
        URL,
        TextEncoder,
        TextDecoder,
        atob,
        btoa,
        fetch: () => Promise.reject(new Error('network unavailable in pawdays-surface test')),
      },
      { filename },
    );
    return module.exports;
  }

  function selectorQuery(): any {
    return {
      select() {
        return this;
      },
      selectAll() {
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

  try {
    loadCjs(join(output, 'components/rn-segment/index.js'));
    loadCjs(join(output, `${route}.js`));
    assert.ok(pageDef, `No Page() definition registered for ${route}`);
    assert.ok(componentDef, 'No Component() definition registered for rn-segment');

    const instances = new Map<any, any>();
    let page;
    let syncing = false;
    let syncAgain = false;
    function walkSegments(tree, entered = new Set<any>()): any {
      for (const node of tree ?? []) {
        walkSegments(node.children ?? [], entered);
        if (!node.segment) continue;
        const instance = instances.get(node.id) ?? createSegment(node.id);
        if (instance && !entered.has(node.id)) {
          entered.add(node.id);
          walkSegments(instance.data.tree ?? [], entered);
        }
      }
    }
    function requestSync(): any {
      if (!page) return;
      if (syncing) {
        syncAgain = true;
        return;
      }
      syncing = true;
      do {
        syncAgain = false;
        walkSegments(page.data.tree ?? []);
      } while (syncAgain);
      syncing = false;
    }
    function makeSetData(instance?): any {
      return function setData(this: any, change?: any, callback?: any): any {
        applyPatch(this, change);
        this.__dirty = true;
        requestSync();
        if (callback) queueMicrotask(() => callback.call(this));
      };
    }
    function createSegment(id?): any {
      const instance = {
        ...componentDef.methods,
        properties: { segment: id },
        data: { tree: [] },
        __dirty: false,
        createSelectorQuery: selectorQuery,
        setData: null,
      };
      instance.setData = makeSetData(instance);
      instances.set(id, instance);
      componentDef.lifetimes?.attached?.call(instance);
      return instance;
    }
    page = {
      ...pageDef,
      data: { tree: [] },
      __dirty: false,
      createSelectorQuery: selectorQuery,
      setData: null,
    };
    page.setData = makeSetData(page);
    pages.push(page);
    page.onLoad(query);
    page.onShow?.();

    const started = Date.now();
    let cleanPolls = 0;
    while (Date.now() - started < timeout) {
      requestSync();
      const dirty = page.__dirty || [...instances.values()].some((instance) => instance.__dirty);
      page.__dirty = false;
      for (const instance of instances.values()) instance.__dirty = false;
      if (!dirty && Date.now() - started >= 80) cleanPolls += 1;
      else cleanPolls = 0;
      if (cleanPolls >= 2) break;
      await new Promise((resolvePromise) => setTimeout(resolvePromise, 8));
    }
    requestSync();
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 0));
    process.off('unhandledRejection', unhandled);

    function childrenOf(node?): any {
      return node?.segment ? (instances.get(node.id)?.data.tree ?? []) : (node?.children ?? []);
    }
    const all: any[] = [];
    const textParts: any[] = [];
    function collect(tree?): any {
      for (const node of tree ?? []) {
        all.push(node);
        if (node.text) textParts.push(node.text);
        collect(childrenOf(node));
      }
    }
    function refresh(): any {
      all.length = 0;
      textParts.length = 0;
      collect(page.data.tree);
    }
    function findPath(predicate?: any, tree = page.data.tree, path: any[] = []): any {
      for (const node of tree ?? []) {
        const next = [...path, node];
        if (predicate(node)) return next;
        const found = findPath(predicate, childrenOf(node), next);
        if (found) return found;
      }
      return null;
    }
    return {
      page,
      wx,
      errors,
      instances,
      requestSync,
      count() {
        refresh();
        return all.length;
      },
      text() {
        refresh();
        return textParts.join(' ').replace(/\s+/g, ' ').trim();
      },
      findTestID(testID) {
        refresh();
        return all.find((node) => node.testID === testID);
      },
      findPath,
      tapPath(path, timeStamp = 1): any {
        for (const node of [...path].reverse()) {
          page.onWeappEvent({
            type: 'tap',
            currentTarget: { dataset: { nodeId: String(node.id) } },
            detail: { x: 1, y: 1 },
            timeStamp,
          });
        }
      },
      async settle(ms = 40): Promise<any> {
        await new Promise((resolvePromise) => setTimeout(resolvePromise, ms));
        requestSync();
      },
    };
  } catch (error) {
    process.off('unhandledRejection', unhandled);
    errors.sync.push(error);
    return {
      page: null,
      wx,
      errors,
      instances: new Map<any, any>(),
      requestSync() {},
      count: () => 0,
      text: () => '',
      findTestID: () => undefined,
      findPath: () => null,
      tapPath() {},
      async settle() {},
    };
  }
}

test('pawdays surface: expo-router dependency surface builds, mounts, and navigates without shims in the app', async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), 'react-native-weapp-pawdays-surface-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  await cp(fixtureDir, cwd, { recursive: true });
  await writeFile(
    join(cwd, 'weapp.config.mjs'),
    `export default {
  router: { appDir: './app', initialRoute: '/' },
  alias: { '@': '.' },
  window: { navigationStyle: 'custom' },
};
`,
  );

  const started = Date.now();
  const build = await run(process.execPath, [cli, join(cwd, 'weapp.config.mjs')]);
  assert.ok(Date.now() - started < 30_000, 'fixture build and mount runtime stays below 30s');
  const buildOutput = `${build.stdout}\n${build.stderr}`;
  assert.doesNotMatch(buildOutput, /missing export|shimmed export|IMPORT_IS_UNDEFINED|MISSING_EXPORT|SHIMMED_EXPORT/i);

  const output = join(cwd, 'dist-weapp');
  const compatibility = JSON.parse(await readFile(join(output, 'compatibility-report.json'), 'utf8'));
  assert.deepEqual(compatibility.missingExports, []);
  assert.ok(compatibility.shims.includes('expo-router'));
  const appJson = JSON.parse(await readFile(join(output, 'app.json'), 'utf8'));
  assert.deepEqual(appJson.pages, [
    'pages/index/index',
    'pages/more/index',
    'pages/redirect/index',
    'pages/detail/_id_',
  ]);
  // Fonts are inlined as base64 data URIs (wx.loadFontFace rejects package paths).
  const scanJs = async (dir) => {
    let text = '';
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) text += await scanJs(path);
      else if (entry.name.endsWith('.js')) text += await readFile(path, 'utf8');
    }
    return text;
  };
  assert.ok((await scanJs(output)).includes('data:font/ttf;base64,'), 'surface.ttf inlined as data URI');

  const home = await mountRoute(output, 'pages/index/index');
  assert.deepEqual(home.errors.sync.map(String), []);
  assert.deepEqual(home.errors.async.map(String), []);
  assert.equal(home.errors.caught.length, 1);
  assert.equal(home.errors.caught[0].code, 'ERR_IMAGE_PICKER_UNAVAILABLE');
  assert.match(home.errors.caught[0].message, /library read access/);
  assert.ok(home.findTestID('surface-media-error'), 'media error boundary preserves the rest of the page');
  assert.equal(home.findTestID('surface-media-permission'), undefined, 'library read permission is not fabricated');
  assert.ok(home.count() > 10, `home rendered ${home.count()} nodes`);
  assert.ok(home.findTestID('surface-gradient'), 'expo-linear-gradient rendered');
  assert.ok(home.findTestID('surface-image'), 'expo-image rendered');
  assert.ok(home.findTestID('surface-icon'), 'lucide-style forwardRef svg icon rendered');
  assert.equal(home.findTestID('surface-date')?.attributes.value, '2025-05-10', 'date picker rendered');
  const summary = home.findTestID('surface-summary');
  assert.ok(summary, 'dependency-surface summary rendered');
  const text = home.text();
  for (const expected of [
    'PawdaysSurface',
    'en-US',
    'weapp',
    'font:true',
    'inset:47',
    'state:active',
    'asset:',
    'cache:true',
    'format:jpeg',
    'media:Images',
    'link:weapp:///x',
    'alias:alias-directory-ok',
  ]) {
    assert.ok(text.includes(expected), `summary includes ${expected}: ${text}`);
  }
  assert.ok(
    home.wx.__calls.some((call) => call.api === 'loadFontFace' && call.options.family === 'SurfaceFont'),
    'useFonts calls wx.loadFontFace',
  );
  assert.ok(
    home.wx.__calls.some((call) => call.api === 'vibrateShort'),
    'expo-haptics reaches wx.vibrateShort',
  );

  const pushPath = home.findPath((node) => node.testID === 'push-object');
  assert.ok(pushPath, 'router.push object-form button found');
  home.tapPath(pushPath, 1);
  await home.settle();
  const navigate = home.wx.__calls.find((call) => call.api === 'navigateTo');
  assert.equal(navigate?.options?.url, '/pages/detail/_id_?id=abc&from=home');

  const tabPath = home.findPath((node) => node.testID === 'tab-more');
  assert.ok(tabPath, 'custom tab bar item found');
  home.tapPath(tabPath, 2);
  await home.settle();
  const relaunch = home.wx.__calls.find((call) => call.api === 'reLaunch');
  assert.equal(relaunch?.options?.url, '/pages/more/index');

  const detail = await mountRoute(output, 'pages/detail/_id_', { query: { id: 'abc', from: 'home' } });
  assert.deepEqual(detail.errors.sync.map(String), []);
  assert.deepEqual(detail.errors.async.map(String), []);
  assert.deepEqual(detail.errors.caught, []);
  assert.ok(detail.text().includes('{"id":"abc","from":"home"}'), detail.text());
  assert.ok(detail.text().includes('/detail/abc'), detail.text());

  const redirect = await mountRoute(output, 'pages/redirect/index');
  assert.deepEqual(redirect.errors.sync.map(String), []);
  assert.deepEqual(redirect.errors.async.map(String), []);
  assert.deepEqual(redirect.errors.caught, []);
  const redirectCall = redirect.wx.__calls.find((call) => call.api === 'redirectTo');
  assert.equal(redirectCall?.options?.url, '/pages/detail/_id_?id=abc&from=redirect');

  assert.ok(Date.now() - started < 30_000, 'fixture regression runtime stays below 30s');
});
