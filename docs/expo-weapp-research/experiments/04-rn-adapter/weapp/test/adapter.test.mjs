import assert from 'node:assert/strict';
import test from 'node:test';
import { Platform } from '../src/platform.ts';
import { StyleSheet, toMiniStyle } from '../src/styles.ts';
import { readNativeWindow } from '../../expo/src/native-window.weapp.ts';
import { readNativeWindow as readDefaultWindow } from '../../expo/src/native-window.ts';

test('flattens nested conditional styles without modifying the source', () => {
  const first = { padding: 12, flex: 1 };
  const last = { padding: 16, marginHorizontal: 4, marginLeft: 7, opacity: 0.5, width: '50%' };
  const style = [first, false, [null, last]];
  assert.deepEqual(toMiniStyle(style, { display: 'flex', flexDirection: 'column' }), {
    display: 'flex', flexDirection: 'column', padding: '16px',
    flex: 1, marginRight: '4px', marginLeft: '7px', opacity: 0.5, width: '50%',
  });
  assert.deepEqual(first, { padding: 12, flex: 1 });
  assert.equal(StyleSheet.flatten(null), undefined);
});

test('RN single-edge borders leave the unspecified edges at zero width', () => {
  assert.deepEqual(Object.entries(toMiniStyle({ borderBottomWidth: 1, borderBottomColor: '#ddd', borderStyle: 'solid' })), [
    ['borderStyle', 'solid'], ['borderWidth', '0px'], ['borderBottomWidth', '1px'], ['borderBottomColor', '#ddd'],
  ]);
  assert.deepEqual(toMiniStyle({ borderWidth: 1, borderTopWidth: 0 }), {
    borderStyle: 'solid', borderWidth: '1px', borderTopWidth: '0px',
  });
});

test('selects the WeChat branch and the default for unlisted platforms', () => {
  assert.equal(Platform.OS, 'weapp');
  assert.equal(Platform.select({ weapp: false, default: true }), false);
  assert.equal(Platform.select({ web: 'web', default: 'fallback' }), 'fallback');
});

test('selects the WeChat API implementation and reads its return value', (t) => {
  assert.equal(readDefaultWindow(), undefined);
  const getWindowInfo = t.mock.fn(() => ({ windowWidth: 390 }));
  globalThis.wx = { getWindowInfo };
  t.after(() => { delete globalThis.wx; });
  assert.equal(readNativeWindow(), 390);
  assert.equal(getWindowInfo.mock.callCount(), 1);
});
