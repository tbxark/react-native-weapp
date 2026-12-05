import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement, Fragment } from 'react';
import { runInNewContext } from 'node:vm';
import { Animated, Easing } from '../packages/components/src/components/animated.js';
import { createPage } from '../packages/runtime/src/runtime/page.js';
import { mount } from '../packages/runtime/src/runtime/renderer.js';
import { animWxsSource } from '../packages/cli/src/build/template.js';

function timers(t?): any {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  return t.mock.timers;
}

function advance(clock?, duration?): any {
  for (let elapsed = 0; elapsed < duration; elapsed += 16) clock.tick(16);
}

test('timing reaches toValue and stop reports unfinished', (t) => {
  const clock = timers(t);
  const value = new Animated.Value(0);
  let completion;
  Animated.timing(value, { toValue: 10, duration: 100, easing: Easing.linear }).start((result) => {
    completion = result;
  });
  advance(clock, 132);
  assert.equal(value.getValue(), 10);
  assert.deepEqual(completion, { finished: true });

  const stopped = new Animated.Value(0);
  let stoppedCompletion;
  const animation = Animated.timing(stopped, { toValue: 10, duration: 100, easing: Easing.linear });
  animation.start((result) => {
    stoppedCompletion = result;
  });
  clock.tick(32);
  animation.stop();
  assert.deepEqual(stoppedCompletion, { finished: false });
  assert.ok(stopped.getValue() < 10);
});

test('native-driver requests retain the JS timing fallback and current-value semantics', (t) => {
  const clock = timers(t);
  const values = [new Animated.Value(0), new Animated.Value(0)];
  const updates: number[][] = [[], []];
  const results: any[][] = [[], []];
  values.forEach((value, index) => {
    value.setOffset(2);
    value.addListener(({ value: current }) => updates[index].push(current));
    Animated.timing(value, { toValue: 1, duration: 960, easing: Easing.linear, useNativeDriver: Boolean(index) }).start(
      (result) => results[index].push(result),
    );
  });
  clock.tick(16);
  for (let frame = 1; frame <= 60; frame++) {
    clock.tick(16);
    assert.equal(values[1].getValue(), values[0].getValue());
  }
  assert.deepEqual(updates[1], updates[0]);
  assert.equal(updates[1].length, 61);
  assert.deepEqual(results[1], [{ finished: true }]);
  assert.deepEqual(results[1], results[0]);

  values.forEach((value, index) => {
    Animated.timing(value, { toValue: 5, duration: 960, easing: Easing.linear, useNativeDriver: Boolean(index) }).start(
      (result) => results[index].push(result),
    );
  });
  advance(clock, 496);
  const stopped: number[] = [];
  values.forEach((value) => value.stopAnimation((current) => stopped.push(current)));
  assert.deepEqual(stopped, [5, 5]);
  const counts = updates.map((items) => items.length);
  advance(clock, 1000);
  assert.deepEqual(
    updates.map((items) => items.length),
    counts,
  );
  assert.deepEqual(results[1], [{ finished: true }, { finished: false }]);
  assert.deepEqual(results[1], results[0]);
});

test('spring settles near its target', (t) => {
  const clock = timers(t);
  const value = new Animated.Value(0);
  let completion;
  Animated.spring(value, { toValue: 10, stiffness: 100, damping: 20, mass: 1 }).start((result) => {
    completion = result;
  });
  advance(clock, 5000);
  assert.ok(Math.abs(value.getValue() - 10) < 0.01);
  assert.deepEqual(completion, { finished: true });
});

test('starting an animation from a completion callback keeps one update per frame', (t) => {
  const clock = timers(t);
  const first = Animated.timing(new Animated.Value(0), { toValue: 1, duration: 0 });
  const value = new Animated.Value(0);
  const second = Animated.timing(value, { toValue: 1, duration: 32, easing: Easing.linear });
  const updates: any[] = [];
  value.addListener(({ value: current }) => updates.push(current));

  first.start(() => second.start());
  advance(clock, 64);
  assert.deepEqual(updates, [0, 0.5, 1]);
});

test('a new animation takes ownership of its value and stops the prior writer', (t) => {
  const clock = timers(t);
  const value = new Animated.Value(0);
  const results: any[] = [];
  Animated.timing(value, { toValue: 10, duration: 160 }).start(({ finished }) => results.push(['first', finished]));
  advance(clock, 32);
  Animated.timing(value, { toValue: 20, duration: 16 }).start(({ finished }) => results.push(['second', finished]));
  assert.deepEqual(results, [['first', false]]);
  advance(clock, 200);
  assert.equal(value.getValue(), 20);
  assert.deepEqual(results, [
    ['first', false],
    ['second', true],
  ]);
});

