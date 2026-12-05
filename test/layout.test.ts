import assert from 'node:assert/strict';
import { createElement, useState } from 'react';
import test from 'node:test';
import { createPage } from '../packages/runtime/src/runtime/page.js';
import { mount, runDiscreteWork } from '../packages/runtime/src/runtime/renderer.js';
import {
  createSegmentComponent,
  measureAllLayouts,
  measureLayouts,
  publish,
  registry,
} from '../packages/runtime/src/runtime/segments.js';
import { ScrollView, View, Text } from '../packages/components/src/components/primitives.js';
import { markStaticIsland } from '../packages/runtime/src/runtime/static-islands.js';

function find(node?, testID?): any {
  if (node.testID === testID) return node;
  for (const child of node.children ?? []) {
    const found = find(child, testID);
    if (found) return found;
  }
  return null;
}

function mountTree(element?): any {
  let tree: any[] = [];
  let segments = new Map<any, any>();
  const api = mount(element, (next, nextSegments) => {
    tree = next;
    segments = nextSegments;
  });
  return { api, tree: () => tree, segments: () => segments };
}

test('renderer exposes layout pending all cls ownership reporting and cleanup', () => {
  const calls: any[] = [];
  const deep = Array.from({ length: 15 }).reduce(
    (child) => (createElement as any)('view', null, child),
    (createElement as any)('view', {
      testID: 'deep',
      onLayout: (event) => calls.push(['deep', event.nativeEvent.layout]),
    }),
  );
  const { api, tree, segments } = mountTree(
    (createElement as any)(
      'view',
      { testID: 'parent' },
      (createElement as any)('view', {
        testID: 'self',
        onLayout: (event) => calls.push(['self', event.nativeEvent.layout]),
      }),
      deep,
    ),
  );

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

  api.layout.report(
    self.id,
    { left: 10, top: 20, width: 30, height: 40 },
    { left: 5, top: 8, width: 100, height: 100 },
  );
  assert.deepEqual(calls.at(-1), ['self', { x: 5, y: 12, width: 30, height: 40 }]);
  api.layout.report(
    self.id,
    { left: 10.001, top: 20.001, width: 30, height: 40 },
    { left: 5, top: 8, width: 100, height: 100 },
  );
  assert.equal(calls.filter(([name]) => name === 'self').length, 1);
  api.layout.report(99999, { left: 0, top: 0, width: 1, height: 1 });
  assert.equal(calls.filter(([name]) => name === 'self').length, 1);

  api.unmount();
  assert.equal(api.layout.all().length, 0);
  assert.equal(api.layout.pending().length, 0);
});

test('cached layout and pointer classes follow child props, reorder, removal and restoration', () => {
  let update;
  let parentInstance;
  const onLayout = () => {};
  const initial = { items: ['a', 'b'], measured: [] as string[], pointer: 'box-none', self: false, value: 0 };
  function Screen(): any {
    const [state, setState] = useState(initial);
    update = (next) => setState((current) => ({ ...current, ...next }));
    return (createElement as any)(
      'view',
      {
        testID: 'parent',
        pointerEvents: state.pointer,
        onLayout: state.self ? onLayout : undefined,
        ref: (instance) => {
          parentInstance = instance;
        },
      },
      state.items.map((id) =>
        (createElement as any)(
          'view',
          {
            key: id,
            testID: id,
            onLayout: state.measured.includes(id) ? onLayout : undefined,
          },
          (createElement as any)('text', null, String(state.value)),
        ),
      ),
    );
  }
  const { api, tree } = mountTree((createElement as any)(Screen));
  const parentID = tree()[0].id;
  const old = tree()[0];
  const check = (count, layout, pointer) => {
    assert.equal(parentInstance.layoutChildren, count);
    assert.equal(tree()[0].cls ?? '', [layout ? `rn-l${parentID}` : '', pointer].filter(Boolean).join(' '));
    assert.equal(parentInstance.classDirty, false);
  };
  try {
    check(0, false, 'rnw-box-none');
    runDiscreteWork(() => update({ measured: ['a'] }));
    check(1, true, 'rnw-box-none');
    const rowID = find(tree()[0], 'a').id;
    assert.equal(find(tree()[0], 'a').cls, `rn-l${rowID}`);
    runDiscreteWork(() => update({ self: true, measured: [], pointer: 'none', value: 1 }));
    check(0, true, 'rnw-pe-none');
    assert.equal(find(tree()[0], 'a').cls ?? '', '');
    runDiscreteWork(() => update({ self: false, pointer: 'box-only' }));
    check(0, false, 'rnw-box-only');
    runDiscreteWork(() => update({ measured: ['a', 'b'] }));
    check(2, true, 'rnw-box-only');
    runDiscreteWork(() => update({ items: ['b', 'a'], value: 2 }));
    check(2, true, 'rnw-box-only');
    assert.equal(find(tree()[0], 'a').id, rowID);
    runDiscreteWork(() => update({ items: ['b'] }));
    check(1, true, 'rnw-box-only');
    runDiscreteWork(() => update({ items: [] }));
    check(0, false, 'rnw-box-only');
    runDiscreteWork(() => update({ items: ['a'], pointer: 'auto' }));
    check(1, true, '');
    runDiscreteWork(() => update({ measured: [], value: 3 }));
    check(0, false, '');
    assert.equal(old.cls, 'rnw-box-none', 'old snapshots must stay immutable');
  } finally {
    api.unmount();
  }
});

test('reordering cached segment children preserves descendant ownership and events', () => {
  const shape = {
    version: 1,
    id: 's123',
    nodes: [
      { path: [], type: 'view', slot: 0 },
      { path: [0], type: 'text', slot: 1 },
      { path: [0, 0], type: '#text', slot: 2 },
    ],
  };
  for (const optimized of [false, true]) {
    let update;
    let currentSegments;
    const layouts: any[] = [];
    const presses: any[] = [];
    function Screen(): any {
      const [items, setItems] = useState(['a', 'b']);
      update = setItems;
      let subtree = (createElement as any)(
        'view',
        null,
        items.map((item) => {
          const island = (createElement as any)(View, null, (createElement as any)(Text, null, item));
          return (createElement as any)(
            'view',
            { key: item },
            (createElement as any)(
              'view',
              {
                testID: `row-${item}`,
                onLayout: (event) => layouts.push([item, event.nativeEvent.layout.width]),
                events: { tap: () => presses.push(item) },
              },
              optimized ? markStaticIsland(island, shape) : island,
            ),
          );
        }),
      );
      for (let i = 0; i < 16; i++) subtree = (createElement as any)('view', null, subtree);
      return subtree;
    }
    const api = mount((createElement as any)(Screen), (_tree, segments) => {
      currentSegments = new Map(segments);
    });
    const [owner] = currentSegments.keys();
    const get = (name) =>
      [...currentSegments.values()].map((tree) => tree.map((node) => find(node, name)).find(Boolean)).find(Boolean);
    const before = new Map(['a', 'b'].map((item) => [item, get(`row-${item}`).id]));
    assert.notEqual(owner, 0);
    assert.deepEqual(
      api.layout.all().map((item) => item.owner),
      [owner, owner],
    );
    api.layout.pending();
    runDiscreteWork(() => update(['b', 'a']));
    for (const item of ['a', 'b']) {
      const node = get(`row-${item}`);
      assert.equal(node.id, before.get(item));
      assert.equal(api.layout.all().find((entry) => entry.id === node.id).owner, owner);
      api.layout.report(node.id, { width: 42, height: 1, left: 0, top: 0 });
      api.dispatch(node.id, { type: 'tap', timeStamp: item === 'a' ? 1 : 2, currentTarget: { dataset: {} } });
    }
    assert.deepEqual(layouts, [
      ['a', 42],
      ['b', 42],
    ]);
    assert.deepEqual(presses, ['a', 'b']);
    assert.equal(api.layout.pending(owner).length, 2);
    runDiscreteWork(() => update(['b']));
    assert.equal(
      api.layout.all().some((entry) => entry.id === before.get('a')),
      false,
    );
    api.unmount();
  }
});

function deferredHost(): any {
  return {
    writes: [],
    queries: [],
    setData(patch, callback) {
      this.writes.push({ patch, callback });
    },
    createSelectorQuery(): any {
      const selectors: any[] = [];
      return {
        select(selector) {
          selectors.push(selector);
          return this;
        },
        boundingClientRect() {
          return this;
        },
        exec: (callback) => this.queries.push({ selectors, callback }),
      };
    },
  };
}

function completeQuery(query?, width = 30): any {
  query.callback(query.selectors.map(() => ({ left: 10, top: 20, width, height: 40 })));
}

