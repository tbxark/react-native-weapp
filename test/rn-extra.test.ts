import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toMiniStyle } from '../packages/components/src/components/styles.js';

const calls: any[] = [];
globalThis.wx = {
  getAppBaseInfo: () => ({ SDKVersion: '3.8.12' }),
  getLaunchOptionsSync: () => ({ path: 'pages/home/index' }),
  setClipboardData(options) {
    calls.push(['clipboard', options.data]);
  },
  showToast(options) {
    calls.push(['toast', options.title]);
  },
  getImageInfo({ success }) {
    success({ width: 20, height: 10 });
  },
  showActionSheet({ itemList, success }) {
    calls.push(['sheet', itemList]);
    success({ tapIndex: 1 });
  },
  openSetting({ success }) {
    success({});
  },
  navigateBack() {
    calls.push(['back']);
  },
};
// @ts-expect-error query-suffixed specifier is a Node cache-busting trick that TS cannot resolve
const rn: any = await import('../src/index.js?rn-extra-test');

test('Platform select order and metadata match the WeChat surface', async () => {
  const apis = await import('../packages/components/src/apis/apis.js');
  const internals = await import('../packages/components/src/apis/rn-internals.js');
  assert.equal(rn.Platform, apis.Platform);
  assert.equal(internals.Platform, apis.Platform);
  assert.equal(rn.Platform.OS, 'weapp');
  assert.equal(rn.Platform.select({ weapp: 1, native: 2, default: 3 }), 1);
  assert.equal(rn.Platform.select({ native: 2, default: 3 }), 2);
  assert.equal(rn.Platform.select({ ios: 0, default: 3 }), 3);
  assert.equal(rn.Platform.Version, '3.8.12');
  assert.equal(rn.Platform.constants.reactNativeVersion.minor, 88);
});

test('Linking rejects unsupported opens without copying and Share uses the clipboard', async () => {
  const before = calls.length;
  await assert.rejects(rn.Linking.openURL('https://example.test/?token=dummy'), /Linking\.openURL is not supported/);
  const expoLinking: any = await import('../packages/shims/src/shims/expo-linking.js');
  await assert.rejects(expoLinking.openURL('https://example.test/?token=dummy'), /Linking\.openURL is not supported/);
  assert.equal(calls.length, before);
  assert.equal(await rn.Linking.canOpenURL('anything'), false);
  assert.equal(await rn.Linking.getInitialURL(), '/pages/home/index');
  assert.equal(typeof rn.Linking.addEventListener('url', () => {}).remove, 'function');
  await rn.Linking.openSettings();
  assert.equal((await rn.Share.share({ title: 'T', message: 'M', url: 'U' })).action, 'sharedAction');
  assert.deepEqual(calls.at(-2), ['clipboard', 'T\nM U']);
});

test('RN and Expo Linking report foreground entry paths and remove subscriptions', async (t) => {
  const listeners = new Set<any>();
  const previous = globalThis.wx;
  const api = {
    ...previous,
    onAppShow: (listener) => listeners.add(listener),
    offAppShow: (listener) => listeners.delete(listener),
  };
  globalThis.wx = api;
  t.after(() => {
    globalThis.wx = previous;
  });
  const expo: any = await import('../packages/shims/src/shims/expo-linking.js');
  assert.equal(expo.getLinkingURL(), 'weapp:///pages/home/index');
  const nativeURLs: any[] = [];
  const expoURLs: any[] = [];
  const native = rn.Linking.addEventListener('url', ({ url }) => nativeURLs.push(url));
  const compat = expo.addEventListener('url', ({ url }) => expoURLs.push(url));
  const show = (options) => {
    for (const listener of listeners) listener(options);
  };
  show({});
  show({ path: 'pages/detail/index', query: { id: 'a%26b' } });
  assert.deepEqual(nativeURLs, ['/pages/detail/index?id=a%26b']);
  assert.deepEqual(expoURLs, ['weapp:///pages/detail/index?id=a%26b']);
  native.remove();
  native.remove();
  assert.equal(listeners.size, 1);
  compat.remove();
  show({ path: 'pages/home/index' });
  assert.equal(listeners.size, 0);
  assert.equal(nativeURLs.length, 1);
  assert.equal(expoURLs.length, 1);
  assert.equal(await expo.getInitialURL(), 'weapp:///pages/home/index');
});

