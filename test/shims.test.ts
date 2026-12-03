import assert from 'node:assert/strict';
import { Component, createElement } from 'react';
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
    getLocation(options: any) { positions.push(options); },
    startLocationUpdate(options: any) { operations.push('start'); starts.push(options); },
    stopLocationUpdate(options: any) { operations.push('stop'); stops.push(options); },
    onLocationChange(callback: (event?: any) => void) { changes.add(callback); },
    offLocationChange(callback: (event?: any) => void) {
      assert.equal(typeof callback, 'function', 'never remove all native listeners');
      removedChanges.push(callback);
      changes.delete(callback);
    },
    onLocationChangeError(callback: (error: any) => void) { errors.add(callback); },
    offLocationChangeError(callback: (error: any) => void) {
      assert.equal(typeof callback, 'function', 'never remove all native error listeners');
      removedErrors.push(callback);
      errors.delete(callback);
    },
    ...overrides,
  };
  return {
    api, positions, starts, stops, changes, errors, removedChanges, removedErrors, operations,
    emit(event: any = { latitude: 31.2, longitude: 121.5 }) { for (const callback of [...changes]) callback(event); },
    emitError(error: any) { for (const callback of [...errors]) callback(error); },
  };
}

test('expo-location requests WGS84 with the accuracy threshold and timestamps callback receipt', async (t) => {
  const location = await import('../src/shims/expo-location.js');
  assert.deepEqual(location.Accuracy, { Lowest: 1, Low: 2, Balanced: 3, High: 4, Highest: 5, BestForNavigation: 6 });
  let now = 100;
  t.mock.method(Date, 'now', () => now);
  const requests: any[] = [];
  await withWx({ getLocation(options: any) { requests.push(options); } }, async () => {
    for (const accuracy of [undefined, 1, 2, 3, 4, 5, 6]) {
      now = 100;
      let settled = false;
      const pending = location.getCurrentPositionAsync(accuracy === undefined ? {} : { accuracy }).then((result) => { settled = true; return result; });
      const request = requests.at(-1);
      assert.equal(request.type, 'wgs84');
      assert.equal(request.isHighAccuracy, (accuracy ?? 3) >= 4);
      await Promise.resolve();
      assert.equal(settled, false);
      now = 250;
      request.success({ latitude: 30, longitude: 120, horizontalAccuracy: 2, accuracy: 8, speed: 0, altitude: 50, altitudeAccuracy: 4, heading: 90, timestamp: 1 });
      assert.deepEqual(await pending, {
        coords: { latitude: 30, longitude: 120, accuracy: 2, speed: 0, altitude: null, altitudeAccuracy: null, heading: null },
        timestamp: 250,
      });
    }
  });
});

test('expo-location normalizes optional measurements without inventing unsupported fields', async () => {
  const location = await import('../src/shims/expo-location.js');
  for (const [native, accuracy, speed] of [
    [{}, null, null],
    [{ horizontalAccuracy: 0, accuracy: 9, speed: 2.5 }, 0, 2.5],
    [{ horizontalAccuracy: -1, accuracy: 4, speed: -1 }, 4, null],
    [{ horizontalAccuracy: NaN, accuracy: 0, speed: Infinity }, 0, null],
    [{ horizontalAccuracy: '2', accuracy: 3, speed: '1' }, 3, null],
    [{ horizontalAccuracy: Infinity, accuracy: -1, speed: NaN }, null, null],
    [{ horizontalAccuracy: null, accuracy: '3', speed: null }, null, null],
  ] as const) {
    await withWx({ getLocation({ success }: any) { queueMicrotask(() => success({ latitude: -90, longitude: 180, ...native })); } }, async () => {
      const result = await location.getCurrentPositionAsync();
      assert.deepEqual(result.coords, { latitude: -90, longitude: 180, accuracy, speed, altitude: null, altitudeAccuracy: null, heading: null });
      assert.equal(typeof result.timestamp, 'number');
    });
  }
});