function deferredPage(t?): any {
  const layouts: any[] = [];
  let bump;
  function Screen(): any {
    const [count, setCount] = useState(0);
    bump = () => runDiscreteWork(() => setCount((value) => value + 1));
    let deep = (createElement as any)(
      'view',
      { onLayout: (event) => layouts.push(['segment', event.nativeEvent.layout]) },
      (createElement as any)('text', null, String(count)),
    );
    for (let i = 0; i < 15; i++) deep = (createElement as any)('view', null, deep);
    return (createElement as any)(
      'view',
      { onLayout: (event) => layouts.push(['page', event.nativeEvent.layout]) },
      deep,
    );
  }
  const page = { ...createPage(Screen), ...deferredHost() };
  page.onLoad();
  t.after(() => {
    if (!page.weappHolder.closed) page.onUnload();
  });
  // These attachment tests start with a confirmed page, but no layout result.
  page.writes[0].callback();
  page.queries[0].callback(null);
  page.queries.length = 0;
  assert.equal(page.weappOwnedSegments.size, 1);
  const [id] = page.weappOwnedSegments;
  const component = createSegmentComponent();
  const instance = () => ({ ...deferredHost(), properties: { segment: id } });
  const attach = (host) => component.lifetimes.attached.call(host);
  const detach = (host) => component.lifetimes.detached.call(host);
  const update = async () => {
    bump();
    await Promise.resolve();
  };
  return { page, id, layouts, instance, attach, detach, update };
}

test('resize and commit measurements cannot roll back page or segment layouts', (t) => {
  const { page, layouts, instance, attach } = deferredPage(t);
  const segment = instance();
  attach(segment);
  segment.writes[0].callback();
  measureAllLayouts(page.weappHolder, page);

  for (const [host, width] of [
    [page, 80],
    [segment, 90],
  ]) {
    if (host.queries.length > 1) {
      // Exercise the original race when resize is allowed to overlap a commit.
      completeQuery(host.queries[1], width);
      completeQuery(host.queries[0], 30);
    } else {
      // A serialized implementation must measure resize after the commit.
      completeQuery(host.queries[0], 30);
      assert.equal(host.queries.length, 2);
      completeQuery(host.queries[1], width);
    }
  }
  assert.deepEqual(
    layouts
      .filter(([name]) => name === 'page')
      .map(([, layout]) => layout.width)
      .at(-1),
    80,
  );
  assert.deepEqual(
    layouts
      .filter(([name]) => name === 'segment')
      .map(([, layout]) => layout.width)
      .at(-1),
    90,
  );
});

test('continuous resize and commit requests coalesce independently for page and segment', async (t) => {
  const { page, id, layouts, instance, attach, update } = deferredPage(t);
  const segment = instance();
  attach(segment);
  segment.writes[0].callback();
  completeQuery(segment.queries[0], 10);
  completeQuery(page.queries[0], 10);

  measureAllLayouts(page.weappHolder, page);
  await update();
  await update();
  segment.writes[2].callback();
  segment.writes[1].callback();
  measureAllLayouts(page.weappHolder, page);
  measureAllLayouts(page.weappHolder, page);
  assert.equal(segment.queries.length, 2);
  assert.equal(page.queries.length, 2);

  completeQuery(page.queries[1], 40);
  assert.equal(page.queries.length, 3);
  assert.equal(segment.queries.length, 2, 'page and segment do not block each other');
  assert.ok(page.weappHolder.layout.pending(0).length, 'measurements do not consume unversioned pending nodes');
  completeQuery(page.queries[2], 80);
  completeQuery(segment.queries[1], 40);
  assert.equal(segment.queries.length, 3);
  assert.ok(page.weappHolder.layout.pending(id).length, 'segment measurements also leave pending intact');
  completeQuery(segment.queries[2], 90);
  completeQuery(page.queries[1], 20);
  completeQuery(segment.queries[1], 20);
  assert.equal(page.queries.length, 3);
  assert.equal(segment.queries.length, 3);
  assert.deepEqual(
    layouts.filter(([name]) => name === 'page').map(([, layout]) => layout.width),
    [10, 40, 80],
  );
  assert.deepEqual(
    layouts.filter(([name]) => name === 'segment').map(([, layout]) => layout.width),
    [10, 40, 90],
  );
});

test('successive resize bursts schedule a fresh final page measurement', (t) => {
  const layouts: any[] = [];
  const page = {
    ...createPage(() =>
      (createElement as any)('view', {
        onLayout: (event) => layouts.push(event.nativeEvent.layout.width),
      }),
    ),
    ...deferredHost(),
  };
  page.onLoad();
  t.after(() => {
    if (!page.weappHolder.closed) page.onUnload();
  });
  page.writes[0].callback();
  completeQuery(page.queries[0], 10);

  measureAllLayouts(page.weappHolder, page);
  measureAllLayouts(page.weappHolder, page);
  measureAllLayouts(page.weappHolder, page);
  assert.equal(page.queries.length, 2);
  completeQuery(page.queries[1], 40);
  assert.equal(page.queries.length, 3);
  measureAllLayouts(page.weappHolder, page);
  measureAllLayouts(page.weappHolder, page);
  assert.equal(page.queries.length, 3);
  completeQuery(page.queries[2], 80);
  assert.equal(page.queries.length, 4);
  completeQuery(page.queries[3], 100);
  assert.deepEqual(layouts, [10, 40, 80, 100]);
});

test('resize leaves pending nodes for a commit whose setData has not completed', async (t) => {
  const layouts: any[] = [];
  let show;
  function Screen(): any {
    const [visible, setVisible] = useState(false);
    show = () => runDiscreteWork(() => setVisible(true));
    return (createElement as any)(
      'view',
      null,
      (createElement as any)('view', {
        onLayout: (event) => layouts.push(['existing', event.nativeEvent.layout.width]),
      }),
      visible &&
        (createElement as any)('view', { onLayout: (event) => layouts.push(['new', event.nativeEvent.layout.width]) }),
    );
  }
  const page = { ...createPage(Screen), ...deferredHost() };
  page.onLoad();
  t.after(() => {
    if (!page.weappHolder.closed) page.onUnload();
  });
  page.writes[0].callback();
  completeQuery(page.queries[0]);
  const oldIds = new Set(page.weappHolder.layout.all(0).map((item) => item.id));

  show();
  await Promise.resolve();
  assert.equal(page.writes.length, 2);
  const newItem = page.weappHolder.layout.all(0).find((item) => !oldIds.has(item.id));
  assert.ok(newItem);
  measureAllLayouts(page.weappHolder, page);
  const resize = page.queries[1];
  assert.equal(
    resize.selectors.includes(`.rn-l${newItem.id}`),
    false,
    'resize must not query a node from an unconfirmed page write',
  );
  completeQuery(resize, 45);
  assert.equal(
    layouts.some(([name]) => name === 'new'),
    false,
  );

  page.writes[1].callback();
  assert.equal(page.queries.length, 3);
  assert.ok(page.queries[2].selectors.includes(`.rn-l${newItem.id}`));
  completeQuery(page.queries[2], 70);
  assert.deepEqual(
    layouts.filter(([name]) => name === 'new'),
    [['new', 70]],
  );
});

test('queued resize measures current nodes after a deletion and insertion', async (t) => {
  const layouts: any[] = [];
  let replace;
  function Screen(): any {
    const [items, setItems] = useState(['a', 'b']);
    replace = () => runDiscreteWork(() => setItems(['b', 'c']));
    return (createElement as any)(
      'view',
      null,
      items.map((item) =>
        (createElement as any)('view', {
          key: item,
          onLayout: (event) => layouts.push([item, event.nativeEvent.layout.width]),
        }),
      ),
    );
  }
  const page = { ...createPage(Screen), ...deferredHost() };
  page.onLoad();
  t.after(() => {
    if (!page.weappHolder.closed) page.onUnload();
  });
  page.writes[0].callback();
  const [removed, kept] = page.weappHolder.layout.all(0).map((item) => item.id);
  measureAllLayouts(page.weappHolder, page);
  replace();
  await Promise.resolve();
  page.writes[1].callback();
  const current = page.weappHolder.layout.all(0);
  const added = current.find((item) => item.id !== kept);
  assert.ok(added && added.id !== removed);

  completeQuery(page.queries[0], 30);
  assert.deepEqual(layouts, [['b', 30]]);
  assert.equal(page.queries.length, 2);
  assert.equal(page.queries[1].selectors.includes(`.rn-l${removed}`), false);
  assert.ok(page.queries[1].selectors.includes(`.rn-l${kept}`));
  assert.ok(page.queries[1].selectors.includes(`.rn-l${added.id}`));
  completeQuery(page.queries[1], 80);
  assert.deepEqual(layouts, [
    ['b', 30],
    ['b', 80],
    ['c', 80],
  ]);
});