test('animations preserve offsets and setting a value stops its active animation', (t) => {
  const clock = timers(t);
  const value = new Animated.Value(3);
  value.setOffset(5);
  const results: any[] = [];
  Animated.timing(value, { toValue: 10, duration: 32, easing: Easing.linear }).start(({ finished }) =>
    results.push(finished),
  );
  clock.tick(16);
  assert.equal(value.getValue(), 8);
  advance(clock, 32);
  assert.equal(value.getValue(), 15);

  Animated.timing(value, { toValue: 20, duration: 64 }).start(({ finished }) => results.push(finished));
  value.setValue(3);
  advance(clock, 100);
  assert.equal(value.getValue(), 8);
  assert.deepEqual(results, [true, false]);
});

test('a value listener can restart its animation on the completing frame', (t) => {
  const clock = timers(t);
  const value = new Animated.Value(0);
  const animation = Animated.timing(value, { toValue: 5, duration: 0 });
  const results: any[] = [];
  const listener = value.addListener(() => {
    value.removeListener(listener);
    animation.start(({ finished }) => results.push(['second', finished]));
  });
  animation.start(({ finished }) => results.push(['first', finished]));
  clock.tick(16);
  assert.deepEqual(results, [['first', false]]);
  clock.tick(16);
  assert.deepEqual(results, [
    ['first', false],
    ['second', true],
  ]);
});

test('resetAnimation restores the initial base value and keeps the offset', (t) => {
  const clock = timers(t);
  const value = new Animated.Value(2);
  value.setOffset(3);
  let completion;
  Animated.timing(value, { toValue: 20, duration: 50, easing: Easing.linear }).start((result) => {
    completion = result;
  });
  advance(clock, 32);
  assert.ok(value.getValue() > 5);

  let restored;
  value.resetAnimation((current) => {
    restored = current;
  });
  advance(clock, 100);
  assert.deepEqual(completion, { finished: false });
  assert.equal(restored, 5);
  assert.equal(value.getValue(), 5);
});

test('interpolate supports numbers strings clamping and multiple segments', () => {
  const value = new Animated.Value(0);
  assert.equal(value.interpolate({ inputRange: [0, 10], outputRange: [0, 100] }).getValue(), 0);
  value.setValue(5);
  assert.equal(value.interpolate({ inputRange: [0, 10], outputRange: [0, 100] }).getValue(), 50);
  value.setValue(0.5);
  assert.equal(value.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }).getValue(), '180deg');
  value.setValue(1.5);
  assert.equal(value.interpolate({ inputRange: [0, 1, 2], outputRange: [0, 10, 30] }).getValue(), 20);
  value.setValue(3);
  assert.equal(value.interpolate({ inputRange: [0, 1], outputRange: [0, 10], extrapolate: 'clamp' }).getValue(), 10);
  assert.equal(
    value.interpolate({ inputRange: [0, 1], outputRange: [0, 10], extrapolateRight: 'identity' }).getValue(),
    3,
  );
});

test('derived values update listeners and ValueXY exposes transforms', () => {
  const x = new Animated.Value(2);
  const sum = Animated.add(x, 3);
  const product = Animated.multiply(sum, 2);
  const values: any[] = [];
  product.addListener(({ value }) => values.push(value));
  assert.equal(product.getValue(), 10);
  x.setValue(4);
  assert.equal(product.getValue(), 14);
  assert.deepEqual(values, [14]);
  assert.equal(Animated.subtract(x, 1).getValue(), 3);
  assert.equal(Animated.divide(x, 2).getValue(), 2);
  assert.equal(Animated.modulo(x, 3).getValue(), 1);
  const xy = new Animated.ValueXY({ x: 1, y: 2 });
  assert.equal(xy.getLayout().left.getValue(), 1);
  assert.equal(xy.getTranslateTransform()[1].translateY.getValue(), 2);
});

