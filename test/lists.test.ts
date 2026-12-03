import assert from 'node:assert/strict';
import { createElement, useState } from 'react';
import { test } from 'node:test';
import { FlatList, SectionList, VirtualizedList } from '../packages/components/src/components/lists.js';
import { Pressable, Text, View } from '../packages/components/src/components/primitives.js';
import { mount, runDiscreteWork } from '../packages/runtime/src/runtime/renderer.js';

function flatten(node?: any, out: any[] = []): any {
  out.push(node);
  for (const child of node.children ?? []) flatten(child, out);
  return out;
}

function mountTree(element?): any {
  let tree: any[] = [];
  const api = mount(element, (next) => {
    tree = next;
  });
  return { api, nodes: () => tree.flatMap((node) => flatten(node)), tree: () => tree };
}

function find(node?, testID?): any {
  if (node.testID === testID) return node;
  for (const child of node.children ?? []) {
    const found = find(child, testID);
    if (found) return found;
  }
  return null;
}

function parentMap(nodes?): any {
  const map = new Map<any, any>();
  const walk = (node, parent) => {
    map.set(node, parent);
    for (const child of node.children ?? []) walk(child, node);
  };
  for (const node of nodes) if (!map.has(node)) walk(node, null);
  return map;
}

function reportMeasurements(api?, root?, { viewport = 300, length = 100, horizontal = false } = {}): any {
  const nodes = root.flatMap((node) => flatten(node));
  const scroll = nodes.find((node) => node.type === 'scroll-view');
  api.layout.report(
    scroll.id,
    horizontal ? { left: 0, top: 0, width: viewport, height: 200 } : { left: 0, top: 0, width: 375, height: viewport },
  );
  const parents = parentMap(root);
  for (const node of nodes.filter((entry) => /^cell-/.test(entry.testID))) {
    const cell = parents.get(node);
    api.layout.report(
      cell.id,
      horizontal ? { left: 0, top: 0, width: length, height: 50 } : { left: 0, top: 0, width: 375, height: length },
    );
  }
}

const data = (count) => Array.from({ length: count }, (_, index) => index);
const renderCell = ({ item }) =>
  (createElement as any)(View, { testID: `cell-${item}` }, (createElement as any)(Text, null, String(item)));
const heightOf = (node) => Number(/(?:^|;)height:([\d.]+)px/.exec(node.style)?.[1] ?? 0);
const widthOf = (node) => Number(/(?:^|;)width:([\d.]+)px/.exec(node.style)?.[1] ?? 0);

test('FlatList windows rows with spacers measurements batching and scroll movement', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const clock = t.mock.timers;
  const { api, nodes, tree } = mountTree(
    (createElement as any)(FlatList, {
      testID: 'list',
      data: data(1000),
      renderItem: renderCell,
      initialNumToRender: 10,
      windowSize: 21,
      maxToRenderPerBatch: 10,
      updateCellsBatchingPeriod: 50,
    }),
  );
  const cellCount = () => nodes().filter((node) => /^cell-/.test(node.testID)).length;
  assert.equal(cellCount(), 10);
  assert.match(nodes().at(-2).style, /height:49500px/);

  reportMeasurements(api, tree());
  clock.tick(10);
  for (let index = 0; index < 10; index += 1) await new Promise<void>((resolve) => queueMicrotask(() => resolve()));
  clock.tick(50);
  for (let index = 0; index < 10; index += 1) await new Promise<void>((resolve) => queueMicrotask(() => resolve()));
  const grown = cellCount();
  assert.ok(grown > 10 && grown <= 20, `expected one batch, got ${grown}`);
  const stableBefore = find(tree()[0], 'cell-0');
  const scroll = nodes().find((node) => node.type === 'scroll-view');
  api.dispatch(scroll.id, {
    type: 'scroll',
    timeStamp: 1,
    detail: { scrollTop: 500, scrollLeft: 0, scrollWidth: 375, scrollHeight: 100000 },
  });
  assert.equal(find(tree()[0], 'cell-0'), stableBefore);

  api.dispatch(scroll.id, {
    type: 'scroll',
    timeStamp: 2,
    detail: { scrollTop: 10000, scrollLeft: 0, scrollWidth: 375, scrollHeight: 100000 },
  });
  assert.equal(find(tree()[0], 'cell-0'), null);
  assert.ok(find(tree()[0], 'cell-100'));
  const scrollChildren = nodes().find((node) => node.type === 'scroll-view').children;
  const spacers = scrollChildren.filter((node) => /(?:^|;)height:[\d.]+px/.test(node.style));
  const top = heightOf(spacers[0]);
  const bottom = heightOf(spacers.at(-1));
  assert.ok(top > 0);
  assert.equal(Math.round(top + cellCount() * 100 + bottom), 100000);
  api.unmount();
  const writesAfterUnmount = nodes().length;
  clock.tick(500);
  assert.equal(nodes().length, writesAfterUnmount);
});

