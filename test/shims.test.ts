import assert from 'node:assert/strict';
import { Component, createElement, createRef } from 'react';
import { createRequire } from 'node:module';
import test from 'node:test';
import { createPage } from '../packages/runtime/src/runtime/page.js';
import { templateDepth } from '../packages/host-spec/src/host.js';
import { mount, runDiscreteWork } from '../packages/runtime/src/runtime/renderer.js';
import { Camera, CameraView, PictureRef } from '../packages/shims/src/shims/expo-camera.js';
import { base64ToBytes } from '../packages/shims/src/shims/base64.js';
import * as Sharing from '../packages/shims/src/shims/expo-sharing.js';
import * as WebBrowser from '../packages/shims/src/shims/expo-web-browser.js';
import * as Notifications from '../packages/shims/src/shims/expo-notifications.js';
import * as MediaLibrary from '../packages/shims/src/shims/expo-media-library.js';
import * as LegacyMediaLibrary from '../packages/shims/src/shims/expo-media-library-legacy.js';

function fakeWx(overrides = {}): any {
  const storage = new Map<any, any>();
  return {
    calls: [],
    storage,
    env: { USER_DATA_PATH: 'wxfile://usr' },
    vibrateShort(options) {
      this.calls.push(['vibrateShort', options.type]);
    },
    vibrateLong() {
      this.calls.push(['vibrateLong']);
    },
    loadFontFace(options) {
      this.calls.push(['loadFontFace', options.family, options.source]);
      options.success?.();
    },
    setNavigationBarColor(options) {
      this.calls.push(['navColor', options]);
    },
    setBackgroundColor(options) {
      this.calls.push(['bgColor', options]);
    },
    getAppBaseInfo: () => ({ language: 'zh_CN', SDKVersion: '3.0.0' }),
    getWindowInfo: () => ({
      windowWidth: 390,
      windowHeight: 844,
      screenHeight: 844,
      statusBarHeight: 47,
      safeArea: { top: 47, right: 390, bottom: 810, left: 0 },
    }),
    setStorageSync(key, value) {
      storage.set(key, value);
    },
    getStorageSync(key) {
      return storage.has(key) ? storage.get(key) : '';
    },
    removeStorageSync(key) {
      storage.delete(key);
    },
    getStorageInfoSync() {
      return { keys: [...storage.keys()] };
    },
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
  mount(element, (next) => {
    tree = next;
  });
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

test('sharing and browser roots reject non-equivalent system features without native access', async () => {
  const api = new Proxy(
    {},
    {
      get() {
        throw new Error('unexpected native access');
      },
    },
  );
  await withWx(api, async () => {
    assert.equal(await Sharing.isAvailableAsync(), false);
    for (const method of ['shareAsync', 'getResolvedSharedPayloadsAsync']) {
      await assert.rejects((Sharing as any)[method]('wxfile://tmp/image.png'), { code: 'ERR_SHARING_UNAVAILABLE' });
    }
    for (const method of ['getSharedPayloads', 'clearSharedPayloads', 'useIncomingShare']) {
      assert.throws(() => (Sharing as any)[method](), { code: 'ERR_SHARING_UNAVAILABLE' });
    }
    for (const method of [
      'getCustomTabsSupportingBrowsersAsync',
      'warmUpAsync',
      'mayInitWithUrlAsync',
      'coolDownAsync',
      'openBrowserAsync',
      'openAuthSessionAsync',
      'dismissBrowser',
    ]) {
      await assert.rejects((WebBrowser as any)[method]('https://example.invalid'), {
        code: 'ERR_WEB_BROWSER_UNAVAILABLE',
      });
    }
    for (const method of ['dismissAuthSession', 'maybeCompleteAuthSession']) {
      assert.throws(() => (WebBrowser as any)[method](), { code: 'ERR_WEB_BROWSER_UNAVAILABLE' });
    }
  });
  assert.equal(WebBrowser.WebBrowserResultType.OPENED, 'opened');
  assert.equal(WebBrowser.WebBrowserPresentationStyle.PAGE_SHEET, 'pageSheet');
});

test('notifications reject every exported operation rather than inventing push or subscription consent', async () => {
  const api = new Proxy(
    {},
    {
      get() {
        throw new Error('unexpected native access');
      },
    },
  );
  await withWx(api, async () => {
    for (const [name, method] of Object.entries(Notifications)) {
      if (typeof method !== 'function') continue;
      if (name.endsWith('Async'))
        await assert.rejects((method as any)({ tmplIds: ['template'] }), { code: 'ERR_NOTIFICATIONS_UNAVAILABLE' });
      else assert.throws(() => (method as any)(() => {}), { code: 'ERR_NOTIFICATIONS_UNAVAILABLE' });
    }
  });
  assert.equal(Notifications.DEFAULT_ACTION_IDENTIFIER, 'expo.modules.notifications.actions.DEFAULT');
  assert.equal(Notifications.PermissionStatus.GRANTED, 'granted');
  assert.equal(Notifications.IosAuthorizationStatus.PROVISIONAL, 3);
  assert.equal(Notifications.AndroidImportance.DEFAULT, 5);
  assert.equal(Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL, 'timeInterval');
  assert.equal(Notifications.BackgroundNotificationTaskResult.Failed, 2);
  assert.equal(typeof Notifications.getExactAlarmPermissionsAsync, 'function');
  assert.equal(typeof Notifications.addNotificationResponseClearedListener, 'function');
});

test('media-library write-only permissions read actual scope and verify authorization', async () => {
  let authorized: boolean | undefined;
  let requests = 0;
  await withWx(
    {
      getSetting(options) {
        options.success({ authSetting: { 'scope.writePhotosAlbum': authorized } });
      },
      authorize(options) {
        requests++;
        assert.equal(options.scope, 'scope.writePhotosAlbum');
        authorized = true;
        options.success();
      },
    },
    async () => {
      const initial = await MediaLibrary.getPermissionsAsync(true);
      assert.deepEqual(initial, { status: 'undetermined', granted: false, canAskAgain: true, expires: 'never' });
      assert.equal('accessPrivileges' in initial, false);
      assert.equal((await MediaLibrary.requestPermissionsAsync(true)).granted, true);
      assert.equal(requests, 1);
      assert.equal((await LegacyMediaLibrary.requestPermissionsAsync(true)).status, 'granted');
      assert.equal(requests, 1);
      authorized = false;
      assert.equal((await MediaLibrary.requestPermissionsAsync(true)).canAskAgain, false);
      assert.equal(requests, 1);
      await assert.rejects(MediaLibrary.getPermissionsAsync(), { code: 'ERR_MEDIA_LIBRARY_UNAVAILABLE' });
      await assert.rejects(MediaLibrary.requestPermissionsAsync(true, ['photo']), {
        code: 'ERR_MEDIA_LIBRARY_UNAVAILABLE',
      });
      await assert.rejects(MediaLibrary.getPermissionsAsync('yes' as any), TypeError);
    },
  );
});

test('media-library preserves permission failures and rejects unverified grants', async () => {
  const failure = { errMsg: 'authorize:fail privacy denied' };
  await withWx(
    {
      getSetting(options) {
        options.fail(failure);
      },
    },
    async () => {
      await assert.rejects(MediaLibrary.getPermissionsAsync(true), (error) => error === failure);
    },
  );
  await withWx(
    {
      getSetting(options) {
        options.success({ authSetting: {} });
      },
      authorize(options) {
        options.success();
      },
    },
    async () => {
      await assert.rejects(MediaLibrary.requestPermissionsAsync(true), /without granting/);
    },
  );
  await withWx(
    {
      getSetting(options) {
        options.success({ authSetting: [] });
      },
    },
    async () => {
      await assert.rejects(MediaLibrary.getPermissionsAsync(true), /invalid/);
    },
  );
});

test('legacy media saving waits for native success and dispatches real local image or mp4 paths', async () => {
  const calls: any[] = [];
  let callback: any;
  await withWx(
    {
      saveImageToPhotosAlbum(options) {
        calls.push(['image', options.filePath]);
        callback = options;
      },
      saveVideoToPhotosAlbum(options) {
        calls.push(['video', options.filePath]);
        callback = options;
      },
    },
    async () => {
      let settled = false;
      const saved = LegacyMediaLibrary.saveToLibraryAsync('wxfile://tmp/image.jpg').then((value) => {
        settled = true;
        return value;
      });
      await Promise.resolve();
      assert.equal(settled, false);
      callback.success({ errMsg: 'saveImageToPhotosAlbum:ok' });
      assert.equal(await saved, undefined);
      const video = LegacyMediaLibrary.saveToLibraryAsync('http://tmp/video.MP4');
      callback.success();
      await video;
      assert.deepEqual(calls, [
        ['image', 'wxfile://tmp/image.jpg'],
        ['video', 'http://tmp/video.MP4'],
      ]);
      const failure = { errMsg: 'saveImageToPhotosAlbum:fail permission denied' };
      const denied = LegacyMediaLibrary.saveToLibraryAsync('/usr/image.png');
      callback.fail(failure);
      await assert.rejects(denied, (error) => error === failure);
    },
  );
});

test('legacy media saving rejects unsupported sources before invoking native APIs', async () => {
  let calls = 0;
  await withWx(
    {
      saveImageToPhotosAlbum() {
        calls++;
      },
      saveVideoToPhotosAlbum() {
        calls++;
      },
    },
    async () => {
      for (const source of [
        '',
        undefined,
        12,
        'https://example.invalid/image.jpg',
        'file:///tmp/image.jpg',
        'wxfile://tmp/audio.mp3',
        'wxfile://tmp/no-extension',
        'wxfile://tmp/image.jpg?token=1',
        'wxfile://tmp/../image.jpg',
        'wxfile://tmp/image\u0000.jpg',
      ]) {
        await assert.rejects(LegacyMediaLibrary.saveToLibraryAsync(source as any), {
          code: 'ERR_MEDIA_LIBRARY_UNAVAILABLE',
        });
      }
      assert.equal(calls, 0);
    },
  );
  const failure = new Error('native throw');
  await withWx(
    {
      saveImageToPhotosAlbum() {
        throw failure;
      },
    },
    async () => {
      await assert.rejects(
        LegacyMediaLibrary.saveToLibraryAsync('wxfile://tmp/image.png'),
        (error) => error === failure,
      );
    },
  );
  await withWx({}, async () => {
    await assert.rejects(LegacyMediaLibrary.saveToLibraryAsync('wxfile://tmp/video.mp4'), {
      code: 'ERR_MEDIA_LIBRARY_UNAVAILABLE',
    });
  });
});

test('SDK 58 media-library class identity and legacy root saving fail before side effects', async () => {
  await withWx(
    new Proxy(
      {},
      {
        get() {
          throw new Error('unexpected native access');
        },
      },
    ),
    async () => {
      for (const Class of [MediaLibrary.Asset, MediaLibrary.Album, MediaLibrary.Query]) {
        assert.throws(() => new Class('fake-id'), { code: 'ERR_MEDIA_LIBRARY_UNAVAILABLE' });
      }
      await assert.rejects(MediaLibrary.Asset.create('wxfile://tmp/image.png'), {
        code: 'ERR_MEDIA_LIBRARY_UNAVAILABLE',
      });
      await assert.rejects(MediaLibrary.Album.getAll(), { code: 'ERR_MEDIA_LIBRARY_UNAVAILABLE' });
      await assert.rejects(MediaLibrary.saveToLibraryAsync('wxfile://tmp/image.png'), {
        code: 'ERR_MEDIA_LIBRARY_UNAVAILABLE',
      });
      await assert.rejects(MediaLibrary.isAvailableAsync(), { code: 'ERR_MEDIA_LIBRARY_UNAVAILABLE' });
      assert.equal(await LegacyMediaLibrary.isAvailableAsync(), false);
      assert.throws(() => MediaLibrary.addListener(() => {}), { code: 'ERR_MEDIA_LIBRARY_UNAVAILABLE' });
      assert.throws(() => MediaLibrary.removeAllListeners(), { code: 'ERR_MEDIA_LIBRARY_UNAVAILABLE' });
    },
  );
  assert.equal(MediaLibrary.MediaType.IMAGE, 'image');
  assert.equal(LegacyMediaLibrary.MediaType.photo, 'photo');
  assert.equal(MediaLibrary.AssetField.CREATION_TIME, 'creationTime');
  assert.equal(MediaLibrary.MediaSubtype.SCREEN_RECORDING, 'screenRecording');
  let removed = 0;
  LegacyMediaLibrary.removeSubscription({
    remove() {
      removed++;
    },
  });
  assert.equal(removed, 1);
});

test('Web preview cannot invoke wx for media-library permissions or saving', async () => {
  const previous = (globalThis as any).__RN_WEAPP_WEB__;
  (globalThis as any).__RN_WEAPP_WEB__ = true;
  try {
    await withWx(
      new Proxy(
        {},
        {
          get() {
            throw new Error('unexpected Web wx access');
          },
        },
      ),
      async () => {
        await assert.rejects(MediaLibrary.getPermissionsAsync(true), { code: 'ERR_MEDIA_LIBRARY_UNAVAILABLE' });
        await assert.rejects(MediaLibrary.requestPermissionsAsync(true), { code: 'ERR_MEDIA_LIBRARY_UNAVAILABLE' });
        await assert.rejects(LegacyMediaLibrary.saveToLibraryAsync('wxfile://tmp/image.png'), {
          code: 'ERR_MEDIA_LIBRARY_UNAVAILABLE',
        });
        assert.equal(await Sharing.isAvailableAsync(), false);
        await assert.rejects(WebBrowser.openBrowserAsync('https://example.invalid'), {
          code: 'ERR_WEB_BROWSER_UNAVAILABLE',
        });
        await assert.rejects(Notifications.requestPermissionsAsync(), { code: 'ERR_NOTIFICATIONS_UNAVAILABLE' });
      },
    );
  } finally {
    if (previous === undefined) delete (globalThis as any).__RN_WEAPP_WEB__;
    else (globalThis as any).__RN_WEAPP_WEB__ = previous;
  }
});

test('expo-clipboard resolves only after native success and reads current plain text', async () => {
  const clipboard = await import('../packages/shims/src/shims/expo-clipboard.js');
  const requests: any[] = [];
  await withWx(
    {
      setClipboardData(options) {
        requests.push(['write', options]);
      },
      getClipboardData(options) {
        requests.push(['read', options]);
      },
    },
    async () => {
      let settled = false;
      const write = clipboard.setStringAsync('剪贴板 café').then((result) => {
        settled = true;
        return result;
      });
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
      const cleared = clipboard.setStringAsync('', {
        inputFormat: clipboard.StringFormat.PLAIN_TEXT,
        android: { isSensitive: false },
      });
      assert.equal(requests[4][1].data, '');
      requests[4][1].success();
      assert.equal(await cleared, true);
    },
  );
});

test('expo-clipboard propagates native failures and rejects malformed success data', async () => {
  const clipboard = await import('../packages/shims/src/shims/expo-clipboard.js');
  const failure = { errMsg: 'clipboard permission denied' };
  await withWx(
    {
      setClipboardData({ fail }) {
        fail(failure);
      },
      getClipboardData({ fail }) {
        fail(failure);
      },
    },
    async () => {
      for (const operation of [
        () => clipboard.setStringAsync('text'),
        clipboard.getStringAsync,
        clipboard.hasStringAsync,
      ]) {
        await assert.rejects(operation(), (error) => error === failure);
      }
    },
  );
  const thrown = new Error('native clipboard threw');
  await withWx(
    {
      setClipboardData() {
        throw thrown;
      },
      getClipboardData() {
        throw thrown;
      },
    },
    async () => {
      await assert.rejects(clipboard.setStringAsync('text'), (error) => error === thrown);
      await assert.rejects(clipboard.getStringAsync(), (error) => error === thrown);
    },
  );
  for (const data of [undefined, null, 42, {}]) {
    await withWx(
      {
        getClipboardData({ success }) {
          queueMicrotask(() => success({ data }));
        },
      },
      async () => {
        await assert.rejects(clipboard.getStringAsync(), /returned no text/);
        await assert.rejects(clipboard.hasStringAsync(), /returned no text/);
      },
    );
  }
});

test('expo-clipboard fails closed without native APIs and in Web even when wx exists', async (t) => {
  const clipboard = await import('../packages/shims/src/shims/expo-clipboard.js');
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
  await withWx(
    {
      getClipboardData() {
        accesses++;
      },
      setClipboardData() {
        accesses++;
      },
    },
    async () => {
      await assert.rejects(clipboard.getStringAsync(), /Web preview/);
      await assert.rejects(clipboard.setStringAsync('text'), /Web preview/);
      await assert.rejects(clipboard.hasStringAsync(), /Web preview/);
      assert.equal(accesses, 0);
    },
  );
});

test('expo-clipboard rejects formats and sensitive writes before accessing the clipboard', async () => {
  const clipboard = await import('../packages/shims/src/shims/expo-clipboard.js');
  let accesses = 0;
  await withWx(
    {
      getClipboardData() {
        accesses++;
      },
      setClipboardData() {
        accesses++;
      },
    },
    async () => {
      await assert.rejects(
        clipboard.getStringAsync({ preferredFormat: clipboard.StringFormat.HTML }),
        /only plain text/,
      );
      await assert.rejects(
        clipboard.setStringAsync('<b>text</b>', { inputFormat: clipboard.StringFormat.HTML }),
        /only plain text/,
      );
      await assert.rejects(
        clipboard.setStringAsync('secret', { android: { isSensitive: true } }),
        /sensitive clipboard protection/,
      );
      await assert.rejects(clipboard.setStringAsync(42 as any), TypeError);
      assert.equal(accesses, 0);
    },
  );
});

test('expo-clipboard exposes unsupported capabilities without simulating their success', async () => {
  const clipboard = await import('../packages/shims/src/shims/expo-clipboard.js');
  assert.deepEqual(clipboard.StringFormat, { PLAIN_TEXT: 'plainText', HTML: 'html' });
  assert.deepEqual(clipboard.ContentType, { PLAIN_TEXT: 'plain-text', HTML: 'html', IMAGE: 'image', URL: 'url' });
  for (const operation of [
    () => clipboard.getImageAsync({ format: 'png' }),
    () => clipboard.setImageAsync('encoded'),
    clipboard.hasImageAsync,
    clipboard.getUrlAsync,
    () => clipboard.setUrlAsync('https://example.test'),
    clipboard.hasUrlAsync,
  ])
    await assert.rejects(operation(), { code: 'ERR_CLIPBOARD_UNAVAILABLE' });
  assert.throws(() => clipboard.setString('text'), /use setStringAsync/);
  let callbacks = 0;
  assert.throws(
    () =>
      clipboard.addClipboardListener(() => {
        callbacks++;
      }),
    /subscriptions/,
  );
  assert.equal(clipboard.isPasteButtonAvailable, false);
  assert.equal(clipboard.ClipboardPasteButton(), null);
  assert.equal(callbacks, 0);
  let removals = 0;
  clipboard.removeClipboardListener({
    remove() {
      removals++;
    },
  });
  assert.equal(removals, 1);
  assert.equal(clipboard.default.setStringAsync, clipboard.setStringAsync);
});

function flushLocationWork(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

function fakeLocationWx(overrides = {}) {
  const positions: any[] = [];
  const starts: any[] = [];
  const stops: any[] = [];
  const changes = new Set<(event?: any) => void>();
  const errors = new Set<(error: any) => void>();
  const removedChanges: any[] = [];
  const removedErrors: any[] = [];
  const operations: string[] = [];
  const api = {
    getLocation(options: any) {
      positions.push(options);
    },
    startLocationUpdate(options: any) {
      operations.push('start');
      starts.push(options);
    },
    stopLocationUpdate(options: any) {
      operations.push('stop');
      stops.push(options);
    },
    onLocationChange(callback: (event?: any) => void) {
      changes.add(callback);
    },
    offLocationChange(callback: (event?: any) => void) {
      assert.equal(typeof callback, 'function', 'never remove all native listeners');
      removedChanges.push(callback);
      changes.delete(callback);
    },
    onLocationChangeError(callback: (error: any) => void) {
      errors.add(callback);
    },
    offLocationChangeError(callback: (error: any) => void) {
      assert.equal(typeof callback, 'function', 'never remove all native error listeners');
      removedErrors.push(callback);
      errors.delete(callback);
    },
    ...overrides,
  };
  return {
    api,
    positions,
    starts,
    stops,
    changes,
    errors,
    removedChanges,
    removedErrors,
    operations,
    emit(event: any = { latitude: 31.2, longitude: 121.5 }) {
      for (const callback of [...changes]) callback(event);
    },
    emitError(error: any) {
      for (const callback of [...errors]) callback(error);
    },
  };
}

test('expo-location requests WGS84 with the accuracy threshold and timestamps callback receipt', async (t) => {
  const location = await import('../packages/shims/src/shims/expo-location.js');
  assert.deepEqual(location.Accuracy, { Lowest: 1, Low: 2, Balanced: 3, High: 4, Highest: 5, BestForNavigation: 6 });
  let now = 100;
  t.mock.method(Date, 'now', () => now);
  const requests: any[] = [];
  await withWx(
    {
      getLocation(options: any) {
        requests.push(options);
      },
    },
    async () => {
      for (const accuracy of [undefined, 1, 2, 3, 4, 5, 6]) {
        now = 100;
        let settled = false;
        const pending = location.getCurrentPositionAsync(accuracy === undefined ? {} : { accuracy }).then((result) => {
          settled = true;
          return result;
        });
        const request = requests.at(-1);
        assert.equal(request.type, 'wgs84');
        assert.equal(request.isHighAccuracy, (accuracy ?? 3) >= 4);
        await Promise.resolve();
        assert.equal(settled, false);
        now = 250;
        request.success({
          latitude: 30,
          longitude: 120,
          horizontalAccuracy: 2,
          accuracy: 8,
          speed: 0,
          altitude: 50,
          altitudeAccuracy: 4,
          heading: 90,
          timestamp: 1,
        });
        assert.deepEqual(await pending, {
          coords: {
            latitude: 30,
            longitude: 120,
            accuracy: 2,
            speed: 0,
            altitude: null,
            altitudeAccuracy: null,
            heading: null,
          },
          timestamp: 250,
        });
      }
    },
  );
});

test('expo-location normalizes optional measurements without inventing unsupported fields', async () => {
  const location = await import('../packages/shims/src/shims/expo-location.js');
  for (const [native, accuracy, speed] of [
    [{}, null, null],
    [{ horizontalAccuracy: 0, accuracy: 9, speed: 2.5 }, 0, 2.5],
    [{ horizontalAccuracy: -1, accuracy: 4, speed: -1 }, 4, null],
    [{ horizontalAccuracy: NaN, accuracy: 0, speed: Infinity }, 0, null],
    [{ horizontalAccuracy: '2', accuracy: 3, speed: '1' }, 3, null],
    [{ horizontalAccuracy: Infinity, accuracy: -1, speed: NaN }, null, null],
    [{ horizontalAccuracy: null, accuracy: '3', speed: null }, null, null],
  ] as const) {
    await withWx(
      {
        getLocation({ success }: any) {
          queueMicrotask(() => success({ latitude: -90, longitude: 180, ...native }));
        },
      },
      async () => {
        const result = await location.getCurrentPositionAsync();
        assert.deepEqual(result.coords, {
          latitude: -90,
          longitude: 180,
          accuracy,
          speed,
          altitude: null,
          altitudeAccuracy: null,
          heading: null,
        });
        assert.equal(typeof result.timestamp, 'number');
      },
    );
  }
});

test('expo-location rejects missing, nonfinite, nonnumeric and out-of-range coordinates', async () => {
  const location = await import('../packages/shims/src/shims/expo-location.js');
  for (const result of [
    undefined,
    null,
    {},
    { latitude: 0 },
    { longitude: 0 },
    ...[NaN, Infinity, -Infinity, '0', null, 90.01, -90.01].map((latitude) => ({ latitude, longitude: 0 })),
    ...[NaN, Infinity, -Infinity, '0', null, 180.01, -180.01].map((longitude) => ({ latitude: 0, longitude })),
  ]) {
    await withWx(
      {
        getLocation({ success }: any) {
          queueMicrotask(() => success(result));
        },
      },
      async () => {
        await assert.rejects(location.getCurrentPositionAsync(), /invalid coordinates/);
      },
    );
  }
});

test('expo-location preserves native one-shot failures and synchronous throws', async () => {
  const location = await import('../packages/shims/src/shims/expo-location.js');
  const failure = { errMsg: 'getLocation:fail privacy authorization required', errCode: 102 };
  await withWx(
    {
      getLocation({ fail }: any) {
        queueMicrotask(() => fail(failure));
      },
    },
    async () => {
      await assert.rejects(location.getCurrentPositionAsync(), (error) => error === failure);
    },
  );
  const thrown = new Error('location configuration missing');
  await withWx(
    {
      getLocation() {
        throw thrown;
      },
    },
    async () => {
      await assert.rejects(location.getCurrentPositionAsync(), (error) => error === thrown);
    },
  );
});

test('expo-location validates accuracy and rejects unsupported options before native access', async () => {
  const location = await import('../packages/shims/src/shims/expo-location.js');
  let accesses = 0;
  const native = fakeLocationWx({
    getLocation() {
      accesses++;
    },
    startLocationUpdate() {
      accesses++;
    },
  });
  await withWx(native.api, async () => {
    for (const accuracy of [0, 7, -1, 3.5, NaN, Infinity, '4', null]) {
      await assert.rejects(location.getCurrentPositionAsync({ accuracy } as any), TypeError);
      await assert.rejects(
        location.watchPositionAsync({ accuracy } as any, () => {}),
        TypeError,
      );
    }
    for (const options of [{ timeInterval: 1 }, { distanceInterval: 10 }, { mayShowUserSettingsDialog: true }]) {
      await assert.rejects(location.getCurrentPositionAsync(options), { code: 'ERR_LOCATION_UNAVAILABLE' });
      await assert.rejects(
        location.watchPositionAsync(options, () => {}),
        { code: 'ERR_LOCATION_UNAVAILABLE' },
      );
    }
    await assert.rejects(location.watchPositionAsync({}, null as any), TypeError);
    await assert.rejects(
      location.watchPositionAsync({}, () => {}, true as any),
      TypeError,
    );
    assert.equal(accesses, 0);
    assert.equal(native.changes.size, 0);
  });
  await withWx(
    {
      getLocation({ success }: any) {
        success({ latitude: 0, longitude: 0 });
      },
    },
    async () => {
      assert.equal(
        (
          await location.getCurrentPositionAsync({
            timeInterval: 0,
            distanceInterval: 0,
            mayShowUserSettingsDialog: false,
          })
        ).coords.latitude,
        0,
      );
    },
  );
});

test('expo-location queries actual foreground permission states without caching', async () => {
  const location = await import('../packages/shims/src/shims/expo-location.js');
  const requests: any[] = [];
  await withWx(
    {
      getSetting(options: any) {
        requests.push(options);
      },
    },
    async () => {
      for (const [value, status, granted, canAskAgain] of [
        [undefined, 'undetermined', false, true],
        [true, 'granted', true, true],
        [false, 'denied', false, false],
      ] as const) {
        const pending = location.getForegroundPermissionsAsync();
        requests.at(-1).success({ authSetting: { 'scope.userLocation': value, 'scope.camera': true } });
        assert.deepEqual(await pending, { status, granted, canAskAgain, expires: 'never' });
      }
      const missingScope = location.getForegroundPermissionsAsync();
      requests.at(-1).success({ authSetting: {} });
      assert.equal((await missingScope).status, 'undetermined');
      assert.equal(requests.length, 4);
    },
  );
});

test('expo-location does not authorize already granted or refused foreground permission', async () => {
  const location = await import('../packages/shims/src/shims/expo-location.js');
  for (const granted of [true, false]) {
    let queries = 0;
    let authorizations = 0;
    await withWx(
      {
        getSetting({ success }: any) {
          queries++;
          queueMicrotask(() => success({ authSetting: { 'scope.userLocation': granted } }));
        },
        authorize() {
          authorizations++;
        },
      },
      async () => {
        assert.deepEqual(await location.requestForegroundPermissionsAsync(), {
          status: granted ? 'granted' : 'denied',
          granted,
          canAskAgain: granted,
          expires: 'never',
        });
        assert.equal(queries, 1);
        assert.equal(authorizations, 0);
      },
    );
  }
});

test('expo-location authorizes only undetermined permission and verifies native success', async () => {
  const location = await import('../packages/shims/src/shims/expo-location.js');
  const queries: any[] = [];
  const authorizations: any[] = [];
  await withWx(
    {
      getSetting(options: any) {
        queries.push(options);
      },
      authorize(options: any) {
        authorizations.push(options);
      },
    },
    async () => {
      let settled = false;
      const pending = location.requestForegroundPermissionsAsync().then((permission) => {
        settled = true;
        return permission;
      });
      assert.equal(queries.length, 1);
      assert.equal(authorizations.length, 0);
      queries[0].success({ authSetting: {} });
      await flushLocationWork();
      assert.equal(authorizations.length, 1);
      assert.equal(authorizations[0].scope, 'scope.userLocation');
      assert.equal(queries.length, 1);
      authorizations[0].success();
      await flushLocationWork();
      assert.equal(queries.length, 2);
      assert.equal(settled, false);
      queries[1].success({ authSetting: { 'scope.userLocation': true } });
      assert.deepEqual(await pending, { status: 'granted', granted: true, canAskAgain: true, expires: 'never' });
    },
  );
});

test('expo-location rejects authorize success that leaves permission undetermined or denied', async () => {
  const location = await import('../packages/shims/src/shims/expo-location.js');
  for (const authSetting of [{}, { 'scope.userLocation': false }]) {
    let queries = 0;
    let authorizations = 0;
    await withWx(
      {
        getSetting({ success }: any) {
          queueMicrotask(() => success({ authSetting: ++queries === 1 ? {} : authSetting }));
        },
        authorize({ success }: any) {
          authorizations++;
          queueMicrotask(() => success());
        },
      },
      async () => {
        await assert.rejects(location.requestForegroundPermissionsAsync(), /succeeded without granting/);
        assert.equal(queries, 2);
        assert.equal(authorizations, 1);
      },
    );
  }
});

test('expo-location preserves query, authorization and verification failures rather than fabricating denial', async () => {
  const location = await import('../packages/shims/src/shims/expo-location.js');
  for (const stage of ['query', 'initial', 'authorize', 'verify']) {
    for (const sync of [false, true]) {
      const failure = sync
        ? new Error(`${stage}: native configuration threw`)
        : { errMsg: `${stage}: privacy agreement missing`, errCode: 200 };
      const calls: string[] = [];
      let queries = 0;
      const failNative = (options: any) => {
        if (sync) throw failure;
        queueMicrotask(() => options.fail(failure));
      };
      await withWx(
        {
          getSetting(options: any) {
            calls.push('getSetting');
            queries++;
            if (stage === 'query' || stage === 'initial' || (stage === 'verify' && queries === 2)) failNative(options);
            else queueMicrotask(() => options.success({ authSetting: {} }));
          },
          authorize(options: any) {
            calls.push('authorize');
            if (stage === 'authorize') failNative(options);
            else queueMicrotask(() => options.success());
          },
        },
        async () => {
          await assert.rejects(
            stage === 'query' ? location.getForegroundPermissionsAsync() : location.requestForegroundPermissionsAsync(),
            (error) => error === failure,
          );
          assert.deepEqual(
            calls,
            stage === 'verify'
              ? ['getSetting', 'authorize', 'getSetting']
              : stage === 'authorize'
                ? ['getSetting', 'authorize']
                : ['getSetting'],
          );
        },
      );
    }
  }
});

test('expo-location rejects missing or malformed authorization settings, not just missing scope', async () => {
  const location = await import('../packages/shims/src/shims/expo-location.js');
  for (const result of [
    undefined,
    null,
    {},
    { authSetting: null },
    { authSetting: [] },
    { authSetting: 'yes' },
    ...['true', 1, null].map((value) => ({ authSetting: { 'scope.userLocation': value } })),
  ]) {
    let authorizations = 0;
    await withWx(
      {
        getSetting({ success }: any) {
          queueMicrotask(() => success(result));
        },
        authorize() {
          authorizations++;
        },
      },
      async () => {
        await assert.rejects(location.getForegroundPermissionsAsync(), /invalid authorization settings/);
        await assert.rejects(location.requestForegroundPermissionsAsync(), /invalid authorization settings/);
        assert.equal(authorizations, 0);
      },
    );
  }
});

test('expo-location fails closed without wx or each required native capability', async () => {
  const location = await import('../packages/shims/src/shims/expo-location.js');
  const operations = [
    () => location.getCurrentPositionAsync(),
    () => location.getForegroundPermissionsAsync(),
    () => location.requestForegroundPermissionsAsync(),
    () => location.hasServicesEnabledAsync(),
    () => location.watchPositionAsync({}, () => {}),
  ];
  for (const api of [undefined, {}, { getLocation: true, getSetting: true, authorize: true, getSystemSetting: true }]) {
    await withWx(api, async () => {
      for (const operation of operations) await assert.rejects(operation(), { code: 'ERR_LOCATION_UNAVAILABLE' });
    });
  }
  for (const method of [
    'getLocation',
    'startLocationUpdate',
    'stopLocationUpdate',
    'onLocationChange',
    'offLocationChange',
    'onLocationChangeError',
    'offLocationChangeError',
  ]) {
    const native = fakeLocationWx({ [method]: undefined });
    await withWx(native.api, async () => {
      await assert.rejects(
        location.watchPositionAsync({}, () => {}),
        { code: 'ERR_LOCATION_UNAVAILABLE', message: new RegExp(`wx\\.${method}`) },
      );
      assert.equal(native.starts.length, 0);
      assert.equal(native.changes.size, 0);
      assert.equal(native.errors.size, 0);
    });
  }
  await withWx(
    {
      getSetting() {
        assert.fail('missing authorize must fail before querying');
      },
    },
    async () => {
      await assert.rejects(location.requestForegroundPermissionsAsync(), {
        code: 'ERR_LOCATION_UNAVAILABLE',
        message: /wx\.authorize/,
      });
    },
  );
});

test('expo-location Web guard denies native operations even with injected wx', async (t) => {
  const location = await import('../packages/shims/src/shims/expo-location.js');
  const previousWeb = globalThis.__RN_WEAPP_WEB__;
  t.after(() => {
    if (previousWeb === undefined) delete (globalThis as any).__RN_WEAPP_WEB__;
    else globalThis.__RN_WEAPP_WEB__ = previousWeb;
  });
  globalThis.__RN_WEAPP_WEB__ = true;
  let accesses = 0;
  const native = fakeLocationWx({
    getLocation() {
      accesses++;
    },
    getSetting() {
      accesses++;
    },
    authorize() {
      accesses++;
    },
    getSystemSetting() {
      accesses++;
    },
  });
  await withWx(native.api, async () => {
    for (const operation of [
      () => location.getCurrentPositionAsync(),
      () => location.getForegroundPermissionsAsync(),
      () => location.requestForegroundPermissionsAsync(),
      () => location.hasServicesEnabledAsync(),
      () => location.watchPositionAsync({}, () => {}),
    ])
      await assert.rejects(operation(), { code: 'ERR_LOCATION_UNAVAILABLE', message: /Web preview/ });
    assert.equal(await location.isBackgroundLocationAvailableAsync(), false);
    assert.equal(accesses, 0);
    assert.equal(native.starts.length, 0);
    assert.equal(native.changes.size, 0);
  });
});

test('expo-location services availability uses only actual boolean system state', async () => {
  const location = await import('../packages/shims/src/shims/expo-location.js');
  let enabled = true;
  let queries = 0;
  await withWx(
    {
      getSystemSetting() {
        queries++;
        return { locationEnabled: enabled };
      },
    },
    async () => {
      assert.equal(await location.hasServicesEnabledAsync(), true);
      enabled = false;
      assert.equal(await location.hasServicesEnabledAsync(), false);
      assert.equal(queries, 2);
    },
  );
  for (const result of [
    undefined,
    null,
    {},
    { locationEnabled: 'true' },
    { locationEnabled: 1 },
    { locationEnabled: null },
  ]) {
    await withWx(
      {
        getSystemSetting() {
          return result;
        },
      },
      async () => {
        await assert.rejects(location.hasServicesEnabledAsync(), { code: 'ERR_LOCATION_UNAVAILABLE' });
      },
    );
  }
  const failure = new Error('system settings failed');
  await withWx(
    {
      getSystemSetting() {
        throw failure;
      },
    },
    async () => {
      await assert.rejects(location.hasServicesEnabledAsync(), (error) => error === failure);
    },
  );
});

test('expo-location exposes unsupported APIs as coded failures and background availability as false', async () => {
  const location = await import('../packages/shims/src/shims/expo-location.js');
  let callbacks = 0;
  for (const api of [undefined, fakeLocationWx().api]) {
    await withWx(api, async () => {
      for (const operation of [
        () => location.getLastKnownPositionAsync(),
        () => location.getBackgroundPermissionsAsync(),
        () => location.requestBackgroundPermissionsAsync(),
        () => location.startLocationUpdatesAsync('task'),
        () => location.stopLocationUpdatesAsync('task'),
        () => location.hasStartedLocationUpdatesAsync('task'),
        () => location.geocodeAsync('address'),
        () => location.reverseGeocodeAsync({ latitude: 0, longitude: 0 }),
        () => location.getHeadingAsync(),
        () =>
          location.watchHeadingAsync(() => {
            callbacks++;
          }),
        () => location.getProviderStatusAsync(),
        () => location.enableNetworkProviderAsync(),
        () => location.startGeofencingAsync('task', []),
        () => location.stopGeofencingAsync('task'),
        () => location.hasStartedGeofencingAsync('task'),
      ])
        await assert.rejects(operation(), { code: 'ERR_LOCATION_UNAVAILABLE' });
      assert.throws(() => location.useBackgroundPermissions(), { code: 'ERR_LOCATION_UNAVAILABLE' });
      assert.equal(await location.isBackgroundLocationAvailableAsync(), false);
    });
  }
  assert.equal(callbacks, 0);
  assert.equal(location.default.watchPositionAsync, location.watchPositionAsync);
  assert.equal(location.default.useForegroundPermissions, location.useForegroundPermissions);
});

test('expo-location watchers share WGS84 reads, coalesce inflight triggers and use highest accuracy', async () => {
  const location = await import('../packages/shims/src/shims/expo-location.js');
  const native = fakeLocationWx();
  const lowResults: any[] = [];
  const highResults: any[] = [];
  await withWx(native.api, async () => {
    const pending = [
      location.watchPositionAsync({ accuracy: 2 }, (result) => lowResults.push(result)),
      location.watchPositionAsync({ accuracy: 6 }, (result) => highResults.push(result)),
    ];
    await flushLocationWork();
    assert.equal(native.starts.length, 1);
    assert.equal(native.starts[0].type, 'wgs84');
    native.starts[0].success();
    const [low, high] = await Promise.all(pending);
    assert.equal(native.changes.size, 1);
    assert.equal(native.errors.size, 1);
    assert.equal(native.positions.length, 0, 'starting a watch does not fabricate a fix');
    native.emit({ latitude: 31.2, longitude: 121.5, timestamp: 1 });
    native.emit();
    native.emit();
    assert.equal(native.positions.length, 1);
    assert.equal(native.positions[0].type, 'wgs84');
    assert.equal(native.positions[0].isHighAccuracy, true);
    assert.equal(lowResults.length, 0);
    native.positions[0].success({ latitude: 30, longitude: 120 });
    await flushLocationWork();
    assert.equal(lowResults.length, 1);
    assert.equal(highResults.length, 1);
    assert.equal(lowResults[0], highResults[0], 'one native fix is shared');
    assert.deepEqual(
      [lowResults[0].coords.latitude, lowResults[0].coords.longitude],
      [30, 120],
      'continuous GCJ02 coordinates never escape',
    );
    assert.equal(native.positions.length, 1, 'inflight triggers are coalesced rather than queued');
    high.remove();
    native.emit();
    assert.equal(native.positions.length, 2);
    assert.equal(native.positions[1].isHighAccuracy, false);
    native.positions[1].success({ latitude: 0, longitude: 0 });
    await flushLocationWork();
    assert.equal(lowResults.length, 2);
    assert.equal(highResults.length, 1);
    assert.equal(native.stops.length, 0);
    low.remove();
    await flushLocationWork();
    native.stops[0].success();
    await flushLocationWork();
  });
});

test('expo-location removal is immediate and refcounted with callback-specific foreign-safe cleanup', async () => {
  const location = await import('../packages/shims/src/shims/expo-location.js');
  const native = fakeLocationWx();
  const foreignChanges: any[] = [];
  const foreignErrors: any[] = [];
  const foreignChange = (event: any) => {
    foreignChanges.push(event);
  };
  const foreignError = (error: any) => {
    foreignErrors.push(error);
  };
  native.api.onLocationChange(foreignChange);
  native.api.onLocationChangeError(foreignError);
  const firstResults: any[] = [];
  const secondResults: any[] = [];
  const firstErrors: string[] = [];
  const secondErrors: string[] = [];
  await withWx(native.api, async () => {
    const pending = [
      location.watchPositionAsync(
        {},
        (result) => firstResults.push(result),
        (error) => firstErrors.push(error),
      ),
      location.watchPositionAsync(
        {},
        (result) => secondResults.push(result),
        (error) => secondErrors.push(error),
      ),
    ];
    await flushLocationWork();
    native.starts[0].success();
    const [first, second] = await Promise.all(pending);
    const ownChange = [...native.changes].find((callback) => callback !== foreignChange)!;
    const ownError = [...native.errors].find((callback) => callback !== foreignError)!;
    native.emit();
    first.remove();
    first.remove();
    native.emitError({ errMsg: 'native update failed' });
    native.positions[0].success({ latitude: 1, longitude: 2 });
    await flushLocationWork();
    assert.deepEqual(firstResults, []);
    assert.deepEqual(firstErrors, []);
    assert.equal(secondResults.length, 1);
    assert.deepEqual(secondErrors, ['native update failed']);
    assert.equal(native.stops.length, 0);
    second.remove();
    second.remove();
    assert.equal(native.stops.length, 0, 'last removal queues stop asynchronously');
    ownChange();
    ownError(new Error('late error'));
    assert.equal(native.positions.length, 1);
    assert.deepEqual(secondErrors, ['native update failed']);
    await flushLocationWork();
    assert.equal(native.stops.length, 1);
    assert.deepEqual(native.removedChanges, []);
    assert.deepEqual(native.removedErrors, []);
    native.stops[0].success();
    await flushLocationWork();
    assert.deepEqual(native.removedChanges, [ownChange]);
    assert.deepEqual(native.removedErrors, [ownError]);
    assert.deepEqual([...native.changes], [foreignChange]);
    assert.deepEqual([...native.errors], [foreignError]);
    native.emit({ latitude: 7, longitude: 8 });
    native.emitError('foreign only');
    assert.equal(foreignChanges.length, 2);
    assert.deepEqual(foreignErrors, [{ errMsg: 'native update failed' }, 'foreign only']);
    assert.equal(native.positions.length, 1);
  });
});

test('expo-location serializes restart behind completion of the last watcher stop', async () => {
  const location = await import('../packages/shims/src/shims/expo-location.js');
  const native = fakeLocationWx();
  await withWx(native.api, async () => {
    const firstPending = location.watchPositionAsync({}, () => {});
    await flushLocationWork();
    native.starts[0].success();
    const first = await firstPending;
    first.remove();
    await flushLocationWork();
    assert.equal(native.stops.length, 1);
    let restarted = false;
    const nextPending = location
      .watchPositionAsync({ accuracy: 4 }, () => {})
      .then((watcher) => {
        restarted = true;
        return watcher;
      });
    await flushLocationWork();
    assert.equal(restarted, false);
    assert.deepEqual(native.operations, ['start', 'stop']);
    native.stops[0].success();
    await flushLocationWork();
    assert.deepEqual(native.operations, ['start', 'stop', 'start']);
    assert.equal(native.removedChanges.length, 1);
    assert.equal(native.changes.size, 1);
    native.starts[1].success();
    const next = await nextPending;
    next.remove();
    await flushLocationWork();
    native.stops[1].success();
    await flushLocationWork();
    assert.equal(native.changes.size, 0);
    assert.equal(native.errors.size, 0);
  });
});

test('expo-location start failure unregisters listeners and allows a queued watcher to retry', async () => {
  const location = await import('../packages/shims/src/shims/expo-location.js');
  const native = fakeLocationWx();
  const failure = { errMsg: 'startLocationUpdate:fail permission denied' };
  await withWx(native.api, async () => {
    const failedResults: any[] = [];
    const retryResults: any[] = [];
    const firstPending = location.watchPositionAsync({}, (result) => failedResults.push(result));
    const rejected = assert.rejects(firstPending, (error) => error === failure);
    const retryPending = location.watchPositionAsync({}, (result) => retryResults.push(result));
    await flushLocationWork();
    assert.equal(native.starts.length, 1);
    native.starts[0].fail(failure);
    await rejected;
    await flushLocationWork();
    assert.equal(native.removedChanges.length, 1);
    assert.equal(native.removedErrors.length, 1);
    assert.equal(native.starts.length, 2);
    assert.equal(native.changes.size, 1);
    assert.equal(native.errors.size, 1);
    native.starts[1].success();
    const retry = await retryPending;
    native.emit();
    native.positions[0].success({ latitude: 1, longitude: 2 });
    await flushLocationWork();
    assert.deepEqual(failedResults, []);
    assert.equal(retryResults.length, 1);
    retry.remove();
    await flushLocationWork();
    native.stops[0].success();
    await flushLocationWork();
  });
});

test('expo-location synchronous start throws preserve identity and do not poison retry', async () => {
  const location = await import('../packages/shims/src/shims/expo-location.js');
  const failure = new Error('native start configuration threw');
  let broken = true;
  const native = fakeLocationWx({
    startLocationUpdate({ success }: any) {
      if (broken) throw failure;
      queueMicrotask(() => success());
    },
  });
  await withWx(native.api, async () => {
    await assert.rejects(
      location.watchPositionAsync({}, () => {}),
      (error) => error === failure,
    );
    assert.equal(native.changes.size, 0);
    assert.equal(native.errors.size, 0);
    assert.equal(native.removedChanges.length, 1);
    assert.equal(native.removedErrors.length, 1);
    broken = false;
    const watcher = await location.watchPositionAsync({}, () => {});
    assert.equal(native.changes.size, 1);
    watcher.remove();
    await flushLocationWork();
    native.stops[0].success();
    await flushLocationWork();
  });
});

test('expo-location failed stops report errors and retain started ownership until a successful retry', async () => {
  const location = await import('../packages/shims/src/shims/expo-location.js');
  for (const sync of [false, true]) {
    const failure = sync ? new Error('native stop threw') : { errMsg: 'stopLocationUpdate:fail busy' };
    let broken = true;
    const stopRequests: any[] = [];
    const native = fakeLocationWx({
      stopLocationUpdate(options: any) {
        stopRequests.push(options);
        if (broken && sync) throw failure;
        if (broken) queueMicrotask(() => options.fail(failure));
        else queueMicrotask(() => options.success());
      },
    });
    const reports: string[] = [];
    await withWx(native.api, async () => {
      const pending = location.watchPositionAsync(
        {},
        () => assert.fail('removed watcher received a fix'),
        (error) => reports.push(error),
      );
      await flushLocationWork();
      native.starts[0].success();
      const first = await pending;
      first.remove();
      await flushLocationWork();
      assert.deepEqual(reports, [sync ? 'native stop threw' : 'stopLocationUpdate:fail busy']);
      assert.equal(native.changes.size, 1);
      assert.equal(native.errors.size, 1);
      assert.deepEqual(native.removedChanges, []);
      assert.deepEqual(native.removedErrors, []);
      const results: any[] = [];
      const next = await location.watchPositionAsync({}, (result) => results.push(result));
      assert.equal(native.starts.length, 1, 'failed stop leaves the session started');
      assert.equal(native.changes.size, 1);
      native.emit();
      native.positions[0].success({ latitude: 3, longitude: 4 });
      await flushLocationWork();
      assert.equal(results.length, 1);
      broken = false;
      next.remove();
      await flushLocationWork();
      assert.equal(stopRequests.length, 2);
      assert.equal(native.changes.size, 0);
      assert.equal(native.errors.size, 0);
    });
  }
});

test('expo-location watcher errors are strings and failed WGS84 reads recover without raw fixes', async () => {
  const location = await import('../packages/shims/src/shims/expo-location.js');
  const native = fakeLocationWx();
  const reports: string[] = [];
  const results: any[] = [];
  await withWx(native.api, async () => {
    const pending = location.watchPositionAsync(
      {},
      (result) => results.push(result),
      (error) => reports.push(error),
    );
    await flushLocationWork();
    native.starts[0].success();
    const watcher = await pending;
    native.emitError({ errMsg: 'native permission denied' });
    native.emitError(new Error('native configuration error'));
    native.emitError('native string error');
    native.emitError(42);
    native.emit();
    native.positions[0].fail({ errMsg: 'WGS84 read failed' });
    await flushLocationWork();
    native.emit();
    native.positions[1].success({ latitude: NaN, longitude: 2 });
    await flushLocationWork();
    const thrown = new Error('WGS84 read threw');
    const getLocation = native.api.getLocation;
    native.api.getLocation = () => {
      throw thrown;
    };
    native.emit();
    await flushLocationWork();
    native.api.getLocation = getLocation;
    assert.deepEqual(reports.slice(0, 5), [
      'native permission denied',
      'native configuration error',
      'native string error',
      '42',
      'WGS84 read failed',
    ]);
    assert.match(reports[5], /invalid coordinates/);
    assert.equal(reports[6], 'WGS84 read threw');
    assert.deepEqual(results, []);
    native.emit();
    native.positions[2].success({ latitude: 5, longitude: 6 });
    await flushLocationWork();
    assert.equal(results.length, 1);
    watcher.remove();
    await flushLocationWork();
    native.stops[0].success();
    await flushLocationWork();
  });
});

test('expo-location stale inflight success and failure cannot reach removed or replacement watchers', async () => {
  const location = await import('../packages/shims/src/shims/expo-location.js');
  for (const fail of [false, true]) {
    const native = fakeLocationWx();
    const oldResults: any[] = [];
    const newResults: any[] = [];
    const reports: string[] = [];
    await withWx(native.api, async () => {
      const pending = location.watchPositionAsync(
        {},
        (result) => oldResults.push(result),
        (error) => reports.push(error),
      );
      await flushLocationWork();
      native.starts[0].success();
      const old = await pending;
      native.emit();
      old.remove();
      await flushLocationWork();
      native.stops[0].success();
      await flushLocationWork();
      const nextPending = location.watchPositionAsync(
        {},
        (result) => newResults.push(result),
        (error) => reports.push(error),
      );
      await flushLocationWork();
      native.starts[1].success();
      const next = await nextPending;
      if (fail) native.positions[0].fail({ errMsg: 'stale failure' });
      else native.positions[0].success({ latitude: 1, longitude: 2 });
      await flushLocationWork();
      assert.deepEqual(oldResults, []);
      assert.equal(newResults.length, 0);
      assert.deepEqual(reports, []);
      native.emit();
      native.positions[1].success({ latitude: 3, longitude: 4 });
      await flushLocationWork();
      assert.equal(newResults.length, 1);
      assert.equal(newResults[0].coords.latitude, 3);
      next.remove();
      await flushLocationWork();
      native.stops[1].success();
      await flushLocationWork();
    });
  }
});

test('expo-location sessions are isolated per wx object, including reads after global wx changes', async () => {
  const location = await import('../packages/shims/src/shims/expo-location.js');
  const firstNative = fakeLocationWx();
  const secondNative = fakeLocationWx();
  await withWx(firstNative.api, async () => {
    const firstPending = location.watchPositionAsync({}, () => {});
    await flushLocationWork();
    firstNative.starts[0].success();
    const first = await firstPending;
    await withWx(secondNative.api, async () => {
      const secondPending = location.watchPositionAsync({}, () => {});
      await flushLocationWork();
      secondNative.starts[0].success();
      const second = await secondPending;
      firstNative.emit();
      assert.equal(firstNative.positions.length, 1);
      assert.equal(secondNative.positions.length, 0);
      firstNative.positions[0].success({ latitude: 1, longitude: 2 });
      await flushLocationWork();
      first.remove();
      await flushLocationWork();
      firstNative.stops[0].success();
      await flushLocationWork();
      assert.equal(firstNative.changes.size, 0);
      assert.equal(secondNative.changes.size, 1);
      second.remove();
      await flushLocationWork();
      secondNative.stops[0].success();
      await flushLocationWork();
    });
  });
});

test('expo-location foreground hook defaults to querying and exposes stable request/get callbacks', async () => {
  const location = await import('../packages/shims/src/shims/expo-location.js');
  let granted: boolean | undefined;
  let queries = 0;
  let authorizations = 0;
  let state: ReturnType<typeof location.useForegroundPermissions>;
  const currentPermission = () => state[0];
  function Probe() {
    state = location.useForegroundPermissions();
    return createElement('text', null, state[0]?.status ?? 'pending');
  }
  const writes: any[] = [];
  await withWx(
    {
      getSetting({ success }: any) {
        queries++;
        queueMicrotask(() => success({ authSetting: granted === undefined ? {} : { 'scope.userLocation': granted } }));
      },
      authorize({ success }: any) {
        authorizations++;
        granted = true;
        queueMicrotask(() => success());
      },
    },
    async () => {
      const root = mount(createElement(Probe), (tree: any) => writes.push(tree));
      try {
        assert.equal(currentPermission(), null);
        assert.equal(state!.length, 3);
        const [, request, get] = state!;
        await flushLocationWork();
        await flushLocationWork();
        assert.equal(currentPermission()?.status, 'undetermined');
        assert.equal(queries, 1);
        assert.equal(authorizations, 0);
        assert.equal(writes.at(-1)[0].children[0].text, 'undetermined');
        assert.equal((await request()).granted, true);
        await flushLocationWork();
        await flushLocationWork();
        assert.equal(currentPermission()?.status, 'granted');
        assert.equal(authorizations, 1);
        granted = false;
        assert.equal((await get()).canAskAgain, false);
        await flushLocationWork();
        await flushLocationWork();
        assert.equal(currentPermission()?.status, 'denied');
        assert.equal(state![1], request);
        assert.equal(state![2], get);
      } finally {
        root.unmount();
      }
    },
  );
});

test('expo-location foreground hook honors disabled queries and request-on-mount options', async () => {
  const location = await import('../packages/shims/src/shims/expo-location.js');
  for (const requestOnMount of [false, true]) {
    let granted = false;
    let queries = 0;
    let authorizations = 0;
    let state: ReturnType<typeof location.useForegroundPermissions>;
    const currentPermission = () => state[0];
    function Probe() {
      state = location.useForegroundPermissions({ get: false, request: requestOnMount });
      return null;
    }
    await withWx(
      {
        getSetting({ success }: any) {
          queries++;
          queueMicrotask(() => success({ authSetting: granted ? { 'scope.userLocation': true } : {} }));
        },
        authorize({ success }: any) {
          authorizations++;
          granted = true;
          queueMicrotask(() => success());
        },
      },
      async () => {
        const root = mount(createElement(Probe), () => {});
        try {
          await flushLocationWork();
          await flushLocationWork();
          if (requestOnMount) {
            assert.equal(currentPermission()?.status, 'granted');
            assert.equal(queries, 2);
            assert.equal(authorizations, 1);
          } else {
            assert.equal(currentPermission(), null);
            assert.equal(queries, 0);
            assert.equal(authorizations, 0);
            assert.equal((await state![2]()).status, 'undetermined');
            await flushLocationWork();
            await flushLocationWork();
            assert.equal(currentPermission()?.status, 'undetermined');
          }
        } finally {
          root.unmount();
        }
      },
    );
  }
});

test('expo-location automatic permission failure reaches the error boundary without invented permission', async (t) => {
  const location = await import('../packages/shims/src/shims/expo-location.js');
  const failure = new Error('getSetting:fail privacy declaration missing');
  const logs: unknown[] = [];
  const caught: unknown[] = [];
  const permissions: unknown[] = [];
  const writes: any[] = [];
  t.mock.method(console, 'error', (error: unknown) => logs.push(error));
  class Boundary extends Component<any, { error: Error | null }> {
    state = { error: null as Error | null };
    static getDerivedStateFromError(error: Error) {
      return { error };
    }
    componentDidCatch(error: Error) {
      caught.push(error);
    }
    render() {
      return this.state.error ? createElement('text', null, 'permission unavailable') : this.props.children;
    }
  }
  function Probe() {
    permissions.push(location.useForegroundPermissions()[0]);
    return null;
  }
  await withWx(
    {
      getSetting({ fail }: any) {
        queueMicrotask(() => fail(failure));
      },
    },
    async () => {
      const root = mount(createElement(Boundary, null, createElement(Probe)), (tree: any) => writes.push(tree));
      try {
        await flushLocationWork();
        await flushLocationWork();
        assert.deepEqual(caught, [failure]);
        assert.deepEqual(logs, [failure]);
        assert.ok(permissions.every((permission) => permission === null));
        assert.equal(writes.at(-1)[0].children[0].text, 'permission unavailable');
      } finally {
        root.unmount();
      }
    },
  );
});

test('expo-location foreground hook ignores a pending query after unmount', async () => {
  const location = await import('../packages/shims/src/shims/expo-location.js');
  const requests: any[] = [];
  let renders = 0;
  function Probe() {
    renders++;
    location.useForegroundPermissions();
    return null;
  }
  await withWx(
    {
      getSetting(options: any) {
        requests.push(options);
      },
    },
    async () => {
      const root = mount(createElement(Probe), () => {});
      try {
        await flushLocationWork();
        assert.equal(requests.length, 1);
      } finally {
        root.unmount();
      }
      const before = renders;
      requests[0].success({ authSetting: { 'scope.userLocation': true } });
      await flushLocationWork();
      await flushLocationWork();
      assert.equal(renders, before);
    },
  );
});

test('expo-asset resolves module shapes and useAssets', async () => {
  const { Asset, useAssets }: any = await import('../packages/shims/src/shims/expo-asset.js');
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
  const { Asset }: any = await import('../packages/shims/src/shims/expo-asset.js');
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
  const font: any = await import('../packages/shims/src/shims/expo-font.js');
  const wx = fakeWx({
    loadFontFace(options) {
      (this as any).calls.push(options);
    },
  });
  await withWx(wx, async () => {
    const first = font.loadAsync({ Nunito: 'https://fonts/x.ttf' });
    const second = font.loadAsync('Nunito', 'https://fonts/x.ttf');
    assert.equal(font.isLoading('Nunito'), true);
    assert.equal(font.isLoaded('Nunito'), false);
    await Promise.resolve();
    assert.equal(wx.calls.length, 1);
    const { family, source, global, scopes, fail } = wx.calls[0];
    assert.deepEqual(
      [family, source, global, scopes],
      ['Nunito', 'url("https://fonts/x.ttf")', true, ['webview', 'native']],
    );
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
  const { useFonts, isLoaded }: any = await import('../packages/shims/src/shims/expo-font.js');
  const fontMap = { HookFont: 'https://fonts/x.ttf' };
  const wx = fakeWx({
    loadFontFace({ fail }) {
      fail({ errMsg: 'invalid font' });
    },
  });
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
  const font: any = await import('../packages/shims/src/shims/expo-font.js');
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
    assert.deepEqual(
      [...fonts].map((face) => face.family),
      ['External', 'BrowserFont'],
    );
    assert.equal([...fonts][1].source, 'url("https://fonts/x.woff2")');
    assert.deepEqual(font.getLoadedFonts(), ['BrowserFont']);
    await font.unloadAllAsync();
    assert.deepEqual([...fonts], [external]);
    assert.deepEqual(font.getLoadedFonts(), []);
  });
});

test('expo-haptics maps feedback to wx vibration calls', async () => {
  const haptics: any = await import('../packages/shims/src/shims/expo-haptics.js');
  const wx = fakeWx();
  await withWx(wx, async () => {
    await haptics.impactAsync(haptics.ImpactFeedbackStyle.Soft);
    await haptics.impactAsync(haptics.ImpactFeedbackStyle.Rigid);
    await haptics.impactAsync(haptics.ImpactFeedbackStyle.Medium);
    await haptics.notificationAsync(haptics.NotificationFeedbackType.Error);
    await haptics.selectionAsync();
  });
  assert.deepEqual(wx.calls, [
    ['vibrateShort', 'light'],
    ['vibrateShort', 'heavy'],
    ['vibrateShort', 'medium'],
    ['vibrateLong'],
    ['vibrateShort', 'light'],
  ]);
});

test('expo-localization derives tags and calendar', async () => {
  const loc: any = await import('../packages/shims/src/shims/expo-localization.js');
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
  const bar: any = await import('../packages/shims/src/shims/expo-status-bar.js');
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
  const ui: any = await import('../packages/shims/src/shims/expo-system-ui.js');
  const wx = fakeWx();
  await withWx(wx, async () => {
    await ui.setBackgroundColorAsync('#123456');
    assert.equal(await ui.getBackgroundColorAsync(), '#123456');
  });
  assert.deepEqual(wx.calls[0], [
    'bgColor',
    { backgroundColor: '#123456', backgroundColorTop: '#123456', backgroundColorBottom: '#123456' },
  ]);
});

test('expo-linear-gradient computes css angles for directions', async () => {
  const { LinearGradient }: any = await import('../packages/shims/src/shims/expo-linear-gradient.js');
  const gradientOf = (props) =>
    mountTree((createElement as any)(LinearGradient, { colors: ['#000', '#fff'], testID: 'g', ...props }))[0].style;
  assert.match(gradientOf({}), /linear-gradient\(180deg, #000 0%, #fff 100%\)/);
  assert.match(gradientOf({ start: { x: 0, y: 0 }, end: { x: 1, y: 0 } }), /linear-gradient\(90deg/);
  assert.match(gradientOf({ start: [0, 0], end: [0, 1] }), /linear-gradient\(180deg/);
  assert.match(gradientOf({ start: [0, 0], end: [1, 1] }), /linear-gradient\(135deg/);
  assert.match(gradientOf({ start: [1, 1], end: [0, 0] }), /linear-gradient\(315deg/);
  assert.match(gradientOf({ locations: [0.2, 0.9] }), /#000 20%, #fff 90%/);
});

test('expo-image maps contentFit and reshapes onLoad', async () => {
  const { Image }: any = await import('../packages/shims/src/shims/expo-image.js');
  let loaded;
  const tree = mountTree(
    (createElement as any)(Image, {
      testID: 'img',
      source: { uri: 'https://x/y.png' },
      contentFit: 'fill',
      onLoad: (event) => {
        loaded = event;
      },
    }),
  );
  const node = find(tree[0] ? tree[0] : { children: tree }, 'img') ?? allNodes(tree).find((n) => n.testID === 'img');
  assert.equal(node.attributes.mode, 'scaleToFill');
  assert.equal(node.attributes.src, 'https://x/y.png');
  assert.equal(typeof Image.prefetch, 'function');
  assert.equal(await Image.prefetch(['x']), true);
  assert.equal(await Image.clearMemoryCache(), false);
  assert.equal(await Image.clearDiskCache(), true);
});

test('expo-image-picker preserves successful selections, genuine cancellation and native failure identity', async () => {
  const picker: any = await import('../packages/shims/src/shims/expo-image-picker.js');
  const failure = { errMsg: 'chooseMedia:fail boom' };
  const scenarios = {
    success: (options) => options.success({ tempFiles: [{ tempFilePath: '/tmp/a.jpg', size: 10, fileType: 'image' }] }),
    cancel: (options) => options.fail({ errMsg: 'chooseMedia:fail cancel' }),
    error: (options) => options.fail(failure),
  };
  const run = (behavior, fn) =>
    withWx(
      fakeWx({
        chooseMedia: behavior,
        getImageInfo: ({ success }) => success({ width: 30, height: 40, type: 'jpeg' }),
      }),
      fn,
    );
  await run(scenarios.success, async () => {
    const result = await picker.launchImageLibraryAsync({ allowsMultipleSelection: true, selectionLimit: 3 });
    assert.equal(result.canceled, false);
    assert.equal(result.assets[0].width, 30);
    assert.equal(result.assets[0].height, 40);
    assert.equal(result.assets[0].mimeType, 'image/jpeg');
    assert.equal(result.assets[0].fileName, null);
  });
  await run(scenarios.cancel, async () => {
    assert.deepEqual(await picker.launchImageLibraryAsync(), { canceled: true, assets: null });
  });
  await run(scenarios.error, async () => {
    await assert.rejects(picker.launchCameraAsync(), (error) => error === failure);
  });
  await assert.rejects(
    withoutWx(() => picker.requestCameraPermissionsAsync()),
    { code: 'ERR_IMAGE_PICKER_UNAVAILABLE' },
  );
  await assert.rejects(
    withoutWx(() => picker.launchImageLibraryAsync()),
    { code: 'ERR_IMAGE_PICKER_UNAVAILABLE' },
  );
});
test('expo-image-picker maps modern media types and preserves video dimensions', async () => {
  const picker: any = await import('../packages/shims/src/shims/expo-image-picker.js');
  for (const [mediaTypes, expected] of [
    [['videos'], ['video']],
    [['images'], ['image']],
    [
      ['images', 'videos'],
      ['image', 'video'],
    ],
    [picker.MediaTypeOptions.Videos, ['video']],
    [picker.MediaTypeOptions.All, ['image', 'video']],
  ]) {
    let selected;
    const wx = fakeWx({
      chooseMedia(options): any {
        selected = options.mediaType;
        options.success({
          type: 'video',
          tempFiles: [{ tempFilePath: 'wxfile://tmp/video', fileType: 'video', width: 1920, height: 1080, size: 42 }],
        });
      },
      getImageInfo() {
        throw new Error('video must not be inspected as an image');
      },
    });
    await withWx(wx, async () => {
      const { assets } = await picker.launchImageLibraryAsync({ mediaTypes });
      assert.deepEqual(selected, expected);
      assert.deepEqual(
        { type: assets[0].type, width: assets[0].width, height: assets[0].height },
        { type: 'video', width: 1920, height: 1080 },
      );
    });
  }
  await withWx(
    fakeWx({
      chooseMedia: ({ success }) => success({ type: 'image', tempFiles: [{ tempFilePath: '/tmp/image.png' }] }),
      getImageInfo() {
        throw new Error('image info failed');
      },
    }),
    async () => {
      await assert.rejects(picker.launchImageLibraryAsync(), /image info failed/);
    },
  );
});
test('expo-image-picker camera capture passes facing and explicit video duration without claiming unknown units', async () => {
  const picker = await import('../packages/shims/src/shims/expo-image-picker.js');
  const requests: any[] = [];
  await withWx(
    {
      chooseMedia(options: any) {
        requests.push(options);
      },
    },
    async () => {
      const photo = picker.launchCameraAsync({ cameraType: picker.CameraType.front });
      assert.deepEqual(
        { ...requests[0], success: undefined, fail: undefined },
        {
          count: 1,
          mediaType: ['image'],
          sourceType: ['camera'],
          sizeType: ['original'],
          camera: 'front',
          success: undefined,
          fail: undefined,
        },
      );
      requests[0].success({ tempFiles: [{ tempFilePath: 'wxfile://tmp/photo', fileType: 'image' }] });
      assert.equal((await photo).assets[0].duration, null);
      const video = picker.launchCameraAsync({ mediaTypes: ['videos'], videoMaxDuration: 30 });
      assert.equal(requests[1].maxDuration, 30);
      assert.equal(requests[1].camera, 'back');
      requests[1].success({
        tempFiles: [
          {
            tempFilePath: 'wxfile://tmp/video.mp4',
            fileType: 'video',
            duration: 12,
            width: 640,
            height: 480,
            size: 25,
          },
        ],
      });
      const asset = (await video).assets[0];
      assert.deepEqual([asset.width, asset.height, asset.fileSize], [640, 480, 25]);
      assert.equal(asset.fileName, null);
      assert.equal(Object.hasOwn(asset, 'duration'), false);
      assert.equal(Object.hasOwn(asset, 'mimeType'), false);
    },
  );
});

test('expo-image-picker permission responses combine fresh scope and OS camera settings', async () => {
  const picker = await import('../packages/shims/src/shims/expo-image-picker.js');
  for (const [scope, system, status] of [
    [undefined, 'authorized', 'undetermined'],
    [undefined, 'not determined', 'undetermined'],
    [false, 'authorized', 'denied'],
    [true, 'authorized', 'granted'],
    [true, 'denied', 'denied'],
    [true, 'not determined', 'undetermined'],
  ] as const) {
    let queries = 0;
    let authorizations = 0;
    await withWx(
      {
        getSetting({ success }: any) {
          queries++;
          success({ authSetting: { 'scope.camera': scope } });
        },
        getAppAuthorizeSetting() {
          return { cameraAuthorized: system };
        },
        authorize() {
          authorizations++;
        },
      },
      async () => {
        const result = await picker.getCameraPermissionsAsync();
        assert.deepEqual(result, {
          status,
          granted: status === 'granted',
          canAskAgain: status !== 'denied',
          expires: 'never',
        });
        assert.equal(queries, 1);
        if (scope !== undefined) {
          assert.deepEqual(await picker.requestCameraPermissionsAsync(), result);
          assert.equal(queries, 2);
        }
        assert.equal(authorizations, 0);
      },
    );
  }
});

test('expo-image-picker camera requests verify scope and do not invent OS authorization or hide failures', async () => {
  const picker = await import('../packages/shims/src/shims/expo-image-picker.js');
  for (const system of ['authorized', 'not determined']) {
    let granted = false;
    const scopes: string[] = [];
    await withWx(
      {
        getSetting({ success }: any) {
          success({ authSetting: granted ? { 'scope.camera': true } : {} });
        },
        getAppAuthorizeSetting() {
          return { cameraAuthorized: system };
        },
        authorize({ scope, success }: any) {
          scopes.push(scope);
          granted = true;
          success();
        },
      },
      async () => {
        const result = await picker.requestCameraPermissionsAsync();
        assert.equal(result.granted, system === 'authorized');
        assert.deepEqual(scopes, ['scope.camera']);
      },
    );
  }
  const failure = { errno: 103, errMsg: 'authorize:fail privacy agreement missing' };
  await withWx(
    {
      getSetting({ success }: any) {
        success({ authSetting: {} });
      },
      getAppAuthorizeSetting() {
        return { cameraAuthorized: 'authorized' };
      },
      authorize({ fail }: any) {
        fail(failure);
      },
    },
    async () => {
      await assert.rejects(picker.requestCameraPermissionsAsync(), (error) => error === failure);
    },
  );
  await withWx(
    {
      getSetting({ success }: any) {
        success({ authSetting: {} });
      },
      getAppAuthorizeSetting() {
        return { cameraAuthorized: 'authorized' };
      },
      authorize({ success }: any) {
        success();
      },
    },
    async () => {
      await assert.rejects(picker.requestCameraPermissionsAsync(), /without granting scope.camera/);
    },
  );
  for (const value of [undefined, true, 'unknown']) {
    await withWx(
      {
        getSetting({ success }: any) {
          success({ authSetting: { 'scope.camera': true } });
        },
        getAppAuthorizeSetting() {
          return { cameraAuthorized: value };
        },
      },
      async () => {
        await assert.rejects(picker.getCameraPermissionsAsync(), { code: 'ERR_IMAGE_PICKER_UNAVAILABLE' });
      },
    );
  }
});

test('expo-image-picker distinguishes write-only album scopes from unavailable library read access', async () => {
  const picker = await import('../packages/shims/src/shims/expo-image-picker.js');
  let granted = false;
  const scopes: string[] = [];
  let queries = 0;
  await withWx(
    {
      getSetting({ success }: any) {
        queries++;
        success({ authSetting: granted ? { 'scope.writePhotosAlbum': true } : {} });
      },
      authorize({ scope, success }: any) {
        scopes.push(scope);
        granted = true;
        success();
      },
    },
    async () => {
      await assert.rejects(picker.getMediaLibraryPermissionsAsync(), { code: 'ERR_IMAGE_PICKER_UNAVAILABLE' });
      await assert.rejects(picker.requestMediaLibraryPermissionsAsync(), { code: 'ERR_IMAGE_PICKER_UNAVAILABLE' });
      assert.equal(queries, 0);
      assert.equal((await picker.getMediaLibraryPermissionsAsync(true)).status, 'undetermined');
      const response = await picker.requestMediaLibraryPermissionsAsync(true);
      assert.equal(response.granted, true);
      assert.equal(Object.hasOwn(response, 'accessPrivileges'), false);
      assert.deepEqual(scopes, ['scope.writePhotosAlbum']);
    },
  );
});

test('expo-image-picker selection limits use native capabilities and mixed selection never silently degrades', async () => {
  const picker = await import('../packages/shims/src/shims/expo-image-picker.js');
  for (const [version, maximum] of [
    ['2.10.0', 9],
    ['2.25.0', 20],
    ['3.0.0', 20],
  ] as const) {
    const requests: any[] = [];
    await withWx(
      {
        getAppBaseInfo: () => ({ SDKVersion: version }),
        chooseMedia(options: any) {
          requests.push(options);
          options.success({ tempFiles: [{ tempFilePath: 'wxfile://tmp/image', fileType: 'image' }] });
        },
      },
      async () => {
        await picker.launchImageLibraryAsync({ allowsMultipleSelection: true });
        assert.equal(requests[0].count, maximum);
        await assert.rejects(
          picker.launchImageLibraryAsync({ allowsMultipleSelection: true, selectionLimit: maximum + 1 }),
          { code: 'ERR_IMAGE_PICKER_UNAVAILABLE' },
        );
        const mixed = () =>
          picker.launchImageLibraryAsync({ allowsMultipleSelection: true, mediaTypes: ['images', 'videos'] });
        if (maximum === 9) await assert.rejects(mixed(), { code: 'ERR_IMAGE_PICKER_UNAVAILABLE' });
        else {
          await mixed();
          assert.deepEqual(requests[1].mediaType, ['mix']);
        }
      },
    );
  }
});

test('expo-image-picker rejects unsupported options and unbounded camera video before opening the chooser', async () => {
  const picker = await import('../packages/shims/src/shims/expo-image-picker.js');
  let calls = 0;
  await withWx(
    {
      chooseMedia() {
        calls++;
      },
    },
    async () => {
      for (const options of [
        { allowsEditing: true },
        { aspect: [4, 3] },
        { quality: 0.5 },
        { base64: true },
        { exif: true },
        { orderedSelection: true },
        { videoQuality: 0 },
        { videoExportPreset: 0 },
        { legacy: true },
        { mediaTypes: ['livePhotos'] },
      ]) {
        await assert.rejects(picker.launchImageLibraryAsync(options), { code: 'ERR_IMAGE_PICKER_UNAVAILABLE' });
      }
      for (const videoMaxDuration of [undefined, 0, 2, 61, Infinity]) {
        await assert.rejects(picker.launchCameraAsync({ mediaTypes: ['videos'], videoMaxDuration }), {
          code: 'ERR_IMAGE_PICKER_UNAVAILABLE',
        });
      }
      await assert.rejects(picker.launchCameraAsync({ allowsMultipleSelection: true }), {
        code: 'ERR_IMAGE_PICKER_UNAVAILABLE',
      });
      for (const options of [
        { mediaTypes: [] },
        { mediaTypes: ['image'] },
        { selectionLimit: -1 },
        { quality: NaN },
        { cameraType: 'other' },
      ])
        await assert.rejects(picker.launchImageLibraryAsync(options), TypeError);
      assert.equal(calls, 0);
    },
  );
});

test('expo-image-picker only normalizes genuine cancellation and rejects malformed native selections', async () => {
  const picker = await import('../packages/shims/src/shims/expo-image-picker.js');
  for (const failure of [
    { errno: 3, errMsg: 'chooseMedia:fail cancel' },
    { errno: 103, errMsg: 'privacy authorization canceled' },
    { errMsg: 'chooseMedia:fail authorization cancel' },
  ]) {
    await withWx(
      {
        chooseMedia({ fail }: any) {
          fail(failure);
        },
      },
      async () => {
        await assert.rejects(picker.launchImageLibraryAsync(), (error) => error === failure);
      },
    );
  }
  await withWx(
    {
      chooseMedia({ fail }: any) {
        fail({ errno: 1 });
      },
    },
    async () => {
      assert.deepEqual(await picker.launchImageLibraryAsync(), { canceled: true, assets: null });
    },
  );
  for (const result of [
    undefined,
    {},
    { tempFiles: [] },
    { tempFiles: [{}] },
    { tempFiles: [{ tempFilePath: 'a' }, { tempFilePath: 'b' }] },
  ]) {
    await withWx(
      {
        chooseMedia({ success }: any) {
          success(result);
        },
      },
      async () => {
        await assert.rejects(picker.launchImageLibraryAsync(), /invalid/);
      },
    );
  }
  await withWx(
    {
      chooseMedia({ success }: any) {
        success({ tempFiles: [{ tempFilePath: 'wxfile://tmp/not-a-jpeg.jpg', fileType: 'image' }] });
      },
      getImageInfo({ success }: any) {
        success({ type: 42, width: NaN, height: -1 });
      },
    },
    async () => {
      const asset = (await picker.launchImageLibraryAsync()).assets[0];
      assert.deepEqual([asset.width, asset.height], [0, 0]);
      assert.equal(Object.hasOwn(asset, 'mimeType'), false);
    },
  );
});

test('expo-image-picker guards Web before all injected wx access and exposes exact runtime enum values', async (t) => {
  const picker = await import('../packages/shims/src/shims/expo-image-picker.js');
  const previousWeb = globalThis.__RN_WEAPP_WEB__;
  t.after(() => {
    if (previousWeb === undefined) delete (globalThis as any).__RN_WEAPP_WEB__;
    else globalThis.__RN_WEAPP_WEB__ = previousWeb;
  });
  globalThis.__RN_WEAPP_WEB__ = true;
  let calls = 0;
  await withWx(
    Object.fromEntries(
      ['chooseMedia', 'getSetting', 'authorize', 'getAppAuthorizeSetting', 'getImageInfo'].map((name) => [
        name,
        () => {
          calls++;
        },
      ]),
    ),
    async () => {
      for (const operation of [
        () => picker.launchCameraAsync(),
        () => picker.launchImageLibraryAsync(),
        picker.getCameraPermissionsAsync,
        picker.requestCameraPermissionsAsync,
        () => picker.getMediaLibraryPermissionsAsync(true),
        () => picker.requestMediaLibraryPermissionsAsync(true),
        picker.getPendingResultAsync,
      ])
        await assert.rejects(operation(), { code: 'ERR_IMAGE_PICKER_UNAVAILABLE' });
      assert.equal(calls, 0);
    },
  );
  assert.deepEqual(picker.PermissionStatus, { GRANTED: 'granted', DENIED: 'denied', UNDETERMINED: 'undetermined' });
  assert.equal(picker.UIImagePickerControllerQualityType.High, 0);
  assert.equal(picker.UIImagePickerPresentationStyle.AUTOMATIC, 'automatic');
  assert.equal(picker.VideoExportPreset.HEVC_3840x2160, 10);
});

// Observable native requests avoid guessing when asynchronous permission checks finish.
function cameraRequests() {
  const items: any[] = [];
  const waiters = new Map<number, (options: any) => void>();
  return {
    items,
    push(options: any) {
      const index = items.push(options) - 1;
      waiters.get(index)?.(options);
      waiters.delete(index);
    },
    at(index: number): Promise<any> {
      if (index < items.length) return Promise.resolve(items[index]);
      return new Promise((resolve) => {
        waiters.set(index, resolve);
      });
    },
  };
}

function fakeCameraWx() {
  const photos = cameraRequests();
  const starts = cameraRequests();
  const stops = cameraRequests();
  const images = cameraRequests();
  const settings = { 'scope.camera': true as boolean | undefined, 'scope.record': true as boolean | undefined };
  const system = { cameraAuthorized: 'authorized', microphoneAuthorized: 'authorized' };
  const authorizations: string[] = [];
  const camera = {
    takePhoto(options: any) {
      photos.push(options);
    },
    startRecord(options: any) {
      starts.push(options);
    },
    stopRecord(options: any) {
      stops.push(options);
    },
  };
  const native = {
    photos,
    starts,
    stops,
    images,
    settings,
    system,
    authorizations,
    camera,
    contextCalls: 0,
    settingCalls: 0,
    api: fakeWx({
      canIUse(feature: string) {
        assert.equal(feature, 'camera');
        return true;
      },
      createCameraContext(...args: any[]) {
        assert.deepEqual(args, [], 'a Page camera must not receive an rn-segment context');
        native.contextCalls++;
        return camera;
      },
      getSetting({ success }: any) {
        native.settingCalls++;
        success({ authSetting: { ...settings } });
      },
      getAppAuthorizeSetting() {
        return { ...system };
      },
      authorize({ scope, success }: any) {
        authorizations.push(scope);
        settings[scope] = true;
        success();
      },
      getImageInfo(options: any) {
        images.push(options);
      },
    }),
  };
  return native;
}

async function withCameraPage(
  native: ReturnType<typeof fakeCameraWx>,
  Screen: any,
  run: (page: any, writes: any[]) => any,
  active = true,
) {
  const previousPages = Object.getOwnPropertyDescriptor(globalThis, 'getCurrentPages');
  await withWx(native.api, async () => {
    const writes: any[] = [];
    const page: any = {
      ...createPage(Screen),
      data: { tree: [] },
      setData(patch: any, callback?: () => void) {
        writes.push(patch);
        for (const [path, value] of Object.entries(patch)) {
          const keys = path.match(/[^.[\]]+/g)!;
          let target = this.data;
          for (const key of keys.slice(0, -1)) target = target[key];
          target[keys.at(-1)!] = structuredClone(value);
        }
        callback?.();
      },
    };
    Object.defineProperty(globalThis, 'getCurrentPages', {
      configurable: true,
      writable: true,
      value: () => (active ? [page] : [{}]),
    });
    try {
      page.onLoad({});
      await run(page, writes);
    } finally {
      page.onUnload();
      if (previousPages) Object.defineProperty(globalThis, 'getCurrentPages', previousPages);
      else delete (globalThis as any).getCurrentPages;
    }
  });
}

async function withCamera(
  native: ReturnType<typeof fakeCameraWx>,
  props: any,
  run: (view: CameraView, page: any, init: () => void, writes: any[]) => any,
) {
  const ref = createRef<CameraView>();
  await withCameraPage(
    native,
    () => createElement(CameraView, { ...props, ref, testID: 'unit-camera' }),
    async (page, writes) => {
      const node = allNodes(page.data.tree).find((item: any) => item.type === 'camera');
      assert.ok(node, 'CameraView must render a real native camera host');
      assert.ok(ref.current, 'capture operations must use the mounted CameraView ref');
      const init = () =>
        page.onWeappEvent({ type: 'initdone', detail: {}, currentTarget: { dataset: { nodeId: node.id } } });
      await run(ref.current!, page, init, writes);
    },
  );
}

// An event-loop checkpoint flushes promise adoption and React work, not wall time.
const cameraTurn = () => new Promise<void>((resolve) => setImmediate(resolve));
const rawCameraPhoto = { skipProcessing: true, quality: 1 };
const cameraPermissionResult = (status: string) => ({
  status,
  granted: status === 'granted',
  canAskAgain: status !== 'denied',
  expires: 'never',
});
const cameraPermissionCases = [undefined, false, true].flatMap((scope) =>
  ['authorized', 'denied', 'not determined'].map((system) => ({
    scope,
    system,
    status:
      scope === false || system === 'denied'
        ? 'denied'
        : scope === true && system === 'authorized'
          ? 'granted'
          : 'undetermined',
  })),
);

class CameraErrorBoundary extends Component<any, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  componentDidCatch(error: Error) {
    this.props.onError(error);
  }
  render() {
    return this.state.error
      ? createElement('text', { testID: 'camera-error' }, this.state.error.message)
      : this.props.children;
  }
}

async function expectCameraMountError(
  t: any,
  native: ReturnType<typeof fakeCameraWx>,
  element: any,
  expected: RegExp,
  active = true,
  errorType = Error,
) {
  const caught: Error[] = [];
  const logs: unknown[] = [];
  const logger = t.mock.method(console, 'error', (error: unknown) => logs.push(error));
  try {
    await withCameraPage(
      native,
      () => createElement(CameraErrorBoundary, { onError: (error: Error) => caught.push(error) }, element),
      async (page) => {
        assert.equal(caught.length, 1);
        assert.ok(caught[0] instanceof errorType);
        assert.match(caught[0].message, expected);
        assert.deepEqual(logs, caught, 'only the expected caught error is logged; nothing is uncaught');
        assert.ok(allNodes(page.data.tree).some((node: any) => node.testID === 'camera-error'));
        assert.equal(native.contextCalls, 0);
        assert.equal(native.photos.items.length + native.starts.items.length, 0);
      },
      active,
    );
  } finally {
    logger.mock.restore();
  }
}

test('expo-camera combines the complete fresh camera and microphone scope/APP permission matrix', async () => {
  for (const [scopeName, field, get, request] of [
    ['scope.camera', 'cameraAuthorized', Camera.getCameraPermissionsAsync, Camera.requestCameraPermissionsAsync],
    [
      'scope.record',
      'microphoneAuthorized',
      Camera.getMicrophonePermissionsAsync,
      Camera.requestMicrophonePermissionsAsync,
    ],
  ] as const) {
    for (const entry of cameraPermissionCases) {
      const native = fakeCameraWx();
      native.settings[scopeName] = entry.scope;
      native.system[field] = entry.system;
      await withWx(native.api, async () => {
        assert.deepEqual(await get(), cameraPermissionResult(entry.status));
        const shouldAsk = entry.scope === undefined && entry.system !== 'denied';
        const requestedStatus = shouldAsk && entry.system === 'authorized' ? 'granted' : entry.status;
        assert.deepEqual(await request(), cameraPermissionResult(requestedStatus));
        assert.deepEqual(native.authorizations, shouldAsk ? [scopeName] : []);
        assert.equal(native.settingCalls, shouldAsk ? 3 : 2, 'requests re-read actual scope after authorize success');
        native.settings[scopeName] = false;
        assert.deepEqual(await get(), cameraPermissionResult('denied'), 'permissions are not cached');
      });
    }
  }
});

test('expo-camera permissions reject malformed settings and preserve native query/authorize failure identity', async () => {
  for (const [scopeName, get, request] of [
    ['scope.camera', Camera.getCameraPermissionsAsync, Camera.requestCameraPermissionsAsync],
    ['scope.record', Camera.getMicrophonePermissionsAsync, Camera.requestMicrophonePermissionsAsync],
  ] as const) {
    for (const authSetting of [undefined, null, [], { [scopeName]: 'true' }, { [scopeName]: 1 }]) {
      await withWx(
        {
          getSetting({ success }: any) {
            success({ authSetting });
          },
          getAppAuthorizeSetting: () => ({ cameraAuthorized: 'authorized', microphoneAuthorized: 'authorized' }),
        },
        async () => {
          await assert.rejects(get(), /invalid .* authorization settings/);
        },
      );
    }
    for (const system of [undefined, true, 'unknown']) {
      await withWx(
        {
          getSetting({ success }: any) {
            success({ authSetting: { [scopeName]: true } });
          },
          getAppAuthorizeSetting: () => ({ cameraAuthorized: system, microphoneAuthorized: system }),
        },
        async () => {
          await assert.rejects(get(), { code: 'ERR_CAMERA_UNAVAILABLE' });
        },
      );
    }
    for (const method of ['getSetting', 'authorize']) {
      for (const throws of [false, true]) {
        const failure = throws ? new Error(`${method}:threw`) : { errMsg: `${method}:fail privacy denied`, errno: 103 };
        const native = fakeCameraWx();
        native.settings[scopeName] = undefined;
        native.api[method] = ({ fail }: any) => {
          if (throws) throw failure;
          fail(failure);
        };
        await withWx(native.api, async () => {
          await assert.rejects(request(), (error) => error === failure);
        });
      }
    }
    const native = fakeCameraWx();
    native.settings[scopeName] = undefined;
    native.api.authorize = ({ success }: any) => success();
    await withWx(native.api, async () => {
      await assert.rejects(request(), new RegExp(`without granting ${scopeName}`));
    });
  }
});

test('expo-camera denies capture before native initdone and returns only original raw photo path and getImageInfo dimensions', async () => {
  const native = fakeCameraWx();
  native.settings['scope.record'] = false;
  let ready = 0;
  await withCamera(native, { onCameraReady: () => ready++ }, async (view, page, init) => {
    await assert.rejects(view.takePictureAsync(rawCameraPhoto), /wait for onCameraReady/);
    assert.equal(native.contextCalls, 0);
    assert.equal(native.settingCalls, 0);
    assert.equal(native.photos.items.length, 0);
    init();
    assert.equal(ready, 1);
    assert.equal(native.contextCalls, 1);
    let settled = false;
    const photo = view.takePictureAsync(rawCameraPhoto).then((value) => {
      settled = true;
      return value;
    });
    const capture = await native.photos.at(0);
    assert.deepEqual(
      { quality: capture.quality, selfieMirror: capture.selfieMirror },
      { quality: 'original', selfieMirror: false },
    );
    assert.equal(settled, false);
    await assert.rejects(view.takePictureAsync(rawCameraPhoto), /another capture/);
    capture.success({ tempImagePath: 'wxfile://tmp/raw.jpg', width: 999, height: 999, base64: 'not returned' });
    const info = await native.images.at(0);
    assert.equal(info.src, 'wxfile://tmp/raw.jpg');
    await cameraTurn();
    assert.equal(settled, false, 'takePhoto success is not enough without validated image dimensions');
    info.success({ width: 4032, height: 3024, orientation: 'right', type: 'jpeg' });
    assert.deepEqual(await photo, { uri: 'wxfile://tmp/raw.jpg', width: 4032, height: 3024, format: 'jpg' });
    assert.deepEqual(native.authorizations, [], 'capture never prompts or fabricates microphone authorization');
    assert.equal(allNodes(page.data.tree)[0].attributes['device-position'], 'back');
  });
});

test('expo-camera capture enforces the real camera/microphone permission matrix without authorizing implicitly', async () => {
  const native = fakeCameraWx();
  await withCamera(native, {}, async (view, _page, init) => {
    init();
    for (const entry of cameraPermissionCases) {
      native.settings['scope.camera'] = entry.scope;
      native.system.cameraAuthorized = entry.system;
      const count = native.photos.items.length;
      const photo = view.takePictureAsync(rawCameraPhoto);
      if (entry.status !== 'granted') await assert.rejects(photo, /camera authorization is not granted/);
      else {
        const capture = await native.photos.at(count);
        capture.success({ tempImagePath: 'wxfile://tmp/granted.jpg' });
        (await native.images.at(0)).success({ width: 1, height: 2, type: 'jpeg' });
        assert.deepEqual(await photo, { uri: 'wxfile://tmp/granted.jpg', width: 1, height: 2, format: 'jpg' });
      }
      assert.equal(native.photos.items.length, count + Number(entry.status === 'granted'));
    }
  });
  await withCamera(native, { mode: 'video' }, async (view, _page, init) => {
    await assert.rejects(view.recordAsync({ maxDuration: 1 }), /wait for onCameraReady/);
    init();
    for (const camera of cameraPermissionCases)
      for (const mic of cameraPermissionCases) {
        native.settings['scope.camera'] = camera.scope;
        native.system.cameraAuthorized = camera.system;
        native.settings['scope.record'] = mic.scope;
        native.system.microphoneAuthorized = mic.system;
        const count = native.starts.items.length;
        const video = view.recordAsync({ maxDuration: 1 });
        const granted = camera.status === 'granted' && mic.status === 'granted';
        if (!granted) await assert.rejects(video, /camera and microphone authorization must be granted/);
        else {
          (await native.starts.at(count)).timeoutCallback({ tempVideoPath: 'wxfile://tmp/granted.mp4' });
          assert.deepEqual(await video, { uri: 'wxfile://tmp/granted.mp4' });
        }
        assert.equal(native.starts.items.length, count + Number(granted));
      }
    assert.deepEqual(native.authorizations, []);
  });
});

test('expo-camera unsupported photo options and non-raw processing fail before capture or permission access', async () => {
  const native = fakeCameraWx();
  await withCamera(native, {}, async (view, _page, init) => {
    init();
    for (const options of [null, [], true, 'raw']) await assert.rejects(view.takePictureAsync(options), TypeError);
    for (const options of [
      {},
      { skipProcessing: false },
      { skipProcessing: 1 },
      ...[0, 0.5, 2, NaN, Infinity, null, '1'].map((quality) => ({ skipProcessing: true, quality })),
    ]) {
      await assert.rejects(view.takePictureAsync(options), { code: 'ERR_CAMERA_UNAVAILABLE' });
    }
    for (const [key, value] of Object.entries({
      base64: true,
      exif: true,
      pictureRef: true,
      onPictureSaved: () => {},
      additionalExif: {},
      mirror: true,
      shutterSound: true,
      scale: 0.5,
      imageType: 'png',
      isImageMirror: true,
      id: 'photo',
      fastMode: true,
      maxDownsampling: 2,
    })) {
      await assert.rejects(
        view.takePictureAsync({ ...rawCameraPhoto, [key]: value }),
        new RegExp(`${key}.*(no equivalent|unsupported)`),
      );
    }
    assert.equal(native.settingCalls, 0);
    assert.equal(native.photos.items.length, 0);
  });
  await withCamera(native, { mode: 'video' }, async (view, _page, init) => {
    init();
    await assert.rejects(view.takePictureAsync(rawCameraPhoto), /mode must be picture/);
    assert.equal(native.photos.items.length, 0);
  });
});

test('expo-camera explicit false-valued unsupported photo controls fail closed without native capture', async () => {
  const native = fakeCameraWx();
  // An unexpected capture must fail an assertion instead of hanging.
  native.camera.takePhoto = (options: any) => {
    native.photos.push(options);
    options.success({ tempImagePath: 'wxfile://tmp/unsupported-control.jpg' });
  };
  native.api.getImageInfo = ({ success }: any) => success({ width: 30, height: 40 });
  await withCamera(native, { mirror: true }, async (view, _page, init) => {
    init();
    const outcomes: any[] = [];
    for (const options of [{ shutterSound: false }, { mirror: false }]) {
      outcomes.push(
        await view.takePictureAsync({ ...rawCameraPhoto, ...options }).then(
          (value) => ({ value }),
          (error: any) => ({ code: error.code }),
        ),
      );
    }
    assert.equal(
      native.photos.items.length,
      0,
      'shutterSound:false and per-photo mirror:false must not silently dispatch capture',
    );
    assert.deepEqual(outcomes, [{ code: 'ERR_CAMERA_UNAVAILABLE' }, { code: 'ERR_CAMERA_UNAVAILABLE' }]);
  });
});

test('expo-camera photo native failures retain identity and malformed artifacts never manufacture dimensions', async () => {
  for (const method of ['takePhoto', 'getImageInfo'])
    for (const throws of [false, true]) {
      const native = fakeCameraWx();
      const failure = throws ? new Error(`${method} threw`) : { errMsg: `${method}:fail`, errno: 103 };
      if (throws)
        (method === 'takePhoto' ? native.camera : native.api)[method] = () => {
          throw failure;
        };
      await withCamera(native, {}, async (view, _page, init) => {
        init();
        const photo = view.takePictureAsync(rawCameraPhoto);
        const rejected = assert.rejects(photo, (error) => error === failure);
        if (method !== 'takePhoto' || !throws) {
          const capture = await native.photos.at(0);
          if (method === 'takePhoto') capture.fail(failure);
          else {
            capture.success({ tempImagePath: 'wxfile://tmp/photo.jpg' });
            if (!throws) (await native.images.at(0)).fail(failure);
          }
        }
        await rejected;
      });
    }
  for (const result of [undefined, {}, { tempImagePath: '' }, { tempImagePath: 42 }]) {
    const native = fakeCameraWx();
    await withCamera(native, {}, async (view, _page, init) => {
      init();
      const rejected = assert.rejects(view.takePictureAsync(rawCameraPhoto), /no image path/);
      (await native.photos.at(0)).success(result);
      await rejected;
      assert.equal(native.images.items.length, 0);
    });
  }
  for (const info of [
    undefined,
    {},
    { width: 0, height: 10 },
    { width: 10, height: -1 },
    { width: NaN, height: 10 },
    { width: 10, height: Infinity },
    { width: '10', height: 10 },
  ]) {
    const native = fakeCameraWx();
    await withCamera(native, {}, async (view, _page, init) => {
      init();
      const rejected = assert.rejects(view.takePictureAsync(rawCameraPhoto), /invalid photo dimensions/);
      (await native.photos.at(0)).success({ tempImagePath: 'wxfile://tmp/photo.jpg' });
      (await native.images.at(0)).success(info);
      await rejected;
    });
  }
});

test('expo-camera photo format comes from getImageInfo and unknown native formats fail closed', async () => {
  for (const type of ['jpeg', 'jpg', 'png', undefined, 'gif', 'heic', 42]) {
    const native = fakeCameraWx();
    await withCamera(native, {}, async (view, _page, init) => {
      init();
      const photo = view.takePictureAsync(rawCameraPhoto);
      const supported = type === 'jpeg' || type === 'jpg' || type === 'png';
      const rejected = supported ? undefined : assert.rejects(photo, /unsupported photo format/);
      (await native.photos.at(0)).success({ tempImagePath: 'wxfile://tmp/not-a-format-hint.jpg' });
      (await native.images.at(0)).success({ width: 30, height: 40, type });
      if (rejected) await rejected;
      else
        assert.deepEqual(await photo, {
          uri: 'wxfile://tmp/not-a-format-hint.jpg',
          width: 30,
          height: 40,
          format: type === 'png' ? 'png' : 'jpg',
        });
    });
  }
});

test('expo-camera recording starts do not complete the promise and stopRecording completes only on stop success', async () => {
  for (const maxDuration of [1, 300]) {
    const native = fakeCameraWx();
    await withCamera(native, { mode: 'video' }, async (view, _page, init) => {
      init();
      let settled = false;
      const video = view.recordAsync({ maxDuration }).then((value) => {
        settled = true;
        return value;
      });
      const start = await native.starts.at(0);
      assert.equal(start.timeout, maxDuration);
      assert.equal(start.selfieMirror, false);
      start.success({ errMsg: 'startRecord:ok', tempVideoPath: 'not-a-completed-video' });
      await cameraTurn();
      assert.equal(settled, false, 'startRecord success acknowledges start, not a recorded artifact');
      await assert.rejects(view.recordAsync({ maxDuration }), /another capture/);
      assert.equal(view.stopRecording(), undefined);
      const stop = await native.stops.at(0);
      view.stopRecording();
      await cameraTurn();
      assert.equal(settled, false, 'issuing stopRecord is not promise completion');
      assert.equal(native.stops.items.length, 1, 'duplicate stopRecording calls are coalesced');
      stop.success({ tempVideoPath: 'wxfile://tmp/stopped.mp4', tempThumbPath: 'not exposed' });
      assert.deepEqual(await video, { uri: 'wxfile://tmp/stopped.mp4' });
      start.timeoutCallback({ tempVideoPath: 'wxfile://tmp/stale.mp4' });
      start.fail({ errMsg: 'stale start failure' });
      stop.fail({ errMsg: 'stale stop failure' });
      assert.equal(view.stopRecording(), undefined);
      assert.equal(native.stops.items.length, 1);
    });
  }
});

test('expo-camera a stale stop failure after timeout completion cannot invalidate the next capture', async () => {
  const native = fakeCameraWx();
  await withCamera(native, { mode: 'video' }, async (view, _page, init) => {
    init();
    const video = view.recordAsync({ maxDuration: 1 });
    const start = await native.starts.at(0);
    start.success();
    view.stopRecording();
    const stop = await native.stops.at(0);
    start.timeoutCallback({ tempVideoPath: 'wxfile://tmp/already-completed.mp4' });
    assert.deepEqual(await video, { uri: 'wxfile://tmp/already-completed.mp4' });
    // The completed recording no longer owns CameraView readiness.
    stop.fail({ errMsg: 'stopRecord:fail recording already ended' });
    const nextVideo = view.recordAsync({ maxDuration: 1 });
    const nextStart = await native.starts.at(1);
    nextStart.success();
    start.success();
    stop.fail({ errMsg: 'stale failure during the next recording' });
    assert.equal(native.stops.items.length, 1, 'a completed start callback must not stop a later recording');
    view.stopRecording();
    (await native.stops.at(1)).success({ tempVideoPath: 'wxfile://tmp/next.mp4' });
    assert.deepEqual(await nextVideo, { uri: 'wxfile://tmp/next.mp4' });
    assert.equal(native.starts.items.length, 2);
  });
});

test('expo-camera early stop during the start race waits for start acknowledgement and then the stop artifact', async () => {
  const native = fakeCameraWx();
  await withCamera(native, { mode: 'video', mirror: true }, async (view, _page, init) => {
    init();
    let settled = false;
    const video = view.recordAsync({ maxDuration: 30 }).then((value) => {
      settled = true;
      return value;
    });
    const start = await native.starts.at(0);
    assert.equal(start.selfieMirror, true);
    view.stopRecording();
    view.stopRecording();
    assert.equal(native.stops.items.length, 0);
    start.success();
    const stop = await native.stops.at(0);
    await cameraTurn();
    assert.equal(settled, false);
    stop.success({ tempVideoPath: 'wxfile://tmp/early-stop.mp4' });
    assert.deepEqual(await video, { uri: 'wxfile://tmp/early-stop.mp4' });
    assert.equal(native.stops.items.length, 1);
  });
});

test('expo-camera timeoutCallback supplies the completed recording and rejects missing timeout or stop artifacts', async () => {
  const native = fakeCameraWx();
  await withCamera(native, { mode: 'video' }, async (view, _page, init) => {
    init();
    const video = view.recordAsync({ maxDuration: 30 });
    const start = await native.starts.at(0);
    start.success();
    start.timeoutCallback({ tempVideoPath: 'wxfile://tmp/timeout.mp4', tempThumbPath: 'thumb', duration: 30000 });
    assert.deepEqual(await video, { uri: 'wxfile://tmp/timeout.mp4' });
    assert.equal(native.stops.items.length, 0);
  });
  for (const finish of ['timeout', 'stop'])
    for (const artifact of [undefined, {}, { tempVideoPath: '' }, { tempVideoPath: 42 }]) {
      const native = fakeCameraWx();
      await withCamera(native, { mode: 'video' }, async (view, _page, init) => {
        init();
        const rejected = assert.rejects(view.recordAsync({ maxDuration: 1 }), /no recorded video path/);
        const start = await native.starts.at(0);
        start.success();
        if (finish === 'timeout') start.timeoutCallback(artifact);
        else {
          view.stopRecording();
          (await native.stops.at(0)).success(artifact);
        }
        await rejected;
      });
    }
});

test('expo-camera recording requires mode video and explicit bounded duration and rejects unsupported options without starting', async () => {
  const native = fakeCameraWx();
  await withCamera(native, { mode: 'video' }, async (view, _page, init) => {
    init();
    for (const options of [null, [], true, 'video']) await assert.rejects(view.recordAsync(options), TypeError);
    for (const maxDuration of [undefined, 0, -1, 0.9, 300.1, 301, Infinity, NaN, '30', null]) {
      await assert.rejects(view.recordAsync({ maxDuration }), /explicit maxDuration of 1–300/);
    }
    for (const [key, value] of Object.entries({
      maxFileSize: 100,
      codec: 'h264',
      mirror: true,
      videoBitrate: 1000,
      progressUpdateInterval: 100,
    })) {
      await assert.rejects(
        view.recordAsync({ maxDuration: 30, [key]: value }),
        new RegExp(`${key}.*(no equivalent|unsupported)`),
      );
    }
    assert.equal(native.settingCalls, 0);
    assert.equal(native.starts.items.length, 0);
  });
  await withCamera(native, {}, async (view, _page, init) => {
    init();
    await assert.rejects(view.recordAsync({ maxDuration: 30 }), /mode must be video/);
    assert.equal(native.starts.items.length, 0);
  });
});

test('expo-camera start and stop failures or throws preserve identity and stop failure invalidates readiness', async () => {
  for (const method of ['startRecord', 'stopRecord'])
    for (const throws of [false, true]) {
      const native = fakeCameraWx();
      const failure = throws ? new Error(`${method} threw`) : { errMsg: `${method}:fail`, errno: 103 };
      if (throws)
        native.camera[method] = () => {
          throw failure;
        };
      await withCamera(native, { mode: 'video' }, async (view, _page, init) => {
        init();
        const rejected = assert.rejects(view.recordAsync({ maxDuration: 30 }), (error) => error === failure);
        let start: any;
        if (method !== 'startRecord' || !throws) {
          start = await native.starts.at(0);
          if (method === 'startRecord') start.fail(failure);
          else {
            start.success();
            view.stopRecording();
            if (!throws) (await native.stops.at(0)).fail(failure);
          }
        }
        await rejected;
        if (method === 'stopRecord') {
          await assert.rejects(view.recordAsync({ maxDuration: 30 }), /wait for onCameraReady/);
          assert.equal(native.starts.items.length, 1);
        } else if (!throws) {
          const retry = view.recordAsync({ maxDuration: 1 });
          (await native.starts.at(1)).timeoutCallback({ tempVideoPath: 'wxfile://tmp/retry.mp4' });
          assert.deepEqual(await retry, { uri: 'wxfile://tmp/retry.mp4' });
        }
      });
    }
});

test('expo-camera unmount rejects pending photos and ignores stale photo/image callbacks without resurrection', async () => {
  for (const waitingFor of ['photo', 'image']) {
    const native = fakeCameraWx();
    await withCamera(native, {}, async (view, page, init, writes) => {
      init();
      const rejected = assert.rejects(view.takePictureAsync(rawCameraPhoto), /camera was unmounted/);
      const photo = await native.photos.at(0);
      let info: any;
      if (waitingFor === 'image') {
        photo.success({ tempImagePath: 'wxfile://tmp/pending.jpg' });
        info = await native.images.at(0);
      }
      page.onUnload();
      await rejected;
      const count = writes.length;
      photo.success({ tempImagePath: 'wxfile://tmp/stale.jpg' });
      photo.fail({ errMsg: 'stale photo failure' });
      info?.success({ width: 30, height: 40 });
      info?.fail({ errMsg: 'stale image failure' });
      init();
      await assert.rejects(view.takePictureAsync(rawCameraPhoto), /must be mounted directly/);
      await cameraTurn();
      assert.equal(writes.length, count);
      assert.equal(native.images.items.length, Number(waitingFor === 'image'));
      assert.equal(native.contextCalls, 1);
      assert.equal(page.weappRoot, undefined);
    });
  }
});

test('expo-camera unmount rejects pending recordings across start/stop races and stale callbacks cannot revive them', async () => {
  for (const stage of ['starting', 'recording', 'stopping']) {
    const native = fakeCameraWx();
    await withCamera(native, { mode: 'video' }, async (view, page, init, writes) => {
      init();
      const rejected = assert.rejects(view.recordAsync({ maxDuration: 30 }), /camera was unmounted/);
      const start = await native.starts.at(0);
      if (stage !== 'starting') start.success();
      if (stage === 'stopping') view.stopRecording();
      page.onUnload();
      await rejected;
      assert.equal(native.stops.items.length, Number(stage !== 'starting'));
      const count = writes.length;
      if (stage === 'starting') start.success();
      assert.equal(
        native.stops.items.length,
        1,
        'late start success must stop native recording, not resurrect the promise',
      );
      const stop = await native.stops.at(0);
      start.timeoutCallback({ tempVideoPath: 'wxfile://tmp/stale-timeout.mp4' });
      start.fail({ errMsg: 'stale start failure' });
      stop.success({ tempVideoPath: 'wxfile://tmp/stale-stop.mp4' });
      stop.fail({ errMsg: 'stale stop failure' });
      init();
      view.stopRecording();
      await assert.rejects(view.recordAsync({ maxDuration: 30 }), /must be mounted directly/);
      await cameraTurn();
      assert.equal(writes.length, count);
      assert.equal(native.contextCalls, 1);
      assert.equal(native.starts.items.length, 1);
      assert.equal(native.stops.items.length, 1);
    });
  }
});

test('expo-camera native error/stop dispatch rejects in-flight captures with detail identity and stopped readiness', async () => {
  for (const type of ['error', 'stop']) {
    const native = fakeCameraWx();
    const failure = { errMsg: `camera:${type}`, errno: 103 };
    const mountErrors: any[] = [];
    await withCamera(
      native,
      { mode: 'video', onMountError: (error: any) => mountErrors.push(error) },
      async (view, page, init) => {
        init();
        const rejected = assert.rejects(view.recordAsync({ maxDuration: 30 }), (error) => error === failure);
        const start = await native.starts.at(0);
        start.success();
        const node = allNodes(page.data.tree).find((node: any) => node.type === 'camera');
        page.onWeappEvent({ type, detail: failure, currentTarget: { dataset: { nodeId: node.id } } });
        await rejected;
        assert.deepEqual(mountErrors, [{ message: failure.errMsg }]);
        assert.equal(native.stops.items.length, 1);
        await assert.rejects(view.recordAsync({ maxDuration: 30 }), /wait for onCameraReady/);
        start.timeoutCallback({ tempVideoPath: 'wxfile://tmp/stale.mp4' });
      },
    );
  }
});

test('expo-camera validates facing/mirror/flash/torch props and maps supported preview attributes and photo mirroring', async () => {
  for (const facing of ['front', 'back'])
    for (const flash of ['off', 'on', 'auto'])
      for (const enableTorch of [false, true]) {
        const native = fakeCameraWx();
        await withCamera(native, { facing, flash, enableTorch, mirror: true }, async (view, page, init) => {
          const node = allNodes(page.data.tree).find((node: any) => node.type === 'camera');
          assert.deepEqual(node.attributes, {
            mode: 'normal',
            'device-position': facing,
            flash: enableTorch ? 'torch' : flash,
          });
          init();
          const photo = view.takePictureAsync(rawCameraPhoto);
          const capture = await native.photos.at(0);
          assert.equal(capture.selfieMirror, true);
          assert.equal(capture.quality, 'original');
          capture.success({ tempImagePath: 'wxfile://tmp/mirror.jpg' });
          (await native.images.at(0)).success({ width: 100, height: 200, type: 'jpeg' });
          assert.deepEqual(await photo, { uri: 'wxfile://tmp/mirror.jpg', width: 100, height: 200, format: 'jpg' });
        });
      }
});

test('expo-camera invalid props and paused/lens/scanner features fail closed through an ErrorBoundary with expected logs', async (t) => {
  for (const props of [
    { facing: 'sideways' },
    { flash: 'torch' },
    { mode: 'scanner' },
    { mirror: 1 },
    { mirror: null },
    { enableTorch: 'true' },
    { enableTorch: null },
  ]) {
    await expectCameraMountError(
      t,
      fakeCameraWx(),
      createElement(CameraView, props),
      /Invalid CameraView|must be booleans/,
      true,
      TypeError,
    );
  }
  for (const [key, value] of Object.entries({
    autofocus: 'on',
    ratio: '4:3',
    pictureSize: '640x480',
    videoQuality: '1080p',
    videoBitrate: 1000,
    selectedLens: 'wide',
    barcodeScannerSettings: {},
    onBarcodeScanned: () => {},
    onAvailableLensesChanged: () => {},
    responsiveOrientationWhenOrientationLocked: true,
    onResponsiveOrientationChanged: () => {},
    onRecordingProgress: () => {},
    poster: 'photo.jpg',
    animateShutter: true,
    videoStabilizationMode: 'auto',
  })) {
    await expectCameraMountError(
      t,
      fakeCameraWx(),
      createElement(CameraView, { [key]: value }),
      new RegExp(`${key}.*(no equivalent|unsupported)`),
    );
  }
  for (const props of [{ children: createElement('view') }, { mute: true }, { active: false }, { zoom: 0.5 }]) {
    await expectCameraMountError(
      t,
      fakeCameraWx(),
      createElement(CameraView, props),
      /children, mute, active=false and nonzero zoom are unsupported/,
    );
  }
  const native = fakeCameraWx();
  await withCamera(native, {}, async (view) => {
    for (const operation of [
      () => view.pausePreview(),
      () => view.resumePreview(),
      () => view.getAvailableLensesAsync(),
      () => view.getAvailablePictureSizesAsync(),
      () => view.toggleRecordingAsync(),
    ]) {
      await assert.rejects(operation(), { code: 'ERR_CAMERA_UNAVAILABLE' });
    }
    assert.deepEqual(view.getSupportedFeatures(), {
      isModernBarcodeScannerAvailable: false,
      toggleRecordingAsyncAvailable: false,
    });
    assert.equal(native.contextCalls, 0);
  });
  assert.equal(CameraView.isModernBarcodeScannerAvailable, false);
  assert.equal(CameraView.isDocumentScannerAvailable, false);
  for (const operation of [
    CameraView.isAvailableAsync,
    CameraView.getAvailableVideoCodecsAsync,
    CameraView.launchScanner,
    CameraView.dismissScanner,
    CameraView.scanDocumentAsync,
    Camera.scanFromURLAsync,
  ]) {
    await assert.rejects(operation(), { code: 'ERR_CAMERA_UNAVAILABLE' });
  }
  assert.throws(() => CameraView.onModernBarcodeScanned(), { code: 'ERR_CAMERA_UNAVAILABLE' });
  assert.throws(() => new PictureRef(), { code: 'ERR_CAMERA_UNAVAILABLE' });
});

test('expo-camera rejects current-Page mismatch, deep rn-segment ownership and multiple cameras without uncaught errors', async (t) => {
  await expectCameraMountError(
    t,
    fakeCameraWx(),
    createElement(CameraView),
    /different or unavailable active Page/,
    false,
  );
  let deep: any = createElement(CameraView);
  for (let depth = 0; depth < templateDepth; depth++) deep = createElement('view', null, deep);
  await expectCameraMountError(t, fakeCameraWx(), deep, /mounted directly in the Page, outside rn-segment/);
  await expectCameraMountError(
    t,
    fakeCameraWx(),
    createElement('view', null, createElement(CameraView), createElement(CameraView)),
    /only one camera may be mounted per Page/,
  );
  const native = fakeCameraWx();
  await withCamera(native, {}, async (view, _page, init) => {
    init();
    globalThis.getCurrentPages = () => [{}];
    await assert.rejects(view.takePictureAsync(rawCameraPhoto), /different or unavailable active Page/);
    assert.equal(native.photos.items.length, 0);
    assert.equal(native.settingCalls, 0);
  });
});

test('expo-camera rejects unsupported native libraries/capabilities and unavailable context methods before capture', async (t) => {
  for (const version of ['2.21.9', '1.99.99', '2.22', 'unknown', undefined]) {
    const native = fakeCameraWx();
    native.api.getAppBaseInfo = () => ({ SDKVersion: version });
    await expectCameraMountError(t, native, createElement(CameraView), /base library 2.22.0\+/);
  }
  const incapable = fakeCameraWx();
  incapable.api.canIUse = () => false;
  await expectCameraMountError(t, incapable, createElement(CameraView), /camera support/);
  for (const method of ['createCameraContext', 'getAppBaseInfo', 'canIUse']) {
    const native = fakeCameraWx();
    delete native.api[method];
    await expectCameraMountError(t, native, createElement(CameraView), new RegExp(`wx.${method} is not supported`));
  }
  for (const method of ['takePhoto', 'startRecord', 'stopRecord', 'getImageInfo']) {
    const native = fakeCameraWx();
    delete (method === 'getImageInfo' ? native.api : native.camera)[method];
    await withCamera(
      native,
      { mode: method === 'startRecord' || method === 'stopRecord' ? 'video' : 'picture' },
      async (view, _page, init) => {
        init();
        await assert.rejects(
          method === 'takePhoto' || method === 'getImageInfo'
            ? view.takePictureAsync(rawCameraPhoto)
            : view.recordAsync({ maxDuration: 1 }),
          new RegExp(`${method}.*(unsupported|not supported)`),
        );
        assert.equal(native.photos.items.length + native.starts.items.length, 0);
      },
    );
  }
  const native = fakeCameraWx();
  native.api.getAppBaseInfo = () => ({ SDKVersion: '2.22.0' });
  native.api.createCameraContext = () => undefined;
  const errors: any[] = [];
  await withCamera(native, { onMountError: (error: any) => errors.push(error) }, async (view, _page, init) => {
    init();
    assert.match(errors[0].message, /returned no context/);
    await assert.rejects(view.takePictureAsync(rawCameraPhoto), /wait for onCameraReady/);
  });
});

test('expo-camera Web compile constant true rejects before injected wx access even with a false runtime flag', async (t) => {
  const { rolldown } = await import('rolldown');
  const bundle = await rolldown({
    input: new URL('../packages/shims/src/shims/expo-camera.ts', import.meta.url).pathname,
    external: ['react'],
    transform: { define: { __RN_WEAPP_WEB__: 'true' } },
  });
  let web: any;
  try {
    const { output } = await bundle.generate({ format: 'cjs' });
    const module = { exports: {} };
    new Function('require', 'module', 'exports', output[0].code)(
      createRequire(import.meta.url),
      module,
      module.exports,
    );
    web = module.exports;
  } finally {
    await bundle.close();
  }
  const previousWeb = Object.getOwnPropertyDescriptor(globalThis, '__RN_WEAPP_WEB__');
  Object.defineProperty(globalThis, '__RN_WEAPP_WEB__', { configurable: true, writable: true, value: false });
  try {
    const native = fakeCameraWx();
    let accesses = 0;
    native.api = new Proxy(native.api, {
      get() {
        accesses++;
        throw new Error('Web must never touch wx');
      },
    });
    await withWx(native.api, async () => {
      for (const operation of [
        web.Camera.getCameraPermissionsAsync,
        web.Camera.requestCameraPermissionsAsync,
        web.Camera.getMicrophonePermissionsAsync,
        web.Camera.requestMicrophonePermissionsAsync,
      ]) {
        await assert.rejects(
          operation(),
          (error: any) => error.code === 'ERR_CAMERA_UNAVAILABLE' && /Web preview/.test(error.message),
        );
      }
      assert.throws(() => new web.CameraView({}).render(), /Web preview/);
      assert.equal(accesses, 0);
    });
    // Page resize probes are separate from forbidden native media access.
    const mounted = fakeCameraWx();
    await expectCameraMountError(t, mounted, createElement(web.CameraView), /Web preview/);
    assert.equal(mounted.settingCalls, 0);
  } finally {
    if (previousWeb) Object.defineProperty(globalThis, '__RN_WEAPP_WEB__', previousWeb);
    else delete (globalThis as any).__RN_WEAPP_WEB__;
  }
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
    if (files.has(path))
      return { size: files.get(path).length, isDirectory: () => false, isFile: () => true, lastModifiedTime: 2 };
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
      files.set(
        path,
        encoding === 'utf8'
          ? String(data)
          : typeof data === 'string'
            ? `b64:${data}`
            : `bin:${data.byteLength ?? data.length}`,
      );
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
  const mod: any = await import('../packages/shims/src/shims/expo-file-system.js');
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
  const { Directory, Paths }: any = await import('../packages/shims/src/shims/expo-file-system.js');
  const manager = fakeFileSystem();
  await withWx(fakeWx({ getFileSystemManager: () => manager }), () => {
    const source = new Directory(Paths.document, 'source');
    source.create();
    source.createDirectory('nested').createFile('file.txt').writeSync('original');
    const writes = ['mkdirSync', 'copyFileSync', 'renameSync'].map((name) =>
      t.mock.method(manager, name, () => {
        throw new Error('unexpected filesystem write');
      }),
    );

    for (const target of [
      source,
      Paths.document,
      new Directory(source, 'child'),
      new Directory(source, '..', 'source', '.', 'child'),
    ]) {
      for (const method of ['copy', 'move']) {
        assert.throws(() => source[method](target), { code: 'ERR_FILESYSTEM_OVERLAPPING_DIRECTORIES' });
      }
    }
    const missing = new Directory(Paths.document, 'missing');
    const destination = new Directory(Paths.document, 'destination', 'child');
    for (const method of ['copy', 'move']) {
      assert.throws(() => missing[method](destination), { code: 'ERR_FILESYSTEM_DIRECTORY_NOT_FOUND' });
    }
    assert.deepEqual(
      writes.map((method) => method.mock.callCount()),
      [0, 0, 0],
    );
  });
});

test('directory copy preserves a nested tree in a sibling directory', async () => {
  const { Directory, File, Paths }: any = await import('../packages/shims/src/shims/expo-file-system.js');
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
  const mod: any = await import('../packages/shims/src/shims/expo-file-system.js');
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
    manager[method] = () => {
      throw failure;
    };
    await withWx(fakeWx({ getFileSystemManager: () => manager }), async () => {
      let result;
      assert.doesNotThrow(() => {
        result = invoke();
      });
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
  const { ImageManipulator, manipulateAsync, SaveFormat }: any =
    await import('../packages/shims/src/shims/expo-image-manipulator.js');
  const drawn: any[] = [];
  const files = new Map<any, any>();
  const fakeCanvas = {
    width: 0,
    height: 0,
    createImage(): any {
      const image: Record<string, any> = {};
      queueMicrotask(() => image.onload?.());
      return image;
    },
    getContext(): any {
      return {
        save() {},
        restore() {},
        translate(x, y) {
          drawn.push(['translate', x, y]);
        },
        rotate(deg) {
          drawn.push(['rotate', deg]);
        },
        scale(x, y) {
          drawn.push(['scale', x, y]);
        },
        drawImage(image, sx, sy, sw, sh, dx, dy, dw, dh) {
          drawn.push(['draw', sx, sy, sw, sh, dx, dy, dw, dh]);
        },
      };
    },
    toDataURL: (mime, quality) => `data:${mime};base64,QUJD`,
  };
  const wx = fakeWx({
    getImageInfo: ({ success }) => success({ width: 400, height: 200 }),
    createOffscreenCanvas: ({ width, height }) => {
      fakeCanvas.width = width;
      fakeCanvas.height = height;
      return fakeCanvas;
    },
    getFileSystemManager: () => ({
      writeFileSync(path, data, encoding) {
        files.set(path, [data, encoding]);
      },
    }),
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
  const secure: any = await import('../packages/shims/src/shims/expo-secure-store.js');
  const key = '__secure_store_no_backend_probe__';
  const prefixedKey = `rnw-secure:${key}`;
  const storageCalls: any[] = [];
  const wx = fakeWx({
    getStorageSync(name) {
      storageCalls.push(['get', name]);
      return (this as any).storage.get(name);
    },
    setStorageSync(name, value) {
      storageCalls.push(['set', name]);
      (this as any).storage.set(name, value);
    },
    removeStorageSync(name) {
      storageCalls.push(['delete', name]);
      (this as any).storage.delete(name);
    },
    getStorageInfoSync() {
      storageCalls.push(['info']);
      return { keys: [...(this as any).storage.keys()] };
    },
  });
  wx.storage.set(prefixedKey, 'existing-plaintext-token');
  wx.storage.set('native-key', 'native-value');
  const originalStorage = [...wx.storage.entries()];
  const unavailable = {
    name: 'Error',
    code: 'ERR_SECURE_STORE_UNAVAILABLE',
    message: /expo-secure-store is unavailable/,
  };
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
  const asyncStorage: any = (await import('../packages/shims/src/shims/async-storage.js')).default;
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
    await asyncStorage.multiSet([
      ['k1', 'v1'],
      ['k2', 'v2'],
    ]);
    assert.deepEqual(await asyncStorage.multiGet(['k1', 'k2']), [
      ['k1', 'v1'],
      ['k2', 'v2'],
    ]);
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
  const storage: any = (await import('../packages/shims/src/shims/async-storage.js')).default;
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
    const wx = fakeWx({
      [method]() {
        throw failure;
      },
    });
    wx.storage.set('rnw-async:k', { v: '{}' });
    await withWx(wx, async () => {
      const calls: any[] = [];
      let result;
      assert.doesNotThrow(() => {
        result = invoke((...args) => calls.push(args));
      });
      assert.ok(result instanceof Promise);
      await assert.rejects(result, (error: any) =>
        multi === 'multiWrite' ? Array.isArray(error) && error[0] === failure : error === failure,
      );
      assert.equal(calls.length, 1);
      if (multi) assert.deepEqual(calls[0][0], [failure]);
      else assert.equal(calls[0][0], failure);
    });
  }
});

test('async-storage recursively merges objects and replaces arrays', async () => {
  const storage: any = (await import('../packages/shims/src/shims/async-storage.js')).default;
  await withWx(fakeWx(), async () => {
    await storage.setItem(
      'profile',
      JSON.stringify({
        user: {
          name: 'Ada',
          settings: { theme: 'dark', language: 'en' },
          roles: ['reader', 'admin'],
          nullable: { old: true },
        },
        fromArray: [1, 2],
        fromObject: { old: true },
        count: 1,
      }),
    );
    const mergeCallbacks: any[] = [];
    const mergePromise = storage.mergeItem(
      'profile',
      JSON.stringify({
        user: { settings: { theme: 'light', timezone: 'UTC' }, roles: ['writer'], nullable: null },
        fromArray: { added: true },
        fromObject: [3],
        count: 2,
      }),
      (...args) => mergeCallbacks.push(args),
    );
    assert.equal(typeof mergePromise.then, 'function');
    assert.equal(await mergePromise, undefined);
    assert.deepEqual(mergeCallbacks, [[null, undefined]]);
    assert.deepEqual(JSON.parse(await storage.getItem('profile')), {
      user: {
        name: 'Ada',
        settings: { theme: 'light', language: 'en', timezone: 'UTC' },
        roles: ['writer'],
        nullable: null,
      },
      fromArray: { added: true },
      fromObject: [3],
      count: 2,
    });

    await storage.multiSet([
      ['a', '{"deep":{"left":1},"list":[1,2]}'],
      ['b', '{"deep":{"old":true}}'],
    ]);
    const multiCallbacks: any[] = [];
    const multiPromise = storage.multiMerge(
      [
        ['a', '{"deep":{"right":2},"list":[3]}'],
        ['b', '{"deep":{"new":true}}'],
        ['a', '{"deep":{"later":3}}'],
        ['missing', '{"deep":{"fresh":true}}'],
      ],
      (...args) => multiCallbacks.push(args),
    );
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
  const storage: any = (await import('../packages/shims/src/shims/async-storage.js')).default;
  const poisonKeys = [
    '__rnwRootPolluted__',
    '__rnwNestedPolluted__',
    '__rnwConstructorPolluted__',
    '__rnwNestedConstructorPolluted__',
  ];
  const originalDescriptors = poisonKeys.map((key) => Object.getOwnPropertyDescriptor(Object.prototype, key));
  try {
    await withWx(fakeWx(), async () => {
      await storage.setItem('attack', '{"safe":{"old":true}}');
      await storage.mergeItem(
        'attack',
        '{"safe":{"new":true,"__proto__":{"__rnwNestedPolluted__":true},"constructor":{"prototype":{"__rnwNestedConstructorPolluted__":true}}},"__proto__":{"__rnwRootPolluted__":true},"constructor":{"prototype":{"__rnwConstructorPolluted__":true}}}',
      );
      assert.deepEqual(
        JSON.parse(await storage.getItem('attack')),
        JSON.parse(
          '{"safe":{"old":true,"new":true,"__proto__":{"__rnwNestedPolluted__":true},"constructor":{"prototype":{"__rnwNestedConstructorPolluted__":true}}},"__proto__":{"__rnwRootPolluted__":true},"constructor":{"prototype":{"__rnwConstructorPolluted__":true}}}',
        ),
      );

      await storage.setItem('existing-attack-keys', '{"__proto__":{"old":1},"constructor":{"prototype":{"old":2}}}');
      await storage.multiMerge([
        ['existing-attack-keys', '{"__proto__":{"new":3},"constructor":{"prototype":{"new":4}}}'],
      ]);
      assert.deepEqual(
        JSON.parse(await storage.getItem('existing-attack-keys')),
        JSON.parse('{"__proto__":{"old":1,"new":3},"constructor":{"prototype":{"old":2,"new":4}}}'),
      );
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
  const storage: any = (await import('../packages/shims/src/shims/async-storage.js')).default;
  const previous = globalThis.wx;
  delete globalThis.wx;
  try {
    await storage.setItem('memory-probe', 'value');
    assert.equal(await storage.getItem('memory-probe'), 'value');
    await storage.mergeItem('memory-probe-obj', JSON.stringify({ a: 1, nested: { left: true }, list: [1, 2] }));
    await storage.multiMerge([['memory-probe-obj', JSON.stringify({ nested: { right: true }, list: [3] })]]);
    assert.deepEqual(JSON.parse(await storage.getItem('memory-probe-obj')), {
      a: 1,
      nested: { left: true, right: true },
      list: [3],
    });
    await storage.clear();
    assert.equal(await storage.getItem('memory-probe'), null);
    assert.deepEqual(await storage.getAllKeys(), []);
  } finally {
    if (previous !== undefined) globalThis.wx = previous;
  }
});

test('safe-area-context applies insets as padding and exposes hooks', async () => {
  const sac: any = await import('../packages/shims/src/shims/safe-area-context.js');
  const wx = fakeWx();
  await withWx(wx, async () => {
    function Probe(): any {
      const insets = sac.useSafeAreaInsets();
      return (createElement as any)('view', {
        testID: 'probe',
        text: `${insets.top},${insets.bottom},${insets.left},${insets.right}`,
      });
    }
    const tree = mountTree(
      (createElement as any)(
        sac.SafeAreaProvider,
        null,
        (createElement as any)(sac.SafeAreaView, { testID: 'safe' }, (createElement as any)(Probe)),
      ),
    );
    const safe = allNodes(tree).find((node) => node.testID === 'safe');
    assert.match(safe.style, /padding-bottom:34px/);
    assert.match(safe.style, /padding-top:0px/);
    assert.equal(typeof sac.initialWindowMetrics.insets.bottom, 'number');
  });
});

test('SafeAreaProvider seeds its first render then reports live Mini Program metrics', { timeout: 5000 }, async () => {
  const { SafeAreaProvider, useSafeAreaFrame, useSafeAreaInsets }: any =
    await import('../packages/shims/src/shims/safe-area-context.js');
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
    const live = new Promise<void>((resolve) => {
      nextLive = resolve;
    });
    function Probe(): any {
      const frame = useSafeAreaFrame();
      const insets = useSafeAreaInsets();
      return (createElement as any)('text', null, `${frame.width}x${frame.height} bottom:${insets.bottom}`);
    }
    const root = mount(
      (createElement as any)(SafeAreaProvider, { initialMetrics: seed }, (createElement as any)(Probe)),
      (tree) => {
        const value = tree[0]?.children[0].children[0].text;
        if (value) updates.push(value);
        if (value === '390x800 bottom:34') nextLive();
      },
    );
    try {
      await live;
      assert.deepEqual(updates, ['100x200 bottom:8', '390x800 bottom:34']);
      info = {
        windowWidth: 844,
        windowHeight: 350,
        screenHeight: 390,
        safeArea: { right: 800, bottom: 369, left: 44 },
      };
      runDiscreteWork(() => {
        for (const update of subscriptions) update();
      });
      assert.equal(updates.at(-1), '844x350 bottom:21');
    } finally {
      root.unmount();
    }
    assert.equal(subscriptions.size, 0);
  });
});

test('react-native-svg serializes elements to a data uri', async () => {
  const svg: any = await import('../packages/shims/src/shims/svg.js');
  const { forwardRef }: any = await import('react');
  const IconInner = forwardRef(function Icon({ color = 'currentColor', size = 24, strokeWidth = 2 }, ref?): any {
    return (createElement as any)(
      svg.G,
      null,
      (createElement as any)(svg.Path, { d: 'M1 2L3 4', stroke: color, strokeWidth, strokeLinecap: 'round' }),
      (createElement as any)(svg.Circle, { cx: 5, cy: 6, r: 3, fill: 'none' }),
    );
  });
  const tree = mountTree(
    (createElement as any)(
      svg.default,
      { width: 24, height: 24, color: '#ff0000', testID: 'svg' },
      (createElement as any)(IconInner),
    ),
  );
  const node = allNodes(tree).find((n) => n.testID === 'svg');
  const xml = decodeDataUri(node.style);
  assert.ok(xml, 'data uri present');
  assert.match(xml, /<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 24 24"/);
  assert.match(xml, /<path d="M1 2L3 4" stroke="#ff0000" stroke-width="2" stroke-linecap="round"\/>/);
  assert.match(xml, /<circle cx="5" cy="6" r="3" fill="none"\/>/);
  const xmlTree = mountTree(
    (createElement as any)(svg.SvgXml, {
      xml: '<svg viewBox="0 0 4 4"><path d="M0 0" fill="currentColor"/></svg>',
      width: 4,
      height: 4,
      color: '#00ff00',
      testID: 'xml',
    }),
  );
  const xmlNode = allNodes(xmlTree).find((n) => n.testID === 'xml');
  assert.match(decodeDataUri(xmlNode.style), /fill="#00ff00"/);
});

test('expo-linking preserves query delimiters and fragment placement', async () => {
  const { createURL, parse }: any = await import('../packages/shims/src/shims/expo-linking.js');
  const url = createURL('/pets/1?source=a=b#details', { queryParams: { next: 'x?y=z', skip: null } });
  assert.equal(url, 'weapp:///pets/1?source=a=b&next=x%3Fy%3Dz#details');
  assert.deepEqual(parse(url), {
    scheme: 'weapp',
    hostname: null,
    path: 'pets/1',
    queryParams: { source: 'a=b', next: 'x?y=z' },
  });
  assert.deepEqual(parse('weapp:///pets/1?name=hello+world&m=m=n?q&broken=%zz&empty').queryParams, {
    name: 'hello world',
    m: 'm=n?q',
    broken: '%zz',
    empty: '',
  });
});

test('gesture-handler, screens and linking expose their compatibility surfaces', async () => {
  const gh: any = await import('../packages/shims/src/shims/gesture-handler.js');
  const screens: any = await import('../packages/shims/src/shims/screens.js');
  const linking: any = await import('../packages/shims/src/shims/expo-linking.js');
  const rn = await import('../src/index.js');
  for (const name of [
    'FlatList',
    'ScrollView',
    'Switch',
    'TextInput',
    'TouchableHighlight',
    'TouchableNativeFeedback',
    'TouchableOpacity',
    'TouchableWithoutFeedback',
  ] as const) {
    assert.equal(gh[name], rn[name], `${name} retains facade identity`);
  }
  assert.equal(typeof gh.Gesture.Pan().onBegin, 'function');
  assert.equal(typeof gh.GestureHandlerRootView, 'function');
  assert.equal(gh.State.END, 5);
  assert.equal(screens.screensEnabled(), false);
  assert.deepEqual(screens.useTransitionProgress().progress.value, 0);
  assert.equal(linking.createURL('/pets/1', { queryParams: { a: 'b c' } }), 'weapp:///pets/1?a=b%20c');
  assert.deepEqual(linking.parse('weapp:///pets/1?a=b%20c'), {
    scheme: 'weapp',
    hostname: null,
    path: 'pets/1',
    queryParams: { a: 'b c' },
  });
  assert.equal(await linking.getInitialURL(), null);
});

test('DateTimePicker translates local time selection and cancellation', async () => {
  const { default: DateTimePicker }: any = await import('../packages/shims/src/shims/datetimepicker.js');
  const value = new Date(2025, 4, 10, 9, 8, 7);
  const calls: any[] = [];
  let tree;
  const root = mount(
    (createElement as any)(DateTimePicker, { value, mode: 'time', onChange: (...args) => calls.push(args) }),
    (next) => {
      tree = next;
    },
  );
  try {
    const [picker] = tree;
    assert.equal(picker.attributes.mode, 'time');
    assert.equal(picker.attributes.value, '09:08');
    root.dispatch(picker.id, { type: 'change', detail: { value: '24:30' } });
    root.dispatch(picker.id, { type: 'change', detail: { value: '23:45' } });
    root.dispatch(picker.id, { type: 'cancel' });
    const picked = new Date(2025, 4, 10, 23, 45);
    assert.deepEqual(calls, [
      [
        { type: 'set', nativeEvent: { timestamp: picked.getTime(), utcOffset: -picked.getTimezoneOffset() || 0 } },
        picked,
      ],
      [
        { type: 'dismissed', nativeEvent: { timestamp: value.getTime(), utcOffset: -value.getTimezoneOffset() || 0 } },
        value,
      ],
    ]);
  } finally {
    root.unmount();
  }
  assert.deepEqual(mountTree((createElement as any)(DateTimePicker, { value, mode: 'datetime' })), []);
  assert.deepEqual(mountTree((createElement as any)(DateTimePicker, { value: new Date(NaN) })), []);
});

function fakeAudioWx(options: any = {}): any {
  const native: any = { contexts: [], creates: 0, probes: [], options };
  native.api = {
    getAppBaseInfo() {
      native.probes.push('sdk');
      return { SDKVersion: options.sdk ?? '3.0.0' };
    },
    getDeviceInfo() {
      native.probes.push('device');
      return { platform: options.platform ?? 'android', system: options.system ?? 'Android 14' };
    },
    createInnerAudioContext() {
      native.creates++;
      const listeners = new Map<string, Set<Function>>();
      const context: any = {
        currentTime: 0,
        duration: 12.5,
        buffered: 4.25,
        paused: true,
        calls: [],
        writes: [],
        registered: [],
        removed: [],
        destroyed: false,
        emit(event: string, detail?: any) {
          if (event === 'Play') context.paused = false;
          if (['Pause', 'Stop', 'Ended'].includes(event)) context.paused = true;
          if (event === 'Stop') context.currentTime = 0;
          for (const listener of [...(listeners.get(event) ?? [])]) listener(detail);
        },
        destroy() {
          context.calls.push(['destroy']);
          context.destroyed = true;
          options.destroy?.(context);
        },
      };
      for (const [property, initial] of Object.entries({
        src: '',
        startTime: 0,
        autoplay: false,
        loop: false,
        volume: 1,
        playbackRate: 1,
      })) {
        let value = initial;
        Object.defineProperty(context, property, {
          configurable: true,
          get: () => value,
          set(next) {
            context.writes.push([property, next]);
            value = next;
            options.write?.(context, property, next);
          },
        });
      }
      for (const event of [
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
        listeners.set(event, new Set());
        context[`on${event}`] = (callback) => {
          context.registered.push([event, callback]);
          listeners.get(event)!.add(callback);
          options.on?.(context, event, callback);
        };
        context[`off${event}`] = (callback) => {
          assert.equal(context.destroyed, false, 'listeners are removed before destroy');
          assert.ok(
            context.registered.some(
              ([registeredEvent, original]) => registeredEvent === event && original === callback,
            ),
            'off receives the original callback',
          );
          context.removed.push([event, callback]);
          context.calls.push([`off${event}`, callback]);
          listeners.get(event)!.delete(callback);
          options.off?.(context, event, callback);
        };
      }
      for (const method of ['play', 'pause', 'stop', 'seek'])
        context[method] = (...args) => {
          context.calls.push([method, ...args]);
          options.command?.(context, method, ...args);
          return { errMsg: `${method}:ok` }; // A command return is not a playback acknowledgement.
        };
      options.setup?.(context);
      native.contexts.push(context);
      return context;
    },
  };
  return native;
}

async function loadAudioSound(
  Sound: any,
  native: any,
  source: any = 'https://example.test/audio.mp3',
  status: any = {},
): Promise<any> {
  const sound = new Sound();
  const pending = sound.loadAsync(source, status);
  native.contexts.at(-1).emit('Canplay');
  await pending;
  return sound;
}

async function audioMicrotasks() {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

test('AV and SDK video root exports preserve legacy enum values without exporting a runtime SDK type', async () => {
  const av = await import('../packages/shims/src/shims/expo-av.js');
  const video = await import('../packages/shims/src/shims/expo-video.js');
  assert.deepEqual(av.ResizeMode, { CONTAIN: 'contain', COVER: 'cover', STRETCH: 'stretch' });
  assert.deepEqual(av.VideoFullscreenUpdate, {
    PLAYER_WILL_PRESENT: 0,
    PLAYER_DID_PRESENT: 1,
    PLAYER_WILL_DISMISS: 2,
    PLAYER_DID_DISMISS: 3,
  });
  assert.equal(typeof av.Audio.Sound.createAsync, 'function');
  assert.equal(typeof video.VideoView, 'function');
  assert.equal('VideoPlayer' in video, false);
  assert.equal(video.isPictureInPictureSupported(), false);
});

test('expo-av audio repeated play and pause return actual existing state without duplicate native events', async () => {
  const { Sound } = await import('../packages/shims/src/shims/expo-av-audio.js');
  const native = fakeAudioWx();
  await withWx(native.api, async () => {
    const sound = await loadAudioSound(Sound, native);
    const context = native.contexts[0];
    assert.equal((await sound.pauseAsync()).isPlaying, false);
    assert.equal(context.calls.length, 0);
    const play = sound.playAsync();
    context.emit('Play');
    await play;
    assert.equal((await sound.playAsync()).isPlaying, true);
    assert.deepEqual(context.calls, [['play']]);
    const pause = sound.pauseAsync();
    context.emit('Pause');
    await pause;
    assert.equal((await sound.pauseAsync()).isPlaying, false);
    assert.deepEqual(context.calls, [['play'], ['pause']]);
    await sound.unloadAsync();
  });
});

test('expo-av audio accepts a remote URI when the Mini Program has no global URL constructor', async () => {
  const { Sound } = await import('../packages/shims/src/shims/expo-av-audio.js');
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'URL');
  Object.defineProperty(globalThis, 'URL', { configurable: true, value: undefined });
  try {
    const native = fakeAudioWx();
    await withWx(native.api, async () => {
      const sound = await loadAudioSound(Sound, native);
      assert.equal((await sound.getStatusAsync()).isLoaded, true);
      await sound.unloadAsync();
    });
  } finally {
    if (descriptor) Object.defineProperty(globalThis, 'URL', descriptor);
    else delete (globalThis as any).URL;
  }
});

test('expo-av audio initial status and createAsync wait for actual canplay, not src assignment', async () => {
  const module = await import('../packages/shims/src/shims/expo-av-audio.js');
  assert.equal(module.Audio.Sound, module.Sound);
  assert.equal(module.default, module.Audio);
  const native = fakeAudioWx();
  await withWx(native.api, async () => {
    const sound = new module.Sound();
    assert.deepEqual(await sound.getStatusAsync(), { isLoaded: false });
    await assert.rejects(sound.playAsync(), { code: 'ERR_AV_UNAVAILABLE' });
    const updates: any[] = [];
    let settled = false;
    const pending = module.Sound.createAsync(
      { uri: 'https://example.test/audio.mp3' },
      { shouldPlay: true, positionMillis: 8500 },
      (status) => updates.push(status),
    ).then((value) => {
      settled = true;
      return value;
    });
    const context = native.contexts[0];
    assert.equal(context.src, 'https://example.test/audio.mp3');
    assert.equal(context.startTime, 8.5);
    assert.equal(context.autoplay, true);
    await audioMicrotasks();
    assert.equal(settled, false);
    context.emit('Waiting');
    context.emit('TimeUpdate');
    context.emit('Play');
    await audioMicrotasks();
    assert.equal(settled, false, 'even play does not substitute for canplay');
    context.currentTime = 1.234567;
    context.duration = 42.125;
    context.buffered = 6.75;
    context.emit('Canplay');
    const result = await pending;
    assert.deepEqual(result.status, {
      isLoaded: true,
      uri: context.src,
      progressUpdateIntervalMillis: 500,
      positionMillis: 1234.567,
      durationMillis: 42125,
      playableDurationMillis: 6750,
      shouldPlay: true,
      isPlaying: true,
      isBuffering: false,
      rate: 1,
      shouldCorrectPitch: false,
      volume: 1,
      isMuted: false,
      audioPan: 0,
      isLooping: false,
      didJustFinish: false,
    });
    assert.deepEqual(updates[0], { isLoaded: false });
    assert.equal(updates.filter((status) => status.isLoaded).length, 1);
    await assert.rejects(result.sound.loadAsync('other.mp3'), /already loaded/);
    await result.sound.unloadAsync();
  });
});

test('expo-av audio play pause stop and seek resolve only their matching native events', async () => {
  const { Sound } = await import('../packages/shims/src/shims/expo-av-audio.js');
  const native = fakeAudioWx();
  await withWx(native.api, async () => {
    const sound = await loadAudioSound(Sound, native);
    const context = native.contexts[0];
    for (const [method, event, argument] of [
      ['playAsync', 'Play'],
      ['pauseAsync', 'Pause'],
      ['stopAsync', 'Stop'],
      ['setPositionAsync', 'Seeked', 7250],
    ] as const) {
      let settled = false;
      const pending = sound[method](argument).then((status) => {
        settled = true;
        return status;
      });
      await audioMicrotasks();
      assert.equal(settled, false, `${method} must not resolve on command return`);
      const before = await sound.getStatusAsync();
      if (method === 'playAsync') {
        assert.equal(before.shouldPlay, true);
        assert.equal(before.isPlaying, false);
      }
      if (method === 'pauseAsync') {
        assert.equal(before.shouldPlay, false);
        assert.equal(before.isPlaying, true);
      }
      for (const unrelated of ['Canplay', 'Waiting', 'Seeking', 'TimeUpdate']) context.emit(unrelated);
      await audioMicrotasks();
      assert.equal(settled, false);
      if (method === 'setPositionAsync') {
        assert.deepEqual(context.calls.at(-1), ['seek', 7.25]);
        context.currentTime = 6.875; // Native achieved position, not requested position.
      }
      context.emit(event);
      const status = await pending;
      if (event === 'Seeked') assert.equal(status.positionMillis, 6875);
      else assert.equal(status.isPlaying, event === 'Play');
      if (event === 'Stop') assert.equal(status.positionMillis, 0);
      assert.equal(status.didJustFinish, false);
    }
    assert.deepEqual(
      context.calls.filter(([method]) => ['play', 'pause', 'stop', 'seek'].includes(method)),
      [['play'], ['pause'], ['stop'], ['seek', 7.25]],
    );
    await sound.unloadAsync();
  });
});

test('expo-av audio status uses native waiting/time/ended state and finish is callback-only once', async () => {
  const { Sound } = await import('../packages/shims/src/shims/expo-av-audio.js');
  const native = fakeAudioWx();
  await withWx(native.api, async () => {
    const sound = await loadAudioSound(Sound, native);
    const context = native.contexts[0];
    const updates: any[] = [];
    sound.setOnPlaybackStatusUpdate((status) => updates.push(status));
    const playing = sound.playAsync();
    context.emit('Play');
    await playing;
    context.emit('Waiting');
    assert.equal(updates.at(-1).isBuffering, true);
    assert.equal((await sound.getStatusAsync()).shouldPlay, true);
    context.emit('Canplay');
    assert.equal(updates.at(-1).isBuffering, false);
    context.duration = NaN;
    context.buffered = undefined;
    context.currentTime = 3.000001;
    context.emit('TimeUpdate');
    assert.equal(updates.at(-1).positionMillis, 3000.001);
    assert.equal('durationMillis' in updates.at(-1), false);
    assert.equal('playableDurationMillis' in updates.at(-1), false);
    context.emit('Ended');
    assert.equal(updates.at(-1).didJustFinish, true);
    assert.equal(updates.at(-1).isPlaying, false);
    assert.equal(updates.at(-1).shouldPlay, true, 'intent is not replaced with ended state');
    assert.equal((await sound.getStatusAsync()).didJustFinish, false);
    context.emit('Canplay');
    assert.equal(updates.filter((status) => status.didJustFinish).length, 1);
    sound.setOnPlaybackStatusUpdate(null);
    assert.throws(() => sound.setOnPlaybackStatusUpdate(42), TypeError);
    await sound.unloadAsync();
  });
});

test('expo-av audio serializes multi-step status within one command and rejects overlaps', async () => {
  const { Sound } = await import('../packages/shims/src/shims/expo-av-audio.js');
  const native = fakeAudioWx();
  await withWx(native.api, async () => {
    const sound = await loadAudioSound(Sound, native);
    const context = native.contexts[0];
    let settled = false;
    const pending = sound.setStatusAsync({ positionMillis: 2400, shouldPlay: true, volume: 0.6 }).then((status) => {
      settled = true;
      return status;
    });
    assert.deepEqual(context.calls.at(-1), ['seek', 2.4]);
    const writes = context.writes.length;
    for (const operation of [
      () => sound.playAsync(),
      () => sound.pauseAsync(),
      () => sound.setPositionAsync(100),
      () => sound.setVolumeAsync(0.2),
      () => sound.setStatusAsync({}),
    ]) {
      await assert.rejects(
        operation(),
        (error: any) => error.code === 'ERR_AV_UNAVAILABLE' && /overlapping/.test(error.message),
      );
    }
    assert.equal(context.writes.length, writes);
    context.emit('Play');
    await audioMicrotasks();
    assert.equal(settled, false);
    assert.equal(
      context.calls.some(([method]) => method === 'play'),
      false,
    );
    context.currentTime = 2.25;
    context.emit('Seeked');
    await audioMicrotasks();
    assert.deepEqual(context.calls.at(-1), ['play']);
    assert.equal(settled, false, 'the earlier play event cannot complete a later play command');
    context.emit('Seeked');
    await audioMicrotasks();
    assert.equal(settled, false);
    context.emit('Play');
    const status = await pending;
    assert.equal(status.positionMillis, 2250);
    assert.equal(status.volume, 0.6);
    await sound.unloadAsync();
  });
});

test('expo-av audio replay and playFromPosition wait for seeked then play', async () => {
  const { Sound } = await import('../packages/shims/src/shims/expo-av-audio.js');
  const native = fakeAudioWx();
  await withWx(native.api, async () => {
    const sound = await loadAudioSound(Sound, native);
    const context = native.contexts[0];
    await assert.rejects(sound.replayAsync({ positionMillis: 10 }), RangeError);
    await assert.rejects(sound.replayAsync({ shouldPlay: 'wrong' }), TypeError);
    assert.equal(context.calls.length, 0);
    for (const [operation, seconds] of [
      [() => sound.replayAsync({ shouldPlay: false }), 0],
      [() => sound.playFromPositionAsync(1750), 1.75],
    ] as const) {
      const pending = operation();
      assert.deepEqual(context.calls.at(-1), ['seek', seconds]);
      context.currentTime = seconds;
      context.emit('Seeked');
      await audioMicrotasks();
      assert.deepEqual(context.calls.at(-1), ['play']);
      context.emit('Play');
      assert.equal((await pending).shouldPlay, true);
    }
    await assert.rejects(sound.setPositionAsync(0, { toleranceMillisBefore: 0 }), { code: 'ERR_AV_UNAVAILABLE' });
    await assert.rejects(sound.playFromPositionAsync(0, { toleranceMillisAfter: 0 }), { code: 'ERR_AV_UNAVAILABLE' });
    await sound.unloadAsync();
  });
});

test('expo-av audio muted volume is separate from the native zero and restores the latest volume', async () => {
  const { Sound } = await import('../packages/shims/src/shims/expo-av-audio.js');
  const native = fakeAudioWx();
  await withWx(native.api, async () => {
    const sound = await loadAudioSound(Sound, native, 'assets/audio.mp3', { volume: 0.7 });
    const context = native.contexts[0];
    assert.equal((await sound.setIsMutedAsync(true)).volume, 0.7);
    assert.equal(context.volume, 0);
    const changed = await sound.setVolumeAsync(0.3);
    assert.equal(changed.volume, 0.3);
    assert.equal(changed.isMuted, true);
    assert.equal(context.volume, 0);
    assert.equal((await sound.setIsMutedAsync(false)).volume, 0.3);
    assert.equal(context.volume, 0.3);
    assert.equal((await sound.setStatusAsync({ volume: 0.8, isMuted: true })).volume, 0.8);
    assert.equal(context.volume, 0);
    assert.equal((await sound.setIsMutedAsync(false)).volume, 0.8);
    assert.equal((await sound.setVolumeAsync(0)).isMuted, false, 'zero volume is not a mute request');
    assert.equal((await sound.setIsLoopingAsync(true)).isLooping, true);
    assert.equal(context.loop, true);
    assert.equal(
      context.writes.some(([name]) => name === 'obeyMuteSwitch'),
      false,
    );
    await sound.unloadAsync();
    const muted = await loadAudioSound(Sound, native, 'audio.mp3', { volume: 0.4, isMuted: true });
    assert.equal((await muted.getStatusAsync()).volume, 0.4);
    assert.equal(native.contexts[1].volume, 0);
    assert.equal((await muted.setIsMutedAsync(false)).volume, 0.4);
    await muted.unloadAsync();
  });
});

test('expo-av audio validates full status and finite boundaries before any native side effects', async () => {
  const { Sound } = await import('../packages/shims/src/shims/expo-av-audio.js');
  const native = fakeAudioWx();
  await withWx(native.api, async () => {
    const sound = await loadAudioSound(Sound, native);
    const context = native.contexts[0];
    const writes = context.writes.length;
    for (const status of [
      null,
      [],
      42,
      { volume: 0.2, positionMillis: NaN },
      { volume: 0.2, shouldPlay: 'true' },
      { isMuted: 1 },
      { isLooping: 'false' },
      { shouldCorrectPitch: 0 },
    ]) {
      await assert.rejects(sound.setStatusAsync(status), TypeError);
    }
    for (const key of ['positionMillis', 'progressUpdateIntervalMillis', 'volume', 'rate']) {
      for (const value of [NaN, Infinity, -Infinity, '1', null])
        await assert.rejects(sound.setStatusAsync({ [key]: value }), TypeError);
      await assert.rejects(sound.setStatusAsync({ [key]: -1 }), RangeError);
    }
    for (const [key, value] of [
      ['volume', 1.01],
      ['rate', 0],
      ['rate', 2.01],
      ['rate', 0.49],
    ])
      await assert.rejects(sound.setStatusAsync({ [key]: value }), RangeError);
    for (const key of [
      'audioPan',
      'pitchCorrectionQuality',
      'androidImplementation',
      'seekMillisToleranceBefore',
      'seekMillisToleranceAfter',
      'playsInSilentModeIOS',
      'obeyMuteSwitch',
      'drm',
      'unknown',
    ]) {
      await assert.rejects(sound.setStatusAsync({ volume: 0.2, [key]: undefined }), { code: 'ERR_AV_UNAVAILABLE' });
    }
    await assert.rejects(sound.setStatusAsync({ volume: 0.2, shouldCorrectPitch: true }), {
      code: 'ERR_AV_UNAVAILABLE',
    });
    await assert.rejects(sound.setVolumeAsync(0.2, 0), { code: 'ERR_AV_UNAVAILABLE' });
    await assert.rejects(sound.setRateAsync(1, false, 'medium'), { code: 'ERR_AV_UNAVAILABLE' });
    assert.equal(context.writes.length, writes);
    assert.equal(context.calls.length, 0);
    assert.equal((await sound.getStatusAsync()).shouldPlay, false);
    delete context.seek;
    await assert.rejects(sound.setStatusAsync({ positionMillis: 100, volume: 0.2 }), { code: 'ERR_AV_UNAVAILABLE' });
    assert.equal(context.writes.length, writes);
    await sound.unloadAsync();
  });
  const untouched = fakeAudioWx();
  await withWx(untouched.api, async () => {
    await assert.rejects(new Sound().loadAsync('audio.mp3', { volume: Infinity }), TypeError);
    await assert.rejects(new Sound().loadAsync('audio.mp3', { audioPan: 0 } as any), { code: 'ERR_AV_UNAVAILABLE' });
    assert.equal(untouched.creates, 0);
  });
});

test('expo-av audio rate requires actual SDK 2.11 and Android 6 or iOS capabilities', async () => {
  const { Sound } = await import('../packages/shims/src/shims/expo-av-audio.js');
  for (const options of [
    { sdk: '2.10.99' },
    { sdk: 'invalid' },
    { sdk: 3 },
    { system: 'Android 5.1' },
    { system: 'Android unknown' },
    { system: 'iOS 18' },
    { platform: 'devtools' },
    { platform: 'unknown' },
    {
      setup(context) {
        delete context.playbackRate;
      },
    },
  ]) {
    const native = fakeAudioWx(options);
    await withWx(native.api, async () => {
      const sound = await loadAudioSound(Sound, native);
      const context = native.contexts[0];
      const writes = context.writes.length;
      await assert.rejects(sound.setStatusAsync({ volume: 0.2, rate: 1.5 }), { code: 'ERR_AV_UNAVAILABLE' });
      assert.equal(context.writes.length, writes);
      await sound.unloadAsync();
    });
  }
  for (const options of [
    { sdk: '2.11.0', system: 'Android 6' },
    { platform: 'ios', system: 'iOS 18' },
  ]) {
    const native = fakeAudioWx(options);
    await withWx(native.api, async () => {
      const sound = await loadAudioSound(Sound, native, 'audio.mp3', { rate: 0.5 });
      assert.equal((await sound.getStatusAsync()).rate, 0.5);
      assert.equal((await sound.setRateAsync(2, false)).rate, 2);
      assert.equal(native.contexts[0].playbackRate, 2);
      await sound.unloadAsync();
    });
  }
  const absent = fakeAudioWx();
  delete absent.api.getAppBaseInfo;
  delete absent.api.getDeviceInfo;
  await withWx(absent.api, async () => {
    await assert.rejects(new Sound().loadAsync('audio.mp3', { rate: 1 }), { code: 'ERR_AV_UNAVAILABLE' });
    assert.equal(absent.creates, 0);
    absent.api.getSystemInfoSync = () => ({ SDKVersion: '2.11.0', platform: 'android', system: 'Android 6.0' });
    const sound = await loadAudioSound(Sound, absent, 'audio.mp3', { rate: 1.5 });
    assert.equal((await sound.getStatusAsync()).rate, 1.5);
    await sound.unloadAsync();
  });
});

test('expo-av audio sources require real validated URI assets and reject headers DRM and unresolved downloads', async () => {
  const { Sound } = await import('../packages/shims/src/shims/expo-av-audio.js');
  const { Asset } = await import('../packages/shims/src/shims/expo-asset.js');
  const native = fakeAudioWx();
  await withWx(native.api, async () => {
    for (const source of [
      42,
      NaN,
      { uri: 'audio.mp3', headers: {} },
      { uri: 'audio.mp3', drm: false },
      { uri: 'audio.mp3', overrideFileExtensionAndroid: 'mp3' },
      { uri: 'https://example.test/audio.mp3', localUri: null },
      { uri: 'audio.mp3', localUri: 'https://example.test/fake-local.mp3' },
      'data:audio/mp3;base64,eA==',
      'blob:audio',
      'javascript:alert(1)',
    ]) {
      await assert.rejects(new Sound().loadAsync(source as any), { code: 'ERR_AV_UNAVAILABLE' });
    }
    for (const source of [
      null,
      undefined,
      [],
      {},
      { uri: 42 },
      '',
      '  audio.mp3',
      'audio.mp3\n',
      'https://',
      'https:example.test/audio.mp3',
      'https://user:password@example.test/a.mp3',
      { uri: 'audio.mp3', localUri: '' },
      'wxfile://',
    ]) {
      await assert.rejects(new Sound().loadAsync(source as any), TypeError);
    }
    await assert.rejects(new Sound().loadAsync('audio.mp3', {}, 'true' as any), TypeError);
    assert.equal(native.creates, 0);
    const asset = Asset.fromURI('https://example.test/audio.mp3');
    asset.localUri = 'wxfile://tmp/actual.mp3';
    asset.downloaded = true;
    for (const [source, expected, downloadFirst] of [
      ['assets/audio.mp3', 'assets/audio.mp3', true],
      [{ uri: '/audio.mp3' }, '/audio.mp3', true],
      [{ uri: 'https://example.test/audio.mp3', localUri: 'http://tmp/actual.mp3' }, 'http://tmp/actual.mp3', true],
      [asset, 'wxfile://tmp/actual.mp3', true],
      [{ uri: 'https://example.test/audio.mp3', localUri: null }, 'https://example.test/audio.mp3', false],
    ]) {
      const sound = new Sound();
      const pending = sound.loadAsync(source as any, {}, downloadFirst as boolean);
      const context = native.contexts.at(-1);
      assert.equal(context.src, expected);
      context.emit('Canplay');
      assert.equal(((await pending) as any).uri, expected);
      await sound.unloadAsync();
    }
  });
});

test('expo-av audio unload cancels pending load and native commands, removes exact listeners and ignores stale generations', async () => {
  const { Sound } = await import('../packages/shims/src/shims/expo-av-audio.js');
  const native = fakeAudioWx({
    off(_context, event, callback) {
      callback(event === 'Error' ? { errMsg: 'stale off error' } : undefined);
    },
    destroy(context) {
      for (const [event, callback] of context.registered)
        callback(event === 'Error' ? { errMsg: 'stale destroy error' } : undefined);
    },
  });
  await withWx(native.api, async () => {
    const sound = new Sound();
    const updates: any[] = [];
    sound.setOnPlaybackStatusUpdate((status) => updates.push(status));
    const loading = sound.loadAsync('first.mp3');
    const canceledLoad = assert.rejects(
      loading,
      (error: any) => error.code === 'ERR_AV_UNAVAILABLE' && /canceled/.test(error.message),
    );
    const first = native.contexts[0];
    const stale = [...first.registered];
    await sound.unloadAsync();
    await canceledLoad;
    assert.equal(first.removed.length, first.registered.length);
    assert.equal(first.calls.at(-1)[0], 'destroy');
    assert.equal(
      updates.some((status) => status.error),
      false,
      'cleanup callbacks are invalid before off is called',
    );
    assert.deepEqual(await sound.getStatusAsync(), { isLoaded: false });
    const reloading = sound.loadAsync('second.mp3');
    const second = native.contexts[1];
    for (const [event, callback] of stale) callback(event === 'Error' ? { errMsg: 'old generation' } : undefined);
    assert.deepEqual(await sound.getStatusAsync(), { isLoaded: false });
    second.emit('Canplay');
    await reloading;
    for (const method of ['playAsync', 'pauseAsync', 'stopAsync', 'setPositionAsync']) {
      if (method === 'pauseAsync') native.contexts.at(-1).emit('Play');
      const pending = sound[method](1000);
      const canceled = assert.rejects(pending, { code: 'ERR_AV_UNAVAILABLE' });
      const context = native.contexts.at(-1);
      await sound.unloadAsync();
      await canceled;
      assert.equal(context.destroyed, true);
      const load = sound.loadAsync('replacement.mp3');
      native.contexts.at(-1).emit('Canplay');
      await load;
      for (const [event, callback] of context.registered)
        callback(event === 'Error' ? { errMsg: 'late error' } : undefined);
      const status = await sound.getStatusAsync();
      assert.equal(status.isLoaded, true);
      assert.equal(status.isPlaying, false);
      assert.equal(status.didJustFinish, false);
    }
    await sound.unloadAsync();
    await sound.unloadAsync();
    assert.equal(native.contexts.at(-1).calls.filter(([method]) => method === 'destroy').length, 1);
  });
});

test('expo-av audio unload after seeked cancels composite continuation before a later play', async () => {
  const { Sound } = await import('../packages/shims/src/shims/expo-av-audio.js');
  const native = fakeAudioWx();
  await withWx(native.api, async () => {
    const sound = await loadAudioSound(Sound, native);
    const context = native.contexts[0];
    const pending = sound.setStatusAsync({ positionMillis: 0, shouldPlay: true });
    const canceled = assert.rejects(pending, { code: 'ERR_AV_UNAVAILABLE' });
    context.emit('Seeked');
    await sound.unloadAsync();
    await canceled;
    assert.equal(
      context.calls.some(([method]) => method === 'play'),
      false,
    );
    const load = sound.loadAsync('new.mp3');
    native.contexts[1].emit('Canplay');
    assert.equal(((await load) as any).shouldPlay, false);
    await sound.unloadAsync();
  });
});

test('expo-av audio native source and playback errors preserve identity, report fatal status and destroy', async () => {
  const { Sound } = await import('../packages/shims/src/shims/expo-av-audio.js');
  for (const duringLoad of [true, false]) {
    const native = fakeAudioWx();
    await withWx(native.api, async () => {
      const sound = new Sound();
      const updates: any[] = [];
      sound.setOnPlaybackStatusUpdate((status) => updates.push(status));
      let pending = sound.loadAsync('audio.mp3');
      const context = native.contexts[0];
      if (!duringLoad) {
        context.emit('Canplay');
        await pending;
        pending = sound.playAsync();
      }
      const failure = { errCode: 10003, errMsg: 'real native decode failure' };
      const rejected = assert.rejects(pending, (error) => error === failure);
      context.emit('Error', failure);
      await rejected;
      assert.equal(context.destroyed, true);
      assert.equal(context.removed.length, 10);
      assert.deepEqual(updates.at(-1), { isLoaded: false, error: failure.errMsg });
      assert.equal(updates.filter((status) => status.error).length, 1);
      assert.deepEqual(
        await sound.getStatusAsync(),
        { isLoaded: false },
        'the legacy fatal error is delivered once, not replayed',
      );
      const reload = sound.loadAsync('retry.mp3');
      native.contexts[1].emit('Canplay');
      assert.equal((await reload).isLoaded, true);
      await sound.unloadAsync();
    });
  }
  const failure = new Error('fatal while idle');
  const native = fakeAudioWx();
  await withWx(native.api, async () => {
    const sound = await loadAudioSound(Sound, native);
    let errorStatus: any;
    sound.setOnPlaybackStatusUpdate((status) => {
      if (!status.isLoaded && status.error) errorStatus = status;
    });
    native.contexts[0].emit('Error', failure);
    assert.deepEqual(errorStatus, { isLoaded: false, error: failure.message });
    assert.equal(native.contexts[0].destroyed, true);
  });
});

test('expo-av audio synchronous source command and registration throws retain identity and release the context', async () => {
  const { Sound } = await import('../packages/shims/src/shims/expo-av-audio.js');
  const failure = new Error('native threw');
  for (const options of [
    {
      write(_context, property) {
        if (property === 'src') throw failure;
      },
    },
    {
      write(context, property) {
        if (property === 'src') context.emit('Error', failure);
      },
    },
    {
      on(_context, event) {
        if (event === 'Play') throw failure;
      },
    },
    {
      setup(context) {
        context.destroy = () => {
          context.destroyed = true;
          throw new Error('secondary cleanup failure');
        };
      },
      write(_context, property) {
        if (property === 'src') throw failure;
      },
    },
  ]) {
    const native = fakeAudioWx(options);
    await withWx(native.api, async () => {
      await assert.rejects(new Sound().loadAsync('audio.mp3'), (error) => error === failure);
      assert.equal(native.contexts[0].destroyed, true);
      assert.equal(native.contexts[0].removed.length, native.contexts[0].registered.length);
    });
  }
  for (const method of ['playAsync', 'pauseAsync', 'stopAsync', 'setPositionAsync']) {
    const native = fakeAudioWx({
      command() {
        throw failure;
      },
    });
    await withWx(native.api, async () => {
      const sound = await loadAudioSound(Sound, native);
      if (method === 'pauseAsync') native.contexts[0].emit('Play');
      await assert.rejects(sound[method](1000), (error) => error === failure);
      assert.equal(native.contexts[0].destroyed, true);
      assert.deepEqual(await sound.getStatusAsync(), { isLoaded: false });
    });
  }
});

test('expo-av audio unload continues off cleanup after throws and preserves the first cleanup failure', async () => {
  const { Sound } = await import('../packages/shims/src/shims/expo-av-audio.js');
  const failure = { errMsg: 'offPlay failed' };
  const native = fakeAudioWx({
    off(_context, event, callback) {
      callback();
      if (event === 'Play') throw failure;
    },
    destroy() {
      throw new Error('destroy failed too');
    },
  });
  await withWx(native.api, async () => {
    const sound = await loadAudioSound(Sound, native);
    const pending = sound.playAsync();
    const canceled = assert.rejects(pending, { code: 'ERR_AV_UNAVAILABLE' });
    await assert.rejects(sound.unloadAsync(), (error) => error === failure);
    await canceled;
    assert.equal(native.contexts[0].removed.length, 10);
    assert.equal(native.contexts[0].destroyed, true);
    assert.deepEqual(await sound.getStatusAsync(), { isLoaded: false });
    await sound.unloadAsync();
  });
});

test('expo-av audio progress intervals only throttle native time events and never fabricate updates', async (t) => {
  const { Sound } = await import('../packages/shims/src/shims/expo-av-audio.js');
  let now = 1000;
  const previousNow = Date.now;
  Date.now = () => now;
  t.after(() => {
    Date.now = previousNow;
  });
  const native = fakeAudioWx();
  await withWx(native.api, async () => {
    const sound = await loadAudioSound(Sound, native);
    const context = native.contexts[0];
    const updates: any[] = [];
    sound.setOnPlaybackStatusUpdate((status) => updates.push(status));
    await sound.setProgressUpdateIntervalAsync(200);
    updates.length = 0;
    context.currentTime = 1;
    context.emit('TimeUpdate');
    now += 100;
    context.currentTime = 2;
    context.emit('TimeUpdate');
    assert.equal(updates.length, 1);
    assert.equal(
      (await sound.getStatusAsync()).positionMillis,
      2000,
      'queries read fresh native state even when progress is throttled',
    );
    updates.length = 0;
    now += 100;
    context.emit('TimeUpdate');
    assert.equal(updates.length, 1);
    assert.equal(updates[0].positionMillis, 2000);
    now += 100000;
    await audioMicrotasks();
    assert.equal(updates.length, 1, 'elapsed wall time creates no event or synthesized position');
    context.emit('Waiting');
    context.emit('Canplay');
    context.emit('Ended');
    assert.equal(updates.filter((status) => status.didJustFinish).length, 1, 'finish is never throttled');
    await sound.setProgressUpdateIntervalAsync(0);
    updates.length = 0;
    context.emit('TimeUpdate');
    context.emit('TimeUpdate');
    assert.equal(updates.length, 2);
    await sound.unloadAsync();
  });
});

test('expo-av audio missing native contexts properties and every event capability fail closed', async () => {
  const { Sound } = await import('../packages/shims/src/shims/expo-av-audio.js');
  for (const api of [
    undefined,
    {},
    { createInnerAudioContext: true },
    { createInnerAudioContext: () => undefined },
    { createInnerAudioContext: () => 42 },
  ]) {
    await withWx(api, async () => {
      await assert.rejects(new Sound().loadAsync('audio.mp3'), { code: 'ERR_AV_UNAVAILABLE' });
    });
  }
  for (const missing of [
    'play',
    'pause',
    'stop',
    'seek',
    'volume',
    'loop',
    'autoplay',
    'startTime',
    ...['Canplay', 'Play', 'Pause', 'Stop', 'Ended', 'Waiting', 'Seeking', 'Seeked', 'TimeUpdate', 'Error'].flatMap(
      (event) => [`on${event}`, `off${event}`],
    ),
  ]) {
    const native = fakeAudioWx({
      setup(context) {
        delete context[missing];
      },
    });
    await withWx(native.api, async () => {
      await assert.rejects(new Sound().loadAsync('audio.mp3'), { code: 'ERR_AV_UNAVAILABLE' });
      assert.equal(native.contexts[0].destroyed, true, missing);
      assert.equal(native.contexts[0].writes.length, 0, missing);
    });
  }
  const malformed = fakeAudioWx();
  await withWx(malformed.api, async () => {
    const sound = new Sound();
    const pending = sound.loadAsync('audio.mp3');
    const rejected = assert.rejects(pending, { code: 'ERR_AV_UNAVAILABLE' });
    malformed.contexts[0].currentTime = NaN;
    malformed.contexts[0].emit('Canplay');
    await rejected;
    assert.equal(malformed.contexts[0].destroyed, true);
  });
});

test('expo-av audio Web compile guard precedes injected wx even with a false runtime flag', async (t) => {
  const { rolldown } = await import('rolldown');
  const bundle = await rolldown({
    input: new URL('../packages/shims/src/shims/expo-av-audio.ts', import.meta.url).pathname,
    transform: { define: { __RN_WEAPP_WEB__: 'true' } },
  });
  let web: any;
  try {
    const { output } = await bundle.generate({ format: 'cjs', exports: 'named' });
    const module = { exports: {} };
    new Function('module', 'exports', output[0].code)(module, module.exports);
    web = module.exports;
  } finally {
    await bundle.close();
  }
  const previousWeb = Object.getOwnPropertyDescriptor(globalThis, '__RN_WEAPP_WEB__');
  Object.defineProperty(globalThis, '__RN_WEAPP_WEB__', { configurable: true, writable: true, value: false });
  t.after(() => {
    if (previousWeb) Object.defineProperty(globalThis, '__RN_WEAPP_WEB__', previousWeb);
    else delete (globalThis as any).__RN_WEAPP_WEB__;
  });
  let accesses = 0;
  await withWx(
    new Proxy(
      {},
      {
        get() {
          accesses++;
          throw new Error('Web must never touch wx');
        },
      },
    ),
    async () => {
      const sound = new web.Sound();
      for (const operation of [
        () => sound.loadAsync('audio.mp3'),
        () => sound.playAsync(),
        () => sound.setStatusAsync({ volume: 0.5 }),
        () => web.Sound.createAsync('audio.mp3'),
      ]) {
        await assert.rejects(
          operation(),
          (error: any) => error.code === 'ERR_AV_UNAVAILABLE' && /Web preview/.test(error.message),
        );
      }
      assert.deepEqual(await sound.getStatusAsync(), { isLoaded: false });
      await sound.unloadAsync();
      assert.equal(accesses, 0);
    },
  );
});

test('expo-av audio runtime Web guard and unsupported recording policy permissions samples fail closed without wx access', async (t) => {
  const audio = await import('../packages/shims/src/shims/expo-av-audio.js');
  assert.equal(audio.InterruptionModeIOS.MixWithOthers, 0);
  assert.equal(audio.InterruptionModeIOS.DoNotMix, 1);
  assert.equal(audio.InterruptionModeIOS.DuckOthers, 2);
  assert.equal(audio.InterruptionModeAndroid.DoNotMix, 1);
  assert.equal(audio.InterruptionModeAndroid.DuckOthers, 2);
  assert.equal('PitchCorrectionQuality' in audio, false, 'native dynamic pitch constants are not invented');
  const previousWeb = Object.getOwnPropertyDescriptor(globalThis, '__RN_WEAPP_WEB__');
  t.after(() => {
    if (previousWeb) Object.defineProperty(globalThis, '__RN_WEAPP_WEB__', previousWeb);
    else delete (globalThis as any).__RN_WEAPP_WEB__;
  });
  let accesses = 0;
  await withWx(
    new Proxy(
      {},
      {
        get() {
          accesses++;
          throw new Error('unsupported APIs must not read wx');
        },
      },
    ),
    async () => {
      const sound = new audio.Sound();
      assert.throws(() => new audio.Recording(), { code: 'ERR_AV_UNAVAILABLE' });
      assert.throws(() => sound.setOnAudioSampleReceived(() => {}), { code: 'ERR_AV_UNAVAILABLE' });
      assert.throws(() => sound.setOnMetadataUpdate(() => {}), { code: 'ERR_AV_UNAVAILABLE' });
      assert.throws(() => audio.usePermissions(), { code: 'ERR_AV_UNAVAILABLE' });
      for (const operation of [
        audio.getPermissionsAsync,
        audio.requestPermissionsAsync,
        () => audio.Recording.createAsync(),
        () => audio.setAudioModeAsync({}),
        () => audio.setAudioModeAsync({ playsInSilentModeIOS: true }),
        () => audio.setAudioModeAsync({ playThroughEarpieceAndroid: false }),
        () => audio.setIsEnabledAsync(true),
        () => audio.setIsEnabledAsync(false),
      ]) {
        await assert.rejects(operation(), { code: 'ERR_AV_UNAVAILABLE' });
      }
      Object.defineProperty(globalThis, '__RN_WEAPP_WEB__', { configurable: true, writable: true, value: true });
      await assert.rejects(sound.loadAsync('audio.mp3'), /Web preview/);
      assert.equal(accesses, 0);
    },
  );
});

test('expo-av audio native errors between acknowledgement and continuation retain identity', async () => {
  const { Sound } = await import('../packages/shims/src/shims/expo-av-audio.js');
  const failure = { errCode: 10004, errMsg: 'native error after acknowledgement' };
  const native = fakeAudioWx();
  await withWx(native.api, async () => {
    const sound = await loadAudioSound(Sound, native);
    const context = native.contexts[0];
    const pending = sound.setStatusAsync({ positionMillis: 0, shouldPlay: true });
    const rejected = assert.rejects(pending, (error) => error === failure);
    context.emit('Seeked');
    context.emit('Error', failure);
    await rejected;
    assert.equal(
      context.calls.some(([method]) => method === 'play'),
      false,
    );
    assert.equal(context.destroyed, true);
  });
  const synchronous = fakeAudioWx({
    write(context, property) {
      if (property === 'src') context.emit('Canplay');
    },
    command(context, method) {
      const event = { play: 'Play', pause: 'Pause', stop: 'Stop', seek: 'Seeked' }[method];
      context.emit(event);
      if (method === 'play') throw failure;
    },
  });
  await withWx(synchronous.api, async () => {
    const sound = new Sound();
    assert.equal(
      (await sound.loadAsync('audio.mp3')).isLoaded,
      true,
      'a real synchronous event is still a valid load acknowledgement',
    );
    await assert.rejects(sound.playAsync(), (error) => error === failure);
    assert.equal(synchronous.contexts[0].destroyed, true);
  });
});

test('expo-av audio owns the creating wx capability checks even if global wx changes', async () => {
  const { Sound } = await import('../packages/shims/src/shims/expo-av-audio.js');
  const old = fakeAudioWx({ sdk: '2.10.0' });
  const modern = fakeAudioWx();
  await withWx(old.api, async () => {
    const sound = await loadAudioSound(Sound, old);
    globalThis.wx = modern.api;
    await assert.rejects(sound.setRateAsync(1.5), { code: 'ERR_AV_UNAVAILABLE' });
    const playing = sound.playAsync();
    old.contexts[0].emit('Play');
    assert.equal((await playing).isPlaying, true);
    assert.equal(modern.creates, 0);
    await sound.unloadAsync();
  });
  await withWx(modern.api, async () => {
    const sound = await loadAudioSound(Sound, modern);
    globalThis.wx = old.api;
    assert.equal((await sound.setRateAsync(1.5)).rate, 1.5);
    await sound.unloadAsync();
  });
});

test('expo-av audio ignored native property writes fail closed instead of reporting requested values', async () => {
  const { Sound } = await import('../packages/shims/src/shims/expo-av-audio.js');
  for (const [property, operation] of [
    ['volume', (sound) => sound.setVolumeAsync(0.5)],
    ['volume', (sound) => sound.setIsMutedAsync(true)],
    ['loop', (sound) => sound.setIsLoopingAsync(true)],
    ['playbackRate', (sound) => sound.setRateAsync(1.5)],
  ] as const) {
    const native = fakeAudioWx();
    await withWx(native.api, async () => {
      const sound = await loadAudioSound(Sound, native);
      const context = native.contexts[0];
      const previous = context[property];
      Object.defineProperty(context, property, { configurable: true, get: () => previous, set() {} });
      await assert.rejects(operation(sound), { code: 'ERR_AV_UNAVAILABLE' });
      assert.equal(context.destroyed, true);
      assert.deepEqual(await sound.getStatusAsync(), { isLoaded: false });
    });
  }
});

test('expo-av audio throwing consumer callbacks cannot prevent acknowledgements or cleanup', async (t) => {
  const { Sound } = await import('../packages/shims/src/shims/expo-av-audio.js');
  const previousError = console.error;
  const logged: any[] = [];
  console.error = (...args) => {
    logged.push(args);
  };
  t.after(() => {
    console.error = previousError;
  });
  const failure = new Error('consumer callback threw');
  const native = fakeAudioWx();
  await withWx(native.api, async () => {
    const sound = new Sound();
    sound.setOnPlaybackStatusUpdate(() => {
      throw failure;
    });
    const loading = sound.loadAsync('audio.mp3');
    const context = native.contexts[0];
    context.emit('Canplay');
    assert.equal((await loading).isLoaded, true);
    const playing = sound.playAsync();
    context.emit('Play');
    const status = await playing;
    assert.ok(status.isLoaded);
    assert.equal(status.isPlaying, true);
    await sound.unloadAsync();
    assert.equal(context.destroyed, true);
    assert.ok(logged.length >= 3);
    assert.ok(logged.every((args) => args[1] === failure));
  });
});

test('expo-modules-core provides NativeModule, EventEmitter, registerWebModule, createPermissionHook and fail-closed require', async () => {
  const core = await import('../packages/shims/src/shims/expo-modules-core.js');
  assert.throws(() => core.requireNativeModule('MissingModule'), core.UnavailabilityError);
  assert.equal(core.requireOptionalNativeModule('MissingModule'), null);

  class CustomModule extends core.NativeModule<{ ping: (value: number) => void }> {
    ping() {
      return 'pong';
    }
  }
  const mod = core.registerWebModule(CustomModule, 'TestCustomModule');
  assert.equal(core.requireNativeModule('TestCustomModule'), mod);
  assert.equal(core.requireOptionalNativeModule('TestCustomModule').ping(), 'pong');

  const emitter = new core.EventEmitter(mod);
  const seen: number[] = [];
  const sub = emitter.addListener('ping', (value: number) => seen.push(value));
  mod.emit('ping', 42);
  sub.remove();
  mod.emit('ping', 99);
  assert.deepEqual(seen, [42]);

  let current = { granted: false, status: 'undetermined' };
  const usePerms = core.createPermissionHook({
    getMethod: async () => current,
    requestMethod: async () => (current = { granted: true, status: 'granted' }),
  });
  let hookResult: any;
  function Probe() {
    hookResult = usePerms();
    return null;
  }
  const handle = mount((createElement as any)(Probe), () => {});
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(hookResult[0], { granted: false, status: 'undetermined' });
  await hookResult[1]();
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(hookResult[0], { granted: true, status: 'granted' });
  handle.unmount();
});