test('derived values observe sources only while they have listeners', () => {
  const source = new Animated.Value(2);
  const interpolated = source.interpolate({ inputRange: [0, 10], outputRange: [0, 20] });
  const sum = Animated.add(interpolated, interpolated);
  assert.equal(sum.getValue(), 8);
  assert.equal(source.listeners.size, 0);

  const updates: any[] = [];
  const first = sum.addListener(({ value }) => updates.push(value));
  sum.addListener(() => {});
  assert.equal(source.listeners.size, 1);
  source.setValue(3);
  assert.deepEqual(updates, [12]);

  sum.removeListener(first);
  assert.equal(source.listeners.size, 1);
  sum.removeAllListeners();
  assert.equal(source.listeners.size, 0);
  source.setValue(4);
  assert.equal(sum.getValue(), 16);

  const last = sum.addListener(({ value }) => updates.push(value));
  source.setValue(5);
  assert.deepEqual(updates, [12, 20]);
  sum.removeListener(last);
  assert.equal(source.listeners.size, 0);
});

test('diffClamp accumulates signed movement and reverses away from either bound', () => {
  const offset = new Animated.Value(0);
  const header = Animated.diffClamp(offset, 0, 48);
  const translateY = Animated.multiply(header, -1);
  const updates: any[] = [];
  const id = translateY.addListener(({ value }) => updates.push(value));
  try {
    const scroll = Animated.event([{ nativeEvent: { contentOffset: { y: offset } } }]);
    for (const y of [160, 150, 50, 60]) scroll({ nativeEvent: { contentOffset: { y } } });
    assert.deepEqual(updates, [-48, -38, -0, -10]);
    assert.equal(header.getValue(), 10);
    assert.equal(header.getValue(), 10);
  } finally {
    translateY.removeListener(id);
  }
  assert.equal(offset.listeners.size, 0);
});

test('Animated.event maps each positional argument before notifying its listener', () => {
  const x = new Animated.Value(0);
  const y = new Animated.Value(0);
  const calls: any[] = [];
  const event = { type: 'move' };
  const gesture = { dx: 12, dy: -3 };
  const track = Animated.event([null, { dx: x, dy: y }], {
    listener: (...args) => calls.push([x.getValue(), y.getValue(), args]),
  });
  track(event, gesture);
  assert.deepEqual(calls, [[12, -3, [event, gesture]]]);
});

test('sequence parallel stagger loop and event mapping run in order', (t) => {
  const clock = timers(t);
  const order: any[] = [];
  const make = (name) => Animated.timing(new Animated.Value(0), { toValue: 1, duration: 16, easing: Easing.linear });
  const first = make('first');
  const second = make('second');
  first.start = ((start) =>
    function (this: any, callback?: any) {
      order.push('first-start');
      return start.call(this, callback);
    })(first.start);
  second.start = ((start) =>
    function (this: any, callback?: any) {
      order.push('second-start');
      return start.call(this, callback);
    })(second.start);
  let sequenceDone;
  Animated.sequence([first, second]).start((result) => {
    sequenceDone = result;
  });
  advance(clock, 100);
  assert.deepEqual(order, ['first-start', 'second-start']);
  assert.deepEqual(sequenceDone, { finished: true });

  const a = new Animated.Value(0);
  const b = new Animated.Value(0);
  let parallelDone;
  Animated.parallel([
    Animated.timing(a, { toValue: 1, duration: 16, easing: Easing.linear }),
    Animated.timing(b, { toValue: 1, duration: 32, easing: Easing.linear }),
  ]).start((result) => {
    parallelDone = result;
  });
  advance(clock, 100);
  assert.deepEqual(parallelDone, { finished: true });
  assert.equal(a.getValue(), 1);
  assert.equal(b.getValue(), 1);

  const staggeredStarts: any[] = [];
  const staggered = [0, 1].map(() => {
    const animation = Animated.timing(new Animated.Value(0), { toValue: 1, duration: 16, easing: Easing.linear });
    animation.start = ((start) =>
      function (this: any, callback?: any) {
        staggeredStarts.push(Date.now());
        return start.call(this, callback);
      })(animation.start);
    return animation;
  });
  Animated.stagger(50, staggered).start();
  advance(clock, 100);
  assert.ok(Math.abs(staggeredStarts[1] - staggeredStarts[0] - 50) <= 16);

  const looped = new Animated.Value(0);
  let loopDone;
  Animated.loop(Animated.timing(looped, { toValue: 1, duration: 16, easing: Easing.linear }), { iterations: 2 }).start(
    (result) => {
      loopDone = result;
    },
  );
  advance(clock, 100);
  assert.deepEqual(loopDone, { finished: true });

  const mapped = new Animated.Value(0);
  let listened;
  Animated.event([{ nativeEvent: { contentOffset: { y: mapped } } }], {
    listener: (event) => {
      listened = event.nativeEvent.contentOffset.y;
    },
  })({ nativeEvent: { contentOffset: { y: 42 } } });
  assert.equal(mapped.getValue(), 42);
  assert.equal(listened, 42);
});