test('FlatList supports getItemLayout numColumns horizontal scrolling imperative scroll and end callbacks', async () => {
  const columned = mountTree(
    (createElement as any)(FlatList, {
      testID: 'columns',
      data: data(99),
      renderItem: renderCell,
      numColumns: 3,
      initialNumToRender: 4,
    }),
  );
  assert.equal(columned.nodes().filter((node) => /^cell-/.test(node.testID)).length, 12);
  columned.api.unmount();

  const ends: any[] = [];
  const ref = { current: null };
  const { api, nodes, tree } = mountTree(
    (createElement as any)(FlatList, {
      ref,
      testID: 'list',
      data: data(99),
      renderItem: renderCell,
      horizontal: true,
      initialNumToRender: 4,
      getItemLayout: (_, index) => ({ length: 100, offset: index * 100, index }),
      onEndReached: (event) => ends.push(event.distanceFromEnd),
      onEndReachedThreshold: 2,
    }),
  );
  assert.equal(nodes().filter((node) => /^cell-/.test(node.testID)).length, 4);
  assert.equal(api.layout.all().length, 3, 'getItemLayout rows do not need cell measurement');
  assert.ok(
    nodes().some((node) => /width:\d+px/.test(node.style)),
    'horizontal spacer uses width',
  );
  reportMeasurements(api, tree(), { horizontal: true, viewport: 300, length: 100 });
  assert.equal(ends.length, 0);
  const scroll = nodes().find((node) => node.type === 'scroll-view');
  const contentWidth = 99 * 100;
  api.dispatch(scroll.id, {
    type: 'scroll',
    timeStamp: 2,
    detail: { scrollTop: 0, scrollLeft: contentWidth - 350, scrollWidth: contentWidth, scrollHeight: 200 },
  });
  assert.equal(ends.length, 1);
  api.dispatch(scroll.id, {
    type: 'scroll',
    timeStamp: 3,
    detail: { scrollTop: 0, scrollLeft: contentWidth - 350, scrollWidth: contentWidth, scrollHeight: 200 },
  });
  assert.equal(ends.length, 1);

  (ref.current as any).scrollToIndex({ index: 50, animated: false, viewPosition: 0.5, viewOffset: 24 });
  await new Promise<void>((resolve) => setTimeout(() => resolve(), 0));
  const scrolled = nodes().find((node) => node.type === 'scroll-view');
  assert.equal(scrolled.attributes['scroll-left'], 4876);
  api.unmount();
});