test('deleting all nodes before an in-flight query finishes drops the queued resize', async (t) => {
  const layouts: any[] = [];
  let remove;
  function Screen(): any {
    const [visible, setVisible] = useState(true);
    remove = () => runDiscreteWork(() => setVisible(false));
    return visible ? (createElement as any)('view', { onLayout: () => layouts.push('removed') }) : null;
  }
  const page = { ...createPage(Screen), ...deferredHost() };
  page.onLoad();
  t.after(() => {
    if (!page.weappHolder.closed) page.onUnload();
  });
  page.writes[0].callback();
  measureAllLayouts(page.weappHolder, page);
  remove();
  await Promise.resolve();
  page.writes[1].callback();
  completeQuery(page.queries[0]);
  assert.deepEqual(layouts, []);
  assert.equal(page.queries.length, 1);
});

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
  assert.deepEqual(
    layouts.map(([name, layout]: any) => [name, layout.width]),
    [
      ['segment', 30],
      ['page', 30],
      ['segment', 50],
      ['page', 50],
    ],
  );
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
  assert.deepEqual(layouts.map(([name]: any) => name).sort(), ['page', 'segment']);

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
  assert.deepEqual(layouts.map(([name]: any) => name).sort(), ['page', 'segment']);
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
  publish(page.weappHolder, new Map<any, any>(), page.weappOwnedSegments)();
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
  assert.equal(
    segment.queries.length,
    2,
    'reattachment starts a fresh measurement even while the old query is pending',
  );
  completeQuery(segment.queries[0]);
  assert.deepEqual(layouts, []);
  completeQuery(segment.queries[1], 55);
  assert.deepEqual(
    layouts.map(([name, layout]: any) => [name, layout.width]),
    [['segment', 55]],
  );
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
  assert.deepEqual(
    layouts.map(([name, layout]: any) => [name, layout.width]),
    [['segment', 80]],
  );
});

test('a node moving between owners during a report cannot receive an older result', (t) => {
  const firstOwner = -1001;
  const secondOwner = -1002;
  const first = { ...deferredHost(), properties: { segment: firstOwner } };
  const second = { ...deferredHost(), properties: { segment: secondOwner } };
  const items = [
    { id: 1, owner: firstOwner, parent: null, parentOwner: 0 },
    { id: 2, owner: firstOwner, parent: null, parentOwner: 0 },
  ];
  const pending = new Set([1, 2]);
  const reports: any[] = [];
  const holder = {
    page: deferredHost(),
    closed: false,
    layout: {
      all(owner) {
        return items.filter((item) => owner === undefined || item.owner === owner).map((item) => ({ ...item }));
      },
      pending(owner): any {
        return this.all(owner).filter((item) => {
          if (!pending.has(item.id)) return false;
          pending.delete(item.id);
          return true;
        });
      },
      report(id, rect): any {
        reports.push([id, rect.width]);
        if (id === 1) {
          items[1].owner = secondOwner;
          pending.add(2);
          measureLayouts(holder, secondOwner, second);
          completeQuery(second.queries[0], 80);
          items[1].owner = firstOwner;
        }
      },
    },
  };
  for (const [owner, instance] of [
    [firstOwner, first],
    [secondOwner, second],
  ]) {
    registry.set(owner, { mount: holder, instance, attachment: {} });
    t.after(() => registry.delete(owner));
  }
  measureLayouts(holder, firstOwner, first);
  completeQuery(first.queries[0], 30);
  assert.deepEqual(reports, [
    [1, 30],
    [2, 80],
  ]);
});

for (const scenario of ['same instance', 'replacement instance', 'recreated registry entry']) {
  test(`resize callbacks stay stale after ${scenario}`, (t) => {
    const { page, id, layouts, instance, attach, detach } = deferredPage(t);
    const old = instance();
    attach(old);
    old.writes[0].callback();
    measureAllLayouts(page.weappHolder, page);
    assert.equal(old.queries.length, 1);

    if (scenario === 'recreated registry entry') {
      const latest = registry.get(id).latest;
      publish(page.weappHolder, new Map<any, any>(), page.weappOwnedSegments)();
      publish(page.weappHolder, new Map([[id, latest]]), page.weappOwnedSegments)();
    } else {
      detach(old);
    }
    const replacement = scenario === 'replacement instance' ? instance() : old;
    attach(replacement);
    replacement.writes.at(-1).callback();
    const replacementQuery = replacement.queries.at(-1);
    assert.notEqual(replacementQuery, old.queries[0]);
    measureAllLayouts(page.weappHolder, page);

    completeQuery(replacementQuery, 80);
    const lastQuery = replacement.queries.at(-1);
    assert.notEqual(lastQuery, replacementQuery);
    completeQuery(old.queries[0], 30);
    completeQuery(lastQuery, 90);
    completeQuery(old.queries[0], 20);
    assert.deepEqual(
      layouts.filter(([name]) => name === 'segment').map(([, layout]) => layout.width),
      [80, 90],
    );
    assert.equal(replacement.queries.length, replacement === old ? 3 : 2);
    if (replacement !== old) assert.equal(old.queries.length, 1);

    completeQuery(page.queries[0], 40);
    assert.equal(page.queries.length, 2);
    completeQuery(page.queries[1], 70);
    assert.deepEqual(
      layouts.filter(([name]) => name === 'page').map(([, layout]) => layout.width),
      [40, 70],
    );
  });
}

test('an old resize queue cannot consume pending nodes after reattaching the same instance', (t) => {
  const { page, layouts, instance, attach, detach } = deferredPage(t);
  const segment = instance();
  attach(segment);
  segment.writes[0].callback();
  measureAllLayouts(page.weappHolder, page);
  detach(segment);
  attach(segment);
  completeQuery(segment.queries[0]);
  assert.equal(segment.queries.length, 1);
  assert.deepEqual(layouts, []);

  segment.writes[1].callback();
  assert.equal(segment.queries.length, 2);
  completeQuery(segment.queries[1], 80);
  assert.deepEqual(
    layouts.map(([name, layout]: any) => [name, layout.width]),
    [['segment', 80]],
  );
});

test('a queued measurement preserves pending nodes if selector queries become unavailable', async (t) => {
  const { page, layouts, instance, attach, update } = deferredPage(t);
  const segment = instance();
  attach(segment);
  segment.writes[0].callback();
  await update();
  segment.writes[1].callback();
  measureAllLayouts(page.weappHolder, page);
  const pageQuery = page.createSelectorQuery;
  const segmentQuery = segment.createSelectorQuery;
  delete page.createSelectorQuery;
  delete segment.createSelectorQuery;
  assert.doesNotThrow(() => completeQuery(segment.queries[0], 30));
  assert.doesNotThrow(() => completeQuery(page.queries[0], 30));
  assert.equal(segment.queries.length, 1);
  assert.equal(page.queries.length, 1);

  page.createSelectorQuery = pageQuery;
  segment.createSelectorQuery = segmentQuery;
  segment.writes[1].callback();
  assert.equal(segment.queries.length, 2);
  assert.equal(page.queries.length, 2);
  completeQuery(segment.queries[1], 80);
  completeQuery(page.queries[1], 70);
  assert.deepEqual(
    layouts.map(([name, layout]: any) => [name, layout.width]),
    [
      ['segment', 30],
      ['page', 30],
      ['segment', 80],
      ['page', 70],
    ],
  );
});

test('resize ignores foreign page instances and detached segment instances', (t) => {
  const { page, id, layouts, instance, attach, detach } = deferredPage(t);
  const segment = instance();
  attach(segment);
  detach(segment);
  const foreignPage = deferredHost();
  measureAllLayouts(page.weappHolder, foreignPage);
  assert.equal(foreignPage.queries.length, 0);
  assert.equal(segment.queries.length, 0);

  attach(segment);
  segment.properties.segment = id + 1;
  measureAllLayouts(page.weappHolder, page);
  segment.writes[1].callback();
  assert.equal(segment.queries.length, 0);
  segment.properties.segment = id;
  segment.writes[1].callback();
  assert.equal(segment.queries.length, 1, 'invalid queries must not consume pending nodes');
  completeQuery(segment.queries[0], 80);
  completeQuery(page.queries[0], 70);
  assert.deepEqual(
    layouts.map(([name, layout]: any) => [name, layout.width]),
    [
      ['segment', 80],
      ['page', 70],
    ],
  );
});

