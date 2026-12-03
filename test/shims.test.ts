import assert from 'node:assert/strict';
import { createElement } from 'react';
import test from 'node:test';
import { mount, runDiscreteWork } from '../src/runtime/renderer.js';
import { base64ToBytes } from '../src/shims/base64.js';

function fakeWx(overrides = {}): any {
  const storage = new Map<any, any>();
  return {
    calls: [],
    storage,
    env: { USER_DATA_PATH: 'wxfile://usr' },
    vibrateShort(options) { this.calls.push(['vibrateShort', options.type]); },
    vibrateLong() { this.calls.push(['vibrateLong']); },
    loadFontFace(options) { this.calls.push(['loadFontFace', options.family, options.source]); options.success?.(); },
    setNavigationBarColor(options) { this.calls.push(['navColor', options]); },
    setBackgroundColor(options) { this.calls.push(['bgColor', options]); },
    getAppBaseInfo: () => ({ language: 'zh_CN', SDKVersion: '3.0.0' }),
    getWindowInfo: () => ({ windowWidth: 390, windowHeight: 844, screenHeight: 844, statusBarHeight: 47, safeArea: { top: 47, right: 390, bottom: 810, left: 0 } }),
    setStorageSync(key, value) { storage.set(key, value); },
    getStorageSync(key) { return storage.has(key) ? storage.get(key) : ''; },
    removeStorageSync(key) { storage.delete(key); },
    getStorageInfoSync() { return { keys: [...storage.keys()] }; },
    onWindowResize() {},
    offWindowResize() {},
    ...overrides,
  };
}

function withWx(wx?, fn?): any {
  const previous = globalThis.wx;
  globalThis.wx = wx;
  const restore = () => {
    if (previous === undefined) delete globalThis.wx;
    else globalThis.wx = previous;
  };
  try {
    const result = fn();
    if (result && typeof result.then === 'function') return result.finally(restore);
    restore();
    return result;
  } catch (error) {
    restore();
    throw error;
  }
}

