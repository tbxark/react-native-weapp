import assert from 'node:assert/strict';
import { createElement, useState } from 'react';
import { test } from 'node:test';
import { FlatList, SectionList } from '../src/lists.js';
import { Pressable, Text, View } from '../src/primitives.js';
import { mount } from '../src/renderer.js';

function flatten(node, out = []) {
  out.push(node);
  for (const child of node.children ?? []) flatten(child, out);
  return out;
}

function mountTree(element) {
  let tree = [];
  const api = mount(element, (next) => { tree = next; });
  return { api, nodes: () => tree.flatMap((node) => flatten(node)), tree: () => tree };
}

function find(node, testID) {
  if (node.testID === testID) return node;
  for (const child of node.children ?? []) {
    const found = find(child, testID);
    if (found) return found;
  }
  return null;
}

function parentMap(nodes) {
  const map = new Map();
  const walk = (node, parent) => {
    map.set(node, parent);
    for (const child of node.children ?? []) walk(child, node);
  };
  for (const node of nodes) if (!map.has(node)) walk(node, null);
  return map;
}

function reportMeasurements(api, root, { viewport = 300, length = 100, horizontal = false } = {}) {
  const nodes = root.flatMap((node) => flatten(node));
  const scroll = nodes.find((node) => node.type === 'scroll-view');
  api.layout.report(scroll.id, horizontal
    ? { left: 0, top: 0, width: viewport, height: 200 }
    : { left: 0, top: 0, width: 375, height: viewport });
  const parents = parentMap(root);
  for (const node of nodes.filter((entry) => /^cell-/.test(entry.testID))) {
    const cell = parents.get(node);
    api.layout.report(cell.id, horizontal
      ? { left: 0, top: 0, width: length, height: 50 }
      : { left: 0, top: 0, width: 375, height: length });
  }
}

const data = (count) => Array.from({ length: count }, (_, index) => index);
const renderCell = ({ item }) => createElement(View, { testID: `cell-${item}` }, createElement(Text, null, String(item)));
const heightOf = (node) => Number(/(?:^|;)height:([\d.]+)px/.exec(node.style)?.[1] ?? 0);
const widthOf = (node) => Number(/(?:^|;)width:([\d.]+)px/.exec(node.style)?.[1] ?? 0);

test('FlatList windows rows with spacers measurements batching and scroll movement', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const clock = t.mock.timers;
  const { api, nodes, tree } = mountTree(createElement(FlatList, {
    testID: 'list', data: data(1000), renderItem: renderCell,
    initialNumToRender: 10, windowSize: 21, maxToRenderPerBatch: 10, updateCellsBatchingPeriod: 50,
  }));
  const cellCount = () => nodes().filter((node) => /^cell-/.test(node.testID)).length;
  assert.equal(cellCount(), 10);
  assert.match(nodes().at(-2).style, /height:49500px/);

  reportMeasurements(api, tree());
  clock.tick(10);
  for (let index = 0; index < 10; index += 1) await new Promise((resolve) => queueMicrotask(resolve));
  clock.tick(50);
  for (let index = 0; index < 10; index += 1) await new Promise((resolve) => queueMicrotask(resolve));
  const grown = cellCount();
  assert.ok(grown > 10 && grown <= 20, `expected one batch, got ${grown}`);
  const stableBefore = find(tree()[0], 'cell-0');
  const scroll = nodes().find((node) => node.type === 'scroll-view');
  api.dispatch(scroll.id, { type: 'scroll', timeStamp: 1, detail: { scrollTop: 500, scrollLeft: 0, scrollWidth: 375, scrollHeight: 100000 } });
  assert.equal(find(tree()[0], 'cell-0'), stableBefore);

  api.dispatch(scroll.id, { type: 'scroll', timeStamp: 2, detail: { scrollTop: 10000, scrollLeft: 0, scrollWidth: 375, scrollHeight: 100000 } });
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
  const columned = mountTree(createElement(FlatList, {
    testID: 'columns', data: data(99), renderItem: renderCell, numColumns: 3, initialNumToRender: 4,
  }));
  assert.equal(columned.nodes().filter((node) => /^cell-/.test(node.testID)).length, 12);
  columned.api.unmount();

  const ends = [];
  const ref = { current: null };
  const { api, nodes, tree } = mountTree(createElement(FlatList, {
    ref,
    testID: 'list',
    data: data(99),
    renderItem: renderCell,
    horizontal: true,
    initialNumToRender: 4,
    getItemLayout: (_, index) => ({ length: 100, offset: index * 100, index }),
    onEndReached: (event) => ends.push(event.distanceFromEnd),
    onEndReachedThreshold: 2,
  }));
  assert.equal(nodes().filter((node) => /^cell-/.test(node.testID)).length, 4);
  assert.equal(api.layout.all().length, 3, 'getItemLayout rows do not need cell measurement');
  assert.ok(nodes().some((node) => /width:\d+px/.test(node.style)), 'horizontal spacer uses width');
  reportMeasurements(api, tree(), { horizontal: true, viewport: 300, length: 100 });
  assert.equal(ends.length, 0);
  const scroll = nodes().find((node) => node.type === 'scroll-view');
  const contentWidth = 99 * 100;
  api.dispatch(scroll.id, { type: 'scroll', timeStamp: 2, detail: { scrollTop: 0, scrollLeft: contentWidth - 350, scrollWidth: contentWidth, scrollHeight: 200 } });
  assert.equal(ends.length, 1);
  api.dispatch(scroll.id, { type: 'scroll', timeStamp: 3, detail: { scrollTop: 0, scrollLeft: contentWidth - 350, scrollWidth: contentWidth, scrollHeight: 200 } });
  assert.equal(ends.length, 1);

  ref.current.scrollToIndex({ index: 50, animated: false });
  await new Promise((resolve) => setTimeout(resolve, 0));
  const scrolled = nodes().find((node) => node.type === 'scroll-view');
  assert.ok(Number(scrolled.attributes['scroll-left']) > 0);
  api.unmount();
});