test('unloading during a layout report stops the rest of the query', (t) => {
  const events: any[] = [];
  let page;
  function Screen(): any {
    return (createElement as any)(
      'view',
      null,
      (createElement as any)('view', {
        onLayout: () => {
          events.push('first');
          page.onUnload();
        },
      }),
      (createElement as any)('view', { onLayout: () => events.push('second') }),
    );
  }
  page = { ...createPage(Screen), ...deferredHost() };
  page.onLoad();
  t.after(() => {
    if (!page.weappHolder.closed) page.onUnload();
  });
  const holder = page.weappHolder;
  let reports = 0;
  const report = holder.layout.report;
  holder.layout.report = (...args) => {
    reports++;
    return report(...args);
  };
  page.writes[0].callback();
  assert.equal(page.queries.length, 1);
  completeQuery(page.queries[0]);
  assert.equal(holder.closed, true);
  assert.deepEqual(events, ['first']);
  assert.equal(reports, 1);
});

test('unload cancels an active resize and its queued successor', (t) => {
  const { page, layouts, instance, attach } = deferredPage(t);
  const segment = instance();
  attach(segment);
  segment.writes[0].callback();
  completeQuery(segment.queries[0], 10);
  completeQuery(page.queries[0], 10);
  measureAllLayouts(page.weappHolder, page);
  measureAllLayouts(page.weappHolder, page);
  assert.equal(segment.queries.length, 2);
  assert.equal(page.queries.length, 2);
  page.onUnload();
  completeQuery(segment.queries[1], 80);
  completeQuery(page.queries[1], 80);
  assert.equal(segment.queries.length, 2);
  assert.equal(page.queries.length, 2);
  assert.deepEqual(
    layouts.map(([name, layout]: any) => [name, layout.width]),
    [
      ['segment', 10],
      ['page', 10],
    ],
  );
});

for (const order of [
  [0, 1, 2],
  [0, 2, 1],
  [1, 0, 2],
  [1, 2, 0],
  [2, 0, 1],
  [2, 1, 0],
]) {
  test(`page commit callbacks ${order.join(',')} use only the newest completed snapshot`, async (t) => {
    const events: any[] = [];
    let update;
    function Screen(): any {
      const [count, setCount] = useState(0);
      update = (value) => runDiscreteWork(() => setCount(value));
      return (createElement as any)(
        'view',
        null,
        (createElement as any)('view', {
          key: 'anchor',
          onLayout: (event) => events.push(['anchor', event.nativeEvent.layout.width]),
        }),
        Array.from({ length: count }, (_, index) =>
          (createElement as any)('view', {
            key: index,
            onLayout: (event) => events.push([index, event.nativeEvent.layout.width]),
          }),
        ),
      );
    }
    const page = { ...createPage(Screen), ...deferredHost() };
    page.onLoad();
    t.after(() => {
      if (!page.weappHolder.closed) page.onUnload();
    });
    update(1);
    await Promise.resolve();
    update(2);
    await Promise.resolve();
    assert.equal(page.writes.length, 3);
    const ids = page.weappHolder.layout.all(0).map((item) => item.id);
    assert.equal(ids.length, 3);
    const expected: any[] = [];
    let completed = -1;

    for (const version of order) {
      const queries = page.queries.length;
      page.writes[version].callback();
      if (version < completed) {
        assert.equal(page.queries.length, queries, 'an older callback cannot schedule or replace a newer snapshot');
        assert.deepEqual(events, expected);
        continue;
      }
      completed = version;
      assert.equal(page.queries.length, queries + 1);
      const query = page.queries.at(-1);
      for (const [index, id] of ids.entries()) {
        assert.equal(
          query.selectors.includes(`.rn-l${id}`),
          index <= version,
          `write ${version} must include exactly its own nodes`,
        );
      }
      const width = 30 + version * 10;
      completeQuery(query, width);
      expected.push(['anchor', width], ...Array.from({ length: version }, (_, index) => [index, width]));
      assert.deepEqual(events, expected);
    }
    assert.deepEqual(
      page.weappHolder.layout.pending(0).map((item) => item.id),
      ids,
      'callbacks must not consume newer pending nodes',
    );
    measureAllLayouts(page.weappHolder, page);
    const resize = page.queries.at(-1);
    for (const id of ids) assert.ok(resize.selectors.includes(`.rn-l${id}`));
    completeQuery(resize, 80);
    expected.push(['anchor', 80], [0, 80], [1, 80]);
    assert.deepEqual(events, expected);
  });
}

test('synchronous segment attachment and resize wait for the first page write', async (t) => {
  const events: any[] = [];
  let show;
  let resize;
  let removedResize;
  const previousWx = globalThis.wx;
  globalThis.wx = {
    onWindowResize(callback) {
      resize = callback;
    },
    offWindowResize(callback) {
      removedResize = callback;
    },
  };
  t.after(() => {
    if (previousWx === undefined) delete globalThis.wx;
    else globalThis.wx = previousWx;
  });
  function Screen(): any {
    const [visible, setVisible] = useState(false);
    show = () => runDiscreteWork(() => setVisible(true));
    let deep = (createElement as any)('view', {
      onLayout: (event) => events.push(['segment', event.nativeEvent.layout.width]),
    });
    for (let i = 0; i < 15; i++) deep = (createElement as any)('view', null, deep);
    return (createElement as any)(
      'view',
      null,
      (createElement as any)('view', { onLayout: (event) => events.push(['anchor', event.nativeEvent.layout.width]) }),
      visible &&
        (createElement as any)('view', { onLayout: (event) => events.push(['new', event.nativeEvent.layout.width]) }),
      deep,
    );
  }
  const page = { ...createPage(Screen), ...deferredHost() };
  let segment;
  page.setData = function (patch, callback) {
    this.writes.push({ patch, callback });
    if (segment) return;
    const [id] = this.weappOwnedSegments;
    segment = { ...deferredHost(), properties: { segment: id } };
    const setData = segment.setData;
    segment.setData = function (data, done) {
      setData.call(this, data, done);
      done();
    };
    createSegmentComponent().lifetimes.attached.call(segment);
  };
  page.onLoad();
  t.after(() => {
    if (!page.weappHolder.closed) page.onUnload();
  });
  assert.equal(segment.queries.length, 1, 'attached can complete synchronously inside page setData');
  assert.equal(page.queries.length, 0, 'the segment callback cannot measure an unconfirmed page');
  completeQuery(segment.queries[0], 10);
  show();
  await Promise.resolve();
  assert.equal(page.writes.length, 2);
  const [anchor, future] = page.weappHolder.layout.all(0);
  resize();
  assert.equal(page.queries.length, 0, 'resize cannot measure an unconfirmed page');
  assert.equal(segment.queries.length, 2);
  completeQuery(segment.queries[1], 20);
  assert.deepEqual(events, [
    ['segment', 10],
    ['segment', 20],
  ]);

  page.writes[0].callback();
  assert.ok(page.queries[0].selectors.includes(`.rn-l${anchor.id}`));
  assert.equal(page.queries[0].selectors.includes(`.rn-l${future.id}`), false);
  completeQuery(page.queries[0], 30);
  assert.deepEqual(events, [
    ['segment', 10],
    ['segment', 20],
    ['anchor', 30],
  ]);
  page.writes[1].callback();
  assert.ok(page.queries[1].selectors.includes(`.rn-l${anchor.id}`));
  assert.ok(page.queries[1].selectors.includes(`.rn-l${future.id}`));
  completeQuery(page.queries[1], 40);
  assert.deepEqual(events, [
    ['segment', 10],
    ['segment', 20],
    ['anchor', 30],
    ['anchor', 40],
    ['new', 40],
  ]);
  page.onUnload();
  assert.equal(removedResize, resize);
});

