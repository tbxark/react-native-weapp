import assert from 'node:assert/strict';
import { createElement, Suspense, useState } from 'react';
import { test } from 'node:test';
import { Pressable, Text, View } from '../packages/components/src/components/primitives.js';
import { mount } from '../packages/runtime/src/runtime/renderer.js';

function mountTree(element?): any {
  let tree: any[] = [];
  const api = mount(element, (next) => {
    tree = next;
  });
  return { api, tree: () => tree };
}

function findTestID(node?, testID?): any {
  if (node.testID === testID) return node;
  for (const child of node.children ?? []) {
    const found = findTestID(child, testID);
    if (found) return found;
  }
  return null;
}

function pressEvent(type?, timeStamp?, target?, currentTarget = target, identifier?): any {
  return {
    type,
    timeStamp,
    detail: { x: 1, y: 1 },
    ...(target != null && { target: { dataset: { nodeId: String(target) } } }),
    currentTarget: { dataset: currentTarget == null ? {} : { nodeId: String(currentTarget) } },
    ...(identifier != null && { changedTouches: [{ identifier, pageX: 1, pageY: 1 }] }),
  };
}

function bubble(api?, type?, timeStamp?, ids?, identifier?): any {
  for (const id of ids) api.dispatch(id, pressEvent(type, timeStamp, ids[0], id, identifier));
}

test('quick taps fire onPress regardless of longpress support', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  let presses = 0;
  const { api, tree } = mountTree(
    (createElement as any)(
      Pressable,
      {
        testID: 'btn',
        onPress: () => {
          presses += 1;
        },
      },
      (createElement as any)(Text, null, 'tap me'),
    ),
  );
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
  const { api, tree } = mountTree(
    (createElement as any)(
      Pressable,
      {
        testID: 'btn',
        onPress: () => {
          presses += 1;
        },
      },
      (createElement as any)(Text, null, 'tap me'),
    ),
  );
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
  const { api, tree } = mountTree(
    (createElement as any)(
      Pressable,
      {
        testID: 'btn',
        onPress: () => {
          presses += 1;
        },
        onLongPress: () => {
          longPresses += 1;
        },
      },
      (createElement as any)(Text, null, 'tap me'),
    ),
  );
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
  const { api, tree } = mountTree(
    (createElement as any)(
      Pressable,
      {
        testID: 'btn',
        onPress: () => {},
        onLongPress: () => {
          longPresses += 1;
        },
      },
      (createElement as any)(Text, null, 'tap me'),
    ),
  );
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
  const { api, tree } = mountTree(
    (createElement as any)(
      Pressable,
      {
        testID: 'btn',
        onPress: () => {
          presses += 1;
        },
        onLongPress: () => {
          longPresses += 1;
        },
      },
      (createElement as any)(Text, null, 'tap me'),
    ),
  );
  const node = findTestID(tree()[0], 'btn');
  api.dispatch(node.id, pressEvent('touchstart', 5000));
  t.mock.timers.tick(150);
  api.dispatch(node.id, pressEvent('touchend', 5150));
  t.mock.timers.tick(600);
  api.dispatch(node.id, pressEvent('tap', 5151));
  assert.equal(longPresses, 0);
  assert.equal(presses, 1);
});

test('removing a pressed subtree and unmounting clear pending timers', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const clear = t.mock.method(globalThis, 'clearTimeout');
  const hits: any[] = [];
  function App(): any {
    const [shown, setShown] = useState(true);
    return (createElement as any)(
      View,
      null,
      (createElement as any)(Pressable, { testID: 'remove', onPress: () => setShown(false) }),
      shown &&
        (createElement as any)(
          View,
          { testID: 'branch' },
          (createElement as any)(Pressable, { testID: 'removed', onLongPress: () => hits.push('removed') }),
        ),
      (createElement as any)(Pressable, { testID: 'survivor', onLongPress: () => hits.push('survivor') }),
    );
  }
  const { api, tree } = mountTree((createElement as any)(App));
  const id = (name) => findTestID(tree()[0], name).id;
  api.dispatch(id('removed'), pressEvent('touchstart', 1));
  api.dispatch(id('survivor'), pressEvent('touchstart', 2));
  t.mock.timers.tick(200);
  const beforeRemove = clear.mock.callCount();
  api.dispatch(id('remove'), pressEvent('tap', 3));
  assert.equal(findTestID(tree()[0], 'removed'), null);
  assert.ok(clear.mock.callCount() > beforeRemove, 'removal clears the timer immediately');
  t.mock.timers.tick(300);
  assert.deepEqual(hits, ['survivor']);
  api.dispatch(id('survivor'), pressEvent('touchend', 4));
  api.dispatch(id('survivor'), pressEvent('touchstart', 5));
  const beforeUnmount = clear.mock.callCount();
  api.unmount();
  assert.ok(clear.mock.callCount() > beforeUnmount, 'unmount clears the timer immediately');
  t.mock.timers.tick(500);
  assert.deepEqual(hits, ['survivor']);
});

