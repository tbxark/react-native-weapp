import test from 'node:test';
import assert from 'node:assert/strict';
import { cloneElement, createElement, useState } from 'react';
import { View, Text, Pressable } from '../packages/components/src/components/primitives.js';
import { mount, runDiscreteWork } from '../packages/runtime/src/runtime/renderer.js';
import { markStaticIsland } from '../packages/runtime/src/runtime/static-islands.js';
import { diffTree } from '../packages/runtime/src/runtime/diff.js';
import { templatesSource } from '../packages/cli/src/build/template.js';

const shape = {
  version: 1,
  id: 's123',
  nodes: [
    { path: [], type: 'view', slot: 0 },
    { path: [0], type: 'text', slot: 1 },
    { path: [0, 0], type: '#text', slot: 2 },
  ],
};

function island(value?, style?): any {
  return markStaticIsland((createElement as any)(View, { style }, (createElement as any)(Text, null, value)), shape);
}

function applyPatch(tree?, patch?): any {
  const data = { tree: structuredClone(tree) };
  for (const [path, value] of Object.entries<any>(patch)) {
    const parts = path.replace(/\[(\d+)\]/g, '.$1').split('.');
    let target = data;
    for (const part of parts.slice(0, -1)) target = target[part];
    target[parts.at(-1)!] = structuredClone(value);
  }
  return data.tree;
}

test('static island metadata preserves React element props and cloned elements fall back', () => {
  const element = (createElement as any)(View, null, (createElement as any)(Text, null, 'hello'));
  const props = element.props;
  assert.equal(markStaticIsland(element, shape), element);
  assert.equal(element.props, props);
  assert.deepEqual(Object.keys(props), ['children']);
  const trees: any[] = [];
  const root = mount((createElement as any)(View, null, element, cloneElement(element)), (tree) => trees.push(tree));
  assert.equal(trees[0][0].children[0].shape, shape.id);
  assert.equal(trees[0][0].children[1].shape, undefined);
  root.unmount();
});

test('island updates, non-text fallbacks and shape restoration apply complete patches', () => {
  const commits: any[] = [];
  let setValue;
  let setStyle;
  function App(): any {
    const [value, updateValue] = useState('hello');
    const [style, updateStyle] = useState({ width: 10 });
    setValue = updateValue;
    setStyle = updateStyle;
    return island(value, style);
  }
  const root = mount((createElement as any)(App), (tree) => commits.push(tree));
  assert.equal(commits[0][0].shape, shape.id);
  assert.equal(commits[0][0].slots[2].text, 'hello');
  runDiscreteWork(() => setValue('updated'));
  assert.equal(commits[1][0].slots[2].text, 'updated');
  const textPatch = diffTree(commits[0], commits[1], 'tree');
  assert.deepEqual(applyPatch(commits[0], textPatch), commits[1]);
  assert.ok(Object.keys(textPatch).some((path) => path.endsWith('.slots[2].text')));
  runDiscreteWork(() => setStyle({ width: 20 }));
  assert.match(commits[2][0].slots[0].style, /width:20px/);
  assert.deepEqual(applyPatch(commits[1], diffTree(commits[1], commits[2], 'tree')), commits[2]);
  for (const value of [null, '', false, ['one'], (createElement as any)(() => 'one')]) {
    const before = commits.at(-1);
    runDiscreteWork(() => setValue(value));
    const after = commits.at(-1);
    assert.equal(after[0].shape, undefined);
    assert.deepEqual(applyPatch(before, diffTree(before, after, 'tree')), after);
  }
  const before = commits.at(-1);
  runDiscreteWork(() => setValue(42));
  const after = commits.at(-1);
  assert.equal(after[0].shape, shape.id);
  assert.equal(after[0].slots[2].text, '42');
  assert.deepEqual(applyPatch(before, diffTree(before, after, 'tree')), after);
  root.unmount();
});

test('islands do not cross segment depth or text ancestry', () => {
  let tree;
  const tooDeep = Array.from({ length: 14 }).reduce(
    (child) => (createElement as any)(View, null, child),
    island('deep'),
  );
  const root = mount(tooDeep, (next) => {
    tree = next;
  });
  let current = tree[0];
  for (let index = 0; index < 14; index++) current = current.children[0];
  assert.equal(current.shape, undefined);
  root.unmount();

  const nested = mount((createElement as any)(Text, null, island('nested')), (next) => {
    tree = next;
  });
  assert.equal(tree[0].children[0].shape, undefined);
  nested.unmount();
});

test('text ancestry remains in effect across segment boundaries', () => {
  let content = island('nested');
  for (let i = 0; i < 15; i++) content = (createElement as any)(View, null, content);
  let segments;
  const root = mount((createElement as any)(Text, null, content), (_tree, next) => {
    segments = new Map(next);
  });
  assert.equal(segments.size, 1);
  const [children] = segments.values();
  assert.equal(children[0].shape, undefined);
  root.unmount();
});

test('multiple keyed islands preserve identity across updates and reordering', () => {
  let setItems;
  const commits: any[] = [];
  function App(): any {
    const [items, update] = useState(['one', 'two']);
    setItems = update;
    return (createElement as any)(
      View,
      null,
      items.map((item) => (createElement as any)(View, { key: item }, island(item))),
    );
  }
  const root = mount((createElement as any)(App), (tree) => commits.push(tree));
  const ids = commits[0][0].children.map((wrapper) => wrapper.children[0].id);
  assert.notEqual(ids[0], ids[1]);
  runDiscreteWork(() => setItems(['two', 'one', 'three']));
  const previous = commits[0];
  const next = commits[1];
  assert.deepEqual(
    next[0].children.map((wrapper) => wrapper.children[0].slots[2].text),
    ['two', 'one', 'three'],
  );
  assert.deepEqual(
    next[0].children.slice(0, 2).map((wrapper) => wrapper.children[0].id),
    ids.toReversed(),
  );
  assert.deepEqual(applyPatch(previous, diffTree(previous, next, 'tree')), next);
  root.unmount();
});

test('segment islands retain independent owner and ancestor event behavior', () => {
  let commits;
  let presses = 0;
  let content = island('segment');
  for (let i = 0; i < 15; i++) content = (createElement as any)(View, null, content);
  const root = mount((createElement as any)(Pressable, { onPress: () => presses++ }, content), (tree, segments) => {
    commits = { tree, segments: new Map(segments) };
  });
  assert.equal(commits.segments.size, 1);
  const [segment] = commits.segments.values();
  assert.equal(segment[0].shape, shape.id);
  root.dispatch(commits.tree[0].id, { type: 'tap', timeStamp: 1, currentTarget: { dataset: {} } });
  assert.equal(presses, 1);
  root.unmount();
});

test('island templates use the same host bindings and precede the generic view', () => {
  const template = templatesSource([shape]);
  assert.match(template, /<template name="s123"><view/);
  assert.match(template, /node\.slots\[2\]\.text/);
  assert.match(template, /data-node-id="\{\{node\.slots\[0\]\.id\}\}"/);
  assert.match(template, /bindtap="onWeappEvent"/);
  assert.ok(template.indexOf('node.shape') < template.indexOf("node.type === 'view'"));
  assert.doesNotMatch(template, /bindlongpress/);
});