test('Animated.View commits animated styles and unmount removes subscriptions', async (t) => {
  const clock = timers(t);
  const writes: any[] = [];
  const value = new Animated.Value(0);
  const opacity = value.interpolate({ inputRange: [0, 1], outputRange: [0, 1] });
  const element = (createElement as any)(
    Fragment,
    null,
    (createElement as any)(Animated.View, { testID: 'animated', style: { opacity } }),
    (createElement as any)('view', { testID: 'clean-sibling' }, (createElement as any)('text', {}, 'stable')),
  );
  const root = mount(element, (tree) => writes.push(tree));
  await Promise.resolve();
  const initialCommits = writes.length;
  let completion;
  Animated.timing(value, { toValue: 1, duration: 64, easing: Easing.linear }).start((result) => {
    completion = result;
  });
  advance(clock, 100);
  await new Promise<void>((resolve) => setImmediate(resolve));
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.ok(writes.length > initialCommits);
  assert.match(writes.at(-1)[0].style, /opacity:1/);
  assert.equal(writes.at(-1)[1], writes[0][1]);
  assert.deepEqual(completion, { finished: true });
  const commitsBeforeUnmount = writes.length;
  root.unmount();
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(value.listeners.size, 0);
  value.setValue(0);
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(writes.length, commitsBeforeUnmount);
});

test('native-driver fallback keeps shared and unsupported styles live through restart and unmount', async (t) => {
  const clock = timers(t);
  const value = new Animated.Value(0);
  const writes: any[] = [];
  const root = mount(
    createElement(
      Fragment,
      null,
      createElement(Animated.View, {
        style: {
          opacity: value,
          transform: [{ translateX: value.interpolate({ inputRange: [0, 1], outputRange: [0, 100] }) }],
        },
      }),
      createElement(
        Animated.Text,
        { style: { width: value.interpolate({ inputRange: [0, 1], outputRange: [10, 20] }) } },
        'shared',
      ),
    ),
    (tree) => writes.push(tree),
  );
  t.after(() => {
    value.stopAnimation();
    root.unmount();
  });
  const settle = async () => {
    await new Promise<void>((resolve) => setImmediate(resolve));
    await new Promise<void>((resolve) => setImmediate(resolve));
  };
  await settle();
  const results: any[] = [];
  Animated.timing(value, { toValue: 1, duration: 64, easing: (t) => t * t, useNativeDriver: true }).start((result) =>
    results.push(result),
  );
  advance(clock, 48);
  await settle();
  assert.equal(value.getValue(), 0.25);
  assert.match(writes.at(-1)[0].style, /opacity:0\.25/);
  assert.match(writes.at(-1)[0].style, /translateX\(25px\)/);
  assert.match(writes.at(-1)[1].style, /width:12\.5px/);

  Animated.timing(value, { toValue: 0, duration: 16, easing: Easing.linear, useNativeDriver: false }).start((result) =>
    results.push(result),
  );
  assert.deepEqual(results, [{ finished: false }]);
  advance(clock, 32);
  await settle();
  assert.equal(value.getValue(), 0);
  assert.match(writes.at(-1)[0].style, /opacity:0/);
  assert.match(writes.at(-1)[1].style, /width:10px/);
  assert.deepEqual(results, [{ finished: false }, { finished: true }]);

  Animated.timing(value, { toValue: 1, duration: 64, useNativeDriver: true }).start();
  root.unmount();
  await settle();
  const commits = writes.length;
  advance(clock, 100);
  await settle();
  assert.equal(value.listeners.size, 0);
  assert.equal(writes.length, commits);
});

test('composition reports a result on each start, including empty groups', (t) => {
  const clock = timers(t);
  for (const create of [
    () => Animated.delay(2),
    () => Animated.sequence([Animated.delay(2)]),
    () => Animated.parallel([Animated.delay(2)]),
    () => Animated.stagger(2, [Animated.delay(2), Animated.delay(2)]),
    () => Animated.loop(Animated.sequence([Animated.delay(2)]), { iterations: 2 }),
    () => Animated.stagger(2, []),
  ]) {
    const animation = create();
    const results: any[] = [];
    for (let run = 0; run < 2; run++) {
      animation.start(({ finished }) => results.push(finished));
      advance(clock, 100);
    }
    assert.deepEqual(results, [true, true]);
  }
});