test('Suspense hiding an ancestor cancels a press, but restored nodes can be pressed', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const clear = t.mock.method(globalThis, 'clearTimeout');
  const pending = new Promise(() => {});
  let longPresses = 0;
  function Content({ suspend }): any {
    if (suspend) throw pending;
    return (createElement as any)(
      View,
      { testID: 'hidden-ancestor' },
      (createElement as any)(
        View,
        null,
        (createElement as any)(Pressable, {
          testID: 'press',
          onLongPress: () => {
            longPresses++;
          },
        }),
      ),
    );
  }
  function App(): any {
    const [suspend, setSuspend] = useState(false);
    return (createElement as any)(
      View,
      null,
      (createElement as any)(Pressable, { testID: 'hide', onPress: () => setSuspend(true) }),
      (createElement as any)(Pressable, { testID: 'restore', onPress: () => setSuspend(false) }),
      (createElement as any)(
        Suspense,
        { fallback: (createElement as any)(Text, { testID: 'fallback' }, 'loading') },
        (createElement as any)(Content, { suspend }),
      ),
    );
  }
  const { api, tree } = mountTree((createElement as any)(App));
  t.after(() => api.unmount());
  const id = (name) => findTestID(tree()[0], name).id;
  const pressId = id('press');
  api.dispatch(pressId, pressEvent('touchstart', 10));
  const beforeHide = clear.mock.callCount();
  api.dispatch(id('hide'), pressEvent('tap', 11));
  assert.equal(findTestID(tree()[0], 'hidden-ancestor').hidden, true);
  assert.ok(findTestID(tree()[0], 'fallback'));
  assert.ok(clear.mock.callCount() > beforeHide, 'hiding clears the timer immediately');
  t.mock.timers.tick(500);
  assert.equal(longPresses, 0);
  api.dispatch(id('restore'), pressEvent('tap', 12));
  assert.equal(id('press'), pressId);
  assert.equal(Boolean(findTestID(tree()[0], 'hidden-ancestor').hidden), false);
  api.dispatch(pressId, pressEvent('touchstart', 13));
  t.mock.timers.tick(500);
  assert.equal(longPresses, 1);
});

