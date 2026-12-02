import assert from 'node:assert/strict';
import { createElement, useState } from 'react';
import test from 'node:test';
import { createPage } from '../src/page.js';
import { mount, runDiscreteWork } from '../src/renderer.js';
import { createSegmentComponent, measureAllLayouts, publish, registry } from '../src/segments.js';
import { View, Text } from '../src/primitives.js';
import { markStaticIsland } from '../src/static-islands.js';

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

test('reordering cached segment children preserves descendant ownership and events', () => {
  const shape = { version: 1, id: 's123', nodes: [
    { path: [], type: 'view', slot: 0 },
    { path: [0], type: 'text', slot: 1 },
    { path: [0, 0], type: '#text', slot: 2 },
  ] };
  for (const optimized of [false, true]) {
    let update;
    let currentSegments;
    const layouts = [];
    const presses = [];
    function Screen() {
      const [items, setItems] = useState(['a', 'b']);
      update = setItems;
      let subtree = createElement('view', null, items.map((item) => {
        const island = createElement(View, null, createElement(Text, null, item));
        return createElement('view', { key: item },
          createElement('view', { testID: `row-${item}`, onLayout: (event) => layouts.push([item, event.nativeEvent.layout.width]), events: { tap: () => presses.push(item) } },
            optimized ? markStaticIsland(island, shape) : island));
      }));
      for (let i = 0; i < 16; i++) subtree = createElement('view', null, subtree);
      return subtree;
    }
    const api = mount(createElement(Screen), (_tree, segments) => { currentSegments = new Map(segments); });
    const [owner] = currentSegments.keys();
    const get = (name) => [...currentSegments.values()].map((tree) => tree.map((node) => find(node, name)).find(Boolean)).find(Boolean);
    const before = new Map(['a', 'b'].map((item) => [item, get(`row-${item}`).id]));
    assert.notEqual(owner, 0);
    assert.deepEqual(api.layout.all().map((item) => item.owner), [owner, owner]);
    api.layout.pending();
    runDiscreteWork(() => update(['b', 'a']));
    for (const item of ['a', 'b']) {
      const node = get(`row-${item}`);
      assert.equal(node.id, before.get(item));
      assert.equal(api.layout.all().find((entry) => entry.id === node.id).owner, owner);
      api.layout.report(node.id, { width: 42, height: 1, left: 0, top: 0 });
      api.dispatch(node.id, { type: 'tap', timeStamp: item === 'a' ? 1 : 2, currentTarget: { dataset: {} } });
    }
    assert.deepEqual(layouts, [['a', 42], ['b', 42]]);
    assert.deepEqual(presses, ['a', 'b']);
    assert.equal(api.layout.pending(owner).length, 2);
    runDiscreteWork(() => update(['b']));
    assert.equal(api.layout.all().some((entry) => entry.id === before.get('a')), false);
    api.unmount();
  }
});

function deferredHost() {
  return {
    writes: [],
    queries: [],
    setData(patch, callback) { this.writes.push({ patch, callback }); },
    createSelectorQuery() {
      const selectors = [];
      return {
        select(selector) { selectors.push(selector); return this; },
        boundingClientRect() { return this; },
        exec: (callback) => this.queries.push({ selectors, callback }),
      };
    },
  };
}

function completeQuery(query, width = 30) {
  query.callback(query.selectors.map(() => ({ left: 10, top: 20, width, height: 40 })));
}

function deferredPage(t) {
  const layouts = [];
  let bump;
  function Screen() {
    const [count, setCount] = useState(0);
    bump = () => runDiscreteWork(() => setCount((value) => value + 1));
    let deep = createElement('view', { onLayout: (event) => layouts.push(['segment', event.nativeEvent.layout]) },
      createElement('text', null, String(count)));
    for (let i = 0; i < 15; i++) deep = createElement('view', null, deep);
    return createElement('view', { onLayout: (event) => layouts.push(['page', event.nativeEvent.layout]) }, deep);
  }
  const page = { ...createPage(Screen), ...deferredHost() };
  page.onLoad();
  t.after(() => { if (!page.weappHolder.closed) page.onUnload(); });
  assert.equal(page.weappOwnedSegments.size, 1);
  const [id] = page.weappOwnedSegments;
  const component = createSegmentComponent();
  const instance = () => ({ ...deferredHost(), properties: { segment: id } });
  const attach = (host) => component.lifetimes.attached.call(host);
  const detach = (host) => component.lifetimes.detached.call(host);
  const update = async () => { bump(); await Promise.resolve(); };
  return { page, id, layouts, instance, attach, detach, update };
}