test('segment callbacks remeasure only the last confirmed page during a later page write', async (t) => {
  const events: any[] = [];
  let show;
  function Screen(): any {
    const [visible, setVisible] = useState(false);
    show = () => runDiscreteWork(() => setVisible(true));
    let deep = (createElement as any)(
      'view',
      { onLayout: (event) => events.push(['segment', event.nativeEvent.layout.width]) },
      (createElement as any)('text', null, String(visible)),
    );
    for (let i = 0; i < 15; i++) deep = (createElement as any)('view', null, deep);
    return (createElement as any)(
      'view',
      null,
      (createElement as any)('view', { onLayout: (event) => events.push(['anchor', event.nativeEvent.layout.width]) }),
      visible &&
        (createElement as any)('view', { onLayout: (event) => events.push(['new', event.nativeEvent.layout.width]) }),
      deep,
    );
  }
  const page = { ...createPage(Screen), ...deferredHost() };
  page.onLoad();
  t.after(() => {
    if (!page.weappHolder.closed) page.onUnload();
  });
  page.writes[0].callback();
  completeQuery(page.queries[0], 10);
  const [id] = page.weappOwnedSegments;
  const segment = { ...deferredHost(), properties: { segment: id } };
  createSegmentComponent().lifetimes.attached.call(segment);
  segment.writes[0].callback();
  completeQuery(segment.queries[0], 10);
  completeQuery(page.queries[1], 20);

  show();
  await Promise.resolve();
  assert.equal(page.writes.length, 2);
  assert.equal(segment.writes.length, 2);
  const [anchor, future] = page.weappHolder.layout.all(0);
  segment.writes[1].callback();
  assert.ok(page.queries[2].selectors.includes(`.rn-l${anchor.id}`));
  assert.equal(page.queries[2].selectors.includes(`.rn-l${future.id}`), false);
  completeQuery(segment.queries[1], 30);
  completeQuery(page.queries[2], 30);
  assert.equal(
    events.some(([name]) => name === 'new'),
    false,
  );
  page.writes[1].callback();
  assert.ok(page.queries[3].selectors.includes(`.rn-l${anchor.id}`));
  assert.ok(page.queries[3].selectors.includes(`.rn-l${future.id}`));
  completeQuery(page.queries[3], 60);
  assert.deepEqual(
    events.filter(([name]) => name === 'new'),
    [['new', 60]],
  );
  assert.deepEqual(
    events.filter(([name]) => name === 'anchor').map(([, width]) => width),
    [10, 20, 30, 60],
  );
});

test('queued page callbacks and resize retain the newest completed snapshot', async (t) => {
  const events: any[] = [];
  let update;
  function Screen(): any {
    const [count, setCount] = useState(0);
    update = (value) => runDiscreteWork(() => setCount(value));
    return (createElement as any)(
      'view',
      null,
      (createElement as any)('view', {
        key: 'anchor',
        onLayout: (event) => events.push(['anchor', event.nativeEvent.layout.width]),
      }),
      Array.from({ length: count }, (_, index) =>
        (createElement as any)('view', {
          key: index,
          onLayout: (event) => events.push([index, event.nativeEvent.layout.width]),
        }),
      ),
    );
  }
  const page = { ...createPage(Screen), ...deferredHost() };
  page.onLoad();
  t.after(() => {
    if (!page.weappHolder.closed) page.onUnload();
  });
  page.writes[0].callback();
  update(1);
  await Promise.resolve();
  page.writes[1].callback();
  update(2);
  await Promise.resolve();
  page.writes[2].callback();
  page.writes[1].callback();
  measureAllLayouts(page.weappHolder, page);
  assert.equal(page.queries.length, 1);
  const ids = page.weappHolder.layout.all(0).map((item) => item.id);
  for (const id of ids.slice(1)) assert.equal(page.queries[0].selectors.includes(`.rn-l${id}`), false);
  completeQuery(page.queries[0], 10);
  assert.deepEqual(events, [['anchor', 10]]);
  assert.equal(page.queries.length, 2);
  for (const id of ids) assert.ok(page.queries[1].selectors.includes(`.rn-l${id}`));
  completeQuery(page.queries[1], 80);
  completeQuery(page.queries[0], 20);
  page.writes[0].callback();
  page.writes[1].callback();
  assert.equal(page.queries.length, 2);
  assert.deepEqual(events, [
    ['anchor', 10],
    ['anchor', 80],
    [0, 80],
    [1, 80],
  ]);
  measureAllLayouts(page.weappHolder, page);
  for (const id of ids) assert.ok(page.queries[2].selectors.includes(`.rn-l${id}`));
  completeQuery(page.queries[2], 90);
  assert.deepEqual(events.slice(-3), [
    ['anchor', 90],
    [0, 90],
    [1, 90],
  ]);
});

test('unloading before any page callback discards snapshots and delayed requests', async (t) => {
  const events: any[] = [];
  let show;
  function Screen(): any {
    const [visible, setVisible] = useState(false);
    show = () => runDiscreteWork(() => setVisible(true));
    return (createElement as any)(
      'view',
      null,
      (createElement as any)('view', { onLayout: () => events.push('anchor') }),
      visible && (createElement as any)('view', { onLayout: () => events.push('new') }),
    );
  }
  const page = { ...createPage(Screen), ...deferredHost() };
  page.onLoad();
  t.after(() => {
    if (!page.weappHolder.closed) page.onUnload();
  });
  show();
  await Promise.resolve();
  const holder = page.weappHolder;
  measureAllLayouts(holder, page);
  assert.equal(page.queries.length, 0);
  page.onUnload();
  for (const write of page.writes.toReversed()) write.callback();
  measureLayouts(holder, 0, page);
  measureAllLayouts(holder, page);
  assert.equal(page.queries.length, 0);
  assert.deepEqual(holder.pageLayout.snapshot, []);
  assert.deepEqual(events, []);
});

test('callbacks from an unloaded page cannot affect a reload on the same instance', (t) => {
  const events: any[] = [];
  const page = {
    ...createPage(() =>
      (createElement as any)('view', {
        onLayout: (event) => events.push(event.nativeEvent.layout.width),
      }),
    ),
    ...deferredHost(),
  };
  page.onLoad();
  t.after(() => {
    if (!page.weappHolder.closed) page.onUnload();
  });
  const oldHolder = page.weappHolder;
  page.writes[0].callback();
  assert.equal(page.queries.length, 1);
  page.onUnload();
  page.onLoad();
  const holder = page.weappHolder;
  assert.notEqual(holder, oldHolder);
  page.writes[0].callback();
  measureAllLayouts(holder, page);
  assert.equal(page.queries.length, 1, 'the reloaded page still has no completed write');
  assert.deepEqual(holder.pageLayout.snapshot, []);
  page.writes[1].callback();
  assert.equal(page.queries.length, 2);
  completeQuery(page.queries[1], 80);
  completeQuery(page.queries[0], 10);
  assert.deepEqual(events, [80]);
  assert.deepEqual(oldHolder.pageLayout.snapshot, []);
});

test('a real page preserves report ordering when a host node moves between owners', async (t) => {
  const events: any[] = [];
  let source;
  let destination;
  let target;
  let bump;
  function Screen(): any {
    const [count, setCount] = useState(0);
    bump = () => runDiscreteWork(() => setCount((value) => value + 1));
    let deep = (createElement as any)(
      'view',
      {
        ref: (node) => {
          destination = node;
        },
      },
      (createElement as any)('view', { onLayout: () => {} }),
    );
    for (let i = 0; i < 14; i++) deep = (createElement as any)('view', null, deep);
    return (createElement as any)(
      'view',
      null,
      (createElement as any)(
        'view',
        {
          ref: (node) => {
            source = node;
          },
        },
        (createElement as any)('view', {
          ref: (node) => {
            target = node;
          },
          onLayout: (event) => events.push(event.nativeEvent.layout.width),
        }),
      ),
      (createElement as any)('view', { onLayout: () => {} }),
      deep,
      (createElement as any)('text', null, String(count)),
    );
  }
  const page = { ...createPage(Screen), ...deferredHost() };
  page.onLoad();
  t.after(() => {
    if (!page.weappHolder.closed) page.onUnload();
  });
  const [owner] = page.weappOwnedSegments;
  assert.equal(destination.id, owner);
  const id = target.id;
  assert.equal(page.weappHolder.layout.item(id).owner, 0);
  const segment = { ...deferredHost(), properties: { segment: owner } };
  createSegmentComponent().lifetimes.attached.call(segment);
  page.writes[0].callback();
  segment.writes[0].callback();
  completeQuery(segment.queries[0], 5);

  // Reparent the same host instance through renderer refs, then force a real
  // commit. React normally recreates children moved across different parents.
  const move = async (parent) => {
    const old = target.parent;
    old.children.splice(old.children.indexOf(target), 1);
    parent.children.push(target);
    target.parent = parent;
    for (const start of [old, parent, target]) {
      for (let node = start; node && !node.isContainer; node = node.parent) node.dirty = true;
    }
    bump();
    await Promise.resolve();
  };
  await move(destination);
  assert.equal(page.weappHolder.layout.item(id).owner, owner);
  assert.equal(page.writes.length, 2);
  assert.equal(segment.writes.length, 2);
  page.writes[1].callback();
  segment.writes[1].callback();
  assert.ok(segment.queries[1].selectors.includes(`.rn-l${id}`));
  completeQuery(segment.queries[1], 80);
  assert.deepEqual(events, [80]);

  await move(source);
  assert.equal(page.weappHolder.layout.item(id).owner, 0);
  page.writes[2].callback();
  segment.writes[2].callback();
  assert.equal(segment.queries[2].selectors.includes(`.rn-l${id}`), false);
  completeQuery(segment.queries[2], 50);
  completeQuery(page.queries[0], 10);
  assert.deepEqual(events, [80], 'the old page query cannot overwrite the newer segment result');
  assert.equal(page.queries.length, 2);
  assert.ok(page.queries[1].selectors.includes(`.rn-l${id}`));
  completeQuery(page.queries[1], 90);
  completeQuery(segment.queries[1], 20);
  page.writes[0].callback();
  page.writes[1].callback();
  assert.deepEqual(events, [80, 90]);
  assert.equal(page.queries.length, 2);
});