function mountTree(element?): any {
  let tree: any[] = [];
  mount(element, (next) => { tree = next; });
  return tree;
}
function allNodes(tree?): any {
  const out: any[] = [];
  const walk = (node) => {
    out.push(node);
    for (const child of node.children ?? []) walk(child);
  };
  for (const node of tree) walk(node);
  return out;
}
function find(node?, testID?): any {
  if (node.testID === testID) return node;
  for (const child of node.children ?? []) {
    const found = find(child, testID);
    if (found) return found;
  }
  return null;
}
function decodeDataUri(style?): any {
  const match = /data:image\/svg\+xml;base64,([^")]+)/.exec(style);
  if (!match) return null;
  return new TextDecoder().decode(base64ToBytes(match[1]));
}

test('expo-clipboard resolves only after native success and reads current plain text', async () => {
  const clipboard = await import('../src/shims/expo-clipboard.js');
  const requests: any[] = [];
  await withWx({
    setClipboardData(options) { requests.push(['write', options]); },
    getClipboardData(options) { requests.push(['read', options]); },
  }, async () => {
    let settled = false;
    const write = clipboard.setStringAsync('剪贴板 café').then((result) => { settled = true; return result; });
    await Promise.resolve();
    assert.equal(settled, false);
    assert.equal(requests[0][0], 'write');
    assert.equal(requests[0][1].data, '剪贴板 café');
    requests[0][1].success({ errMsg: 'setClipboardData:ok' });
    assert.equal(await write, true);

    const read = clipboard.getStringAsync({ preferredFormat: clipboard.StringFormat.PLAIN_TEXT });
    requests[1][1].success({ data: 'external text' });
    assert.equal(await read, 'external text', 'no local cache substitutes for the system clipboard');
    const present = clipboard.hasStringAsync();
    requests[2][1].success({ data: ' ' });
    assert.equal(await present, true);
    const empty = clipboard.hasStringAsync();
    requests[3][1].success({ data: '' });
    assert.equal(await empty, false);
    const cleared = clipboard.setStringAsync('', { inputFormat: clipboard.StringFormat.PLAIN_TEXT, android: { isSensitive: false } });
    assert.equal(requests[4][1].data, '');
    requests[4][1].success();
    assert.equal(await cleared, true);
  });
});

test('expo-clipboard propagates native failures and rejects malformed success data', async () => {
  const clipboard = await import('../src/shims/expo-clipboard.js');
  const failure = { errMsg: 'clipboard permission denied' };
  await withWx({
    setClipboardData({ fail }) { fail(failure); },
    getClipboardData({ fail }) { fail(failure); },
  }, async () => {
    for (const operation of [() => clipboard.setStringAsync('text'), clipboard.getStringAsync, clipboard.hasStringAsync]) {
      await assert.rejects(operation(), (error) => error === failure);
    }
  });
  const thrown = new Error('native clipboard threw');
  await withWx({ setClipboardData() { throw thrown; }, getClipboardData() { throw thrown; } }, async () => {
    await assert.rejects(clipboard.setStringAsync('text'), (error) => error === thrown);
    await assert.rejects(clipboard.getStringAsync(), (error) => error === thrown);
  });
  for (const data of [undefined, null, 42, {}]) {
    await withWx({ getClipboardData({ success }) { queueMicrotask(() => success({ data })); } }, async () => {
      await assert.rejects(clipboard.getStringAsync(), /returned no text/);
      await assert.rejects(clipboard.hasStringAsync(), /returned no text/);
    });
  }
});

test('expo-clipboard fails closed without native APIs and in Web even when wx exists', async (t) => {
  const clipboard = await import('../src/shims/expo-clipboard.js');
  const previousWeb = globalThis.__RN_WEAPP_WEB__;
  t.after(() => {
    if (previousWeb === undefined) delete (globalThis as any).__RN_WEAPP_WEB__;
    else globalThis.__RN_WEAPP_WEB__ = previousWeb;
  });
  for (const api of [undefined, {}, { getClipboardData: true, setClipboardData: true }]) {
    await withWx(api, async () => {
      await assert.rejects(clipboard.getStringAsync(), { code: 'ERR_CLIPBOARD_UNAVAILABLE' });
      await assert.rejects(clipboard.hasStringAsync(), { code: 'ERR_CLIPBOARD_UNAVAILABLE' });
      await assert.rejects(clipboard.setStringAsync('text'), { code: 'ERR_CLIPBOARD_UNAVAILABLE' });
    });
  }
  globalThis.__RN_WEAPP_WEB__ = true;
  let accesses = 0;
  await withWx({ getClipboardData() { accesses++; }, setClipboardData() { accesses++; } }, async () => {
    await assert.rejects(clipboard.getStringAsync(), /Web preview/);
    await assert.rejects(clipboard.setStringAsync('text'), /Web preview/);
    await assert.rejects(clipboard.hasStringAsync(), /Web preview/);
    assert.equal(accesses, 0);
  });
});

test('expo-clipboard rejects formats and sensitive writes before accessing the clipboard', async () => {
  const clipboard = await import('../src/shims/expo-clipboard.js');
  let accesses = 0;
  await withWx({ getClipboardData() { accesses++; }, setClipboardData() { accesses++; } }, async () => {
    await assert.rejects(clipboard.getStringAsync({ preferredFormat: clipboard.StringFormat.HTML }), /only plain text/);
    await assert.rejects(clipboard.setStringAsync('<b>text</b>', { inputFormat: clipboard.StringFormat.HTML }), /only plain text/);
    await assert.rejects(clipboard.setStringAsync('secret', { android: { isSensitive: true } }), /sensitive clipboard protection/);
    await assert.rejects(clipboard.setStringAsync(42 as any), TypeError);
    assert.equal(accesses, 0);
  });
});

test('expo-clipboard exposes unsupported capabilities without simulating their success', async () => {
  const clipboard = await import('../src/shims/expo-clipboard.js');
  assert.deepEqual(clipboard.StringFormat, { PLAIN_TEXT: 'plainText', HTML: 'html' });
  assert.deepEqual(clipboard.ContentType, { PLAIN_TEXT: 'plain-text', HTML: 'html', IMAGE: 'image', URL: 'url' });
  for (const operation of [
    () => clipboard.getImageAsync({ format: 'png' }), () => clipboard.setImageAsync('encoded'), clipboard.hasImageAsync,
    clipboard.getUrlAsync, () => clipboard.setUrlAsync('https://example.test'), clipboard.hasUrlAsync,
  ]) await assert.rejects(operation(), { code: 'ERR_CLIPBOARD_UNAVAILABLE' });
  assert.throws(() => clipboard.setString('text'), /use setStringAsync/);
  let callbacks = 0;
  assert.throws(() => clipboard.addClipboardListener(() => { callbacks++; }), /subscriptions/);
  assert.equal(clipboard.isPasteButtonAvailable, false);
  assert.equal(clipboard.ClipboardPasteButton(), null);
  assert.equal(callbacks, 0);
  let removals = 0;
  clipboard.removeClipboardListener({ remove() { removals++; } });
  assert.equal(removals, 1);
  assert.equal(clipboard.default.setStringAsync, clipboard.setStringAsync);
});

test('expo-asset resolves module shapes and useAssets', async () => {
  const { Asset, useAssets }: any = await import('../src/shims/expo-asset.js');
  assert.equal(Asset.fromModule('https://x/a.png').uri, 'https://x/a.png');
  assert.equal(Asset.fromModule({ uri: 'u' }).localUri, 'u');
  assert.equal(Asset.fromModule({ uri: 'u.png', width: 20, height: 10 }).width, 20);
  assert.equal(Asset.fromModule(5).uri, '');
  assert.equal(Asset.fromURI('u2').downloaded, true);
  function Probe(): any {
    const [assets, error] = useAssets(['a.png']);
    assert.equal(error, undefined);
    return (createElement as any)('text', null, assets?.[0].name);
  }
  assert.equal(mountTree((createElement as any)(Probe))[0].children[0].text, 'a.png');
  await Asset.loadAsync(['x.png']);
});

test('expo-asset shares pending downloads and retries after HTTP and platform failures', async () => {
  const { Asset }: any = await import('../src/shims/expo-asset.js');
  const requests: any[] = [];
  const uri = 'https://example.test/a.png?variant=small';
  await withWx({ downloadFile: (request) => requests.push(request) }, async () => {
    for (const path of ['/assets/bundled.png', 'http://usr/logo.png', 'http://tmp/logo.png', 'wxfile://tmp/logo.png']) {
      const [asset] = await Asset.loadAsync(path);
      assert.equal(asset.localUri, path);
    }
    assert.equal(requests.length, 0);
    const first = Asset.fromURI(uri);
    const second = Asset.fromModule(uri);
    assert.equal(first.localUri, null);
    assert.equal(second.downloaded, false);
    assert.equal(second.type, 'png');
    const pending = [first.downloadAsync(), second.downloadAsync()];
    assert.equal(requests.length, 1);
    assert.equal(requests[0].url, uri);
    requests[0].success({ statusCode: 404, tempFilePath: 'wxfile://tmp/error' });
    await Promise.all(pending.map((promise) => assert.rejects(promise, /HTTP status 404/)));
    assert.equal(first.localUri, null);
    assert.equal(second.downloaded, false);

    const failed = first.downloadAsync();
    requests[1].fail({ errMsg: 'domain denied' });
    await assert.rejects(failed, /domain denied/);
    const missing = first.downloadAsync();
    requests[2].success({ statusCode: 200 });
    await assert.rejects(missing, /temporary file/);

    const retried = [first.downloadAsync(), second.downloadAsync()];
    requests[3].success({ statusCode: 200, tempFilePath: 'wxfile://tmp/logo' });
    assert.deepEqual(await Promise.all(retried), [first, second]);
    assert.equal(first.localUri, 'wxfile://tmp/logo');
    assert.equal(second.localUri, first.localUri);
    assert.equal(second.downloaded, true);
    assert.equal(await first.downloadAsync(), first);
    assert.equal(requests.length, 4);
  });
});

test('expo-font shares pending loads and retries a failed WeChat font', async () => {
  const font: any = await import('../src/shims/expo-font.js');
  const wx = fakeWx({ loadFontFace(options) { (this as any).calls.push(options); } });
  await withWx(wx, async () => {
    const first = font.loadAsync({ Nunito: 'https://fonts/x.ttf' });
    const second = font.loadAsync('Nunito', 'https://fonts/x.ttf');
    assert.equal(font.isLoading('Nunito'), true);
    assert.equal(font.isLoaded('Nunito'), false);
    await Promise.resolve();
    assert.equal(wx.calls.length, 1);
    const { family, source, global, scopes, fail } = wx.calls[0];
    assert.deepEqual([family, source, global, scopes], ['Nunito', 'url("https://fonts/x.ttf")', true, ['webview', 'native']]);
    fail({ errMsg: 'font download failed' });
    await Promise.all([first, second].map((result) => assert.rejects(result, /Nunito.*font download failed/)));
    assert.equal(font.isLoading('Nunito'), false);
    assert.equal(font.isLoaded('Nunito'), false);
    assert.deepEqual(font.getLoadedFonts(), []);

    const retry = font.loadAsync({ Nunito: { uri: 'https://fonts/x.ttf' } });
    await Promise.resolve();
    assert.equal(wx.calls.length, 2);
    wx.calls[1].success();
    await retry;
    assert.equal(font.isLoading('Nunito'), false);
    assert.equal(font.isLoaded('Nunito'), true);
    assert.deepEqual(font.getLoadedFonts(), ['Nunito']);
    await font.loadAsync('Nunito', 'https://fonts/x.ttf');
    assert.equal(wx.calls.length, 2);
    await font.unloadAsync('Nunito');
    assert.equal(font.isLoaded('Nunito'), false);
  });
});

test('expo-font useFonts reports a host error without marking the font loaded', async (t) => {
  const { useFonts, isLoaded }: any = await import('../src/shims/expo-font.js');
  const fontMap = { HookFont: 'https://fonts/x.ttf' };
  const wx = fakeWx({ loadFontFace({ fail }) { fail({ errMsg: 'invalid font' }); } });
  let state;
  function Probe(): any {
    state = useFonts(fontMap);
    return null;
  }

  await withWx(wx, async () => {
    const root = mount((createElement as any)(Probe), () => {});
    t.after(() => root.unmount());
    await new Promise<void>((resolve) => setImmediate(resolve));
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.equal(state[0], false);
    assert.match(state[1]?.message ?? '', /HookFont.*invalid font/);
    assert.equal(isLoaded('HookFont'), false);
  });
});

test('expo-font adds successful browser font faces and unloads its own registrations', async (t) => {
  const font: any = await import('../src/shims/expo-font.js');
  const external = { family: 'External' };
  const fonts: any = new Set([external]);
  const previousDocument = globalThis.document;
  const previousFontFace = globalThis.FontFace;
  class FontFace {
    family: any;
    source: any;
    constructor(family?: any, source?: any) {
      this.family = family;
      this.source = source;
    }
    async load(): Promise<any> {
      if (this.family === 'Broken') throw new Error('unsupported font data');
      return this;
    }
  }
  globalThis.document = { fonts } as any;
  globalThis.FontFace = FontFace as any;
  t.after(() => {
    if (previousDocument === undefined) delete (globalThis as any).document;
    else globalThis.document = previousDocument;
    if (previousFontFace === undefined) delete (globalThis as any).FontFace;
    else globalThis.FontFace = previousFontFace;
  });

  await withWx(undefined, async () => {
    const url = 'https://fonts/x.woff2';
    await assert.rejects(font.loadAsync('Broken', url), /Broken.*unsupported font data/);
    assert.deepEqual([...fonts], [external]);
    assert.equal(font.isLoaded('Broken'), false);
    await font.loadAsync('BrowserFont', url);
    assert.deepEqual([...fonts].map((face) => face.family), ['External', 'BrowserFont']);
    assert.equal([...fonts][1].source, 'url("https://fonts/x.woff2")');
    assert.deepEqual(font.getLoadedFonts(), ['BrowserFont']);
    await font.unloadAllAsync();
    assert.deepEqual([...fonts], [external]);
    assert.deepEqual(font.getLoadedFonts(), []);
  });
});

test('expo-haptics maps feedback to wx vibration calls', async () => {
  const haptics: any = await import('../src/shims/expo-haptics.js');
  const wx = fakeWx();
  await withWx(wx, async () => {
    await haptics.impactAsync(haptics.ImpactFeedbackStyle.Soft);
    await haptics.impactAsync(haptics.ImpactFeedbackStyle.Rigid);
    await haptics.impactAsync(haptics.ImpactFeedbackStyle.Medium);
    await haptics.notificationAsync(haptics.NotificationFeedbackType.Error);
    await haptics.selectionAsync();
  });
  assert.deepEqual(wx.calls, [
    ['vibrateShort', 'light'], ['vibrateShort', 'heavy'], ['vibrateShort', 'medium'], ['vibrateLong'], ['vibrateShort', 'light'],
  ]);
});

test('expo-localization derives tags and calendar', async () => {
  const loc: any = await import('../src/shims/expo-localization.js');
  await withWx(fakeWx(), async () => {
    const [locale] = loc.getLocales();
    assert.equal(locale.languageTag, 'zh-CN');
    assert.equal(locale.languageCode, 'zh');
    assert.equal(locale.regionCode, 'CN');
    assert.equal(locale.measurementSystem, 'metric');
    const [calendar] = loc.getCalendars();
    assert.equal(calendar.calendar, 'gregory');
    assert.equal(typeof calendar.uses24hourClock, 'boolean');
  });
});

test('expo-status-bar sets navigation bar colors and skips pure auto', async () => {
  const bar: any = await import('../src/shims/expo-status-bar.js');
  const wx = fakeWx();
  withWx(wx, () => {
    bar.setStatusBarStyle('light');
    bar.setStatusBarStyle('auto');
    bar.setStatusBarBackgroundColor('#ff0000');
  });
  assert.deepEqual(wx.calls, [
    ['navColor', { frontColor: '#ffffff', backgroundColor: '#000000' }],
    ['navColor', { frontColor: '#000000', backgroundColor: '#ff0000' }],
  ]);
});

test('expo-system-ui remembers and applies background color', async () => {
  const ui: any = await import('../src/shims/expo-system-ui.js');
  const wx = fakeWx();
  await withWx(wx, async () => {
    await ui.setBackgroundColorAsync('#123456');
    assert.equal(await ui.getBackgroundColorAsync(), '#123456');
  });
  assert.deepEqual(wx.calls[0], ['bgColor', { backgroundColor: '#123456', backgroundColorTop: '#123456', backgroundColorBottom: '#123456' }]);
});

test('expo-linear-gradient computes css angles for directions', async () => {
  const { LinearGradient }: any = await import('../src/shims/expo-linear-gradient.js');
  const gradientOf = (props) => mountTree((createElement as any)(LinearGradient, { colors: ['#000', '#fff'], testID: 'g', ...props }))[0].style;
  assert.match(gradientOf({}), /linear-gradient\(180deg, #000 0%, #fff 100%\)/);
  assert.match(gradientOf({ start: { x: 0, y: 0 }, end: { x: 1, y: 0 } }), /linear-gradient\(90deg/);
  assert.match(gradientOf({ start: [0, 0], end: [0, 1] }), /linear-gradient\(180deg/);
  assert.match(gradientOf({ start: [0, 0], end: [1, 1] }), /linear-gradient\(135deg/);
  assert.match(gradientOf({ start: [1, 1], end: [0, 0] }), /linear-gradient\(315deg/);
  assert.match(gradientOf({ locations: [0.2, 0.9] }), /#000 20%, #fff 90%/);
});

test('expo-image maps contentFit and reshapes onLoad', async () => {
  const { Image }: any = await import('../src/shims/expo-image.js');
  let loaded;
  const tree = mountTree((createElement as any)(Image, {
    testID: 'img', source: { uri: 'https://x/y.png' }, contentFit: 'fill',
    onLoad: (event) => { loaded = event; },
  }));
  const node = find(tree[0] ? tree[0] : { children: tree }, 'img') ?? allNodes(tree).find((n) => n.testID === 'img');
  assert.equal(node.attributes.mode, 'scaleToFill');
  assert.equal(node.attributes.src, 'https://x/y.png');
  assert.equal(typeof Image.prefetch, 'function');
  assert.equal(await Image.prefetch(['x']), true);
  assert.equal(await Image.clearMemoryCache(), false);
  assert.equal(await Image.clearDiskCache(), true);
});

test('expo-image-picker success cancel failure and permissions', async () => {
  const picker: any = await import('../src/shims/expo-image-picker.js');
  const scenarios = {
    success: (options) => options.success({ tempFiles: [{ tempFilePath: '/tmp/a.jpg', size: 10, fileType: 'image' }] }),
    cancel: (options) => options.fail({ errMsg: 'chooseMedia:fail cancel' }),
    error: (options) => options.fail({ errMsg: 'chooseMedia:fail boom' }),
  };
  const run = (behavior, fn) => withWx(fakeWx({ chooseMedia: behavior, getImageInfo: ({ success }) => success({ width: 30, height: 40 }) }), fn);
  await run(scenarios.success, async () => {
    const result = await picker.launchImageLibraryAsync({ allowsMultipleSelection: true, selectionLimit: 3 });
    assert.equal(result.canceled, false);
    assert.equal(result.assets[0].width, 30);
    assert.equal(result.assets[0].height, 40);
    assert.equal(result.assets[0].mimeType, 'image/jpeg');
    assert.equal(result.assets[0].fileName, 'a.jpg');
  });
  await run(scenarios.cancel, async () => {
    assert.deepEqual(await picker.launchImageLibraryAsync(), { canceled: true, assets: null });
  });
  await run(scenarios.error, async () => {
    await assert.rejects(picker.launchCameraAsync(), /boom/);
  });
  assert.equal((await picker.requestCameraPermissionsAsync()).granted, true);
  await assert.rejects(withoutWx(() => picker.launchImageLibraryAsync()), /not available outside WeChat/);
});
test('expo-image-picker maps modern media types and preserves video dimensions', async () => {
  const picker: any = await import('../src/shims/expo-image-picker.js');
  for (const [mediaTypes, expected] of [
    [['videos'], ['video']],
    [['images'], ['image']],
    [['images', 'videos'], ['image', 'video']],
    [picker.MediaTypeOptions.Videos, ['video']],
    [picker.MediaTypeOptions.All, ['image', 'video']],
  ]) {
    let selected;
    const wx = fakeWx({
      chooseMedia(options): any {
        selected = options.mediaType;
        options.success({ type: 'video', tempFiles: [{ tempFilePath: 'wxfile://tmp/video', fileType: 'video', width: 1920, height: 1080, size: 42 }] });
      },
      getImageInfo() { throw new Error('video must not be inspected as an image'); },
    });
    await withWx(wx, async () => {
      const { assets } = await picker.launchImageLibraryAsync({ mediaTypes });
      assert.deepEqual(selected, expected);
      assert.deepEqual({ type: assets[0].type, width: assets[0].width, height: assets[0].height }, { type: 'video', width: 1920, height: 1080 });
    });
  }
  await withWx(fakeWx({
    chooseMedia: ({ success }) => success({ type: 'image', tempFiles: [{ tempFilePath: '/tmp/image.png' }] }),
    getImageInfo() { throw new Error('image info failed'); },
  }), async () => {
    await assert.rejects(picker.launchImageLibraryAsync(), /image info failed/);
  });
});
function withoutWx(fn?): any {
  const previous = globalThis.wx;
  delete globalThis.wx;
  try {
    return fn();
  } finally {
    globalThis.wx = previous;
  }
}

function fakeFileSystem(): any {
  const files = new Map<any, any>();
  const dirs = new Set(['wxfile://usr']);
  const normalize = (path) => String(path).replace(/\/+$/, '');
  const stat = (path) => {
    path = normalize(path);
    if (dirs.has(path)) return { size: 0, isDirectory: () => true, isFile: () => false, lastModifiedTime: 1 };
    if (files.has(path)) return { size: files.get(path).length, isDirectory: () => false, isFile: () => true, lastModifiedTime: 2 };
    throw new Error('no such file');
  };
  return {
    statSync: (path) => stat(path),
    mkdirSync(path): any {
      path = normalize(path);
      if (dirs.has(path) || files.has(path)) throw new Error('exists');
      dirs.add(path);
    },
    writeFileSync(path, data, encoding): any {
      path = normalize(path);
      files.set(path, encoding === 'utf8' ? String(data) : typeof data === 'string' ? `b64:${data}` : `bin:${data.byteLength ?? data.length}`);
    },
    readFileSync(path, encoding): any {
      path = normalize(path);
      if (!files.has(path)) throw new Error('missing');
      const data = files.get(path);
      if (encoding === 'utf8') return data.startsWith('b64:') ? '' : data;
      if (encoding === 'base64') return data.startsWith('b64:') ? data.slice(4) : BufferlessBase64(data);
      return data;
    },
    readdirSync(path): any {
      path = normalize(path);
      const prefix = `${path}/`;
      const names = new Set<any>();
      for (const key of [...files.keys(), ...dirs]) {
        if (key.startsWith(prefix)) {
          const rest = key.slice(prefix.length);
          if (rest && !rest.includes('/')) names.add(rest);
        }
      }
      return [...names];
    },
    unlinkSync(path): any {
      if (!files.delete(normalize(path))) throw new Error('missing');
    },
    rmdirSync(path): any {
      path = normalize(path);
      for (const key of [...files.keys()]) if (key.startsWith(`${path}/`)) files.delete(key);
      for (const key of [...dirs]) if (key === path || key.startsWith(`${path}/`)) dirs.delete(key);
    },
    copyFileSync(from, to): any {
      from = normalize(from);
      if (!files.has(from)) throw new Error('missing');
      files.set(normalize(to), files.get(from));
    },
    renameSync(from, to): any {
      from = normalize(from);
      if (files.has(from)) {
        files.set(normalize(to), files.get(from));
        files.delete(from);
      } else if (dirs.has(from)) {
        dirs.delete(from);
        dirs.add(normalize(to));
      } else throw new Error('missing');
    },
  };
}
function BufferlessBase64(text?): any {
  return text;
}

test('expo-file-system File Directory Paths flows over wx fs', async () => {
  const mod: any = await import('../src/shims/expo-file-system.js');
  const manager = fakeFileSystem();
  const wx = fakeWx({ getFileSystemManager: () => manager });
  await withWx(wx, async () => {
    const { File, Directory, Paths, FileMode } = mod;
    assert.ok(Paths.document instanceof Directory);
    assert.equal(Paths.document.uri, 'wxfile://usr');
    assert.equal(Paths.basename('/a/b.txt'), 'b.txt');
    assert.equal(Paths.extname('/a/b.txt'), '.txt');
    const dir = new Directory(Paths.document, 'pets', 'p1');
    dir.create({ intermediates: true, idempotent: true });
    assert.equal(dir.exists, true);
    const file = new File(dir, 'photo.txt');
    file.create({ intermediates: true });
    await file.write('hello');
    assert.equal(file.textSync(), 'hello');
    assert.equal(await file.text(), 'hello');
    assert.equal(file.size, 5);
    const copy = file.copy(new File(dir, 'copy.txt'));
    assert.equal(copy.exists, true);
    await copy.write('preserved');
    assert.throws(() => file.copy(copy), /File already exists/);
    assert.equal(copy.textSync(), 'preserved');
    file.copy(copy, { overwrite: true });
    assert.equal(copy.textSync(), 'hello');
    const list = dir.list();
    assert.deepEqual(list.map((entry) => entry.name).sort(), ['copy.txt', 'photo.txt']);
    const moved = file.move(new File(dir, 'moved.txt'));
    assert.equal(file.uri.endsWith('moved.txt'), true);
    const handle = moved.open(FileMode.ReadOnly);
    const bytes = handle.readBytesSync(2);
    assert.equal(bytes.length, 2);
    handle.close();
    copy.delete();
    assert.equal(copy.exists, false);
    const nested = dir.createDirectory('sub');
    assert.equal(nested.exists, true);
    const made = dir.createFile('made.txt');
    assert.equal(made.exists, true);
    await made.write('keep');
    assert.throws(() => dir.createFile('made.txt'), /File already exists/);
    assert.equal(made.textSync(), 'keep');
    const deep = new Directory(Paths.document, 'nested', 'child');
    deep.create({ intermediates: true });
    assert.equal(deep.exists, true);
    const source = new Directory(Paths.document, 'move-src');
    source.create();
    const destination = new Directory(Paths.document, 'move-parent', 'move-dest');
    source.move(destination);
    assert.equal(destination.exists, true);
    dir.delete();
    assert.equal(dir.exists, false);
    assert.equal(mod.documentDirectory, 'wxfile://usr/');
    await mod.writeAsStringAsync('wxfile://usr/legacy.txt', 'x');
    assert.equal(await mod.readAsStringAsync('wxfile://usr/legacy.txt'), 'x');
    assert.equal((await mod.getInfoAsync('wxfile://usr/legacy.txt')).exists, true);
    assert.ok((await mod.readDirectoryAsync('wxfile://usr')).includes('legacy.txt'));
    await mod.deleteAsync('wxfile://usr/legacy.txt');
  });
});

test('directory copy and move reject overlapping paths before creating anything', async (t) => {
  const { Directory, Paths }: any = await import('../src/shims/expo-file-system.js');
  const manager = fakeFileSystem();
  await withWx(fakeWx({ getFileSystemManager: () => manager }), () => {
    const source = new Directory(Paths.document, 'source');
    source.create();
    source.createDirectory('nested').createFile('file.txt').writeSync('original');
    const writes = ['mkdirSync', 'copyFileSync', 'renameSync'].map((name) => t.mock.method(manager, name, () => {
      throw new Error('unexpected filesystem write');
    }));

    for (const target of [source, Paths.document, new Directory(source, 'child'), new Directory(source, '..', 'source', '.', 'child')]) {
      for (const method of ['copy', 'move']) {
        assert.throws(() => source[method](target), { code: 'ERR_FILESYSTEM_OVERLAPPING_DIRECTORIES' });
      }
    }
    const missing = new Directory(Paths.document, 'missing');
    const destination = new Directory(Paths.document, 'destination', 'child');
    for (const method of ['copy', 'move']) {
      assert.throws(() => missing[method](destination), { code: 'ERR_FILESYSTEM_DIRECTORY_NOT_FOUND' });
    }
    assert.deepEqual(writes.map((method) => method.mock.callCount()), [0, 0, 0]);
  });
});

test('directory copy preserves a nested tree in a sibling directory', async () => {
  const { Directory, File, Paths }: any = await import('../src/shims/expo-file-system.js');
  const manager = fakeFileSystem();
  await withWx(fakeWx({ getFileSystemManager: () => manager }), () => {
    const source = new Directory(Paths.document, 'source');
    source.create();
    source.createDirectory('nested').createFile('file.txt').writeSync('original');
    const target = source.copy(new Directory(Paths.document, 'source-copy'));
    assert.equal(new File(target, 'nested', 'file.txt').textSync(), 'original');
    assert.equal(new File(source, 'nested', 'file.txt').textSync(), 'original');
  });
});

test('expo-file-system async APIs reject filesystem errors without throwing synchronously', async () => {
  const mod: any = await import('../src/shims/expo-file-system.js');
  const failure = new Error('filesystem unavailable');
  const cases: any[] = [
    ['readFileSync', () => new mod.File('wxfile://usr/file').text()],
    ['readFileSync', () => new mod.File('wxfile://usr/file').base64()],
    ['readFileSync', () => new mod.File('wxfile://usr/file').bytes()],
    ['writeFileSync', () => mod.writeAsStringAsync('wxfile://usr/file', 'text')],
    ['appendFileSync', () => mod.writeAsStringAsync('wxfile://usr/file', 'text', { append: true })],
    ['unlinkSync', () => mod.deleteAsync('wxfile://usr/file')],
    ['mkdirSync', () => mod.makeDirectoryAsync('wxfile://usr/new')],
    ['copyFileSync', () => mod.copyAsync({ from: 'a', to: 'b' })],
    ['renameSync', () => mod.moveAsync({ from: 'a', to: 'b' })],
    ['readdirSync', () => mod.readDirectoryAsync('wxfile://usr')],
  ];
  for (const [method, invoke] of cases) {
    const manager = fakeFileSystem();
    manager.writeFileSync('wxfile://usr/file', 'data', 'utf8');
    manager[method] = () => { throw failure; };
    await withWx(fakeWx({ getFileSystemManager: () => manager }), async () => {
      let result;
      assert.doesNotThrow(() => { result = invoke(); });
      assert.ok(result instanceof Promise);
      await assert.rejects(result, (error: any) => error === failure);
    });
  }
  await withWx(fakeWx({ getFileSystemManager: () => fakeFileSystem() }), async () => {
    const missing = new mod.File('wxfile://usr/missing');
    assert.throws(() => missing.textSync(), /File does not exist/);
    await assert.rejects(missing.text(), /File does not exist/);
    await assert.rejects(missing.base64(), /File does not exist/);
    await assert.rejects(mod.readAsStringAsync('missing'), /File does not exist/);
  });
});

test('expo-image-manipulator renders geometry through a fake canvas', async () => {
  const { ImageManipulator, manipulateAsync, SaveFormat }: any = await import('../src/shims/expo-image-manipulator.js');
  const drawn: any[] = [];
  const files = new Map<any, any>();
  const fakeCanvas = {
    width: 0, height: 0,
    createImage(): any {
      const image: Record<string, any> = {};
      queueMicrotask(() => image.onload?.());
      return image;
    },
    getContext(): any {
      return {
        save() {}, restore() {},
        translate(x, y) { drawn.push(['translate', x, y]); },
        rotate(deg) { drawn.push(['rotate', deg]); },
        scale(x, y) { drawn.push(['scale', x, y]); },
        drawImage(image, sx, sy, sw, sh, dx, dy, dw, dh) { drawn.push(['draw', sx, sy, sw, sh, dx, dy, dw, dh]); },
      };
    },
    toDataURL: (mime, quality) => `data:${mime};base64,QUJD`,
  };
  const wx = fakeWx({
    getImageInfo: ({ success }) => success({ width: 400, height: 200 }),
    createOffscreenCanvas: ({ width, height }) => { fakeCanvas.width = width; fakeCanvas.height = height; return fakeCanvas; },
    getFileSystemManager: () => ({ writeFileSync(path, data, encoding) { files.set(path, [data, encoding]); } }),
  });
  await withWx(wx, async () => {
    const context = ImageManipulator.manipulate('img://x');
    context.crop({ originX: 10, originY: 20, width: 100, height: 50 }).resize({ width: 50, height: null });
    const rendered = await context.renderAsync();
    assert.equal(rendered.width, 50);
    assert.equal(rendered.height, 25);
    const saved = await rendered.saveAsync({ format: SaveFormat.JPEG, compress: 0.5, base64: true });
    assert.equal(saved.base64, 'QUJD');
    assert.match(saved.uri, /^wxfile:\/\/usr\/manip-.*\.jpg$/);
    const draw = drawn.find((entry) => entry[0] === 'draw');
    assert.deepEqual(draw.slice(1, 5), [10, 20, 100, 50]);
    const result = await manipulateAsync('img://x', [{ rotate: 90 }], { base64: true });
    assert.equal(result.width, 200);
    assert.equal(result.height, 400);
  });
});

test('expo-secure-store fails closed without touching wx or memory', async () => {
  const secure: any = await import('../src/shims/expo-secure-store.js');
  const key = '__secure_store_no_backend_probe__';
  const prefixedKey = `rnw-secure:${key}`;
  const storageCalls: any[] = [];
  const wx = fakeWx({
    getStorageSync(name) { storageCalls.push(['get', name]); return (this as any).storage.get(name); },
    setStorageSync(name, value) { storageCalls.push(['set', name]); (this as any).storage.set(name, value); },
    removeStorageSync(name) { storageCalls.push(['delete', name]); (this as any).storage.delete(name); },
    getStorageInfoSync() { storageCalls.push(['info']); return { keys: [...(this as any).storage.keys()] }; },
  });
  wx.storage.set(prefixedKey, 'existing-plaintext-token');
  wx.storage.set('native-key', 'native-value');
  const originalStorage = [...wx.storage.entries()];
  const unavailable = { name: 'Error', code: 'ERR_SECURE_STORE_UNAVAILABLE', message: /expo-secure-store is unavailable/ };
  const exercise = async () => {
    assert.equal(await secure.isAvailableAsync(), false);
    assert.equal(secure.canUseBiometricAuthentication(), false);
    for (const options of [undefined, { requireAuthentication: true }, { requireAuthentication: false }]) {
      for (const operation of [
        () => secure.getItemAsync(key, options),
        () => secure.setItemAsync(key, 'new-token', options),
        () => secure.deleteItemAsync(key, options),
      ]) {
        const promise = operation();
        assert.equal(typeof promise?.then, 'function');
        await assert.rejects(promise, unavailable);
      }
      assert.throws(() => secure.getItem(key, options), unavailable);
      assert.throws(() => secure.setItem(key, 'new-token', options), unavailable);
    }
  };
  await withWx(wx, exercise);
  await withWx(undefined, exercise);
  assert.deepEqual(storageCalls, []);
  assert.deepEqual([...wx.storage.entries()], originalStorage);
});

test('async-storage keeps its namespace and storage semantics', async () => {
  const asyncStorage: any = (await import('../src/shims/async-storage.js')).default;
  const wx = fakeWx();
  await withWx(wx, async () => {
    wx.setStorageSync('native-key', 'native-value');
    wx.setStorageSync('rnw-secure:keep', 'secure-value');
    assert.equal(await asyncStorage.getItem('missing'), null);
    await asyncStorage.setItem('empty', '');
    assert.equal(await asyncStorage.getItem('empty'), '');
    await asyncStorage.setItem('obj', JSON.stringify({ a: 1, b: 2 }));
    await asyncStorage.mergeItem('obj', JSON.stringify({ b: 3 }));
    assert.deepEqual(JSON.parse(await asyncStorage.getItem('obj')), { a: 1, b: 3 });
    await asyncStorage.multiSet([['k1', 'v1'], ['k2', 'v2']]);
    assert.deepEqual(await asyncStorage.multiGet(['k1', 'k2']), [['k1', 'v1'], ['k2', 'v2']]);
    assert.ok((await asyncStorage.getAllKeys()).includes('k1'));
    await asyncStorage.multiRemove(['k1']);
    assert.equal(await asyncStorage.getItem('k1'), null);
    await new Promise<void>((resolve) => asyncStorage.setItem('cb', 'x', resolve));
    await asyncStorage.clear();
    assert.equal(await asyncStorage.getItem('cb'), null);
    assert.deepEqual(await asyncStorage.getAllKeys(), []);
    assert.equal(wx.storage.get('native-key'), 'native-value');
    assert.equal(wx.storage.get('rnw-secure:keep'), 'secure-value');
    assert.ok(![...wx.storage.keys()].some((key) => key.startsWith('rnw-async:')));
  });
});

test('async-storage returns rejected promises and invokes callbacks when WeChat storage fails', async () => {
  const storage: any = (await import('../src/shims/async-storage.js')).default;
  const cases = [
    ['getStorageSync', (callback) => storage.getItem('k', callback)],
    ['setStorageSync', (callback) => storage.setItem('k', 'v', callback)],
    ['removeStorageSync', (callback) => storage.removeItem('k', callback)],
    ['getStorageSync', (callback) => storage.mergeItem('k', '{}', callback)],
    ['setStorageSync', (callback) => storage.mergeItem('k', '{}', callback)],
    ['getStorageInfoSync', (callback) => storage.clear(callback)],
    ['removeStorageSync', (callback) => storage.clear(callback)],
    ['getStorageInfoSync', (callback) => storage.getAllKeys(callback)],
    ['getStorageSync', (callback) => storage.multiGet(['k'], callback), 'multiGet'],
    ['setStorageSync', (callback) => storage.multiSet([['k', 'v']], callback), 'multiWrite'],
    ['removeStorageSync', (callback) => storage.multiRemove(['k'], callback), 'multiWrite'],
    ['getStorageSync', (callback) => storage.multiMerge([['k', '{}']], callback), 'multiWrite'],
    ['setStorageSync', (callback) => storage.multiMerge([['k', '{}']], callback), 'multiWrite'],
  ];
  for (const [method, invoke, multi] of cases as any[]) {
    const failure = new Error(`failed ${method}`);
    const wx = fakeWx({ [method]() { throw failure; } });
    wx.storage.set('rnw-async:k', { v: '{}' });
    await withWx(wx, async () => {
      const calls: any[] = [];
      let result;
      assert.doesNotThrow(() => { result = invoke((...args) => calls.push(args)); });
      assert.ok(result instanceof Promise);
      await assert.rejects(result, (error: any) => multi === 'multiWrite' ? Array.isArray(error) && error[0] === failure : error === failure);
      assert.equal(calls.length, 1);
      if (multi) assert.deepEqual(calls[0][0], [failure]);
      else assert.equal(calls[0][0], failure);
    });
  }
});

test('async-storage recursively merges objects and replaces arrays', async () => {
  const storage: any = (await import('../src/shims/async-storage.js')).default;
  await withWx(fakeWx(), async () => {
    await storage.setItem('profile', JSON.stringify({
      user: { name: 'Ada', settings: { theme: 'dark', language: 'en' }, roles: ['reader', 'admin'], nullable: { old: true } },
      fromArray: [1, 2], fromObject: { old: true }, count: 1,
    }));
    const mergeCallbacks: any[] = [];
    const mergePromise = storage.mergeItem('profile', JSON.stringify({
      user: { settings: { theme: 'light', timezone: 'UTC' }, roles: ['writer'], nullable: null },
      fromArray: { added: true }, fromObject: [3], count: 2,
    }), (...args) => mergeCallbacks.push(args));
    assert.equal(typeof mergePromise.then, 'function');
    assert.equal(await mergePromise, undefined);
    assert.deepEqual(mergeCallbacks, [[null, undefined]]);
    assert.deepEqual(JSON.parse(await storage.getItem('profile')), {
      user: { name: 'Ada', settings: { theme: 'light', language: 'en', timezone: 'UTC' }, roles: ['writer'], nullable: null },
      fromArray: { added: true }, fromObject: [3], count: 2,
    });

    await storage.multiSet([
      ['a', '{"deep":{"left":1},"list":[1,2]}'],
      ['b', '{"deep":{"old":true}}'],
    ]);
    const multiCallbacks: any[] = [];
    const multiPromise = storage.multiMerge([
      ['a', '{"deep":{"right":2},"list":[3]}'],
      ['b', '{"deep":{"new":true}}'],
      ['a', '{"deep":{"later":3}}'],
      ['missing', '{"deep":{"fresh":true}}'],
    ], (...args) => multiCallbacks.push(args));
    assert.equal(typeof multiPromise.then, 'function');
    assert.equal(await multiPromise, undefined);
    assert.deepEqual(multiCallbacks, [[null, undefined]]);
    assert.deepEqual(JSON.parse(await storage.getItem('a')), { deep: { left: 1, right: 2, later: 3 }, list: [3] });
    assert.deepEqual(JSON.parse(await storage.getItem('b')), { deep: { old: true, new: true } });
    assert.deepEqual(JSON.parse(await storage.getItem('missing')), { deep: { fresh: true } });

    await storage.setItem('root', '[1,2]');
    await storage.mergeItem('root', '[3]');
    assert.deepEqual(JSON.parse(await storage.getItem('root')), [3]);
    await storage.mergeItem('root', '{"replacement":true}');
    assert.deepEqual(JSON.parse(await storage.getItem('root')), { replacement: true });
    await storage.mergeItem('root', 'not-json');
    assert.equal(await storage.getItem('root'), 'not-json');
    await storage.mergeItem('root', '{"recovered":true}');
    assert.deepEqual(JSON.parse(await storage.getItem('root')), { recovered: true });
  });
});

test('async-storage merges attack keys as data without polluting prototypes', async () => {
  const storage: any = (await import('../src/shims/async-storage.js')).default;
  const poisonKeys = ['__rnwRootPolluted__', '__rnwNestedPolluted__', '__rnwConstructorPolluted__', '__rnwNestedConstructorPolluted__'];
  const originalDescriptors = poisonKeys.map((key) => Object.getOwnPropertyDescriptor(Object.prototype, key));
  try {
    await withWx(fakeWx(), async () => {
      await storage.setItem('attack', '{"safe":{"old":true}}');
      await storage.mergeItem('attack', '{"safe":{"new":true,"__proto__":{"__rnwNestedPolluted__":true},"constructor":{"prototype":{"__rnwNestedConstructorPolluted__":true}}},"__proto__":{"__rnwRootPolluted__":true},"constructor":{"prototype":{"__rnwConstructorPolluted__":true}}}');
      assert.deepEqual(JSON.parse(await storage.getItem('attack')), JSON.parse('{"safe":{"old":true,"new":true,"__proto__":{"__rnwNestedPolluted__":true},"constructor":{"prototype":{"__rnwNestedConstructorPolluted__":true}}},"__proto__":{"__rnwRootPolluted__":true},"constructor":{"prototype":{"__rnwConstructorPolluted__":true}}}'));

      await storage.setItem('existing-attack-keys', '{"__proto__":{"old":1},"constructor":{"prototype":{"old":2}}}');
      await storage.multiMerge([['existing-attack-keys', '{"__proto__":{"new":3},"constructor":{"prototype":{"new":4}}}']]);
      assert.deepEqual(JSON.parse(await storage.getItem('existing-attack-keys')), JSON.parse('{"__proto__":{"old":1,"new":3},"constructor":{"prototype":{"old":2,"new":4}}}'));
      for (const [index, key] of poisonKeys.entries()) {
        assert.deepEqual(Object.getOwnPropertyDescriptor(Object.prototype, key), originalDescriptors[index]);
      }
    });
  } finally {
    for (const [index, key] of poisonKeys.entries()) {
      if (originalDescriptors[index]) Object.defineProperty(Object.prototype, key, originalDescriptors[index]);
      else delete Object.prototype[key];
    }
  }
});

test('async-storage memory fallback unwraps persisted values', async () => {
  const storage: any = (await import('../src/shims/async-storage.js')).default;
  const previous = globalThis.wx;
  delete globalThis.wx;
  try {
    await storage.setItem('memory-probe', 'value');
    assert.equal(await storage.getItem('memory-probe'), 'value');
    await storage.mergeItem('memory-probe-obj', JSON.stringify({ a: 1, nested: { left: true }, list: [1, 2] }));
    await storage.multiMerge([['memory-probe-obj', JSON.stringify({ nested: { right: true }, list: [3] })]]);
    assert.deepEqual(JSON.parse(await storage.getItem('memory-probe-obj')), {
      a: 1, nested: { left: true, right: true }, list: [3],
    });
    await storage.clear();
    assert.equal(await storage.getItem('memory-probe'), null);
    assert.deepEqual(await storage.getAllKeys(), []);
  } finally {
    if (previous !== undefined) globalThis.wx = previous;
  }
});

test('safe-area-context applies insets as padding and exposes hooks', async () => {
  const sac: any = await import('../src/shims/safe-area-context.js');
  const wx = fakeWx();
  await withWx(wx, async () => {
    function Probe(): any {
      const insets = sac.useSafeAreaInsets();
      return (createElement as any)('view', { testID: 'probe', text: `${insets.top},${insets.bottom},${insets.left},${insets.right}` });
    }
    const tree = mountTree((createElement as any)(sac.SafeAreaProvider, null,
      (createElement as any)(sac.SafeAreaView, { testID: 'safe' }, (createElement as any)(Probe))));
    const safe = allNodes(tree).find((node) => node.testID === 'safe');
    assert.match(safe.style, /padding-bottom:34px/);
    assert.match(safe.style, /padding-top:0px/);
    assert.equal(typeof sac.initialWindowMetrics.insets.bottom, 'number');
  });
});

test('SafeAreaProvider seeds its first render then reports live Mini Program metrics', { timeout: 5000 }, async () => {
  const { SafeAreaProvider, useSafeAreaFrame, useSafeAreaInsets }: any = await import('../src/shims/safe-area-context.js');
  const seed = { frame: { x: 0, y: 0, width: 100, height: 200 }, insets: { top: 0, right: 0, bottom: 8, left: 0 } };
  let info = { windowWidth: 390, windowHeight: 800, screenHeight: 844, safeArea: { right: 390, bottom: 810, left: 0 } };
  const subscriptions = new Set<any>();
  const wx = fakeWx({
    getWindowInfo: () => info,
    onWindowResize: (callback) => subscriptions.add(callback),
    offWindowResize: (callback) => subscriptions.delete(callback),
  });
  await withWx(wx, async () => {
    const updates: any[] = [];
    let nextLive;
    const live = new Promise<void>((resolve) => { nextLive = resolve; });
    function Probe(): any {
      const frame = useSafeAreaFrame();
      const insets = useSafeAreaInsets();
      return (createElement as any)('text', null, `${frame.width}x${frame.height} bottom:${insets.bottom}`);
    }
    const root = mount((createElement as any)(SafeAreaProvider, { initialMetrics: seed }, (createElement as any)(Probe)), (tree) => {
      const value = tree[0]?.children[0].children[0].text;
      if (value) updates.push(value);
      if (value === '390x800 bottom:34') nextLive();
    });
    try {
      await live;
      assert.deepEqual(updates, ['100x200 bottom:8', '390x800 bottom:34']);
      info = { windowWidth: 844, windowHeight: 350, screenHeight: 390, safeArea: { right: 800, bottom: 369, left: 44 } };
      runDiscreteWork(() => { for (const update of subscriptions) update(); });
      assert.equal(updates.at(-1), '844x350 bottom:21');
    } finally {
      root.unmount();
    }
    assert.equal(subscriptions.size, 0);
  });
});

test('react-native-svg serializes elements to a data uri', async () => {
  const svg: any = await import('../src/shims/svg.js');
  const { forwardRef }: any = await import('react');
  const IconInner = forwardRef(function Icon({ color = 'currentColor', size = 24, strokeWidth = 2 }, ref?): any {
    return (createElement as any)(svg.G, null,
      (createElement as any)(svg.Path, { d: 'M1 2L3 4', stroke: color, strokeWidth, strokeLinecap: 'round' }),
      (createElement as any)(svg.Circle, { cx: 5, cy: 6, r: 3, fill: 'none' }));
  });
  const tree = mountTree((createElement as any)(svg.default, { width: 24, height: 24, color: '#ff0000', testID: 'svg' }, (createElement as any)(IconInner)));
  const node = allNodes(tree).find((n) => n.testID === 'svg');
  const xml = decodeDataUri(node.style);
  assert.ok(xml, 'data uri present');
  assert.match(xml, /<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 24 24"/);
  assert.match(xml, /<path d="M1 2L3 4" stroke="#ff0000" stroke-width="2" stroke-linecap="round"\/>/);
  assert.match(xml, /<circle cx="5" cy="6" r="3" fill="none"\/>/);
  const xmlTree = mountTree((createElement as any)(svg.SvgXml, { xml: '<svg viewBox="0 0 4 4"><path d="M0 0" fill="currentColor"/></svg>', width: 4, height: 4, color: '#00ff00', testID: 'xml' }));
  const xmlNode = allNodes(xmlTree).find((n) => n.testID === 'xml');
  assert.match(decodeDataUri(xmlNode.style), /fill="#00ff00"/);
});

test('expo-linking preserves query delimiters and fragment placement', async () => {
  const { createURL, parse }: any = await import('../src/shims/expo-linking.js');
  const url = createURL('/pets/1?source=a=b#details', { queryParams: { next: 'x?y=z', skip: null } });
  assert.equal(url, 'weapp:///pets/1?source=a=b&next=x%3Fy%3Dz#details');
  assert.deepEqual(parse(url), {
    scheme: 'weapp', hostname: null, path: 'pets/1', queryParams: { source: 'a=b', next: 'x?y=z' },
  });
  assert.deepEqual(parse('weapp:///pets/1?name=hello+world&m=m=n?q&broken=%zz&empty').queryParams, {
    name: 'hello world', m: 'm=n?q', broken: '%zz', empty: '',
  });
});

test('gesture-handler, screens and linking expose their compatibility surfaces', async () => {
  const gh: any = await import('../src/shims/gesture-handler.js');
  const screens: any = await import('../src/shims/screens.js');
  const linking: any = await import('../src/shims/expo-linking.js');
  assert.equal(typeof gh.Gesture.Pan().onBegin, 'function');
  assert.equal(typeof gh.GestureHandlerRootView, 'function');
  assert.equal(gh.State.END, 5);
  assert.equal(screens.screensEnabled(), false);
  assert.deepEqual(screens.useTransitionProgress().progress.value, 0);
  assert.equal(linking.createURL('/pets/1', { queryParams: { a: 'b c' } }), 'weapp:///pets/1?a=b%20c');
  assert.deepEqual(linking.parse('weapp:///pets/1?a=b%20c'), { scheme: 'weapp', hostname: null, path: 'pets/1', queryParams: { a: 'b c' } });
  assert.equal(await linking.getInitialURL(), null);
});

test('DateTimePicker translates local time selection and cancellation', async () => {
  const { default: DateTimePicker }: any = await import('../src/shims/datetimepicker.js');
  const value = new Date(2025, 4, 10, 9, 8, 7);
  const calls: any[] = [];
  let tree;
  const root = mount((createElement as any)(DateTimePicker, { value, mode: 'time', onChange: (...args) => calls.push(args) }), (next) => { tree = next; });
  try {
    const [picker] = tree;
    assert.equal(picker.attributes.mode, 'time');
    assert.equal(picker.attributes.value, '09:08');
    root.dispatch(picker.id, { type: 'change', detail: { value: '24:30' } });
    root.dispatch(picker.id, { type: 'change', detail: { value: '23:45' } });
    root.dispatch(picker.id, { type: 'cancel' });
    const picked = new Date(2025, 4, 10, 23, 45);
    assert.deepEqual(calls, [
      [{ type: 'set', nativeEvent: { timestamp: picked.getTime(), utcOffset: -picked.getTimezoneOffset() || 0 } }, picked],
      [{ type: 'dismissed', nativeEvent: { timestamp: value.getTime(), utcOffset: -value.getTimezoneOffset() || 0 } }, value],
    ]);
  } finally {
    root.unmount();
  }
  assert.deepEqual(mountTree((createElement as any)(DateTimePicker, { value, mode: 'datetime' })), []);
  assert.deepEqual(mountTree((createElement as any)(DateTimePicker, { value: new Date(NaN) })), []);
});