test('getItemLayout offsets govern list spacers, visibility and scroll targets', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const ref = { current: null };
  const seen: any[] = [];
  const { api, nodes, tree } = mountTree(
    (createElement as any)(FlatList, {
      ref,
      data: data(20),
      renderItem: renderCell,
      initialNumToRender: 1,
      windowSize: 1,
      ListHeaderComponent: (createElement as any)(Text, { testID: 'header' }, 'header'),
      ItemSeparatorComponent: () => (createElement as any)(View, { style: { height: 20 } }),
      getItemLayout: (_, index) => ({ length: 40, offset: 10 + index * 60, index }),
      onViewableItemsChanged: ({ viewableItems }) => seen.push(viewableItems.map(({ item }) => item)),
    }),
  );
  t.after(() => api.unmount());
  const scroll = () => nodes().find((node) => node.type === 'scroll-view');
  const cellIds = () =>
    nodes()
      .filter(({ testID }) => /^cell-/.test(testID))
      .map(({ testID }) => testID);
  assert.equal(heightOf(scroll().children[1]), 10, 'reserve the first row offset');
  const header = parentMap(tree()).get(nodes().find(({ testID }) => testID === 'header'));
  runDiscreteWork(() => {
    api.layout.report(header.id, { left: 0, top: 0, width: 100, height: 20 });
    reportMeasurements(api, tree(), { viewport: 35 });
  });

  api.dispatch(scroll().id, { type: 'scroll', timeStamp: 1, detail: { scrollTop: 210 } });
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.deepEqual(cellIds(), ['cell-3']);
  assert.deepEqual(seen.at(-1), [3]);
  assert.deepEqual(scroll().children.slice(1, -1).map(heightOf), [190, 60, 940]);

  (ref.current as any).scrollToIndex({ index: 7, animated: false });
  assert.equal(scroll().attributes['scroll-top'], 450);
});

test('scrollToItem aligns the actual row in a later section', async (t) => {
  const ref = { current: null };
  const { api, nodes, tree } = mountTree(
    (createElement as any)(SectionList, {
      ref,
      sections: [{ data: ['a', 'b'] }, { data: ['c', 'd'] }],
      renderItem: renderCell,
      getItemLayout: (_, index) => ({ length: 40, offset: index * 60, index }),
    }),
  );
  t.after(() => api.unmount());
  reportMeasurements(api, tree(), { viewport: 100 });
  await new Promise<void>((resolve) => setImmediate(resolve));

  (ref.current as any).scrollToItem({ item: 'd', animated: false, viewPosition: 0.5, viewOffset: 10 });
  assert.equal(nodes().find(({ type }) => type === 'scroll-view').attributes['scroll-top'], 140);
});

test('initialScrollIndex is applied when data arrives after an empty mount', async (t) => {
  function Probe(): any {
    const [items, setItems] = useState<any[]>([]);
    return (createElement as any)(
      View,
      null,
      (createElement as any)(Pressable, { testID: 'load', onPress: () => setItems(data(40)) }),
      (createElement as any)(FlatList, {
        data: items,
        renderItem: renderCell,
        initialScrollIndex: 12,
        initialNumToRender: 4,
        windowSize: 1,
        getItemLayout: (_, index) => ({ length: 100, offset: index * 100, index }),
      }),
    );
  }
  const { api, nodes } = mountTree((createElement as any)(Probe));
  t.after(() => api.unmount());
  await new Promise<void>((resolve) => setImmediate(resolve));
  api.dispatch(nodes().find(({ testID }) => testID === 'load').id, { type: 'tap', timeStamp: 1 });
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(nodes().find(({ type }) => type === 'scroll-view').attributes['scroll-top'], 1200);
  assert.ok(nodes().some(({ testID }) => testID === 'cell-12'));
});

test('only live row measurements inform estimated spacer sizes', async (t) => {
  function Probe(): any {
    const [items, setItems] = useState(['$header', 'b', 'c']);
    return (createElement as any)(
      View,
      null,
      (createElement as any)(Pressable, { testID: 'replace', onPress: () => setItems(['d', 'e', 'f']) }),
      (createElement as any)(FlatList, {
        data: items,
        keyExtractor: (item) => item,
        renderItem: renderCell,
        initialNumToRender: 1,
        windowSize: 1,
        updateCellsBatchingPeriod: 10_000,
      }),
    );
  }
  const { api, nodes, tree } = mountTree((createElement as any)(Probe));
  t.after(() => api.unmount());
  const cell = nodes().find(({ testID }) => testID === 'cell-$header');
  const row = parentMap(tree()).get(cell);
  api.layout.report(row.id, { left: 0, top: 0, width: 100, height: 200 });
  await new Promise<void>((resolve) => setImmediate(resolve));
  const bottomSpacer = () =>
    nodes()
      .find(({ type }) => type === 'scroll-view')
      .children.at(-2);
  assert.equal(heightOf(bottomSpacer()), 400);

  api.dispatch(nodes().find(({ testID }) => testID === 'replace').id, { type: 'tap', timeStamp: 1 });
  assert.equal(heightOf(bottomSpacer()), 100);
});