test('page reports use indexed layout lookup rather than rescanning every node', (t) => {
  const events: any[] = [];
  const page = {
    ...createPage(() =>
      (createElement as any)(
        'view',
        null,
        Array.from({ length: 150 }, (_, index) =>
          (createElement as any)('view', {
            key: index,
            onLayout: () => events.push(index),
          }),
        ),
      ),
    ),
    ...deferredHost(),
  };
  page.onLoad();
  t.after(() => {
    if (!page.weappHolder.closed) page.onUnload();
  });
  const layout = page.weappHolder.layout;
  const all = layout.all;
  const item = layout.item;
  let scans = 0;
  let lookups = 0;
  layout.all = (...args) => {
    scans++;
    return all(...args);
  };
  layout.item = (...args) => {
    lookups++;
    return item(...args);
  };
  page.writes[0].callback();
  completeQuery(page.queries[0]);
  assert.equal(events.length, 150);
  assert.equal(lookups, 150);
  assert.equal(scans, 0, 'reports must not scan the live layout for each node');
});

test('unversioned external page holders retain live-layout compatibility', () => {
  const page = deferredHost();
  const reports: any[] = [];
  const items = [{ id: 123, owner: 0, parent: null, parentOwner: 0 }];
  const holder = {
    page,
    closed: false,
    layout: {
      all(owner) {
        return items.filter((item) => owner === undefined || item.owner === owner);
      },
      report(id, rect) {
        reports.push([id, rect.width]);
      },
    },
  };
  measureLayouts(holder, 0, page);
  completeQuery(page.queries[0], 30);
  measureAllLayouts(holder, page);
  completeQuery(page.queries[1], 60);
  assert.deepEqual(reports, [
    [123, 30],
    [123, 60],
  ]);
});

test('an old segment write cannot consume nodes from later writes', async (t) => {
  const events: any[] = [];
  let update;
  function Screen(): any {
    const [count, setCount] = useState(0);
    update = (value) => runDiscreteWork(() => setCount(value));
    let child = (createElement as any)(
      'view',
      null,
      (createElement as any)('text', { key: 'anchor', onLayout: () => {} }, 'anchor'),
      Array.from({ length: count }, (_, index) =>
        (createElement as any)('view', { key: index, onLayout: () => events.push(index) }),
      ),
    );
    for (let i = 0; i < 15; i++) child = (createElement as any)('view', null, child);
    return child;
  }
  const page = { ...createPage(Screen), ...deferredHost() };
  page.onLoad();
  t.after(() => {
    if (!page.weappHolder.closed) page.onUnload();
  });
  const [id] = page.weappOwnedSegments;
  const segment = { ...deferredHost(), properties: { segment: id } };
  createSegmentComponent().lifetimes.attached.call(segment);
  update(1);
  await Promise.resolve();
  update(2);
  await Promise.resolve();
  assert.equal(segment.writes.length, 3);
  const added = page.weappHolder.layout.all(id).filter((item) => item.id !== segment.writes[0].patch.tree[0].id);
  assert.equal(added.length, 2);
  segment.writes[0].callback();
  for (const item of added) assert.equal(segment.queries[0].selectors.includes(`.rn-l${item.id}`), false);
  segment.queries[0].callback(segment.queries[0].selectors.map(() => null));
  segment.writes[2].callback();
  assert.equal(segment.queries.length, 2);
  for (const item of added) assert.ok(segment.queries[1].selectors.includes(`.rn-l${item.id}`));
  segment.writes[1].callback();
  completeQuery(segment.queries[1]);
  assert.equal(segment.queries.length, 2, 'an older callback cannot supersede a completed newer commit');
  assert.deepEqual(events, [0, 1]);
});

test('segment resize measures only the latest confirmed write', async (t) => {
  const events: any[] = [];
  let show;
  function Screen(): any {
    const [visible, setVisible] = useState(false);
    show = () => runDiscreteWork(() => setVisible(true));
    let child = (createElement as any)(
      'view',
      null,
      (createElement as any)('text', { onLayout: () => {} }, 'anchor'),
      visible && (createElement as any)('view', { onLayout: () => events.push('new') }),
    );
    for (let i = 0; i < 15; i++) child = (createElement as any)('view', null, child);
    return child;
  }
  const page = { ...createPage(Screen), ...deferredHost() };
  page.onLoad();
  t.after(() => {
    if (!page.weappHolder.closed) page.onUnload();
  });
  const [id] = page.weappOwnedSegments;
  const segment = { ...deferredHost(), properties: { segment: id } };
  createSegmentComponent().lifetimes.attached.call(segment);
  measureAllLayouts(page.weappHolder, page);
  assert.equal(segment.queries.length, 0, 'an unconfirmed attachment has no measurable nodes');
  segment.writes[0].callback();
  completeQuery(segment.queries[0]);
  show();
  await Promise.resolve();
  const added = page.weappHolder.layout.all(id).find((item) => item.id !== segment.writes[0].patch.tree[0].id);
  assert.ok(added);
  measureAllLayouts(page.weappHolder, page);
  assert.equal(segment.queries.length, 2);
  assert.equal(segment.queries[1].selectors.includes(`.rn-l${added.id}`), false);
  completeQuery(segment.queries[1]);
  assert.deepEqual(events, []);
  segment.writes[1].callback();
  assert.ok(segment.queries[2].selectors.includes(`.rn-l${added.id}`));
  completeQuery(segment.queries[2]);
  assert.deepEqual(events, ['new']);
});

test('a newer segment callback supersedes older callbacks even while its query is active', async (t) => {
  const { page, layouts, instance, attach, update } = deferredPage(t);
  const segment = instance();
  attach(segment);
  await update();
  await update();
  segment.writes[2].callback();
  segment.writes[0].callback();
  segment.writes[1].callback();
  assert.equal(segment.queries.length, 1);
  assert.equal(page.queries.length, 1);
  completeQuery(segment.queries[0], 80);
  completeQuery(page.queries[0], 70);
  assert.equal(segment.queries.length, 1);
  assert.equal(page.queries.length, 1);
  assert.deepEqual(
    layouts.map(([name, layout]: any) => [name, layout.width]),
    [
      ['segment', 80],
      ['page', 70],
    ],
  );
});

for (const failure of ['create', 'select', 'rect', 'exec']) {
  test(`selector ${failure} failure releases the queue and preserves measurements`, (t) => {
    const events: any[] = [];
    const page = {
      ...createPage(() =>
        (createElement as any)('view', { onLayout: (event) => events.push(event.nativeEvent.layout.width) }),
      ),
      ...deferredHost(),
    };
    page.onLoad();
    t.after(() => {
      if (!page.weappHolder.closed) page.onUnload();
    });
    const create = page.createSelectorQuery;
    const error = new Error(failure);
    page.createSelectorQuery = () => {
      if (failure === 'create') throw error;
      return {
        select(): any {
          if (failure === 'select') throw error;
          return this;
        },
        boundingClientRect(): any {
          if (failure === 'rect') throw error;
          return this;
        },
        exec() {
          throw error;
        },
      };
    };
    assert.throws(() => page.writes[0].callback(), error);
    page.createSelectorQuery = create;
    measureLayouts(page.weappHolder, 0, page);
    assert.equal(page.queries.length, 1);
    completeQuery(page.queries[0], 75);
    assert.deepEqual(events, [75]);
  });
}