test('Image statics resolve assets and use wx image information', async () => {
  assert.deepEqual(rn.Image.resolveAssetSource('https://x'), {
    uri: 'https://x',
    width: undefined,
    height: undefined,
    scale: 1,
  });
  assert.deepEqual(rn.Image.resolveAssetSource({ uri: 'u', width: 3, height: 4 }), {
    uri: 'u',
    width: 3,
    height: 4,
    scale: 1,
  });
  await new Promise<void>((resolve) =>
    rn.Image.getSize('u', (width, height) => {
      assert.equal(width, 20);
      assert.equal(height, 10);
      resolve();
    }),
  );
  assert.equal(await rn.Image.prefetch('u'), true);
  assert.deepEqual(await rn.Image.queryCache(), {});
});

test('Image size methods return dimension-only promises without a success callback', async () => {
  const previous = wx.getImageInfo;
  const requests: any[] = [];
  wx.getImageInfo = (options) => {
    requests.push(options);
    options.success({ width: 20, height: 10, path: 'local', errMsg: 'ok', orientation: 'up' });
  };
  try {
    assert.deepEqual(await rn.Image.getSize('u'), { width: 20, height: 10 });
    assert.deepEqual(await rn.Image.getSize('u', null), { width: 20, height: 10 });
    assert.deepEqual(await rn.Image.getSizeWithHeaders('u', { Authorization: 'secret' }), { width: 20, height: 10 });
    assert.equal(requests.length, 3);
    for (const request of requests) {
      assert.equal(request.src, 'u');
      assert.deepEqual(Object.keys(request).sort(), ['fail', 'src', 'success']);
    }
    let callback;
    const returned = rn.Image.getSizeWithHeaders('v', { Authorization: 'secret' }, (width, height) => {
      callback = [width, height];
    });
    assert.equal(returned, undefined);
    await Promise.resolve();
    await Promise.resolve();
    assert.deepEqual(callback, [20, 10]);
    assert.equal(requests.at(-1).src, 'v');
    assert.deepEqual(Object.keys(requests.at(-1)).sort(), ['fail', 'src', 'success']);
  } finally {
    wx.getImageInfo = previous;
  }
});

test('Image size methods preserve callback failures and reject promise failures', async () => {
  const previous = wx.getImageInfo;
  const error = { errMsg: 'getImageInfo:fail missing' };
  wx.getImageInfo = ({ fail }) => fail(error);
  try {
    await assert.rejects(rn.Image.getSize('missing'), (value) => value === error);
    await assert.rejects(rn.Image.getSizeWithHeaders('missing', {}), (value) => value === error);
    let failureCalled = false;
    await assert.rejects(
      rn.Image.getSize('missing', undefined, () => {
        failureCalled = true;
      }),
      (value) => value === error,
    );
    assert.equal(failureCalled, false, 'failure is only a callback when a success callback is supplied');
    await new Promise<void>((resolve) => {
      const returned = rn.Image.getSize(
        'missing',
        () => assert.fail('unexpected success'),
        (value) => {
          assert.equal(value, error);
          resolve();
        },
      );
      assert.equal(returned, undefined);
    });
    await new Promise<void>((resolve) => {
      const returned = rn.Image.getSizeWithHeaders(
        'missing',
        {},
        () => assert.fail('unexpected success'),
        (value) => {
          assert.equal(value, error);
          resolve();
        },
      );
      assert.equal(returned, undefined);
    });
    rn.Image.getSize('missing', () => assert.fail('unexpected success'));
    await Promise.resolve();
    await Promise.resolve();
    delete wx.getImageInfo;
    await assert.rejects(rn.Image.getSize('missing'), /unavailable/);
    await new Promise<void>((resolve) =>
      rn.Image.getSize(
        'missing',
        () => assert.fail('unexpected success'),
        (value) => {
          assert.match(value.message, /unavailable/);
          resolve();
        },
      ),
    );
  } finally {
    wx.getImageInfo = previous;
  }
});

