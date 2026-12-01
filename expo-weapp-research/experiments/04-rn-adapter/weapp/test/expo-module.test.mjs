import assert from 'node:assert/strict';
import test from 'node:test';
import { setStringAsync } from '../../../05-expo-module/src/expo-clipboard.ts';
import { getCurrentPositionAsync } from '../../../05-expo-module/src/expo-location.ts';

test('clipboard sends text and reports errors', async (t) => {
  t.after(() => { delete globalThis.wx; });
  globalThis.wx = { setClipboardData({ data, success }) {
    assert.equal(data, 'hello');
    success();
  } };
  assert.equal(await setStringAsync('hello'), true);
  globalThis.wx.setClipboardData = ({ fail }) => fail(new Error('permission denied'));
  await assert.rejects(setStringAsync('hello'), /permission denied/);
});

test('location maps WGS84 coordinates and rejects native failures', async (t) => {
  t.after(() => { delete globalThis.wx; });
  globalThis.wx = { getLocation({ type, success }) {
    assert.equal(type, 'wgs84');
    success({ latitude: 1, longitude: 2, altitude: 3, accuracy: 5, speed: -1 });
  } };
  const result = await getCurrentPositionAsync();
  assert.deepEqual(result.coords, {
    latitude: 1, longitude: 2, altitude: 3, accuracy: 5, altitudeAccuracy: null, heading: null, speed: null,
  });
  assert.ok(result.timestamp > 0);
  globalThis.wx.getLocation = ({ fail }) => fail({ errMsg: 'permission denied' });
  await assert.rejects(getCurrentPositionAsync(), /permission denied/);
});