test('null and missing query results leave the queue available for a later retry', (t) => {
  const events: any[] = [];
  const page = {
    ...createPage(() =>
      (createElement as any)('view', { onLayout: (event) => events.push(event.nativeEvent.layout.width) }),
    ),
    ...deferredHost(),
  };
  page.onLoad();
  t.after(() => {
    if (!page.weappHolder.closed) page.onUnload();
  });
  page.writes[0].callback();
  page.queries[0].callback(null);
  page.queries[0].callback([{ left: 0, top: 0, width: 99, height: 1 }]);
  measureLayouts(page.weappHolder, 0, page);
  assert.equal(page.queries.length, 2);
  page.queries[1].callback([]);
  measureLayouts(page.weappHolder, 0, page);
  assert.equal(page.queries.length, 3);
  completeQuery(page.queries[2], 42);
  assert.deepEqual(events, [42]);
});

test('null results still drain a request already queued behind the query', (t) => {
  const events: any[] = [];
  const page = {
    ...createPage(() =>
      (createElement as any)('view', { onLayout: (event) => events.push(event.nativeEvent.layout.width) }),
    ),
    ...deferredHost(),
  };
  page.onLoad();
  t.after(() => {
    if (!page.weappHolder.closed) page.onUnload();
  });
  page.writes[0].callback();
  measureAllLayouts(page.weappHolder, page);
  page.queries[0].callback(null);
  assert.equal(page.queries.length, 2);
  completeQuery(page.queries[1], 40);
  assert.deepEqual(events, [40]);
});

test('a callback from a failed exec cannot release a newer query', (t) => {
  const events: any[] = [];
  const page = {
    ...createPage(() =>
      (createElement as any)('view', { onLayout: (event) => events.push(event.nativeEvent.layout.width) }),
    ),
    ...deferredHost(),
  };
  page.onLoad();
  t.after(() => {
    if (!page.weappHolder.closed) page.onUnload();
  });
  const create = page.createSelectorQuery;
  const error = new Error('exec');
  let lateCallback;
  page.createSelectorQuery = () => ({
    select() {
      return this;
    },
    boundingClientRect() {
      return this;
    },
    exec(callback) {
      lateCallback = callback;
      throw error;
    },
  });
  assert.throws(() => page.writes[0].callback(), error);
  page.createSelectorQuery = create;
  measureLayouts(page.weappHolder, 0, page);
  assert.equal(page.queries.length, 1);
  lateCallback([{ left: 0, top: 0, width: 10, height: 1 }]);
  measureAllLayouts(page.weappHolder, page);
  assert.equal(page.queries.length, 1, 'the new query remains active');
  completeQuery(page.queries[0], 30);
  assert.equal(page.queries.length, 2);
  completeQuery(page.queries[1], 50);
  assert.deepEqual(events, [30, 50]);
});

test('an exec that throws after its synchronous callback does not release the next query', (t) => {
  const events: any[] = [];
  const page = {
    ...createPage(() =>
      (createElement as any)('view', {
        onLayout: (event) => {
          events.push(event.nativeEvent.layout.width);
          if (events.length === 1) measureAllLayouts(page.weappHolder, page);
        },
      }),
    ),
    ...deferredHost(),
  };
  page.onLoad();
  t.after(() => {
    if (!page.weappHolder.closed) page.onUnload();
  });
  const create = page.createSelectorQuery;
  const error = new Error('after callback');
  page.createSelectorQuery = () => {
    page.createSelectorQuery = create;
    return {
      select() {
        return this;
      },
      boundingClientRect() {
        return this;
      },
      exec(callback) {
        callback([{ left: 0, top: 0, width: 10, height: 1 }]);
        throw error;
      },
    };
  };
  assert.throws(() => page.writes[0].callback(), error);
  assert.equal(page.queries.length, 1);
  measureAllLayouts(page.weappHolder, page);
  assert.equal(page.queries.length, 1, 'the successor remains active after the old exec throws');
  completeQuery(page.queries[0], 30);
  assert.equal(page.queries.length, 2);
  completeQuery(page.queries[1], 50);
  assert.deepEqual(events, [10, 30, 50]);
});

test('a failed segment query and its late callback stay stale after reattachment', (t) => {
  const { page, layouts, instance, attach, detach } = deferredPage(t);
  const segment = instance();
  const create = segment.createSelectorQuery;
  const error = new Error('exec');
  let lateCallback;
  segment.createSelectorQuery = () => ({
    select() {
      return this;
    },
    boundingClientRect() {
      return this;
    },
    exec(callback) {
      lateCallback = callback;
      throw error;
    },
  });
  attach(segment);
  assert.throws(() => segment.writes[0].callback(), error);
  assert.equal(page.queries.length, 1, 'the page can measure even if the segment query throws');
  detach(segment);
  segment.createSelectorQuery = create;
  attach(segment);
  segment.writes[1].callback();
  assert.equal(segment.queries.length, 1);
  lateCallback([{ left: 0, top: 0, width: 10, height: 1 }]);
  completeQuery(segment.queries[0], 60);
  assert.deepEqual(
    layouts.filter(([name]) => name === 'segment').map(([, layout]) => layout.width),
    [60],
  );
});

test('a resize query failure does not block other owners', (t) => {
  const { page, layouts, instance, attach } = deferredPage(t);
  const segment = instance();
  attach(segment);
  segment.writes[0].callback();
  completeQuery(segment.queries[0], 10);
  completeQuery(page.queries[0], 10);
  const create = page.createSelectorQuery;
  const error = new Error('page resize');
  page.createSelectorQuery = () => {
    throw error;
  };
  assert.throws(() => measureAllLayouts(page.weappHolder, page), error);
  assert.equal(segment.queries.length, 2);
  completeQuery(segment.queries[1], 80);
  page.createSelectorQuery = create;
  measureLayouts(page.weappHolder, 0, page);
  completeQuery(page.queries[1], 70);
  assert.deepEqual(
    layouts.map(([name, layout]: any) => [name, layout.width]),
    [
      ['segment', 10],
      ['page', 10],
      ['segment', 80],
      ['page', 70],
    ],
  );
});

test('a throwing layout handler releases and drains the queue only once', (t) => {
  const events: any[] = [];
  const error = new Error('onLayout');
  const page = {
    ...createPage(() =>
      (createElement as any)('view', {
        onLayout: (event) => {
          events.push(event.nativeEvent.layout.width);
          if (events.length === 1) throw error;
        },
      }),
    ),
    ...deferredHost(),
  };
  page.onLoad();
  t.after(() => {
    if (!page.weappHolder.closed) page.onUnload();
  });
  page.writes[0].callback();
  measureAllLayouts(page.weappHolder, page);
  assert.throws(() => completeQuery(page.queries[0], 10), error);
  assert.equal(page.queries.length, 2, 'the request queued before the exception is drained');
  completeQuery(page.queries[0], 20);
  assert.equal(page.queries.length, 2, 'a repeated callback cannot release the new query');
  completeQuery(page.queries[1], 30);
  assert.deepEqual(events, [10, 30]);
});

for (const change of ['owner', 'parent', 'parentOwner']) {
  test(`each report rechecks the current ${change}`, (t) => {
    const owner = -2001;
    const instance = { ...deferredHost(), properties: { segment: owner } };
    const items = [
      { id: 1, owner, parent: null, parentOwner: 0 },
      { id: 2, owner, parent: 3, parentOwner: owner },
    ];
    const pending = new Set([1, 2]);
    const reports: any[] = [];
    const holder = {
      page: deferredHost(),
      closed: false,
      layout: {
        all(which) {
          return items.filter((item) => which === undefined || item.owner === which).map((item) => ({ ...item }));
        },
        pending(which) {
          return this.all(which).filter((item) => pending.delete(item.id));
        },
        report(id): any {
          reports.push(id);
          if (id === 1) items[1][change] = change === 'owner' ? -2002 : change === 'parent' ? 4 : 0;
        },
      },
    };
    registry.set(owner, { mount: holder, instance, attachment: {} });
    t.after(() => registry.delete(owner));
    measureLayouts(holder, owner, instance);
    completeQuery(instance.queries[0]);
    assert.deepEqual(reports, [1]);
  });
}