test('live segment updates still measure and coalesce in-flight queries', async (t) => {
  const { page, layouts, instance, attach, update } = deferredPage(t);
  const segment = instance();
  attach(segment);
  segment.writes[0].callback();
  await update();
  assert.equal(segment.writes.length, 2);
  segment.writes[1].callback();
  assert.equal(segment.queries.length, 1);
  assert.equal(page.queries.length, 1);

  completeQuery(segment.queries[0]);
  completeQuery(page.queries[0]);
  assert.equal(segment.queries.length, 2);
  assert.equal(page.queries.length, 2);
  completeQuery(segment.queries[1], 50);
  completeQuery(page.queries[1], 50);
  assert.deepEqual(layouts.map(([name, layout]) => [name, layout.width]), [
    ['segment', 30], ['page', 30], ['segment', 50], ['page', 50],
  ]);
});

test('segment update callback after detach does not measure or throw', async (t) => {
  const { page, id, layouts, instance, attach, detach, update } = deferredPage(t);
  const segment = instance();
  attach(segment);
  segment.writes[0].callback();
  assert.equal(segment.queries.length, 1);
  assert.equal(page.queries.length, 1);
  completeQuery(segment.queries[0]);
  completeQuery(page.queries[0]);
  assert.deepEqual(layouts.map(([name]) => name).sort(), ['page', 'segment']);

  await update();
  assert.equal(segment.writes.length, 2, 'a real segment update schedules setData');
  assert.ok(Object.keys(segment.writes[1].patch).some((path) => path.endsWith('.text')));
  detach(segment);
  assert.equal(registry.get(id).instance, null);
  assert.doesNotThrow(() => segment.writes[1].callback());
  assert.equal(segment.queries.length, 1);
  assert.equal(page.queries.length, 1);
});

test('old attachment and update callbacks cannot measure a replacement segment', async (t) => {
  const { page, id, layouts, instance, attach, detach, update } = deferredPage(t);
  const old = instance();
  attach(old);
  await update();
  assert.equal(old.writes.length, 2);
  detach(old);
  const replacement = instance();
  attach(replacement);
  detach(old);
  assert.equal(registry.get(id).instance, replacement, 'late detach must not detach the replacement');

  for (const { callback } of old.writes) callback();
  assert.equal(old.queries.length, 0);
  assert.equal(replacement.queries.length, 0);
  assert.equal(page.queries.length, 0);
  assert.deepEqual(layouts, []);

  replacement.writes[0].callback();
  assert.equal(replacement.queries.length, 1);
  assert.equal(page.queries.length, 1);
  completeQuery(replacement.queries[0]);
  completeQuery(page.queries[0]);
  assert.deepEqual(layouts.map(([name]) => name).sort(), ['page', 'segment']);
});

test('callbacks from an earlier attachment or registry entry stay stale', (t) => {
  const { page, id, instance, attach, detach } = deferredPage(t);
  const segment = instance();
  attach(segment);
  detach(segment);
  attach(segment);
  segment.writes[0].callback();
  assert.equal(segment.queries.length, 0, 'reattaching the same object does not revive its old callback');
  assert.equal(page.queries.length, 0);

  const oldEntry = registry.get(id);
  publish(page.weappHolder, new Map(), page.weappOwnedSegments)();
  publish(page.weappHolder, new Map([[id, oldEntry.latest]]), page.weappOwnedSegments)();
  const replacement = instance();
  attach(replacement);
  segment.writes[1].callback();
  assert.equal(segment.queries.length, 0, 'a removed registry entry cannot start a query');
  assert.equal(page.queries.length, 0);
  replacement.writes[0].callback();
  assert.equal(replacement.queries.length, 1);
  assert.equal(page.queries.length, 1);
});

