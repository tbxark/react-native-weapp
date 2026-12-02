import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toMiniStyle } from '../src/styles.js';

const calls = [];
globalThis.wx = {
  getAppBaseInfo: () => ({ SDKVersion: '3.8.12' }),
  getLaunchOptionsSync: () => ({ path: 'pages/home/index' }),
  setClipboardData(options) { calls.push(['clipboard', options.data]); },
  showToast(options) { calls.push(['toast', options.title]); },
  getImageInfo({ success }) { success({ width: 20, height: 10 }); },
  showActionSheet({ itemList, success }) { calls.push(['sheet', itemList]); success({ tapIndex: 1 }); },
  openSetting({ success }) { success({}); },
  navigateBack() { calls.push(['back']); },
};
const rn = await import('../src/index.js?rn-extra-test');

test('Platform select order and metadata match the WeChat surface', () => {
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
  const expoLinking = await import('../src/shims/expo-linking.js');
  await assert.rejects(expoLinking.openURL('https://example.test/?token=dummy'), /Linking\.openURL is not supported/);
  assert.equal(calls.length, before);
  assert.equal(await rn.Linking.canOpenURL('anything'), false);
  assert.equal(await rn.Linking.getInitialURL(), '/pages/home/index');
  assert.equal(typeof rn.Linking.addEventListener('url', () => {}).remove, 'function');
  await rn.Linking.openSettings();
  assert.equal((await rn.Share.share({ title: 'T', message: 'M', url: 'U' })).action, 'sharedAction');
  assert.deepEqual(calls.at(-2), ['clipboard', 'T\nM U']);
});

test('Image statics resolve assets and use wx image information', async () => {
  assert.deepEqual(rn.Image.resolveAssetSource('https://x'), { uri: 'https://x', width: undefined, height: undefined, scale: 1 });
  assert.deepEqual(rn.Image.resolveAssetSource({ uri: 'u', width: 3, height: 4 }), { uri: 'u', width: 3, height: 4, scale: 1 });
  await new Promise((resolve) => rn.Image.getSize('u', (width, height) => {
    assert.equal(width, 20);
    assert.equal(height, 10);
    resolve();
  }));
  assert.equal(await rn.Image.prefetch('u'), true);
  assert.deepEqual(await rn.Image.queryCache(), {});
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
  await rn.InteractionManager.runAfterInteractions(() => { ran = true; });
  assert.equal(ran, true);
  assert.equal(rn.InteractionManager.createInteractionHandle(), 1);
  assert.equal(rn.LayoutAnimation.create(1, 'linear').duration, 1);
  assert.equal(rn.LayoutAnimation.Presets.spring.type, 'spring');
  assert.equal(await rn.PermissionsAndroid.request('x'), 'granted');
  assert.equal(await rn.PermissionsAndroid.check('x'), true);
  assert.deepEqual(await rn.PermissionsAndroid.requestMultiple(['x']), {});
  let tapped = -1;
  rn.ActionSheetIOS.showActionSheetWithOptions({ options: ['a', 'b'] }, (index) => { tapped = index; });
  assert.equal(tapped, 1);
  const emitter = new rn.NativeEventEmitter();
  let seen = 0;
  const sub = emitter.addListener('event', (value) => { seen += value; });
  emitter.emit('event', 2);
  sub.remove();
  emitter.emit('event', 2);
  assert.equal(seen, 2);
  assert.equal(rn.TurboModuleRegistry.get('x'), null);
  assert.throws(() => rn.TurboModuleRegistry.getEnforcing('x'), /not available/);
  assert.equal(rn.Settings.get('x'), null);
  assert.equal(rn.unstable_batchedUpdates((x) => x + 1, 1), 2);
  assert.equal(typeof rn.StyleSheet.setStyleAttributePreprocessor, 'function');
});