test('a missing same-owner parent rectangle falls back to viewport coordinates', (t) => {
  const events: any[] = [];
  const page = {
    ...createPage(() =>
      (createElement as any)(
        'view',
        null,
        (createElement as any)('view', { onLayout: (event) => events.push(event.nativeEvent.layout) }),
      ),
    ),
    ...deferredHost(),
  };
  page.onLoad();
  t.after(() => {
    if (!page.weappHolder.closed) page.onUnload();
  });
  const [item] = page.weappHolder.layout.all(0);
  page.writes[0].callback();
  const query = page.queries[0];
  query.callback(
    query.selectors.map((selector) =>
      selector === `.rn-l${item.id}` ? { left: 17, top: 29, width: 3, height: 4 } : null,
    ),
  );
  assert.deepEqual(events, [{ x: 17, y: 29, width: 3, height: 4 }]);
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
  measureAllLayouts(page.weappHolder, page); // Queue resize for both owners as well.

  const holder = page.weappHolder;
  const afterClose: any[] = [];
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

test('touchmove beyond 10px cancels pending onLongPress without emitting watchMove on regular views', (t) => {
  const clock = t.mock.timers;
  clock.enable({ apis: ['setTimeout'] });
  let longPressed = 0;
  let tapped = 0;
  const { api, tree } = mountTree(
    (createElement as any)(
      'view',
      { testID: 'plain' },
      (createElement as any)('view', {
        testID: 'pressable',
        events: {
          tap: () => {
            tapped++;
          },
          longpress: () => {
            longPressed++;
          },
        },
      }),
    ),
  );
  t.after(() => api.unmount());
  const plain = find(tree()[0], 'plain');
  const pressable = find(tree()[0], 'pressable');
  assert.equal(plain.watchMove, undefined);
  assert.equal(pressable.watchMove, true);

  // Small jitter (<= 10px) keeps longpress armed.
  api.dispatch(pressable.id, {
    type: 'touchstart',
    timeStamp: 1,
    target: { dataset: { nodeId: String(pressable.id) } },
    changedTouches: [{ identifier: 1, pageX: 10, pageY: 10 }],
  });
  api.dispatch(pressable.id, {
    type: 'touchmove',
    timeStamp: 2,
    target: { dataset: { nodeId: String(pressable.id) } },
    changedTouches: [{ identifier: 1, pageX: 14, pageY: 14 }],
  });
  clock.tick(500);
  assert.equal(longPressed, 1);

  // Displacement > 10px cancels longpress before timer fires.
  api.dispatch(pressable.id, {
    type: 'touchstart',
    timeStamp: 3,
    target: { dataset: { nodeId: String(pressable.id) } },
    changedTouches: [{ identifier: 2, pageX: 10, pageY: 10 }],
  });
  api.dispatch(pressable.id, {
    type: 'touchmove',
    timeStamp: 4,
    target: { dataset: { nodeId: String(pressable.id) } },
    changedTouches: [{ identifier: 2, pageX: 30, pageY: 10 }],
  });
  clock.tick(600);
  assert.equal(longPressed, 1);
  assert.equal(tapped, 0);
});

test('event-only updates skip layout remeasurement while image load triggers it', () => {
  let setCount: any;
  const layouts: any[] = [];
  function Screen(): any {
    const [count, update] = useState(0);
    setCount = update;
    return (createElement as any)(
      'view',
      {
        testID: 'box',
        onLayout: (event: any) => layouts.push(event.nativeEvent.layout),
      },
      (createElement as any)('image', {
        testID: 'img',
        events: { load: () => {} },
      }),
      (createElement as any)('view', {
        testID: 'btn',
        events: { tap: () => count },
      }),
    );
  }
  const page = { ...createPage(Screen), ...deferredHost() };
  page.onLoad();
  page.writes[0].callback();
  completeQuery(page.queries[0], 50);
  assert.equal(page.queries.length, 1);
  assert.equal(layouts.length, 1);

  // Event-only prop update creates a dirty commit (new events closure), yet layoutDirty stays false.
  runDiscreteWork(() => setCount(1));
  assert.equal(page.queries.length, 1, 'event-only update does not re-query layout');

  // Native image load triggers remeasurement when page has confirmed layouts.
  const imgNode = find(page.writes[0].patch.tree[0], 'img');
  page.onWeappEvent({
    type: 'load',
    timeStamp: 10,
    currentTarget: { dataset: { nodeId: String(imgNode.id) } },
    detail: { width: 100, height: 80 },
  });
  assert.equal(page.queries.length, 2, 'image load re-triggers layout measurement');
  page.onUnload();
});

test('cross-segment parent measurement uses query.in when available to compute relative coordinates', (t) => {
  const layouts: any[] = [];
  function Screen(): any {
    let deep = (createElement as any)('view', {
      onLayout: (event: any) => layouts.push(event.nativeEvent.layout),
    });
    for (let i = 0; i < 15; i++) deep = (createElement as any)('view', null, deep);
    return (createElement as any)('view', { testID: 'root' }, deep);
  }
  function inCapableHost(rect: any): any {
    const host: any = {
      writes: [] as any[],
      queries: [] as any[],
      setData(patch: any, callback?: any) {
        this.writes.push({ patch, callback });
      },
      createSelectorQuery() {
        const selectors: string[] = [];
        const query: any = {
          in: () => query,
          select(selector: string) {
            selectors.push(selector);
            return query;
          },
          boundingClientRect: () => query,
          exec: (callback: any) => host.queries.push({ selectors, callback, rect }),
        };
        return query;
      },
    };
    return host;
  }
  const page = { ...createPage(Screen), ...inCapableHost({ left: 20, top: 30, width: 200, height: 200 }) };
  page.onLoad();
  t.after(() => page.onUnload());
  page.writes[0].callback();
  const [segId] = page.weappOwnedSegments;
  const seg = { ...inCapableHost({ left: 50, top: 80, width: 60, height: 40 }), properties: { segment: segId } };
  createSegmentComponent().lifetimes.attached.call(seg);
  seg.writes[0].callback();
  assert.equal(seg.queries.length, 1);
  // First complete segment query (returns segment rect); cross-parent query on page executes next.
  seg.queries[0].callback([{ left: 50, top: 80, width: 60, height: 40 }]);
  assert.equal(page.queries.length, 1);
  page.queries[0].callback([{ left: 20, top: 30, width: 200, height: 200 }]);
  assert.deepEqual(layouts, [{ x: 30, y: 50, width: 60, height: 40 }]);
});

test('shallow view with isolate moves children into rn-segment and isolates updates from page setData', async (t) => {
  let setCount: any;
  function Counter() {
    const [count, next] = useState(0);
    setCount = next;
    return (createElement as any)('view', { testID: 'inner' }, String(count));
  }
  function Screen() {
    return (createElement as any)(
      'view',
      { testID: 'page-root' },
      (createElement as any)('view', { testID: 'isolated', isolate: true }, createElement(Counter)),
    );
  }
  const page = { ...createPage(Screen), ...deferredHost() };
  page.onLoad();
  t.after(() => page.onUnload());
  const rootNode = page.writes[0].patch.tree[0];
  const isolatedNode = rootNode.children[0];
  assert.equal(isolatedNode.segment, true);
  assert.equal(isolatedNode.children, undefined);
  const [segId] = page.weappOwnedSegments;
  assert.equal(segId, isolatedNode.id);

  const segment = { ...deferredHost(), properties: { segment: segId } };
  createSegmentComponent().lifetimes.attached.call(segment);
  assert.equal(segment.writes.length, 1);
  assert.equal(segment.writes[0].patch.tree[0].children[0].text, '0');

  runDiscreteWork(() => setCount(1));
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
  // Page setData was not called for the inner isolated update; only the segment updated.
  assert.equal(page.writes.length, 1);
  assert.equal(segment.writes.length, 2);
});

test('ScrollView with isolate forwards segment isolation across direct and contentContainerStyle modes', async (t) => {
  let setCount: any;
  function Inner() {
    const [count, next] = useState(0);
    setCount = next;
    return createElement(View, { testID: 'sv-inner' }, createElement(Text, null, String(count)));
  }
  function Screen() {
    return createElement(
      View,
      null,
      createElement(ScrollView, { testID: 'sv-direct', isolate: true }, createElement(Inner)),
      createElement(
        ScrollView,
        { testID: 'sv-wrapped', isolate: true, contentContainerStyle: { padding: 4 } },
        createElement(View, { testID: 'sv-wrapped-child' }),
      ),
    );
  }
  const page = { ...createPage(Screen), ...deferredHost() };
  page.onLoad();
  t.after(() => page.onUnload());
  const rootChildren = page.writes[0].patch.tree[0].children;
  assert.equal(rootChildren[0].segment, true);
  assert.equal(rootChildren[1].segment, true);
  assert.equal(page.weappOwnedSegments.size, 2);

  const [directId] = page.weappOwnedSegments;
  const segment = { ...deferredHost(), properties: { segment: directId } };
  createSegmentComponent().lifetimes.attached.call(segment);
  assert.equal(segment.writes.length, 1);

  runDiscreteWork(() => setCount(1));
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
  assert.equal(page.writes.length, 1);
  assert.equal(segment.writes.length, 2);
});