test('FlatList viewability and content-length rearming work', async () => {
  const viewable = [];
  const ends = [];
  function Probe() {
    const [items, setItems] = useState(900);
    return createElement(View, null,
      createElement(Pressable, { testID: 'grow', onPress: () => setItems(1000) }, createElement(Text, null, 'grow')),
      createElement(FlatList, {
        testID: 'list', data: data(items), renderItem: renderCell, initialNumToRender: 10,
        getItemLayout: (_, index) => ({ length: 100, offset: index * 100, index }),
        onViewableItemsChanged: (event) => viewable.push(event),
        viewabilityConfig: { itemVisiblePercentThreshold: 50 },
        onEndReached: () => ends.push(items),
      }));
  }
  const { api, nodes, tree } = mountTree(createElement(Probe));
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.ok(viewable.length > 0);
  assert.ok(viewable[0].viewableItems.length > 0);
  assert.ok(viewable[0].changed.length > 0);
  assert.ok(viewable[0].changed.every((entry) => typeof entry.key === 'string' && typeof entry.isViewable === 'boolean'));
  reportMeasurements(api, tree(), { viewport: 300, length: 100 });
  const scroll = nodes().filter((node) => node.type === 'scroll-view').at(-1);
  api.dispatch(scroll.id, { type: 'scroll', timeStamp: 4, detail: { scrollTop: 89900 - 300, scrollLeft: 0, scrollWidth: 375, scrollHeight: 90000 } });
  assert.deepEqual(ends, [900]);
  const grow = find(tree()[0], 'grow');
  api.dispatch(grow.id, { type: 'tap', timeStamp: 5, detail: {} });
  await new Promise((resolve) => setTimeout(resolve, 0));
  api.dispatch(scroll.id, { type: 'scroll', timeStamp: 6, detail: { scrollTop: 89900 - 300, scrollLeft: 0, scrollWidth: 375, scrollHeight: 100000 } });
  api.dispatch(scroll.id, { type: 'scroll', timeStamp: 7, detail: { scrollTop: 99900 - 300, scrollLeft: 0, scrollWidth: 375, scrollHeight: 100000 } });
  assert.deepEqual(ends, [900, 1000]);
  api.unmount();
});

test('SectionList windows in order and lists render empty slots', () => {
  const sections = [
    { key: 'a', title: 'A', data: ['a1', 'a2'] },
    { key: 'b', title: 'B', data: ['b1'] },
  ];
  const sectionText = [];
  const { api, nodes } = mountTree(createElement(SectionList, {
    testID: 'sections',
    sections,
    renderItem: ({ item }) => createElement(Text, { testID: `item-${item}` }, item),
    renderSectionHeader: ({ section }) => createElement(Text, { testID: `header-${section.key}` }, section.title),
    renderSectionFooter: ({ section }) => createElement(Text, { testID: `footer-${section.key}` }, `end ${section.key}`),
    keyExtractor: (item) => item,
  }));
  for (const node of nodes()) if (/^(header|item|footer)-/.test(node.testID)) sectionText.push(node.testID);
  assert.deepEqual(sectionText, ['header-a', 'item-a1', 'item-a2', 'footer-a', 'header-b', 'item-b1', 'footer-b']);
  api.unmount();

  const empty = mountTree(createElement(FlatList, {
    testID: 'empty-list', data: [], renderItem: renderCell,
    ListHeaderComponent: () => createElement(Text, { testID: 'empty-header' }, 'header'),
    ListEmptyComponent: () => createElement(Text, { testID: 'empty-body' }, 'empty'),
    ListFooterComponent: () => createElement(Text, { testID: 'empty-footer' }, 'footer'),
  }));
  assert.ok(find(empty.tree()[0], 'empty-header'));
  assert.ok(find(empty.tree()[0], 'empty-body'));
  assert.ok(find(empty.tree()[0], 'empty-footer'));
  empty.api.unmount();
});
