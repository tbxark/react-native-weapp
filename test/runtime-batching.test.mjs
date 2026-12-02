import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement, useState } from 'react';
import { createPage } from '../src/page.js';
import { ScrollView, TextInput } from '../src/primitives.js';
import { mount, runDiscreteWork } from '../src/renderer.js';

function loadPage(Screen) {
  const calls = [];
  const page = {
    ...createPage(Screen),
    data: { tree: [] },
    setData(change, callback) {
      calls.push(change);
      if (callback) queueMicrotask(() => callback.call(this));
    },
  };
  page.onLoad({});
  return { page, calls };
}

const find = (tree, testID) => {
  for (const node of tree) {
    if (node.testID === testID) return node;
    const nested = find(node.children, testID);
    if (nested) return nested;
  }
  return undefined;
};

test('separate synchronous commits of one turn reach the render layer in one setData', async () => {
  let bump;
  function Timer() {
    const [count, setCount] = useState(0);
    bump = () => runDiscreteWork(() => setCount((value) => value + 1));
    return createElement('text', { testID: 'count' }, String(count));
  }
  const { page, calls } = loadPage(Timer);
  assert.equal(calls.length, 1, 'the initial render is applied before onLoad returns');
  // As the layout reports of one selector query do: each commits on its own.
  bump();
  bump();
  bump();
  assert.equal(calls.length, 1, 'nothing crosses to the render layer mid-turn');
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(calls.length, 2);
  assert.equal(JSON.stringify(calls[1]).includes('"3"'), true, 'the last commit wins');
  page.onUnload();
});

test('an event dispatched through the page flushes before it returns', () => {
  function Toggle() {
    const [on, setOn] = useState(false);
    return createElement('view', { testID: 'toggle', events: { tap: () => setOn(true) } }, createElement('text', {}, on ? 'on' : 'off'));
  }
  const { page, calls } = loadPage(Toggle);
  const node = find(calls[0].tree, 'toggle');
  page.onWeappEvent({ type: 'tap', currentTarget: { dataset: { nodeId: String(node.id) } }, detail: {}, timeStamp: 1 });
  assert.equal(calls.length, 2);
  assert.equal(JSON.stringify(calls[1]).includes('on'), true);
  page.onUnload();
});

test('pending commits are dropped once the page unloaded', async () => {
  let bump;
  function Timer() {
    const [count, setCount] = useState(0);
    bump = () => runDiscreteWork(() => setCount((value) => value + 1));
    return createElement('text', { testID: 'count' }, String(count));
  }
  const { page, calls } = loadPage(Timer);
  bump();
  page.onUnload();
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(calls.length, 1, 'no setData once the page unloaded');
});

test('scrollTo repeats reach the native scroll view as a changed value', () => {
  const writes = [];
  let handle;
  const root = mount(createElement(ScrollView, { ref: (value) => { handle = value; }, testID: 'list' }), (tree) => writes.push(tree));
  const top = () => writes.at(-1)[0].attributes['scroll-top'];
  const scroll = (options) => runDiscreteWork(() => handle.scrollTo(options));
  scroll({ y: 100 });
  assert.equal(top(), 100);
  // The user scrolled away; asking for 100 again must not repeat the sent value.
  scroll({ y: 100 });
  assert.notEqual(top(), 100);
  assert.ok(Math.abs(top() - 100) < 0.1);
  scroll({ y: 100 });
  assert.equal(top(), 100);
  scroll({ y: 250 });
  assert.equal(top(), 250);
  runDiscreteWork(() => handle.scrollToEnd());
  const end = top();
  runDiscreteWork(() => handle.scrollToEnd());
  assert.notEqual(top(), end);
  root.unmount();
});

test('horizontal scrollTo nudges the horizontal offset', () => {
  const writes = [];
  let handle;
  const root = mount(createElement(ScrollView, { horizontal: true, ref: (value) => { handle = value; } }), (tree) => writes.push(tree));
  runDiscreteWork(() => handle.scrollTo({ x: 40 }));
  runDiscreteWork(() => handle.scrollTo({ x: 40 }));
  const attributes = writes.at(-1)[0].attributes;
  assert.notEqual(attributes['scroll-left'], 40);
  assert.equal(attributes['scroll-top'], 0);
  root.unmount();
});

test('TextInput maps blurOnSubmit and drops the textarea default padding', () => {
  const attributesOf = (props) => {
    const writes = [];
    const root = mount(createElement(TextInput, props), (tree) => writes.push(tree));
    const attributes = writes[0][0].attributes;
    root.unmount();
    return attributes;
  };
  assert.equal(attributesOf({}) ['confirm-hold'], false);
  assert.equal(attributesOf({ blurOnSubmit: false })['confirm-hold'], true);
  assert.equal(attributesOf({ submitBehavior: 'submit' })['confirm-hold'], true);
  assert.equal(attributesOf({ multiline: true })['disable-default-padding'], true);
  assert.equal('disable-default-padding' in attributesOf({}), false);
});