test('VirtualizedList uses one item lookup for the key and the rendered row', (t) => {
  let reads = 0;
  const { api, nodes } = mountTree(
    (createElement as any)(VirtualizedList, {
      data: ['a', 'b', 'c'],
      getItemCount: (items) => items.length,
      getItem: (items, index) => ({ label: items[index], lookup: ++reads }),
      keyExtractor: (item) => item.lookup,
      renderItem: ({ item, key }) => (createElement as any)(Text, null, `${item.label}:${item.lookup}:${key}`),
    }),
  );
  t.after(() => api.unmount());
  assert.equal(reads, 3);
  assert.deepEqual(
    nodes()
      .filter(({ type }) => type === '#text')
      .map(({ text }) => text),
    ['a:1:1', 'b:2:2', 'c:3:3'],
  );
});

test('switching list axes uses the viewport and scroll position of the active axis', async (t) => {
  const ref = { current: null };
  function Probe(): any {
    const [horizontal, setHorizontal] = useState(false);
    return (createElement as any)(
      View,
      null,
      (createElement as any)(Pressable, { testID: 'rotate', onPress: () => setHorizontal(true) }),
      (createElement as any)(FlatList, {
        ref,
        horizontal,
        data: data(50),
        renderItem: renderCell,
        initialNumToRender: 1,
        windowSize: 1,
        updateCellsBatchingPeriod: 10_000,
      }),
    );
  }
  const { api, nodes, tree } = mountTree((createElement as any)(Probe));
  t.after(() => api.unmount());
  const scroll = () => nodes().find(({ type }) => type === 'scroll-view');
  api.layout.report(scroll().id, { left: 0, top: 0, width: 120, height: 60 });
  const cell = nodes().find(({ testID }) => testID === 'cell-0');
  api.layout.report(parentMap(tree()).get(cell).id, { left: 0, top: 0, width: 120, height: 30 });
  await new Promise<void>((resolve) => setImmediate(resolve));
  api.dispatch(scroll().id, { type: 'scroll', timeStamp: 1, detail: { scrollLeft: 0, scrollTop: 900 } });
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.ok(nodes().some(({ testID }) => testID === 'cell-30'));

  api.dispatch(nodes().find(({ testID }) => testID === 'rotate').id, { type: 'tap', timeStamp: 2 });
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(scroll().attributes['scroll-x'], true);
  assert.ok(nodes().some(({ testID }) => testID === 'cell-0'));
  (ref.current as any).scrollToIndex({ index: 4, viewPosition: 0.5, animated: false });
  assert.equal(scroll().attributes['scroll-left'], 165);
});

test('multi-column and section rows retain separate measurements for delimiter-containing keys', async (t) => {
  for (const kind of ['columns', 'sections']) {
    const ref = { current: null };
    const props = { ref, keyExtractor: (id) => id, renderItem: renderCell };
    const element =
      kind === 'columns'
        ? (createElement as any)(FlatList, { ...props, numColumns: 2, data: ['a|b', 'c', 'a', 'b|c'] })
        : (createElement as any)(SectionList, {
            ...props,
            sections: [
              { key: 'a:item:b', data: ['c'] },
              { key: 'a', data: ['b:item:c'] },
            ],
          });
    const { api, nodes } = mountTree(element);
    t.after(() => api.unmount());
    const scroll = () => nodes().find(({ type }) => type === 'scroll-view');
    const [first, second] = scroll().children.slice(1, -1);
    api.layout.report(first.id, { left: 0, top: 0, width: 100, height: 20 });
    api.layout.report(second.id, { left: 0, top: 20, width: 100, height: 100 });
    await new Promise<void>((resolve) => setImmediate(resolve));

    (ref.current as any).scrollToItem({ item: kind === 'columns' ? 'a' : 'b:item:c', animated: false });
    assert.equal(scroll().attributes['scroll-top'], 20, kind);
  }
});