test('expo-location rejects missing, nonfinite, nonnumeric and out-of-range coordinates', async () => {
  const location = await import('../src/shims/expo-location.js');
  for (const result of [
    undefined, null, {}, { latitude: 0 }, { longitude: 0 },
    ...[NaN, Infinity, -Infinity, '0', null, 90.01, -90.01].map((latitude) => ({ latitude, longitude: 0 })),
    ...[NaN, Infinity, -Infinity, '0', null, 180.01, -180.01].map((longitude) => ({ latitude: 0, longitude })),
  ]) {
    await withWx({ getLocation({ success }: any) { queueMicrotask(() => success(result)); } }, async () => {
      await assert.rejects(location.getCurrentPositionAsync(), /invalid coordinates/);
    });
  }
});

test('expo-location preserves native one-shot failures and synchronous throws', async () => {
  const location = await import('../src/shims/expo-location.js');
  const failure = { errMsg: 'getLocation:fail privacy authorization required', errCode: 102 };
  await withWx({ getLocation({ fail }: any) { queueMicrotask(() => fail(failure)); } }, async () => {
    await assert.rejects(location.getCurrentPositionAsync(), (error) => error === failure);
  });
  const thrown = new Error('location configuration missing');
  await withWx({ getLocation() { throw thrown; } }, async () => {
    await assert.rejects(location.getCurrentPositionAsync(), (error) => error === thrown);
  });
});

test('expo-location validates accuracy and rejects unsupported options before native access', async () => {
  const location = await import('../src/shims/expo-location.js');
  let accesses = 0;
  const native = fakeLocationWx({ getLocation() { accesses++; }, startLocationUpdate() { accesses++; } });
  await withWx(native.api, async () => {
    for (const accuracy of [0, 7, -1, 3.5, NaN, Infinity, '4', null]) {
      await assert.rejects(location.getCurrentPositionAsync({ accuracy } as any), TypeError);
      await assert.rejects(location.watchPositionAsync({ accuracy } as any, () => {}), TypeError);
    }
    for (const options of [{ timeInterval: 1 }, { distanceInterval: 10 }, { mayShowUserSettingsDialog: true }]) {
      await assert.rejects(location.getCurrentPositionAsync(options), { code: 'ERR_LOCATION_UNAVAILABLE' });
      await assert.rejects(location.watchPositionAsync(options, () => {}), { code: 'ERR_LOCATION_UNAVAILABLE' });
    }
    await assert.rejects(location.watchPositionAsync({}, null as any), TypeError);
    await assert.rejects(location.watchPositionAsync({}, () => {}, true as any), TypeError);
    assert.equal(accesses, 0);
    assert.equal(native.changes.size, 0);
  });
  await withWx({ getLocation({ success }: any) { success({ latitude: 0, longitude: 0 }); } }, async () => {
    assert.equal((await location.getCurrentPositionAsync({ timeInterval: 0, distanceInterval: 0, mayShowUserSettingsDialog: false })).coords.latitude, 0);
  });
});

test('expo-location queries actual foreground permission states without caching', async () => {
  const location = await import('../src/shims/expo-location.js');
  const requests: any[] = [];
  await withWx({ getSetting(options: any) { requests.push(options); } }, async () => {
    for (const [value, status, granted, canAskAgain] of [
      [undefined, 'undetermined', false, true], [true, 'granted', true, true], [false, 'denied', false, false],
    ] as const) {
      const pending = location.getForegroundPermissionsAsync();
      requests.at(-1).success({ authSetting: { 'scope.userLocation': value, 'scope.camera': true } });
      assert.deepEqual(await pending, { status, granted, canAskAgain, expires: 'never' });
    }
    const missingScope = location.getForegroundPermissionsAsync();
    requests.at(-1).success({ authSetting: {} });
    assert.equal((await missingScope).status, 'undetermined');
    assert.equal(requests.length, 4);
  });
});