test('hidden ancestors exclude descendant layouts and restore their pending measurements', (t) => {
  const pending = new Promise(() => {});
  const layouts: any[] = [];
  function Content({ suspend }): any {
    if (suspend) throw pending;
    return (createElement as any)(
      View,
      { testID: 'layout-ancestor' },
      (createElement as any)(
        View,
        null,
        (createElement as any)(View, {
          testID: 'layout-child',
          onLayout: (event) => layouts.push(event.nativeEvent.layout.width),
        }),
      ),
    );
  }
  function App(): any {
    const [suspend, setSuspend] = useState(false);
    return (createElement as any)(
      View,
      null,
      (createElement as any)(Pressable, { testID: 'hide-layout', onPress: () => setSuspend(true) }),
      (createElement as any)(Pressable, { testID: 'restore-layout', onPress: () => setSuspend(false) }),
      (createElement as any)(
        Suspense,
        { fallback: (createElement as any)(Text, null, 'loading') },
        (createElement as any)(Content, { suspend }),
      ),
    );
  }
  const { api, tree } = mountTree((createElement as any)(App));
  t.after(() => api.unmount());
  const id = (name) => findTestID(tree()[0], name).id;
  const child = id('layout-child');
  assert.ok(api.layout.pending().some((item) => item.id === child));
  api.layout.report(child, { width: 10, height: 10 });
  api.dispatch(id('hide-layout'), pressEvent('tap', 100));
  assert.equal(findTestID(tree()[0], 'layout-ancestor').hidden, true);
  api.layout.invalidate();
  assert.equal(
    api.layout.all().some((item) => item.id === child),
    false,
  );
  assert.equal(
    api.layout.pending().some((item) => item.id === child),
    false,
  );
  api.layout.report(child, { width: 20, height: 10 }); // An in-flight query can finish after hiding.
  assert.deepEqual(layouts, [10]);
  api.dispatch(id('restore-layout'), pressEvent('tap', 101));
  assert.equal(id('layout-child'), child);
  assert.ok(api.layout.all().some((item) => item.id === child));
  assert.ok(api.layout.pending().some((item) => item.id === child));
  api.layout.report(child, { width: 20, height: 10 });
  assert.deepEqual(layouts, [10, 20], 'the hidden result must not replace the last visible layout');

  api.dispatch(id('hide-layout'), pressEvent('tap', 102));
  assert.equal(
    api.layout.pending().some((item) => item.id === child),
    false,
  );
  api.dispatch(id('restore-layout'), pressEvent('tap', 103));
  assert.ok(
    api.layout.pending().some((item) => item.id === child),
    'restore schedules cached descendants without a hidden invalidation',
  );
  api.layout.report(child, { width: 20, height: 10 });
  api.layout.report(child, { width: 30, height: 10 });
  assert.deepEqual(layouts, [10, 20, 30]);
});

test('keyed reordering preserves the timer of a moved pressed node', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const hits: any[] = [];
  function App(): any {
    const [reversed, setReversed] = useState(false);
    return (createElement as any)(
      View,
      null,
      (createElement as any)(Pressable, { testID: 'reorder', onPress: () => setReversed(true) }),
      ...(reversed ? ['b', 'a'] : ['a', 'b']).map((name) =>
        (createElement as any)(Pressable, {
          key: name,
          testID: name,
          onLongPress: () => hits.push(name),
        }),
      ),
    );
  }
  const { api, tree } = mountTree((createElement as any)(App));
  t.after(() => api.unmount());
  const id = (name) => findTestID(tree()[0], name).id;
  const moved = id('a');
  api.dispatch(moved, pressEvent('touchstart', 20));
  api.dispatch(id('reorder'), pressEvent('tap', 21));
  assert.equal(id('a'), moved);
  assert.deepEqual(
    tree()[0].children.map((node) => node.testID),
    ['reorder', 'b', 'a'],
  );
  t.mock.timers.tick(500);
  assert.deepEqual(hits, ['a']);
});

test('nested tap keeps its original ancestor path after synchronously removing itself', (t) => {
  const hits: any[] = [];
  function App(): any {
    const [shown, setShown] = useState(true);
    return (createElement as any)(
      Pressable,
      { testID: 'outer', onPress: () => hits.push('outer') },
      shown &&
        (createElement as any)(Pressable, {
          testID: 'inner',
          onPress: () => {
            hits.push('inner');
            setShown(false);
          },
        }),
    );
  }
  const { api, tree } = mountTree((createElement as any)(App));
  t.after(() => api.unmount());
  const inner = findTestID(tree()[0], 'inner').id;
  const outer = findTestID(tree()[0], 'outer').id;
  bubble(api, 'tap', 30, [inner, outer]);
  assert.deepEqual(hits, ['inner']);
  api.dispatch(outer, pressEvent('tap', 30, outer));
  assert.deepEqual(hits, ['inner', 'outer'], 'a distinct target with the same timestamp is not suppressed');
});