test('FlatList viewability and content-length rearming work', async () => {
  const viewable: any[] = [];
  const ends: any[] = [];
  function Probe(): any {
    const [items, setItems] = useState(900);
    return (createElement as any)(
      View,
      null,
      (createElement as any)(
        Pressable,
        { testID: 'grow', onPress: () => setItems(1000) },
        (createElement as any)(Text, null, 'grow'),
      ),
      (createElement as any)(FlatList, {
        testID: 'list',
        data: data(items),
        renderItem: renderCell,
        initialNumToRender: 10,
        getItemLayout: (_, index) => ({ length: 100, offset: index * 100, index }),
        onViewableItemsChanged: (event) => viewable.push(event),
        viewabilityConfig: { itemVisiblePercentThreshold: 50 },
        onEndReached: () => ends.push(items),
      }),
    );
  }
  const { api, nodes, tree } = mountTree((createElement as any)(Probe));
  await new Promise<void>((resolve) => setTimeout(() => resolve(), 0));
  assert.ok(viewable.length > 0);
  assert.ok(viewable[0].viewableItems.length > 0);
  assert.ok(viewable[0].changed.length > 0);
  assert.ok(
    viewable[0].changed.every((entry) => typeof entry.key === 'string' && typeof entry.isViewable === 'boolean'),
  );
  reportMeasurements(api, tree(), { viewport: 300, length: 100 });
  const scroll = nodes()
    .filter((node) => node.type === 'scroll-view')
    .at(-1);
  api.dispatch(scroll.id, {
    type: 'scroll',
    timeStamp: 4,
    detail: { scrollTop: 89900 - 300, scrollLeft: 0, scrollWidth: 375, scrollHeight: 90000 },
  });
  assert.deepEqual(ends, [900]);
  const grow = find(tree()[0], 'grow');
  api.dispatch(grow.id, { type: 'tap', timeStamp: 5, detail: {} });
  await new Promise<void>((resolve) => setTimeout(() => resolve(), 0));
  api.dispatch(scroll.id, {
    type: 'scroll',
    timeStamp: 6,
    detail: { scrollTop: 89900 - 300, scrollLeft: 0, scrollWidth: 375, scrollHeight: 100000 },
  });
  api.dispatch(scroll.id, {
    type: 'scroll',
    timeStamp: 7,
    detail: { scrollTop: 99900 - 300, scrollLeft: 0, scrollWidth: 375, scrollHeight: 100000 },
  });
  assert.deepEqual(ends, [900, 1000]);
  api.unmount();
});

