import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  Alert,
  Appearance,
  AppState,
  Dimensions,
  Keyboard,
  PixelRatio,
  ToastAndroid,
  Vibration,
} from '../packages/components/src/apis/apis.js';

function replaceWx(t?, api?): any {
  const previous = globalThis.wx;
  globalThis.wx = api;
  t.after(() => {
    if (previous === undefined) delete globalThis.wx;
    else globalThis.wx = previous;
  });
}

test('Dimensions and PixelRatio read wx window info and remove resize listeners', (t) => {
  const listeners = new Set<any>();
  replaceWx(t, {
    getWindowInfo: () => ({ windowWidth: 390, windowHeight: 844, screenWidth: 400, screenHeight: 860, pixelRatio: 3 }),
    onWindowResize: (handler) => listeners.add(handler),
    offWindowResize: (handler) => listeners.delete(handler),
  });
  assert.deepEqual(Dimensions.get('window'), { width: 390, height: 844, scale: 3, fontScale: 1 });
  assert.deepEqual(Dimensions.get('screen'), { width: 400, height: 860, scale: 3, fontScale: 1 });
  assert.equal(PixelRatio.get(), 3);
  assert.equal(PixelRatio.getPixelSizeForLayoutSize(2), 6);
  assert.equal(PixelRatio.roundToNearestPixel(2.4), 7 / 3);
  let changed;
  const subscription = Dimensions.addEventListener('change', (value) => {
    changed = value;
  });
  assert.equal(listeners.size, 1);
  [...listeners][0]();
  assert.equal(changed.window.width, 390);
  subscription.remove();
  assert.equal(listeners.size, 0);
});

test('Alert maps one two and many buttons to wx modal and action sheet', (t) => {
  const calls: any[] = [];
  replaceWx(t, {
    showModal: (config) => calls.push(['modal', config]),
    showActionSheet: (config) => calls.push(['sheet', config]),
  });
  let one = 0;
  Alert.alert('Title', 'Message', [{ text: 'Sure', onPress: () => one++ }]);
  assert.equal(calls[0][1].showCancel, false);
  calls[0][1].success({ confirm: true });
  assert.equal(one, 1);

  let picked = '';
  Alert.alert('Title', 'Message', [
    {
      text: 'No',
      style: 'cancel',
      onPress: () => {
        picked = 'cancel';
      },
    },
    {
      text: 'Yes',
      onPress: () => {
        picked = 'confirm';
      },
    },
  ]);
  assert.equal(calls[1][1].cancelText, 'No');
  assert.equal(calls[1][1].confirmText, 'Yes');
  calls[1][1].success({ cancel: true });
  assert.equal(picked, 'cancel');

  let choice = '';
  let dismissed = 0;
  Alert.alert(
    'Title',
    'Message',
    ['A', 'B', 'C', 'D', 'E', 'F', 'G'].map((text) => ({
      text,
      onPress: () => {
        choice = text;
      },
    })),
    { onDismiss: () => dismissed++ },
  );
  assert.equal(calls[2][0], 'sheet');
  assert.equal(calls[2][1].alertText, 'Title\nMessage');
  assert.deepEqual(calls[2][1].itemList, ['A', 'B', 'C', 'D', 'E', 'F']);
  calls[2][1].success({ tapIndex: 1 });
  assert.equal(choice, 'B');
  calls[2][1].fail();
  assert.equal(dismissed, 1);
});

test('Keyboard Appearance Vibration ToastAndroid and AppState use wx listeners', (t) => {
  const handlers = { keyboard: new Set<any>(), theme: new Set<any>(), show: new Set<any>(), hide: new Set<any>() };
  const calls: any[] = [];
  replaceWx(t, {
    hideKeyboard: () => calls.push(['hideKeyboard']),
    onKeyboardHeightChange: (handler) => handlers.keyboard.add(handler),
    offKeyboardHeightChange: (handler) => handlers.keyboard.delete(handler),
    getAppBaseInfo: () => ({ theme: 'dark' }),
    onThemeChange: (handler) => handlers.theme.add(handler),
    offThemeChange: (handler) => handlers.theme.delete(handler),
    vibrateShort: (config) => calls.push(['short', config]),
    vibrateLong: () => calls.push(['long']),
    showToast: (config) => calls.push(['toast', config]),
    onAppShow: (handler) => handlers.show.add(handler),
    offAppShow: (handler) => handlers.show.delete(handler),
    onAppHide: (handler) => handlers.hide.add(handler),
    offAppHide: (handler) => handlers.hide.delete(handler),
  });
  Keyboard.dismiss();
  assert.deepEqual(calls[0], ['hideKeyboard']);
  let keyboardEvent;
  const keyboard = Keyboard.addListener('keyboardDidShow', (event) => {
    keyboardEvent = event;
  });
  [...handlers.keyboard][0]({ height: 216 });
  assert.equal(keyboardEvent.endCoordinates.height, 216);
  keyboard.remove();
  assert.equal(handlers.keyboard.size, 0);

  assert.equal(Appearance.getColorScheme(), 'dark');
  let scheme;
  const appearance = Appearance.addChangeListener(({ colorScheme }) => {
    scheme = colorScheme;
  });
  [...handlers.theme][0]({ theme: 'light' });
  assert.equal(scheme, 'light');
  appearance.remove();
  assert.equal(handlers.theme.size, 0);

  Vibration.vibrate();
  Vibration.vibrate(400);
  ToastAndroid.show('Saved', ToastAndroid.LONG);
  assert.deepEqual(calls[1], ['short', { type: 'medium' }]);
  assert.deepEqual(calls[2], ['long']);
  assert.deepEqual(calls[3], ['toast', { title: 'Saved', icon: 'none', duration: 3500 }]);

  const states: any[] = [];
  const appState = AppState.addEventListener('change', (state) => states.push([state, AppState.currentState]));
  const [hide] = handlers.hide;
  hide();
  [...handlers.show][0]();
  assert.deepEqual(states, [
    ['background', 'background'],
    ['active', 'active'],
  ]);
  appState.remove();
  appState.remove();
  hide();
  assert.equal(AppState.currentState, 'active');
  assert.equal(states.length, 2);
  assert.equal(handlers.show.size + handlers.hide.size, 0);
});

test('apis degrade safely without wx', (t) => {
  replaceWx(t, undefined);
  assert.equal(Dimensions.get('window').width, 375);
  assert.equal(Dimensions.get('window').scale, 2);
  assert.equal(Appearance.getColorScheme(), 'light');
  assert.doesNotThrow(() => {
    Keyboard.dismiss();
    Vibration.vibrate();
    ToastAndroid.show('x');
    Alert.alert('x');
  });
  assert.equal(typeof Keyboard.addListener('keyboardDidShow', () => {}).remove, 'function');
  assert.equal(AppState.currentState, 'active');
});