test('events without a native target are not mistaken for the same event', (t) => {
  const hits: any[] = [];
  const { api, tree } = mountTree(
    (createElement as any)(
      Pressable,
      { testID: 'outer', onPress: () => hits.push('outer') },
      (createElement as any)(Pressable, { testID: 'inner', onPress: () => hits.push('inner') }),
    ),
  );
  t.after(() => api.unmount());
  const inner = findTestID(tree()[0], 'inner').id;
  const outer = findTestID(tree()[0], 'outer').id;
  api.dispatch(inner, pressEvent('tap', 31));
  api.dispatch(outer, pressEvent('tap', 31));
  const unidentifiable = (id) => ({ ...pressEvent('tap', 32, id), target: { id: '', dataset: {} } });
  api.dispatch(inner, unidentifiable(inner));
  api.dispatch(outer, unidentifiable(outer));
  assert.deepEqual(hits, ['inner', 'outer', 'inner', 'outer']);
});

test('events without timestamps are not guessed to be nested bubbling', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const hits: any[] = [];
  const { api, tree } = mountTree(
    (createElement as any)(
      Pressable,
      {
        testID: 'outer',
        onPress: () => hits.push('outer tap'),
        onLongPress: () => hits.push('outer long'),
      },
      (createElement as any)(Pressable, {
        testID: 'inner',
        onPress: () => hits.push('inner tap'),
        onLongPress: () => hits.push('inner long'),
      }),
    ),
  );
  t.after(() => api.unmount());
  const inner = findTestID(tree()[0], 'inner').id;
  const outer = findTestID(tree()[0], 'outer').id;
  for (const type of ['tap', 'touchstart']) {
    for (const id of [inner, outer]) api.dispatch(id, pressEvent(type, undefined, inner, id, 1));
  }
  t.mock.timers.tick(500);
  assert.deepEqual(hits, ['inner tap', 'outer tap', 'inner long', 'outer long']);
});

test('interleaved touches never assign an identifier-less tap to the remaining identified press', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const hits: any[] = [];
  const { api, tree } = mountTree(
    (createElement as any)(Pressable, {
      testID: 'press',
      onPress: () => hits.push('tap'),
      onLongPress: () => hits.push('long'),
    }),
  );
  t.after(() => api.unmount());
  const id = findTestID(tree()[0], 'press').id;
  api.dispatch(id, pressEvent('touchstart', 100, id, id, 1));
  t.mock.timers.tick(500);
  api.dispatch(id, pressEvent('touchstart', 101, id, id, 2));
  api.dispatch(id, pressEvent('touchend', 102, id, id, 2));
  api.dispatch(id, pressEvent('tap', 103, id));
  assert.deepEqual(hits, ['long', 'tap'], 'the quick unidentified tap is not the held finger');
  api.dispatch(id, pressEvent('touchend', 104, id, id, 1));
  api.dispatch(id, pressEvent('tap', 105, id, id, 1));
  assert.deepEqual(hits, ['long', 'tap'], 'the identified long-press tap is still suppressed');

  api.dispatch(id, pressEvent('touchstart', 106, id, id, 3));
  t.mock.timers.tick(500);
  api.dispatch(id, pressEvent('touchend', 107, id, id, 3));
  api.dispatch(id, { ...pressEvent('tap', 108, id), changedTouches: [{ pageX: 1, pageY: 1 }] });
  assert.deepEqual(hits, ['long', 'tap', 'long', 'tap'], 'an unidentifiable tap is allowed rather than guessed');

  api.dispatch(id, pressEvent('touchstart', 109, id, id, 4));
  t.mock.timers.tick(500);
  api.dispatch(id, pressEvent('touchstart', 110, id, id, 5));
  api.dispatch(id, pressEvent('touchend', 111, id, id, 5));
  api.dispatch(id, pressEvent('tap', 112, id, id, 5));
  api.dispatch(id, pressEvent('touchend', 113, id, id, 4));
  api.dispatch(id, pressEvent('tap', 114, id, id, 4));
  assert.deepEqual(hits, ['long', 'tap', 'long', 'tap', 'long', 'tap'], 'identified quick and long taps stay separate');
});