test('expo-location does not authorize already granted or refused foreground permission', async () => {
  const location = await import('../src/shims/expo-location.js');
  for (const granted of [true, false]) {
    let queries = 0;
    let authorizations = 0;
    await withWx({
      getSetting({ success }: any) { queries++; queueMicrotask(() => success({ authSetting: { 'scope.userLocation': granted } })); },
      authorize() { authorizations++; },
    }, async () => {
      assert.deepEqual(await location.requestForegroundPermissionsAsync(), { status: granted ? 'granted' : 'denied', granted, canAskAgain: granted, expires: 'never' });
      assert.equal(queries, 1);
      assert.equal(authorizations, 0);
    });
  }
});

test('expo-location authorizes only undetermined permission and verifies native success', async () => {
  const location = await import('../src/shims/expo-location.js');
  const queries: any[] = [];
  const authorizations: any[] = [];
  await withWx({ getSetting(options: any) { queries.push(options); }, authorize(options: any) { authorizations.push(options); } }, async () => {
    let settled = false;
    const pending = location.requestForegroundPermissionsAsync().then((permission) => { settled = true; return permission; });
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
  });
});

test('expo-location rejects authorize success that leaves permission undetermined or denied', async () => {
  const location = await import('../src/shims/expo-location.js');
  for (const authSetting of [{}, { 'scope.userLocation': false }]) {
    let queries = 0;
    let authorizations = 0;
    await withWx({
      getSetting({ success }: any) { queueMicrotask(() => success({ authSetting: ++queries === 1 ? {} : authSetting })); },
      authorize({ success }: any) { authorizations++; queueMicrotask(() => success()); },
    }, async () => {
      await assert.rejects(location.requestForegroundPermissionsAsync(), /succeeded without granting/);
      assert.equal(queries, 2);
      assert.equal(authorizations, 1);
    });
  }
});

test('expo-location preserves query, authorization and verification failures rather than fabricating denial', async () => {
  const location = await import('../src/shims/expo-location.js');
  for (const stage of ['query', 'initial', 'authorize', 'verify']) {
    for (const sync of [false, true]) {
      const failure = sync ? new Error(`${stage}: native configuration threw`) : { errMsg: `${stage}: privacy agreement missing`, errCode: 200 };
      const calls: string[] = [];
      let queries = 0;
      const failNative = (options: any) => {
        if (sync) throw failure;
        queueMicrotask(() => options.fail(failure));
      };
      await withWx({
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
      }, async () => {
        await assert.rejects(stage === 'query' ? location.getForegroundPermissionsAsync() : location.requestForegroundPermissionsAsync(), (error) => error === failure);
        assert.deepEqual(calls, stage === 'verify' ? ['getSetting', 'authorize', 'getSetting'] : stage === 'authorize' ? ['getSetting', 'authorize'] : ['getSetting']);
      });
    }
  }
});

test('expo-location rejects missing or malformed authorization settings, not just missing scope', async () => {
  const location = await import('../src/shims/expo-location.js');
  for (const result of [undefined, null, {}, { authSetting: null }, { authSetting: [] }, { authSetting: 'yes' }, ...['true', 1, null].map((value) => ({ authSetting: { 'scope.userLocation': value } }))]) {
    let authorizations = 0;
    await withWx({
      getSetting({ success }: any) { queueMicrotask(() => success(result)); },
      authorize() { authorizations++; },
    }, async () => {
      await assert.rejects(location.getForegroundPermissionsAsync(), /invalid authorization settings/);
      await assert.rejects(location.requestForegroundPermissionsAsync(), /invalid authorization settings/);
      assert.equal(authorizations, 0);
    });
  }
});