test('FlatList viewability survives callback state updates and tracks later changes', async (t) => {
  const events: any[] = [];
  const settle = async () => {
    await new Promise<void>((resolve) => setTimeout(() => resolve(), 0));
    await new Promise<void>((resolve) => setTimeout(() => resolve(), 0));
  };
  function Probe(): any {
    const [items, setItems] = useState([0, 1, 2, 3]);
    const [visible, setVisible] = useState<any[]>([]);
    const [version, setVersion] = useState(0);
    const [threshold, setThreshold] = useState(25);
    return (createElement as any)(
      View,
      null,
      (createElement as any)(
        Pressable,
        { testID: 'rerender', onPress: () => setVersion((value) => value + 1) },
        (createElement as any)(Text, null, 'rerender'),
      ),
      (createElement as any)(
        Pressable,
        { testID: 'insert', onPress: () => setItems((current) => [42, ...current]) },
        (createElement as any)(Text, null, 'insert'),
      ),
      (createElement as any)(
        Pressable,
        { testID: 'remove', onPress: () => setItems((current) => current.filter((item) => item !== 0)) },
        (createElement as any)(Text, null, 'remove'),
      ),
      (createElement as any)(
        Pressable,
        { testID: 'threshold', onPress: () => setThreshold((value) => (value === 25 ? 50 : 25)) },
        (createElement as any)(Text, null, 'threshold'),
      ),
      (createElement as any)(
        Text,
        { testID: 'visible' },
        visible.length ? visible.map((entry) => entry.item).join(',') : 'none',
      ),
      (createElement as any)(FlatList, {
        data: items,
        renderItem: renderCell,
        keyExtractor: (item) => String(item),
        windowSize: 1,
        getItemLayout: (_, index) => ({ length: 1000, offset: index * 1000, index }),
        viewabilityConfig: { itemVisiblePercentThreshold: threshold },
        onViewableItemsChanged: (event) => {
          events.push({ ...event, version });
          // Bound the broken implementation's feedback loop so the regression fails promptly.
          if (events.length <= 10) setVisible(event.viewableItems);
        },
      }),
    );
  }
  const { api, nodes, tree } = mountTree((createElement as any)(Probe));
  t.after(() => api.unmount());
  const visibleText = () => find(tree()[0], 'visible').children[0].text;
  const changes = (event) => event.changed.map((entry) => [entry.item, entry.isViewable]);
  const press = (testID, timeStamp) => api.dispatch(find(tree()[0], testID).id, { type: 'tap', timeStamp, detail: {} });
  await settle();
  assert.equal(events.length, 1);
  assert.deepEqual(changes(events[0]), [[0, true]]);
  assert.equal(visibleText(), '0', 'the callback updated state');

  const scroll = nodes().find((node) => node.type === 'scroll-view');
  api.layout.report(scroll.id, { left: 0, top: 0, width: 375, height: 400 });
  press('rerender', 1);
  await settle();
  assert.equal(events.length, 1, 'a new callback and unchanged visibility do not notify again');

  const scrollTo = (timeStamp) =>
    api.dispatch(scroll.id, {
      type: 'scroll',
      timeStamp,
      detail: { scrollTop: 1000, scrollLeft: 0, scrollWidth: 375, scrollHeight: 4000 },
    });
  scrollTo(2);
  await settle();
  assert.equal(events.length, 2);
  assert.equal(events[1].version, 1, 'the latest callback is invoked');
  assert.deepEqual(changes(events[1]), [
    [0, false],
    [1, true],
  ]);
  assert.deepEqual(
    events[1].viewableItems.map((entry) => entry.item),
    [1],
  );
  assert.equal(visibleText(), '1');
  scrollTo(3);
  await settle();
  assert.equal(events.length, 2, 'an unchanged scroll does not notify again');

  press('threshold', 4);
  await settle();
  assert.equal(events.length, 3);
  assert.deepEqual(changes(events[2]), [[1, false]]);
  assert.equal(visibleText(), 'none');
  press('threshold', 5);
  await settle();
  assert.equal(events.length, 4);
  assert.deepEqual(changes(events[3]), [[1, true]]);

  press('insert', 6);
  await settle();
  assert.equal(events.length, 5);
  assert.deepEqual(changes(events[4]), [
    [0, true],
    [1, false],
  ]);
  assert.deepEqual(
    events[4].viewableItems.map((entry) => entry.item),
    [0],
  );
  assert.equal(visibleText(), '0');
  press('rerender', 7);
  await settle();
  assert.equal(events.length, 5);
  press('remove', 8);
  await settle();
  assert.equal(events.length, 6);
  assert.deepEqual(changes(events[5]), [
    [1, true],
    [0, false],
  ]);
  assert.equal(visibleText(), '1');
});