test('restarting an active delay cancels the old run and its timer', (t) => {
  const clock = timers(t);
  const animation = Animated.delay(100);
  const results: any[] = [];
  animation.start(({ finished }) => results.push(['first', finished]));
  clock.tick(40);
  animation.start(({ finished }) => results.push(['second', finished]));
  clock.tick(60);
  assert.deepEqual(results, [['first', false]]);
  clock.tick(40);
  assert.deepEqual(results, [
    ['first', false],
    ['second', true],
  ]);
});

test('parallel cancellation stops started children and skips later children', (t) => {
  const clock = timers(t);
  const first = Animated.delay(100);
  const canceled = { start: (callback) => callback({ finished: false }), stop() {}, reset() {} };
  const last = Animated.delay(10);
  t.mock.method(first, 'stop');
  t.mock.method(last, 'start');
  const together: any[] = [];
  Animated.parallel([first, canceled, last]).start(({ finished }) => together.push(finished));
  assert.deepEqual(together, [false]);
  assert.equal(first.stop.mock.callCount(), 1);
  assert.equal(last.start.mock.callCount(), 0);

  const independently: any[] = [];
  Animated.parallel([canceled, last], { stopTogether: false }).start(({ finished }) => independently.push(finished));
  assert.deepEqual(independently, []);
  clock.tick(10);
  assert.deepEqual(independently, [false]);
});

test('an infinite loop can stop when a child completes synchronously', (t) => {
  const clock = timers(t);
  const child = Animated.sequence([]);
  t.mock.method(child, 'start');
  const animation = Animated.loop(child);
  const results: any[] = [];
  animation.start(({ finished }) => results.push(finished));
  assert.equal(child.start.mock.callCount(), 1);
  clock.tick(16);
  assert.equal(child.start.mock.callCount(), 2);
  animation.stop();
  clock.tick(50);
  assert.equal(child.start.mock.callCount(), 2);
  assert.deepEqual(results, [false]);
});

test('loop resets nested animations before each iteration by default', (t) => {
  const clock = timers(t);
  for (const resetBeforeIteration of [true, false]) {
    const value = new Animated.Value(3);
    const child = Animated.timing(value, { toValue: 10, duration: 16, easing: Easing.linear });
    const starts: any[] = [];
    const start = child.start;
    t.mock.method(child, 'start', (callback) => {
      starts.push(value.getValue());
      start(callback);
    });
    const group = Animated.parallel([Animated.sequence([child])]);
    const animation = Animated.loop(group, { iterations: 2, resetBeforeIteration });
    animation.start();
    advance(clock, 100);
    assert.deepEqual(starts, resetBeforeIteration ? [3, 3] : [3, 10]);
    assert.equal(value.getValue(), 10);
    animation.reset();
    assert.equal(value.getValue(), 3);
  }
});

test('JS animations pause when app moves to background and resume without skipping elapsed time', (t) => {
  const clock = timers(t);
  const previousWx = globalThis.wx;
  const showListeners = new Set<() => void>();
  const hideListeners = new Set<() => void>();
  globalThis.wx = {
    onAppShow: (fn: () => void) => showListeners.add(fn),
    offAppShow: (fn: () => void) => showListeners.delete(fn),
    onAppHide: (fn: () => void) => hideListeners.add(fn),
    offAppHide: (fn: () => void) => hideListeners.delete(fn),
  };
  t.after(() => {
    if (previousWx === undefined) delete globalThis.wx;
    else globalThis.wx = previousWx;
  });

  const value = new Animated.Value(0);
  const updates: number[] = [];
  value.addListener(({ value: current }) => updates.push(current));
  let finished: boolean | undefined;
  Animated.timing(value, { toValue: 100, duration: 160, easing: Easing.linear }).start((result) => {
    finished = result.finished;
  });

  advance(clock, 64);
  const valueAtPause = value.getValue();
  const countAtPause = updates.length;
  assert.ok(valueAtPause > 0 && valueAtPause < 100);

  for (const fn of hideListeners) fn();
  advance(clock, 500);
  assert.equal(updates.length, countAtPause, 'no animation frames run while backgrounded');
  assert.equal(value.getValue(), valueAtPause);
  assert.equal(finished, undefined);

  for (const fn of showListeners) fn();
  clock.tick(16);
  assert.ok(value.getValue() < 100, 'resuming does not jump straight to completion');
  advance(clock, 200);
  assert.equal(value.getValue(), 100);
  assert.equal(finished, true);
  assert.equal(showListeners.size, 0, 'AppState listeners detach once no animations are active');
  assert.equal(hideListeners.size, 0);
});