test('expo-location fails closed without wx or each required native capability', async () => {
  const location = await import('../src/shims/expo-location.js');
  const operations = [
    () => location.getCurrentPositionAsync(), () => location.getForegroundPermissionsAsync(),
    () => location.requestForegroundPermissionsAsync(), () => location.hasServicesEnabledAsync(),
    () => location.watchPositionAsync({}, () => {}),
  ];
  for (const api of [undefined, {}, { getLocation: true, getSetting: true, authorize: true, getSystemSetting: true }]) {
    await withWx(api, async () => {
      for (const operation of operations) await assert.rejects(operation(), { code: 'ERR_LOCATION_UNAVAILABLE' });
    });
  }
  for (const method of ['getLocation', 'startLocationUpdate', 'stopLocationUpdate', 'onLocationChange', 'offLocationChange', 'onLocationChangeError', 'offLocationChangeError']) {
    const native = fakeLocationWx({ [method]: undefined });
    await withWx(native.api, async () => {
      await assert.rejects(location.watchPositionAsync({}, () => {}), { code: 'ERR_LOCATION_UNAVAILABLE', message: new RegExp(`wx\\.${method}`) });
      assert.equal(native.starts.length, 0);
      assert.equal(native.changes.size, 0);
      assert.equal(native.errors.size, 0);
    });
  }
  await withWx({ getSetting() { assert.fail('missing authorize must fail before querying'); } }, async () => {
    await assert.rejects(location.requestForegroundPermissionsAsync(), { code: 'ERR_LOCATION_UNAVAILABLE', message: /wx\.authorize/ });
  });
});

test('expo-location Web guard denies native operations even with injected wx', async (t) => {
  const location = await import('../src/shims/expo-location.js');
  const previousWeb = globalThis.__RN_WEAPP_WEB__;
  t.after(() => {
    if (previousWeb === undefined) delete (globalThis as any).__RN_WEAPP_WEB__;
    else globalThis.__RN_WEAPP_WEB__ = previousWeb;
  });
  globalThis.__RN_WEAPP_WEB__ = true;
  let accesses = 0;
  const native = fakeLocationWx({
    getLocation() { accesses++; }, getSetting() { accesses++; }, authorize() { accesses++; }, getSystemSetting() { accesses++; },
  });
  await withWx(native.api, async () => {
    for (const operation of [
      () => location.getCurrentPositionAsync(), () => location.getForegroundPermissionsAsync(), () => location.requestForegroundPermissionsAsync(),
      () => location.hasServicesEnabledAsync(), () => location.watchPositionAsync({}, () => {}),
    ]) await assert.rejects(operation(), { code: 'ERR_LOCATION_UNAVAILABLE', message: /Web preview/ });
    assert.equal(await location.isBackgroundLocationAvailableAsync(), false);
    assert.equal(accesses, 0);
    assert.equal(native.starts.length, 0);
    assert.equal(native.changes.size, 0);
  });
});

test('expo-location services availability uses only actual boolean system state', async () => {
  const location = await import('../src/shims/expo-location.js');
  let enabled = true;
  let queries = 0;
  await withWx({ getSystemSetting() { queries++; return { locationEnabled: enabled }; } }, async () => {
    assert.equal(await location.hasServicesEnabledAsync(), true);
    enabled = false;
    assert.equal(await location.hasServicesEnabledAsync(), false);
    assert.equal(queries, 2);
  });
  for (const result of [undefined, null, {}, { locationEnabled: 'true' }, { locationEnabled: 1 }, { locationEnabled: null }]) {
    await withWx({ getSystemSetting() { return result; } }, async () => {
      await assert.rejects(location.hasServicesEnabledAsync(), { code: 'ERR_LOCATION_UNAVAILABLE' });
    });
  }
  const failure = new Error('system settings failed');
  await withWx({ getSystemSetting() { throw failure; } }, async () => {
    await assert.rejects(location.hasServicesEnabledAsync(), (error) => error === failure);
  });
});