test('Image size rejects when wx is unavailable', async () => {
  const previous = globalThis.wx;
  delete globalThis.wx;
  try {
    await assert.rejects(rn.Image.getSize('missing'), /unavailable/);
    await assert.rejects(rn.Image.getSizeWithHeaders('missing', {}), /unavailable/);
  } finally {
    globalThis.wx = previous;
  }
});

test('Image size handles asynchronous wx results and callback exceptions', async () => {
  const previous = wx.getImageInfo;
  const error = new Error('callback failed');
  wx.getImageInfo = ({ success }) => queueMicrotask(() => success({ width: 0, height: 1 }));
  try {
    assert.deepEqual(await rn.Image.getSize('async'), { width: 0, height: 1 });
    await new Promise<void>((resolve) =>
      rn.Image.getSize(
        'async',
        () => {
          throw error;
        },
        (value) => {
          assert.equal(value, error);
          resolve();
        },
      ),
    );
  } finally {
    wx.getImageInfo = previous;
  }
});

test('processColor parses supported colors and PlatformColor styles are dropped', () => {
  assert.equal(rn.processColor('#fff'), 4294967295);
  assert.equal(rn.processColor('#ff000080'), 2164195328);
  assert.equal(rn.processColor('rgb(255,0,0)'), 4294901760);
  assert.equal(rn.processColor('rgba(0,0,255,0.5)'), 2147483903);
  assert.equal(rn.processColor('transparent'), 0);
  assert.equal(rn.processColor('not-a-color'), undefined);
  const semantic = rn.PlatformColor('labelColor', '#123456');
  assert.deepEqual(semantic, { semantic: ['labelColor', '#123456'] });
  assert.equal(toMiniStyle({ color: semantic, backgroundColor: 'red' }), 'background-color:red');
});

test('RN compatibility objects expose the documented no-op shapes', async () => {
  rn.AppRegistry.registerComponent('App', () => () => null);
  assert.deepEqual(rn.AppRegistry.getAppKeys(), ['App']);
  assert.equal(rn.findNodeHandle({}), null);
  assert.equal(rn.I18nManager.isRTL, false);
  assert.equal(await rn.AccessibilityInfo.isScreenReaderEnabled(), false);
  rn.BackHandler.exitApp();
  assert.deepEqual(calls.at(-1), ['back']);
  let ran = false;
  await rn.InteractionManager.runAfterInteractions(() => {
    ran = true;
  });
  assert.equal(ran, true);
  assert.equal(rn.InteractionManager.createInteractionHandle(), 1);
  assert.equal(rn.LayoutAnimation.create(1, 'linear').duration, 1);
  assert.equal(rn.LayoutAnimation.Presets.spring.type, 'spring');
  assert.equal(await rn.PermissionsAndroid.request('x'), 'granted');
  assert.equal(await rn.PermissionsAndroid.check('x'), true);
  assert.deepEqual(await rn.PermissionsAndroid.requestMultiple(['x']), {});
  let tapped = -1;
  rn.ActionSheetIOS.showActionSheetWithOptions({ options: ['a', 'b'] }, (index) => {
    tapped = index;
  });
  assert.equal(tapped, 1);
  const emitter = new rn.NativeEventEmitter();
  let seen = 0;
  const sub = emitter.addListener('event', (value) => {
    seen += value;
  });
  emitter.emit('event', 2);
  sub.remove();
  emitter.emit('event', 2);
  assert.equal(seen, 2);
  assert.equal(rn.TurboModuleRegistry.get('x'), null);
  assert.throws(() => rn.TurboModuleRegistry.getEnforcing('x'), /not available/);
  assert.equal(rn.Settings.get('x'), null);
  assert.equal(
    rn.unstable_batchedUpdates((x) => x + 1, 1),
    2,
  );
  assert.equal(typeof rn.StyleSheet.setStyleAttributePreprocessor, 'function');
});