test('WXS view-layer driver executes native-driver animations with zero intermediate setData calls', async (t) => {
  const clock = timers(t);
  const previousWx = globalThis.wx;
  globalThis.wx = { onAppShow() {}, offAppShow() {}, onAppHide() {}, offAppHide() {} };
  t.after(() => {
    if (previousWx === undefined) delete globalThis.wx;
    else globalThis.wx = previousWx;
  });

  const value = new Animated.Value(0);
  let completion: any;
  function Screen() {
    return createElement(Animated.View, {
      testID: 'wxs-box',
      style: {
        backgroundColor: '#112233',
        opacity: value,
        transform: [{ translateX: value.interpolate({ inputRange: [0, 1], outputRange: [0, 80] }) }],
      },
    });
  }
  const writes: any[] = [];
  const page = {
    ...createPage(Screen),
    data: { tree: [] },
    setData(patch: any, cb?: any) {
      writes.push(patch);
      cb?.();
    },
  };
  page.onLoad();
  t.after(() => page.onUnload());
  const mountWrites = writes.length;

  Animated.timing(value, { toValue: 1, duration: 200, easing: Easing.out(Easing.quad), useNativeDriver: true }).start(
    (result) => {
      completion = result;
    },
  );
  await new Promise<void>((resolve) => setImmediate(resolve));
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(writes.length, mountWrites + 1, 'starting native-driver animation emits only 1 setData');
  const startPatch = writes.at(-1);
  const animDesc = Object.values(startPatch).find((v: any) => v && typeof v === 'object' && v.kind === 'timing') as any;
  assert.ok(animDesc, 'setData patch includes WXS anim descriptor');
  assert.equal(animDesc.easing.name, 'quad');
  assert.equal(animDesc.easing.mode, 'out');
  const styleUpdates = Object.entries(startPatch).filter(([k]) => k.endsWith('.style'));
  for (const [, css] of styleUpdates) {
    assert.doesNotMatch(String(css), /opacity|translateX/, 'animated keys stripped from node.style during WXS run');
  }

  // Advance timers: ZERO JS ticks or setData calls occur while WXS runs on view thread.
  advance(clock, 160);
  await Promise.resolve();
  assert.equal(writes.length, mountWrites + 1, 'no intermediate frame setData calls');

  // Execute the generated anim.wxs in a mock WXS environment to drive frames and emit onWeappAnimEnd.
  const wxsExports: any = {};
  const wxsModule = { exports: wxsExports };
  let nowMs = 0;
  const rafQueue: any[] = [];
  const stylesSet: any[] = [];
  const endCalls: any[] = [];
  const instanceState: any = {};
  const mockInstance = {
    getState: () => instanceState,
    setStyle: (style: any) => stylesSet.push(style),
  };
  const mockOwner = {
    requestAnimationFrame: (cb: any) => rafQueue.push(cb),
    callMethod: (name: string, detail: any) => endCalls.push([name, detail]),
  };
  runInNewContext(animWxsSource(), {
    module: wxsModule,
    exports: wxsExports,
    getDate: () => ({ getTime: () => nowMs }),
    Math,
  });
  wxsModule.exports.onAnim(animDesc, null, mockOwner, mockInstance);
  assert.equal(stylesSet[0].opacity, 0);
  assert.equal(stylesSet[0].transform, 'translateX(0px)');
  nowMs = 100;
  rafQueue.shift()();
  assert.equal(stylesSet.at(-1).opacity, 0.75);
  assert.equal(stylesSet.at(-1).transform, 'translateX(60px)');
  nowMs = 200;
  rafQueue.shift()();
  assert.equal(stylesSet.at(-1).opacity, 1);
  assert.equal(stylesSet.at(-1).transform, 'translateX(80px)');
  assert.equal(endCalls.length, 1);
  assert.equal(endCalls[0][0], 'onWeappAnimEnd');

  page.onWeappAnimEnd(endCalls[0][1]);
  await new Promise<void>((resolve) => setImmediate(resolve));
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.deepEqual(completion, { finished: true });
  assert.equal(value.getValue(), 1);
});