test('expo-location exposes unsupported APIs as coded failures and background availability as false', async () => {
  const location = await import('../src/shims/expo-location.js');
  let callbacks = 0;
  for (const api of [undefined, fakeLocationWx().api]) {
    await withWx(api, async () => {
      for (const operation of [
        () => location.getLastKnownPositionAsync(), () => location.getBackgroundPermissionsAsync(), () => location.requestBackgroundPermissionsAsync(),
        () => location.startLocationUpdatesAsync('task'), () => location.stopLocationUpdatesAsync('task'), () => location.hasStartedLocationUpdatesAsync('task'),
        () => location.geocodeAsync('address'), () => location.reverseGeocodeAsync({ latitude: 0, longitude: 0 }), () => location.getHeadingAsync(),
        () => location.watchHeadingAsync(() => { callbacks++; }), () => location.getProviderStatusAsync(), () => location.enableNetworkProviderAsync(),
        () => location.startGeofencingAsync('task', []), () => location.stopGeofencingAsync('task'), () => location.hasStartedGeofencingAsync('task'),
      ]) await assert.rejects(operation(), { code: 'ERR_LOCATION_UNAVAILABLE' });
      assert.throws(() => location.useBackgroundPermissions(), { code: 'ERR_LOCATION_UNAVAILABLE' });
      assert.equal(await location.isBackgroundLocationAvailableAsync(), false);
    });
  }
  assert.equal(callbacks, 0);
  assert.equal(location.default.watchPositionAsync, location.watchPositionAsync);
  assert.equal(location.default.useForegroundPermissions, location.useForegroundPermissions);
});

