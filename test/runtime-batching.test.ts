import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { Component, Fragment, createElement, useState } from 'react';
import { createPage } from '../packages/runtime/src/runtime/page.js';
import { Image, ImageBackground, ScrollView, TextInput } from '../packages/components/src/components/primitives.js';
import { StyleSheet } from '../packages/components/src/components/styles.js';
import { mount, runDiscreteWork } from '../packages/runtime/src/runtime/renderer.js';
import { templateDepth } from '../packages/host-spec/src/host.js';
import { applyPatch } from '../scripts/benchmark-rendering.js';
import { createSegmentComponent, publish, registry } from '../packages/runtime/src/runtime/segments.js';

function loadPage(Screen?): any {
  const calls: any[] = [];
  const page = {
    ...createPage(Screen),
    data: { tree: [] },
    setData(change, callback): any {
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
    const nested = find(node.children ?? [], testID);
    if (nested) return nested;
  }
  return undefined;
};

test('caught render errors retain the boundary fallback and are logged without rethrowing', (t) => {
  const failure = new Error('caught render failure');
  const logs: unknown[] = [];
  const caught: unknown[] = [];
  const writes: any[] = [];
  t.mock.method(console, 'error', (error: unknown) => logs.push(error));
  class Boundary extends Component<any, { error: Error | null }> {
    state = { error: null as Error | null };
    static getDerivedStateFromError(error: Error) {
      return { error };
    }
    componentDidCatch(error: Error) {
      caught.push(error);
    }
    render() {
      return this.state.error ? createElement('text', null, 'fallback') : this.props.children;
    }
  }
  function Broken(): never {
    throw failure;
  }
  const root = mount(createElement(Boundary, null, createElement(Broken)), (tree: any) => writes.push(tree));
  try {
    assert.deepEqual(caught, [failure]);
    assert.deepEqual(logs, [failure]);
    assert.equal(writes.at(-1)[0].children[0].text, 'fallback');
  } finally {
    root.unmount();
  }
});

test('uncaught render errors still propagate out of the host', () => {
  const program = `
    import { createElement } from 'react';
    import { mount } from ${JSON.stringify(new URL('../packages/runtime/src/runtime/renderer.ts', import.meta.url).href)};
    function Broken() { throw new Error('uncaught render failure'); }
    mount(createElement(Broken), () => {});
  `;
  const result = spawnSync(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', program], {
    encoding: 'utf8',
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Error: uncaught render failure/);
});

test('detached segment callbacks never access discarded properties or query wx', (t) => {
  const previousWx = globalThis.wx;
  let queries = 0;
  globalThis.wx = {
    createSelectorQuery() {
      queries++;
      throw new Error('stale measurement');
    },
  };
  const id = -1001;
  const owned = new Set();
  const holder = { closed: false, layout: { all: () => [] } };
  t.after(() => {
    registry.delete(id);
    globalThis.wx = previousWx;
  });
  const writes: any[] = [];
  const instance: any = {
    properties: { segment: id },
    setData(patch, callback) {
      writes.push({ patch, callback });
    },
    createSelectorQuery() {
      return globalThis.wx.createSelectorQuery();
    },
  };
  const component = createSegmentComponent();
  publish(holder, new Map([[id, [{ id: 1, type: '#text', text: 'before' }]]]), owned)();
  component.lifetimes.attached.call(instance);
  publish(holder, new Map([[id, [{ id: 1, type: '#text', text: 'after' }]]]), owned)();
  assert.equal(writes.length, 2);
  component.lifetimes.detached.call(instance);
  assert.equal(registry.get(id).instance, null);
  Object.defineProperty(instance, 'properties', {
    get() {
      throw new TypeError('properties discarded');
    },
  });
  for (const write of writes) assert.doesNotThrow(write.callback);
  holder.closed = true;
  for (const write of writes) assert.doesNotThrow(write.callback);
  assert.equal(queries, 0);
});

test('separate synchronous commits of one turn reach the render layer in one setData', async () => {
  let bump;
  function Timer(): any {
    const [count, setCount] = useState(0);
    bump = () => runDiscreteWork(() => setCount((value) => value + 1));
    return (createElement as any)('text', { testID: 'count' }, String(count));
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

test('same-turn commits coalesce per leaf segment without cascading parent writes', async (t) => {
  const bump: any[] = [];
  function Branch({ branch }): any {
    const [count, setCount] = useState(0);
    bump[branch] = () => runDiscreteWork(() => setCount((value) => value + 1));
    let child = (createElement as any)(
      'view',
      { testID: `branch-${branch}`, events: { tap: () => setCount((value) => value + 1) } },
      (createElement as any)('text', {}, String(count)),
    );
    for (let depth = 0; depth < templateDepth * 2 + 2; depth++) child = (createElement as any)('view', {}, child);
    return child;
  }
  function Screen(): any {
    return createElement(Fragment, null, createElement(Branch, { branch: 0 }), createElement(Branch, { branch: 1 }));
  }
  const { page, calls } = loadPage(Screen);
  t.after(() => page.weappRoot && page.onUnload());
  const component = createSegmentComponent();
  const instances = [...page.weappOwnedSegments].map((id) => {
    const instance: any = {
      ...component.methods,
      properties: { segment: id },
      data: { tree: [] },
      calls: [],
      setData(patch, callback) {
        this.calls.push(patch);
        applyPatch(this.data, patch);
        if (callback) queueMicrotask(() => callback.call(this));
      },
    };
    component.lifetimes.attached.call(instance);
    return instance;
  });
  const leaves = [0, 1].map((branch) => instances.find((instance) => find(instance.data.tree, `branch-${branch}`)));
  assert.equal(instances.length, 4);
  assert.ok(leaves.every(Boolean));
  instances.forEach((instance) => {
    instance.calls.length = 0;
  });
  bump[0]();
  bump[0]();
  bump[0]();
  bump[1]();
  bump[1]();
  assert.ok(instances.every((instance) => instance.calls.length === 0));
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(calls.length, 1, 'page snapshot did not change');
  assert.ok(
    instances.filter((instance) => !leaves.includes(instance)).every((instance) => instance.calls.length === 0),
  );
  assert.deepEqual(
    leaves.map((instance) => instance.calls.length),
    [1, 1],
  );
  for (const [branch, value] of [
    [0, '3'],
    [1, '2'],
  ] as const) {
    assert.equal(find(leaves[branch].data.tree, `branch-${branch}`).children[0].children[0].text, value);
    assert.equal(Object.keys(leaves[branch].calls[0]).length, 1);
  }
  const leaf = find(leaves[0].data.tree, 'branch-0');
  leaves[0].onWeappEvent({
    type: 'tap',
    timeStamp: 1,
    currentTarget: { dataset: { nodeId: String(leaf.id) } },
    detail: {},
  });
  assert.equal(leaves[0].calls.length, 2, 'segment events flush before returning');
  assert.equal(calls.length, 1);
  assert.equal(leaves[1].calls.length, 1);
  assert.equal(find(leaves[0].data.tree, 'branch-0').children[0].children[0].text, '4');
  bump[0]();
  bump[1]();
  page.onUnload();
  await Promise.resolve();
  await Promise.resolve();
  assert.deepEqual(
    leaves.map((instance) => instance.calls.length),
    [2, 1],
    'unload discards pending segment writes',
  );
  assert.ok(instances.every((instance) => !registry.has(instance.properties.segment)));
});

test('an event dispatched through the page flushes before it returns', () => {
  function Toggle(): any {
    const [on, setOn] = useState(false);
    return (createElement as any)(
      'view',
      { testID: 'toggle', events: { tap: () => setOn(true) } },
      (createElement as any)('text', {}, on ? 'on' : 'off'),
    );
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
  function Timer(): any {
    const [count, setCount] = useState(0);
    bump = () => runDiscreteWork(() => setCount((value) => value + 1));
    return (createElement as any)('text', { testID: 'count' }, String(count));
  }
  const { page, calls } = loadPage(Timer);
  bump();
  page.onUnload();
  await new Promise<void>((resolve) => setTimeout(resolve, 20));
  assert.equal(calls.length, 1, 'no setData once the page unloaded');
});

test('scrollTo repeats reach the native scroll view as a changed value', () => {
  const writes: any[] = [];
  let handle;
  const root = mount(
    (createElement as any)(ScrollView, {
      ref: (value) => {
        handle = value;
      },
      testID: 'list',
    }),
    (tree) => writes.push(tree),
  );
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
  const writes: any[] = [];
  let handle;
  const root = mount(
    (createElement as any)(ScrollView, {
      horizontal: true,
      ref: (value) => {
        handle = value;
      },
    }),
    (tree) => writes.push(tree),
  );
  runDiscreteWork(() => handle.scrollTo({ x: 40 }));
  runDiscreteWork(() => handle.scrollTo({ x: 40 }));
  const attributes = writes.at(-1)[0].attributes;
  assert.notEqual(attributes['scroll-left'], 40);
  assert.equal(attributes['scroll-top'], 0);
  root.unmount();
});

const flushPage = async () => {
  await Promise.resolve();
  await Promise.resolve();
};

for (const horizontal of [false, true]) {
  for (const observeScroll of [false, true]) {
    test(`first zero scroll sends a changed ${horizontal ? 'left' : 'top'} after manual scrolling (listener: ${observeScroll})`, async (t) => {
      let handle;
      const observed: any[] = [];
      function Screen(): any {
        return (createElement as any)(ScrollView, {
          horizontal,
          testID: 'list',
          ref: (value) => {
            handle = value;
          },
          onScroll: observeScroll ? (event) => observed.push(event.nativeEvent.contentOffset) : undefined,
        });
      }
      const { page, calls } = loadPage(Screen);
      t.after(() => page.onUnload());
      const node = calls[0].tree[0];
      const field = horizontal ? 'scroll-left' : 'scroll-top';
      const otherField = horizontal ? 'scroll-top' : 'scroll-left';
      const axis = horizontal ? 'x' : 'y';
      const otherAxis = horizontal ? 'y' : 'x';
      assert.equal(node.attributes[field], 0);
      page.onWeappEvent({
        type: 'scroll',
        timeStamp: 1,
        currentTarget: { dataset: { nodeId: String(node.id) } },
        detail: { scrollLeft: 42, scrollTop: 75 },
      });
      assert.deepEqual(observed, observeScroll ? [{ x: 42, y: 75 }] : []);
      assert.equal(calls.length, 1, 'manual scrolling does not change page data');

      for (const [other, expected] of [
        [8, 0.01],
        [9, 0],
        [10, 0.01],
      ]) {
        const before = calls.length;
        runDiscreteWork(() => handle.scrollTo({ [axis]: 0, [otherAxis]: other, animated: false }));
        await flushPage();
        assert.equal(calls.length, before + 1, 'the Page must send a real setData patch');
        const attributes = calls.at(-1)['tree[0].attributes'];
        assert.equal(attributes[field], expected);
        assert.equal(attributes[otherField], 0);
        assert.equal(attributes['scroll-with-animation'], false);
      }
    });
  }
}

for (const horizontal of [false, true]) {
  test(`first zero command respects an explicit ${horizontal ? 'horizontal' : 'vertical'} contentOffset`, async (t) => {
    for (const [initial, expected] of [
      [0, 0.01],
      [45, 0],
    ]) {
      let handle;
      const axis = horizontal ? 'x' : 'y';
      const field = horizontal ? 'scroll-left' : 'scroll-top';
      function Screen(): any {
        return (createElement as any)(ScrollView, {
          horizontal,
          contentOffset: { [axis]: initial },
          ref: (value) => {
            handle = value;
          },
        });
      }
      const { page, calls } = loadPage(Screen);
      t.after(() => page.onUnload());
      assert.equal(calls[0].tree[0].attributes[field], initial);
      runDiscreteWork(() => handle.scrollTo({ [axis]: 0, animated: false }));
      await flushPage();
      assert.equal(calls.length, 2);
      assert.equal(calls[1]['tree[0].attributes'][field], expected);
    }
  });

  test(`scroll commands compare against the current ${horizontal ? 'horizontal' : 'vertical'} contentOffset`, async (t) => {
    let handle;
    let updateOffset;
    const axis = horizontal ? 'x' : 'y';
    const field = horizontal ? 'scroll-left' : 'scroll-top';
    function Screen(): any {
      const [contentOffset, setContentOffset] = useState({ x: 72, y: 72 });
      updateOffset = setContentOffset;
      return (createElement as any)(ScrollView, {
        horizontal,
        contentOffset,
        ref: (value) => {
          handle = value;
        },
      });
    }
    const { page, calls } = loadPage(Screen);
    t.after(() => page.onUnload());
    assert.equal(calls[0].tree[0].attributes[field], 72);
    runDiscreteWork(() => updateOffset({ x: 37, y: 37 }));
    await flushPage();
    assert.equal(calls.at(-1)['tree[0].attributes'][field], 37, 'contentOffset changes still reach the native view');

    const scroll = async (value, expected) => {
      const before = calls.length;
      runDiscreteWork(() => handle.scrollTo({ [axis]: value, animated: false }));
      await flushPage();
      assert.equal(calls.length, before + 1);
      assert.equal(calls.at(-1)['tree[0].attributes'][field], expected);
    };
    await scroll(37, 37.01);
    await scroll(37, 37);
    await scroll(50, 50);
    await scroll(0, 0);
    await scroll(0, 0.01);

    const before = calls.length;
    runDiscreteWork(() => updateOffset({ x: 123, y: 123 }));
    await flushPage();
    assert.equal(calls.length, before, 'after an imperative command contentOffset retains its existing behavior');
    await scroll(0, 0);
  });
}

test('changing scroll orientation compares the newly active offset', async (t) => {
  let handle;
  let setHorizontal;
  function Screen(): any {
    const [horizontal, update] = useState(false);
    setHorizontal = update;
    return (createElement as any)(ScrollView, {
      horizontal,
      contentOffset: { x: 12, y: 0 },
      ref: (value) => {
        handle = value;
      },
    });
  }
  const { page, calls } = loadPage(Screen);
  t.after(() => page.onUnload());
  runDiscreteWork(() => setHorizontal(true));
  await flushPage();
  assert.equal(calls.at(-1)['tree[0].attributes']['scroll-left'], 12);
  runDiscreteWork(() => handle.scrollTo({ x: 12, animated: false }));
  await flushPage();
  assert.equal(calls.at(-1)['tree[0].attributes']['scroll-left'], 12.01);
});

test('Page patches retain exact different targets and nudge repeated scrollToEnd', async (t) => {
  let handle;
  function Screen(): any {
    return (createElement as any)(ScrollView, {
      ref: (value) => {
        handle = value;
      },
    });
  }
  const { page, calls } = loadPage(Screen);
  t.after(() => page.onUnload());
  runDiscreteWork(() => handle.scrollTo({ y: 100 }));
  await flushPage();
  assert.equal(calls.at(-1)['tree[0].attributes']['scroll-top'], 100);
  assert.equal(calls.at(-1)['tree[0].attributes']['scroll-with-animation'], true);
  runDiscreteWork(() => handle.scrollToEnd({ animated: false }));
  await flushPage();
  assert.equal(calls.at(-1)['tree[0].attributes']['scroll-top'], 10_000_000);
  assert.equal(calls.at(-1)['tree[0].attributes']['scroll-with-animation'], false);
  runDiscreteWork(() => handle.scrollToEnd({ animated: false }));
  await flushPage();
  assert.equal(calls.at(-1)['tree[0].attributes']['scroll-top'], 10_000_000.01);
});

test('batched scroll commands compare their final value to the rendered offset', async (t) => {
  let handle;
  function Screen(): any {
    return (createElement as any)(ScrollView, {
      ref: (value) => {
        handle = value;
      },
    });
  }
  const { page, calls } = loadPage(Screen);
  t.after(() => page.onUnload());
  runDiscreteWork(() => {
    handle.scrollTo({ y: 45, animated: false });
    handle.scrollTo({ y: 0, animated: false });
  });
  await flushPage();
  assert.equal(calls.length, 2);
  assert.equal(calls[1]['tree[0].attributes']['scroll-top'], 0.01);
});

test('separately committed commands can cancel out before the Page flushes', async (t) => {
  let handle;
  function Screen(): any {
    return (createElement as any)(ScrollView, {
      ref: (value) => {
        handle = value;
      },
    });
  }
  const { page, calls } = loadPage(Screen);
  t.after(() => page.onUnload());
  runDiscreteWork(() => handle.scrollTo({ y: 45, animated: false }));
  runDiscreteWork(() => handle.scrollTo({ y: 0, animated: false }));
  await flushPage();
  assert.equal(
    calls.length,
    1,
    'Page coalescing discards the intermediate value and the final value equals the last patch',
  );
});

test('Image resolves resizeMode from flattened styles with explicit prop precedence', () => {
  const registered = StyleSheet.create({ contained: { resizeMode: 'contain', width: 17 } });
  const cases: any[] = [
    [{}, 'aspectFill'],
    [{ style: { resizeMode: 'contain' } }, 'aspectFit'],
    [{ style: { resizeMode: 'cover' } }, 'aspectFill'],
    [{ style: { resizeMode: 'stretch' } }, 'scaleToFill'],
    [{ style: { resizeMode: 'center' } }, 'center'],
    [{ style: [null, false, registered.contained, [undefined, { resizeMode: 'stretch' }]] }, 'scaleToFill'],
    [{ style: [{ resizeMode: 'stretch' }, { resizeMode: 'contain' }] }, 'aspectFit'],
    [{ style: [{ resizeMode: 'contain' }, { resizeMode: null }] }, 'aspectFill'],
    [{ style: { resizeMode: 'contain' }, resizeMode: 'center' }, 'center'],
    [{ style: { resizeMode: 'center' }, resizeMode: 'cover' }, 'aspectFill'],
    [{ style: { resizeMode: 'cover' }, resizeMode: 'contain' }, 'aspectFit'],
    [{ style: { resizeMode: 'cover' }, resizeMode: 'stretch' }, 'scaleToFill'],
    [{ style: { resizeMode: 'contain' }, resizeMode: null }, 'aspectFit'],
    [{ style: { resizeMode: 'contain' }, resizeMode: '' }, 'aspectFit'],
    [{ style: { resizeMode: 'none' } }, 'aspectFill'],
    [{ style: { resizeMode: 'repeat' } }, 'aspectFill'],
    [{ style: { resizeMode: 'contain' }, resizeMode: 'repeat' }, 'aspectFill'],
  ];
  for (const [props, expected] of cases) {
    const writes: any[] = [];
    const root = mount(
      (createElement as any)(Image, { source: { uri: 'u', width: 30, height: 40 }, ...props }),
      (tree) => writes.push(tree),
    );
    const node = writes[0][0];
    assert.equal(node.attributes.mode, expected, JSON.stringify(props));
    assert.doesNotMatch(node.style, /resize-mode/);
    assert.match(node.style, /height:40px/);
    root.unmount();
  }
});

test('ImageBackground style changes update the image mode in a Page patch', async (t) => {
  let setMode;
  function Screen(): any {
    const [mode, update] = useState('cover');
    setMode = update;
    return (createElement as any)(ImageBackground, {
      source: { uri: 'u' },
      imageStyle: [{ resizeMode: 'center' }, [false, { resizeMode: mode }]],
    });
  }
  const { page, calls } = loadPage(Screen);
  t.after(() => page.onUnload());
  assert.equal(calls[0].tree[0].children[0].attributes.mode, 'aspectFill');
  runDiscreteWork(() => setMode('contain'));
  await flushPage();
  assert.equal(calls.at(-1)['tree[0].children[0].attributes'].mode, 'aspectFit');
});

test('TextInput maps blurOnSubmit and drops the textarea default padding', () => {
  const attributesOf = (props) => {
    const writes: any[] = [];
    const root = mount((createElement as any)(TextInput, props), (tree) => writes.push(tree));
    const attributes = writes[0][0].attributes;
    root.unmount();
    return attributes;
  };
  assert.equal(attributesOf({})['confirm-hold'], false);
  assert.equal(attributesOf({ blurOnSubmit: false })['confirm-hold'], true);
  assert.equal(attributesOf({ submitBehavior: 'submit' })['confirm-hold'], true);
  assert.equal(attributesOf({ multiline: true })['disable-default-padding'], true);
  assert.equal('disable-default-padding' in attributesOf({}), false);
});
