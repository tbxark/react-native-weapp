import assert from 'node:assert/strict';
import { createElement } from 'react';
import test from 'node:test';
import { mount } from '../src/renderer.js';

function find(node, testID) {
  if (node.testID === testID) return node;
  for (const child of node.children ?? []) {
    const found = find(child, testID);
    if (found) return found;
  }
  return null;
}

function mountTree(element) {
  let tree = [];
  let segments = new Map();
  const api = mount(element, (next, nextSegments) => {
    tree = next;
    segments = nextSegments;
  });
  return { api, tree: () => tree, segments: () => segments };
}

test('renderer exposes layout pending all cls ownership reporting and cleanup', () => {
  const calls = [];
  const deep = Array.from({ length: 15 }).reduce((child) => createElement('view', null, child),
    createElement('view', { testID: 'deep', onLayout: (event) => calls.push(['deep', event.nativeEvent.layout]) }));
  const { api, tree, segments } = mountTree(createElement('view', { testID: 'parent' },
    createElement('view', { testID: 'self', onLayout: (event) => calls.push(['self', event.nativeEvent.layout]) }), deep));

  const parent = find(tree()[0], 'parent');
  const self = find(tree()[0], 'self');
  assert.equal(parent.cls, `rn-l${parent.id}`);
  assert.equal(self.cls, `rn-l${self.id}`);
  assert.match(tree()[0].cls ?? '', /^rn-l/);

  const pending = api.layout.pending();
  assert.ok(pending.some((item) => item.id === self.id));
  assert.equal(api.layout.pending().length, 0);
  const all = api.layout.all();
  assert.ok(all.length >= 2);
  const deepSerialized = [...segments().values()].flat(Infinity).find((node) => node.testID === 'deep');
  assert.ok(deepSerialized, 'deep layout node is serialized in a segment');
  const deepAll = all.find((item) => item.id === deepSerialized.id);
  assert.notEqual(deepAll.owner, 0);

  api.layout.report(self.id, { left: 10, top: 20, width: 30, height: 40 }, { left: 5, top: 8, width: 100, height: 100 });
  assert.deepEqual(calls.at(-1), ['self', { x: 5, y: 12, width: 30, height: 40 }]);
  api.layout.report(self.id, { left: 10.001, top: 20.001, width: 30, height: 40 }, { left: 5, top: 8, width: 100, height: 100 });
  assert.equal(calls.filter(([name]) => name === 'self').length, 1);
  api.layout.report(99999, { left: 0, top: 0, width: 1, height: 1 });
  assert.equal(calls.filter(([name]) => name === 'self').length, 1);

  api.unmount();
  assert.equal(api.layout.all().length, 0);
  assert.equal(api.layout.pending().length, 0);
});