test('an unidentified press overlapping another touch cannot claim its unidentified tap', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const hits: any[] = [];
  const { api, tree } = mountTree(
    (createElement as any)(Pressable, {
      testID: 'press',
      onPress: () => hits.push('tap'),
      onLongPress: () => hits.push('long'),
    }),
  );
  t.after(() => api.unmount());
  const id = findTestID(tree()[0], 'press').id;
  api.dispatch(id, pressEvent('touchstart', 120, id));
  t.mock.timers.tick(500);
  api.dispatch(id, pressEvent('touchstart', 121, id, id, 2));
  api.dispatch(id, pressEvent('touchend', 122, id, id, 2));
  api.dispatch(id, pressEvent('tap', 123, id));
  assert.deepEqual(hits, ['long', 'tap']);
  api.dispatch(id, pressEvent('touchend', 124, id));
  api.dispatch(id, pressEvent('tap', 125, id));
  assert.deepEqual(hits, ['long', 'tap', 'tap'], 'ambiguous taps are delivered conservatively');
});

test('a bubbled second touch makes an unidentified ancestor press ambiguous', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const hits: any[] = [];
  const { api, tree } = mountTree(
    (createElement as any)(
      Pressable,
      {
        testID: 'outer',
        onPress: () => hits.push('outer tap'),
        onLongPress: () => hits.push('outer long'),
      },
      (createElement as any)(Pressable, { testID: 'inner', onLongPress: () => hits.push('inner long') }),
    ),
  );
  t.after(() => api.unmount());
  const inner = findTestID(tree()[0], 'inner').id;
  const outer = findTestID(tree()[0], 'outer').id;
  api.dispatch(outer, pressEvent('touchstart', 130, outer));
  t.mock.timers.tick(500);
  bubble(api, 'touchstart', 131, [inner, outer], 2);
  bubble(api, 'touchend', 132, [inner, outer], 2);
  bubble(api, 'tap', 133, [inner, outer]);
  assert.deepEqual(hits, ['outer long', 'outer tap']);
});

test('nested long presses choose the inner handler and suppress the bubbled tap', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const hits: any[] = [];
  const { api, tree } = mountTree(
    (createElement as any)(
      Pressable,
      {
        testID: 'outer',
        onPress: () => hits.push('outer tap'),
        onLongPress: () => hits.push('outer long'),
        onPressIn: () => hits.push('outer start'),
      },
      (createElement as any)(Pressable, {
        testID: 'inner',
        onPress: () => hits.push('inner tap'),
        onLongPress: () => hits.push('inner long'),
        onPressIn: () => hits.push('inner start'),
      }),
    ),
  );
  t.after(() => api.unmount());
  const inner = findTestID(tree()[0], 'inner').id;
  const outer = findTestID(tree()[0], 'outer').id;
  bubble(api, 'touchstart', 40, [inner, outer], 1);
  t.mock.timers.tick(500);
  assert.deepEqual(hits, ['inner start', 'inner long']);
  bubble(api, 'touchend', 41, [inner, outer], 1);
  bubble(api, 'tap', 42, [inner, outer], 1);
  assert.deepEqual(hits, ['inner start', 'inner long']);
});

test('a touch identifier deduplicates a nested press on an untagged native target', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const hits: any[] = [];
  const { api, tree } = mountTree(
    (createElement as any)(
      Pressable,
      { testID: 'outer', onLongPress: () => hits.push('outer') },
      (createElement as any)(Pressable, { testID: 'inner', onLongPress: () => hits.push('inner') }),
    ),
  );
  t.after(() => api.unmount());
  const inner = findTestID(tree()[0], 'inner').id;
  const outer = findTestID(tree()[0], 'outer').id;
  for (const id of [inner, outer]) {
    api.dispatch(id, { ...pressEvent('touchstart', 43, inner, id, 7), target: { id: '', dataset: {} } });
  }
  t.mock.timers.tick(500);
  assert.deepEqual(hits, ['inner']);
});