test('in-flight segment measurements do not report after detachment or reattachment', (t) => {
  const { page, layouts, instance, attach, detach } = deferredPage(t);
  const segment = instance();
  attach(segment);
  segment.writes[0].callback();
  assert.equal(segment.queries.length, 1);
  detach(segment);
  attach(segment);
  segment.writes[1].callback();
  assert.equal(segment.queries.length, 2, 'reattachment starts a fresh measurement even while the old query is pending');
  completeQuery(segment.queries[0]);
  assert.deepEqual(layouts, []);
  completeQuery(segment.queries[1], 55);
  assert.deepEqual(layouts.map(([name, layout]) => [name, layout.width]), [['segment', 55]]);
  assert.equal(page.weappHolder.closed, false);
});

test('a stale queued query cannot consume a replacement segment measurement', (t) => {
  const { layouts, instance, attach, detach } = deferredPage(t);
  const old = instance();
  attach(old);
  old.writes[0].callback();
  old.writes[0].callback();
  assert.equal(old.queries.length, 1);
  detach(old);
  const replacement = instance();
  attach(replacement);
  completeQuery(old.queries[0]);
  replacement.writes[0].callback();
  assert.equal(replacement.queries.length, 1);
  completeQuery(replacement.queries[0], 80);
  assert.deepEqual(layouts.map(([name, layout]) => [name, layout.width]), [['segment', 80]]);
});

test('unloading during a layout report stops the rest of the query', (t) => {
  const events = [];
  let page;
  function Screen() {
    return createElement('view', null,
      createElement('view', { onLayout: () => { events.push('first'); page.onUnload(); } }),
      createElement('view', { onLayout: () => events.push('second') }));
  }
  page = { ...createPage(Screen), ...deferredHost() };
  page.onLoad();
  t.after(() => { if (!page.weappHolder.closed) page.onUnload(); });
  const holder = page.weappHolder;
  let reports = 0;
  const report = holder.layout.report;
  holder.layout.report = (...args) => { reports++; return report(...args); };
  page.writes[0].callback();
  assert.equal(page.queries.length, 1);
  completeQuery(page.queries[0]);
  assert.equal(holder.closed, true);
  assert.deepEqual(events, ['first']);
  assert.equal(reports, 1);
});

test('unload cancels delayed writes, measurements and in-flight layout reports', async (t) => {
  const { page, id, layouts, instance, attach, update } = deferredPage(t);
  const segment = instance();
  attach(segment);
  segment.writes[0].callback();
  assert.equal(segment.queries.length, 1);
  assert.equal(page.queries.length, 1);
  await update();
  assert.equal(segment.writes.length, 2);
  segment.writes[1].callback(); // Request another measurement while the first is in flight.

  const holder = page.weappHolder;
  const afterClose = [];
  for (const name of ['pending', 'all', 'report']) {
    const original = holder.layout[name];
    holder.layout[name] = (...args) => {
      if (holder.closed) afterClose.push(name);
      return original(...args);
    };
  }
  const delayedFlush = publish(holder, new Map([[id, []]]), page.weappOwnedSegments);
  const writesBeforeUnload = segment.writes.length;
  page.onUnload();
  assert.equal(holder.closed, true);
  assert.equal(registry.has(id), false);

  for (const { callback } of page.writes) callback();
  for (const { callback } of segment.writes) callback();
  delayedFlush();
  measureAllLayouts(holder, page);
  completeQuery(segment.queries[0]);
  completeQuery(page.queries[0]);
  assert.deepEqual(afterClose, []);
  assert.deepEqual(layouts, []);
  assert.equal(segment.writes.length, writesBeforeUnload);
  assert.equal(segment.queries.length, 1);
  assert.equal(page.queries.length, 1);
});
