import assert from 'node:assert/strict';
import { createElement } from 'react';
import { test } from 'node:test';
import { Pressable, Text, View } from '../src/primitives.js';
import { mount } from '../src/renderer.js';

function mountTree(element) {
  let tree = [];
  const api = mount(element, (next) => { tree = next; });
  return { api, tree: () => tree };
}

function findTestID(node, testID) {
  if (node.testID === testID) return node;
  for (const child of node.children ?? []) {
    const found = findTestID(child, testID);
    if (found) return found;
  }
  return null;
}

function pressEvent(type, timeStamp) {
  return { type, timeStamp, currentTarget: { dataset: {} }, detail: { x: 1, y: 1 } };
}

test('quick taps fire onPress regardless of longpress support', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  let presses = 0;
  const { api, tree } = mountTree(createElement(Pressable, { testID: 'btn', onPress: () => { presses += 1; } },
    createElement(Text, null, 'tap me')));
  const node = findTestID(tree()[0], 'btn');
  api.dispatch(node.id, pressEvent('touchstart', 1000));
  t.mock.timers.tick(120);
  api.dispatch(node.id, pressEvent('touchend', 1120));
  api.dispatch(node.id, pressEvent('tap', 1121));
  assert.equal(presses, 1);
});

test('a slow press still fires tap on nodes without onLongPress (WeChat longpress suppression regression)', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  let presses = 0;
  const { api, tree } = mountTree(createElement(Pressable, { testID: 'btn', onPress: () => { presses += 1; } },
    createElement(Text, null, 'tap me')));
  const node = findTestID(tree()[0], 'btn');
  api.dispatch(node.id, pressEvent('touchstart', 2000));
  t.mock.timers.tick(900);
  api.dispatch(node.id, pressEvent('touchend', 2900));
  api.dispatch(node.id, pressEvent('tap', 2901));
  assert.equal(presses, 1, 'slow presses must still fire tap when no onLongPress is set');
});

test('a slow press fires onLongPress and suppresses tap on nodes with onLongPress', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  let presses = 0;
  let longPresses = 0;
  const { api, tree } = mountTree(createElement(Pressable, {
    testID: 'btn',
    onPress: () => { presses += 1; },
    onLongPress: () => { longPresses += 1; },
  }, createElement(Text, null, 'tap me')));
  const node = findTestID(tree()[0], 'btn');
  api.dispatch(node.id, pressEvent('touchstart', 3000));
  t.mock.timers.tick(600);
  assert.equal(longPresses, 1, 'long press fires after the delay during the hold');
  api.dispatch(node.id, pressEvent('touchend', 3600));
  api.dispatch(node.id, pressEvent('tap', 3601));
  assert.equal(longPresses, 1);
  assert.equal(presses, 0, 'tap is suppressed once the long press fired');
});

test('touchcancel disarms the long press timer', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  let longPresses = 0;
  const { api, tree } = mountTree(createElement(Pressable, {
    testID: 'btn',
    onPress: () => {},
    onLongPress: () => { longPresses += 1; },
  }, createElement(Text, null, 'tap me')));
  const node = findTestID(tree()[0], 'btn');
  api.dispatch(node.id, pressEvent('touchstart', 4000));
  t.mock.timers.tick(200);
  api.dispatch(node.id, pressEvent('touchcancel', 4200));
  t.mock.timers.tick(600);
  assert.equal(longPresses, 0, 'cancelled presses never fire longpress');
});

test('a quick release before the delay never fires longpress', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  let longPresses = 0;
  let presses = 0;
  const { api, tree } = mountTree(createElement(Pressable, {
    testID: 'btn',
    onPress: () => { presses += 1; },
    onLongPress: () => { longPresses += 1; },
  }, createElement(Text, null, 'tap me')));
  const node = findTestID(tree()[0], 'btn');
  api.dispatch(node.id, pressEvent('touchstart', 5000));
  t.mock.timers.tick(150);
  api.dispatch(node.id, pressEvent('touchend', 5150));
  t.mock.timers.tick(600);
  api.dispatch(node.id, pressEvent('tap', 5151));
  assert.equal(longPresses, 0);
  assert.equal(presses, 1);
});