test('interleaved nested touches retain separate bubbling and long-press state', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const hits: any[] = [];
  const { api, tree } = mountTree(
    (createElement as any)(
      Pressable,
      {
        testID: 'outer',
        onLongPress: () => hits.push('outer long'),
        onPressIn: () => hits.push('outer start'),
      },
      (createElement as any)(Pressable, {
        testID: 'inner',
        onLongPress: () => hits.push('inner long'),
        onPressIn: () => hits.push('inner start'),
      }),
    ),
  );
  t.after(() => api.unmount());
  const inner = findTestID(tree()[0], 'inner').id;
  const outer = findTestID(tree()[0], 'outer').id;
  api.dispatch(inner, pressEvent('touchstart', 45, inner, inner, 1));
  api.dispatch(inner, pressEvent('touchstart', 45, inner, inner, 2));
  api.dispatch(outer, pressEvent('touchstart', 45, inner, outer, 1));
  api.dispatch(outer, pressEvent('touchstart', 45, inner, outer, 2));
  t.mock.timers.tick(500);
  assert.deepEqual(hits, ['inner start', 'inner start', 'inner long', 'inner long']);
  bubble(api, 'touchcancel', 46, [inner, outer], 1);
  bubble(api, 'touchcancel', 46, [inner, outer], 2);
});

test('simultaneous touches in one native event keep their own long-press coordinates', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const hits: any[] = [];
  const { api, tree } = mountTree(
    (createElement as any)(Pressable, {
      testID: 'press',
      onLongPress: (event) => hits.push(event.nativeEvent.pageX),
    }),
  );
  t.after(() => api.unmount());
  const id = findTestID(tree()[0], 'press').id;
  api.dispatch(id, {
    ...pressEvent('touchstart', 48, id),
    changedTouches: [
      { identifier: 1, pageX: 10 },
      { identifier: 2, pageX: 20 },
    ],
  });
  t.mock.timers.tick(500);
  assert.deepEqual(hits, [10, 20]);
});

test('a nested child without onLongPress permits its ancestor to long press', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const hits: any[] = [];
  const { api, tree } = mountTree(
    (createElement as any)(
      Pressable,
      {
        testID: 'outer',
        onLongPress: () => hits.push('outer long'),
      },
      (createElement as any)(Pressable, { testID: 'inner', onPressIn: () => hits.push('inner start') }),
    ),
  );
  t.after(() => api.unmount());
  const inner = findTestID(tree()[0], 'inner').id;
  const outer = findTestID(tree()[0], 'outer').id;
  bubble(api, 'touchstart', 47, [inner, outer], 1);
  t.mock.timers.tick(500);
  assert.deepEqual(hits, ['inner start', 'outer long']);
});

test('separate touches, releases and cancellations do not interfere', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const hits: any[] = [];
  const { api, tree } = mountTree(
    (createElement as any)(
      View,
      null,
      (createElement as any)(Pressable, { testID: 'a', onLongPress: () => hits.push('a') }),
      (createElement as any)(Pressable, { testID: 'b', onLongPress: () => hits.push('b') }),
    ),
  );
  t.after(() => api.unmount());
  const a = findTestID(tree()[0], 'a').id;
  const b = findTestID(tree()[0], 'b').id;
  api.dispatch(a, pressEvent('touchstart', 50, a, a, 1));
  api.dispatch(a, pressEvent('touchstart', 50, a, a, 2));
  api.dispatch(b, pressEvent('touchstart', 50, b, b, 3));
  api.dispatch(a, pressEvent('touchcancel', 51, a, a, 1));
  api.dispatch(b, pressEvent('touchend', 51, b, b, 3));
  t.mock.timers.tick(500);
  assert.deepEqual(hits, ['a'], 'only the still-held touch fires');
  api.dispatch(a, pressEvent('touchcancel', 52, a, a, 2));
  api.dispatch(a, pressEvent('touchstart', 53, a));
  api.dispatch(a, pressEvent('touchstart', 54, a));
  api.dispatch(a, pressEvent('touchend', 55, a));
  t.mock.timers.tick(500);
  assert.deepEqual(hits, ['a'], 'restarting a press cannot leave an orphan timer');
  api.dispatch(a, pressEvent('touchstart', 56, a, a, 4));
  api.dispatch(a, pressEvent('touchstart', 56, a, a, 5));
  api.dispatch(a, pressEvent('touchcancel', 57, a, a, 5));
  t.mock.timers.tick(500);
  assert.deepEqual(hits, ['a', 'a'], 'cancelling the later touch leaves the earlier touch active');
});
