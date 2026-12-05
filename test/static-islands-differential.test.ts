import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement, useState } from 'react';
import { View, Text, Pressable } from '../packages/components/src/components/primitives.js';
import { mount, runDiscreteWork } from '../packages/runtime/src/runtime/renderer.js';
import { markStaticIsland } from '../packages/runtime/src/runtime/static-islands.js';
import { diffTree } from '../packages/runtime/src/runtime/diff.js';

const shape = {
  version: 1,
  id: 's123',
  nodes: [
    { path: [], type: 'view', slot: 0 },
    { path: [0], type: 'text', slot: 1 },
    { path: [0, 0], type: '#text', slot: 2 },
  ],
};

function canonicalTree(nodes: any[]): any[] {
  return nodes.map((node) => {
    const out: any = { ...node };
    if (out.testID === '') delete out.testID;
    if (out.text === '') delete out.text;
    if (out.style === '') delete out.style;
    if (out.cls === '') delete out.cls;
    if (out.hidden === false) delete out.hidden;
    if (Array.isArray(out.children)) {
      if (out.children.length === 0) delete out.children;
      else out.children = canonicalTree(out.children);
    }
    return out;
  });
}

function patchTree(previous?, next?): any {
  const data = { tree: structuredClone(previous) };
  for (const [path, value] of Object.entries<any>(diffTree(previous, next, 'tree'))) {
    const parts = path.replace(/\[(\d+)\]/g, '.$1').split('.');
    let target = data;
    for (const part of parts.slice(0, -1)) target = target[part];
    target[parts.at(-1)!] = structuredClone(value);
  }
  assert.deepEqual(canonicalTree(data.tree), canonicalTree(next));
}

function normalizedNode(node?, segments?): any {
  if (node.shape) {
    function expand(path?): any {
      const descriptor: any = shape.nodes.find(
        (item) => item.path.length === path.length && item.path.every((value, i) => value === path[i]),
      );
      const slot = node.slots[descriptor.slot];
      const children = shape.nodes.filter(
        (item) => item.path.length === path.length + 1 && path.every((value, i) => item.path[i] === value),
      );
      return {
        type: descriptor.type,
        testID: slot.testID ?? '',
        text: slot.text ?? '',
        style: slot.style ?? '',
        cls: (slot.cls ?? '').replace(/rn-l\d+/g, 'rn-l'),
        hidden: false,
        attributes: {},
        children: children.map((child) => expand(child.path)),
      };
    }
    return expand([]);
  }
  const children = node.segment ? segments.get(node.id) : node.children;
  return {
    type: node.type,
    testID: node.testID ?? '',
    text: node.text ?? '',
    style: node.style ?? '',
    cls: (node.cls ?? '').replace(/rn-l\d+/g, 'rn-l'),
    hidden: Boolean(node.hidden),
    attributes: node.attributes ?? {},
    children: (children ?? []).map((child) => normalizedNode(child, segments)),
  };
}

function find(nodes?, testID?): any {
  for (const node of nodes) {
    if (node.testID === testID) return node;
    const found = find(node.children ?? [], testID);
    if (found) return found;
  }
}

function createCase(optimized?): any {
  let setItems;
  let setValue;
  let setWidth;
  let last;
  const presses: any[] = [];
  const layouts: any[] = [];
  function Screen(): any {
    const [items, updateItems] = useState(['a', 'b']);
    const [value, updateValue] = useState('initial');
    const [width, updateWidth] = useState(120);
    setItems = updateItems;
    setValue = updateValue;
    setWidth = updateWidth;
    let content = (createElement as any)(
      'view',
      { testID: 'list' },
      items.map((item) => {
        const text = typeof value === 'string' ? `${item}:${value}` : value;
        const element = (createElement as any)(View, { style: { width } }, (createElement as any)(Text, null, text));
        return (createElement as any)(
          Pressable,
          {
            key: item,
            testID: `row-${item}`,
            onPress: () => presses.push(item),
            onLayout: (event) => layouts.push([item, event.nativeEvent.layout.width]),
          },
          optimized ? markStaticIsland(element, shape) : element,
        );
      }),
    );
    for (let i = 0; i < 15; i++) content = (createElement as any)('view', null, content);
    return (createElement as any)('view', null, content);
  }
  const api = mount((createElement as any)(Screen), (tree, segments) => {
    const next = {
      tree: structuredClone(tree),
      segments: new Map([...segments].map(([id, nodes]) => [id, structuredClone(nodes)])),
    };
    if (last) {
      patchTree(last.tree, next.tree);
      for (const [id, nodes] of next.segments) {
        if (last.segments.has(id)) patchTree(last.segments.get(id), nodes);
      }
    }
    last = next;
  });
  return {
    api,
    presses,
    layouts,
    updateItems: (items) => runDiscreteWork(() => setItems(items)),
    updateValue: (value) => runDiscreteWork(() => setValue(value)),
    updateWidth: (width) => runDiscreteWork(() => setWidth(width)),
    tree: () => last.tree.map((node) => normalizedNode(node, last.segments)),
    row: (name) => {
      for (const nodes of last.segments.values()) {
        const node = find(nodes, `row-${name}`);
        if (node) return node;
      }
    },
  };
}

test('baseline and static islands preserve observable output through updates and segment reordering', () => {
  const baseline = createCase(false);
  const optimized = createCase(true);
  const compare = () => assert.deepEqual(optimized.tree(), baseline.tree());
  try {
    compare();
    for (const value of ['changed', null, ['left', 'right'], 2026, 'restored']) {
      baseline.updateValue(value);
      optimized.updateValue(value);
      compare();
    }
    baseline.updateWidth(220);
    optimized.updateWidth(220);
    compare();
    for (const items of [
      ['b', 'a'],
      ['b', 'c', 'a'],
      ['c', 'b'],
    ]) {
      baseline.updateItems(items);
      optimized.updateItems(items);
      compare();
      for (const item of items) {
        const first = baseline.row(item);
        const second = optimized.row(item);
        assert.ok(first && second);
        const firstLayout = baseline.api.layout.all().find((entry) => entry.id === first.id);
        const secondLayout = optimized.api.layout.all().find((entry) => entry.id === second.id);
        assert.ok(firstLayout.owner && secondLayout.owner);
      }
    }
    for (const current of [baseline, optimized]) {
      const row = current.row('c');
      current.api.layout.report(row.id, { width: 88, height: 40, left: 0, top: 0 });
      current.api.dispatch(row.id, { type: 'tap', timeStamp: 1, currentTarget: { dataset: {} } });
    }
    assert.deepEqual(optimized.layouts, baseline.layouts);
    assert.deepEqual(optimized.presses, baseline.presses);
  } finally {
    baseline.api.unmount();
    optimized.api.unmount();
  }
});