test('viewability callback pairs retain independent tracking when reordered', async (t) => {
  const half: any[] = [];
  const full: any[] = [];
  const standalone: any[] = [];
  const pairs = [
    { viewabilityConfig: { itemVisiblePercentThreshold: 50 }, onViewableItemsChanged: (event) => half.push(event) },
    { viewabilityConfig: { itemVisiblePercentThreshold: 100 }, onViewableItemsChanged: (event) => full.push(event) },
  ];
  const settle = async () => {
    await new Promise<void>((resolve) => setTimeout(() => resolve(), 0));
    await new Promise<void>((resolve) => setTimeout(() => resolve(), 0));
  };
  function Probe(): any {
    const [reversed, setReversed] = useState(false);
    return (createElement as any)(
      View,
      null,
      (createElement as any)(
        Pressable,
        { testID: 'reverse', onPress: () => setReversed((value) => !value) },
        (createElement as any)(Text, null, 'reverse'),
      ),
      (createElement as any)(FlatList, {
        data: data(4),
        renderItem: renderCell,
        windowSize: 1,
        getItemLayout: (_, index) => ({ length: 100, offset: index * 100, index }),
        viewabilityConfigCallbackPairs: reversed ? [pairs[1], pairs[0]] : pairs,
        onViewableItemsChanged: (event) => standalone.push(event),
      }),
    );
  }
  const { api, nodes, tree } = mountTree((createElement as any)(Probe));
  t.after(() => api.unmount());
  await settle();
  const scroll = nodes().find((node) => node.type === 'scroll-view');
  api.layout.report(scroll.id, { left: 0, top: 0, width: 375, height: 150 });
  await settle();
  assert.deepEqual(
    half.at(-1).viewableItems.map((entry) => entry.item),
    [0, 1],
  );
  assert.deepEqual(
    full.at(-1).viewableItems.map((entry) => entry.item),
    [0],
  );
  half.length = 0;
  full.length = 0;

  const reverse = (timeStamp) => api.dispatch(find(tree()[0], 'reverse').id, { type: 'tap', timeStamp, detail: {} });
  const scrollTo = (scrollTop, timeStamp) =>
    api.dispatch(scroll.id, {
      type: 'scroll',
      timeStamp,
      detail: { scrollTop, scrollLeft: 0, scrollWidth: 375, scrollHeight: 400 },
    });
  const changes = (event) => event.changed.map((entry) => [entry.item, entry.isViewable]);
  reverse(1);
  await settle();
  assert.equal(half.length, 0);
  assert.equal(full.length, 0);

  scrollTo(50, 2);
  await settle();
  assert.equal(half.length, 0);
  assert.equal(full.length, 1);
  assert.deepEqual(changes(full[0]), [
    [0, false],
    [1, true],
  ]);
  assert.deepEqual(
    full[0].viewableItems.map((entry) => entry.item),
    [1],
  );

  scrollTo(100, 3);
  await settle();
  assert.equal(half.length, 1);
  assert.deepEqual(changes(half[0]), [
    [0, false],
    [2, true],
  ]);
  assert.deepEqual(
    half[0].viewableItems.map((entry) => entry.item),
    [1, 2],
  );
  assert.equal(full.length, 1);
  reverse(4);
  await settle();
  assert.equal(half.length, 1);
  assert.equal(full.length, 1);
  assert.equal(standalone.length, 0, 'callback pairs take precedence over the standalone callback');
});

test('SectionList windows in order and lists render empty slots', () => {
  const sections = [
    { key: 'a', title: 'A', data: ['a1', 'a2'] },
    { key: 'b', title: 'B', data: ['b1'] },
  ];
  const sectionText: any[] = [];
  const { api, nodes } = mountTree(
    (createElement as any)(SectionList, {
      testID: 'sections',
      sections,
      renderItem: ({ item }) => (createElement as any)(Text, { testID: `item-${item}` }, item),
      renderSectionHeader: ({ section }) =>
        (createElement as any)(Text, { testID: `header-${section.key}` }, section.title),
      renderSectionFooter: ({ section }) =>
        (createElement as any)(Text, { testID: `footer-${section.key}` }, `end ${section.key}`),
      keyExtractor: (item) => item,
    }),
  );
  for (const node of nodes()) if (/^(header|item|footer)-/.test(node.testID)) sectionText.push(node.testID);
  assert.deepEqual(sectionText, ['header-a', 'item-a1', 'item-a2', 'footer-a', 'header-b', 'item-b1', 'footer-b']);
  api.unmount();

  const empty = mountTree(
    (createElement as any)(FlatList, {
      testID: 'empty-list',
      data: [],
      renderItem: renderCell,
      ListHeaderComponent: () => (createElement as any)(Text, { testID: 'empty-header' }, 'header'),
      ListEmptyComponent: () => (createElement as any)(Text, { testID: 'empty-body' }, 'empty'),
      ListFooterComponent: () => (createElement as any)(Text, { testID: 'empty-footer' }, 'footer'),
    }),
  );
  assert.ok(find(empty.tree()[0], 'empty-header'));
  assert.ok(find(empty.tree()[0], 'empty-body'));
  assert.ok(find(empty.tree()[0], 'empty-footer'));
  empty.api.unmount();
});