test('expo-location watchers share WGS84 reads, coalesce inflight triggers and use highest accuracy', async () => {
  const location = await import('../src/shims/expo-location.js');
  const native = fakeLocationWx();
  const lowResults: any[] = [];
  const highResults: any[] = [];
  await withWx(native.api, async () => {
    const pending = [location.watchPositionAsync({ accuracy: 2 }, (result) => lowResults.push(result)), location.watchPositionAsync({ accuracy: 6 }, (result) => highResults.push(result))];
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
    assert.deepEqual([lowResults[0].coords.latitude, lowResults[0].coords.longitude], [30, 120], 'continuous GCJ02 coordinates never escape');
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
  const location = await import('../src/shims/expo-location.js');
  const native = fakeLocationWx();
  const foreignChanges: any[] = [];
  const foreignErrors: any[] = [];
  const foreignChange = (event: any) => { foreignChanges.push(event); };
  const foreignError = (error: any) => { foreignErrors.push(error); };
  native.api.onLocationChange(foreignChange);
  native.api.onLocationChangeError(foreignError);
  const firstResults: any[] = [];
  const secondResults: any[] = [];
  const firstErrors: string[] = [];
  const secondErrors: string[] = [];
  await withWx(native.api, async () => {
    const pending = [
      location.watchPositionAsync({}, (result) => firstResults.push(result), (error) => firstErrors.push(error)),
      location.watchPositionAsync({}, (result) => secondResults.push(result), (error) => secondErrors.push(error)),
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
  const location = await import('../src/shims/expo-location.js');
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
    const nextPending = location.watchPositionAsync({ accuracy: 4 }, () => {}).then((watcher) => { restarted = true; return watcher; });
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
  const location = await import('../src/shims/expo-location.js');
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
  const location = await import('../src/shims/expo-location.js');
  const failure = new Error('native start configuration threw');
  let broken = true;
  const native = fakeLocationWx({ startLocationUpdate({ success }: any) { if (broken) throw failure; queueMicrotask(() => success()); } });
  await withWx(native.api, async () => {
    await assert.rejects(location.watchPositionAsync({}, () => {}), (error) => error === failure);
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
  const location = await import('../src/shims/expo-location.js');
  for (const sync of [false, true]) {
    const failure = sync ? new Error('native stop threw') : { errMsg: 'stopLocationUpdate:fail busy' };
    let broken = true;
    const stopRequests: any[] = [];
    const native = fakeLocationWx({ stopLocationUpdate(options: any) {
      stopRequests.push(options);
      if (broken && sync) throw failure;
      if (broken) queueMicrotask(() => options.fail(failure));
      else queueMicrotask(() => options.success());
    } });
    const reports: string[] = [];
    await withWx(native.api, async () => {
      const pending = location.watchPositionAsync({}, () => assert.fail('removed watcher received a fix'), (error) => reports.push(error));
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
  const location = await import('../src/shims/expo-location.js');
  const native = fakeLocationWx();
  const reports: string[] = [];
  const results: any[] = [];
  await withWx(native.api, async () => {
    const pending = location.watchPositionAsync({}, (result) => results.push(result), (error) => reports.push(error));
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
    native.api.getLocation = () => { throw thrown; };
    native.emit();
    await flushLocationWork();
    native.api.getLocation = getLocation;
    assert.deepEqual(reports.slice(0, 5), ['native permission denied', 'native configuration error', 'native string error', '42', 'WGS84 read failed']);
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
  const location = await import('../src/shims/expo-location.js');
  for (const fail of [false, true]) {
    const native = fakeLocationWx();
    const oldResults: any[] = [];
    const newResults: any[] = [];
    const reports: string[] = [];
    await withWx(native.api, async () => {
      const pending = location.watchPositionAsync({}, (result) => oldResults.push(result), (error) => reports.push(error));
      await flushLocationWork();
      native.starts[0].success();
      const old = await pending;
      native.emit();
      old.remove();
      await flushLocationWork();
      native.stops[0].success();
      await flushLocationWork();
      const nextPending = location.watchPositionAsync({}, (result) => newResults.push(result), (error) => reports.push(error));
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
  const location = await import('../src/shims/expo-location.js');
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
  const location = await import('../src/shims/expo-location.js');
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
  await withWx({
    getSetting({ success }: any) { queries++; queueMicrotask(() => success({ authSetting: granted === undefined ? {} : { 'scope.userLocation': granted } })); },
    authorize({ success }: any) { authorizations++; granted = true; queueMicrotask(() => success()); },
  }, async () => {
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
  });
});

test('expo-location foreground hook honors disabled queries and request-on-mount options', async () => {
  const location = await import('../src/shims/expo-location.js');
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
    await withWx({
      getSetting({ success }: any) { queries++; queueMicrotask(() => success({ authSetting: granted ? { 'scope.userLocation': true } : {} })); },
      authorize({ success }: any) { authorizations++; granted = true; queueMicrotask(() => success()); },
    }, async () => {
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
    });
  }
});

test('expo-location automatic permission failure reaches the error boundary without invented permission', async (t) => {
  const location = await import('../src/shims/expo-location.js');
  const failure = new Error('getSetting:fail privacy declaration missing');
  const logs: unknown[] = [];
  const caught: unknown[] = [];
  const permissions: unknown[] = [];
  const writes: any[] = [];
  t.mock.method(console, 'error', (error: unknown) => logs.push(error));
  class Boundary extends Component<any, { error: Error | null }> {
    state = { error: null as Error | null };
    static getDerivedStateFromError(error: Error) { return { error }; }
    componentDidCatch(error: Error) { caught.push(error); }
    render() { return this.state.error ? createElement('text', null, 'permission unavailable') : this.props.children; }
  }
  function Probe() { permissions.push(location.useForegroundPermissions()[0]); return null; }
  await withWx({ getSetting({ fail }: any) { queueMicrotask(() => fail(failure)); } }, async () => {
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
  });
});

test('expo-location foreground hook ignores a pending query after unmount', async () => {
  const location = await import('../src/shims/expo-location.js');
  const requests: any[] = [];
  let renders = 0;
  function Probe() { renders++; location.useForegroundPermissions(); return null; }
  await withWx({ getSetting(options: any) { requests.push(options); } }, async () => {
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
  });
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
